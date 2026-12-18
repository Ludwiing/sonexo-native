//! Session-local channel to an official, visible player. Neither a URL opening
//! nor a successful network request counts as a listen.
#[cfg(target_os = "macos")]
use super::macos::pump;
#[cfg(target_os = "windows")]
use super::windows::pump;
use super::{Command, Event, Output};

use super::queue::Request;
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
#[cfg(target_os = "macos")]
pub(super) use WidgetRequest as MacRequest;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Slot {
    parent: u64,
    rect: Rect,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(super) enum WidgetRequest {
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
    art: AtomicBool,
    buffering: AtomicBool,
    resolved: AtomicBool,
    next_song: Mutex<Option<Request>>,
    /// Crossfade. The UI offers the prepared successor, the worker asks for
    /// a layout with room for two visible players and the UI confirms it.
    blend: Mutex<Option<Request>>,
    blend_ok: AtomicBool,
    blending: AtomicBool,
    blend_shown: AtomicBool,
    blend_index: Mutex<Option<usize>>,
    duration_ms: AtomicU32,
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    requests: Mutex<std::collections::VecDeque<WidgetRequest>>,
}

#[derive(Default, Clone)]
pub(crate) struct Surface {
    #[cfg(target_os = "linux")]
    pub(crate) renderer: Renderer,
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    first_commit_done: bool,
    next: Option<Rect>,
    next_blend: bool,
    shared: Arc<Shared>,
}

/// Seconds the incoming song needs to fade in.
pub(crate) const BLEND_SECONDS: f32 = 5.;

#[cfg(target_os = "linux")]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub(crate) enum Renderer {
    #[default]
    Shared,
    Software,
    System,
}

