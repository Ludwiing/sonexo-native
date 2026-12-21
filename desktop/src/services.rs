//! Blocking providers. The desktop coordinator owns workers and discards stale results.
//! A provider response is metadata, never a command to execute or a playback credential.
use crate::model::Track;
use reqwest::blocking::{Client, RequestBuilder};
use serde_json::Value;
use std::{
    collections::{HashSet, VecDeque},
    io::{Cursor, Read},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};
use url::Url;

mod discovery;
pub(crate) mod limits;
pub(crate) mod waittime;
#[cfg(test)]
pub(crate) use limits::limited_error;
#[cfg(test)]
pub(crate) use limits::terminal_error;
pub(crate) use limits::{
    is_limited, limit_message, limit_provider, limit_seconds, preview_message, preview_terminal,
};
mod previews;
pub use previews::preview;
#[cfg(test)]
use previews::resolve_preview;
mod genres;
pub use genres::directory;
mod credited;
mod lists;
mod transfer;
pub use discovery::{chart, related};
pub(crate) use lists::replacement_videos;
pub use lists::{local_video, playlist, video_id, youtube, youtube_candidates, youtube_music};
pub use transfer::{spotify_id, transfer};

type Response<T> = Result<T, String>;
const MIB: u64 = 1024 * 1024;

fn client() -> Response<&'static Client> {
    static HTTP: OnceLock<Response<Client>> = OnceLock::new();
    HTTP.get_or_init(|| {
        Client::builder()
            .user_agent(concat!(
                "Sonexo-Native/",
                env!("CARGO_PKG_VERSION"),
                " (https://github.com/sr3m/sonexo)"
            ))
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(16))
            .build()
            .map_err(|_| "No se pudo iniciar HTTPS".to_owned())
    })
    .as_ref()
    .map_err(Clone::clone)
}

fn read(req: RequestBuilder, limit: u64) -> Response<Vec<u8>> {
    // Unlike reqwest's default Display, these errors never include a query or auth token.
    let (client, request) = req.build_split();
    let request = request.map_err(|_| "Solicitud inválida")?;
    limits::before(request.url())?;
    let response = client.execute(request).map_err(|e| {
        if e.is_timeout() {
            "Tiempo de espera agotado"
        } else {
            "No se pudo contactar al proveedor"
        }
    })?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let h = response.headers();
        return Err(match limits::gate(response.url()) {
            Some(g) => g.pause(h),
            None => limits::limited_error(
                "Servicio",
                waittime::seconds(h, std::time::SystemTime::now()),
            ),
        });
    }
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let mut bytes = Vec::new();
    response
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Respuesta incompleta")?;
    if bytes.len() as u64 > limit {
        return Err("Respuesta demasiado grande".into());
    }
    Ok(bytes)
}

fn json(req: RequestBuilder) -> Response<Value> {
    let bytes = read(req.header("Accept", "application/json"), 4 * MIB)?;
    serde_json::from_slice(&bytes).map_err(|_| "El proveedor no devolvió JSON".into())
}

pub(crate) fn get(endpoint: &str, query: &[(&str, &str)]) -> Response<Value> {
    json(client()?.get(endpoint).query(query))
}

