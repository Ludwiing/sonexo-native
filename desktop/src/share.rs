//! Portable snapshots, Sonexo's public links and social media export.
//! Network publishing is explicit; rendering never fetches audio or artwork.
use crate::{affinity, model::Track};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, fs, io::Read, path::Path, time::Duration};
use unicode_normalization::char::is_combining_mark;

mod orbit_export;
pub(crate) use orbit_export::{OrbitPreview, OrbitShare};
mod orbit_tracks;
pub(crate) use orbit_tracks::RecordingIndex;
mod poster;
pub use poster::{image_with, preview_with, set_english, video_with};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Map {
    pub name: String,
    pub orbit: bool,
    /// Center first for a galaxy, planets only for a personal orbit.
    pub tracks: Vec<Track>,
    /// Percentages, indexed like tracks. The center's score is ignored.
    pub scores: Vec<f64>,
    pub weights: [u8; 8],
    /// One record per web edge, excluding the center. Legacy maps have none.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub evidence: Vec<Evidence>,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub struct Evidence {
    pub origin: bool,
    pub star: bool,
    pub criteria: [bool; 8],
    pub linked: bool,
}

impl Map {
    /// Preserve the sender's decision even when an imported track has only a
    /// title and artist. Re-evaluate legacy files using their own weights.
    pub fn edge(&self, i: usize) -> Evidence {
        let mut e = self.evidence.get(i - 1).copied().unwrap_or_else(|| {
            let m = affinity::compare(&self.tracks[0], &self.tracks[i], &self.weights);
            Evidence {
                origin: false,
                star: m.star,
                criteria: m.criteria,
                linked: m.linked,
            }
        });
        let score = self.scores[i];
        e.linked &= score.is_finite() && score > 0.;
        // Web links omit most measurements. Honor explicit track evidence,
        // but do not turn a known store-only pair back into a strong match.
        let inferred = self.tracks[0].inferred || self.tracks[i].inferred;
        if inferred
            && ![2, 3, 5, 6, 7].iter().any(|&j| e.criteria[j])
            && affinity::compare(&self.tracks[0], &self.tracks[i], &self.weights).limited
        {
            e.star = false;
        }
        e.star &=
            e.linked && !e.origin && score >= 50. && affinity::count_musical(&e.criteria) >= 2;
        e
    }
}

type Result<T> = std::result::Result<T, String>;
const INVALID: &str = "Invalid galaxy / Galaxia no válida";
const MAX_BYTES: u64 = 4 * 1024 * 1024;
const MAX_MAP_TRACKS: usize = 1000;
const ENDPOINT: &str = "https://www.sonexo.app/api/galaxy";
const CRITERIA: [&str; 8] = [
    "style",
    "genre",
    "tempo",
    "lyrics",
    "era",
    "chords",
    "progression",
    "structure",
];

fn valid_label(s: &str, n: usize) -> bool {
    s.encode_utf16().count() <= n && !s.chars().any(char::is_control)
}

pub fn validate(map: &Map) -> Result<()> {
    if map.tracks.is_empty()
        || map.tracks.len() > MAX_MAP_TRACKS
        || !valid_label(&map.name, 240)
        || map.scores.len() != map.tracks.len()
        || (!map.evidence.is_empty() && (map.orbit || map.evidence.len() + 1 != map.tracks.len()))
        || map.scores.iter().any(|s| !(0.0..=100.000_001).contains(s))
        || map.weights.iter().any(|&w| w > 100)
        || map.tracks.iter().any(|t| {
            t.title.trim().is_empty()
                || t.artist.trim().is_empty()
                || !valid_label(&t.title, 512)
                || !valid_label(&t.artist, 512)
                || !valid_label(&t.album, 512)
                || !valid_label(&t.id, 1024)
                || t.year > 2200
                || !(0.0..=999.0).contains(&t.bpm)
                || t.chords.len() > 4096
                || t.structure.len() > 4096
                || [
                    &t.tags,
                    &t.genres,
                    &t.themes,
                    &t.profile,
                    &t.album_genres,
                    &t.album_themes,
                ]
                .iter()
                .any(|list| list.len() > 128 || list.iter().any(|s| s.len() > 512))
        })
    {
        Err(INVALID.into())
    } else {
        Ok(())
    }
}

fn public_url(value: &str) -> bool {
    url::Url::parse(value).is_ok_and(|url| {
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url.port().is_none()
            && url
                .domain()
                .is_some_and(|d| d.contains('.') && !d.ends_with(".local"))
    })
}

// Snapshots never open local paths, stream URLs, arbitrary artwork hosts or
// non-web source links. Official catalog metadata wins when the app merges it.
fn portable(mut map: Map) -> Result<Map> {
    validate(&map)?;
    for t in &mut map.tracks {
        t.preview.clear();
        // Global chart ranking is tied to the receiving device’s current snapshot.
        t.rank = 0;
        if !public_url(&t.cover)
            || !url::Url::parse(&t.cover).is_ok_and(|u| {
                let d = u.domain().unwrap_or_default();
                d.ends_with(".mzstatic.com")
                    || matches!(d, "i.scdn.co" | "i.ytimg.com" | "coverartarchive.org")
            })
        {
            t.cover.clear();
        }
        t.sources.retain(|s| public_url(s));
        if !identifier(&t.youtube, 11) {
            t.youtube.clear();
        }
        if !identifier(&t.spotify, 22) {
            t.spotify.clear();
        }
        if !numeric(&t.apple) {
            t.apple.clear();
        }
        if !numeric(&t.album_id) {
            t.album_id.clear();
        }
    }
    Ok(map)
}

