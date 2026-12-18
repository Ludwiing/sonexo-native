//! Native playback. A session owns its output stream and a private event channel.
//! Replacing or stopping it also disconnects any old request, even for the same ID.
use reqwest::{blocking::Client, redirect::Policy, Url};
use rodio::{buffer::SamplesBuffer, OutputStream, OutputStreamHandle, Sink, Source};
use std::{
    fs::File,
    io::{Cursor, Read},
    path::Path,
    sync::{
        atomic::{AtomicU32, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, Sender, TryRecvError},
        Arc,
    },
    thread,
    time::Duration,
};
mod decode;

#[derive(Debug, PartialEq)]
pub enum Event {
    Started(usize),
    Ended(usize),
    Error(usize, String),
    External(String),
    VideoError(usize, String),
}

type Plan = Option<(usize, String)>;
type RemoteUpdates = Receiver<(bool, Option<f32>)>;

pub(crate) enum Command {
    Pause(bool),
    Seek(f32),
    Volume(f32),
    Next(usize, Plan),
}

struct Session {
    commands: Sender<Command>,
    notices: Receiver<(Event, f32)>,
    position_ms: Arc<AtomicU32>,
    remote: Option<RemoteUpdates>,
}

pub struct Audio {
    pub current: Option<usize>,
    pub paused: bool,
    pub loading: bool,
    pub elapsed: f32,
    pub duration: f32,
    pub volume: f32,
    pub youtube: Option<crate::youtube::Source>,
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    surface: Option<crate::youtube::embedded::Surface>,
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    video_plan: Option<crate::youtube::queue::Request>,
    /// Successor handed to the player for a crossfade.
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    blend_offered: Option<usize>,
    between_videos: bool,
    clock: VideoClock,
    next: Plan,
    session: Option<Session>,
}

impl Default for Audio {
    fn default() -> Self {
        Self {
            current: None,
            paused: false,
            loading: false,
            elapsed: 0.0,
            duration: 0.0,
            volume: 0.75,
            youtube: None,
            #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
            surface: None,
            #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
            video_plan: None,
            #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
            blend_offered: None,
            between_videos: false,
            clock: Default::default(),
            next: None,
            session: None,
        }
    }
}

// Interpolate only the animation clock between the official player's
// position reports. Never infer completion or credit a play from this clock.
#[derive(Default)]
struct VideoClock {
    sample: Option<(f32, std::time::Instant)>,
}

impl VideoClock {
    fn position(&mut self, seconds: f32, running: bool, now: std::time::Instant) -> f32 {
        if !running {
            self.sample = None;
            return seconds;
        }
        let (last, at) = self.sample.get_or_insert((seconds, now));
        if *last != seconds {
            *last = seconds;
            *at = now;
        }
        seconds + now.saturating_duration_since(*at).as_secs_f32().min(0.32)
    }
}

impl Audio {
    pub fn visual_position(&mut self) -> f32 {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if let Some(surface) = &self.surface {
            return self
                .clock
                .position(
                    self.elapsed,
                    !self.paused && !self.loading && !surface.buffering(),
                    std::time::Instant::now(),
                )
                .min(self.duration.max(0.));
        }
        self.elapsed
    }

    pub fn album_art(&self) -> bool {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        return self.youtube == Some(crate::youtube::Source::Music)
            && self
                .surface
                .as_ref()
                .is_some_and(|s| !s.resolved() || s.album_art());
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        false
    }

    pub fn video_fallback(&self) -> bool {
        self.embedded() && self.youtube == Some(crate::youtube::Source::Music) && !self.album_art()
    }

    pub fn video_unavailable(&self) -> bool {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        return self.video_plan.as_ref().is_some_and(|r| r.unavailable());
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        false
    }

