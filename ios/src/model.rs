//! Offline Sonexo catalog, local recordings and playback history.
use crate::{catalog, desktop::affinity, model};
use serde::{Deserialize, Serialize};
use std::{
    cell::OnceCell,
    collections::{HashMap, HashSet},
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

const STATE_FILE: &str = ".sonexo-library.json";
const HISTORY_LIMIT: usize = 64;
const NEIGHBORS: usize = 8;
const PRESETS: usize = affinity::PRESETS.len();
const WEB_VIDEOS: &str = include_str!("../../src/data/youtube.js");
const WEB_REPORTS: &str = include_str!("../../src/data/stream-reports.json");

/// Display and playback fields projected from the shared desktop model.
#[derive(Clone, Debug)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub cover: String,
    pub album_id: String,
    pub number: u32,
    pub youtube: String,
    pub file: Option<PathBuf>,
}

impl Track {
    fn new(source: &model::Track, file: Option<PathBuf>) -> Self {
        Self {
            id: source.id.clone(),
            title: source.title.clone(),
            artist: source.artist.clone(),
            album: source.album.clone(),
            cover: source.cover.clone(),
            album_id: source.album_id.clone(),
            number: source.number.into(),
            youtube: source.youtube.clone(),
            file,
        }
    }
}

#[derive(Default, Clone, Deserialize, Serialize)]
#[serde(default)]
struct State {
    current: String,
    preset: usize,
    saved: Vec<String>,
    history: Vec<String>,
    playlists: std::collections::BTreeMap<String,Vec<String>>,
    imported: Vec<model::Track>,
    counts: HashMap<String, u64>,
    weights: Option<affinity::Weights>,
    language: u8,
    others: bool,
    queue: Vec<String>,
    stop_at_end: bool,
    no_auto: bool,
    shuffle: bool,
    repeat_one: bool,
    repeat_all: Vec<String>,
    theme: u8,
    shape: u8,
    still: bool,
    source: u8,
    offline: bool,
}

pub struct Library {
    pub tracks: Vec<Track>,
    pub current: usize,
    documents: PathBuf,
    index: HashMap<String, usize>,
    entries: Vec<model::Track>,
    neighbors: Vec<[OnceCell<Vec<usize>>; PRESETS]>,
    state: State,
}

pub(crate) fn valid_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

// Only decode the JSON rows of the named array. Ignore the JavaScript module
// around it and keep the PC data if the web declaration changes format.
fn video_rows(source: &str) -> Option<Vec<Vec<String>>> {
    let declaration = source.split_once("const youtubePicks")?.1;
    let array = declaration
        .trim_start()
        .strip_prefix('=')?
        .trim_start()
        .strip_prefix('[')?;
    let rows = array.split_once("];")?.0.trim_end();
    let rows = rows.strip_suffix(',').unwrap_or(rows);
    serde_json::from_str(&format!("[{rows}]")).ok()
}

fn apply_web_videos(tracks: &mut [model::Track], source: &str) {
    let rows = video_rows(source).unwrap_or_default();
    let picks: HashMap<_, _> = rows
        .iter()
        .filter_map(|row| {
            let [artist, title, ids @ ..] = row.as_slice() else {
                return None;
            };
            let id = ids.iter().find(|id| valid_video_id(id))?;
            Some(((artist.as_str(), title.as_str()), id))
        })
        .collect();
    for track in tracks {
        if let Some(&id) = picks.get(&(track.artist.as_str(), track.title.as_str())) {
            track.youtube.clone_from(id);
        } else if !valid_video_id(&track.youtube) {
            track.youtube.clear();
        }
    }
}

fn apply_web_reports(tracks: &mut [model::Track], source: &str) {
    #[derive(Deserialize)]
    struct Report {
        date: String,
        totals: HashMap<String, u64>,
    }
    let Ok(reports) = serde_json::from_str::<HashMap<String, Report>>(source) else {
        return;
    };
    // Search uses stream totals for tie-breaking. Some PC entries already
    // have newer figures than the web album totals. Both use ISO dates.
    for track in tracks {
        let Some(report) = reports.get(&track.artist) else {
            continue;
        };
        let iso = report.date.len() == 10
            && report.date.bytes().enumerate().all(|(i, b)| {
                if matches!(i, 4 | 7) {
                    b == b'-'
                } else {
                    b.is_ascii_digit()
                }
            });
        if !iso || report.date <= track.streams_date {
            continue;
        }
        if let Some(&count) = report.totals.get(&track.title).filter(|&&n| n > 0) {
            track.streams = count;
            track.streams_date.clone_from(&report.date);
        }
    }
}

