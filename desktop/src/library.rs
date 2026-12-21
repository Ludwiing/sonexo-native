//! Stable track IDs are persisted. Only the live catalog uses vector indices.
use crate::{
    affinity::{self, Weights, PRESETS},
    catalog,
    model::Track,
    share,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::PathBuf,
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

pub fn fold(s: &str) -> String {
    s.nfkd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}
pub fn random(seed: &mut u64) -> f64 {
    *seed = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    (*seed >> 11) as f64 / ((1u64 << 53) as f64)
}
#[derive(Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Activity {
    pub liked: bool,
    pub saved: bool,
    pub plays: u32,
    pub searches: u32,
}
impl Activity {
    pub fn member(&self) -> bool {
        self.liked || self.saved || self.plays >= 21
    }
    pub fn score(&self) -> f64 {
        (if self.liked {
            6.
        } else if self.saved {
            3.
        } else {
            0.
        }) + 2. * (1. + self.plays as f64).log2()
            + (1. + self.searches as f64).log2()
    }
}
#[derive(Default, Clone, Serialize, Deserialize)]
pub struct List {
    pub name: String,
    pub ids: Vec<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Profile {
    // Local account mix-up guard, never a credential.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orbit_owner: Option<String>,
    /// Random identifier for this profile's entry in the OS keychain.
    /// The refresh token itself is never part of the library.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub web_slot: Option<String>,
    /// A disconnected device pending keychain cleanup. Never used for sync.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web_forget: Option<String>,
    /// Last remote music state, used to preserve local edits after a restart.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub web_baseline: Option<crate::sync_model::Baseline>,
    /// Last play totals raised by an absolute web snapshot. Local only.
    /// The GitHub wire format still contains just a single total per song.
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    pub web_play_floor: HashMap<String, u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub google_account: Option<crate::google::Account>,
    /// Signed-in GitHub account for My profile and synchronization. The
    /// token is kept in the system keychain, never in this file.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub github: Option<crate::github::Remembered>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub youtube_player: Option<crate::youtube::Source>,
    pub youtube_continue: bool,
    #[cfg(target_os = "linux")]
    pub video_renderer: crate::youtube::embedded::Renderer,
    pub name: String,
    pub language: u8,
    pub saver: bool,
    pub offline: bool,
    pub reduced: bool,
    pub round_covers: bool,
    pub neon: bool,
    pub depth: bool,
    pub rotate: bool,
    pub weights: Weights,
    pub lang: u8,
    pub different: bool,
    pub volume: f32,
    pub stats: HashMap<String, Activity>,
    pub searches: Vec<String>,
    pub history: Vec<String>,
    /// Local-only recording identities for Affinity Loop; the visible history stays at 50.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub heard_keys: Vec<String>,
    pub albums: Vec<String>,
    pub records: Vec<Track>,
    pub lists: Vec<List>,
    pub maps: Vec<share::Map>,
    pub composition: HashMap<String, (String, String)>,
    pub files: HashMap<String, String>,
    pub videos: HashMap<String, String>,
    pub round: Vec<String>,
    pub chart: Vec<String>,
    pub chart_date: String,
    /// Kept so older profiles still load. The opening song no longer
    /// alternates with the listener's orbit.
    pub next_personal: bool,
}
impl Default for Profile {
    fn default() -> Self {
        Self {
            orbit_owner: None,
            web_slot: None,
            web_forget: None,
            web_baseline: None,
            web_play_floor: HashMap::new(),
            google_account: None,
            github: None,
            youtube_player: None,
            youtube_continue: true,
            #[cfg(target_os = "linux")]
            video_renderer: Default::default(),
            name: String::new(),
            language: 0,
            saver: false,
            offline: false,
            reduced: false,
            round_covers: true,
            neon: false,
            depth: true,
            rotate: true,
            weights: PRESETS[0],
            lang: 0,
            different: false,
            volume: 0.7,
            stats: HashMap::new(),
            searches: vec![],
            history: vec![],
            heard_keys: vec![],
            albums: vec![],
            records: vec![],
            lists: vec![],
            maps: vec![],
            composition: HashMap::new(),
            files: HashMap::new(),
            videos: HashMap::new(),
            round: vec![],
            chart: vec![],
            chart_date: catalog::CHART_DATE.to_owned(),
            next_personal: false,
        }
    }
}
pub const DATA_NAME: &str = if cfg!(feature = "isolated-preview") {
    "SonexoNativePreview"
} else {
    "SonexoNative"
};

impl Profile {
    pub fn file() -> PathBuf {
        directories::ProjectDirs::from("app", "Sonexo", DATA_NAME)
            .map(|p| p.data_local_dir().to_path_buf())
            .unwrap_or_else(|| {
                PathBuf::from(if cfg!(feature = "isolated-preview") {
                    ".sonexo-native-preview"
                } else {
                    ".sonexo-native"
                })
            })
            .join("library.json")
    }
    pub fn load() -> Result<Self, String> {
        let mut p: Self = match fs::read(Self::file()) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Self::default(),
            Err(e) => return Err(e.to_string()),
        };
        if p.weights.iter().all(|&v| v == 0) || p.weights.iter().any(|&v| v > 100) {
            p.weights = PRESETS[0]
        }
        p.lang = p.lang.min(4);
        p.language = p.language.min(2);
        p.maps.retain(|m| share::validate(m).is_ok());
        Ok(p)
    }
    pub fn store(&self) -> std::io::Result<()> {
        let path = Self::file();
        fs::create_dir_all(path.parent().unwrap())?;
        let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp)?;
        f.write_all(&serde_json::to_vec(self)?)?;
        f.sync_all()?;
        drop(f);
        fs::rename(tmp, path)
    }
    pub fn clear_activity(&mut self) {
        self.web_play_floor.clear();
        self.stats.retain(|_, a| {
            a.plays = 0;
            a.searches = 0;
            a.liked || a.saved
        });
        self.searches.clear();
        self.history.clear();
        self.heard_keys.clear();
    }
}
pub fn recent(items: &mut Vec<String>, id: &str, limit: usize) {
    items.retain(|s| s != id);
    items.insert(0, id.into());
    items.truncate(limit)
}
/// Text equality cannot resolve two distinct, known provider identities.
/// Synthetic IDs (e.g. a Kworb row) are not Apple collection IDs.
pub(crate) fn conflicting_edition(a: &Track, b: &Track) -> bool {
    let distinct = |x: &str, y: &str| !x.is_empty() && !y.is_empty() && x != y;
    distinct(&a.apple, &b.apple)
        || distinct(&a.spotify, &b.spotify)
        || (distinct(&a.album_id, &b.album_id)
            && [&a.album_id, &b.album_id]
                .iter()
                .all(|s| s.bytes().all(|b| b.is_ascii_digit())))
}

