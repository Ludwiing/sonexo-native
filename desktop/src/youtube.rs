//! Integrated playback on Linux, macOS and Windows, plus explicit browser playback. Audio, ads,
//! sign-in and service controls stay with YouTube. No media URL extraction.
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
pub(crate) mod embedded;
#[cfg(target_os = "linux")]
pub(crate) mod gtk;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
mod page;
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
pub(crate) mod queue;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "linux")]
pub(crate) fn widget() -> Result<(), String> {
    gtk::run()
}

use crate::{
    audio::{Command, Event},
    browser,
    model::Track,
    services,
};
use serde::{Deserialize, Serialize};
/// Select the browser account for the official player. No native OAuth grant.
pub(crate) const ACCOUNT: &str =
    "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fwww.youtube.com%2F";
use std::sync::{
    atomic::AtomicU32,
    mpsc::{Receiver, Sender, TryRecvError},
};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub(crate) enum Source {
    YouTube,
    Music,
}
impl Source {
    pub(crate) fn label(self) -> &'static str {
        match self {
            Self::YouTube => "YouTube",
            Self::Music => "YouTube Music",
        }
    }
    fn address(self, t: &Track, video: Option<&str>) -> String {
        let mut track = t.clone();
        track.youtube = video.and_then(services::video_id).unwrap_or_default();
        services::link(
            &track,
            if self == Self::Music {
                "ytmusic"
            } else {
                "youtube"
            },
        )
    }
}

pub(crate) struct Output<'a> {
    pub commands: Receiver<Command>,
    pub notices: &'a Sender<(Event, f32)>,
    pub position: &'a AtomicU32,
    pub state: Sender<(bool, Option<f32>)>,
}

fn cancelled(commands: &Receiver<Command>) -> bool {
    loop {
        match commands.try_recv() {
            Ok(_) => continue,
            Err(TryRecvError::Empty) => return false,
            Err(TryRecvError::Disconnected) => return true,
        }
    }
}

