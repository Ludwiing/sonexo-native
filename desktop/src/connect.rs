//! Spotify Connect remote control. Only the active, non-restricted device is
//! targeted. The app never receives audio bytes or persists bearer tokens.
use crate::{
    audio::{Command, Event},
    model::Track,
    services::spotify_id,
};
use reqwest::{
    blocking::{Client, RequestBuilder},
    redirect::Policy,
    StatusCode,
};
use serde_json::{json, Value};
use std::{
    io::Read,
    sync::{
        atomic::{AtomicU32, Ordering},
        mpsc::{Receiver, RecvTimeoutError, Sender},
        Mutex,
    },
    time::{Duration, Instant},
};

const PLAYER: &str = "https://api.spotify.com/v1/me/player";
const OFFLINE: &str = "Spotify · Abre Spotify en un dispositivo activo";
const CHANGED: &str = "Spotify · Cambió la pista o el dispositivo activo";
/// Spotify has no exact match for this recording. Affinity Loop skips it.
pub(crate) const UNMATCHED: &str = "Spotify · No hay una coincidencia exacta";

pub(crate) mod oauth;
pub(crate) use oauth::token;
pub use oauth::{available, configured, login, logout};

struct Remote {
    api: Client,
    token: String,
    device: String,
    recording: String,
}

impl Remote {
    fn send(&self, request: RequestBuilder) -> Result<Value, String> {
        let response = request
            .bearer_auth(&self.token)
            .send()
            .map_err(|_| "Spotify · Sin conexión")?;
        match response.status() {
            StatusCode::NO_CONTENT => return Ok(Value::Null),
            StatusCode::UNAUTHORIZED => return Err("Spotify · Token caducado".into()),
            StatusCode::FORBIDDEN => return Err("Spotify · Revisa los permisos y Premium".into()),
            StatusCode::NOT_FOUND => return Err(OFFLINE.into()),
            StatusCode::TOO_MANY_REQUESTS => return Err("Spotify · Demasiadas solicitudes".into()),
            code if !code.is_success() => return Err(format!("Spotify · HTTP {code}")),
            _ => {}
        }
        let mut body = Vec::new();
        response
            .take(1024 * 1024)
            .read_to_end(&mut body)
            .map_err(|_| "Spotify · Respuesta incompleta")?;
        if body.is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_slice(&body).map_err(|_| "Spotify · Respuesta no válida".into())
    }

    fn state(&self) -> Result<Value, String> {
        self.send(self.api.get(PLAYER))
    }

    fn put(&self, command: &str) -> RequestBuilder {
        self.api
            .put(format!("{PLAYER}/{command}"))
            .query(&[("device_id", &self.device)])
    }

    fn start(&self) -> Result<(), String> {
        self.send(
            self.put("play").json(
                &json!({"uris":[format!("spotify:track:{}",self.recording)],"position_ms":0}),
            ),
        )?;
        Ok(())
    }

    fn stop_if_current(&self) {
        // Never pause an unrelated track the user has chosen in Spotify.
        if let Ok(state) = self.state() {
            if self.matches(&state) && state["is_playing"] == true {
                let _ = self.send(self.put("pause"));
            }
        }
    }

    fn matches(&self, state: &Value) -> bool {
        state["device"]["id"] == self.device
            && (state["item"]["id"] == self.recording
                || state["item"]["linked_from"]["id"] == self.recording)
    }
}