fn string(row: &Value, key: &str) -> String {
    row[key]
        .as_str()
        .unwrap_or("")
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(512)
        .collect()
}
fn rows(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn clean(v: &str) -> String {
    v.nfkd()
        .filter(|&c| !is_combining_mark(c))
        .flat_map(char::to_lowercase)
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}
fn key(t: &Track) -> (String, String) {
    (clean(&t.artist), clean(&t.title))
}
fn numeric(s: &str) -> bool {
    !s.is_empty() && s.len() <= 15 && !s.starts_with('0') && s.bytes().all(|b| b.is_ascii_digit())
}
fn safe_https(u: &Url) -> bool {
    u.scheme() == "https" && u.port().is_none() && u.username().is_empty() && u.password().is_none()
}
fn provider_id(value: &Value) -> Option<String> {
    let id = match value {
        Value::String(s) => s.clone(),
        _ => value.as_u64()?.to_string(),
    };
    numeric(&id).then_some(id)
}

fn apple_preview(s: &str) -> bool {
    if s.len() > 2048 || s.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    let Ok(u) = Url::parse(s) else { return false };
    let host = u.host_str().unwrap_or("");
    safe_https(&u)
        && [".itunes.apple.com", ".itunes.com", ".mzstatic.com"]
            .iter()
            .any(|s| host.ends_with(s))
        && [".m4a", ".aac", ".mp3"]
            .iter()
            .any(|s| u.path().to_lowercase().ends_with(s))
}

// Constrain downloaded art to the suppliers used by the bundled catalog and adapters.
// A pasted URL must never make the desktop app fetch from the user's local network.
fn artwork(u: &Url) -> bool {
    let host = u.host_str().unwrap_or("");
    safe_https(u)
        && (host.ends_with(".mzstatic.com")
            || host.ends_with(".archive.org")
            || matches!(
                host,
                "residentvinyl.com"
                    | "static.standard.co.uk"
                    | "store.arcticmonkeys.com"
                    | "upload.wikimedia.org"
                    | "media1.jpc.de"
                    | "umusicstore.com.ar"
                    | "arc-anglerfish-arc2-prod-bostonglobe.s3.amazonaws.com"
                    | "i0.wp.com"
                    | "m.media-amazon.com"
                    | "shop.rockhall.com"
                    | "1.bp.blogspot.com"
                    | "www.dinealonestore.com"
                    | "media.pitchfork.com"
                    | "cdn.craft.cloud"
                    | "cdn.shoplightspeed.com"
                    | "static.independentespanol.com"
                    | "lastfm.freetls.fastly.net"
                    | "static.independent.co.uk"
                    | "cdn.coveratlas.com"
                    | "www.sdpnoticias.com"
                    | "eu.tameimpala.com"
                    | "gfx67.decks.de"
                    | "imagescdn.juno.co.uk"
                    | "resoluterecords.ca"
                    | "coverartarchive.org"
                    | "i.scdn.co"
                    | "storage.highresaudio.com"
                    | "cdn.shopify.com"
                    | "i.ytimg.com"
                    | "archive.org"
            ))
}

pub fn cover(url: &str) -> Response<image::RgbaImage> {
    let mut url = Url::parse(url).map_err(|_| "URL de portada no válida")?;
    for _ in 0..4 {
        if !artwork(&url) {
            return Err("Origen de portada no válido".into());
        }
        let response = client()?
            .get(url.clone())
            .send()
            .map_err(|_| "No se pudo cargar la portada")?;
        if response.status().is_redirection() {
            let location = response
                .headers()
                .get("Location")
                .and_then(|h| h.to_str().ok())
                .ok_or("Redirección inválida")?;
            url = url.join(location).map_err(|_| "Redirección inválida")?;
            continue;
        }
        if !response.status().is_success() {
            return Err(format!("Portada · HTTP {}", response.status()));
        }
        let mut bytes = Vec::new();
        response
            .take(8 * MIB + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "Portada incompleta")?;
        if bytes.len() as u64 > 8 * MIB {
            return Err("Portada demasiado grande".into());
        }
        let mut reader = image::ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|_| "Formato no válido")?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(4096);
        limits.max_image_height = Some(4096);
        limits.max_alloc = Some(72 * MIB);
        reader.limits(limits);
        let picture = reader.decode().map_err(|_| "Portada no disponible")?;
        return Ok(picture.thumbnail(512, 512).to_rgba8());
    }
    Err("Demasiadas redirecciones".into())
}

fn aliases(label: &str) -> Vec<String> {
    let norm = clean(label);
    let styles = &[
        ("bachata", "bachata,guitarras,tropical,romántico"),
        ("merengue|salsa|tropical|caribe", "tropical,percusión"),
        (
            "reggaeton|regueton|urbano|latin urban",
            "reguetón,urbano,pop latino",
        ),
        (
            "rock latino|latin rock|rock en espanol|rock y alternativo|rock en tu idioma",
            "rock latino,rock alternativo,guitarras",
        ),
        ("pop latino|latin pop|pop in spanish|pop en espanol", "pop"),
        ("latino|latin|espanol|mexican", ""),
        (
            "metal|deathcore|djent|post hardcore",
            "metal,guitarras,distorsión",
        ),
        (
            "indie|alternative|alternativa",
            "rock alternativo,indie rock,indie pop,guitarras",
        ),
        (
            "singer|songwriter|cantautor|country|folk",
            "acústico,guitarras,piano",
        ),
        ("rock|punk|blues", "rock alternativo,guitarras,indie rock"),
        (
            "dance|electronic|house|techno|trance",
            "electrónica,sintetizadores,dance pop",
        ),
        ("r b|soul|funk", "r&b,funk,bajo"),
        ("hip hop|rap|trap", "hip hop,urbano,bajo"),
        ("classical|piano|jazz|instrumental", "piano,acústico"),
        ("pop", "pop,synth pop,dance pop"),
    ];
    let tags = if norm
        .split_whitespace()
        .any(|s| matches!(s, "christmas" | "holiday" | "navidad"))
    {
        "navidad,música navideña"
    } else {
        styles
            .iter()
            .find(|(tokens, _)| tokens.split('|').any(|s| norm.contains(s)))
            .map(|p| p.1)
            .unwrap_or("")
    };
    let mut values = Vec::new();
    for text in std::iter::once(label).chain(tags.split(',')) {
        if !text.is_empty() && !values.iter().any(|t: &String| t.eq_ignore_ascii_case(text)) {
            values.push(text.to_owned())
        }
    }
    values
}

