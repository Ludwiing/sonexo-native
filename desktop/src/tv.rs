//! Native sender for Sonexo TV's encrypted compatibility mode, no tab capture.
//! Only public maps and playback position are eligible. No provider credentials,
//! private media URLs, local paths, personal orbit or activity leave the app.
#[path = "tv/wire.rs"]
mod wire;
use crate::{
    model::Track,
    share::{apple_art, Map},
};
use serde_json::{json, Value};
use std::{
    sync::{
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Default, Debug, Clone, Copy, PartialEq)]
enum Status {
    #[default]
    Idle,
    BadPin,
    Connecting,
    Connected,
    Network,
    Invalid,
    Missing,
    Busy,
    Ended,
}

#[derive(Default)]
struct State {
    status: Status,
    frame: Option<String>,
}

#[derive(Default)]
pub struct Tv {
    state: Arc<Mutex<State>>,
    cancel: Option<Sender<()>>,
    last: Option<Instant>,
}

impl Tv {
    pub fn status(&self, en: bool) -> &'static str {
        let (es, english) = match self.state.lock().unwrap().status {
            Status::Idle => (
                "Abre sonexo.app/tv en el televisor",
                "Open sonexo.app/tv on the TV",
            ),
            Status::BadPin => (
                "Introduce los 10 dígitos de la TV",
                "Enter the 10 digits on the TV",
            ),
            Status::Connecting => ("Vinculando…", "Pairing…"),
            Status::Connected => (
                "TV vinculada · Mapa cifrado, sin audio",
                "TV paired · Encrypted map, no audio",
            ),
            Status::Network => ("Error de conexión con Sonexo", "Could not reach Sonexo"),
            Status::Invalid => (
                "Mensaje no válido. Solicita otro código.",
                "Invalid message. Request a new code.",
            ),
            Status::Missing => ("Código incorrecto o vencido", "Incorrect or expired code"),
            Status::Busy => (
                "Código en uso. Solicita otro.",
                "Code in use. Request another.",
            ),
            Status::Ended => ("TV desconectada", "TV disconnected"),
        };
        if en {
            english
        } else {
            es
        }
    }
    pub fn active(&self) -> bool {
        matches!(
            self.state.lock().unwrap().status,
            Status::Connecting | Status::Connected
        )
    }
    pub fn connect(&mut self, pin: &str) {
        self.disconnect();
        let pin: String = pin
            .chars()
            .filter(|&c| !c.is_whitespace() && c != '-')
            .collect();
        if pin.len() != 10 || !pin.bytes().all(|b| b.is_ascii_digit()) {
            self.state.lock().unwrap().status = Status::BadPin;
            return;
        }
        let (tx, rx) = mpsc::channel();
        self.cancel = Some(tx);
        let state = self.state.clone();
        state.lock().unwrap().status = Status::Connecting;
        std::thread::spawn(move || {
            let status = run(&pin, &state, rx).err().unwrap_or(Status::Idle);
            let mut done = state.lock().unwrap();
            done.status = status;
            done.frame = None;
        });
    }
    pub fn disconnect(&mut self) {
        // Dropping the sender wakes the worker. A detached final network
        // response belongs to its old, isolated state and cannot revive it.
        self.cancel = None;
        self.state = Default::default();
        self.last = None;
    }
    pub fn due(&mut self) -> bool {
        if self.state.lock().unwrap().status == Status::Connected
            && self
                .last
                .is_none_or(|at| at.elapsed() >= Duration::from_millis(2300))
        {
            self.last = Some(Instant::now());
            true
        } else {
            false
        }
    }
    pub fn send(
        &mut self,
        map: Option<&Map>,
        albums: bool,
        neon: bool,
        round: bool,
        three_d: bool,
        playback: Option<(&Track, bool, f32, bool)>,
    ) {
        let mut state = self.state.lock().unwrap();
        if state.status == Status::Connected {
            state.frame = Some(snapshot(map, albums, neon, round, three_d, playback));
        }
    }
}

fn run(pin: &str, state: &Mutex<State>, cancel: Receiver<()>) -> Result<(), Status> {
    let stopped = |ms| {
        !matches!(
            cancel.recv_timeout(Duration::from_millis(ms)),
            Err(RecvTimeoutError::Timeout)
        )
    };
    let mut relay = wire::Relay::pair(wire::client()?, pin, stopped)?;
    let start = Instant::now();
    loop {
        if stopped(0) {
            return Ok(());
        }
        if relay.poll()? {
            break;
        }
        if start.elapsed() > Duration::from_secs(18) {
            return Err(Status::Missing);
        }
        if stopped(900) {
            return Ok(());
        }
    }
    state.lock().unwrap().status = Status::Connected;
    let mut heartbeat = Instant::now();
    let mut poll = heartbeat;
    let mut sent = None::<Instant>;
    loop {
        if stopped(200) {
            return Ok(());
        }
        if poll.elapsed() >= Duration::from_secs(4) {
            match relay.poll() {
                Ok(true) => heartbeat = Instant::now(),
                Ok(false) | Err(Status::Network) => {}
                Err(error) => return Err(error),
            }
            poll = Instant::now();
        }
        if heartbeat.elapsed() > Duration::from_secs(25) {
            return Err(Status::Ended);
        }
        if sent.is_none_or(|at| at.elapsed() >= Duration::from_millis(2800)) {
            let frame = state.lock().unwrap().frame.clone();
            if let Some(frame) = frame {
                if stopped(0) {
                    return Ok(());
                }
                match relay.send(&frame) {
                    Ok(()) | Err(Status::Network) => {}
                    Err(error) => return Err(error),
                }
                sent = Some(Instant::now());
            }
        }
    }
}