fn identifier(s: &str, len: usize) -> bool {
    s.len() == len
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn numeric(s: &str) -> bool {
    (1..=15).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

fn read_limited(r: impl Read, limit: u64) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    r.take(limit + 1)
        .read_to_end(&mut data)
        .map_err(|e| e.to_string())?;
    if data.len() as u64 > limit {
        return Err(INVALID.into());
    }
    Ok(data)
}

pub fn save(path: &Path, map: &Map) -> Result<()> {
    let safe = portable(map.clone())?;
    let data = serde_json::to_vec(&safe).map_err(|e| e.to_string())?;
    if data.len() as u64 > MAX_BYTES {
        return Err(INVALID.into());
    }
    fs::write(path, data).map_err(|e| e.to_string())
}

pub fn load(path: &Path) -> Result<Map> {
    if !path.is_file() {
        return Err(INVALID.into());
    }
    let data = read_limited(fs::File::open(path).map_err(|e| e.to_string())?, MAX_BYTES)?;
    portable(serde_json::from_slice(&data).map_err(|_| INVALID)?)
}

// sr3m/sonexo's compact track tuples. The two-field form refers to a song
// already present in the bundled catalog of the receiver.
#[derive(Deserialize, Serialize)]
#[serde(untagged)]
pub(crate) enum PublicTrack {
    Seed(String, String),
    Full(
        String,
        String,
        String,
        String,
        u16,
        String,
        u64,
        Vec<String>,
    ),
}

pub(crate) fn apple_art(art: &str) -> bool {
    let Some((host, path)) = art.split_once('/') else {
        return false;
    };
    let Some(server) = host
        .strip_prefix("is")
        .and_then(|s| s.strip_suffix(".mzstatic.com"))
    else {
        return false;
    };
    let rest = server.trim_start_matches(|c: char| c.is_ascii_digit());
    rest.len() < server.len()
        && rest.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
        && art.len() <= 320
        && !art.contains("..")
        && path
            .strip_prefix("image/thumb/")
            .is_some_and(|file| !file.is_empty())
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"./%_-".contains(&b))
}

impl PublicTrack {
    fn encode(t: &Track) -> Result<Self> {
        if !valid_label(&t.title, 200)
            || !valid_label(&t.artist, 160)
            || !valid_label(&t.album, 180)
        {
            return Err(INVALID.into());
        }
        let album_id = if numeric(&t.album_id) {
            t.album_id.clone()
        } else {
            String::new()
        };
        let cover = t
            .cover
            .strip_prefix("https://")
            .filter(|s| apple_art(s))
            .unwrap_or_default();
        let genres = t
            .genres
            .iter()
            .filter(|s| valid_label(s, 60))
            .take(4)
            .cloned()
            .collect();
        let apple = if numeric(&t.apple) {
            t.apple.parse().unwrap_or_default()
        } else {
            0
        };
        Ok(Self::Full(
            album_id,
            t.title.clone(),
            t.artist.clone(),
            t.album.clone(),
            t.year,
            cover.to_owned(),
            apple,
            genres,
        ))
    }

    fn validate_fields(&self, is_album: bool) -> Result<()> {
        let (id, title) = match self {
            Self::Seed(id, t) | Self::Full(id, t, ..) => (id, t),
        };
        let valid_title = if is_album {
            title.is_empty()
        } else {
            !title.trim().is_empty()
        };
        if !valid_label(id, 120) || !valid_label(title, 200) || !valid_title {
            return Err(INVALID.into());
        }
        if let Self::Full(_, _, artist, album, year, art, apple, genres) = self {
            if artist.trim().is_empty()
                || !valid_label(artist, 160)
                || !valid_label(album, 180)
                || (is_album && album.trim().is_empty())
                || *year > 2200
                || (!art.is_empty() && !apple_art(art))
                || *apple > 9_007_199_254_740_991
                || genres.len() > 4
                || genres.iter().any(|s| !valid_label(s, 60))
            {
                return Err(INVALID.into());
            }
        }
        Ok(())
    }

    fn matches_album(&self, t: &Track) -> bool {
        match self {
            Self::Seed(id, _) => !t.external && !id.is_empty() && t.album_id == *id,
            Self::Full(id, _, artist, album, ..) => {
                if numeric(id) && !t.album_id.is_empty() {
                    t.album_id == *id
                } else {
                    t.album == *album && (t.artist == *artist || t.album_artist == *artist)
                }
            }
        }
    }

    pub(crate) fn decode(self, catalog: &[Track]) -> Result<Track> {
        self.decode_indexed(catalog, &Default::default())
    }