    pub fn prepare_video(
        &mut self,
        index: usize,
        track: &crate::model::Track,
        source: crate::youtube::Source,
    ) {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if self.embedded()
            && self.youtube == Some(source)
            && self.blend_offered != Some(index)
            && !self
                .video_plan
                .as_ref()
                .is_some_and(|r| r.matches(index, track, source))
        {
            self.video_plan = Some(crate::youtube::queue::Request::new(index, track, source));
        }
    }

    /// Let the player crossfade into the prepared successor `index`.
    pub fn offer_blend(&mut self, index: usize) {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if self.blend_offered != Some(index) {
            if let (Some(surface), Some(plan)) = (&self.surface, self.video_plan.take()) {
                if plan.index != index {
                    self.video_plan = Some(plan);
                } else if let Some(back) = surface.offer_blend(plan) {
                    self.video_plan = Some(back);
                } else {
                    self.blend_offered = Some(index);
                }
            }
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        let _ = index;
    }

    /// True while two players share the video area for a crossfade.
    pub fn blending(&self) -> bool {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        return self.surface.as_ref().is_some_and(|s| s.blending());
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        false
    }

    /// Whether the UI has room to show two players side by side.
    pub fn allow_blend(&self, ok: bool) {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if let Some(surface) = &self.surface {
            surface.allow_blend(ok);
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        let _ = ok;
    }

    pub fn play(&mut self, id: usize, source: String) {
        let volume = self.volume;
        self.launch(id, None, move |rx, tx, position| {
            run(id, source, volume, rx, tx, position)
        });
    }

    pub fn play_spotify(&mut self, id: usize, track: &crate::model::Track) {
        let track = track.clone();
        let (state, updates) = mpsc::channel();
        self.launch(id, Some(updates), move |rx, tx, position| {
            crate::connect::run(id, &track, rx, tx, position, state)
        });
    }

    pub fn play_youtube(
        &mut self,
        id: usize,
        track: &crate::model::Track,
        source: crate::youtube::Source,
        en: bool,
        #[cfg(target_os = "linux")] renderer: crate::youtube::embedded::Renderer,
    ) {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        {
            use crate::youtube::{embedded, queue::Request};
            #[cfg(target_os = "linux")]
            let same_mode = self
                .surface
                .as_ref()
                .is_some_and(|s| s.renderer == renderer);
            #[cfg(not(target_os = "linux"))]
            let same_mode = true;
            let continuing = same_mode && self.between_videos && self.youtube == Some(source);
            self.blend_offered = None;
            // The successor is already fading in next to the old song.
            if continuing {
                if let (Some(surface), Some(_)) = (&self.surface, &self.session) {
                    if surface.adopt_blend(id) {
                        self.between_videos = false;
                        self.current = Some(id);
                        self.loading = true;
                        self.paused = false;
                        self.elapsed = 0.;
                        self.duration = 0.;
                        self.clock = Default::default();
                        return;
                    }
                }
            }
            let reclaimed = self
                .surface
                .as_ref()
                .and_then(|s| s.reclaim_blend())
                .filter(|r| r.matches(id, track, source));
            let mut request = self
                .video_plan
                .take()
                .filter(|r| r.matches(id, track, source))
                .or(reclaimed)
                .unwrap_or_else(|| Request::new(id, track, source));
            if continuing {
                if let (Some(surface), Some(session)) = (&self.surface, &self.session) {
                    self.between_videos = false;
                    self.current = Some(id);
                    self.loading = true;
                    self.paused = false;
                    self.elapsed = 0.;
                    self.duration = 0.;
                    self.clock = Default::default();
                    session.position_ms.store(0, Ordering::Relaxed);
                    surface.queue(request);
                    return;
                }
            }
            #[cfg(target_os = "linux")]
            let surface = embedded::Surface::with_renderer(renderer);
            #[cfg(not(target_os = "linux"))]
            let surface = embedded::Surface::default();
            let remote = surface.clone();
            let volume = self.volume;
            let (state, updates) = mpsc::channel();
            self.launch(id, Some(updates), move |commands, notices, position| {
                let out = crate::youtube::Output {
                    commands,
                    notices,
                    position,
                    state,
                };
                if let Err(message) = embedded::play(&mut request, en, volume, remote, &out) {
                    let _ =
                        notices.send((Event::VideoError(request.index, message.to_owned()), 0.));
                }
                Ok(())
            });
            self.surface = Some(surface);
            self.youtube = Some(source);
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        {
            let _ = track;
            self.launch(id, None, move |_, notices, _| {
                let message = if en {
                    "In-app video is unavailable on this platform."
                } else {
                    "El video integrado no está disponible en esta plataforma."
                };
                let _ = notices.send((Event::VideoError(id, message.into()), 0.));
                Ok(())
            });
            self.youtube = Some(source);
        }
    }

    pub fn embedded(&self) -> bool {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        return self.surface.is_some();
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        false
    }

    pub fn video_blocked(&self) -> bool {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        return self.surface.as_ref().is_some_and(|s| s.blocked());
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        false
    }

    pub fn show_video(&mut self, _ctx: &eframe::egui::Context, _rect: eframe::egui::Rect) {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if let Some(surface) = &mut self.surface {
            if surface.blending() {
                surface.show_blend(_ctx.pixels_per_point(), _rect);
            } else {
                surface.show(_ctx.pixels_per_point(), _rect);
            }
        }
    }

    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    pub fn place_video(&mut self, frame: &eframe::Frame, visible: bool) {
        if let Some(surface) = &mut self.surface {
            surface.commit(frame, visible);
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            return;
        }
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        crate::youtube::embedded::close(frame);
    }

    pub fn play_browser(
        &mut self,
        id: usize,
        track: &crate::model::Track,
        source: crate::youtube::Source,
        en: bool,
    ) {
        let track = track.clone();
        let (state, updates) = mpsc::channel();
        self.launch(id, Some(updates), move |commands, notices, position| {
            crate::youtube::run(
                id,
                &track,
                source,
                en,
                crate::youtube::Output {
                    commands,
                    notices,
                    position,
                    state,
                },
            );
            Ok(())
        });
        self.youtube = Some(source);
    }

    pub fn is_spotify(&self) -> bool {
        self.youtube.is_none() && self.session.as_ref().is_some_and(|s| s.remote.is_some())
    }

    fn launch<F>(&mut self, id: usize, remote: Option<RemoteUpdates>, worker: F)
    where
        F: FnOnce(Receiver<Command>, &Sender<(Event, f32)>, &AtomicU32) -> Result<(), String>
            + Send
            + 'static,
    {
        self.stop();
        self.current = Some(id);
        self.loading = true;
        let (commands, rx) = mpsc::channel();
        let (tx, notices) = mpsc::channel();
        let position_ms = Arc::new(AtomicU32::new(0));
        let position = position_ms.clone();
        self.session = Some(Session {
            remote,
            commands,
            notices,
            position_ms,
        });
        thread::spawn(move || {
            if let Err(message) = worker(rx, &tx, &position) {
                let _ = tx.send((Event::Error(id, message), 0.0));
            }
        });
    }

    fn send(&self, command: Command) {
        if let Some(s) = &self.session {
            let _ = s.commands.send(command);
        }
    }

    pub fn set_next(&mut self, next: Plan) {
        if self.is_spotify() || self.youtube.is_some() {
            return;
        }
        if let Some(id) = self.current {
            let next = next.filter(|(next_id, _)| *next_id != id);
            if self.next != next {
                self.send(Command::Next(id, next.clone()));
                self.next = next;
            }
        }
    }

    pub fn toggle(&mut self) {
        if self.current.is_some() {
            self.paused = !self.video_blocked() && !self.paused;
            self.send(Command::Pause(self.paused));
        }
    }

    pub fn seek(&mut self, seconds: f32) {
        if self.duration > 0.0 && seconds.is_finite() {
            self.elapsed = seconds.clamp(0.0, self.duration);
            self.send(Command::Seek(self.elapsed));
        }
    }

    pub fn set_volume(&mut self, level: f32) {
        if level.is_finite() {
            self.volume = level.clamp(0.0, 1.0);
            self.send(Command::Volume(self.volume));
        }
    }

    pub fn stop(&mut self) {
        *self = Self {
            volume: self.volume,
            ..Self::default()
        };
    }

    #[cfg(all(
        test,
        any(target_os = "linux", target_os = "windows", target_os = "macos")
    ))]
    pub fn test_player(
        &mut self,
        index: usize,
        source: crate::youtube::Source,
    ) -> Sender<(Event, f32)> {
        self.stop();
        let (tx, notices) = mpsc::channel();
        let (commands, _) = mpsc::channel();
        self.current = Some(index);
        self.youtube = Some(source);
        self.surface = Some(Default::default());
        self.session = Some(Session {
            commands,
            notices,
            position_ms: Default::default(),
            remote: None,
        });
        tx
    }