fn load_catalog() -> Vec<model::Track> {
    let mut tracks = catalog::load();
    apply_web_videos(&mut tracks, WEB_VIDEOS);
    apply_web_reports(&mut tracks, WEB_REPORTS);
    let sources: HashMap<&str, Vec<&str>> =
        serde_json::from_str(include_str!("../../desktop/assets/cover_sources.json"))
            .expect("invalid bundled artwork references");
    for track in &mut tracks {
        if let Some(url) = sources.get(track.album_id.as_str()).and_then(|v| v.first()) {
            track.cover = url.to_string();
        }
    }
    tracks
}

fn local_tracks(documents: &Path) -> Vec<(model::Track, PathBuf)> {
    let mut tracks = Vec::new();
    let mut folders = vec![documents.to_owned()];
    while let Some(folder) = folders.pop() {
        let Ok(entries) = fs::read_dir(folder) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            let path = entry.path();
            if kind.is_dir() {
                folders.push(path);
                continue;
            }
            // DirEntry::file_type does not follow links out of Documents.
            let ext = path.extension().unwrap_or_default().to_ascii_lowercase();
            if !kind.is_file()
                || !matches!(
                    ext.to_str(),
                    Some("aac" | "aif" | "aiff" | "caf" | "flac" | "m4a" | "mp3" | "wav")
                )
            {
                continue;
            }
            let stem = path.file_stem().unwrap_or_default().to_string_lossy();
            let (artist, title) = stem
                .split_once(" - ")
                .filter(|(a, t)| !a.trim().is_empty() && !t.trim().is_empty())
                .unwrap_or(("En mi dispositivo", &stem));
            // The absolute container path can change between iOS launches.
            let relative = path.strip_prefix(documents).unwrap();
            let id = format!("file:{}", relative.to_string_lossy());
            tracks.push((
                model::Track {
                    recording: id.clone(),
                    id,
                    title: title.trim().to_owned(),
                    artist: artist.trim().to_owned(),
                    external: true,
                    ..model::Track::default()
                },
                path,
            ));
        }
    }
    tracks.sort_unstable_by(|a, b| a.0.id.cmp(&b.0.id));
    tracks
}

impl Library {
    pub fn open(documents: &Path) -> Self {
        let mut state: State = fs::read(documents.join(STATE_FILE))
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        if state.preset >= PRESETS {
            state.preset = 0;
        }
        let mut entries = load_catalog();
        entries.extend(state.imported.iter().filter(|e|e.id.starts_with("import:")).cloned());
        let mut library = Self {
            documents: documents.to_owned(),
            neighbors: vec![Default::default(); entries.len()],
            tracks: entries
                .iter()
                .map(|entry| Track::new(entry, None))
                .collect(),
            entries,
            current: 0,
            index: HashMap::new(),
            state,
        };
        library.rescan();
        library
    }

    pub fn rescan(&mut self) {
        self.tracks.truncate(self.neighbors.len());
        self.entries.truncate(self.neighbors.len());
        for (entry, path) in local_tracks(&self.documents) {
            self.tracks.push(Track::new(&entry, Some(path)));
            self.entries.push(entry);
        }
        self.index = self
            .tracks
            .iter()
            .enumerate()
            .map(|(i, track)| (track.id.clone(), i))
            .collect();
        self.current = self.index.get(&self.state.current).copied().unwrap_or(0);
        self.state.current.clone_from(&self.tracks[self.current].id);
    }

    fn persist(&self) -> bool {
        // Replace only the app's state, leaving the last good copy intact on failure.
        let write = || -> io::Result<()> {
            let data = serde_json::to_vec(&self.state)?;
            let tmp = self
                .documents
                .join(format!(".sonexo-library-{}.tmp", std::process::id()));
            let mut file = fs::File::create_new(&tmp)?;
            let result = file.write_all(&data);
            drop(file);
            let result = result.and_then(|_| fs::rename(&tmp, self.documents.join(STATE_FILE)));
            if result.is_err() {
                let _ = fs::remove_file(&tmp);
            }
            result
        };
        if let Err(error) = write() {
            eprintln!("Could not save Sonexo library: {error}");
            false
        } else { true }
    }

    pub fn local(&self) -> Vec<usize> {
        (self.neighbors.len()..self.tracks.len()).collect()
    }

    pub fn preset(&self) -> usize {
        self.state.preset
    }