pub(crate) fn parse_song(row: &Value) -> Option<Track> {
    if row["kind"] != "song" {
        return None;
    }
    let title = string(row, "trackName");
    let artist = string(row, "artistName");
    let album = string(row, "collectionName");
    let apple = provider_id(&row["trackId"])?;
    let album_id = provider_id(&row["collectionId"])?;
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    // Signed media URLs can be longer than the display-text cap. Never
    // truncate the URL, including its query string, before validation.
    let preview = row["previewUrl"].as_str().unwrap_or("");
    let cover = string(row, "artworkUrl100").replace("100x100bb", "400x400bb");
    let year = string(row, "releaseDate")
        .get(..4)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let genre = string(row, "primaryGenreName");
    let tags: Vec<String> = aliases(&genre)
        .into_iter()
        .filter(|s| s != &genre)
        .collect();
    let genres = if genre.is_empty() {
        vec![]
    } else {
        vec![genre]
    };
    let album_artist = string(row, "collectionArtistName");
    let album_artist = if album_artist.is_empty() {
        artist.clone()
    } else {
        album_artist
    };
    Some(Track {
        id: format!("itunes:{apple}"),
        external: true,
        inferred: !tags.is_empty(),
        album_artist,
        title,
        artist,
        album,
        year,
        number: row["trackNumber"]
            .as_u64()
            .and_then(|n| n.try_into().ok())
            .unwrap_or(0),
        duration: (row["trackTimeMillis"].as_u64().unwrap_or(0) / 1000).min(86400) as u32,
        preview: if apple_preview(preview) {
            preview.to_string()
        } else {
            String::new()
        },
        cover: if Url::parse(&cover).is_ok_and(|u| artwork(&u)) {
            cover
        } else {
            String::new()
        },
        tags,
        album_genres: genres.clone(),
        genres,
        sources: vec![format!(
            "https://music.apple.com/us/album/{album_id}?i={apple}"
        )],
        apple,
        album_id,
        ..Default::default()
    })
}

fn lookup_albums(query: &str) -> Response<Vec<Track>> {
    // Keep one actual playable song per album, including albums whose title
    // doesn't match the title of any individual track.
    let data = get(
        "https://itunes.apple.com/search",
        &[
            ("term", query),
            ("entity", "album"),
            ("limit", "20"),
            ("country", "US"),
        ],
    )?;
    let ids = rows(&data["results"])
        .iter()
        .filter_map(|row| provider_id(&row["collectionId"]))
        .take(20)
        .collect::<Vec<_>>();
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let data = get(
        "https://itunes.apple.com/lookup",
        &[
            ("id", &ids.join(",")),
            ("entity", "song"),
            ("limit", "1"),
            ("country", "US"),
        ],
    )?;
    let mut songs = rows(&data["results"])
        .iter()
        .filter_map(parse_song)
        .filter(|t| ids.contains(&t.album_id))
        .collect::<Vec<_>>();
    songs.sort_by_key(|t| ids.iter().position(|id| *id == t.album_id));
    Ok(songs)
}

// Cache successful metadata only. One in-flight request is shared by
// navigation, the player, prefetch and the local orbit importer.
type Flight = Arc<OnceLock<(Instant, Response<Vec<Track>>)>>;
#[derive(Default)]
struct Lookups(Mutex<VecDeque<(String, Flight)>>);
impl Lookups {
    fn query(
        &self,
        key: String,
        run: impl FnOnce() -> Response<Vec<Track>>,
    ) -> Response<Vec<Track>> {
        let flight = {
            let mut entries = self.0.lock().unwrap_or_else(|e| e.into_inner());
            entries.retain(|(_, f)| {
                f.get().is_none_or(|(time, result)| match result {
                    Ok(v) => {
                        time.elapsed() < Duration::from_secs(if v.is_empty() { 45 } else { 900 })
                    }
                    Err(_) => false,
                })
            });
            if let Some((_, v)) = entries.iter().find(|(k, _)| k == &key) {
                v.clone()
            } else {
                if entries.len() >= 64 {
                    if let Some(i) = entries.iter().position(|(_, v)| v.get().is_some()) {
                        entries.remove(i);
                    } else {
                        return Err(limits::limited_error("iTunes", 3));
                    }
                }
                let v = Flight::default();
                entries.push_back((key, v.clone()));
                v
            }
        };
        flight
            .get_or_init(|| {
                let data = run();
                (Instant::now(), data)
            })
            .1
            .clone()
    }
}