    fn decode_indexed(
        self,
        catalog: &[Track],
        index: &std::cell::OnceCell<RecordingIndex>,
    ) -> Result<Track> {
        self.validate_fields(false)?;
        let (id, title, artist, album, year, art, apple, genres) = match self {
            Self::Seed(id, title) => {
                return catalog
                    .iter()
                    .find(|t| !t.external && !id.is_empty() && t.album_id == id && t.title == title)
                    .cloned()
                    .ok_or_else(|| INVALID.into());
            }
            Self::Full(id, title, artist, album, year, art, apple, genres) => {
                (id, title, artist, album, year, art, apple, genres)
            }
        };
        let album_id = if numeric(&id) && !id.starts_with('0') {
            id
        } else {
            String::new()
        };
        // Never accept arbitrary IDs from the link. A tuple keeps punctuation
        // boundaries and distinct Apple editions even if display labels match.
        let identity = serde_json::to_vec(&(&artist, &title, &album, &album_id, apple)).unwrap();
        let digest = ring::digest::digest(&ring::digest::SHA256, &identity);
        let cover = if art.is_empty() {
            String::new()
        } else {
            format!("https://{art}")
        };
        let track = Track {
            id: format!("shared:{}", URL_SAFE_NO_PAD.encode(digest.as_ref())),
            title,
            artist,
            album,
            year,
            cover,
            genres,
            external: true,
            album_id,
            apple: if apple == 0 {
                String::new()
            } else {
                apple.to_string()
            },
            ..Track::default()
        };
        if !catalog.is_empty() {
            if let Some(known) = index
                .get_or_init(|| RecordingIndex::new(catalog))
                .find(catalog, &track)
            {
                return Ok(known.clone());
            }
        }
        Ok(track)
    }
}

type Edge = (PublicTrack, u32, bool, bool, Vec<String>, bool);
type Selection = (PublicTrack, Vec<Edge>);

fn selection(map: &Map) -> Result<Selection> {
    validate(map)?;
    if map.orbit {
        return Err("Share an individual galaxy / Comparte una galaxia individual".into());
    }
    let root = &map.tracks[0];
    let mut edges = Vec::new();
    for (i, (song, percent)) in map
        .tracks
        .iter()
        .zip(&map.scores)
        .enumerate()
        .skip(1)
        .take(8)
    {
        let m = map.edge(i);
        let criteria = CRITERIA
            .iter()
            .zip(m.criteria)
            .filter(|(_, active)| *active)
            .map(|(s, _)| s.to_string())
            .collect();
        edges.push((
            PublicTrack::encode(song)?,
            (percent * 240.).round() as u32,
            m.origin,
            m.star,
            criteria,
            m.linked,
        ));
    }
    Ok((PublicTrack::encode(root)?, edges))
}
fn from_selection((center, edges): Selection, catalog: &[Track]) -> Result<Map> {
    if edges.len() > 8 {
        return Err(INVALID.into());
    }
    let root = center.decode(catalog)?;
    let mut map = Map {
        evidence: Vec::new(),
        name: root.title.clone(),
        orbit: false,
        tracks: vec![root],
        scores: vec![100.],
        weights: affinity::PRESETS[0],
    };
    for (track, score, origin, star, criteria, linked) in edges {
        if score > 24000
            || criteria.len() > 8
            || criteria.iter().any(|c| !CRITERIA.contains(&c.as_str()))
        {
            return Err(INVALID.into());
        }
        map.tracks.push(track.decode(catalog)?);
        map.scores.push(score as f64 / 240.);
        map.evidence.push(Evidence {
            origin,
            star,
            linked,
            criteria: CRITERIA.map(|key| criteria.iter().any(|c| c == key)),
        });
    }
    validate(&map)?;
    Ok(map)
}
fn client() -> Result<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())
}

fn valid_code(s: &str) -> bool {
    s.starts_with('g') && identifier(s, 13)
}

/// Call only on explicit user action. Titles of private maps, weights,
/// playback history and unselected tracks never enter this payload.
pub fn publish(map: &Map) -> Result<String> {
    let data = selection(map)?;
    let bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    if bytes.len() > 24576 {
        return Err(INVALID.into());
    }
    post_public(bytes)
}

fn post_public(bytes: Vec<u8>) -> Result<String> {
    let response = client()?
        .post(ENDPOINT)
        .header("Content-Type", "application/json")
        .body(bytes)
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(INVALID.into());
    }
    published_url(&read_limited(response, 1024)?)
}

fn published_url(bytes: &[u8]) -> Result<String> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    let id = value["id"]
        .as_str()
        .filter(|s| valid_code(s))
        .ok_or(INVALID)?;
    Ok(format!("https://www.sonexo.app/{id}"))
}

/// A link that needs no server: the same public selection travels in the
/// fragment, which sonexo.app decodes in the browser and never sends back.
pub fn fragment_link(map: &Map) -> Result<String> {
    let data = selection(map)?;
    let bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    // The web accepts fragments up to 20,000 characters.
    let encoded = URL_SAFE_NO_PAD.encode(bytes);
    if encoded.len() > 20_000 {
        return Err(INVALID.into());
    }
    Ok(format!("https://www.sonexo.app/#g={encoded}"))
}

/// The short published link when sonexo.app accepts it, otherwise a link
/// that carries the map itself. Either one opens on the web for anyone.
/// Returns the link and whether it is the short published one.
pub fn share_link(map: &Map) -> Result<(String, bool)> {
    if let Ok(link) = publish(map) {
        return Ok((link, true));
    }
    // www.sonexo.app answers programs with a browser check, so the app
    // cannot store the map there. Shorten the self-contained link with the
    // public is.gd service instead; it opens the same map on sonexo.app.
    let long = fragment_link(map)?;
    Ok(match shorten(&long) {
        Ok(short) => (short, true),
        Err(_) => (long, false),
    })
}

