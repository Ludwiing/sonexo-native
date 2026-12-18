//! Only resolve metadata ahead of time. A single visible player owns all media.
use super::{services, Source, Track};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc::{self, Receiver},
    Arc,
};

#[derive(Debug, PartialEq)]
pub(crate) struct Recording {
    pub video: String,
    pub art: bool,
    fallback: Option<String>,
}

impl Recording {
    pub fn alternative(&mut self, code: i64) -> bool {
        if !matches!(code, 100 | 101 | 150) {
            return false;
        }
        let Some(id) = self.fallback.take() else {
            return false;
        };
        self.video = id;
        self.art = false;
        true
    }
}

fn resolve(
    track: &Track,
    source: Source,
    music: impl FnOnce(&Track) -> Result<String, String>,
    video: impl FnOnce(&Track) -> Result<String, String>,
) -> Option<Recording> {
    let saved = services::video_id(&track.youtube)
        .or_else(|| services::local_video(track).map(str::to_owned));
    if source == Source::Music {
        match music(track) {
            Ok(value) => {
                if let Some(id) = services::video_id(&value) {
                    let fallback = saved.filter(|v| *v != id).or_else(|| {
                        services::local_video(track)
                            .filter(|v| *v != id)
                            .map(str::to_owned)
                    });
                    return Some(Recording {
                        video: id,
                        art: true,
                        fallback,
                    });
                }
            }
            // Never repeat a rate-limited request for the normal video.
            Err(e) if services::is_limited(&e) && saved.is_none() => return None,
            Err(_) => {}
        }
    }
    let video = saved.or_else(|| video(track).ok().and_then(|s| services::video_id(&s)))?;
    Some(Recording {
        video,
        art: false,
        fallback: None,
    })
}

/// Why no video could be chosen. A network failure (a timeout or a blocked
/// request) is not a missing video, so it is retried once and reported as
/// a connection problem instead of asking for a link.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Failure {
    Missing,
    Network,
}
impl Failure {
    pub fn message(self, en: bool) -> &'static str {
        match self {
            Self::Missing => missing(en),
            Self::Network if en => {
                "Could not search for the YouTube video. Check your connection and try again."
            }
            Self::Network => {
                "No se pudo buscar el video de YouTube. Revisa tu conexión y vuelve a intentarlo."
            }
        }
    }
}

fn lookup(
    track: &Track,
    source: Source,
    mut video: impl FnMut(&Track) -> Result<String, String>,
    mut wait: impl FnMut(std::time::Duration),
) -> Result<Recording, Failure> {
    for attempt in 0..2 {
        let mut error = None;
        let found = resolve(track, source, services::youtube_music, |t| {
            video(t).inspect_err(|e| error = Some(e.clone()))
        });
        if let Some(recording) = found {
            return Ok(recording);
        }
        let network = error.as_deref().is_some_and(|e| {
            !(e.starts_with("No se encontró")
                || e.starts_with("Artista o título")
                || services::is_limited(e))
        });
        if !network {
            return Err(Failure::Missing);
        }
        if attempt == 0 {
            wait(std::time::Duration::from_secs(2));
        }
    }
    Err(Failure::Network)
}

// Keep the index AND metadata. Editing a video link, changing providers or
// replacing the entry in a profile must invalidate a speculative result.
pub(crate) struct Request {
    pub index: usize,
    source: Source,
    track: Track,
    result: Receiver<Result<Recording, Failure>>,
    unavailable: Arc<AtomicBool>,
}