static LOOKUPS: OnceLock<Lookups> = OnceLock::new();
fn store() -> &'static Lookups {
    LOOKUPS.get_or_init(Lookups::default)
}

fn lookup_key(field: &str, value: &str, limit: &str) -> String {
    format!("{field}/{limit}/{}", value.trim().to_lowercase())
}

fn catalog_rows(data: &Value, field: &str, value: &str) -> Response<Vec<Track>> {
    let items = data["results"].as_array().ok_or("Catálogo no válido")?;
    let mut tracks: Vec<_> = items
        .iter()
        .take(250)
        .filter_map(|row| {
            let song = parse_song(row)?;
            match field {
                "track" if song.apple != value => return None,
                "id" if song.album_id != value && song.apple != value => return None,
                _ => {}
            }
            Some((row["discNumber"].as_u64().unwrap_or(1), song))
        })
        .collect();
    // Track numbers restart on every disc. The library has one sequence
    // per release, so flatten only multi-disc lookups, never search results.
    if field == "id" {
        tracks.sort_by_key(|(disc, track)| (*disc, track.number));
        if tracks.iter().any(|(disc, _)| *disc > 1) {
            for (i, (_, track)) in tracks.iter_mut().enumerate() {
                track.number = (i + 1) as u16;
            }
        }
    }
    Ok(tracks.into_iter().map(|(_, t)| t).collect())
}

fn apple_query(field: &str, value: &str, limit: &str) -> Response<Vec<Track>> {
    store().query(lookup_key(field, value, limit), || {
        let data = match field {
            "album" => return lookup_albums(value),
            // A song ID is not an album request. Keep this small and avoid
            // server-side filtering by collectionId on /api/search?id=...
            "track" => get(
                "https://itunes.apple.com/lookup",
                &[("id", value), ("country", "US")],
            )?,
            "id" => get(
                "https://itunes.apple.com/lookup",
                &[
                    ("id", value),
                    ("entity", "song"),
                    ("limit", limit),
                    ("country", "US"),
                ],
            )?,
            "term" => get(
                "https://itunes.apple.com/search",
                &[
                    ("term", value),
                    ("entity", "song"),
                    ("limit", limit),
                    ("country", "US"),
                ],
            )?,
            _ => return Err("Consulta no válida".into()),
        };
        catalog_rows(&data, field, value)
    })
}

// Only catalog callers use /api/search. Playback has a dedicated fallback,
// called at most once after trying Apple directly. No relay after an Apple 429.
pub(crate) fn itunes(field: &str, value: &str, limit: &str) -> Response<Vec<Track>> {
    apple_query(field, value, limit).or_else(|e| {
        if is_limited(&e)
            || !matches!(field, "id" | "term")
            || (field == "term" && value.chars().count() > 140)
        {
            return Err(e);
        }
        store().query(format!("relay/{}", lookup_key(field, value, limit)), || {
            let data = get("https://www.sonexo.app/api/search", &[(field, value)])?;
            catalog_rows(&data, field, value)
        })
    })
}

pub fn search(query: &str) -> Response<Vec<Track>> {
    let query = query.trim();
    if !(2..=220).contains(&query.chars().count()) {
        return Err("Escribe entre 2 y 220 caracteres".into());
    }
    song_results(query, itunes("term", query, "40"), |terms| {
        store().query(lookup_key("musicbrainz", terms, "18"), || {
            discovery::musicbrainz(terms)
        })
    })
}

fn song_results(
    query: &str,
    apple: Response<Vec<Track>>,
    fallback: impl FnOnce(&str) -> Response<Vec<Track>>,
) -> Response<Vec<Track>> {
    // A nonempty Apple response can match just the title, not the artist.
    // Keep these suggestions available for an explicit click, but consult
    // MusicBrainz when none match the complete query (web search.js).
    let mut result = apple.unwrap_or_default();
    if !result
        .iter()
        .any(|t| crate::catalog::search_score(t, query, false) > 0.)
    {
        let terms = crate::catalog::provider_query(query);
        if !terms.is_empty() {
            match fallback(&terms) {
                Ok(more) => result.extend(more),
                Err(e) if result.is_empty() => return Err(e),
                Err(_) => {}
            }
        }
    }
    let mut seen = HashSet::new();
    result.retain(|t| seen.insert(key(t)));
    Ok(result)
}