    pub fn set_preset(&mut self, i: usize) {
        if i < PRESETS && (i != self.preset() || self.state.weights.is_some()) {
            self.state.weights = None;
            self.state.preset = i;
            self.invalidate();
            self.persist();
        }
    }

    pub fn orbit(&self) -> Vec<usize> {
        if let Some(row) = self.neighbors.get(self.current) {
            // A redraw can ask for this orbit many times. Rank each immutable
            // catalog seed and preset once, without scoring unrelated local files.
            let preset = self.preset();
            return row[preset]
                .get_or_init(|| {
                    affinity::rank(
                        &self.entries[..self.neighbors.len()],
                        self.current,
                        &self.weights(),
                        self.state.language,
                        self.state.others,
                        NEIGHBORS,
                    )
                    .into_iter()
                    .map(|(i, _)| i)
                    .collect()
                })
                .clone();
        }
        let first = self.neighbors.len();
        (self.current + 1..self.tracks.len())
            .chain(first..self.current)
            .take(NEIGHBORS)
            .collect()
    }

    pub fn select(&mut self, i: usize) {
        if i == self.current || i >= self.tracks.len() {
            return;
        }
        let previous = std::mem::replace(&mut self.state.current, self.tracks[i].id.clone());
        self.state.history.push(previous);
        let excess = self.state.history.len().saturating_sub(HISTORY_LIMIT);
        self.state.history.drain(..excess);
        self.current = i;
        self.persist();
    }

    pub fn advance(&mut self) {
        if let Some(next) = self.dequeue() {
            self.select(next);
            return;
        }
        if self.state.shuffle {
            let choices = if self.tracks[self.current].file.is_some() {
                self.local()
            } else { (0..self.neighbors.len()).collect() };
            if choices.len()>1 {
                let n=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().subsec_nanos() as usize;
                let i=n%choices.len();
                self.select(if choices[i]==self.current{choices[(i+1)%choices.len()]}else{choices[i]});
                return;
            }
        }
        // Prefer the first unheard neighbor, then the least recently heard.
        // Different editions of a recording count as the same listen.
        let next = self.orbit().into_iter().min_by_key(|&i| {
            self.state.history.iter().rposition(|id| {
                self.index
                    .get(id)
                    .is_some_and(|&j| self.entries[j].recording == self.entries[i].recording)
            })
        });
        if let Some(i) = next {
            self.select(i);
        }
    }

    pub fn previous(&mut self) {
        let local = self.tracks[self.current].file.is_some();
        while let Some(id) = self.state.history.pop() {
            // Previous while listening to a local queue must not request a
            // network preview (especially when the device is locked).
            if local && !id.starts_with("file:") {
                self.state.history.push(id);
                return;
            }
            if let Some(&i) = self.index.get(&id) {
                if i != self.current {
                    self.current = i;
                    self.state.current = id;
                    self.persist();
                    return;
                }
            }
        }
    }

    pub fn saved(&self) -> Vec<usize> {
        self.state
            .saved
            .iter()
            .filter_map(|id| self.index.get(id).copied())
            .collect()
    }

    pub fn is_saved(&self, i: usize) -> bool {
        self.tracks
            .get(i)
            .is_some_and(|track| self.state.saved.contains(&track.id))
    }

    pub fn toggle_saved(&mut self) {
        let id = &self.tracks[self.current].id;
        if self.is_saved(self.current) {
            self.state.saved.retain(|other| other != id);
        } else {
            self.state.saved.insert(0, id.clone());
        }
        self.persist();
    }

    pub fn search(&self, query: &str) -> Vec<usize> {
        let mut result = catalog::search(&self.entries, query, false);
        // The shared engine returns the chart for an empty query. Otherwise
        // append tracks from matching albums after direct song/artist hits.
        if query.chars().any(char::is_alphanumeric) {
            let albums: HashSet<_> = catalog::search(&self.entries, query, true)
                .into_iter()
                .map(|i| &self.entries[i].album_id)
                .collect();
            let seen: HashSet<_> = result.iter().copied().collect();
            result.extend(
                (0..self.neighbors.len())
                    .filter(|i| !seen.contains(i) && albums.contains(&self.entries[*i].album_id)),
            );
        }
        result
    }
}