const SHORTENER: &str = "https://is.gd/create.php";
const EXPANDER: &str = "https://is.gd/forward.php";
// is.gd accepts addresses up to 5,000 characters.
const SHORTENER_LIMIT: usize = 5_000;

/// An is.gd code: letters, digits and underscores, as is.gd issues them.
fn short_code(code: &str) -> bool {
    (1..=30).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// Whether a link is an is.gd short link to a shared map.
pub fn is_short_link(link: &str) -> bool {
    short_link_code(link).is_some()
}

/// The is.gd code of a short link such as https://is.gd/Ab12Cd.
fn short_link_code(link: &str) -> Option<String> {
    let url = url::Url::parse(link.trim()).ok()?;
    let code = url.path().trim_matches('/');
    (public_url(link.trim())
        && url.domain() == Some("is.gd")
        && url.query().is_none()
        && url.fragment().is_none()
        && short_code(code))
    .then(|| code.to_owned())
}

fn shortener_answer(bytes: &[u8], key: &str) -> Result<String> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    value[key]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| INVALID.into())
}

/// Call only on explicit user action: the map's public link goes to is.gd.
fn shorten(long: &str) -> Result<String> {
    if long.len() > SHORTENER_LIMIT {
        return Err(INVALID.into());
    }
    let response = client()?
        .get(SHORTENER)
        .query(&[("format", "json"), ("url", long)])
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let short = shortener_answer(&read_limited(response, 4096)?, "shorturl")?;
    short_link_code(&short).ok_or(INVALID)?;
    Ok(short)
}

/// The sonexo.app link behind an is.gd short link, through is.gd's own
/// lookup. Only a sonexo.app address is ever followed.
fn expand(code: &str) -> Result<String> {
    let response = client()?
        .get(EXPANDER)
        .query(&[("format", "json"), ("shorturl", code)])
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    shortener_answer(&read_limited(response, 32 * 1024)?, "url")
}

// Public links now include ranked shared orbits as well as galaxies. The
// local map is a snapshot, not a profile import or a playback-history merge.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SharedOrbit {
    view: String,
    orbit: Vec<PublicTrack>,
    albums: Vec<PublicTrack>,
    #[serde(default, deserialize_with = "present")]
    alias: Option<String>,
    #[serde(default, deserialize_with = "present")]
    points: Option<Vec<CardPoint>>,
}

// Older invitations omit these fields. The web schema rejects explicit null.
fn present<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

fn valid_alias(name: &str) -> bool {
    !name.is_empty()
        && name.trim() == name
        && name.encode_utf16().count() <= 32
        && name.chars().enumerate().all(|(i, ch)| {
            if is_combining_mark(ch) {
                return i > 0;
            }
            // Rust's Alphabetic property includes enclosed letters, which
            // Unicode classifies as symbols rather than letters or numbers.
            let enclosed = matches!(ch, 'Ⓐ'..='ⓩ' | '🄰'..='🅉' | '🅐'..='🅩' | '🅰'..='🆉');
            (ch.is_alphanumeric() && !enclosed)
                || matches!(ch, '_' | '-')
                || (i > 0 && matches!(ch, ' ' | '.' | '\'' | '’'))
        })
}

// Public card geometry is validated but never used as a source of URLs.
// The native scene lays out the planets itself for the current window.
#[derive(Deserialize)]
#[serde(untagged)]
enum CardPoint {
    Cover(usize, u16, u16, u16),
    Count(usize, u16, u16, u16, u8),
    Ring(usize, u16, u16, u16, MoonRing),
}

#[derive(Deserialize)]
struct MoonRing(i16, u8, u16, Vec<String>);

impl MoonRing {
    fn valid(&self, catalog: &[Track]) -> bool {
        let Self(tilt, ratio, phase, ids) = self;
        (-90..=90).contains(tilt)
            && (50..=100).contains(ratio)
            && *phase < 360
            && (1..=8).contains(&ids.len())
            && ids.iter().all(|id| {
                id.is_empty()
                    || (numeric(id)
                        && !id.starts_with('0')
                        && catalog.iter().any(|t| !t.external && t.album_id == *id))
            })
    }
}

impl SharedOrbit {
    fn valid_card(&self, catalog: &[Track]) -> bool {
        if self.alias.as_deref().is_some_and(|s| !valid_alias(s)) {
            return false;
        }
        let Some(points) = &self.points else {
            return true;
        };
        let count = self.orbit.len() + self.albums.len();
        let mut seen = HashSet::new();
        (1..=12).contains(&points.len())
            && points.iter().all(|point| {
                let (&i, &x, &y, &r) = match point {
                    CardPoint::Cover(i, x, y, r) | CardPoint::Count(i, x, y, r, 0..=6) => {
                        (i, x, y, r)
                    }
                    CardPoint::Ring(i, x, y, r, moons)
                        if self.view == "songs" && moons.valid(catalog) =>
                    {
                        (i, x, y, r)
                    }
                    _ => return false,
                };
                i < count
                    && seen.insert(i)
                    && (6..=14).contains(&r)
                    && (r..=240 - r).contains(&x)
                    && (r..=152 - r).contains(&y)
            })
    }