    pub fn tick(&mut self) -> Vec<Event> {
        let mut events = Vec::new();
        let Some(session) = &self.session else {
            return events;
        };
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if let Some(duration) = self.surface.as_ref().and_then(|v| v.duration()) {
            self.duration = duration;
        }
        if let Some(updates) = &session.remote {
            for (paused, volume) in updates.try_iter() {
                self.paused = paused;
                if let Some(value) = volume {
                    self.volume = value;
                }
            }
        }
        self.elapsed = session.position_ms.load(Ordering::Relaxed) as f32 / 1000.0;
        loop {
            let (event, duration) = match session.notices.try_recv() {
                Ok(report) => report,
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => {
                    if let Some(id) = self.current {
                        events.push(if self.embedded() {
                            Event::VideoError(
                                id,
                                "YouTube · Reproductor detenido / Player stopped".into(),
                            )
                        } else {
                            Event::Error(id, "Audio thread stopped".into())
                        });
                    }
                    self.stop();
                    break;
                }
            };
            if let Event::Started(id) = event {
                if self.current != Some(id) {
                    self.next = None;
                }
                self.current = Some(id);
                self.duration = duration;
                self.loading = false;
                events.push(event);
            } else if matches!(event, Event::Ended(_)) && self.embedded() {
                self.between_videos = true;
                events.push(event);
                break;
            } else {
                events.push(event);
                self.stop();
                break;
            }
        }
        events
    }
}

