//! Only resolve metadata ahead of time. A single visible player owns all media.
use super::{services, Source, Track};
use std::collections::VecDeque;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc::{self, Receiver},
    Arc,
};

const MAX_VIDEOS: usize = 10;

fn rejected(code: i64) -> bool {
    matches!(code, 100 | 101 | 150)
}

#[derive(Debug, PartialEq)]
pub(crate) struct Recording {
    pub video: String,
    pub art: bool,
    fallback: VecDeque<String>,
    // Only locally resolved videos and Art Tracks may need a first general
    // search. All these IDs must be excluded if the fixed list runs out.
    search_excluding: Option<Vec<String>>,
}

impl Recording {
    pub fn alternative(&mut self, code: i64) -> bool {
        if !rejected(code) {
            return false;
        }
        let Some(id) = self.fallback.pop_front() else {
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
    video: impl FnOnce(&Track) -> Result<Vec<String>, String>,
) -> Option<Recording> {
    let saved = services::video_id(&track.youtube)
        .or_else(|| services::local_video(track).map(str::to_owned));
    let mut art = None;
    let mut limited = false;
    if source == Source::Music {
        match music(track) {
            Ok(value) => art = services::video_id(&value),
            // Never repeat a rate-limited request for the normal video.
            Err(e) if services::is_limited(&e) => {
                if saved.is_none() {
                    return None;
                }
                limited = true;
            }
            Err(_) => {}
        }
    }
    let mut ids = VecDeque::new();
    if let Some(topic) = &art {
        ids.push_back(topic.clone());
    }
    // An explicit or bundled choice resolves locally. Do not launch an
    // extra network request just to find alternatives for an Art Track.
    if saved.is_some() {
        ids.extend(services::youtube_candidates(track).unwrap_or_default());
        if let Some(clip) = services::local_video(track) {
            ids.push_back(clip.to_owned());
        }
    } else if art.is_none() {
        ids.extend(video(track).ok()?);
    }
    let mut seen = std::collections::HashSet::new();
    ids.retain(|id| seen.insert(id.clone()));
    ids.truncate(MAX_VIDEOS);
    let search_excluding =
        (!limited && (saved.is_some() || art.is_some()) && ids.len() < MAX_VIDEOS)
            .then(|| ids.iter().cloned().collect());
    Some(Recording {
        video: ids.pop_front()?,
        art: art.is_some(),
        fallback: ids,
        search_excluding,
    })
}

/// Why no video could be chosen. A network failure (a timeout or a blocked
/// request) is not a missing video, so it is retried once and reported as
/// a connection problem instead of asking for a link.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Failure {
    Missing,
    Limited,
    Network,
}
impl Failure {
    pub fn message(self, en: bool) -> &'static str {
        match self {
            Self::Missing => missing(en),
            Self::Limited if en => "Video search temporarily limited. Please try again later.",
            Self::Limited => {
                "Búsqueda de videos limitada temporalmente. Vuelve a intentarlo más tarde."
            }
            Self::Network if en => {
                "Could not search for the YouTube video. Check your connection and try again."
            }
            Self::Network => {
                "No se pudo buscar el video de YouTube. Revisa tu conexión y vuelve a intentarlo."
            }
        }
    }
}

fn failed_lookup(music: Option<&str>, video: Option<&str>) -> Failure {
    if [music, video]
        .into_iter()
        .flatten()
        .any(services::is_limited)
    {
        return Failure::Limited;
    }
    // A successful general search with no match is authoritative even if
    // the separate artwork endpoint timed out or returned a browser challenge.
    // An artwork miss alone cannot decide a failed general search.
    match video.or(music) {
        Some(e) if !e.starts_with("No se encontró") && !e.starts_with("Artista o título") => {
            Failure::Network
        }
        _ => Failure::Missing,
    }
}