    fn album_tracks(&self, catalog: &[Track]) -> Result<Vec<Track>> {
        // Visits currently render songs. Expand an album-only invitation
        // using real recordings in catalog order, without creating bookmarks.
        let mut tracks = Vec::new();
        let mut seen = HashSet::new();
        for album in &self.albums {
            for (i, track) in catalog.iter().enumerate() {
                if album.matches_album(track) && seen.insert(i) {
                    if tracks.len() == MAX_MAP_TRACKS {
                        return Err(INVALID.into());
                    }
                    tracks.push(track.clone());
                }
            }
        }
        if tracks.is_empty() {
            return Err("No hay pistas de estos álbumes en el catálogo / No tracks for these albums in the catalog".into());
        }
        Ok(tracks)
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Shared {
    Galaxy(Box<Selection>),
    Orbit(SharedOrbit),
}

impl Shared {
    fn decode(self, catalog: &[Track]) -> Result<Map> {
        let data = match self {
            Self::Galaxy(selection) => return from_selection(*selection, catalog),
            Self::Orbit(data) => data,
        };
        if !matches!(
            data.view.as_str(),
            "songs" | "albums" | "artists" | "genres"
        ) || !(1..=500).contains(&(data.orbit.len() + data.albums.len()))
            || (data.orbit.is_empty() && data.view != "albums")
            || !data.valid_card(catalog)
        {
            return Err(INVALID.into());
        }
        for album in &data.albums {
            album.validate_fields(true)?;
            if matches!(album, PublicTrack::Seed(..))
                && !catalog.iter().any(|t| album.matches_album(t))
            {
                return Err(INVALID.into());
            }
        }
        let mut name = data.alias.as_deref().map_or_else(
            || "Órbita compartida".to_owned(),
            |alias| format!("Órbita de {alias}"),
        );
        let tracks = if data.orbit.is_empty() {
            name.push_str(" · Pistas del catálogo");
            data.album_tracks(catalog)?
        } else {
            let index = std::cell::OnceCell::new();
            data.orbit
                .into_iter()
                .map(|t| t.decode_indexed(catalog, &index))
                .collect::<Result<Vec<_>>>()?
        };
        portable(Map {
            evidence: Vec::new(),
            name,
            orbit: true,
            scores: vec![0.; tracks.len()],
            tracks,
            weights: [0; 8],
        })
    }
}

// Read only the inert JSON block for this exact code. No page scripts run.
fn embedded(page: &[u8], code: &str) -> Result<Option<Shared>> {
    let html = std::str::from_utf8(page).map_err(|_| INVALID)?;
    let marker =
        format!(r#"<script type="application/json" id="sharedGalaxy" data-code="{code}">"#);
    let Some((_, tail)) = html.split_once(&marker) else {
        if html.contains(r#"id="sharedGalaxy""#) {
            return Err(INVALID.into());
        }
        return Ok(None);
    };
    let (payload, _) = tail.split_once("</script>").ok_or(INVALID)?;
    serde_json::from_str(payload)
        .map(Some)
        .map_err(|_| INVALID.into())
}

fn public_link(code: &str) -> Result<Shared> {
    if !valid_code(code) {
        return Err(INVALID.into());
    }
    let client = client()?;
    let page = client
        .get(format!("https://www.sonexo.app/{code}"))
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.without_url().to_string())?;
    if let Some(payload) = embedded(&read_limited(page, MAX_BYTES)?, code)? {
        return Ok(payload);
    }
    // Older deployments serve an HTML shell and supply the data separately.
    let response = client
        .get(ENDPOINT)
        .query(&[("id", code)])
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.without_url().to_string())?;
    #[derive(Deserialize)]
    struct Response {
        data: Shared,
    }
    Ok(
        serde_json::from_slice::<Response>(&read_limited(response, MAX_BYTES)?)
            .map_err(|_| INVALID)?
            .data,
    )
}

pub fn fetch(link: &str, catalog: &[Track]) -> Result<Map> {
    let link = link.trim();
    if link.len() > 21_000 {
        return Err(INVALID.into());
    }
    // A shared is.gd link stands for a sonexo.app link. Follow it once.
    if let Some(code) = short_link_code(link) {
        let long = expand(&code)?;
        if short_link_code(&long).is_some() {
            return Err(INVALID.into());
        }
        return fetch(&long, catalog);
    }
    let (code, fragment) = if let Some(data) = link.strip_prefix("#g=") {
        (String::new(), Some(data.to_owned()))
    } else if valid_code(link) {
        (link.to_owned(), None)
    } else {
        let url = url::Url::parse(link).map_err(|_| INVALID)?;
        if !public_url(link) || !matches!(url.domain(), Some("sonexo.app" | "www.sonexo.app")) {
            return Err(INVALID.into());
        }
        (
            url.path().trim_matches('/').to_owned(),
            url.fragment()
                .and_then(|s| s.strip_prefix("g="))
                .map(str::to_owned),
        )
    };
    let payload: Shared = if let Some(data) = fragment {
        let bytes = URL_SAFE_NO_PAD.decode(data).map_err(|_| INVALID)?;
        serde_json::from_slice(&bytes).map_err(|_| INVALID)?
    } else {
        public_link(&code)?
    };
    payload.decode(catalog)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Map {
        let tracks = (0..10)
            .map(|i| Track {
                id: format!("test:{i}"),
                title: format!("Luz {i}"),
                album: "The Night".into(),
                artist: format!("Dúo {i}"),
                preview: "/home/private/sample.wav".into(),
                genres: vec!["Pop".into()],
                ..Track::default()
            })
            .collect();
        Map {
            evidence: Vec::new(),
            name: "private title".into(),
            orbit: false,
            tracks,
            scores: vec![86.5; 10],
            weights: affinity::PRESETS[0],
        }
    }
    #[test]
    fn embedded_orbit_keeps_song_order_art_and_known_videos() {
        let mut known = sample().tracks.remove(0);
        known.album_id = "123".into();
        known.youtube = "Abc-def_456".into();
        let page = r#"<script type="application/json" id="sharedGalaxy" data-code="g-12abcDEF567">{"view":"songs","orbit":[["123","Luz 0"],["234","Test","Artist","Album",2024,"is1-ssl.mzstatic.com/image/thumb/path.jpg",5678,["Pop"]]],"albums":[]}</script>"#;
        let id = "g-12abcDEF567";
        assert!(valid_code(id));
        assert!(embedded(page.as_bytes(), "g-12abcDEF569").is_err());
        assert!(embedded(b"<html></html>", id).unwrap().is_none());
        let map = embedded(page.as_bytes(), id)
            .unwrap()
            .unwrap()
            .decode(&[known])
            .unwrap();
        assert!(map.orbit);
        assert_eq!(map.name, "Órbita compartida");
        assert_eq!(map.tracks.len(), 2);
        assert_eq!(map.tracks[0].youtube, "Abc-def_456");
        assert_eq!(map.tracks[1].apple, "5678");
        assert!(map.tracks[1]
            .cover
            .starts_with("https://is1-ssl.mzstatic.com/"));
        assert!(map.tracks.iter().all(|t| t.preview.is_empty()));
        assert_eq!(map.weights, [0; 8]);
    }

    #[test]
    fn shared_orbit_uses_complete_recording_identity_across_compilations() {
        let mut known = sample().tracks.remove(0);
        known.album_id = "123".into();
        known.apple = "987".into();
        known.youtube = "Abc-def_456".into();
        let other = Track {
            id: "second".into(),
            apple: "986".into(),
            youtube: "Def-abc_456".into(),
            ..known.clone()
        };
        let data = serde_json::json!({"view":"songs","orbit":[
            ["123","Luz 0","Otro artista","The Night",2024,"",1234,[]],
            ["123","Luz 0","Duo 0","The Night",2024,"",987,[]],
            ["123","Luz 0","Dúo 0","The Night",2024,"",986,[]],
            ["123","Luz 0","Dúo 0","The Night",2024,"",989,[]],
            ["123","Luz 0","Dúo 0","The Night",2024,"",0,[]],
            ["123","Luz 0 (Live)","Dúo 0","The Night",2024,"",0,[]]
        ],"albums":[]});
        let result = serde_json::from_value::<Shared>(data)
            .unwrap()
            .decode(&[known, other])
            .unwrap();
        let songs = result.tracks;
        assert_eq!(songs[0].artist, "Otro artista");
        assert_eq!(songs[1].youtube, "Abc-def_456");
        assert_eq!(songs[2].youtube, "Def-abc_456");
        assert_eq!(songs[3].apple, "989");
        assert_ne!(songs[3].id, songs[4].id);
        for i in [0, 3, 4, 5] {
            assert!(songs[i].external && songs[i].youtube.is_empty());
        }
    }

    #[test]
    fn shared_orbit_accepts_current_cards_without_adding_albums_or_moons_as_songs() {
        let catalog = crate::catalog::load();
        let page = r#"<script type="application/json" id="sharedGalaxy" data-code="g-12abcDEF567">{
            "view":"songs","alias":"Luna O’Neill",
            "orbit":[["1499385848","Blinding Lights"],["1440838039","Let It Happen"]],
            "albums":[["19468976",""]],
            "points":[[0,55,60,10,[-90,72,359,["1499385848","19468976",""]]],
                      [1,201,74,12,6],[2,42,96,11]]
        }</script>"#;
        let map = embedded(page.as_bytes(), "g-12abcDEF567")
            .unwrap()
            .unwrap()
            .decode(&catalog)
            .unwrap();
        assert_eq!(map.name, "Órbita de Luna O’Neill");
        assert_eq!(map.tracks.len(), 2);
        assert_eq!(map.tracks[0].title, "Blinding Lights");
        assert_eq!(map.tracks[1].title, "Let It Happen");
        assert!(map.orbit && map.tracks.iter().all(|t| t.preview.is_empty()));
        assert_eq!(map.weights, [0; 8]);
        assert!(valid_alias("María-Jose\u{301} 22"));
        assert!(valid_alias(&"𐐀".repeat(16)));
        assert!(!valid_alias(&"𐐀".repeat(17)));
    }