type Samples = Box<dyn Source<Item = i16> + Send>;

struct TrackAudio {
    samples: Samples,
    seconds: f32,
}

fn allowed(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port_or_known_default() == Some(443)
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str().is_some_and(|host| {
            ["mzstatic.com", "itunes.com", "apple.com", "sonexo.app"]
                .iter()
                .any(|d| host == *d || host.ends_with(&format!(".{d}")))
        })
}

// A remote response is always a bounded, authorized preview, never a file path.
fn preview(source: &str) -> Result<TrackAudio, String> {
    const MAX_BYTES: u64 = 16 * 1024 * 1024;
    let url = Url::parse(source).map_err(|_| "Invalid preview URL")?;
    if !allowed(&url) {
        return Err("Unsupported preview provider".into());
    }
    let client = Client::builder()
        .user_agent(concat!("SonexoNative/", env!("CARGO_PKG_VERSION")))
        .redirect(Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && allowed(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Invalid preview redirect")
            }
        }))
        .timeout(Duration::from_secs(13))
        .build()
        .map_err(|e| e.to_string())?;
    let gate = &crate::services::limits::AUDIO;
    gate.check()?;
    let response = client
        .get(url)
        .send()
        .map_err(|e| e.without_url().to_string())?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(gate.pause(response.headers()));
    }
    let response = response
        .error_for_status()
        .map_err(|e| e.without_url().to_string())?;
    let mut bytes = Vec::new();
    response
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Preview too large".into());
    }
    decode_preview(bytes)
}

