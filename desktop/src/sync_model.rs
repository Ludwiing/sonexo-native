//! A music-only snapshot from Sonexo. Validation and matching have no side
//! effects. After the first confirmed import, a linked session can merge
//! additions without reapplying unchanged marks over later local edits.
use crate::{
    library::{album_key, conflicting_edition, Activity, Library, List},
    model::Track,
    share::{PublicTrack, RecordingIndex},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const INVALID: &str = "Datos de música no válidos / Invalid music data";
const TOO_BIG: &str = "La biblioteca supera el límite / Library is too large";
const PLAYLIST_NAME_LIMIT: usize = 240;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Snapshot {
    version: u8,
    orbit: Vec<Entry>,
    saved: Vec<PublicTrack>,
    albums: Vec<PublicTrack>,
    playlists: Vec<Playlist>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    track: PublicTrack,
    plays: u32,
    searches: u32,
    liked: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Playlist {
    title: String,
    tracks: Vec<PublicTrack>,
}

pub(crate) struct Preview {
    pub total: usize,
    pub songs: usize,
    pub likes: usize,
    pub saved: usize,
    pub albums: usize,
    pub playlists: usize,
    pub skipped: usize,
    tracks: Vec<(Track, Activity)>,
    bookmarks: Vec<Track>,
    // Index the preview, not the live catalog, which can grow during review.
    lists: Vec<(String, Vec<usize>)>,
}

/// Music-only state of the last successful read. Temporary sessions keep it
/// in memory. Remembered sessions save it with this profile, outside backups
/// sent to GitHub. Keys are resolved library IDs, independent of reply order.
#[derive(Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Baseline {
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    activity: HashMap<String, Activity>,
    #[serde(skip_serializing_if = "HashSet::is_empty")]
    albums: HashSet<String>,
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    lists: HashMap<String, HashSet<String>>,
}

fn valid_text(text: &str, limit: usize) -> bool {
    text.encode_utf16().count() <= limit && !text.chars().any(char::is_control)
}

// GitHub validates the complete imported name, including the source and
// duplicate number. Keep the longest prefix that fits without splitting a char.
fn playlist_name(title: &str, n: usize) -> String {
    let mut name = String::new();
    let suffix = if n == 1 {
        " · sonexo.app".to_owned()
    } else {
        format!(" ({n}) · sonexo.app")
    };
    let mut units = suffix.encode_utf16().count();
    for ch in title.chars() {
        units += ch.len_utf16();
        if units > PLAYLIST_NAME_LIMIT {
            break;
        }
        name.push(ch);
    }
    name.push_str(&suffix);
    name
}

// A saved song can supply metadata missing from an earlier orbit event
// or an older HTML import. Never overwrite a user-selected edition.
fn complete(t: &mut Track, extra: Track) {
    if t.apple.is_empty() {
        t.apple = extra.apple;
    }
    if t.cover.is_empty() {
        t.cover = extra.cover;
    }
    if t.album_id.is_empty() {
        t.album_id = extra.album_id;
    }
    if t.year == 0 {
        t.year = extra.year;
    }
    if t.genres.is_empty() {
        t.genres = extra.genres;
    }
}

fn insert(db: &mut Library, t: Track) -> (usize, bool) {
    if let Some(&i) = db.ids.get(&t.id) {
        if t.id.starts_with("orbit:") {
            let mut local = db.t[i].clone();
            complete(&mut local, t);
            let changed = local != db.t[i];
            if changed {
                db.replace(i, local);
            }
            return (i, changed);
        }
        let previous = db.t[i].clone();
        db.insert(t);
        return (i, previous != db.t[i]);
    }
    let count = db.t.len();
    (db.insert(t), db.t.len() != count)
}

fn merge(local: &mut Activity, remote: Activity) {
    local.liked |= remote.liked;
    local.saved |= remote.saved;
    local.plays = local.plays.max(remote.plays);
    local.searches = local.searches.max(remote.searches);
}

#[derive(Default)]
struct Batch {
    known: std::cell::OnceCell<RecordingIndex>,
    tracks: Vec<(Track, Activity)>,
    ids: HashMap<String, usize>,
    apple: HashMap<String, usize>,
    skipped: usize,
}

impl Batch {
    fn decode(&mut self, db: &Library, raw: PublicTrack) -> Result<Option<Track>, String> {
        if let PublicTrack::Seed(id, title) = &raw {
            if id.trim().is_empty()
                || title.trim().is_empty()
                || !valid_text(id, 120)
                || !valid_text(title, 200)
            {
                return Err(INVALID.into());
            }
            // A newer web catalogue may reference a seed that this desktop
            // release has never seen. There is no artist to identify it by.
            let seed = db.t.iter().find(|t| t.album_id == *id && t.title == *title);
            if seed.is_none() {
                self.skipped += 1;
            }
            return Ok(seed.cloned());
        }
        // Decode against an empty slice first so previously imported songs
        // lacking artwork and Apple IDs can receive the missing fields.
        // The decoder only accepts allowlisted Apple thumbnails. There is no
        // wire field for a playback URL, browser session or local file.
        let mut t = raw.decode(&[]).map_err(|_| INVALID)?;
        let edition = t.id.replacen("shared:", "orbit:", 1);
        if let Some(known) = self
            .known
            .get_or_init(|| RecordingIndex::new(&db.t))
            .find(&db.t, &t)
        {
            t.id.clone_from(&known.id);
        } else {
            // Preserve established IDs across HTML imports and GitHub restores.
            let bytes = serde_json::to_vec(&[&t.artist, &t.title, &t.album]).unwrap();
            let hash = ring::digest::digest(&ring::digest::SHA256, &bytes);
            let base = format!("orbit:{}", URL_SAFE_NO_PAD.encode(hash.as_ref()));
            t.id = if db.ids.contains_key(&base) {
                edition.clone()
            } else {
                base
            };
        }
        // An earlier sparse entry in this snapshot can have gained store IDs
        // from a bookmark. Keep a second, conflicting edition separate.
        if self
            .ids
            .get(&t.id)
            .is_some_and(|&i| conflicting_edition(&self.tracks[i].0, &t))
        {
            t.id = edition;
        }
        Ok(Some(t))
    }

    fn add(
        &mut self,
        db: &Library,
        raw: PublicTrack,
        activity: Activity,
    ) -> Result<Option<usize>, String> {
        let Some(t) = self.decode(db, raw)? else {
            return Ok(None);
        };
        let next = self.tracks.len();
        let i = self
            .ids
            .get(&t.id)
            .or_else(|| {
                self.apple
                    .get(&t.apple)
                    .filter(|&&i| !conflicting_edition(&self.tracks[i].0, &t))
            })
            .copied()
            .unwrap_or(next);
        self.ids.insert(t.id.clone(), i);
        if !t.apple.is_empty() {
            self.apple.insert(t.apple.clone(), i);
        }
        if i == next {
            self.tracks.push((t, activity));
        } else {
            complete(&mut self.tracks[i].0, t);
            merge(&mut self.tracks[i].1, activity);
        }
        Ok(Some(i))
    }
}

pub(crate) fn parse(bytes: &[u8], db: &Library) -> Result<Preview, String> {
    if bytes.len() > 1024 * 1024 {
        return Err(TOO_BIG.into());
    }
    if bytes.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(INVALID.into());
    }
    let data: Snapshot = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    if data.version != 1 {
        return Err(INVALID.into());
    }
    let count = data.orbit.len()
        + data.saved.len()
        + data.albums.len()
        + data.playlists.iter().map(|l| l.tracks.len()).sum::<usize>();
    if count > 5000 || data.playlists.len() > 256 {
        return Err(TOO_BIG.into());
    }

    let mut batch = Batch::default();
    for e in data.orbit {
        batch.add(
            db,
            e.track,
            Activity {
                liked: e.liked,
                plays: e.plays,
                searches: e.searches,
                saved: false,
            },
        )?;
    }
    for t in data.saved {
        batch.add(
            db,
            t,
            Activity {
                saved: true,
                ..Activity::default()
            },
        )?;
    }

    let mut lists = Vec::new();
    let mut names = HashSet::new();
    for list in data.playlists {
        let title = list.title.trim();
        if title.is_empty() || !valid_text(&list.title, PLAYLIST_NAME_LIMIT) {
            return Err(INVALID.into());
        }
        let mut n = 1;
        let mut name = playlist_name(title, n);
        while !names.insert(name.clone()) {
            n += 1;
            name = playlist_name(title, n);
        }
        let mut rows = Vec::new();
        let mut tracks = HashSet::new();
        for raw in list.tracks {
            if let Some(i) = batch.add(db, raw, Activity::default())? {
                if tracks.insert(i) {
                    rows.push(i);
                }
            }
        }
        if !rows.is_empty() {
            lists.push((name, rows));
        }
    }

    // A native album bookmark points at one real track. Never invent a
    // placeholder song or put that representative in the personal ranking.
    let mut bookmarks = Vec::new();
    let mut seen = HashSet::new();
    for raw in data.albums {
        if let PublicTrack::Seed(id, title) = &raw {
            if title.is_empty() {
                if id.trim().is_empty() || !valid_text(id, 120) {
                    return Err(INVALID.into());
                }
                if let Some(t) =
                    db.t.iter()
                        .chain(batch.tracks.iter().map(|(t, _)| t))
                        .find(|t| t.album_id == *id)
                {
                    if seen.insert(album_key(t)) {
                        bookmarks.push(t.clone());
                    }
                } else {
                    batch.skipped += 1;
                }
                continue;
            }
        }
        if let Some(t) = batch.decode(db, raw)? {
            if seen.insert(album_key(&t)) {
                bookmarks.push(t);
            }
        }
    }

    Ok(Preview {
        total: batch.tracks.len(),
        songs: batch.tracks.iter().filter(|(_, a)| a.member()).count(),
        likes: batch.tracks.iter().filter(|(_, a)| a.liked).count(),
        saved: batch.tracks.iter().filter(|(_, a)| a.saved).count(),
        albums: bookmarks.len(),
        playlists: lists.len(),
        skipped: batch.skipped,
        tracks: batch.tracks,
        bookmarks,
        lists,
    })
}