    #[test]
    fn album_only_visit_uses_available_recordings_once_in_album_order() {
        let catalog = crate::catalog::load();
        let data = serde_json::json!({
            "view": "albums", "orbit": [], "points": [[1,42,96,11]],
            "albums": [["19468976",""], ["1440838039","","Tame Impala","Currents",2015,"",0,[]],["19468976",""]]
        });
        let map = serde_json::from_value::<Shared>(data)
            .unwrap()
            .decode(&catalog)
            .unwrap();
        let expected = ["19468976", "1440838039"]
            .into_iter()
            .flat_map(|id| catalog.iter().filter(move |t| t.album_id == id))
            .map(|t| &t.id)
            .collect::<Vec<_>>();
        assert!(map.orbit && !expected.is_empty());
        assert_eq!(
            map.tracks.iter().map(|t| &t.id).collect::<Vec<_>>(),
            expected
        );
        assert_eq!(map.scores.len(), map.tracks.len());
        let unknown = serde_json::json!({
            "view":"albums","orbit":[],"albums":[["777","","Artist","Missing",2024,"",0,[]]]
        });
        assert!(serde_json::from_value::<Shared>(unknown)
            .unwrap()
            .decode(&catalog)
            .is_err());
    }

    #[test]
    fn public_cards_reject_private_fields_malformed_geometry_and_untrusted_artwork() {
        use serde_json::json;
        let catalog = crate::catalog::load();
        let base = json!({"view":"songs","orbit":[["1499385848","Blinding Lights"]],"albums":[["19468976",""]]});
        let accepted = |extra: serde_json::Value| {
            let mut value = base.clone();
            value
                .as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            serde_json::from_value::<Shared>(value).is_ok_and(|s| s.decode(&catalog).is_ok())
        };
        assert!(accepted(json!({"alias":"Guest"})));
        assert!(accepted(json!({"points":[[0,6,6,6,0],[1,226,138,14]]})));
        for alias in [
            "",
            " Luna",
            "Luna ",
            ".Luna",
            "\u{301}A",
            "Luna\u{202e}",
            "<img>",
            "test@example.com",
            "https://example.org",
        ] {
            assert!(!accepted(json!({"alias":alias})), "{alias:?}");
        }
        for bad in [
            json!({"alias":null}),
            json!({"points":null}),
            json!({"plays":21}),
            json!({"points":[]}),
            json!({"albums":[["unknown",""]]}),
            json!({"albums":[["19468976","Song"]]}),
            json!({"albums":[["19468976","","Artist","Album",2024,"https://example.org",0,[]]]}),
            json!({"points":[[0,6,6,6],[0,77,84,10]]}),
            json!({"points":[[2,55,60,10]]}),
            json!({"points":[[1,52,40,10.5]]}),
            json!({"points":[[0,32,40,5]]}),
            json!({"points":[[0,231,120,10]]}),
            json!({"points":[[0,120,143,10]]}),
            json!({"points":[[0,50,55,9,7]]}),
            json!({"points":[[0,50,55,9,1,2]]}),
            json!({"view":"albums","points":[[0,55,60,10,[0,72,90,[""]]]]}),
        ] {
            assert!(!accepted(bad.clone()), "{bad}");
        }
        for ring in [
            json!([91, 72, 0, [""]]),
            json!([0, 49, 0, [""]]),
            json!([0, 72, 360, [""]]),
            json!([0, 72, 0, []]),
            json!([0, 72, 0, vec![""; 9]]),
            json!([0, 72, 0, ["123456789"]]),
            json!([0, 72, 0, ["https://example.org/art"]]),
            json!([0, 72, 0, ["019468976"]]),
        ] {
            assert!(!accepted(json!({"points":[[0,55,60,10,ring]]})), "{ring}");
        }
    }