impl Request {
    pub fn new(index: usize, track: &Track, source: Source) -> Self {
        let (tx, result) = mpsc::sync_channel(1);
        let copy = track.clone();
        let unavailable = Arc::new(AtomicBool::new(false));
        let failed = unavailable.clone();
        std::thread::spawn(move || {
            let result = lookup(&copy, source, services::youtube, |d| std::thread::sleep(d));
            failed.store(result.is_err(), Ordering::Relaxed);
            let _ = tx.send(result);
        });
        Self {
            index,
            source,
            track: track.clone(),
            result,
            unavailable,
        }
    }
    pub fn unavailable(&self) -> bool {
        self.unavailable.load(Ordering::Relaxed)
    }
    pub fn matches(&self, index: usize, track: &Track, source: Source) -> bool {
        self.index == index
            && self.source == source
            && self.track.id == track.id
            && self.track.artist == track.artist
            && self.track.title == track.title
            && self.track.youtube == track.youtube
    }
    pub fn poll(&self, en: bool) -> Result<Option<Recording>, &'static str> {
        match self.result.try_recv() {
            Ok(Ok(rec)) => Ok(Some(rec)),
            Err(mpsc::TryRecvError::Empty) => Ok(None),
            Ok(Err(failure)) => Err(failure.message(en)),
            Err(mpsc::TryRecvError::Disconnected) => Err(missing(en)),
        }
    }
    pub fn resolve(&self, en: bool) -> Result<Recording, &'static str> {
        match self.result.recv() {
            Ok(result) => result.map_err(|failure| failure.message(en)),
            Err(_) => Err(missing(en)),
        }
    }
}
fn missing(en: bool) -> &'static str {
    if en {
        "Video not found. Paste its link under Audio > YouTube video."
    } else {
        "No se encontró el video. Pega su enlace en Audio > Video de YouTube."
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn track() -> Track {
        Track {
            youtube: "Abc-123_456".into(),
            ..Default::default()
        }
    }
    #[test]
    fn video_never_needs_a_music_query_and_music_can_fall_back_once() {
        let t = track();
        let plain = resolve(&t, Source::YouTube, |_| panic!(), |_| panic!()).unwrap();
        assert!(!plain.art);
        let mut art = resolve(
            &t,
            Source::Music,
            |_| Ok("87DbU_dHJTg".into()),
            |_| panic!(),
        )
        .unwrap();
        assert!(art.art);
        assert_ne!(art.video, plain.video);
        assert!(!art.alternative(153));
        assert!(art.alternative(150));
        assert_eq!(art, plain);
        assert!(!art.alternative(100));
        for v in [
            Ok("https://example.com/".into()),
            Err("unknown".into()),
            Err(services::limited_error("Sonexo", 40)),
        ] {
            assert_eq!(
                resolve(&t, Source::Music, |_| v, |_| panic!()).unwrap(),
                plain
            );
        }
        assert!(resolve(
            &Track::default(),
            Source::Music,
            |_| Err(services::limited_error("Sonexo", 40)),
            |_| panic!()
        )
        .is_none());
    }

    #[test]
    fn a_failed_search_is_retried_once_and_not_reported_as_a_missing_video() {
        let song = Track {
            artist: "Elevation Worship".into(),
            title: "Another One (feat. Chris Brown)".into(),
            ..Default::default()
        };
        let mut calls = 0;
        let mut waits = 0;
        let result = lookup(
            &song,
            Source::YouTube,
            |_| {
                calls += 1;
                Err("Se agotó el tiempo de conexión.".into())
            },
            |_| waits += 1,
        );
        assert_eq!((result, calls, waits), (Err(Failure::Network), 2, 1));
        let mut calls = 0;
        let result = lookup(
            &song,
            Source::YouTube,
            |_| {
                calls += 1;
                if calls == 1 {
                    Err("timeout".into())
                } else {
                    Ok("Abc-123_456".into())
                }
            },
            |_| {},
        );
        assert_eq!(result.unwrap().video, "Abc-123_456");
        let mut calls = 0;
        let result = lookup(
            &song,
            Source::YouTube,
            |_| {
                calls += 1;
                Err("No se encontró un video".into())
            },
            |_| panic!("no retry"),
        );
        assert_eq!((result, calls), (Err(Failure::Missing), 1));
        assert_ne!(
            Failure::Network.message(false),
            Failure::Missing.message(false)
        );
    }
    #[test]
    fn catalog_remasters_and_following_song_use_verified_art_tracks_without_network() {
        let catalog = crate::catalog::load();
        for (catalog_id, topic) in [
            ("s8jtfgvSCJ4", "s8jtfgvSCJ4"), // Happy Xmas (War Is Over)
            ("2TfWo3GsIII", "2TfWo3GsIII"), // Wonderful Christmastime
            ("9Ty32V6ja0Q", "T0Ubfweiaxc"), // Blue Velvet
            ("cEfhtQFaLqU", "bHy1CZjLi34"), // The Hellfire Club
        ] {
            let song = catalog.iter().find(|t| t.youtube == catalog_id).unwrap();
            let mut rec =
                resolve(song, Source::Music, services::youtube_music, |_| panic!()).unwrap();
            assert!(rec.art);
            assert_eq!(rec.video, topic);
            assert_eq!(rec.alternative(101), catalog_id != topic);
            assert_eq!(rec.video, catalog_id);
        }
    }

    #[test]
    fn recorded_transition_can_use_topic_and_the_matching_clip_offline() {
        for (artist, title, topic, clip) in [
            (
                "Shawn Mendes",
                "Treat You Better",
                "Mnhq1n6MSgk",
                "lY2yjAdbvdQ",
            ),
            (
                "The Goo Goo Dolls",
                "Over and Over",
                "nc0VH_UuOCA",
                "OJG0EXOVqpE",
            ),
        ] {
            let mut song = Track {
                artist: artist.into(),
                title: title.into(),
                ..Default::default()
            };
            let plain = resolve(&song, Source::YouTube, |_| panic!(), |_| panic!()).unwrap();
            assert_eq!(plain.video, clip);
            song.youtube = topic.into();
            let mut rec =
                resolve(&song, Source::Music, services::youtube_music, |_| panic!()).unwrap();
            assert_eq!(rec.video, topic);
            assert!(rec.art && rec.alternative(101));
            assert_eq!(rec, plain);
        }
    }

    #[test]
    fn queued_metadata_cannot_replace_an_edited_link_or_a_different_source() {
        let mut t = track();
        let req = Request::new(9, &t, Source::YouTube);
        assert!(req.matches(9, &t, Source::YouTube));
        assert!(!req.matches(10, &t, Source::YouTube));
        assert!(!req.matches(9, &t, Source::Music));
        t.youtube = "87DbU_dHJTg".into();
        assert!(!req.matches(9, &t, Source::YouTube));
        assert_eq!(req.resolve(true).unwrap().video, "Abc-123_456");
    }
}