fn lookup(
    track: &Track,
    source: Source,
    mut video: impl FnMut(&Track) -> Result<Vec<String>, String>,
    mut wait: impl FnMut(std::time::Duration),
) -> Result<Recording, Failure> {
    for attempt in 0..2 {
        let mut error = None;
        let mut music_error = None;
        let found = resolve(
            track,
            source,
            |track| services::youtube_music(track).inspect_err(|e| music_error = Some(e.clone())),
            |t| video(t).inspect_err(|e| error = Some(e.clone())),
        );
        if let Some(recording) = found {
            return Ok(recording);
        }
        match failed_lookup(music_error.as_deref(), error.as_deref()) {
            Failure::Network if attempt == 0 => wait(std::time::Duration::from_secs(2)),
            cause => return Err(cause),
        }
    }
    Err(Failure::Network)
}

// Keep the index AND metadata. Editing a video link, changing providers or
// replacing the entry in a profile must invalidate a speculative result.
pub(crate) struct Request {
    pub index: usize,
    source: Source,
    pinned: bool,
    track: Track,
    result: Receiver<Result<Recording, Failure>>,
    unavailable: Arc<AtomicBool>,
}

impl Request {
    pub fn new(index: usize, track: &Track, source: Source, pinned: bool) -> Self {
        let (tx, result) = mpsc::sync_channel(1);
        let copy = track.clone();
        let unavailable = Arc::new(AtomicBool::new(false));
        let failed = unavailable.clone();
        std::thread::spawn(move || {
            let result = lookup(
                &copy,
                source,
                services::youtube_candidates,
                std::thread::sleep,
            );
            let result = result.map(|mut rec| {
                // A manual choice or a playlist is tied to this video. In
                // Music mode a verified Art Track can still precede it.
                if pinned {
                    rec.search_excluding = None;
                    let pinned_id = services::video_id(&copy.youtube);
                    rec.fallback.retain(|id| Some(id) == pinned_id.as_ref());
                }
                rec
            });
            failed.store(matches!(result, Err(Failure::Missing)), Ordering::Relaxed);
            let _ = tx.send(result);
        });
        Self {
            index,
            source,
            pinned,
            track: track.clone(),
            result,
            unavailable,
        }
    }
    pub fn unavailable(&self) -> bool {
        self.unavailable.load(Ordering::Relaxed)
    }
    pub fn record_rejection(&self, code: i64, started: bool) {
        if !started && rejected(code) {
            self.unavailable.store(true, Ordering::Relaxed);
        }
    }
    fn identified(&self) -> bool {
        [&self.track.artist, &self.track.title].iter().all(|s| {
            s.encode_utf16().count() <= 200
                && !s.chars().any(char::is_control)
                && s.chars().any(char::is_alphanumeric)
        })
    }
    pub fn use_backup(&self) -> bool {
        self.unavailable() && self.identified()
    }

    /// Keep the player responsive and reuse its existing nonblocking poll
    /// path. Only an actual rejection before playback reaches this method.
    /// A failed supplemental search cannot undo that confirmed rejection.
    pub fn find_replacement(
        &mut self,
        rec: &mut Recording,
        code: i64,
        search: impl FnOnce(&Track) -> Result<Vec<String>, String> + Send + 'static,
    ) -> bool {
        if !rejected(code) || self.pinned || !self.identified() || !rec.fallback.is_empty() {
            return false;
        }
        let Some(mut tried) = rec.search_excluding.take() else {
            return false;
        };
        let (tx, result) = mpsc::sync_channel(1);
        self.result = result;
        let track = self.track.clone();
        let failed = self.unavailable.clone();
        std::thread::spawn(move || {
            let left = MAX_VIDEOS.saturating_sub(tried.len());
            let mut ids: VecDeque<_> = search(&track)
                .unwrap_or_default()
                .into_iter()
                .filter(|id| {
                    if tried.contains(id) {
                        return false;
                    }
                    tried.push(id.clone());
                    true
                })
                .take(left)
                .collect();
            let result = ids.pop_front().map(|video| Recording {
                video,
                art: false,
                fallback: ids,
                search_excluding: None,
            });
            failed.store(result.is_none(), Ordering::Relaxed);
            let _ = tx.send(result.ok_or(Failure::Missing));
        });
        true
    }

