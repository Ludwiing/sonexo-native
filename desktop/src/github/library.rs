//! Music-only private backups. The wire schema intentionally has no Profile,
//! Track, URL, filesystem path, account credentials, history or search fields.
//! Every reference is an index into this file, never an index into the live DB.
use crate::{
    library::{album_key, Activity, Library, List},
    model::Track,
    share::Map,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const MAX_BYTES: usize = 600 * 1024;
// Bound expansion too: many saved maps could otherwise reference one large
// piece of metadata thousands of times in a very small JSON document.
const MAX_TRACKS: usize = 5_000;
const MAX_REFS: usize = 10_000;
const MAX_GROUPS: usize = 256;
const INVALID: &str = "Copia de música no válida / Invalid music backup";
const WRONG_OWNER: &str =
    "La copia pertenece a otra cuenta de GitHub / Backup belongs to another GitHub account";
const TOO_BIG: &str = "La biblioteca supera el límite de la copia / Library exceeds backup limits";

/// Only decode() constructs a backup eligible for preview or merge.
pub struct Backup(Data);

impl Backup {
    pub fn counts(&self) -> (usize, usize, usize, usize) {
        let d = &self.0;
        (
            d.orbit.len(),
            d.albums.len(),
            d.playlists.len(),
            d.galaxies.len(),
        )
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Data {
    version: u8,
    github_user_id: u64,
    tracks: Vec<Song>,
    orbit: Vec<Mark>,
    albums: Vec<usize>,
    playlists: Vec<Playlist>,
    galaxies: Vec<Galaxy>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Song {
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    album_id: u64,
    year: u16,
    number: u16,
    duration: u32,
    bpm: f64,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Mark {
    track: usize,
    liked: bool,
    saved: bool,
    plays: u32,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Playlist {
    name: String,
    tracks: Vec<usize>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Galaxy {
    name: String,
    orbit: bool,
    tracks: Vec<usize>,
    scores: Vec<f64>,
    // These describe this saved map only. Never apply them to the profile.
    weights: [u8; 8],
}

fn label(s: &str, max: usize) -> bool {
    // Imported titles and user-editable names must stay plain text. A single
    // slash is common in titles such as "Love/Paranoia" or "Weird Fishes / Arpeggi".
    s.encode_utf16().count() <= max
        && !s.chars().any(char::is_control)
        && !s.contains('\\')
        && !s.contains(":/")
        && !s.contains("//")
        && !s.split_whitespace().any(|part| {
            let word = part.to_ascii_lowercase();
            (word.starts_with('/') && word.len() > 1)
                || [
                    "~/",
                    "../",
                    "./",
                    "file:",
                    "data:",
                    "mailto:",
                    "ghp_",
                    "gho_",
                    "ghs_",
                    "ghu_",
                    "ghr_",
                    "github_pat_",
                    "ya29.",
                    "token=",
                    "access_token=",
                ]
                .iter()
                .any(|prefix| word.starts_with(prefix))
                || word
                    .split_once('@')
                    .is_some_and(|(name, domain)| !name.is_empty() && domain.contains('.'))
        })
}

impl Song {
    fn clone_song(&self) -> Self {
        Self {
            title: self.title.clone(),
            artist: self.artist.clone(),
            album: self.album.clone(),
            album_artist: self.album_artist.clone(),
            album_id: self.album_id,
            year: self.year,
            number: self.number,
            duration: self.duration,
            bpm: self.bpm,
        }
    }

    fn from_track(t: &Track) -> Self {
        // Album URLs and arbitrary local IDs never leave the device.
        let album_id = if t.album_id.len() <= 15 && t.album_id.bytes().all(|b| b.is_ascii_digit()) {
            t.album_id.parse().unwrap_or(0)
        } else {
            0
        };
        Self {
            title: t.title.clone(),
            artist: t.artist.clone(),
            album: t.album.clone(),
            album_artist: t.album_artist.clone(),
            album_id,
            year: t.year,
            number: t.number,
            duration: t.duration,
            bpm: t.bpm,
        }
    }

    fn valid(&self) -> bool {
        !self.title.trim().is_empty()
            && !self.artist.trim().is_empty()
            && [&self.title, &self.artist, &self.album, &self.album_artist]
                .into_iter()
                .all(|s| label(s, 512))
            && self.album_id < 1_000_000_000_000_000
            && self.year <= 2200
            && self.duration <= 86_400
            && (0.0..=999.0).contains(&self.bpm)
    }

    fn into_track(self) -> Track {
        // Same identity as music imported from Sonexo. No remote ID can
        // address a local file, override an edition or choose a video.
        let bytes = serde_json::to_vec(&[&self.artist, &self.title, &self.album]).unwrap();
        let hash = ring::digest::digest(&ring::digest::SHA256, &bytes);
        Track {
            id: format!("orbit:{}", URL_SAFE_NO_PAD.encode(hash.as_ref())),
            title: self.title,
            artist: self.artist,
            album: self.album,
            album_artist: self.album_artist,
            album_id: if self.album_id == 0 {
                String::new()
            } else {
                self.album_id.to_string()
            },
            year: self.year,
            number: self.number,
            duration: self.duration,
            bpm: self.bpm,
            external: true,
            ..Default::default()
        }
    }
}

impl Data {
    fn validate(&self, owner: u64) -> Result<(), String> {
        if self.version != 1 {
            return Err(INVALID.into());
        }
        if owner == 0 || self.github_user_id != owner {
            return Err(WRONG_OWNER.into());
        }
        let refs = self.orbit.len()
            + self.albums.len()
            + self.playlists.iter().map(|l| l.tracks.len()).sum::<usize>()
            + self.galaxies.iter().map(|m| m.tracks.len()).sum::<usize>();
        if self.tracks.len() > MAX_TRACKS
            || refs > MAX_REFS
            || self.playlists.len() > MAX_GROUPS
            || self.galaxies.len() > MAX_GROUPS
        {
            return Err(TOO_BIG.into());
        }
        let mut songs = HashSet::new();
        for t in &self.tracks {
            if !t.valid() || !songs.insert((&t.artist, &t.title, &t.album)) {
                return Err(INVALID.into());
            }
        }
        let mut used = HashSet::new();
        let mut check = |indices: &[usize]| {
            let mut distinct = HashSet::new();
            for &i in indices {
                if i >= self.tracks.len() || !distinct.insert(i) {
                    return Err(INVALID.to_owned());
                }
                used.insert(i);
            }
            Ok(())
        };
        check(&self.orbit.iter().map(|m| m.track).collect::<Vec<_>>())?;
        if self.orbit.iter().any(|m| {
            let a = Activity {
                liked: m.liked,
                saved: m.saved,
                plays: m.plays,
                searches: 0,
            };
            !a.member()
        }) {
            return Err(INVALID.into());
        }
        check(&self.albums)?;
        for list in &self.playlists {
            if !label(&list.name, 240) {
                return Err(INVALID.into());
            }
            check(&list.tracks)?;
        }
        for map in &self.galaxies {
            if !label(&map.name, 240)
                || !(1..=1000).contains(&map.tracks.len())
                || map.scores.len() != map.tracks.len()
                || map.scores.iter().any(|s| !(0.0..=100.000_001).contains(s))
                || map.weights.iter().any(|&w| w > 100)
            {
                return Err(INVALID.into());
            }
            check(&map.tracks)?;
        }
        if used.len() != self.tracks.len() {
            return Err(INVALID.into());
        }
        Ok(())
    }
}

pub fn encode(db: &Library, owner: u64) -> Result<Vec<u8>, String> {
    let mut data = Data {
        version: 1,
        github_user_id: owner,
        tracks: Vec::new(),
        orbit: Vec::new(),
        albums: Vec::new(),
        playlists: Vec::new(),
        galaxies: Vec::new(),
    };
    let mut index = HashMap::new();
    let mut include = |t: &Track| {
        let key = (t.artist.clone(), t.title.clone(), t.album.clone());
        *index.entry(key).or_insert_with(|| {
            let i = data.tracks.len();
            data.tracks.push(Song::from_track(t));
            i
        })
    };
    // Stable catalog order, including only actual members of the orbit.
    // A stray search or play of an unsaved song is private history.
    for t in &db.t {
        if let Some(a) = db.p.stats.get(&t.id).filter(|a| a.member()) {
            data.orbit.push(Mark {
                track: include(t),
                liked: a.liked,
                saved: a.saved,
                plays: a.plays,
            });
        }
    }
    // An unresolved ID may come from a newer catalogue. Never silently
    // replace a complete backup with a partial one on an older device.
    if data.orbit.len() != db.p.stats.values().filter(|a| a.member()).count() {
        return Err(INVALID.into());
    }
    let mut references = |ids: &[String]| {
        ids.iter()
            .map(|id| {
                let i = db.ids.get(id).ok_or(INVALID)?;
                Ok(include(&db.t[*i]))
            })
            .collect::<Result<Vec<_>, String>>()
    };
    data.albums = references(&db.p.albums)?;
    for list in &db.p.lists {
        data.playlists.push(Playlist {
            name: list.name.clone(),
            tracks: references(&list.ids)?,
        });
    }
    for map in &db.p.maps {
        data.galaxies.push(Galaxy {
            name: map.name.clone(),
            orbit: map.orbit,
            tracks: map.tracks.iter().map(&mut include).collect(),
            scores: map.scores.clone(),
            weights: map.weights,
        });
    }
    data.validate(owner)?;
    let bytes = serde_json::to_vec(&data).map_err(|_| INVALID)?;
    if bytes.len() > MAX_BYTES {
        return Err(TOO_BIG.into());
    }
    Ok(bytes)
}

pub fn decode(bytes: &[u8], owner: u64) -> Result<Backup, String> {
    if bytes.len() > MAX_BYTES {
        return Err(TOO_BIG.into());
    }
    if bytes.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(INVALID.into());
    }
    let data: Data = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    data.validate(owner)?;
    Ok(Backup(data))
}

pub fn merge(db: &mut Library, backup: Backup) -> bool {
    let data = backup.0;
    // Resolve references once. Library::insert preserves local metadata and
    // maps a matching artist/title/album to the existing local edition.
    let rows: Vec<_> = data
        .tracks
        .into_iter()
        .map(|song| db.insert(song.into_track()))
        .collect();
    let mut changed = false;
    for mark in data.orbit {
        let local = db.stat_mut(rows[mark.track]);
        changed |= (mark.liked && !local.liked)
            || (mark.saved && !local.saved)
            || mark.plays > local.plays;
        local.liked |= mark.liked;
        local.saved |= mark.saved;
        local.plays = local.plays.max(mark.plays);
    }
    let mut albums: HashSet<_> = db
        .ids_for(&db.p.albums)
        .into_iter()
        .map(|i| album_key(&db.t[i]))
        .collect();
    for a in data.albums {
        let t = &db.t[rows[a]];
        if albums.insert(album_key(t)) {
            db.p.albums.push(t.id.clone());
            changed = true;
        }
    }
    // Match duplicate playlist names by occurrence, preserving local order.
    let mut occurrences = HashMap::new();
    for list in data.playlists {
        let nth = occurrences.entry(list.name.clone()).or_insert(0);
        let existing =
            db.p.lists
                .iter_mut()
                .filter(|l| l.name == list.name)
                .nth(*nth);
        *nth += 1;
        let local = match existing {
            Some(l) => l,
            None => {
                changed = true;
                db.p.lists.push(List {
                    name: list.name,
                    ids: Vec::new(),
                });
                db.p.lists.last_mut().unwrap()
            }
        };
        let mut seen: HashSet<_> = local.ids.iter().cloned().collect();
        for k in list.tracks {
            let id = &db.t[rows[k]].id;
            if seen.insert(id.clone()) {
                local.ids.push(id.clone());
                changed = true;
            }
        }
    }
    for map in data.galaxies {
        let exists = db.p.maps.iter().any(|m| {
            m.name == map.name
                && m.orbit == map.orbit
                && m.weights == map.weights
                && m.scores == map.scores
                && m.tracks
                    .iter()
                    .map(|t| db.identifier(t))
                    .eq(map.tracks.iter().map(|&i| Some(rows[i])))
        });
        if !exists {
            let tracks = map
                .tracks
                .into_iter()
                .map(|i| {
                    let mut t = db.t[rows[i]].clone();
                    t.preview.clear();
                    t
                })
                .collect();
            db.p.maps.push(Map {
                evidence: Vec::new(),
                name: map.name,
                orbit: map.orbit,
                scores: map.scores,
                weights: map.weights,
                tracks,
            });
            changed = true;
        }
    }
    changed
}

type Key = (String, String, String);

fn key(song: &Song) -> Key {
    (song.artist.clone(), song.title.clone(), song.album.clone())
}

/// Items present on both sides stay. Items added on one side since the
/// last synchronized snapshot are added. Items removed on one side since
/// that snapshot are removed. Without a snapshot this is a plain union.
fn three<T: Eq + std::hash::Hash + Clone>(local: &[T], remote: &[T], base: Option<&[T]>) -> Vec<T> {
    let r: HashSet<_> = remote.iter().collect();
    let l: HashSet<_> = local.iter().collect();
    let b: Option<HashSet<_>> = base.map(|b| b.iter().collect());
    let added = |x: &T| b.as_ref().is_none_or(|b| !b.contains(x));
    let mut out: Vec<T> = local
        .iter()
        .filter(|x| r.contains(x) || added(x))
        .cloned()
        .collect();
    out.extend(
        remote
            .iter()
            .filter(|x| !l.contains(x) && added(x))
            .cloned(),
    );
    out
}

/// Play counts grow on several devices at once. Add both increments since
/// the snapshot. A decrease means Clear counts, which wins on that side.
fn plays(local: u32, remote: u32, base: Option<u32>) -> u32 {
    let Some(base) = base else {
        return local.max(remote);
    };
    let dl = local as i64 - base as i64;
    let dr = remote as i64 - base as i64;
    let value = match (dl < 0, dr < 0) {
        (false, false) => base as i64 + dl + dr,
        (true, false) => local as i64 + dr,
        (false, true) => remote as i64 + dl,
        (true, true) => local.min(remote) as i64,
    };
    value.clamp(0, u32::MAX as i64) as u32
}

fn flag(local: bool, remote: bool, base: Option<bool>) -> bool {
    match base {
        None => local || remote,
        Some(b) if local != b => local,
        Some(_) => remote,
    }
}

struct View<'a> {
    songs: HashMap<Key, &'a Song>,
    marks: HashMap<Key, (bool, bool, u32)>,
    albums: Vec<Key>,
    lists: Vec<((String, usize), Vec<Key>)>,
    maps: Vec<(String, &'a Galaxy, Vec<Key>)>,
}

impl<'a> View<'a> {
    fn new(d: &'a Data) -> Self {
        let keys: Vec<Key> = d.tracks.iter().map(key).collect();
        let songs = d.tracks.iter().map(|s| (key(s), s)).collect();
        let marks = d
            .orbit
            .iter()
            .map(|m| (keys[m.track].clone(), (m.liked, m.saved, m.plays)))
            .collect();
        let albums = d.albums.iter().map(|&i| keys[i].clone()).collect();
        let mut nth = HashMap::new();
        let lists = d
            .playlists
            .iter()
            .map(|l| {
                let n = nth.entry(l.name.clone()).or_insert(0);
                *n += 1;
                (
                    (l.name.clone(), *n),
                    l.tracks.iter().map(|&i| keys[i].clone()).collect(),
                )
            })
            .collect();
        let maps = d
            .galaxies
            .iter()
            .map(|g| {
                let tracks: Vec<Key> = g.tracks.iter().map(|&i| keys[i].clone()).collect();
                let sig = serde_json::to_string(&(&g.name, g.orbit, g.weights, &g.scores, &tracks))
                    .unwrap_or_default();
                (sig, g, tracks)
            })
            .collect();
        Self {
            songs,
            marks,
            albums,
            lists,
            maps,
        }
    }
}

fn find(db: &Library, song: &Song) -> Option<usize> {
    db.t.iter().position(|s| {
        s.title.eq_ignore_ascii_case(&song.title)
            && s.artist.eq_ignore_ascii_case(&song.artist)
            && (song.album.is_empty() || s.album.eq_ignore_ascii_case(&song.album))
    })
}

/// Result of one automatic synchronization round.
pub struct Synced {
    /// The local library changed and must be saved.
    pub changed: bool,
    /// The file to upload and keep as the next snapshot.
    pub bytes: Vec<u8>,
}

/// Three-way synchronization against the last uploaded snapshot. Unlike
/// merge(), removals and Clear counts on either device are kept.
pub fn reconcile(
    db: &mut Library,
    remote: Option<&[u8]>,
    base: Option<&[u8]>,
    owner: u64,
) -> Result<Synced, String> {
    let before = encode(db, owner)?;
    let Some(remote) = remote else {
        return Ok(Synced {
            changed: false,
            bytes: before,
        });
    };
    let remote = decode(remote, owner)?.0;
    // A snapshot from another account or an older format means "no base".
    let base = base.and_then(|b| decode(b, owner).ok()).map(|b| b.0);
    let local = decode(&before, owner)?.0;
    let (l, r) = (View::new(&local), View::new(&remote));
    let b = base.as_ref().map(View::new);
    let song = |k: &Key| r.songs.get(k).or_else(|| l.songs.get(k)).copied();
    let row = |db: &mut Library, k: &Key| -> Option<usize> {
        let s = l.songs.get(k).or_else(|| r.songs.get(k)).copied()?;
        Some(find(db, s).unwrap_or_else(|| db.insert(s.clone_song().into_track())))
    };

    // Liked, saved and plays for every song any side knows about.
    let mut keys: Vec<&Key> = l.marks.keys().chain(r.marks.keys()).collect();
    if let Some(b) = &b {
        keys.extend(b.marks.keys());
    }
    keys.sort();
    keys.dedup();
    for k in keys {
        let Some(s) = song(k).or_else(|| b.as_ref().and_then(|b| b.songs.get(k).copied())) else {
            continue;
        };
        let at = find(db, s);
        let mine = at.map(|i| db.stat(i)).unwrap_or_default();
        let theirs = r.marks.get(k).copied().unwrap_or_default();
        let old = b
            .as_ref()
            .map(|b| b.marks.get(k).copied().unwrap_or_default());
        let liked = flag(mine.liked, theirs.0, old.map(|o| o.0));
        let saved = flag(mine.saved, theirs.1, old.map(|o| o.1));
        // Two devices may read the very same absolute Sonexo total before
        // either syncs with GitHub. Only increments above that shared floor
        // are additive. Preserve the existing clear-counts semantics.
        let floor = at
            .and_then(|i| db.p.web_play_floor.get(&db.t[i].id))
            .copied()
            .unwrap_or_default();
        let count = match old {
            Some((_, _, base)) if floor > base && mine.plays >= floor && theirs.2 >= base => {
                mine.plays.saturating_add(theirs.2.saturating_sub(floor))
            }
            _ => plays(mine.plays, theirs.2, old.map(|o| o.2)),
        };
        if (liked, saved, count) == (mine.liked, mine.saved, mine.plays) {
            continue;
        }
        let i = match at {
            Some(i) => i,
            None if liked || saved || count >= 21 => match row(db, k) {
                Some(i) => i,
                None => continue,
            },
            None => continue,
        };
        if count < floor {
            db.p.web_play_floor.remove(&db.t[i].id);
        }
        let a = db.stat_mut(i);
        a.liked = liked;
        a.saved = saved;
        a.plays = count;
    }

    let albums = three(
        &l.albums,
        &r.albums,
        b.as_ref().map(|b| b.albums.as_slice()),
    );
    let mut ids = Vec::new();
    let mut seen = HashSet::new();
    for k in &albums {
        if let Some(i) = row(db, k) {
            if seen.insert(album_key(&db.t[i])) {
                ids.push(db.t[i].id.clone());
            }
        }
    }
    db.p.albums = ids;

    let names = |v: &View| v.lists.iter().map(|(n, _)| n.clone()).collect::<Vec<_>>();
    let kept = three(&names(&l), &names(&r), b.as_ref().map(names).as_deref());
    let tracks = |v: &View, n: &(String, usize)| {
        v.lists.iter().find(|(m, _)| m == n).map(|(_, t)| t.clone())
    };
    let mut lists = Vec::new();
    for n in &kept {
        let (lt, rt) = (tracks(&l, n), tracks(&r, n));
        let bt = b.as_ref().and_then(|b| tracks(b, n));
        let merged = match (lt, rt) {
            (Some(lt), Some(rt)) => three(&lt, &rt, bt.as_deref()),
            (Some(t), None) | (None, Some(t)) => t,
            (None, None) => continue,
        };
        let mut seen = HashSet::new();
        let rows: Vec<usize> = merged.iter().filter_map(|k| row(db, k)).collect();
        let ids = rows
            .into_iter()
            .map(|i| db.t[i].id.clone())
            .filter(|id| seen.insert(id.clone()))
            .collect();
        lists.push(List {
            name: n.0.clone(),
            ids,
        });
    }
    db.p.lists = lists;

    let sigs = |v: &View| v.maps.iter().map(|(s, ..)| s.clone()).collect::<Vec<_>>();
    let kept: HashSet<_> = three(&sigs(&l), &sigs(&r), b.as_ref().map(sigs).as_deref())
        .into_iter()
        .collect();
    let local_sigs = sigs(&l);
    let mut index = 0;
    db.p.maps.retain(|_| {
        let keep = local_sigs.get(index).is_none_or(|s| kept.contains(s));
        index += 1;
        keep
    });
    let present: HashSet<_> = local_sigs.iter().collect();
    for (sig, g, keys) in &r.maps {
        if present.contains(sig) || !kept.contains(sig) {
            continue;
        }
        let rows: Vec<usize> = keys.iter().filter_map(|k| row(db, k)).collect();
        let tracks = rows
            .into_iter()
            .map(|i| {
                let mut t = db.t[i].clone();
                t.preview.clear();
                t
            })
            .collect();
        db.p.maps.push(Map {
            evidence: Vec::new(),
            name: g.name.clone(),
            orbit: g.orbit,
            scores: g.scores.clone(),
            weights: g.weights,
            tracks,
        });
    }

    let bytes = encode(db, owner)?;
    Ok(Synced {
        changed: bytes != before,
        bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::Profile;
    use serde_json::{json, Value};

    const OWNER: u64 = 12345;

    fn custom() -> Track {
        Track {
            id: "/home/private/music.wav".into(),
            title: "Días de sol".into(),
            artist: "Test Artist".into(),
            album: "Luz".into(),
            album_artist: "Test Artist".into(),
            album_id: "876543210".into(),
            duration: 247,
            number: 2,
            year: 2025,
            bpm: 96.,
            cover: "https://private.example/image".into(),
            preview: "https://private.example/play?token=secret".into(),
            sources: vec!["file:///private".into()],
            youtube: "private".into(),
            chords: "private".into(),
            ..Default::default()
        }
    }

    fn fixture() -> Library {
        let mut db = Library::new(Profile::default());
        let extra = db.insert(custom());
        db.p.name = "private".into();
        db.p.orbit_owner = Some("private".into());
        db.p.searches.push("private".into());
        db.p.history.push("private".into());
        db.p.files.insert("private".into(), "/private/path".into());
        db.p.videos.insert("private".into(), "private".into());
        db.stat_mut(0).saved = true;
        db.stat_mut(1).plays = 21;
        db.stat_mut(2).plays = 20;
        db.stat_mut(2).searches = 52;
        db.stat_mut(extra).liked = true;
        db.stat_mut(extra).plays = 9;
        db.stat_mut(extra).searches = 4;
        db.p.albums.push(db.t[extra].id.clone());
        db.p.lists.push(List {
            name: "Viaje".into(),
            ids: db.ids_of(&[extra, 0]),
        });
        db.p.maps.push(Map {
            evidence: Vec::new(),
            name: "Galaxia".into(),
            orbit: false,
            tracks: vec![custom(), db.t[0].clone()],
            scores: vec![0., 72.5],
            weights: [12; 8],
        });
        db
    }

    fn sync(db: &mut Library, remote: &[u8], base: Option<&[u8]>) -> Synced {
        reconcile(db, Some(remote), base, OWNER).unwrap()
    }

    fn import_web(db: &mut Library, plays: u32) {
        let song = json!(["1122775993", "The Scientist"]);
        let snapshot = json!({
            "version":1,
            "orbit":[{"track":song,"plays":plays,"searches":7,"liked":true}],
            "saved":[["1440838039","Let It Happen"]],
            "albums":[["1122775993",""]],
            "playlists":[{"title":"🎧".repeat(120),"tracks":[song]}]
        });
        let data = serde_json::to_vec(&snapshot).unwrap();
        let preview = crate::sync_model::parse(&data, db).unwrap();
        if db.p.web_slot.is_some() {
            preview.apply_remembered(db);
        } else {
            preview.apply(db);
        }
    }

    #[test]
    fn sonexo_and_github_share_music_but_never_web_identity_or_searches() {
        let mut github = fixture();
        github.p.maps[0].orbit = true;
        let source = encode(&github, OWNER).unwrap();
        for web_first in [true, false] {
            let mut db = Library::new(Profile::default());
            db.p.orbit_owner = Some("web-identity".into());
            db.p.web_slot = Some("fedcba9876543210".repeat(2));
            if web_first {
                import_web(&mut db, 23);
            }
            sync(&mut db, &source, None);
            import_web(&mut db, 23);
            let combined = sync(&mut db, &source, Some(&source));
            let text = String::from_utf8_lossy(&combined.bytes);
            assert!(db.p.web_baseline.is_some());
            for excluded in [
                "web-identity",
                "web_play_floor",
                "searches",
                "orbit_owner",
                "web_slot",
                "web_forget",
                "web_baseline",
                db.p.web_slot.as_deref().unwrap(),
            ] {
                assert!(!text.contains(excluded));
            }
            let mut second = Library::new(Profile::default());
            sync(&mut second, &combined.bytes, None);
            let i = second.search("The Scientist Coldplay")[0];
            let j = second.search("Let It Happen Tame Impala")[0];
            assert!(second.stat(i).liked && second.stat(j).saved);
            assert_eq!(second.stat(i).plays, 23);
            assert_eq!(second.stat(i).searches, 0);
            assert!(second.p.orbit_owner.is_none());
            assert!(second.p.web_slot.is_none() && second.p.web_baseline.is_none());
            assert!(second.p.maps[0].orbit);
            assert_eq!(second.p.maps.len(), 1);
            assert_eq!(second.p.lists.len(), 2);
            import_web(&mut second, 23);
            assert_eq!(second.p.lists.len(), 2);
            assert_eq!(second.stat(i).searches, 7);
            assert_eq!(second.orbit().len(), db.orbit().len());
            assert_eq!(encode(&second, OWNER).unwrap(), combined.bytes);
        }
    }

    #[test]
    fn shared_web_play_count_is_not_added_twice_on_two_computers() {
        let mut a = Library::new(Profile::default());
        import_web(&mut a, 23);
        let base = encode(&a, OWNER).unwrap();
        let mut b = Library::new(a.snapshot());
        import_web(&mut a, 24);
        import_web(&mut b, 24);
        let mut b = Library::new(b.snapshot());
        let first = sync(&mut a, &base, Some(&base));
        let second = sync(&mut b, &first.bytes, Some(&base));
        let i = b.search("The Scientist Coldplay")[0];
        assert_eq!(b.stat(i).plays, 24);
        assert_eq!(first.bytes, second.bytes);
        // Subsequent local plays on both devices still count individually.
        a.stat_mut(i).plays += 1;
        b.stat_mut(i).plays += 1;
        sync(&mut b, &encode(&a, OWNER).unwrap(), Some(&second.bytes));
        assert_eq!(b.stat(i).plays, 26);
        b.p.clear_activity();
        assert!(b.p.web_play_floor.is_empty());
    }

    #[test]
    fn first_sync_is_a_union_and_repeating_it_changes_nothing() {
        let mut a = fixture();
        let mut b = Library::new(Profile::default());
        b.stat_mut(5).liked = true;
        let first = reconcile(&mut b, None, None, OWNER).unwrap();
        assert!(!first.changed);
        let remote = encode(&a, OWNER).unwrap();
        let joined = sync(&mut b, &remote, None);
        assert!(joined.changed);
        assert!(b.stat(5).liked && b.stat(0).saved);
        assert_eq!(b.p.lists.len(), 1);
        assert_eq!(b.p.maps.len(), 1);
        let again = sync(&mut b, &joined.bytes, Some(&joined.bytes));
        assert!(!again.changed);
        assert_eq!(again.bytes, joined.bytes);
        // The other device catches up and keeps its own data.
        let caught = sync(&mut a, &joined.bytes, Some(&remote));
        assert!(caught.changed && a.stat(5).liked);
        assert_eq!(caught.bytes, joined.bytes);
    }

    #[test]
    fn removals_on_either_device_are_not_brought_back() {
        let mut a = fixture();
        let base = encode(&a, OWNER).unwrap();
        // This device removes a like, an album, a playlist and a galaxy.
        let extra = a.p.lists[0].ids[0].clone();
        let i = a.ids[&extra];
        a.stat_mut(i).liked = false;
        a.stat_mut(i).plays = 0;
        a.p.albums.clear();
        a.p.lists.clear();
        a.p.maps.clear();
        let out = sync(&mut a, &base, Some(&base));
        assert!(!out.changed);
        assert!(!a.stat(i).member());
        assert!(a.p.albums.is_empty() && a.p.lists.is_empty() && a.p.maps.is_empty());
        // The other device applies those removals on its next sync.
        let mut b = fixture();
        let applied = sync(&mut b, &out.bytes, Some(&base));
        assert!(applied.changed);
        let j = b.ids[&extra];
        assert!(!b.stat(j).liked);
        assert!(b.p.albums.is_empty() && b.p.lists.is_empty() && b.p.maps.is_empty());
        assert_eq!(applied.bytes, out.bytes);
    }

    #[test]
    fn plays_add_up_across_devices_and_clear_counts_wins() {
        assert_eq!(plays(25, 23, Some(21)), 27);
        assert_eq!(plays(25, 23, None), 25);
        assert_eq!(plays(0, 30, Some(30)), 0);
        assert_eq!(plays(0, 33, Some(30)), 3);
        assert_eq!(plays(2, 0, Some(30)), 0);
        let mut a = fixture();
        let base = encode(&a, OWNER).unwrap();
        let mut b = fixture();
        b.stat_mut(1).plays = 24;
        let remote = encode(&b, OWNER).unwrap();
        a.stat_mut(1).plays = 22;
        sync(&mut a, &remote, Some(&base));
        assert_eq!(a.stat(1).plays, 25);
        a.p.clear_activity();
        let cleared = sync(&mut a, &remote, Some(&remote));
        assert_eq!(a.stat(1).plays, 0);
        assert!(!a.stat(1).member());
        sync(&mut b, &cleared.bytes, Some(&remote));
        assert_eq!(b.stat(1).plays, 0);
    }

    #[test]
    fn playlist_edits_merge_track_by_track() {
        let mut a = fixture();
        let base = encode(&a, OWNER).unwrap();
        let mut b = fixture();
        let added = b.t[7].id.clone();
        b.p.lists[0].ids.push(added.clone());
        let remote = encode(&b, OWNER).unwrap();
        let removed = a.p.lists[0].ids.remove(1);
        sync(&mut a, &remote, Some(&base));
        assert!(a.p.lists[0].ids.contains(&added));
        assert!(!a.p.lists[0].ids.contains(&removed));
        assert_eq!(a.p.lists.len(), 1);
    }

    #[test]
    fn a_new_remote_like_is_added_and_a_foreign_snapshot_is_ignored() {
        let mut a = Library::new(Profile::default());
        let mut b = Library::new(Profile::default());
        let extra = b.insert(custom());
        b.stat_mut(extra).liked = true;
        let remote = encode(&b, OWNER).unwrap();
        let foreign = encode(&b, OWNER + 1).unwrap();
        let out = sync(&mut a, &remote, Some(&foreign));
        assert!(out.changed);
        let i = find(&a, &decode(&remote, OWNER).unwrap().0.tracks[0]).unwrap();
        assert!(a.stat(i).liked);
        assert!(reconcile(&mut a, Some(&foreign), None, OWNER).is_err());
    }

    #[test]
    fn only_music_and_orbit_members_are_exported() {
        let db = fixture();
        let bytes = encode(&db, OWNER).unwrap();
        let text = std::str::from_utf8(&bytes).unwrap();
        for excluded in [
            "private",
            "secret",
            "http",
            "file:",
            "searches",
            "history",
            "preview",
            "files",
            "videos",
            "profile",
            "orbit_owner",
            "google_account",
        ] {
            assert!(!text.contains(excluded), "{excluded}");
        }
        let backup = decode(&bytes, OWNER).unwrap();
        assert_eq!(backup.counts(), (3, 1, 1, 1));
        assert_eq!(backup.0.tracks.len(), 3);
        assert!(!backup.0.tracks.iter().any(|t| t.title == db.t[2].title));
        assert_eq!(encode(&db, OWNER).unwrap(), bytes);
    }

    #[test]
    fn restore_resolves_editions_and_keeps_local_music_and_settings() {
        let bytes = encode(&fixture(), OWNER).unwrap();
        let mut db = Library::new(Profile::default());
        let other = db.insert(Track {
            id: "local".into(),
            artist: "Another".into(),
            title: "Local".into(),
            ..Default::default()
        });
        db.stat_mut(0).liked = true;
        db.stat_mut(0).searches = 41;
        db.stat_mut(1).plays = 67;
        db.p.name = "Local library".into();
        db.p.files.insert("local".into(), "local.wav".into());
        db.p.lists.push(List {
            name: "Viaje".into(),
            ids: db.ids_of(&[other, 0]),
        });
        let weights = db.p.weights;
        let first = db.t.len();
        assert!(merge(&mut db, decode(&bytes, OWNER).unwrap()));
        assert_eq!(db.t.len(), first + 1);
        assert_eq!(db.t[first].title, "Días de sol");
        assert_eq!(db.t[first].album_id, "876543210");
        assert!(db.t[first].preview.is_empty() && db.t[first].cover.is_empty());
        assert!(db.stat(first).liked && db.stat(first).plays == 9);
        assert_eq!(db.stat(first).searches, 0);
        assert!(db.stat(0).liked && db.stat(0).saved && db.stat(0).searches == 41);
        assert_eq!(db.stat(1).plays, 67);
        assert_eq!(db.p.name, "Local library");
        assert_eq!(db.p.files["local"], "local.wav");
        assert_eq!(db.p.weights, weights);
        assert_eq!(db.p.albums, db.ids_of(&[first]));
        assert_eq!(db.p.lists[0].ids, db.ids_of(&[other, 0, first]));
        assert_eq!(db.p.maps[0].tracks[0].id, db.t[first].id);
        assert_eq!(db.p.maps[0].scores, [0., 72.5]);
        assert!(crate::share::validate(&db.p.maps[0]).is_ok());
        let snapshot = db.snapshot();
        let mut reloaded = Library::new(snapshot);
        assert!(!merge(&mut reloaded, decode(&bytes, OWNER).unwrap()));
        assert_eq!(reloaded.p.maps.len(), 1);
        assert_eq!(reloaded.p.lists.len(), 1);
        assert_eq!(reloaded.p.albums.len(), 1);
    }

    #[test]
    fn duplicate_playlist_names_and_map_only_songs_survive_without_duplicates() {
        let mut db = fixture();
        db.p.lists.push(List {
            name: "Viaje".into(),
            ids: db.ids_of(&[1]),
        });
        db.p.maps[0].tracks[0].title = "Solo en el mapa".into();
        let bytes = encode(&db, OWNER).unwrap();
        let mut new = Library::new(Profile::default());
        assert!(merge(&mut new, decode(&bytes, OWNER).unwrap()));
        assert!(!merge(&mut new, decode(&bytes, OWNER).unwrap()));
        assert_eq!(new.p.lists.len(), 2);
        assert_eq!(new.p.lists[1].ids, new.ids_of(&[1]));
        assert_eq!(new.p.maps[0].tracks[0].title, "Solo en el mapa");
        assert_eq!(new.orbit().len(), 3);
    }

    #[test]
    fn all_catalog_editions_roundtrip_and_oversized_exports_fail_closed() {
        let mut db = Library::new(Profile::default());
        for i in 0..db.t.len() {
            db.stat_mut(i).saved = true;
        }
        let bytes = encode(&db, OWNER).unwrap();
        let mut restored = Library::new(Profile::default());
        assert!(merge(&mut restored, decode(&bytes, OWNER).unwrap()));
        assert_eq!(restored.t.len(), db.t.len());
        assert!(restored.t.iter().all(|t| restored.p.stats[&t.id].saved));
        assert!(!merge(&mut restored, decode(&bytes, OWNER).unwrap()));
        db.stat_mut(0).plays = 44;
        db.p.stats.entry("missing".into()).or_default().saved = true;
        assert_eq!(encode(&db, OWNER).unwrap_err(), INVALID);
        db.p.stats.remove("missing");
        for t in &mut db.t {
            t.album_artist = "音".repeat(512);
        }
        assert_eq!(encode(&db, OWNER).unwrap_err(), TOO_BIG);
    }

    #[test]
    fn reject_untrusted_or_malformed_music_before_touching_the_library() {
        let mut db = fixture();
        let bytes = encode(&db, OWNER).unwrap();
        assert!(decode(&bytes, OWNER + 1).is_err());
        assert!(encode(&db, 0).is_err());
        assert!(decode(&vec![b' '; MAX_BYTES + 1], OWNER).is_err());
        let valid: Value = serde_json::from_slice(&bytes).unwrap();
        for (path, bad) in [
            ("/version", json!(2)),
            ("/github_user_id", json!(0)),
            ("/tracks/0/artist", json!(" ")),
            ("/tracks/0/bpm", json!(-1)),
            ("/tracks/0/title", json!("/private/music")),
            ("/tracks/0/album", json!("https://private.example/secret")),
            ("/tracks/0/duration", json!(86401)),
            ("/orbit/0/track", json!(9999)),
            ("/orbit/1/plays", json!(20)),
            ("/playlists/0/tracks", json!([1, 1])),
            ("/albums", json!([99])),
            ("/galaxies/0/scores", json!([0.])),
            ("/galaxies/0/weights/2", json!(101)),
            ("/galaxies/0/tracks", json!([0, 66])),
        ] {
            let mut doc = valid.clone();
            *doc.pointer_mut(path).unwrap() = bad;
            assert!(
                decode(&serde_json::to_vec(&doc).unwrap(), OWNER).is_err(),
                "{path}"
            );
        }
        for path in ["", "/tracks/0", "/orbit/0", "/playlists/0", "/galaxies/0"] {
            let mut doc = valid.clone();
            doc.pointer_mut(path).unwrap()["private"] = json!("not allowed");
            assert!(
                decode(&serde_json::to_vec(&doc).unwrap(), OWNER).is_err(),
                "{path}"
            );
        }
        db.p.lists[0].name = "ghp_faketoken".into();
        assert!(encode(&db, OWNER).is_err());
    }
}
