//! A music-only snapshot from Sonexo. Validation and matching have no side
//! effects. Only the user's confirmation applies additions to the library.
use crate::{
    library::{album_key, Activity, Library, List},
    model::Track,
    share::PublicTrack,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};

const INVALID: &str = "Datos de música no válidos / Invalid music data";
const TOO_BIG: &str = "La biblioteca supera el límite / Library is too large";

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

fn valid_text(text: &str, limit: usize) -> bool {
    text.encode_utf16().count() <= limit && !text.chars().any(char::is_control)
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

fn insert(db: &mut Library, t: Track) -> usize {
    if t.id.starts_with("orbit:") {
        if let Some(&i) = db.ids.get(&t.id) {
            let mut local = db.t[i].clone();
            complete(&mut local, t);
            db.replace(i, local);
            return i;
        }
    }
    db.insert(t)
}

fn merge(local: &mut Activity, remote: Activity) {
    local.liked |= remote.liked;
    local.saved |= remote.saved;
    local.plays = local.plays.max(remote.plays);
    local.searches = local.searches.max(remote.searches);
}

#[derive(Default)]
struct Batch {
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
        if let Some(known) = db.t.iter().find(|s| {
            (!t.apple.is_empty() && s.apple == t.apple)
                || (s.title == t.title
                    && ((!t.album_id.is_empty() && t.album_id == s.album_id)
                        || (t.artist == s.artist && t.album == s.album)))
        }) {
            t.id.clone_from(&known.id);
        } else {
            // Use the same collision-resistant ID as HTML imports. Avoid
            // deriving an ID from arbitrary colon-separated display names.
            let bytes = serde_json::to_vec(&[&t.artist, &t.title, &t.album]).unwrap();
            let hash = ring::digest::digest(&ring::digest::SHA256, &bytes);
            t.id = format!("orbit:{}", URL_SAFE_NO_PAD.encode(hash.as_ref()));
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
            .or_else(|| self.apple.get(&t.apple))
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
        if title.is_empty() || !valid_text(&list.title, 240) {
            return Err(INVALID.into());
        }
        let mut name = format!("{title} · sonexo.app");
        let mut n = 1;
        while !names.insert(name.clone()) {
            n += 1;
            name = format!("{title} ({n}) · sonexo.app");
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
        let mut indices = Vec::with_capacity(self.total);
        let mut visible = Vec::new();
        for (t, a) in self.tracks {
            let i = insert(db, t);
            indices.push(i);
            if a.member() {
                visible.push(i);
            }
            if a.member() || a.plays > 0 || a.searches > 0 {
                merge(db.stat_mut(i), a);
            }
        }
        let mut albums: HashSet<_> = db
            .ids_for(&db.p.albums)
            .into_iter()
            .map(|i| album_key(&db.t[i]))
            .collect();
        for t in self.bookmarks {
            let i = insert(db, t);
            if albums.insert(album_key(&db.t[i])) {
                db.p.albums.push(db.t[i].id.clone());
            }
        }
        // Keep existing order, local additions and local lists of the same
        // title. An incoming snapshot is never permission to remove a song.
        for (name, rows) in self.lists {
            let lists = &mut db.p.lists;
            let list = if let Some(list) = lists.iter_mut().find(|l| l.name == name) {
                list
            } else {
                lists.push(List {
                    name,
                    ids: Vec::new(),
                });
                lists.last_mut().unwrap()
            };
            let mut known: HashSet<_> = list.ids.iter().cloned().collect();
            for row in rows {
                let id = &db.t[indices[row]].id;
                if known.insert(id.clone()) {
                    list.ids.push(id.clone());
                }
            }
        }
        db.unique(visible)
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