impl Preview {
    pub(crate) fn apply(self, db: &mut Library) -> Vec<usize> {
        let mut visible = Vec::new();
        self.merge_into(db, &Baseline::default(), Some(&mut visible));
        db.unique(visible)
    }

    /// Advance the baseline even if local data already includes every addition.
    /// A remote deletion never removes a local song, album, mark or playlist.
    pub(crate) fn apply_sync(self, db: &mut Library, baseline: &mut Baseline) -> bool {
        let (changed, next) = self.merge_into(db, baseline, None);
        *baseline = next;
        changed
    }

    /// The caller has validated the account and its local keychain slot.
    /// Save even a remote removal that changed only the comparison state,
    /// so a subsequent re-add is still recognized after restarting.
    pub(crate) fn apply_remembered(self, db: &mut Library) -> bool {
        let old = db.p.web_baseline.take();
        let empty = Baseline::default();
        let (changed, next) = self.merge_into(db, old.as_ref().unwrap_or(&empty), None);
        let save = changed || old.as_ref() != Some(&next);
        db.p.web_baseline = Some(next);
        save
    }

    fn merge_into(
        self,
        db: &mut Library,
        baseline: &Baseline,
        mut visible: Option<&mut Vec<usize>>,
    ) -> (bool, Baseline) {
        let mut next = Baseline::default();
        let mut changed = false;
        let mut indices = Vec::with_capacity(self.total);
        for (t, a) in self.tracks {
            let (i, updated) = insert(db, t);
            changed |= updated;
            indices.push(i);
            if a.member() {
                if let Some(rows) = &mut visible {
                    rows.push(i);
                }
            }
            let id = &db.t[i].id;
            let old = baseline.activity.get(id).cloned().unwrap_or_default();
            let local = db.stat(i);
            // Counters are absolute. A higher remote count never gets added
            // twice, and a local reset survives unrelated remote changes.
            let delta = Activity {
                liked: a.liked && !old.liked && !local.liked,
                saved: a.saved && !old.saved && !local.saved,
                plays: if a.plays > old.plays.max(local.plays) {
                    a.plays
                } else {
                    0
                },
                searches: if a.searches > old.searches.max(local.searches) {
                    a.searches
                } else {
                    0
                },
            };
            // Playlist-only entries already appear in lists. A missing
            // activity row compares the same as one with all zero values.
            if a != Activity::default() {
                merge(next.activity.entry(id.clone()).or_default(), a);
            }
            if delta.plays > 0 {
                db.p.web_play_floor.insert(id.clone(), delta.plays);
            }
            if delta.liked || delta.saved || delta.plays > 0 || delta.searches > 0 {
                merge(db.stat_mut(i), delta);
                changed = true;
            }
        }
        let mut albums: HashSet<_> = db
            .ids_for(&db.p.albums)
            .into_iter()
            .map(|i| album_key(&db.t[i]))
            .collect();
        for t in self.bookmarks {
            let (i, updated) = insert(db, t);
            changed |= updated;
            let key = album_key(&db.t[i]);
            if !baseline.albums.contains(&key) && albums.insert(key.clone()) {
                db.p.albums.push(db.t[i].id.clone());
                changed = true;
            }
            next.albums.insert(key);
        }
        // Keep existing order, local additions and local lists of the same
        // title. An incoming snapshot is never permission to remove a song.
        for (name, rows) in self.lists {
            let previous = baseline.lists.get(&name);
            let current = next.lists.entry(name.clone()).or_default();
            let lists = &mut db.p.lists;
            let list = if let Some(list) = lists.iter_mut().find(|l| l.name == name) {
                Some(list)
            } else if previous.is_none() {
                lists.push(List {
                    name,
                    ids: Vec::new(),
                });
                lists.last_mut()
            } else {
                // The user deleted or renamed the entire imported playlist.
                None
            };
            let Some(list) = list else {
                current.extend(rows.into_iter().map(|row| db.t[indices[row]].id.clone()));
                continue;
            };
            let mut known: HashSet<_> = list.ids.iter().cloned().collect();
            for row in rows {
                let id = &db.t[indices[row]].id;
                current.insert(id.clone());
                if !previous.is_some_and(|ids| ids.contains(id)) && known.insert(id.clone()) {
                    list.ids.push(id.clone());
                    changed = true;
                }
            }
        }
        (changed, next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn snapshot() -> Value {
        json!({"version": 1, "orbit": [], "saved": [], "albums": [], "playlists": []})
    }

    fn song() -> Value {
        json!([
            "913456",
            "Valle",
            "El Alba",
            "Aurora",
            2026,
            "is1-ssl.mzstatic.com/image/thumb/Music125/t.jpg",
            991123,
            ["rock"]
        ])
    }

    fn preview(body: &Value, db: &Library) -> Preview {
        parse(&serde_json::to_vec(body).unwrap(), db).unwrap()
    }

    fn restart(db: &Library) -> Library {
        let bytes = serde_json::to_vec(&db.snapshot()).unwrap();
        Library::new(serde_json::from_slice(&bytes).unwrap())
    }

    #[test]
    fn older_profiles_do_not_opt_into_a_remembered_session() {
        let profile: crate::Profile =
            serde_json::from_value(json!({"orbit_owner":"existing"})).unwrap();
        assert!(profile.web_slot.is_none() && profile.web_baseline.is_none());
        let saved = serde_json::to_value(profile).unwrap();
        assert!(saved.get("web_slot").is_none() && saved.get("web_baseline").is_none());
        assert_eq!(saved["orbit_owner"], "existing");
    }

    #[test]
    fn remembered_reads_respect_local_edits_and_cleared_counts_after_restart() {
        let mut db = Library::new(crate::Profile {
            orbit_owner: Some("owner".into()),
            web_slot: Some("b".repeat(32)),
            ..Default::default()
        });
        let track = json!(["1122775993", "The Scientist"]);
        let i = db.search("The Scientist Coldplay")[0];
        let mut body = snapshot();
        body["orbit"] = json!([{"track":track,"plays":24,"searches":6,"liked":true}]);
        body["saved"] = json!([track]);
        body["albums"] = json!([track]);
        body["playlists"] = json!([{"title":"Offline", "tracks":[track]}]);
        assert!(preview(&body, &db).apply_remembered(&mut db));
        assert!(db.stat(i).liked && db.stat(i).saved);
        assert_eq!(db.p.lists.len(), 1);
        assert_eq!(db.p.albums.len(), 1);

        db.stat_mut(i).liked = false;
        db.stat_mut(i).saved = false;
        db.p.clear_activity();
        db.p.albums.clear();
        db.p.lists.clear();
        let mut resumed = restart(&db);
        assert!(resumed.p.web_baseline == db.p.web_baseline);
        assert_eq!(resumed.p.web_slot, db.p.web_slot);
        assert!(!preview(&body, &resumed).apply_remembered(&mut resumed));
        assert!(resumed.stat(i) == Activity::default());
        assert!(resumed.p.albums.is_empty() && resumed.p.lists.is_empty());

        body["orbit"][0]["plays"] = json!(25);
        assert!(preview(&body, &resumed).apply_remembered(&mut resumed));
        assert_eq!(resumed.stat(i).plays, 25);
        assert_eq!(resumed.stat(i).searches, 0);
        assert!(!resumed.stat(i).saved && !resumed.stat(i).liked);

        // Removing a remote mark changes only the saved comparison state.
        // A subsequent remote re-add should therefore be visible.
        body["saved"] = json!([]);
        assert!(preview(&body, &resumed).apply_remembered(&mut resumed));
        let mut resumed = restart(&resumed);
        assert!(!preview(&body, &resumed).apply_remembered(&mut resumed));
        body["saved"] = json!([track]);
        assert!(preview(&body, &resumed).apply_remembered(&mut resumed));
        assert!(resumed.stat(i).saved && !resumed.stat(i).liked);
    }

    #[test]
    fn sync_applies_only_new_remote_changes_and_keeps_local_resets() {
        let mut db = Library::new(Default::default());
        let mut baseline = Baseline::default();
        let first = json!(["1440838039", "Let It Happen"]);
        let second = json!(["1122775993", "The Scientist"]);
        let i = db.search("Let It Happen Tame Impala")[0];
        let j = db.search("The Scientist Coldplay")[0];
        let mut body = snapshot();
        body["orbit"] = json!([{"track":first, "plays":9, "searches":7, "liked":true}]);
        body["saved"] = json!([first]);
        body["albums"] = json!([first]);
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        assert!(db.stat(i).liked && db.stat(i).saved);
        assert_eq!((db.stat(i).plays, db.stat(i).searches), (9, 7));
        assert_eq!(db.p.albums.len(), 1);
        assert!(!preview(&body, &db).apply_sync(&mut db, &mut baseline));

        db.p.stats.clear();
        db.p.albums.clear();
        body["orbit"].as_array_mut().unwrap().insert(
            0,
            json!({"track":second, "plays":0, "searches":0, "liked":true}),
        );
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        assert!(db.stat(j).liked);
        assert!(!db.p.stats.contains_key(&db.t[i].id));
        assert!(db.p.albums.is_empty());

        body["orbit"][1]["plays"] = json!(21);
        db.stat_mut(i).searches = 12;
        body["orbit"][1]["searches"] = json!(8);
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        assert_eq!((db.stat(i).plays, db.stat(i).searches), (21, 12));
        assert!(!db.stat(i).liked && !db.stat(i).saved);
        assert!(!preview(&body, &db).apply_sync(&mut db, &mut baseline));

        // A removal advances the baseline without affecting local data.
        assert!(!preview(&snapshot(), &db).apply_sync(&mut db, &mut baseline));
        assert!(db.stat(j).liked);
        assert_eq!(db.stat(i).plays, 21);
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        assert!(db.stat(i).liked && db.stat(i).saved);
        assert_eq!(db.p.albums.len(), 1);
    }

    #[test]
    fn sync_respects_deleted_lists_and_local_track_order() {
        let mut db = Library::new(Default::default());
        let mut baseline = Baseline::default();
        let first = json!(["1440838039", "Let It Happen"]);
        let second = json!(["1122775993", "The Scientist"]);
        let mut body = snapshot();
        body["playlists"] = json!([
            {"title":"Road", "tracks":[first, song()]},
            {"title":"Home", "tracks":[second]}
        ]);
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        let local_song = db.t[2].id.clone();
        let retained = db.p.lists[0].ids[1].clone();
        db.p.lists[0].ids = vec![local_song.clone(), retained.clone()];
        db.p.lists.remove(1);
        assert!(!preview(&body, &db).apply_sync(&mut db, &mut baseline));
        body["playlists"] = json!([
            {"title":"Home", "tracks":[first, second]},
            {"title":"Road", "tracks":[second, first, song(), second]}
        ]);
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        let j = db.search("The Scientist Coldplay")[0];
        assert_eq!(db.p.lists.len(), 1);
        assert_eq!(
            db.p.lists[0].ids,
            vec![local_song, retained, db.t[j].id.clone()]
        );
        assert!(!preview(&body, &db).apply_sync(&mut db, &mut baseline));
        assert!(!preview(&snapshot(), &db).apply_sync(&mut db, &mut baseline));
        assert_eq!(db.p.lists[0].ids.len(), 3);
        assert!(db.p.stats.is_empty());
    }

    #[test]
    fn sync_recognizes_metadata_only_updates_without_restoring_an_unlike() {
        let mut db = Library::new(Default::default());
        let mut baseline = Baseline::default();
        let mut body = snapshot();
        let sparse = json!(["", "Valle", "El Alba", "Aurora", 0, "", 0, []]);
        body["orbit"] = json!([{"track":sparse,"plays":0,"searches":0,"liked":true}]);
        let i = db.t.len();
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        db.stat_mut(i).liked = false;
        db.t[i].year = 2022;
        body["orbit"][0]["track"] = song();
        assert!(preview(&body, &db).apply_sync(&mut db, &mut baseline));
        assert!(!db.stat(i).liked);
        assert_eq!(db.t.len(), i + 1);
        assert_eq!(db.t[i].year, 2022);
        assert_eq!(db.t[i].apple, "991123");
        assert!(!preview(&body, &db).apply_sync(&mut db, &mut baseline));
    }

    #[test]
    fn review_before_merging_music_and_never_add_counters_on_replay() {
        let mut db = Library::new(Default::default());
        let base = db.t.len();
        db.p.name = "Perfil local".into();
        db.stat_mut(0).plays = 42;
        let first = json!(["1440838039", "Let It Happen"]);
        let saved = json!(["1122775993", "The Scientist"]);
        let mut body = snapshot();
        body["orbit"] = json!([
            {"track":first, "plays":4, "searches":2, "liked":true},
            {"track":first, "plays":5, "searches":1, "liked":false},
            {"track":song(), "plays":20, "searches":8, "liked":false},
        ]);
        body["saved"] = json!([saved, saved, ["unknown", "New seed"]]);
        body["albums"] = json!([["1440838039", ""], first, ["913456", ""], ["missing", ""]]);
        let review = preview(&body, &db);
        assert_eq!(
            (review.songs, review.total, review.likes, review.saved),
            (2, 3, 1, 1)
        );
        assert_eq!((review.albums, review.skipped, review.playlists), (2, 2, 0));
        assert_eq!(db.t.len(), base);
        assert!(!db.stat(0).liked);
        assert!(db.p.albums.is_empty());
        assert_eq!(review.apply(&mut db).len(), 2);

        let mut db = Library::new(db.snapshot());
        let review = preview(&body, &db);
        review.apply(&mut db);
        assert_eq!(db.p.name, "Perfil local");
        assert_eq!(db.t.len(), base + 1);
        assert!(db.stat(0).liked);
        assert_eq!((db.stat(0).plays, db.stat(0).searches), (42, 2));
        assert_eq!(db.p.albums.len(), 2);
        let t = &db.t[base];
        assert_eq!((&*t.title, &*t.apple, t.year), ("Valle", "991123", 2026));
        assert_eq!(
            t.cover,
            "https://is1-ssl.mzstatic.com/image/thumb/Music125/t.jpg"
        );
        assert!(t.preview.is_empty());
        assert_eq!(db.stat(base).plays, 20);
        assert!(!db.stat(base).member());
        body["orbit"][2]["plays"] = json!(21);
        assert_eq!(preview(&body, &db).apply(&mut db).len(), 3);
        assert!(db.stat(base).member());
    }

    #[test]
    fn sync_keeps_two_editions_with_the_same_name_separate_after_restart() {
        let mut db = Library::new(Default::default());
        let mut body = snapshot();
        let mut second = song();
        second[6] = json!(991124);
        body["orbit"] = json!([{"track":song(),"plays":7,"searches":0,"liked":true}]);
        body["saved"] = json!([second]);
        let i = db.t.len();
        for _ in 0..2 {
            let preview = preview(&body, &db);
            assert_eq!(preview.total, 2);
            preview.apply(&mut db);
            assert_eq!(db.t.len(), i + 2);
            assert_eq!(db.t[i].apple, "991123");
            assert_eq!(db.t[i + 1].apple, "991124");
            assert!(db.stat(i).liked && !db.stat(i).saved);
            assert!(db.stat(i + 1).saved && !db.stat(i + 1).liked);
            assert_eq!(db.stat(i + 1).plays, 0);
            db = restart(&db);
        }
    }

    #[test]
    fn saved_metadata_completes_a_sparse_record_without_replacing_local_data() {
        let mut db = Library::new(Default::default());
        let mut body = snapshot();
        let sparse = json!(["", "Valle", "El Alba", "Aurora", 0, "", 0, []]);
        body["orbit"] = json!([{"track": sparse, "plays": 3, "searches": 0, "liked": true}]);
        let i = preview(&body, &db).apply(&mut db)[0];
        db.t[i].year = 2025;
        db.p.files.insert(db.t[i].id.clone(), "local.mp3".into());
        body["saved"] = json!([song()]);
        let review = preview(&body, &db);
        assert_eq!(review.total, 1);
        assert_eq!(review.apply(&mut db), vec![i]);
        let t = &db.t[i];
        assert_eq!(t.year, 2025);
        assert_eq!(t.genres, ["rock"]);
        assert_eq!(t.album_id, "913456");
        assert_eq!(t.apple, "991123");
        assert_eq!(db.p.files[&t.id], "local.mp3");
        assert!(db.stat(i).saved && db.stat(i).liked);
    }

    #[test]
    fn repeated_playlist_sync_keeps_local_edits_and_disambiguates_names() {
        let mut db = Library::new(Default::default());
        db.p.lists.push(List {
            name: "Para viajar".into(),
            ids: db.ids_of(&[2]),
        });
        let first = json!(["1440838039", "Let It Happen"]);
        let mut body = snapshot();
        body["playlists"] = json!([
            {"title":"Para viajar","tracks":[first, first]},
            {"title":"Para viajar","tracks":[song()]},
        ]);
        let review = preview(&body, &db);
        assert_eq!((review.total, review.songs, review.playlists), (2, 0, 2));
        assert!(review.apply(&mut db).is_empty());
        db.p.lists[1].ids.push(db.t[1].id.clone());
        body["playlists"][0]["tracks"] = json!([song()]);
        let mut db = Library::new(db.snapshot());
        for _ in 0..2 {
            preview(&body, &db).apply(&mut db);
        }
        assert_eq!(db.p.lists.len(), 3);
        assert_eq!(db.p.lists[0].ids, db.ids_of(&[2]));
        assert_eq!(db.p.lists[1].name, "Para viajar · sonexo.app");
        assert_eq!(db.p.lists[2].name, "Para viajar (2) · sonexo.app");
        let song = db.t.iter().position(|t| t.apple == "991123").unwrap();
        assert_eq!(db.p.lists[1].ids, db.ids_of(&[0, 1, song]));
        assert_eq!(db.p.lists[2].ids, db.ids_of(&[song]));
        assert!(db.p.stats.is_empty());
    }

    #[test]
    fn long_playlist_names_fit_github_even_with_emoji_and_duplicate_numbers() {
        let mut db = Library::new(Default::default());
        let mut body = snapshot();
        let title = "🚀".repeat(120);
        let similar = format!("{}🌍", "🚀".repeat(119));
        let exact = "a".repeat(227);
        body["playlists"] = json!([
            {"title":title, "tracks":[song()]},
            {"title":title, "tracks":[song()]},
            {"title":similar, "tracks":[song()]},
            {"title":exact, "tracks":[song()]}
        ]);
        for _ in 0..2 {
            preview(&body, &db).apply(&mut db);
        }
        let lists = &db.p.lists;
        assert_eq!(lists.len(), 4);
        assert!(lists.iter().all(|l| l.name.encode_utf16().count() <= 240));
        assert_eq!(lists[0].name, format!("{} · sonexo.app", "🚀".repeat(113)));
        assert_eq!(
            lists[1].name,
            format!("{} (2) · sonexo.app", "🚀".repeat(111))
        );
        assert_eq!(
            lists[2].name,
            format!("{} (3) · sonexo.app", "🚀".repeat(111))
        );
        assert_eq!(lists[3].name, format!("{exact} · sonexo.app"));
        body["playlists"][0]["title"] = json!(format!("{title}a"));
        assert!(parse(&serde_json::to_vec(&body).unwrap(), &db).is_err());
    }

    #[test]
    fn reject_unexpected_fields_untrusted_covers_and_oversized_snapshots() {
        let db = Library::new(Default::default());
        let reject =
            |data: &Value| assert!(parse(&serde_json::to_vec(data).unwrap(), &db).is_err());
        let mut body = snapshot();
        body["account"] = json!("no");
        reject(&body);
        body = snapshot();
        body["orbit"] = json!([{"track":song(),"plays":0,"liked":true,"searches":0,"cookie":"no"}]);
        reject(&body);
        body["orbit"] = json!([{"track":song(),"plays":-1,"liked":true,"searches":0}]);
        reject(&body);
        body = snapshot();
        body["saved"] = json!([song(), song()]);
        for bad in [
            "file:///tmp/a",
            "is1.mzstatic.com.evil/image/thumb/1",
            "is1.mzstatic.com/image/thumb/../a",
        ] {
            body["saved"][1][5] = json!(bad);
            reject(&body);
        }
        body["saved"] = json!(vec![json!(["id", "s"]); 5001]);
        reject(&body);
        body = snapshot();
        body["playlists"] = json!([{"title":"🚀".repeat(121),"tracks":[]}]);
        reject(&body);
        body["playlists"] = json!(vec![json!({"title":"a","tracks":[]}); 257]);
        reject(&body);
        assert!(parse(&vec![b' '; 1024 * 1024 + 1], &db).is_err());
        assert!(parse(b"[1,[],[],[],[]]", &db).is_err());
    }
}