pub(crate) fn run(i: usize, t: &Track, source: Source, en: bool, out: Output<'_>) {
    let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
    let finish = |s: &str| {
        let _ = out.notices.send((Event::External(s.to_owned()), 0.));
    };
    if cancelled(&out.commands) {
        return;
    }
    let video = services::youtube(t)
        .ok()
        .and_then(|s| services::video_id(&s));
    let url = source.address(t, video.as_deref());
    if cancelled(&out.commands) {
        return;
    }
    if browser::open_video(&url).is_err() {
        finish(tr(
            "No se pudo abrir el navegador.",
            "Could not open the browser.",
        ));
        return;
    }
    if video.is_none() {
        finish(tr(
            "Elige la grabación en los resultados de YouTube.",
            "Choose the recording from the YouTube results.",
        ));
        return;
    }
    #[cfg(target_os = "linux")]
    if let Some(id) = video {
        if follow(i, &id, &out) {
            return;
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (i, &out.position, &out.state);
    finish(tr(
        "Controla la canción en el navegador. Pulsa ▶ allí si hace falta.",
        "Control the song in the browser. Press Play there if needed.",
    ));
}

#[cfg(target_os = "linux")]
mod mpris;
#[cfg(target_os = "linux")]
pub(super) struct Status {
    pub playing: bool,
    pub position: Option<f32>,
    pub duration: Option<f32>,
    pub can_seek: bool,
}

#[cfg(target_os = "linux")]
fn follow(i: usize, id: &str, out: &Output<'_>) -> bool {
    use std::{
        sync::{atomic::Ordering, mpsc::RecvTimeoutError},
        time::{Duration, Instant},
    };
    // Never advance or record plays for a link opening, a search result or
    // another tab. Only attach to the requested video if it reports playing.
    let deadline = Instant::now() + Duration::from_secs(12);
    let mut active = None;
    let mut started = false;
    loop {
        if !started && Instant::now() >= deadline {
            return false;
        }
        if active.is_none() {
            active = mpris::Player::find(id);
        }
        if let Some(player) = &active {
            let Some(status) = player.read() else {
                return false;
            };
            if status.playing && !started {
                let duration = if status.can_seek {
                    status.duration.unwrap_or_default()
                } else {
                    0.
                };
                if out.notices.send((Event::Started(i), duration)).is_err() {
                    return true;
                }
                started = true;
            }
            if started {
                if let Some(sec) = status.position {
                    out.position.store((sec * 1000.) as u32, Ordering::Relaxed);
                }
                if out.state.send((!status.playing, None)).is_err() {
                    return true;
                }
            }
        }
        match out
            .commands
            .recv_timeout(Duration::from_millis(if started { 500 } else { 750 }))
        {
            Err(RecvTimeoutError::Disconnected) => {
                if let Some(p) = active.filter(|_| started) {
                    let _ = p.pause(true);
                }
                return true;
            }
            Ok(command) if started => {
                let Some(p) = &active else { return false };
                match command {
                    Command::Pause(value) if !p.pause(value) => return false,
                    Command::Seek(value) if !p.seek(value) => return false,
                    _ => {}
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn official_targets_always_start_at_the_beginning_and_use_search_when_missing() {
        let t = Track {
            title: "Title &x=y".into(),
            artist: "Artist".into(),
            youtube: "https://example.org/".into(),
            ..Default::default()
        };
        for (source, domain) in [
            (Source::YouTube, "www.youtube.com"),
            (Source::Music, "music.youtube.com"),
        ] {
            assert_eq!(
                source.address(&t, Some("https://youtu.be/Abc-123_456?t=13")),
                format!("https://{domain}/watch?v=Abc-123_456")
            );
            let url = url::Url::parse(&source.address(&t, None)).unwrap();
            assert_eq!(url.host_str(), Some(domain));
            assert_eq!(url.query_pairs().count(), 1);
            assert_eq!(url.query_pairs().next().unwrap().1, "Artist Title &x=y");
        }
    }
    #[test]
    fn dropped_session_does_not_open_browser() {
        let (tx, rx) = std::sync::mpsc::channel();
        drop(tx);
        assert!(cancelled(&rx));
    }
}

#[cfg(test)]
mod selection_tests {
    use super::*;
    use crate::Sonexo;

    #[test]
    fn source_selection_clears_the_preview_gate_and_never_opens_google_offline() {
        let mut app = Sonexo::new(&eframe::egui::Context::default());
        let i = app.current();
        app.db.p.offline = false;
        app.preview_hold = Some(i);
        app.preview_retry = Some(std::time::Instant::now() + std::time::Duration::from_secs(60));
        app.db.t[i].preview.clear();
        assert!(app.preview_blocked(i));
        app.choose_video(Source::Music);
        assert_eq!(app.video_service(), Some(Source::YouTube));
        assert!(!app.preview_blocked(i));
        let disk = serde_json::to_string(&app.db.snapshot()).unwrap();
        let saved: crate::Profile = serde_json::from_str(&disk).unwrap();
        assert_eq!(saved.youtube_player, Some(Source::Music));
        app.db.p.offline = true;
        app.listen_video(i, Source::YouTube);
        assert_eq!(app.db.p.youtube_player, Some(Source::Music));
        assert_eq!(app.video_service(), None);
        assert!(app.audio.current.is_none());
    }
    #[test]
    fn account_chooser_returns_to_youtube_without_requesting_api_permissions() {
        let url = url::Url::parse(ACCOUNT).unwrap();
        assert_eq!(
            url.origin().ascii_serialization(),
            "https://accounts.google.com"
        );
        assert_eq!(url.path(), "/AccountChooser");
        let params = url.query_pairs().collect::<Vec<_>>();
        assert_eq!(params.len(), 1);
        assert_eq!(
            params[0],
            ("continue".into(), "https://www.youtube.com/".into())
        );
    }
}