pub fn search_albums(query: &str) -> Response<Vec<Track>> {
    let query = query.trim();
    if !(2..=220).contains(&query.chars().count()) {
        return Err("Escribe entre 2 y 220 caracteres".into());
    }
    let mut seen = HashSet::new();
    let mut result = match itunes("album", query, "20") {
        Ok(tracks) if !tracks.is_empty() => tracks,
        _ => search(query)?,
    };
    result
        .retain(|t| !t.album.is_empty() && seen.insert((clean(&t.album_artist), clean(&t.album))));
    result.truncate(20);
    Ok(result)
}

pub fn album(track: &Track) -> Response<Vec<Track>> {
    if discovery::is_uuid(&track.album_id) {
        return discovery::mb_album(track);
    }
    let id = if numeric(&track.album_id) {
        track.album_id.clone()
    } else {
        itunes("term", &format!("{} {}", track.album, track.artist), "40")?
            .into_iter()
            .find(|t| {
                clean(&t.artist) == clean(&track.artist) && clean(&t.album) == clean(&track.album)
            })
            .map(|t| t.album_id)
            .ok_or("Álbum no localizado")?
    };
    let result = itunes("id", &id, "200")?;
    if result.is_empty() {
        return Err("Álbum sin canciones disponibles".into());
    }
    Ok(result)
}

fn lyric_album(name: &str) -> String {
    let lower = name.trim_end().to_ascii_lowercase();
    let base = [" - ", " – ", " — "].iter().find_map(|sep| {
        let (base, suffix) = lower.rsplit_once(sep)?;
        matches!(suffix, "single" | "ep").then_some(base)
    });
    clean(base.unwrap_or(&lower))
}

// The first LRCLIB result can be from a different edition, cover or artist.
// Mirror api/lyrics.js, preserving the native player's timed lines.
fn select_lyrics(track: &Track, results: &[Value]) -> Option<crate::lyrics::Lyrics> {
    let identity = crate::catalog::song_identity(&track.title, &track.artist);
    if identity.0.is_empty() || identity.1.is_empty() {
        return None;
    }
    let release = lyric_album(&track.album);
    let mut best = None;
    let mut score = None;
    for row in results.iter().take(20) {
        if !matches!(row["id"].as_u64(), Some(1..=9_007_199_254_740_991))
            || crate::catalog::song_identity(&string(row, "trackName"), &string(row, "artistName"))
                != identity
        {
            continue;
        }
        let album = lyric_album(&string(row, "albumName"));
        let exact = !release.is_empty() && album == release;
        let label = format!(" {album} ");
        if !exact
            && (album.split_whitespace().any(|word| {
                matches!(
                    word,
                    "live"
                        | "unplugged"
                        | "karaoke"
                        | "acoustic"
                        | "acustico"
                        | "acustica"
                        | "remix"
                        | "remixes"
                        | "instrumental"
                        | "demo"
                        | "tribute"
                        | "cover"
                )
            }) || [" en vivo ", " en directo "]
                .iter()
                .any(|tag| label.contains(tag)))
        {
            continue;
        }
        let Ok(lyrics) = decode_lyrics(row) else {
            continue;
        };
        let rank = (exact, !lyrics.instrumental, !lyrics.lines.is_empty());
        if score.is_none_or(|prev| rank > prev) {
            best = Some(lyrics);
            score = Some(rank);
        }
    }
    best
}

pub fn lyrics(track: &Track) -> Response<crate::lyrics::Lyrics> {
    let title = crate::catalog::featured(&track.title).0;
    match get(
        "https://lrclib.net/api/search",
        &[("artist_name", &track.artist), ("track_name", title)],
    ) {
        Ok(data) => {
            if let Some(lyrics) = select_lyrics(track, rows(&data)) {
                return Ok(lyrics);
            }
        }
        Err(e) if is_limited(&e) => return Err(e),
        Err(_) => {}
    }
    let data = get(
        "https://www.sonexo.app/api/lyrics",
        &[
            ("artist", &track.artist),
            ("title", &track.title),
            ("album", &track.album),
        ],
    )?;
    decode_lyrics(&data)
}