pub fn album_key(t: &Track) -> String {
    if !t.album_id.is_empty() {
        return t.album_id.clone();
    }
    format!(
        "{}|{}",
        if t.album_artist.is_empty()
            || matches!(
                t.album_artist.as_str(),
                "Various Artists" | "Varios artistas"
            )
        {
            &t.artist
        } else {
            &t.album_artist
        },
        t.album
    )
}
pub fn artist(t: &Track) -> &str {
    if t.album_artist.is_empty()
        || matches!(
            t.album_artist.as_str(),
            "Various Artists" | "Varios artistas"
        )
    {
        &t.artist
    } else {
        &t.album_artist
    }
}
pub struct Library {
    pub p: Profile,
    pub t: Vec<Track>,
    pub genres: Vec<catalog::Genre>,
    pub ids: HashMap<String, usize>,
    hay: Vec<String>,
    pub members: Vec<Vec<usize>>,
    pub(crate) base: usize,
}
impl Library {
    pub fn new(p: Profile) -> Self {
        let mut db = Self {
            p,
            t: vec![],
            genres: catalog::genres(),
            ids: HashMap::new(),
            hay: vec![],
            members: vec![],
            base: 0,
        };
        // Distinct bundled editions retain upstream order even when external IDs overlap.
        for t in catalog::load() {
            db.append(t);
        }
        db.base = db.t.len();
        for t in std::mem::take(&mut db.p.records) {
            db.insert(t);
        }
        if !db.p.chart.is_empty() {
            for t in &mut db.t {
                t.rank =
                    db.p.chart
                        .iter()
                        .position(|s| s == &t.id)
                        .map_or(0, |i| (i + 1) as u8)
            }
        }
        db
    }
    /// Shared maps and live search must use the same edition when resolving
    /// a song. A missing album cannot break a tie between multiple releases.
    pub fn identifier(&self, t: &Track) -> Option<usize> {
        if let Some(&i) = self.ids.get(&t.id) {
            return Some(i);
        }
        let mut best = None;
        let mut tied = false;
        for (i, s) in self.t.iter().enumerate() {
            if conflicting_edition(s, t) {
                continue;
            }
            if (!t.apple.is_empty() && t.apple == s.apple)
                || (!t.spotify.is_empty() && t.spotify == s.spotify)
            {
                return Some(i);
            }
            if !s.title.eq_ignore_ascii_case(&t.title) || !s.artist.eq_ignore_ascii_case(&t.artist)
            {
                continue;
            }
            let same_release = !t.album_id.is_empty() && s.album_id == t.album_id;
            let named = !t.album.is_empty() && !s.album.is_empty();
            if !same_release && named && !s.album.eq_ignore_ascii_case(&t.album) {
                continue;
            }
            let rank = (same_release, named);
            match best {
                Some((_, prev)) if rank < prev => continue,
                Some((_, prev)) if rank == prev => tied = true,
                _ => {
                    best = Some((i, rank));
                    tied = false;
                }
            }
        }
        best.filter(|_| !tied).map(|(i, _)| i)
    }