    #[test]
    fn public_orbit_limits_and_invalid_songs_are_enforced() {
        let track = serde_json::json!(["123", "Song", "Artist", "Album", 2024, "", 0, []]);
        for (view, tracks) in [
            ("songs", vec![]),
            ("invalid", vec![track.clone()]),
            ("songs", vec![track; 501]),
        ] {
            let data = serde_json::json!({"view":view,"orbit":tracks,"albums":[]});
            let payload: Shared = serde_json::from_value(data).unwrap();
            assert!(payload.decode(&[]).is_err());
        }
    }

    #[test]
    fn is_gd_short_links_are_recognized_and_their_answers_parsed() {
        assert_eq!(
            short_link_code("https://is.gd/Ab12_Cd").as_deref(),
            Some("Ab12_Cd")
        );
        assert!(is_short_link(" https://is.gd/xYz9 "));
        for bad in [
            "http://is.gd/Ab12",
            "https://is.gd/",
            "https://is.gd/Ab12?x=1",
            "https://is.gd/Ab12#g=1",
            "https://is.gd/a/b",
            "https://is.gd.example.com/Ab12",
            "https://user@is.gd/Ab12",
            "https://www.sonexo.app/#g=W10",
        ] {
            assert!(short_link_code(bad).is_none(), "{bad}");
        }
        let answer = br#"{"shorturl":"https://is.gd/Ab12Cd"}"#;
        assert_eq!(
            shortener_answer(answer, "shorturl").unwrap(),
            "https://is.gd/Ab12Cd"
        );
        let error = br#"{"errorcode":1,"errormessage":"Please specify a URL to shorten."}"#;
        assert!(shortener_answer(error, "shorturl").is_err());
        assert!(shorten(&"x".repeat(SHORTENER_LIMIT + 1)).is_err());
    }
    #[test]
    fn a_self_contained_link_opens_the_same_orbit_without_a_server() {
        let map = sample();
        let link = fragment_link(&map).unwrap();
        assert!(link.starts_with("https://www.sonexo.app/#g="));
        let loaded = fetch(&link, &[]).unwrap();
        assert_eq!(loaded.tracks.len(), 9);
        assert_eq!(loaded.tracks[0].title, map.tracks[0].title);
        assert!(!link.contains("private"));
        if let Ok(path) = std::env::var("SONEXO_FRAGMENT_OUT") {
            fs::write(path, &link).unwrap();
        }
        let mut orbit = map;
        orbit.orbit = true;
        assert!(fragment_link(&orbit).is_err());
    }