fn decode_lyrics(data: &Value) -> Response<crate::lyrics::Lyrics> {
    let source = data["id"]
        .as_u64()
        .map(|id| format!("https://lrclib.net/api/get/{id}"));
    if data["instrumental"] == true {
        return Ok(crate::lyrics::Lyrics {
            text: "Instrumental".into(),
            instrumental: true,
            source,
            ..Default::default()
        });
    }
    let bounded = |s: &&str| s.encode_utf16().take(64_001).count() <= 64_000;
    let text = data["plainLyrics"]
        .as_str()
        .or(data["lyrics"].as_str())
        .filter(bounded)
        .unwrap_or("")
        .trim();
    let mut lines = data["syncedLyrics"]
        .as_str()
        .filter(bounded)
        .map(crate::lyrics::parse_lrc)
        .unwrap_or_default();
    // Enhanced LRC embeds extra per-word timestamps in angle brackets.
    for line in &mut lines {
        if !line.text.contains('<') {
            continue;
        }
        let mut text = String::new();
        let mut remainder = line.text.as_str();
        while let Some((left, rest)) = remainder.split_once('<') {
            text.push_str(left);
            if let Some((stamp, right)) = rest.split_once('>') {
                if stamp.contains(':')
                    && stamp
                        .bytes()
                        .all(|b| b.is_ascii_digit() || b == b'.' || b == b':')
                {
                    remainder = right;
                    continue;
                }
            }
            text.push('<');
            remainder = rest;
        }
        text.push_str(remainder);
        line.text = text.trim().into();
    }
    let text = if text.is_empty() {
        let mut verses = lines
            .iter()
            .map(|line| line.text.as_str())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>();
        verses.dedup();
        verses.join("\n")
    } else {
        text.to_owned()
    };
    if text.is_empty() || text.len() > 120000 {
        return Err("Letra no disponible".into());
    }
    Ok(crate::lyrics::Lyrics {
        text,
        lines,
        instrumental: false,
        source,
    })
}

/// The 22-character song ID from an open.spotify.com/track link (with or
/// without a locale segment) or a spotify:track URI. Albums, playlists and
/// other hosts are rejected.
pub fn spotify_track(input: &str) -> Option<String> {
    let s = input.trim();
    let valid = |id: &str| id.len() == 22 && id.bytes().all(|b| b.is_ascii_alphanumeric());
    if let Some(id) = s.strip_prefix("spotify:track:") {
        return valid(id).then(|| id.to_owned());
    }
    let url = Url::parse(s).ok()?;
    if url.scheme() != "https" || url.host_str() != Some("open.spotify.com") {
        return None;
    }
    let mut parts = url.path_segments()?.filter(|p| !p.is_empty());
    let mut first = parts.next()?;
    if first.starts_with("intl-") {
        first = parts.next()?;
    }
    let id = parts.next()?;
    (first == "track" && parts.next().is_none() && valid(id)).then(|| id.to_owned())
}

#[test]
fn spotify_song_links_resolve_to_their_id() {
    let id = "4uLU6hMCjMI75M1A2tKUQC";
    for link in [
        format!("https://open.spotify.com/track/{id}"),
        format!("https://open.spotify.com/track/{id}?si=abc123"),
        format!("https://open.spotify.com/intl-es/track/{id}"),
        format!("spotify:track:{id}"),
        format!("  https://open.spotify.com/track/{id}/  "),
    ] {
        assert_eq!(spotify_track(&link).as_deref(), Some(id), "{link}");
    }
    for link in [
        format!("https://open.spotify.com/album/{id}"),
        format!("http://open.spotify.com/track/{id}"),
        format!("https://open.spotify.com.evil.example/track/{id}"),
        "https://open.spotify.com/track/short".to_owned(),
        format!("spotify:playlist:{id}"),
        "Get Lucky Daft Punk".to_owned(),
    ] {
        assert!(spotify_track(&link).is_none(), "{link}");
    }
}