fn decode_preview(bytes: Vec<u8>) -> Result<TrackAudio, String> {
    // Decode short clips off the audio thread. The exact decoded sample count
    // gives seamless seeks and avoids relying on incomplete MP4 timing metadata.
    let decoder = decode::Stream::open(Cursor::new(bytes))?;
    let (rate, channels) = (decoder.sample_rate(), decoder.channels());
    if !(1..=8).contains(&channels) || !(8000..=192000).contains(&rate) {
        return Err("Unsupported audio format".into());
    }
    let limit = (120 * rate as usize * channels as usize).min(16 * 1024 * 1024);
    let samples: Vec<i16> = decoder.take(limit + 1).collect();
    if samples.is_empty() || samples.len() > limit {
        return Err("Invalid preview duration".into());
    }
    let buffer = SamplesBuffer::new(channels, rate, samples);
    Ok(TrackAudio {
        seconds: buffer.total_duration().unwrap_or_default().as_secs_f32(),
        samples: Box::new(buffer),
    })
}

fn load(source: &str) -> Result<TrackAudio, String> {
    if source.starts_with("https://") {
        return preview(source);
    }
    let path = Path::new(source);
    if !path.is_absolute() || !path.is_file() {
        return Err("Missing local audio file".into());
    }
    let decoder = decode::Stream::open(File::open(path).map_err(|e| e.to_string())?)?;
    Ok(TrackAudio {
        seconds: decoder.total_duration().unwrap_or_default().as_secs_f32(),
        samples: Box::new(decoder),
    })
}

struct Voice {
    id: usize,
    seconds: f32,
    sink: Sink,
}

impl Voice {
    fn start(
        handle: &OutputStreamHandle,
        id: usize,
        track: TrackAudio,
        volume: f32,
    ) -> Result<Self, String> {
        let sink = Sink::try_new(handle).map_err(|e| e.to_string())?;
        sink.pause();
        sink.set_volume(volume);
        sink.append(track.samples);
        Ok(Self {
            id,
            seconds: track.seconds,
            sink,
        })
    }

    fn pause(&self, paused: bool) {
        if paused {
            self.sink.pause()
        } else {
            self.sink.play()
        }
    }
}

enum Stage {
    Waiting,
    Loading(Receiver<Result<TrackAudio, String>>),
    Ready(Voice),
    Failed,
}

struct Transition {
    id: usize,
    source: String,
    stage: Stage,
    window: Option<f32>,
}

fn gains(remaining: f32, window: f32) -> (f32, f32) {
    let p = (1.0 - remaining / window.max(0.001)).clamp(0.0, 1.0);
    let angle = std::f32::consts::FRAC_PI_2 * p * p * (3.0 - 2.0 * p);
    (angle.cos().max(0.0), angle.sin())
}

impl Transition {
    fn new((id, source): (usize, String)) -> Self {
        Self {
            id,
            source,
            stage: Stage::Waiting,
            window: None,
        }
    }