    pub fn insert(&mut self, mut t: Track) -> usize {
        if t.id.is_empty() {
            t.id = format!("online:{}:{}:{}", t.artist, t.album, t.title);
        }
        if let Some(i) = self.identifier(&t) {
            let s = &mut self.t[i];
            // A sparse import may be the first record we see. Let a later
            // provider lookup fill missing features only for that same edition.
            // Personal edits, editorial data and manual video choices win.
            if s.external
                && t.external
                && !conflicting_edition(s, &t)
                && (s.id == t.id
                    || (!s.apple.is_empty() && s.apple == t.apple)
                    || (!s.spotify.is_empty() && s.spotify == t.spotify))
            {
                if s.year == 0 {
                    s.year = t.year;
                }
                if s.duration == 0 {
                    s.duration = t.duration;
                }
                if s.bpm == 0. && (1.0..=999.0).contains(&t.bpm) {
                    s.bpm = t.bpm;
                }
                if s.language.is_empty() {
                    s.language = t.language;
                }
                if s.profile.is_empty() {
                    s.profile = t.profile;
                }
                if s.themes.is_empty() {
                    s.themes = t.themes;
                }
                if s.album_genres.is_empty() {
                    s.album_genres = t.album_genres;
                }
                if s.tags.is_empty() && !t.tags.is_empty() {
                    s.tags = t.tags;
                    s.inferred |= t.inferred;
                }
                if s.genres.is_empty() && !t.genres.is_empty() {
                    s.genres = t.genres;
                    s.inferred |= t.inferred;
                }
                if !self.p.composition.contains_key(&s.id) {
                    if s.chords.is_empty() {
                        s.chords = t.chords;
                    }
                    if s.structure.is_empty() {
                        s.structure = t.structure;
                    }
                }
                self.members[i] = catalog::memberships(s, &self.genres);
            }
            // A complete multi-disc lookup replaces the per-disc number
            // from a prior search. Keep the flattened order on later searches.
            if s.external
                && t.external
                && s.album_id == t.album_id
                && s.id == t.id
                && (s.id.starts_with("itunes:") || s.id.starts_with("mb:"))
            {
                s.number = s.number.max(t.number);
            }
            if s.preview.is_empty() {
                s.preview = t.preview
            }
            if s.cover.is_empty() {
                s.cover = t.cover
            }
            if s.apple.is_empty() {
                s.apple = t.apple
            }
            if s.youtube.is_empty() {
                s.youtube = t.youtube
            }
            if s.spotify.is_empty() {
                s.spotify = t.spotify
            }
            if t.rank > 0 {
                s.rank = t.rank
            }
            return i;
        }
        self.append(t)
    }
    fn append(&mut self, mut t: Track) -> usize {
        let i = self.t.len();
        self.ids.insert(t.id.clone(), i);
        self.hay
            .push(fold(&format!("{} {} {}", t.artist, t.title, t.album)));
        self.members.push(catalog::memberships(&t, &self.genres));
        if let Some((ch, st)) = self.p.composition.get(&t.id) {
            t.chords = ch.clone();
            t.structure = st.clone()
        }
        if let Some(v) = self.p.videos.get(&t.id) {
            t.youtube = v.clone()
        }
        self.t.push(t);
        i
    }
    pub fn replace(&mut self, i: usize, t: Track) {
        self.members[i] = catalog::memberships(&t, &self.genres);
        self.hay[i] = fold(&format!("{} {} {}", t.artist, t.title, t.album));
        self.t[i] = t;
    }
    pub fn snapshot(&self) -> Profile {
        let mut keep = HashSet::new();
        keep.extend(self.p.stats.keys().cloned());
        for l in &self.p.lists {
            keep.extend(l.ids.iter().cloned())
        }
        for v in [
            &self.p.history,
            &self.p.searches,
            &self.p.chart,
            &self.p.albums,
        ] {
            keep.extend(v.iter().cloned())
        }
        keep.extend(
            self.p
                .composition
                .keys()
                .chain(self.p.videos.keys())
                .chain(self.p.files.keys())
                .cloned(),
        );
        let mut profile = self.p.clone();
        profile.records = self.t[self.base..]
            .iter()
            .filter(|t| keep.contains(&t.id))
            .map(|t| {
                let mut t = t.clone();
                t.preview.clear();
                t
            })
            .collect();
        profile
    }
    pub fn ids_for(&self, ids: &[String]) -> Vec<usize> {
        ids.iter()
            .filter_map(|s| self.ids.get(s).copied())
            .collect()
    }
    pub fn ids_of(&self, rows: &[usize]) -> Vec<String> {
        rows.iter().map(|&i| self.t[i].id.clone()).collect()
    }
    pub fn search(&self, q: &str) -> Vec<usize> {
        let q = fold(q);
        if q.is_empty() && !self.p.searches.is_empty() {
            return self.ids_for(&self.p.searches);
        }
        let mut r: Vec<_> = self
            .hay
            .iter()
            .enumerate()
            .filter(|(i, h)| {
                if q.is_empty() {
                    self.t[*i].rank > 0
                } else {
                    q.split_whitespace().all(|w| h.contains(w))
                }
            })
            .map(|(i, _)| i)
            .collect();
        r.sort_by_cached_key(|&i| {
            let t = &self.t[i];
            let title = fold(&t.title);
            (
                title != q,
                !title.starts_with(&q),
                if q.is_empty() { t.rank } else { 0 },
                u64::MAX - t.streams,
                t.rank.wrapping_sub(1),
            )
        });
        r
    }
    pub fn genre(&self, i: usize) -> usize {
        self.members[i].first().copied().unwrap_or_default()
    }
    pub fn in_genre(&self, g: usize) -> Vec<usize> {
        (0..self.t.len())
            .filter(|&i| self.members[i].contains(&g))
            .collect()
    }
    pub fn album(&self, i: usize) -> Vec<usize> {
        let key = album_key(&self.t[i]);
        let mut rows: Vec<_> = self
            .t
            .iter()
            .enumerate()
            .filter(|(_, t)| album_key(t) == key)
            .map(|(j, _)| j)
            .collect();
        rows.sort_by_key(|&j| self.t[j].number);
        rows
    }
    pub fn by_artist(&self, i: usize) -> Vec<usize> {
        let mut rows: Vec<_> = self
            .t
            .iter()
            .enumerate()
            .filter(|(_, t)| artist(t) == artist(&self.t[i]))
            .map(|(j, _)| j)
            .collect();
        rows.sort_by_key(|&j| u64::MAX - self.t[j].streams);
        self.unique(rows)
    }
    pub fn unique(&self, items: Vec<usize>) -> Vec<usize> {
        let mut seen = HashSet::new();
        items
            .into_iter()
            .filter(|&i| seen.insert(affinity::recording_key(&self.t[i])))
            .collect()
    }
    pub fn stat(&self, i: usize) -> Activity {
        self.p.stats.get(&self.t[i].id).cloned().unwrap_or_default()
    }
    pub fn stat_mut(&mut self, i: usize) -> &mut Activity {
        self.p.stats.entry(self.t[i].id.clone()).or_default()
    }
    pub fn orbit(&self) -> Vec<usize> {
        let mut v: Vec<_> = (0..self.t.len())
            .filter(|&i| self.stat(i).member())
            .collect();
        v.sort_by(|&a, &b| self.stat(b).score().total_cmp(&self.stat(a).score()));
        self.unique(v)
    }
    pub fn ranked(&self, i: usize, n: usize) -> Vec<(usize, affinity::Match)> {
        affinity::recommend(
            &self.t,
            i,
            &self.p.weights,
            self.p.lang,
            self.p.different,
            n,
        )
    }
    pub fn mix(&self, i: usize) -> Vec<usize> {
        self.ranked(i, 120)
            .into_iter()
            .map(|x| x.0)
            .filter(|&j| album_key(&self.t[i]) != album_key(&self.t[j]))
            .take(15)
            .collect()
    }
    /// The song Sonexo opens with, as on sonexo.app: a random song from the
    /// day's global chart, which in season carries its holiday songs. It
    /// rotates without repeats until the whole list has come up.
    pub fn home(&mut self, rng: &mut u64) -> usize {
        let mut chart: Vec<_> = (0..self.t.len()).filter(|&i| self.t[i].rank > 0).collect();
        if chart.is_empty() {
            chart.extend(0..self.t.len())
        }
        let mut available: Vec<_> = chart
            .iter()
            .copied()
            .filter(|&i| !self.p.round.contains(&self.t[i].id))
            .collect();
        if available.is_empty() {
            let last = self.p.round.last().cloned();
            self.p.round.clear();
            available = chart;
            if available.len() > 1 {
                available.retain(|&i| Some(&self.t[i].id) != last.as_ref());
            }
        }
        let id = available[(random(rng) * available.len() as f64) as usize];
        self.p.round.push(self.t[id].id.clone());
        id
    }
    pub fn path(&self, items: &[usize], affinity_path: bool, rng: &mut u64) -> Vec<usize> {
        let mut remain = self.unique(items.to_vec());
        let mut path: Vec<usize> = Vec::new();
        while !remain.is_empty() {
            let mut candidates: Vec<_> = remain
                .iter()
                .map(|&j| {
                    let score = if affinity_path {
                        path.last().map_or(0., |&i| {
                            let a = affinity::compare(&self.t[i], &self.t[j], &self.p.weights);
                            if a.linked && !a.limited {
                                a.score
                            } else {
                                0.
                            }
                        })
                    } else {
                        0.
                    };
                    (j, score)
                })
                .collect();
            if candidates.iter().all(|x| x.1 == 0.) {
                for (j, s) in &mut candidates {
                    *s = self.stat(*j).score().max(1.)
                }
            }
            candidates.sort_by(|a, b| b.1.total_cmp(&a.1));
            if affinity_path {
                candidates.truncate(3)
            }
            let mut draw = random(rng) * candidates.iter().map(|x| x.1 * x.1).sum::<f64>();
            let &next = &candidates
                .iter()
                .find(|x| {
                    draw -= x.1 * x.1;
                    draw <= 0.
                })
                .unwrap_or(&candidates[0])
                .0;
            path.push(next);
            remain.retain(|&j| j != next);
        }
        path
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn play_threshold_and_non_stacking() {
        let mut a = Activity {
            plays: 20,
            searches: 99,
            ..Default::default()
        };
        assert!(!a.member());
        a.plays += 1;
        assert!(a.member());
        a.liked = true;
        let x = a.score();
        a.saved = true;
        assert_eq!(x, a.score());
        a.liked = false;
        assert!((x - a.score() - 3.).abs() < 1e-8)
    }
    #[test]
    fn activity_reset_keeps_library() {
        let mut p = Profile::default();
        p.stats.insert(
            "track".into(),
            Activity {
                plays: 9,
                liked: true,
                ..Default::default()
            },
        );
        p.clear_activity();
        assert!(p.stats["track"].liked);
        assert_eq!(p.stats["track"].plays, 0)
    }
    #[test]
    fn identical_labels_do_not_overwrite_a_pinned_edition() {
        let mut db = Library::new(Profile::default());
        let original = Track {
            id: "itunes:42".into(),
            apple: "42".into(),
            album_id: "51".into(),
            title: "Cobalto".into(),
            artist: "Siroco".into(),
            album: "Bruma".into(),
            external: true,
            number: 1,
            ..Default::default()
        };
        let i = db.insert(original.clone());
        db.insert(Track {
            number: 12,
            ..original.clone()
        });
        assert_eq!(db.insert(original.clone()), i);
        assert_eq!(db.t[i].number, 12);
        let other = Track {
            id: "itunes:43".into(),
            apple: "43".into(),
            preview: "different".into(),
            ..original.clone()
        };
        assert_ne!(db.insert(other), i);
        assert!(db.t[i].preview.is_empty());
        assert_ne!(
            db.insert(Track {
                id: "other-edition".into(),
                album_id: "52".into(),
                apple: String::new(),
                ..original
            }),
            i
        );
    }

    #[test]
    fn later_lookup_enriches_a_sparse_entry_without_moving_its_bookmark() {
        let mut db = Library::new(Default::default());
        let t = Track {
            title: "Original title".into(),
            artist: "Small band".into(),
            apple: "771234".into(),
            id: "shared:test".into(),
            external: true,
            youtube: "ManualId123".into(),
            ..Default::default()
        };
        let i = db.insert(t.clone());
        db.stat_mut(i).saved = true;
        let updated = Track {
            id: "itunes:771234".into(),
            bpm: 118.,
            genres: vec!["Bachata".into()],
            tags: vec!["guitarras".into()],
            inferred: true,
            year: 1999,
            youtube: "SecondId123".into(),
            ..t.clone()
        };
        assert_eq!(db.insert(updated.clone()), i);
        assert!(db.stat(i).saved && db.t[i].inferred);
        assert_eq!(db.t[i].bpm, 118.);
        assert_eq!(db.t[i].genres, updated.genres);
        assert_eq!(db.t[i].youtube, t.youtube);
        let alternate = Track {
            id: "itunes:771235".into(),
            apple: "771235".into(),
            ..updated
        };
        let j = db.insert(alternate);
        assert_ne!(i, j);
        let unknown = Track {
            id: "unresolved".into(),
            apple: String::new(),
            ..t
        };
        assert_eq!(db.identifier(&unknown), None);
        assert!(!db.stat(j).saved);
    }

    #[test]
    fn normalize_search_and_history() {
        assert_eq!(fold("BACHÁTA + Tú"), "bachata tu");
        let mut items = vec![];
        for i in ["A", "B", "A"] {
            recent(&mut items, i, 10)
        }
        assert_eq!(items, ["A", "B"]);
    }
    #[test]
    fn the_opening_song_comes_from_the_chart_even_with_a_full_orbit() {
        let mut db = Library::new(Profile::default());
        // Like every song outside the chart: the orbit no longer decides.
        let outside: Vec<usize> = (0..db.t.len())
            .filter(|&i| db.t[i].rank == 0)
            .take(40)
            .collect();
        for i in outside {
            db.stat_mut(i).liked = true;
            db.stat_mut(i).saved = true;
        }
        let mut rng = 7;
        for _ in 0..60 {
            let i = db.home(&mut rng);
            assert!(db.t[i].rank > 0, "{}", db.t[i].title);
        }
    }
    #[test]
    fn bundled_example_and_home() {
        let mut db = Library::new(Profile::default());
        let mut rng = 1;
        let i = db.search("Coldplay scientist")[0];
        let j = db.search("trouble coldplay")[0];
        let m = affinity::compare(&db.t[i], &db.t[j], &db.p.weights);
        assert_eq!(m.mass, 273);
        assert!((m.score - 86.41).abs() < 0.02, "{}", m.score);
        let mut seen = HashSet::new();
        for _ in 0..50 {
            assert!(seen.insert(db.home(&mut rng)))
        }
        let list = db.path(&[i, j, i], true, &mut rng);
        assert_eq!(list.len(), 2);
        assert!(list.contains(&i) && list.contains(&j));
    }
}