    pub fn matches(&self, index: usize, track: &Track, source: Source, pinned: bool) -> bool {
        self.index == index
            && self.pinned == pinned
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
        assert_eq!(art.video, plain.video);
        assert!(!art.art);
        assert!(!art.alternative(100));
        for v in [
            Ok("https://example.com/".into()),
            Err("unknown".into()),
            Err(services::limited_error("Sonexo", 40)),
        ] {
            let limited = v.as_ref().is_err_and(|e| services::is_limited(e));
            let rec = resolve(&t, Source::Music, |_| v, |_| panic!()).unwrap();
            assert_eq!(rec.video, plain.video);
            assert!(!rec.art);
            assert_eq!(rec.search_excluding.is_none(), limited);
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
    fn next_credited_upload_only_on_preplay_rejection_and_no_duplicate_ids() {
        let song = Track {
            artist: "Unlisted Artist".into(),
            title: "Unlisted Song".into(),
            ..Default::default()
        };
        let mut recording = resolve(
            &song,
            Source::YouTube,
            |_| panic!(),
            |_| {
                Ok(vec![
                    "aaaaaaaaaaa".into(),
                    "bbbbbbbbbbb".into(),
                    "bbbbbbbbbbb".into(),
                    "ccccccccccc".into(),
                ])
            },
        )
        .unwrap();
        assert_eq!(recording.video, "aaaaaaaaaaa");
        assert!(!recording.alternative(153));
        assert!(recording.alternative(100));
        assert_eq!(recording.video, "bbbbbbbbbbb");
        assert!(recording.alternative(101));
        assert_eq!(recording.video, "ccccccccccc");
        assert!(!recording.alternative(150));

        let mut song = Track {
            artist: "Drake".into(),
            title: "Laugh Now Cry Later".into(),
            ..Default::default()
        };
        let mut recording = resolve(&song, Source::YouTube, |_| panic!(), |_| panic!()).unwrap();
        assert_eq!(recording.video, "JFm7YDVlqnI");
        assert!(recording.alternative(150));
        assert_eq!(recording.video, "zbWpjizpJfI");
        assert!(!recording.alternative(150));
        song.youtube = "aaaaaaaaaaa".into();
        let mut manual = resolve(&song, Source::YouTube, |_| panic!(), |_| panic!()).unwrap();
        assert_eq!(manual.video, song.youtube);
        assert!(!manual.alternative(150));
    }

    #[test]
    fn music_uses_verified_topics_then_clips_then_only_preplay_rejections() {
        for (artist, title, topic, clip) in [
            ("Favorite Weapon", "Thorn", "_RQ5jS_Lr6E", "efuUry7MY0w"),
            ("Spiritbox", "Hurt You", "WSxIJvWqXC0", "ots5los164Q"),
            ("Thornhill", "Leather Wings", "B3JOUQ_vSEc", "pvW1_cgwgw0"),
        ] {
            let song = Track {
                artist: artist.into(),
                title: title.into(),
                ..Default::default()
            };
            let req = Request::new(0, &song, Source::Music, false);
            let mut recording = req.resolve(true).unwrap();
            assert_eq!(recording.video, topic);
            assert!(recording.art && recording.alternative(150));
            assert_eq!(recording.video, clip);
            assert!(!recording.art && !recording.alternative(101));
            req.record_rejection(153, false);
            req.record_rejection(100, true);
            assert!(!req.use_backup());
            req.record_rejection(101, false);
            assert!(req.use_backup());
            let video = Request::new(0, &song, Source::YouTube, false);
            assert_eq!(video.resolve(true).unwrap().video, clip);
            video.record_rejection(150, true);
            assert!(!video.use_backup());
            video.record_rejection(153, false);
            assert!(!video.use_backup());
            video.record_rejection(150, false);
            assert!(video.use_backup());
        }
    }

    #[test]
    fn pinned_video_survives_embed_rejection_and_can_be_retried() {
        let t = Track {
            artist: "Morgan Wallen".into(),
            title: "Everything I Love".into(),
            youtube: "MEv4Hzf8Hhw".into(),
            ..Default::default()
        };
        for _ in 0..2 {
            let mut req = Request::new(7, &t, Source::YouTube, true);
            let mut rec = req.resolve(true).unwrap();
            assert_eq!(rec.video, t.youtube);
            assert!(!rec.alternative(101));
            assert!(!req.find_replacement(&mut rec, 101, |_| panic!("pinned")));
            req.record_rejection(101, false);
            assert!(req.use_backup());
        }
    }

    #[test]
    fn official_video_rejection_tries_official_audio_then_one_distinct_search() {
        let songs = crate::catalog::load();
        let t = songs
            .iter()
            .find(|t| t.title == "Everything I Love")
            .unwrap();
        let mut req = Request::new(7, t, Source::YouTube, false);
        let mut rec = req.resolve(true).unwrap();
        assert_eq!(rec.video, "MEv4Hzf8Hhw");
        assert!(rec.alternative(150));
        assert_eq!(rec.video, "Q8RUBHlK4-A");
        assert!(!rec.alternative(101));
        assert!(!req.find_replacement(&mut rec, 153, |_| panic!("player error")));
        assert!(req.find_replacement(&mut rec, 101, |track| {
            assert_eq!(track.artist, "Morgan Wallen");
            Ok(["MEv4Hzf8Hhw", "Q8RUBHlK4-A", "abcdefghijk", "abcdefghijk"]
                .map(String::from)
                .into())
        }));
        let mut extra = req.resolve(true).unwrap();
        assert_eq!(extra.video, "abcdefghijk");
        assert!(!extra.alternative(100));
        assert!(!req.find_replacement(&mut extra, 100, |_| panic!("second search")));
        req.record_rejection(100, false);
        assert!(req.use_backup());
    }

    #[test]
    fn no_new_video_after_rejection_permits_file_or_preview() {
        let t = Track {
            artist: "Coldplay".into(),
            title: "The Scientist".into(),
            youtube: "RB-RcX5DS5A".into(),
            ..Default::default()
        };
        let mut req = Request::new(7, &t, Source::YouTube, false);
        let mut rec = req.resolve(true).unwrap();
        while rec.alternative(150) {}
        assert!(req.find_replacement(&mut rec, 150, |_| Ok(vec!["RB-RcX5DS5A".into()])));
        assert!(req.resolve(true).is_err());
        assert!(req.use_backup());
    }

    #[test]
    fn a_confirmed_video_miss_allows_backup_after_an_artwork_service_failure() {
        let unavailable = Some("No se pudo conectar con Sonexo.");
        let missing = Some("No se encontró un video");
        assert_eq!(failed_lookup(unavailable, missing), Failure::Missing);
        assert_eq!(failed_lookup(missing, unavailable), Failure::Network);
        assert_eq!(failed_lookup(unavailable, unavailable), Failure::Network);
        let cooldown = services::limited_error("Sonexo", 60);
        assert_eq!(failed_lookup(Some(&cooldown), missing), Failure::Limited);
        assert_eq!(failed_lookup(missing, Some(&cooldown)), Failure::Limited);
    }

    #[test]
    fn cooldown_is_not_a_missing_video() {
        let song = Track {
            title: "UnknownMusicTestId".into(),
            artist: "SonexoTest".into(),
            ..Default::default()
        };
        let result = lookup(
            &song,
            Source::YouTube,
            |_| Err(services::limited_error("Sonexo", 60)),
            |_| panic!("no retry during a cooldown"),
        );
        assert_eq!(result, Err(Failure::Limited));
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
                    Ok(vec!["Abc-123_456".into()])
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
            assert_eq!(rec.video, plain.video);
            assert_eq!(rec.art, plain.art);
            assert!(
                !rec.alternative(100),
                "must not retry the rejected Topic ID"
            );
        }
    }

    #[test]
    fn queued_metadata_cannot_replace_an_edited_link_or_a_different_source() {
        let mut t = track();
        let req = Request::new(9, &t, Source::YouTube, false);
        assert!(req.matches(9, &t, Source::YouTube, false));
        assert!(!req.matches(9, &t, Source::YouTube, true));
        assert!(!req.matches(10, &t, Source::YouTube, false));
        assert!(!req.matches(9, &t, Source::Music, false));
        t.youtube = "87DbU_dHJTg".into();
        assert!(!req.matches(9, &t, Source::YouTube, false));
        assert_eq!(req.resolve(true).unwrap().video, "Abc-123_456");
    }
}