    fn mix(
        &mut self,
        handle: &OutputStreamHandle,
        current: &Voice,
        remaining: f32,
        volume: f32,
    ) -> f32 {
        if current.seconds <= 0.0 || remaining > 6.0 {
            return volume;
        }
        match &self.stage {
            Stage::Waiting => {
                let (tx, rx) = mpsc::channel();
                let source = self.source.clone();
                thread::spawn(move || {
                    let _ = tx.send(load(&source));
                });
                self.stage = Stage::Loading(rx);
            }
            Stage::Loading(rx) => {
                self.stage = match rx.try_recv() {
                    Ok(Ok(track)) => match Voice::start(handle, self.id, track, 0.0) {
                        Ok(voice) => Stage::Ready(voice),
                        Err(_) => Stage::Failed,
                    },
                    Err(TryRecvError::Empty) => return volume,
                    _ => Stage::Failed,
                };
            }
            Stage::Ready(voice) if remaining <= 3.0_f32.min(0.2 * current.seconds) => {
                if voice.sink.empty() {
                    self.stage = Stage::Failed;
                    return volume;
                }
                voice.sink.play();
                // Do not attenuate the outgoing deck until incoming samples
                // actually reach the device. Late arrivals shorten the ramp.
                if !voice.sink.get_pos().is_zero() {
                    let window = *self.window.get_or_insert(remaining);
                    let (out, incoming) = gains(remaining, window);
                    voice.sink.set_volume(volume * incoming);
                    return volume * out;
                }
            }
            _ => {}
        }
        volume
    }

    fn promote(self) -> Option<Voice> {
        match self.stage {
            Stage::Ready(voice) if !voice.sink.empty() => Some(voice),
            _ => None,
        }
    }
}

