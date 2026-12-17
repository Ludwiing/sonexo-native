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

// Keep the index AND metadata. Editing a video link, changing providers or
// replacing the entry in a profile must invalidate a speculative result.
pub(crate) struct Request {
    pub index: usize,
    source: Source,
    track: Track,
    result: Receiver<Option<Recording>>,
    unavailable: Arc<AtomicBool>,
}

impl Request {
    pub fn new(index: usize, track: &Track, source: Source) -> Self {
        let (tx, result) = mpsc::sync_channel(1);
        let copy = track.clone();
        let unavailable = Arc::new(AtomicBool::new(false));
        let failed = unavailable.clone();
        std::thread::spawn(move || {
            let result = resolve(&copy, source, services::youtube_music, services::youtube);
            failed.store(result.is_none(), Ordering::Relaxed);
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
            Ok(Some(rec)) => Ok(Some(rec)),
            Err(mpsc::TryRecvError::Empty) => Ok(None),
            _ => Err(missing(en)),
        }
    }
    pub fn resolve(&self, en: bool) -> Result<Recording, &'static str> {
        self.result.recv().ok().flatten().ok_or_else(|| missing(en))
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