pub fn link(track: &Track, provider: &str) -> String {
    let query = format!("{} {}", track.artist, track.title);
    let mut target = match provider {
        "spotify" => {
            if track.spotify.len() == 22 && track.spotify.bytes().all(|c| c.is_ascii_alphanumeric())
            {
                return format!("https://open.spotify.com/track/{}", track.spotify);
            }
            let mut u = Url::parse("https://open.spotify.com/search/").unwrap();
            u.path_segments_mut().unwrap().pop_if_empty().push(&query);
            return u.to_string();
        }
        "apple" => {
            if numeric(&track.apple) {
                return format!("https://music.apple.com/us/song/{}", track.apple);
            }
            "https://music.apple.com/us/search"
        }
        "ytmusic" => "https://music.youtube.com",
        "soundcloud" => "https://soundcloud.com/search/sounds",
        _ => "https://www.youtube.com",
    }
    .to_owned();
    let param = match provider {
        "apple" => "term",
        "soundcloud" => "q",
        _ => {
            if let Some(id) = video_id(&track.youtube) {
                return format!("{target}/watch?v={id}");
            }
            if provider == "ytmusic" {
                target.push_str("/search");
                "q"
            } else {
                target.push_str("/results");
                "search_query"
            }
        }
    };
    let mut url = Url::parse(&target).unwrap();
    url.query_pairs_mut().append_pair(param, &query);
    url.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn external_urls_are_not_arbitrary_network_destinations() {
        for s in [
            "https://localhost/x",
            "https://is1-ssl.mzstatic.com.evil.example/x",
            "http://is1-ssl.mzstatic.com/example.jpg",
            "https://a:b@i.scdn.co/a.jpg",
            "https://is1-ssl.mzstatic.com:9000/p.jpg",
            "file:///etc/hosts",
        ] {
            assert!(!artwork(&Url::parse(s).unwrap()));
            assert!(!apple_preview(s));
        }
        assert!(apple_preview("https://audio-ssl.itunes.apple.com/a.m4a"));
        assert!(!apple_preview(
            "https://audio-ssl.itunes.apple.com/server?path=/a.m4a"
        ));
        assert!(!apple_preview(
            "https://audio-ssl.itunes.apple.com.example.com/a.m4a"
        ));
    }
    #[test]
    fn upstream_genre_aliases_use_holiday_word_boundaries() {
        assert!(aliases("Rock en tu idioma").contains(&"rock latino".into()));
        assert!(aliases("Holiday Pop").contains(&"navidad".into()));
        assert!(!aliases("Postholiday Rock").contains(&"navidad".into()));
        assert_eq!(aliases("Latino"), ["Latino"]);
    }

    #[test]
    fn matching_only_the_title_must_not_block_the_second_catalog() {
        let wrong = Track {
            title: "Cobalto".into(),
            artist: "Otra banda".into(),
            ..Default::default()
        };
        let right = Track {
            artist: "Siroco".into(),
            ..wrong.clone()
        };
        let query = "Cobalto de Siroco";
        let tracks = song_results(query, Ok(vec![wrong.clone()]), |terms| {
            assert_eq!(terms, "cobalto siroco");
            Ok(vec![right.clone(), wrong])
        })
        .unwrap();
        assert_eq!(tracks.len(), 2);
        let matches = crate::catalog::ranked_search(&tracks, query, false, &[0, 1]);
        assert_eq!(matches, [1, 0]);
        assert_eq!(crate::catalog::search_score(&tracks[0], query, false), 0.);
        assert_eq!(
            song_results(query, Ok(vec![right.clone()]), |_| panic!(
                "unexpected fallback"
            ))
            .unwrap(),
            [right]
        );
    }

    #[test]
    fn apple_disc_numbers_are_flattened_only_for_album_lookups() {
        let song = |id, disc, number| {
            serde_json::json!({
                "kind":"song", "trackId":id, "trackName":"Tema", "artistName":"Banda",
                "collectionId":100, "discNumber":disc,"trackNumber":number
            })
        };
        let data = serde_json::json!({"results":[song(3,2,1),song(2,1,2),song(1,1,1)]});
        let ordered = catalog_rows(&data, "id", "100").unwrap();
        assert_eq!(
            ordered
                .iter()
                .map(|t| (t.apple.as_str(), t.number))
                .collect::<Vec<_>>(),
            [("1", 1), ("2", 2), ("3", 3)]
        );
        assert_eq!(catalog_rows(&data, "term", "Tema").unwrap()[0].apple, "3");
    }

    #[test]
    fn lyrics_match_the_guest_and_the_album_without_losing_line_timing() {
        let track = Track {
            artist: "Siroco".into(),
            title: "Cóbáltó (feat. María)".into(),
            album: "Bruma - Single".into(),
            ..Default::default()
        };
        let song = |artist: &str, album: &str| {
            serde_json::json!({
                "id": 81, "artistName":artist, "trackName":"Cobalto", "albumName":album,
                "syncedLyrics":"[ar:Prueba]\n[00:01.22][00:03.45] Line A\n[01:10] <01:10.34>Line B"
            })
        };
        let mut rows = vec![
            song("Siroco", "Bruma"),
            song("Siroco & Maria", "Directo en vivo"),
            song("Otra banda", "Bruma"),
        ];
        let mut oversized = song("Siroco & Maria", "Bruma");
        oversized["plainLyrics"] = serde_json::json!("x".repeat(64_001));
        oversized["syncedLyrics"] = Value::Null;
        rows.push(oversized);
        assert!(select_lyrics(&track, &rows).is_none());
        let mut compilation = song("Siroco feat. María", "Recopilación");
        compilation["plainLyrics"] = serde_json::json!("Compilation");
        rows.extend([compilation, song("Siroco & Maria", "Bruma")]);
        let lyrics = select_lyrics(&track, &rows).unwrap();
        assert_eq!(lyrics.text, "Line A\nLine B");
        assert_eq!(lyrics.lines.len(), 3);
        assert_eq!(lyrics.lines[2].at, 70.);
        assert_eq!(lyrics.lines[2].text, "Line B");
    }

    #[test]
    fn metadata_does_not_invent_bpm_or_chords_and_preserves_the_edition() {
        let song = serde_json::json!({
            "kind":"song","trackId":42,"collectionId":100,"artistName":"Banda","collectionArtistName":"Varios",
            "trackName":"Tiempo","collectionName":"Uno","releaseDate":"2023-12-15","trackNumber":7,"trackTimeMillis":154800,
            "primaryGenreName":"Bachata","previewUrl":"https://audio-ssl.itunes.apple.com/a.m4a",
            "artworkUrl100":"https://is1-ssl.mzstatic.com/100x100bb.jpg"
        });
        let t = parse_song(&song).unwrap();
        assert!(t.external && t.inferred);
        assert_eq!(t.title, "Tiempo");
        assert_eq!(t.album_artist, "Varios");
        assert_eq!((t.year, t.duration, t.number), (2023, 154, 7));
        assert_eq!(t.bpm, 0.0);
        assert!(t.chords.is_empty());
        assert_eq!(t.genres, ["Bachata"]);
        assert!(t.tags.contains(&"guitarras".to_string()));
        assert!(t.cover.contains("400x400bb"));
        let mut live = t.clone();
        live.title.push_str(" (Live)");
        assert!(crate::enrich::preview_match(&live, std::slice::from_ref(&t)).is_none());
        assert_eq!(
            crate::enrich::preview_match(&t, &[live, t.clone()]),
            Some(t.preview)
        );
    }
    #[test]
    fn link_encodes_queries_and_rejects_unknown_video_urls() {
        let t = Track {
            title: "A&B / C".into(),
            artist: "Björk".into(),
            youtube: "https://127.0.0.1".into(),
            ..Default::default()
        };
        let u = Url::parse(&link(&t, "youtube")).unwrap();
        assert_eq!(u.host_str(), Some("www.youtube.com"));
        assert_eq!(u.query_pairs().next().unwrap().1, "Björk A&B / C");
        assert_eq!(u.query_pairs().count(), 1);
        assert_eq!(
            Url::parse(&link(&t, "spotify"))
                .unwrap()
                .path_segments()
                .unwrap()
                .count(),
            2
        );
    }

    #[test]
    fn identical_concurrent_lookups_share_a_request_and_empty_hits() {
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            Barrier,
        };
        let cache = Lookups::default();
        let calls = AtomicUsize::new(0);
        let barrier = Barrier::new(6);
        std::thread::scope(|scope| {
            for _ in 0..6 {
                scope.spawn(|| {
                    barrier.wait();
                    let rows = cache
                        .query("id/200/6839342661".to_string(), || {
                            calls.fetch_add(1, Ordering::SeqCst);
                            std::thread::sleep(Duration::from_millis(25));
                            Ok(vec![])
                        })
                        .unwrap();
                    assert!(rows.is_empty());
                });
            }
        });
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert!(cache
            .query("id/200/6839342661".to_string(), || panic!(
                "empty lookup repeated"
            ))
            .unwrap()
            .is_empty());
        assert!(cache
            .query("other".into(), || Err(limited_error("iTunes", 12)))
            .is_err());
        assert!(cache.query("other".into(), || Ok(vec![])).is_ok());
    }

    #[test]
    fn resenha_011_respects_429_and_keeps_the_album_for_retry() {
        let track = crate::catalog::load()
            .into_iter()
            .find(|s| s.title == "Resenha 011")
            .unwrap();
        let mut calls = 0;
        let err = resolve_preview(
            &track,
            |kind, id, _| {
                calls += 1;
                assert_eq!((kind, id), ("id", "6839342661"));
                Err(limited_error("iTunes", 23))
            },
            |_, _| panic!("429 must never fan out to another host"),
        )
        .unwrap_err();
        assert_eq!(calls, 1);
        assert_eq!(limit_seconds(&err), 23);
        let clip = "https://audio-ssl.itunes.apple.com/clip.m4a";
        let result = resolve_preview(
            &track,
            |_, _, _| {
                Ok(vec![Track {
                    preview: clip.into(),
                    ..track.clone()
                }])
            },
            |_, _| panic!("unexpected relay"),
        )
        .unwrap();
        assert_eq!(result, clip);
        let result = resolve_preview(
            &track,
            |_, _, _| Ok(vec![]),
            |url, query| {
                assert!(url.ends_with("/api/preview"));
                assert!(query.contains(&("appleId", "6839342661")));
                Err(limited_error("Sonexo", 36))
            },
        )
        .unwrap_err();
        assert_eq!(limit_seconds(&result), 36);
        let saved = Track {
            preview: clip.into(),
            ..track
        };
        assert_eq!(
            resolve_preview(
                &saved,
                |_, _, _| panic!("cached preview should not search"),
                |_, _| panic!("unexpected relay")
            )
            .unwrap(),
            clip
        );
    }
}