fn run(
    id: usize,
    source: String,
    mut volume: f32,
    commands: Receiver<Command>,
    reports: &Sender<(Event, f32)>,
    position: &AtomicU32,
) -> Result<(), String> {
    let track = load(&source)?;
    let (_stream, handle) = OutputStream::try_default().map_err(|e| e.to_string())?;
    let mut now = Voice::start(&handle, id, track, volume)?;
    let mut next: Option<Transition> = None;
    let mut paused = false;
    let mut started = false;
    loop {
        // Independent of display rate and window visibility. Disconnecting
        // before a late download returns drops the still-muted output.
        let mut wait = Duration::from_millis(if paused { 100 } else { 8 });
        let mut seek = None;
        loop {
            match commands.recv_timeout(wait) {
                Err(RecvTimeoutError::Disconnected) => return Ok(()),
                Err(RecvTimeoutError::Timeout) => break,
                Ok(Command::Pause(on)) => paused = on,
                Ok(Command::Seek(seconds)) => seek = Some(seconds),
                Ok(Command::Volume(v)) => volume = v,
                Ok(Command::Next(from, plan)) if from == now.id => next = plan.map(Transition::new),
                Ok(Command::Next(..)) => {}
            }
            wait = Duration::ZERO;
        }
        if let Some(seconds) = seek {
            if !now.sink.empty() && now.sink.try_seek(Duration::from_secs_f32(seconds)).is_ok() {
                position.store((seconds * 1000.0) as u32, Ordering::Relaxed);
                if let Some(fade) = &mut next {
                    if let Stage::Ready(v) = &fade.stage {
                        v.sink.pause();
                        v.sink.set_volume(0.0);
                        if v.sink.empty() || v.sink.try_seek(Duration::ZERO).is_err() {
                            fade.stage = Stage::Waiting;
                        }
                        fade.window = None;
                    }
                }
            }
        }
        if paused {
            now.pause(true);
            if let Some(Transition {
                stage: Stage::Ready(v),
                ..
            }) = &next
            {
                v.sink.pause()
            }
            continue;
        }
        if now.sink.empty() {
            if let Some(incoming) = next.take().and_then(Transition::promote) {
                now = incoming;
                started = false;
                now.sink.set_volume(volume);
            } else {
                let event = if started {
                    Event::Ended(now.id)
                } else {
                    Event::Error(now.id, "No playable samples".into())
                };
                let _ = reports.send((event, 0.0));
                return Ok(());
            }
        }
        now.pause(false);
        let elapsed = now.sink.get_pos();
        position.store(elapsed.as_millis() as u32, Ordering::Relaxed);
        if !started && !elapsed.is_zero() {
            started = true;
            if reports.send((Event::Started(now.id), now.seconds)).is_err() {
                return Ok(());
            }
        }
        let gain = next.as_mut().map_or(volume, |fade| {
            fade.mix(&handle, &now, now.seconds - elapsed.as_secs_f32(), volume)
        });
        now.sink.set_volume(gain);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_wave() -> Vec<u8> {
        let mut bytes = b"RIFF".to_vec();
        bytes.extend(16036_u32.to_le_bytes());
        bytes.extend(b"WAVEfmt ");
        bytes.extend(16_u32.to_le_bytes());
        bytes.extend(1_u16.to_le_bytes());
        bytes.extend(1_u16.to_le_bytes());
        bytes.extend(8000_u32.to_le_bytes());
        bytes.extend(16000_u32.to_le_bytes());
        bytes.extend(2_u16.to_le_bytes());
        bytes.extend(16_u16.to_le_bytes());
        bytes.extend(b"data");
        bytes.extend(16000_u32.to_le_bytes());
        for n in 0..8000 {
            bytes.extend(((n % 100 * 150) as i16).to_le_bytes());
        }
        bytes
    }

    #[test]
    fn decode_and_seek_real_pcm() {
        let mut clip = decode_preview(test_wave()).unwrap();
        assert_eq!(clip.seconds, 1.0);
        clip.samples.try_seek(Duration::from_millis(500)).unwrap();
        assert_eq!(clip.samples.count(), 4000);
        assert!(decode_preview(b"bad audio".to_vec()).is_err());
    }

    #[test]
    fn stream_seeks_between_and_inside_packets() {
        let mut stream = decode::Stream::open(Cursor::new(test_wave())).unwrap();
        assert_eq!(stream.total_duration(), Some(Duration::from_secs(1)));
        for ms in [820, 310, 0, 125] {
            stream.try_seek(Duration::from_millis(ms)).unwrap();
            let sample = stream.next().unwrap();
            assert_eq!(sample, ((ms * 8 % 100) * 150) as i16);
        }
    }

    #[test]
    fn bounded_remote_sources() {
        assert!(allowed(
            &Url::parse("https://audio-ssl.itunes.apple.com/x").unwrap()
        ));
        for invalid in [
            "http://itunes.apple.com/x",
            "https://apple.com.evil.org/",
            "https://notapple.com/",
            "https://evil.org@apple.com/",
        ] {
            assert!(!allowed(&Url::parse(invalid).unwrap()));
        }
        assert!(load("relative.mp3").is_err());
    }

    #[test]
    fn late_mix_retains_equal_power() {
        for window in [3.0, 1.5, 0.5] {
            assert_eq!(gains(window, window), (1.0, 0.0));
            assert_eq!(gains(0.0, window), (0.0, 1.0));
            for i in 0..100 {
                let (a, b) = gains(window * i as f32 / 100.0, window);
                assert!((a * a + b * b - 1.0).abs() < 0.00001);
            }
        }
    }

    #[test]
    fn stop_disconnects_pending_requests() {
        let mut player = Audio::default();
        player.play(8, "missing".into());
        player.stop();
        assert!(player.current.is_none());
        assert!(player.tick().is_empty());
        player.set_volume(1.5);
        player.set_volume(f32::NAN);
        assert_eq!(player.volume, 1.0);
    }
}

#[cfg(test)]
#[test]
fn video_clock_smooths_samples_and_resets_on_pause_seek_or_buffering() {
    use std::time::Instant;
    let t = Instant::now();
    let mut clock = VideoClock::default();
    assert_eq!(clock.position(11., true, t), 11.);
    assert_eq!(
        clock.position(11., true, t + Duration::from_millis(120)),
        11.12
    );
    assert_eq!(clock.position(11., true, t + Duration::from_secs(2)), 11.32);
    assert_eq!(clock.position(11., false, t + Duration::from_secs(2)), 11.);
    assert_eq!(clock.position(11., true, t + Duration::from_secs(3)), 11.);
    assert_eq!(clock.position(3., true, t + Duration::from_secs(4)), 3.);
}