fn label(text: &str, max: usize) -> String {
    let mut out = String::new();
    let mut count = 0;
    for ch in text.chars().filter(|c| !c.is_control()) {
        count += ch.len_utf16();
        if count > max {
            break;
        }
        out.push(ch);
    }
    out
}

fn entry(t: &Track, album: bool) -> Option<Value> {
    let title = if album {
        String::new()
    } else {
        label(&t.title, 200)
    };
    let name = label(&t.album, 180);
    let credit = label(
        if album && !t.album_artist.is_empty() {
            &t.album_artist
        } else {
            &t.artist
        },
        160,
    );
    if credit.trim().is_empty()
        || if album {
            name.trim().is_empty()
        } else {
            title.trim().is_empty()
        }
    {
        return None;
    }
    // A two-field tuple may reference only a catalog release present on the
    // receiver. All other sources use redacted provider fields and Apple art.
    if !t.external
        && !t.album_id.is_empty()
        && t.album_id.bytes().all(|c| c.is_ascii_digit())
        && t.id.starts_with(&format!("{}:", t.album_id))
    {
        return Some(json!([t.album_id, title]));
    }
    let art = t
        .cover
        .strip_prefix("https://")
        .filter(|s| apple_art(s))
        .unwrap_or("");
    let genres: Vec<_> = t.genres.iter().take(4).map(|s| label(s, 60)).collect();
    Some(json!([
        "tv",
        title,
        credit,
        name,
        if t.year <= 2200 { t.year } else { 0 },
        art,
        0,
        genres
    ]))
}

fn snapshot(
    map: Option<&Map>,
    albums: bool,
    neon: bool,
    round: bool,
    depth: bool,
    playback: Option<(&Track, bool, f32, bool)>,
) -> String {
    let standby = || r#"{"state":null}"#.to_owned();
    let Some(map) = map.filter(|m| !m.orbit) else {
        return standby();
    };
    let Some(center) = map.tracks.first().and_then(|t| entry(t, albums)) else {
        return standby();
    };
    let mut rows = Vec::new();
    for (i, (t, &score)) in map.tracks.iter().zip(&map.scores).enumerate().skip(1).take(8) {
        if let Some(song) = entry(t, albums) {
            let weight = if score.is_finite() {
                (score.clamp(0., 100.) * 2400.).round() / 10000.
            } else {
                0.
            };
            let edge = map.edge(i);
            rows.push(json!([song, weight, edge.origin, edge.star, edge.linked]));
        }
    }
    let music = playback.and_then(|(t, running, fraction, looping)| {
        let song = entry(t, false)?;
        let progress = if fraction.is_finite() {
            fraction.clamp(0., 1.)
        } else {
            0.
        };
        Some(json!({"song":song,"playing":running,"fraction":progress,"loop":looping}))
    });
    let camera = if depth { vec![0; 7] } else { vec![0; 4] };
    let frame = json!({"state":{
        "map":{"kind":"map","root":center,"rows":rows},
        "theme":if neon{"neon"}else{"classic"},
        "covers":if round{"round"}else{"original"},
        "camera":camera, "music":music
    }})
    .to_string();
    if frame.len() > 24_000 {
        standby()
    } else {
        frame
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_pin_never_starts_a_worker() {
        let mut tv = Tv::default();
        tv.connect("100 999 777a");
        assert!(!tv.active());
        assert!(!tv.due());
        assert!(tv.status(true).contains("10"));
    }
    #[test]
    fn tv_payload_is_restricted_to_public_fields() {
        let t = Track {
            title: "Song".into(),
            artist: "Band".into(),
            album: "Record".into(),
            external: true,
            id: "private-id".into(),
            preview: "private-url".into(),
            cover: "https://example.com/private".into(),
            apple: "123456".into(),
            ..Default::default()
        };
        let mut map = Map {
            evidence: Vec::new(),
            name: "private-name".into(),
            orbit: false,
            tracks: vec![t.clone(); 15],
            scores: vec![99.; 15],
            weights: [20; 8],
        };
        let frame = snapshot(
            Some(&map),
            false,
            true,
            false,
            true,
            Some((&t, true, 0.5, true)),
        );
        assert!(!frame.contains("private") && !frame.contains("123456"));
        let value: Value = serde_json::from_str(&frame).unwrap();
        assert_eq!(value["state"]["map"]["rows"].as_array().unwrap().len(), 8);
        assert_eq!(value["state"]["map"]["root"][0], "tv");
        assert_eq!(value["state"]["music"]["song"][6], 0);
        assert_eq!(value["state"]["music"]["fraction"], 0.5);
        assert_eq!(value["state"]["camera"].as_array().unwrap().len(), 7);
        map.orbit = true;
        assert_eq!(
            snapshot(
                Some(&map),
                false,
                true,
                true,
                true,
                Some((&t, true, 0.5, true))
            ),
            r#"{"state":null}"#
        );
    }
}
