//! Session-local channel to an official, visible player. Neither a URL opening
//! nor a successful network request counts as a listen.
use super::{Command, Event, Output};
use crate::{model::Track, services};
use eframe::{egui::Rect, Frame};
use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering::Relaxed},
        mpsc::{self, RecvTimeoutError, TryRecvError},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Debug, PartialEq)]
struct Slot {
    parent: u64,
    rect: Rect,
}

#[cfg(target_os = "macos")]
pub(super) enum MacRequest {
    Open {
        video: String,
        volume: u8,
        events: mpsc::SyncSender<String>,
    },
    Show {
        rect: Rect,
    },
    Hide,
    Command(String),
    Close,
}

#[derive(Default)]
struct Shared {
    slot: Mutex<Option<Slot>>,
    blocked: AtomicBool,
    duration_ms: AtomicU32,
    #[cfg(target_os = "macos")]
    requests: Mutex<std::collections::VecDeque<MacRequest>>,
}

#[derive(Default, Clone)]
pub(crate) struct Surface {
    #[cfg(target_os = "macos")]
    first_commit_done: bool,
    next: Option<Rect>,
    shared: Arc<Shared>,
}

impl Surface {
    pub fn blocked(&self) -> bool {
        self.shared.blocked.load(Relaxed)
    }
    pub fn duration(&self) -> Option<f32> {
        let ms = self.shared.duration_ms.load(Relaxed);
        (ms > 0).then_some(ms as f32 / 1000.)
    }
    pub fn show(&mut self, scale: f32, rect: Rect) {
        let physical = Rect::from_min_max((rect.min * scale).round(), (rect.max * scale).round());
        if physical.is_finite() && physical.width() >= 200. && physical.height() >= 200. {
            self.next = Some(physical);
        }
    }
    pub fn commit(&mut self, frame: &Frame, visible: bool) {
        #[cfg(target_os = "linux")]
        let parent = {
            use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
            match frame.window_handle().map(|handle| handle.as_raw()) {
                Ok(RawWindowHandle::Xlib(window)) => window.window as _,
                Ok(RawWindowHandle::Xcb(window)) => u64::from(window.window.get()),
                _ => 0,
            }
        };
        #[cfg(target_os = "macos")]
        let parent = 1;
        let slot = self
            .next
            .take()
            .filter(|_| visible)
            .map(|rect| Slot { parent, rect });
        *self.shared.slot.lock().unwrap() = slot;
        #[cfg(target_os = "macos")]
        {
            if !self.first_commit_done {
                close(frame);
                self.first_commit_done = true;
            }
            let mut requests = std::mem::take(&mut *self.shared.requests.lock().unwrap());
            while let Some(request) = requests.pop_front() {
                super::macos::pump(frame, Some(request));
            }
            super::macos::pump(frame, None);
        }
    }
    fn slot(&self) -> Option<Slot> {
        *self.shared.slot.lock().unwrap()
    }
}

#[cfg(target_os = "linux")]
struct Backend {
    process: std::process::Child,
    input: std::process::ChildStdin,
}