    // Real network check: cargo test --release real_is_gd -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_is_gd_short_link_opens_the_same_map() {
        let map = sample();
        let long = fragment_link(&map).unwrap();
        let short = shorten(&long).unwrap();
        println!("{} chars -> {short}", long.len());
        assert!(short.len() < 30);
        assert_eq!(expand(&short_link_code(&short).unwrap()).unwrap(), long);
        let loaded = fetch(&short, &[]).unwrap();
        assert_eq!(loaded.tracks.len(), 9);
        assert_eq!(loaded.tracks[0].title, map.tracks[0].title);
    }

    #[test]
    fn private_fields_stay_local() {
        let mut map = sample();
        map.tracks[0].cover = "file:///etc/passwd".into();
        map.tracks[0].sources = vec!["file:///secret".into()];
        let safe = portable(map.clone()).unwrap();
        assert!(
            safe.tracks[0].cover.is_empty()
                && safe.tracks[0].sources.is_empty()
                && safe.tracks[0].preview.is_empty()
        );
        let json = serde_json::to_string(&selection(&map).unwrap()).unwrap();
        assert!(!json.contains("private"));
        let link = format!("https://sonexo.app/#g={}", URL_SAFE_NO_PAD.encode(&json));
        let loaded = fetch(&link, &[]).unwrap();
        assert_eq!(loaded.tracks.len(), 9);
        assert_eq!(loaded.scores[1], 86.5);
        assert_eq!(loaded.tracks[1].title, "Luz 1");
        map.orbit = true;
        assert!(selection(&map).is_err());
    }
    #[test]
    fn importing_a_known_inferred_pair_cannot_restore_a_store_only_star() {
        let songs = crate::catalog::load();
        let mut map = sample();
        map.tracks = ["End of Beginning", "Earrings"]
            .map(|name| songs.iter().find(|t| t.title == name).unwrap().clone())
            .to_vec();
        map.scores = vec![100., 95.08];
        map.weights = affinity::PRESETS[0];
        map.evidence = vec![Evidence {
            origin: false,
            linked: true,
            star: true,
            criteria: [true, true, false, false, true, false, false, false],
        }];
        assert!(!map.edge(1).star);
        map.evidence[0].criteria[2] = true;
        assert!(map.edge(1).star);
    }

    #[test]
    fn selection_does_not_invent_or_duplicate_musical_evidence() {
        let mut wire = selection(&sample()).unwrap();
        for edge in &mut wire.1 {
            edge.3 = true;
            edge.4 = vec!["genre".into(), "tempo".into()];
            edge.5 = true;
        }
        wire.1[0].1 = 240;
        wire.1[1].4 = vec!["genre".into(), "genre".into(), "era".into()];
        wire.1[2].2 = true;
        wire.1[3].5 = false;
        wire.1[4].3 = false;
        let map = from_selection(wire, &[]).unwrap();
        assert!((1..=5).all(|i| !map.edge(i).star));
        assert!(map.edge(6).star);
        let data = serde_json::to_vec(&map).unwrap();
        let recovered: Map = serde_json::from_slice(&data).unwrap();
        let edges = selection(&recovered).unwrap().1;
        assert!(edges[2].2 && !edges[2].3 && !edges[3].5 && edges[5].3);
        let mut broken = recovered;
        broken.evidence.pop();
        assert!(validate(&broken).is_err());
    }

    #[test]
    fn portable_file_roundtrip_preserves_order_and_weights() {
        let map = sample();
        let path =
            std::env::temp_dir().join(format!("sonexo-{}-roundtrip.json", std::process::id()));
        save(&path, &map).unwrap();
        let loaded = load(&path).unwrap();
        fs::remove_file(path).unwrap();
        assert_eq!(loaded.weights, map.weights);
        assert_eq!(loaded.scores, map.scores);
        assert_eq!(loaded.tracks[9].title, map.tracks[9].title);
        assert!(loaded.tracks.iter().all(|t| t.preview.is_empty()));
    }

    #[test]
    fn official_seed_tuple_needs_known_song() {
        let catalog = crate::catalog::load();
        let json = br#"[["1440838039","Let It Happen"],[]]"#;
        let link = format!("https://www.sonexo.app/#g={}", URL_SAFE_NO_PAD.encode(json));
        assert!(fetch(&link, &[]).is_err());
        let loaded = fetch(&link, &catalog).unwrap();
        assert_eq!(
            fetch(&link[link.find('#').unwrap()..], &catalog)
                .unwrap()
                .tracks
                .len(),
            1
        );
        assert_eq!(loaded.tracks[0].artist, "Tame Impala");
    }

    #[test]
    fn rejects_unsafe_or_unbounded_data() {
        let mut map = sample();
        map.scores[2] = f64::NAN;
        assert!(validate(&map).is_err());
        assert!(fetch("https://sonexo.app.local/gABCDEFGHIJKL", &[]).is_err());
        assert!(!apple_art("is9.mzstatic.com/image/thumb/../test.jpg"));
        assert!(apple_art("is1-ssl.mzstatic.com/image/thumb/pic.jpg"));
        assert!(read_limited(&b"abcd"[..], 3).is_err());
    }
}