fn device(state: &Value) -> Option<String> {
    let device = &state["device"];
    if device["is_active"] != true || device["is_restricted"] == true {
        return None;
    }
    device["id"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

#[derive(Default)]
struct Pending {
    paused: Option<bool>,
    seek: Option<u32>,
    volume: Option<u8>,
}

// Coalesce a slider drag and stop at disconnection even if commands were queued.
impl Pending {
    fn collect(&mut self, rx: &Receiver<Command>, mut wait: Duration) -> bool {
        loop {
            match rx.recv_timeout(wait) {
                Err(RecvTimeoutError::Disconnected) => return false,
                Err(RecvTimeoutError::Timeout) => return true,
                Ok(Command::Seek(sec)) => self.seek = Some((sec * 1000.0) as u32),
                Ok(Command::Volume(level)) => self.volume = Some((level * 100.0).round() as u8),
                Ok(Command::Pause(on)) => self.paused = Some(on),
                Ok(Command::Next(..)) => {}
            }
            wait = Duration::ZERO;
        }
    }
}

struct Clock {
    offset: u32,
    length: u32,
    playing: bool,
    since: Instant,
}

impl Clock {
    fn position(&self) -> u32 {
        let extra = if self.playing {
            self.since.elapsed().as_millis() as u32
        } else {
            0
        };
        self.offset.saturating_add(extra).min(self.length)
    }

    fn ended(&self, state: &Value, same: bool) -> bool {
        self.playing
            && self.length.saturating_sub(self.position()) <= 650
            && (!same
                || state["is_playing"] == false
                    && (state["progress_ms"].as_u64().unwrap_or(0) < 1000
                        || state["progress_ms"].as_u64().unwrap_or(0) + 700 >= self.length as u64))
    }
}

pub(crate) fn run(
    id: usize,
    track: &Track,
    rx: Receiver<Command>,
    reports: &Sender<(Event, f32)>,
    position: &AtomicU32,
    status: Sender<(bool, Option<f32>)>,
) -> Result<(), String> {
    // Avoid a delayed stop from an old request arriving after a newer play.
    static EXCLUSIVE: Mutex<()> = Mutex::new(());
    let _session = EXCLUSIVE
        .lock()
        .map_err(|_| "Spotify · Sesión no disponible")?;
    let mut pending = Pending::default();
    if !pending.collect(&rx, Duration::ZERO) {
        return Ok(());
    }
    let token = token(false)?;
    let recording = spotify_id(track, &token)?.ok_or(UNMATCHED)?;
    let api = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(7))
        .build()
        .map_err(|_| "Spotify · Error HTTPS")?;
    let mut remote = Remote {
        api,
        token,
        recording,
        device: String::new(),
    };
    let initial = remote.state()?;
    remote.device = device(&initial).ok_or(OFFLINE)?;
    if !pending.collect(&rx, Duration::ZERO) {
        return Ok(());
    }
    remote.start()?;
    let start = Instant::now();
    let mut poll = start + Duration::from_millis(375);
    let mut control = start;
    let mut clock = None::<Clock>;
    let mut previous = None;
    loop {
        if !pending.collect(&rx, Duration::from_millis(40)) {
            remote.stop_if_current();
            return Ok(());
        }
        if let Some(c) = &mut clock {
            if Instant::now() >= control {
                let request = if let Some(paused) = pending.paused.take() {
                    c.offset = c.position();
                    c.playing = !paused;
                    c.since = Instant::now();
                    Some(remote.put(if paused { "pause" } else { "play" }))
                } else if let Some(ms) = pending.seek.take() {
                    let ms = ms.min(c.length.saturating_sub(1));
                    c.offset = ms;
                    c.since = Instant::now();
                    Some(remote.put("seek").query(&[("position_ms", ms)]))
                } else {
                    pending
                        .volume
                        .take()
                        .map(|volume| remote.put("volume").query(&[("volume_percent", volume)]))
                };
                if let Some(request) = request {
                    remote.send(request)?;
                    control = Instant::now() + Duration::from_millis(225);
                    poll = Instant::now() + Duration::from_millis(500);
                }
            }
            position.store(c.position(), Ordering::Relaxed);
        }
        if Instant::now() < poll {
            continue;
        }
        let state = remote.state()?;
        let same = remote.matches(&state);
        if let Some(c) = &clock {
            if c.ended(&state, same) {
                let _ = reports.send((Event::Ended(id), 0.0));
                return Ok(());
            }
            if !same {
                return Err(CHANGED.into());
            }
        }
        let playing = state["is_playing"] == true;
        let length = state["item"]["duration_ms"].as_u64().unwrap_or(0) as u32;
        if !same || length == 0 || (clock.is_none() && !playing) {
            if start.elapsed() >= Duration::from_secs(8) {
                return Err(OFFLINE.into());
            }
            poll = Instant::now() + Duration::from_millis(800);
            continue;
        }
        let offset = state["progress_ms"].as_u64().unwrap_or(0) as u32;
        position.store(offset, Ordering::Relaxed);
        if clock.is_none() {
            let _ = reports.send((Event::Started(id), length as f32 * 0.001));
        }
        let volume = state["device"]["volume_percent"]
            .as_u64()
            .map(|v| v.min(100) as f32 / 100.0);
        let update = (!playing, volume);
        if previous != Some(update) {
            let _ = status.send(update);
            previous = Some(update);
        }
        clock = Some(Clock {
            offset,
            length,
            playing,
            since: Instant::now(),
        });
        let wait = if playing {
            length
                .saturating_sub(offset)
                .saturating_add(250)
                .clamp(750, 3500)
        } else {
            5500
        };
        poll = Instant::now() + Duration::from_millis(u64::from(wait));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuse_restricted_or_inactive_devices() {
        for (active, restricted) in [(true, true), (false, true), (false, false), (true, false)] {
            let state = json!({"device":{"id":"d","is_active":active,"is_restricted":restricted}});
            assert_eq!(device(&state).is_some(), active && !restricted);
        }
    }

    #[test]
    fn coalesce_controls_and_cancel() {
        let (tx, rx) = std::sync::mpsc::channel();
        tx.send(Command::Seek(3.0)).unwrap();
        tx.send(Command::Seek(6.0)).unwrap();
        tx.send(Command::Volume(0.51)).unwrap();
        let mut p = Pending::default();
        assert!(p.collect(&rx, Duration::ZERO));
        assert_eq!(p.seek, Some(6000));
        assert_eq!(p.volume, Some(51));
        drop(tx);
        assert!(!p.collect(&rx, Duration::ZERO));
    }

    #[test]
    fn distinguishes_natural_end_from_pause_and_takeover() {
        let mut c = Clock {
            offset: 5000,
            length: 8000,
            playing: true,
            since: Instant::now(),
        };
        assert!(!c.ended(&Value::Null, false));
        c.offset = 8000;
        assert!(!c.ended(&json!({"is_playing":false,"progress_ms":3234}), true));
        assert!(c.ended(&json!({"is_playing":false,"progress_ms":0}), true));
        assert!(c.ended(&Value::Null, false));
        c.playing = false;
        assert!(!c.ended(&Value::Null, false));
    }
}