#[cfg(target_os = "linux")]
impl Drop for Backend {
    fn drop(&mut self) {
        let _ = self.send(json!({"cmd":"quit"}));
        for _ in 0..10 {
            if matches!(self.process.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

#[cfg(target_os = "linux")]
impl Backend {
    fn open(
        _: &Surface,
        slot: Slot,
        video: &str,
        volume: u8,
        events: mpsc::SyncSender<String>,
    ) -> Result<Self, ()> {
        use std::{
            io::{BufRead, BufReader, Read},
            process::{Command, Stdio},
        };
        let mut process = Command::new(std::env::current_exe().map_err(|_| ())?)
            .arg("--sonexo-youtube")
            .env("GDK_BACKEND", "x11")
            .env("GDK_SCALE", "1")
            .env("GDK_DPI_SCALE", "1")
            .env_remove("SONEXO_YOUTUBE_CLIENT_SECRET")
            .env_remove("SONEXO_YOUTUBE_TOKEN")
            .env_remove("SONEXO_YOUTUBE_API_KEY")
            .env_remove("SONEXO_SPOTIFY_TOKEN")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| ())?;
        let mut output = BufReader::new(process.stdout.take().ok_or(())?);
        let input = process.stdin.take().ok_or(())?;
        let mut backend = Self { process, input };
        std::thread::spawn(move || loop {
            let mut line = String::new();
            if !matches!((&mut output).take(2049).read_line(&mut line), Ok(1..=2048))
                || !line.ends_with('\n')
                || events.send(line).is_err()
            {
                break;
            }
        });
        let mut init = Self::geometry(slot.rect);
        init["parent"] = json!(slot.parent);
        init["video"] = json!(video);
        init["volume"] = json!(volume);
        backend.send(init)?;
        Ok(backend)
    }
    fn geometry(r: Rect) -> Value {
        json!({"cmd":"rect","x":r.left() as i32,"y":r.top() as i32,"width":r.width() as i32,"height":r.height() as i32})
    }
    fn show(&mut self, r: Rect) -> Result<(), ()> {
        self.send(Self::geometry(r))
    }
    fn hide(&mut self) -> Result<(), ()> {
        self.send(json!({"cmd":"hide"}))
    }
    fn send(&mut self, cmd: Value) -> Result<(), ()> {
        use std::io::Write;
        writeln!(self.input, "{cmd}").map_err(|_| ())
    }
}

#[cfg(target_os = "macos")]
struct Backend(Arc<Shared>);
#[cfg(target_os = "macos")]
impl Backend {
    fn open(
        surface: &Surface,
        slot: Slot,
        video: &str,
        volume: u8,
        events: mpsc::SyncSender<String>,
    ) -> Result<Self, ()> {
        let mut backend = Self(surface.shared.clone());
        backend.post(MacRequest::Open {
            video: video.to_owned(),
            volume,
            events,
        })?;
        backend.show(slot.rect)?;
        Ok(backend)
    }
    fn post(&self, req: MacRequest) -> Result<(), ()> {
        let mut queue = self.0.requests.lock().map_err(|_| ())?;
        if queue.len() >= 128 {
            return Err(());
        }
        queue.push_back(req);
        Ok(())
    }
    fn show(&mut self, rect: Rect) -> Result<(), ()> {
        self.post(MacRequest::Show { rect })
    }
    fn hide(&mut self) -> Result<(), ()> {
        self.post(MacRequest::Hide)
    }
    fn send(&mut self, cmd: Value) -> Result<(), ()> {
        self.post(MacRequest::Command(cmd.to_string()))
    }
}

fn percent(vol: f32) -> u8 {
    (vol.clamp(0., 1.) * 100.).round() as u8
}

fn error(code: i64, en: bool) -> &'static str {
    let (es, eng) = match code {
        101 | 150 => (
            "YouTube no permite insertar este video. Elige otro en Audio.",
            "YouTube disabled embedding for this video. Choose another in Audio.",
        ),
        100 | 2 => (
            "Video no disponible. Elige otro en Audio.",
            "Video unavailable. Choose another in Audio.",
        ),
        153 => (
            "YouTube no pudo identificar el reproductor (153).",
            "YouTube could not identify the player (153).",
        ),
        5 => (
            "No se pudo reproducir el video. Revisa los códecs multimedia.",
            "Cannot play this video. Check your media codecs.",
        ),
        _ => (
            "No se pudo cargar YouTube en Sonexo. Revisa tu conexión.",
            "Could not load YouTube in Sonexo. Check your connection.",
        ),
    };
    if en {
        eng
    } else {
        es
    }
}

#[derive(Default)]
struct Playback {
    started: bool,
    paused: bool,
    ready: bool,
}

impl Playback {
    fn event(
        &mut self,
        msg: &Value,
        surface: &Surface,
        out: &Output<'_>,
        i: usize,
        en: bool,
        visible: bool,
    ) -> Result<bool, &'static str> {
        let event = msg["event"].as_str().unwrap_or("");
        match event {
            "error" => return Err(error(msg["code"].as_i64().unwrap_or_default(), en)),
            "ready" => self.ready = true,
            "blocked" => {
                self.ready = true;
                self.paused = true;
                surface.shared.blocked.store(true, Relaxed);
                let _ = out.state.send((true, None));
            }
            "ended" if self.started => {
                let _ = out.notices.send((Event::Ended(i), 0.));
                return Ok(true);
            }
            "playing" | "paused" | "buffering" => {
                self.ready = true;
                if !visible {
                    return Ok(false);
                }
                let seconds = |key: &str| {
                    msg[key]
                        .as_f64()
                        .filter(|v| (0.0..=86400.).contains(v))
                        .map(|s| s as f32)
                };
                if let Some(duration) = seconds("duration").filter(|d| *d > 0.) {
                    surface
                        .shared
                        .duration_ms
                        .store((duration * 1000.) as u32, Relaxed);
                }
                if let Some(sec) = seconds("position") {
                    out.position.store((sec * 1000.) as u32, Relaxed);
                }
                if event == "buffering" {
                    return Ok(false);
                }
                self.paused = event == "paused";
                surface
                    .shared
                    .blocked
                    .store(self.paused && !self.started, Relaxed);
                if !self.paused && !self.started {
                    self.started = true;
                    let _ = out
                        .notices
                        .send((Event::Started(i), surface.duration().unwrap_or_default()));
                }
                let level = msg["volume"]
                    .as_f64()
                    .filter(|v| (0.0..=100.).contains(v))
                    .map(|v| v as f32 / 100.);
                let _ = out.state.send((self.paused, level));
            }
            _ => {}
        }
        Ok(false)
    }
}

pub(crate) fn play(
    i: usize,
    track: &Track,
    en: bool,
    volume: f32,
    surface: Surface,
    out: &Output<'_>,
) -> Result<(), &'static str> {
    let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
    let unavailable = if cfg!(target_os = "linux") {
        tr(
            "YouTube necesita WebKitGTK 4.1 y X11 o XWayland.",
            "YouTube needs WebKitGTK 4.1 and X11 or XWayland.",
        )
    } else {
        tr(
            "No se pudo iniciar WebKit en macOS.",
            "Could not start WebKit on macOS.",
        )
    };
    let Some(id) = services::youtube(track)
        .ok()
        .and_then(|id| services::video_id(&id))
    else {
        return Err(tr(
            "No se encontró el video. Pega su enlace en Audio → Video de YouTube.",
            "Video not found. Paste its link under Audio → YouTube video.",
        ));
    };
    let mut playback = Playback::default();
    let (tx, rx) = mpsc::sync_channel(32);
    let mut volume = percent(volume);
    let waiting = Instant::now();
    let initial = loop {
        match out.commands.recv_timeout(Duration::from_millis(20)) {
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
            Ok(Command::Volume(v)) => volume = percent(v),
            Ok(Command::Pause(p)) => playback.paused = p,
            _ => {}
        }
        if let Some(slot) = surface.slot() {
            break slot;
        }
        if waiting.elapsed() > Duration::from_secs(30) {
            return Err(unavailable);
        }
    };
    if initial.parent == 0 {
        return Err(unavailable);
    }
    let mut backend = Backend::open(&surface, initial, &id, volume, tx).map_err(|_| unavailable)?;
    let mut last = Some(initial);
    let mut since = Instant::now();
    loop {
        let slot = surface.slot();
        let send = |backend: &mut Backend, msg| backend.send(msg).map_err(|_| unavailable);
        if slot != last {
            if let Some(s) = slot {
                backend.show(s.rect).map_err(|_| unavailable)?;
                if last.is_none() {
                    since = Instant::now();
                    if !playback.paused {
                        send(&mut backend, json!({"cmd":"play"}))?;
                    }
                }
            } else {
                send(&mut backend, json!({"cmd":"pause"}))?;
                backend.hide().map_err(|_| unavailable)?;
                let _ = out.state.send((true, None));
            }
            last = slot;
        }
        for _ in 0..32 {
            match out.commands.try_recv() {
                Err(TryRecvError::Disconnected) => return Ok(()),
                Err(TryRecvError::Empty) => break,
                Ok(Command::Pause(paused)) => {
                    playback.paused = paused;
                    if slot.is_some() {
                        send(&mut backend, json!({"cmd":if paused{"pause"}else{"play"}}))?;
                        since = Instant::now();
                    }
                }
                Ok(Command::Seek(value)) if slot.is_some() => {
                    send(&mut backend, json!({"cmd":"seek","value":value}))?
                }
                Ok(Command::Volume(v)) => {
                    volume = percent(v);
                    send(&mut backend, json!({"cmd":"volume","value":volume}))?;
                }
                _ => {}
            }
        }
        match rx.recv_timeout(Duration::from_millis(35)) {
            Ok(line) => {
                let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if playback.event(&msg, &surface, out, i, en, slot.is_some())? {
                    return Ok(());
                }
                if msg["event"] == "ready" {
                    since = Instant::now();
                    send(&mut backend, json!({"cmd":"volume","value":volume}))?;
                    if playback.paused || slot.is_none() {
                        send(&mut backend, json!({"cmd":"pause"}))?;
                    }
                }
            }
            Err(RecvTimeoutError::Disconnected) => return Err(unavailable),
            Err(RecvTimeoutError::Timeout) => {}
        }
        if slot.is_some() && !playback.started {
            if !playback.ready && since.elapsed() > Duration::from_secs(25) {
                return Err(error(0, en));
            }
            if playback.ready && !surface.blocked() && since.elapsed() > Duration::from_secs(5) {
                surface.shared.blocked.store(true, Relaxed);
                playback.paused = true;
                let _ = out.state.send((true, None));
            }
        }
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn close(frame: &Frame) {
    super::macos::pump(frame, Some(MacRequest::Close));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_confirmed_playback_starts_and_advances_a_song() {
        let (_tx, commands) = mpsc::channel();
        let (state, changes) = mpsc::channel();
        let (notices, events) = mpsc::channel();
        let position = AtomicU32::default();
        let out = Output {
            commands,
            notices: &notices,
            position: &position,
            state,
        };
        let surface = Surface::default();
        let mut playback = Playback::default();
        let mut event =
            |msg: Value, visible| playback.event(&msg, &surface, &out, 2, false, visible);
        for status in ["ready", "blocked", "ended"] {
            assert!(!event(json!({"event":status}), true).unwrap());
        }
        assert!(surface.blocked());
        let playing = json!({"event":"playing","position":22.75,"duration":239,"volume":60});
        assert!(!event(playing.clone(), false).unwrap());
        assert!(events.try_recv().is_err());
        for _ in 0..2 {
            assert!(!event(playing.clone(), true).unwrap());
        }
        assert!(!surface.blocked());
        assert_eq!(events.try_recv(), Ok((Event::Started(2), 239.)));
        assert_eq!(position.load(Relaxed), 22750);
        assert_eq!(changes.try_iter().last(), Some((false, Some(0.6))));
        assert!(event(json!({"event":"ended"}), true).unwrap());
        assert_eq!(events.try_recv(), Ok((Event::Ended(2), 0.)));
        assert!(events.try_recv().is_err());
        assert!(event(json!({"event":"error","code":150}), true).is_err());
    }
}