#[cfg(target_os = "linux")]
impl Renderer {
    fn configure(self, child: &mut std::process::Command) {
        // Apply before the WebKit loader starts, without changing the Rust
        // scene, the desktop session or any other app. Retain composition and
        // avoid exporting a GPU buffer between different graphics devices.
        if self == Self::System {
            return;
        }
        child
            .env_remove("WEBKIT_DISABLE_DMABUF_RENDERER")
            .env_remove("WEBKIT_FORCE_DMABUF_RENDERER")
            .env("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "1")
            .env("WEBKIT_GST_DISABLE_GL_SINK", "1")
            .env("WEBKIT_GST_DMABUF_SINK_DISABLED", "1");
        if self == Self::Software {
            child
                .env("LIBGL_ALWAYS_SOFTWARE", "1")
                .env("GSK_RENDERER", "cairo");
        }
    }
}

#[cfg(all(test, target_os = "linux"))]
#[test]
fn linux_video_modes_are_scoped_to_the_player_child() {
    use std::collections::HashMap;
    let options = |renderer: Renderer| {
        let mut child = std::process::Command::new("sonexo-native");
        renderer.configure(&mut child);
        child
            .get_envs()
            .map(|(k, v)| {
                (
                    k.to_str().unwrap().to_owned(),
                    v.map(|s| s.to_str().unwrap().to_owned()),
                )
            })
            .collect::<HashMap<_, _>>()
    };
    let shared = options(Renderer::default());
    assert_eq!(
        shared["WEBKIT_DMABUF_RENDERER_FORCE_SHM"].as_deref(),
        Some("1")
    );
    assert_eq!(shared["WEBKIT_GST_DISABLE_GL_SINK"].as_deref(), Some("1"));
    assert_eq!(shared["WEBKIT_DISABLE_DMABUF_RENDERER"], None);
    assert!(!shared.contains_key("LIBGL_ALWAYS_SOFTWARE"));
    assert!(!shared.contains_key("WEBKIT_DISABLE_COMPOSITING_MODE"));
    let software = options(Renderer::Software);
    assert_eq!(software["LIBGL_ALWAYS_SOFTWARE"].as_deref(), Some("1"));
    assert_eq!(software["GSK_RENDERER"].as_deref(), Some("cairo"));
    assert!(options(Renderer::System).is_empty());
}

impl Surface {
    #[cfg(target_os = "linux")]
    pub fn with_renderer(renderer: Renderer) -> Self {
        Self {
            renderer,
            ..Self::default()
        }
    }
    pub fn buffering(&self) -> bool {
        self.shared.buffering.load(Relaxed)
    }
    pub fn album_art(&self) -> bool {
        self.shared.art.load(Relaxed)
    }
    pub fn resolved(&self) -> bool {
        self.shared.resolved.load(Relaxed)
    }
    pub fn queue(&self, request: Request) {
        self.shared.resolved.store(false, Relaxed);
        self.shared.duration_ms.store(0, Relaxed);
        self.shared.blocked.store(false, Relaxed);
        *self.shared.next_song.lock().unwrap() = Some(request);
    }
    fn presentation(&self, art: bool) {
        self.shared.art.store(art, Relaxed);
        self.shared.resolved.store(true, Relaxed);
    }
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
            self.next_blend = false;
        }
    }
    /// Show the crossfade layout. Each half of `rect` must stay at least
    /// 200 × 200 physical pixels, the minimum YouTube allows.
    pub fn show_blend(&mut self, scale: f32, rect: Rect) {
        let physical = Rect::from_min_max((rect.min * scale).round(), (rect.max * scale).round());
        if physical.is_finite() && (physical.width() - 8.) / 2. >= 200. && physical.height() >= 200.
        {
            self.next = Some(physical);
            self.next_blend = true;
        }
    }
    /// The UI can lay out two players side by side right now.
    pub fn allow_blend(&self, ok: bool) {
        self.shared.blend_ok.store(ok, Relaxed);
    }
    pub fn blending(&self) -> bool {
        self.shared.blending.load(Relaxed)
    }
    /// Hand the prepared successor to the worker for a crossfade.
    pub fn offer_blend(&self, request: Request) -> Option<Request> {
        let mut slot = self.shared.blend.lock().unwrap();
        if slot.is_some() {
            return Some(request);
        }
        *slot = Some(request);
        None
    }
    /// Take back an offer the worker has not used, for an ordinary load.
    pub fn reclaim_blend(&self) -> Option<Request> {
        self.shared.blend.lock().unwrap().take()
    }
    /// The successor `index` is already fading in. The UI adopts it without
    /// loading it again.
    pub fn adopt_blend(&self, index: usize) -> bool {
        let mut slot = self.shared.blend_index.lock().unwrap();
        if *slot == Some(index) {
            *slot = None;
            return true;
        }
        false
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
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        let parent = 1;
        let slot = self
            .next
            .take()
            .filter(|_| visible)
            .map(|rect| Slot { parent, rect });
        self.shared
            .blend_shown
            .store(slot.is_some() && self.next_blend, Relaxed);
        *self.shared.slot.lock().unwrap() = slot;
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            if !self.first_commit_done {
                close(frame);
                self.first_commit_done = true;
            }
            let mut requests = std::mem::take(&mut *self.shared.requests.lock().unwrap());
            while let Some(request) = requests.pop_front() {
                pump(frame, Some(request));
            }
            pump(frame, None);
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
        surface: &Surface,
        slot: Slot,
        video: &str,
        volume: u8,
        events: mpsc::SyncSender<String>,
    ) -> Result<Self, ()> {
        use std::{
            io::{BufRead, BufReader, Read},
            process::{Command, Stdio},
        };
        let mut command = Command::new(std::env::current_exe().map_err(|_| ())?);
        surface.renderer.configure(&mut command);
        let mut process = command
            .arg("--sonexo-youtube")
            .env("GDK_BACKEND", "x11")
            .env_remove("WAYLAND_DISPLAY")
            .env_remove("WAYLAND_SOCKET")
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

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct Backend(Arc<Shared>);
#[cfg(any(target_os = "macos", target_os = "windows"))]
impl Backend {
    fn open(
        surface: &Surface,
        slot: Slot,
        video: &str,
        volume: u8,
        events: mpsc::SyncSender<String>,
    ) -> Result<Self, ()> {
        let mut backend = Self(surface.shared.clone());
        backend.post(WidgetRequest::Open {
            video: video.to_owned(),
            volume,
            events,
        })?;
        backend.show(slot.rect)?;
        Ok(backend)
    }
    fn post(&self, req: WidgetRequest) -> Result<(), ()> {
        let mut queue = self.0.requests.lock().map_err(|_| ())?;
        if queue.len() >= 128 {
            return Err(());
        }
        queue.push_back(req);
        Ok(())
    }
    fn show(&mut self, rect: Rect) -> Result<(), ()> {
        self.post(WidgetRequest::Show { rect })
    }
    fn hide(&mut self) -> Result<(), ()> {
        self.post(WidgetRequest::Hide)
    }
    fn send(&mut self, cmd: Value) -> Result<(), ()> {
        self.post(WidgetRequest::Command(cmd.to_string()))
    }
}

fn percent(vol: f32) -> u8 {
    (vol.clamp(0., 1.) * 100.).round() as u8
}

fn error(code: i64, en: bool) -> &'static str {
    let (es, eng) = match code {
        -41 => (
            "Falta WebKitGTK. Abre Audio para ver cómo instalarlo.",
            "WebKitGTK is missing. See Audio for installation help.",
        ),
        -42 => (
            "No hay una pantalla X11 disponible. Activa XWayland y vuelve a abrir Sonexo.",
            "No X11 display is available. Enable XWayland and restart Sonexo.",
        ),
        -43 => (
            "La versión de GTK o WebKitGTK es incompatible. Revisa las dependencias en Audio.",
            "GTK or WebKitGTK is incompatible. Check the dependencies in Audio.",
        ),
        -44 => (
            "El video no cabe en la ventana. Amplía Sonexo y vuelve a intentarlo.",
            "The video does not fit in this window. Enlarge Sonexo and try again.",
        ),
        -45 => (
            "WebKitGTK se detuvo al mostrar el video. Revisa los controladores gráficos.",
            "WebKitGTK stopped while rendering the video. Check your graphics drivers.",
        ),
        -46 => (
            "No se pudo insertar el video en la ventana X11 de Sonexo.",
            "Could not attach the video to Sonexo’s X11 window.",
        ),
        -47 => (
            "El video requiere X11. Activa XWayland y abre Sonexo sin SONEXO_NATIVE_WAYLAND.",
            "Video needs X11. Enable XWayland and start Sonexo without SONEXO_NATIVE_WAYLAND.",
        ),
        -1 => (
            "Instala Microsoft Edge WebView2 Runtime y vuelve a abrir Sonexo.",
            "Install Microsoft Edge WebView2 Runtime and restart Sonexo.",
        ),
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

// A helper can report its problem, exit, and close stdin just before
// the next UI command. Let the stdout reader deliver that last event.
// This runs only on the playback worker, never the application thread.
fn final_error(rx: &mpsc::Receiver<String>, en: bool) -> Option<&'static str> {
    let until = Instant::now() + Duration::from_millis(180);
    while Instant::now() < until {
        let line = rx
            .recv_timeout(until.saturating_duration_since(Instant::now()))
            .ok()?;
        if let Ok(msg) = serde_json::from_str::<Value>(&line) {
            if msg["event"] == "error" {
                return Some(error(msg["code"].as_i64().unwrap_or_default(), en));
            }
        }
    }
    None
}

#[derive(Default)]
struct Playback {
    started: bool,
    paused: bool,
    ready: bool,
    ended: bool,
    serial: u64,
}

impl Playback {
    fn accepts(&self, msg: &Value) -> bool {
        !self.ended && msg["serial"].as_u64().is_none_or(|s| s == self.serial)
    }
    fn load(&mut self, video: &str, surface: &Surface, position: &AtomicU32) -> Value {
        *self = Self {
            serial: self.serial + 1,
            ready: true,
            ..Self::default()
        };
        surface.shared.blocked.store(false, Relaxed);
        surface.shared.duration_ms.store(0, Relaxed);
        position.store(0, Relaxed);
        json!({"cmd":"load","value":video,"serial":self.serial})
    }
    /// Like load, but the page fades the new song in next to the old one.
    fn blend(&mut self, video: &str, surface: &Surface, position: &AtomicU32) -> Value {
        let mut msg = self.load(video, surface, position);
        msg["cmd"] = "blend".into();
        msg["seconds"] = BLEND_SECONDS.into();
        msg
    }
    fn event(
        &mut self,
        msg: &Value,
        surface: &Surface,
        out: &Output<'_>,
        i: usize,
        en: bool,
        visible: bool,
    ) -> Result<bool, &'static str> {
        if !self.accepts(msg) {
            return Ok(false);
        }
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
                self.ended = true;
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
                surface
                    .shared
                    .buffering
                    .store(event == "buffering", Relaxed);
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

#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    /// Asked the UI for the two-player layout at this instant.
    Layout(Instant),
    /// Both players are on screen and the volumes are crossing.
    Running,
}

/// One crossfade per song: take the offered successor, resolve it, wait for
/// room for two visible players, then hand the queue over.
#[derive(Default)]
struct Blend {
    phase: Phase,
    next: Option<(Request, Option<super::queue::Recording>)>,
    /// Skip further attempts for this song after one failed.
    tried: bool,
}

impl Blend {
    fn running(&self) -> bool {
        matches!(self.phase, Phase::Running)
    }

    #[allow(clippy::too_many_arguments)]
    fn step(
        &mut self,
        surface: &Surface,
        request: &mut Request,
        recording: &mut super::queue::Recording,
        playback: &mut Playback,
        left: Option<f32>,
        visible: bool,
        position: &AtomicU32,
        en: bool,
    ) -> Option<(usize, Value)> {
        let shared = &surface.shared;
        match self.phase {
            Phase::Idle => {
                let left = left.filter(|l| *l > 0. && *l <= BLEND_SECONDS + 3.)?;
                if self.tried || !visible || !playback.started || playback.ended || playback.paused
                {
                    return None;
                }
                if self.next.is_none() {
                    self.next = shared.blend.lock().unwrap().take().map(|r| (r, None));
                }
                let (next, resolved) = self.next.as_mut()?;
                if resolved.is_none() {
                    match next.poll(en) {
                        Ok(r) => *resolved = r,
                        Err(_) => {
                            self.next = None;
                            self.tried = true;
                            return None;
                        }
                    }
                }
                if left <= BLEND_SECONDS && resolved.is_some() && shared.blend_ok.load(Relaxed) {
                    shared.blending.store(true, Relaxed);
                    self.phase = Phase::Layout(Instant::now());
                }
                None
            }
            Phase::Layout(at) => {
                if shared.blend_shown.load(Relaxed) && visible && !playback.paused {
                    let (next, resolved) = self.next.take()?;
                    let old = request.index;
                    *request = next;
                    *recording = resolved?;
                    *shared.blend_index.lock().unwrap() = Some(request.index);
                    self.phase = Phase::Running;
                    return Some((old, playback.blend(&recording.video, surface, position)));
                }
                if at.elapsed() > Duration::from_millis(1500) || playback.paused || playback.ended {
                    // No room for two players: keep the ordinary handoff.
                    shared.blending.store(false, Relaxed);
                    self.release(surface);
                    self.tried = true;
                    self.phase = Phase::Idle;
                }
                None
            }
            Phase::Running => None,
        }
    }

    /// Give an unused successor back so the UI can load it normally.
    fn release(&mut self, surface: &Surface) {
        if let Some((next, _)) = self.next.take() {
            let mut slot = surface.shared.blend.lock().unwrap();
            if slot.is_none() {
                *slot = Some(next);
            }
        }
    }

    fn finish(&mut self, surface: &Surface, recording: &super::queue::Recording) {
        surface.shared.blending.store(false, Relaxed);
        surface.presentation(recording.art);
        *self = Self::default();
    }

    fn cancel(&mut self, surface: &Surface) {
        surface.shared.blending.store(false, Relaxed);
        surface.shared.blend_index.lock().unwrap().take();
        self.release(surface);
        *self = Self::default();
    }
}

pub(crate) fn play(
    request: &mut Request,
    en: bool,
    volume: f32,
    surface: Surface,
    out: &Output<'_>,
) -> Result<(), &'static str> {
    let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
    let unavailable = if cfg!(target_os = "linux") {
        tr(
            "No se pudo iniciar el reproductor. Revisa WebKitGTK y X11 en Audio.",
            "Could not start the player. Check WebKitGTK and X11 in Audio.",
        )
    } else if cfg!(target_os = "windows") {
        tr(
            "No se pudo iniciar WebView2 en Sonexo. Revisa Microsoft Edge WebView2 Runtime.",
            "Could not start WebView2 in Sonexo. Check Microsoft Edge WebView2 Runtime.",
        )
    } else {
        tr(
            "No se pudo iniciar WebKit en macOS.",
            "Could not start WebKit on macOS.",
        )
    };
    let mut recording = request.resolve(en)?;
    surface.presentation(recording.art);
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
            return Err(error(-44, en));
        }
    };
    if initial.parent == 0 {
        return Err(error(-47, en));
    }
    let broken = |()| final_error(&rx, en).unwrap_or(unavailable);
    let mut backend =
        Backend::open(&surface, initial, &recording.video, volume, tx).map_err(broken)?;
    let mut last = Some(initial);
    let mut resolving = false;
    let mut change = false;
    let mut since = Instant::now();
    // Never leave the UI in the two-player layout after this worker stops.
    struct Layout(Arc<Shared>);
    impl Drop for Layout {
        fn drop(&mut self) {
            self.0.blending.store(false, Relaxed);
            self.0.blend_shown.store(false, Relaxed);
        }
    }
    let _layout = Layout(surface.shared.clone());
    let mut blend = Blend::default();
    loop {
        let slot = surface.slot();
        let send = |backend: &mut Backend, msg| backend.send(msg).map_err(broken);
        if slot != last {
            if let Some(s) = slot {
                backend.show(s.rect).map_err(broken)?;
                if last.is_none() {
                    since = Instant::now();
                    if !playback.paused && !playback.ended && !change {
                        send(&mut backend, json!({"cmd":"play"}))?;
                    }
                }
            } else {
                send(&mut backend, json!({"cmd":"pause"}))?;
                backend.hide().map_err(broken)?;
                let _ = out.state.send((true, None));
            }
            last = slot;
        }
        for _ in 0..32 {
            match out.commands.try_recv() {
                Err(TryRecvError::Disconnected) => return Ok(()),
                Err(TryRecvError::Empty) => break,
                Ok(Command::Pause(paused)) if !playback.ended => {
                    playback.paused = paused;
                    if slot.is_some() {
                        send(&mut backend, json!({"cmd":if paused{"pause"}else{"play"}}))?;
                        since = Instant::now();
                    }
                }
                Ok(Command::Seek(value)) if slot.is_some() && !playback.ended => {
                    send(&mut backend, json!({"cmd":"seek","value":value}))?
                }
                Ok(Command::Volume(v)) => {
                    volume = percent(v);
                    send(&mut backend, json!({"cmd":"volume","value":volume}))?;
                }
                _ => {}
            }
        }
        // Crossfade into the prepared successor during the last seconds.
        let left = surface
            .duration()
            .map(|d| d - out.position.load(Relaxed) as f32 / 1000.);
        if let Some((old, msg)) = blend.step(
            &surface,
            request,
            &mut recording,
            &mut playback,
            left,
            slot.is_some(),
            out.position,
            en,
        ) {
            send(&mut backend, msg)?;
            since = Instant::now();
            // The Rust queue moves on now; the new song reports Started
            // once its player actually plays.
            let _ = out.notices.send((Event::Ended(old), 0.));
        }
        if playback.ended {
            blend.release(&surface);
        }
        // Ended is a request to the Rust queue, not permission to start
        // a speculative result. Keep one WebView alive until the UI picks
        // the actual successor, changes sources or drops the channel. The UI
        // also queues a different song during a crossfade.
        if (playback.ended || blend.running()) && !resolving && !change {
            if let Some(next) = surface.shared.next_song.lock().unwrap().take() {
                *request = next;
                resolving = true;
            }
        }
        if resolving {
            if let Some(next) = request.poll(en)? {
                recording = next;
                surface.presentation(recording.art);
                resolving = false;
                change = true;
            }
        }
        if change && slot.is_some() {
            // A load ends any crossfade at once.
            blend.cancel(&surface);
            let msg = playback.load(&recording.video, &surface, out.position);
            send(&mut backend, msg)?;
            change = false;
            since = Instant::now();
        }
        match rx.recv_timeout(Duration::from_millis(if playback.ended { 12 } else { 35 })) {
            Ok(line) => {
                let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if !playback.accepts(&msg) {
                    continue;
                }
                if msg["event"] == "blended" {
                    blend.finish(&surface, &recording);
                    continue;
                }
                if msg["event"] == "error" {
                    blend.cancel(&surface);
                }
                if msg["event"] == "error"
                    && !playback.started
                    && recording.alternative(msg["code"].as_i64().unwrap_or_default())
                {
                    surface.presentation(false);
                    playback.ended = true;
                    change = true;
                    continue;
                }
                if playback.event(&msg, &surface, out, request.index, en, slot.is_some())? {
                    continue;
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
        if slot.is_some() && !playback.started && !playback.ended {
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

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) fn close(frame: &Frame) {
    pump(frame, Some(WidgetRequest::Close));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blend_layout_needs_two_minimum_frames_and_is_adopted_once() {
        let mut surface = Surface::default();
        let r =
            |w: f32| Rect::from_min_size(eframe::egui::pos2(10., 10.), eframe::egui::vec2(w, 232.));
        // Two halves of 200 px plus the 8 px gap.
        surface.show_blend(1., r(407.));
        assert!(surface.next.is_none());
        surface.show_blend(1., r(408.));
        assert!(surface.next.is_some() && surface.next_blend);
        surface.show(1., r(232.));
        assert!(!surface.next_blend);
        surface.allow_blend(true);
        assert!(surface.shared.blend_ok.load(Relaxed));
        assert!(!surface.blending());
        *surface.shared.blend_index.lock().unwrap() = Some(7);
        assert!(!surface.adopt_blend(6));
        assert!(surface.adopt_blend(7));
        assert!(!surface.adopt_blend(7));
        assert!(surface.reclaim_blend().is_none());
    }

    #[test]
    fn child_diagnostic_survives_broken_pipe_and_omits_untrusted_text() {
        for (code, hint) in [
            (-1, "WebView2"),
            (-41, "WebKitGTK"),
            (-42, "XWayland"),
            (-43, "GTK"),
            (-44, "Sonexo"),
            (-45, "WebKitGTK"),
            (-46, "X11"),
            (-47, "SONEXO_NATIVE_WAYLAND"),
        ] {
            for en in [false, true] {
                let (tx, rx) = mpsc::sync_channel(3);
                tx.send("unparsed data".into()).unwrap();
                tx.send(json!({"event":"ready"}).to_string()).unwrap();
                tx.send(json!({"event":"error", "code":code, "message":"ignored"}).to_string())
                    .unwrap();
                drop(tx);
                let message = final_error(&rx, en).unwrap();
                assert!(message.contains(hint), "{message}");
                assert!(!message.contains("ignored"));
                assert!(final_error(&rx, en).is_none());
            }
        }
    }

    #[test]
    fn only_valid_physical_video_bounds_are_committed() {
        use eframe::egui::{pos2, vec2};
        let mut surface = Surface::default();
        let area = Rect::from_min_size(pos2(12., 32.), vec2(356., 200.));
        for scale in [f32::NAN, f32::INFINITY, -1., 0., 0.75] {
            surface.show(scale, area);
            assert!(surface.next.is_none());
        }
        surface.show(1.5, area);
        assert_eq!(
            surface.next,
            Some(Rect::from_min_size(pos2(18., 48.), vec2(534., 300.)))
        );
    }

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
        assert!(!event(json!({"event":"ended"}), true).unwrap());
        assert!(events.try_recv().is_err());
        let cmd = playback.load("87DbU_dHJTg", &surface, &position);
        assert_eq!(cmd, json!({"cmd":"load","serial":1,"value":"87DbU_dHJTg"}));
        assert_eq!(position.load(Relaxed), 0);
        assert_eq!(surface.duration(), None);
        let mut next = |msg: Value| playback.event(&msg, &surface, &out, 3, false, true);
        for status in ["playing", "ended", "error", "blocked"] {
            assert!(!next(json!({"serial":0,"event":status})).unwrap());
        }
        assert!(!surface.blocked() && events.try_recv().is_err());
        assert!(!next(json!({"serial":1,"event":"playing","duration":190})).unwrap());
        assert_eq!(events.try_recv(), Ok((Event::Started(3), 190.)));
        assert!(next(json!({"event":"error","code":150})).is_err());
    }
}