#[path = "exchange.rs"]
mod exchange;
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Documents(PathBuf);

    impl Documents {
        fn new() -> Self {
            static COUNTER: AtomicUsize = AtomicUsize::new(0);
            let root = std::env::temp_dir().join(format!(
                "sonexo-test-{}-{}",
                std::process::id(),
                COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&root).unwrap();
            Self(root)
        }
    }

    impl Drop for Documents {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn bundled_web_picks_match_the_primary_choice_for_each_exact_song() {
        let rows = video_rows(WEB_VIDEOS).expect("web picks must be readable as data");
        let mut expected = HashMap::new();
        for row in &rows {
            assert!(row.len() >= 3 && row[2..].iter().all(|id| valid_video_id(id)));
            expected.insert((&row[0], &row[1]), &row[2]);
        }
        let mut matched = 0;
        for track in load_catalog() {
            assert!(track.youtube.is_empty() || valid_video_id(&track.youtube));
            if let Some(&first) = expected.get(&(&track.artist, &track.title)) {
                assert_eq!(&track.youtube, first);
                matched += 1;
            }
        }
        assert!(
            matched >= 500,
            "unexpected loss of exact web matches: {matched}"
        );
    }

    #[test]
    fn video_updates_preserve_edition_artist_and_safe_fallbacks() {
        let mut tracks = catalog::load();
        tracks[0].youtube.clear();
        let web = r#"const youtubePicks = [
            ["Tame Impala","Let It Happen","invalid","aB-1234567_"],
            ["Tame Impala","Nangs","1234567890x"],
            ["Other Artist","The Moment","1234567890x"],
            ["Tame Impala","The Moment (Remix)","1234567890x"],
            ["Tame Impala","The Moment","wrong/path/"],
        ]; ignored();"#;
        let original = tracks[2].youtube.clone();
        apply_web_videos(&mut tracks, web);
        assert_eq!(tracks[0].youtube, "aB-1234567_");
        assert_eq!(tracks[1].youtube, "1234567890x");
        assert_eq!(tracks[2].youtube, original);
        apply_web_videos(&mut tracks, "const youtubePicks=[unreadable()];");
        assert_eq!(tracks[1].youtube, "1234567890x");
    }

    #[test]
    fn only_newer_web_totals_affect_search_popularity() {
        let mut tracks = catalog::load();
        tracks[0].streams = 1;
        tracks[0].streams_date.clear();
        apply_web_reports(&mut tracks, WEB_REPORTS);
        assert!(tracks[0].streams > 1);
        let older = r#"{"Tame Impala":{"date":"2001-01-01","totals":{"Let It Happen":1}}}"#;
        apply_web_reports(&mut tracks, older);
        assert!(tracks[0].streams > 1);
    }

    #[test]
    fn catalog_artwork_and_orbits_follow_the_desktop_engine() {
        let docs = Documents::new();
        let mut library = Library::open(&docs.0);
        assert_eq!(library.index.len(), 582);
        assert_eq!(library.tracks[0].title, "Let It Happen");
        assert_eq!(library.tracks[0].artist, "Tame Impala");
        assert_eq!(library.tracks[0].album, "Currents");
        assert!(library.tracks[0]
            .cover
            .starts_with("https://is1-ssl.mzstatic.com/"));
        assert_eq!(library.orbit(), [29, 21, 254, 322, 273, 294, 372, 95]);
        library.set_preset(3);
        assert_eq!(library.orbit(), [32, 23, 262, 367, 95, 307, 325, 318]);
        for track in &library.tracks {
            assert!(track.cover.starts_with("https://"));
            assert!(!track.album_id.is_empty() && track.number > 0);
            assert!(track.youtube.is_empty() || track.youtube.len() == 11);
        }
        for preset in 0..PRESETS {
            library.set_preset(preset);
            let row = library.orbit();
            assert_eq!(row.len(), 8);
            assert!(!row.contains(&library.current));
            assert_eq!(row.iter().collect::<HashSet<_>>().len(), 8);
        }
    }

    #[test]
    fn autoplay_explores_the_orbit_and_previous_walks_back() {
        let docs = Documents::new();
        let mut library = Library::open(&docs.0);
        let mut route = vec![0];
        for _ in 0..80 {
            let orbit = library.orbit();
            library.advance();
            assert!(orbit.contains(&library.current));
            assert!(!route.iter().rev().take(8).any(|&i| i == library.current));
            route.push(library.current);
        }
        assert_eq!(route[1], 29);
        let mut restored = Library::open(&docs.0);
        for &i in route.iter().rev().take(HISTORY_LIMIT + 1) {
            assert_eq!(restored.current, i);
            restored.previous();
        }
    }

    #[test]
    fn searches_chart_albums_and_accented_titles() {
        let docs = Documents::new();
        let library = Library::open(&docs.0);
        let chart = library.search("");
        assert_eq!(chart.len(), 50);
        assert_eq!(library.entries[chart[0]].rank, 1);
        assert_eq!(library.search("TameImpalaLetItHappen")[0], 0);
        assert_eq!(library.search("Let it happen by Tame Impala")[0], 0);
        assert!(library.search("Currents").contains(&0));
        let i = library.search("el ultimo polvo caramelos")[0];
        assert_eq!(library.tracks[i].title, "El Último Polvo");
        assert!(library.search("zznonexistent").is_empty());
    }

    #[test]
    fn files_survive_rescans_and_container_moves() {
        let docs = Documents::new();
        let root = docs.0.join("Documents");
        fs::create_dir_all(root.join("Music")).unwrap();
        for name in [
            "Music/Álex - Canción.M4A",
            "Acoustic.flac",
            ".hidden.mp3",
            "notes.txt",
        ] {
            fs::write(root.join(name), b"data").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(&root, root.join("Music/loop")).unwrap();
        let mut library = Library::open(&root);
        assert_eq!(library.local().len(), 2);
        library.toggle_saved();
        library.set_preset(4);
        let song = library.search("alex cancion")[0];
        library.select(song);
        library.toggle_saved();
        assert_eq!(library.orbit(), [library.local()[0]]);
        library.advance();
        library.previous();
        assert_eq!(library.current, song);
        fs::write(root.join("B.wav"), b"data").unwrap();
        library.rescan();
        assert_eq!(library.current, song + 1);
        assert_eq!(library.saved(), [song + 1, 0]);
        let moved = docs.0.join("Moved");
        fs::rename(root, &moved).unwrap();
        let mut library = Library::open(&moved);
        assert_eq!(library.preset(), 4);
        assert!(library.is_saved(library.current));
        let file = library.tracks[library.current].file.as_ref().unwrap();
        assert_eq!(*file, moved.join("Music/Álex - Canción.M4A"));
        fs::remove_file(file).unwrap();
        library.rescan();
        assert_eq!(library.current, 0);
        assert_eq!(library.saved(), [0]);
        library.toggle_saved();
        assert!(library.saved().is_empty());
        fs::remove_file(moved.join("B.wav")).unwrap();
        library.rescan();
        let only = library.local()[0];
        library.select(only);
        assert!(library.orbit().is_empty());
        library.advance();
        assert_eq!(library.current, only);
    }

    #[test]
    fn previous_from_first_import_never_opens_a_network_preview() {
        let docs = Documents::new();
        for filename in ["a.mp3", "b.m4a"] {
            fs::write(docs.0.join(filename), b"data").unwrap();
        }
        let mut library = Library::open(&docs.0);
        let first = library.local()[0];
        library.select(first);
        library.previous();
        assert_eq!(library.current, first);
        library.advance();
        assert_ne!(library.current, first);
        library.previous();
        library.previous();
        assert_eq!(library.current, first);
    }

    #[test]
    fn invalid_state_and_out_of_bounds_selections_are_safe() {
        let docs = Documents::new();
        for input in [
            "{",
            r#"{"current":"missing","preset":999,"history":["missing"]}"#,
        ] {
            fs::write(docs.0.join(STATE_FILE), input).unwrap();
            let mut library = Library::open(&docs.0);
            library.previous();
            library.select(usize::MAX);
            library.set_preset(usize::MAX);
            assert_eq!(library.current, 0);
            assert_eq!(library.preset(), 0);
            assert_eq!(library.orbit().len(), 8);
        }
    }
}

include!(concat!(env!("OUT_DIR"),"/music.rs"));
impl Library {
    pub fn video_choice(&self) -> Option<(&str,bool)> {
        let t=&self.tracks[self.current];
        let normal=t.youtube.as_str();
        let song=LOCAL_MUSIC.iter().find(|&&(a,b,topic,clip)|
            (normal==topic || Some(normal)==clip || normal.is_empty())
            && t.title.eq_ignore_ascii_case(b) && (t.artist.eq_ignore_ascii_case(a)
               || (a=="The Goo Goo Dolls" && t.artist=="Goo Goo Dolls")));
        if let Some(&(_,_,topic,clip))=song{
            if self.source()==2 {return Some((topic,true))}
            return Some((clip.unwrap_or(topic),false))
        }
        valid_video_id(normal).then_some((normal,false))
    }
}
