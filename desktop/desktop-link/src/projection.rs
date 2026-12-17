//! Project the server's private profile row into the v1 music snapshot.
//! Preferences are user-supplied. Never serialize a profile, a saved album
//! object or an orbit record directly, even when its parent key is allowed.
use serde_json::{json, Value};
use unicode_normalization::UnicodeNormalization;

const INVALID: &str = "invalid_music";
const TOO_BIG: &str = "music_too_large";
const MAX_TRACKS: usize = 5_000;
const MAX_PLAYLISTS: usize = 256;
const MAX_BYTES: usize = 1024 * 1024;

type Checked<T> = Result<T, &'static str>;

fn list(value: Option<&Value>) -> Checked<&[Value]> {
    match value {
        None => Ok(&[]),
        Some(Value::Array(items)) => Ok(items),
        _ => Err(INVALID),
    }
}

fn label(value: &Value, max: usize) -> Checked<&str> {
    let s = value.as_str().ok_or(INVALID)?;
    if s.encode_utf16().count() > max
        || s.chars().any(char::is_control)
        || s.contains("://")
        || s.trim_start().starts_with("//")
        || ["data:", "javascript:", "file:"].iter().any(|scheme| {
            s.trim_start()
                .get(..scheme.len())
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case(scheme))
        })
    {
        return Err(INVALID);
    }
    Ok(s)
}

fn required(value: &Value, max: usize) -> Checked<&str> {
    label(value, max).and_then(|s| {
        if s.trim().is_empty() {
            Err(INVALID)
        } else {
            Ok(s)
        }
    })
}

// Same restricted, scheme-less artwork paths as galaxies.encodeTrack and
// the desktop PublicTrack decoder. No arbitrary hosts, query strings or URLs.
fn artwork(s: &str) -> bool {
    let Some((server, path)) = s
        .strip_prefix("is")
        .and_then(|s| s.split_once(".mzstatic.com/image/thumb/"))
    else {
        return false;
    };
    let suffix = server.trim_start_matches(|c: char| c.is_ascii_digit());
    s.len() <= 320
        && suffix.len() < server.len()
        && suffix.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
        && !path.is_empty()
        && !path.contains("..")
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._/%-".contains(&b))
}

// Only these two tuple shapes are transferable. Check every element,
// including all the nested genre labels, before copying a tuple.
fn track(value: &Value) -> Checked<Value> {
    let fields = value.as_array().ok_or(INVALID)?;
    match fields.as_slice() {
        [id, title] => {
            required(id, 120)?;
            required(title, 200)?;
        }
        [id, title, artist, album, year, art, store, genres] => {
            label(id, 120)?;
            required(title, 200)?;
            required(artist, 160)?;
            label(album, 180)?;
            let art = art.as_str().ok_or(INVALID)?;
            let genres = genres.as_array().ok_or(INVALID)?;
            if year.as_u64().ok_or(INVALID)? > 2200
                || store.as_u64().ok_or(INVALID)? > 9_007_199_254_740_991
                || (!art.is_empty() && !artwork(art))
                || genres.len() > 4
            {
                return Err(INVALID);
            }
            for genre in genres {
                label(genre, 60)?;
            }
        }
        _ => return Err(INVALID),
    }
    Ok(value.clone())
}

// Mirrors clean() used by the catalogue to key track-specific metadata.
fn clean(title: &str) -> String {
    title
        .to_lowercase()
        .nfd()
        .filter(|c| !matches!(c, '\u{300}'..='\u{36f}'))
        .collect::<String>()
        .split(|c: char| c < '\u{c0}' && !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_owned()
}

fn genres(extra: &Value, key: &str) -> Checked<Vec<String>> {
    let mut out = Vec::new();
    let tags = list(extra["trackGenres"].get(key))?;
    for tag in extra["storeGenres"].get(key).into_iter().chain(tags) {
        let genre = label(tag, 60)?.trim().to_lowercase();
        if !genre.is_empty() && !out.contains(&genre) {
            out.push(genre);
            if out.len() == 4 {
                break;
            }
        }
    }
    if out.is_empty() {
        if let Some(profile) = extra.get("profileGenres") {
            for tag in list(Some(profile))?.iter().take(4) {
                out.push(label(tag, 60)?.to_owned());
            }
        } else if let Some(genre) = extra.get("storeGenre") {
            let genre = label(genre, 60)?.trim().to_lowercase();
            if !genre.is_empty() {
                out.push(genre);
            }
        }
    }
    Ok(out)
}

// storage.pack stores {a,t,extra?}, where an empty t bookmarks an album.
// For external albums, send a representative track when one exists.
fn bookmark(item: &Value) -> Checked<(bool, Value)> {
    let id = required(&item["a"], 120)?;
    let mut title = item
        .get("t")
        .map(|s| label(s, 200))
        .transpose()?
        .unwrap_or("");
    let album = title.is_empty();
    let Some(extra) = item.get("extra") else {
        if !album {
            required(&item["t"], 200)?;
        }
        return Ok((album, json!([id, title])));
    };
    if !extra.is_object() || extra.get("id").is_some_and(|v| v != id) {
        return Err(INVALID);
    }
    if album {
        let Some(first) = list(extra.get("tracks"))?.first() else {
            return Ok((true, json!([id, ""])));
        };
        title = required(first, 200)?;
    }
    let key = clean(title);
    let artist = extra["artists"].get(&key).unwrap_or(&extra["artist"]);
    let artist = required(artist, 160)?;
    let name = label(&extra["title"], 180)?;
    let year = extra["releaseDates"][&key]
        .as_str()
        .and_then(|date| date.split('-').next())
        .filter(|y| y.len() == 4 && y.bytes().all(|b| b.is_ascii_digit()))
        .and_then(|year| year.parse::<u64>().ok())
        .filter(|year| *year != 0)
        .or_else(|| extra["year"].as_u64())
        .unwrap_or_default();
    let art = extra["cover"]
        .as_str()
        .and_then(|s| s.strip_prefix("https://"))
        .filter(|s| artwork(s))
        .unwrap_or("");
    let apple = extra["storeIds"][&key].as_u64().unwrap_or_default();
    let genres = genres(extra, &key)?;
    Ok((
        album,
        track(&json!([id, title, artist, name, year, art, apple, genres]))?,
    ))
}

fn counter(value: Option<&Value>) -> Checked<u32> {
    match value {
        None => Ok(0),
        Some(v) => v
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or(INVALID),
    }
}

pub fn project(profile: &Value) -> Result<Value, &'static str> {
    if !profile.is_object() || profile.get("preferences").is_some_and(|p| !p.is_object()) {
        return Err(INVALID);
    }
    let prefs = &profile["preferences"];
    let entries = list(profile.get("orbit"))?;
    let bookmarks = list(prefs.get("saved"))?;
    let lists = list(prefs.get("playlists"))?;
    let mut count = entries.len() + bookmarks.len();
    if count > MAX_TRACKS || lists.len() > MAX_PLAYLISTS {
        return Err(TOO_BIG);
    }

    let mut orbit = Vec::new();
    for row in entries {
        let track = track(&row["track"])?;
        let plays = counter(row.get("plays"))?;
        let searches = counter(row.get("searches"))?;
        let liked = row
            .get("liked")
            .unwrap_or(&Value::Bool(false))
            .as_bool()
            .ok_or(INVALID)?;
        orbit.push(json!({"track":track,"plays":plays,"searches":searches,"liked":liked}));
    }
    let mut saved = Vec::new();
    let mut albums = Vec::new();
    for item in bookmarks {
        let (album, tuple) = bookmark(item)?;
        if album {
            albums.push(tuple);
        } else {
            saved.push(tuple);
        }
    }
    let mut playlists = Vec::new();
    for playlist in lists {
        let title = required(&playlist["title"], 240)?;
        let tracks = playlist["tracks"].as_array().ok_or(INVALID)?;
        count += tracks.len();
        if count > MAX_TRACKS {
            return Err(TOO_BIG);
        }
        let tracks = tracks.iter().map(track).collect::<Checked<Vec<_>>>()?;
        playlists.push(json!({"title":title, "tracks":tracks}));
    }
    let music =
        json!({"version":1, "orbit":orbit, "saved":saved, "albums":albums, "playlists":playlists});
    if serde_json::to_vec(&music).map_err(|_| INVALID)?.len() > MAX_BYTES {
        return Err(TOO_BIG);
    }
    Ok(music)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_and_partial_profiles_are_safe() {
        let empty = json!({"version":1,"orbit":[],"saved":[],"albums":[],"playlists":[]});
        assert_eq!(project(&json!({})), Ok(empty.clone()));
        assert_eq!(project(&json!({"orbit":[],"preferences":{}})), Ok(empty));
        assert_eq!(project(&json!({"preferences":[]})), Err(INVALID));
    }

    #[test]
    fn exports_only_music_from_the_private_row() {
        let compact = json!(["seed", "Tema"]);
        let full = json!(["123", "Otro", "Artista", "Álbum", 1999, "", 54, ["pop"]]);
        let profile = json!({
            "name":"private", "googleLink":"private", "salt":"private", "verifier":"private",
            "sessions":[{"cookie":"private"}],"batchKey":"private","spotify":{"token":"private"},
            "orbit":[{"track":compact,"key":"private","plays":3,"searches":2,"liked":true},
                     {"track":full, "key":"private","batchKey":"private"}],
            "preferences":{
                "saved":[{"a":"seed","t":"Tema","key":"private"},{"a":"album","t":""}],
                "playlists":[{"title":"Lista","id":"private","tracks":[full,compact]}],
                "galaxies":[{"key":"private"}],"youtubeVideos":["private"]
            }
        });
        assert_eq!(
            project(&profile),
            Ok(json!({
                "version":1,
                "orbit":[{"track":compact,"plays":3,"searches":2,"liked":true},
                         {"track":full,"plays":0,"searches":0,"liked":false}],
                "saved":[compact], "albums":[["album",""]],
                "playlists":[{"title":"Lista","tracks":[full,compact]}]
            }))
        );
    }

    #[test]
    fn packed_albums_use_the_first_song_and_its_specific_metadata() {
        let art = "is1-ssl.mzstatic.com/image/thumb/Music/a-b/c.jpg";
        let profile = json!({"preferences":{"saved":[
            {"a":"123", "t":"", "extra":{
                "id":"123", "title":"Disco", "year":2026, "artist":"Varios",
                "tracks":["¿Adiós, ya?", "Dos"], "artists":{"adios ya":"Invitado"},
                "releaseDates":{"adios ya":"2022-01-01"}, "storeIds":{"adios ya":142},
                "storeGenres":{"adios ya":"Pop"}, "trackGenres":{"adios ya":[" POP ","Latino"]},
                "cover":format!("https://{art}"), "preview":"https://private", "batchKey":"private"
            }},
            {"a":"extra","t":"Una","extra":{
                "artist":"Grupo","title":"Nuevo","cover":"https://untrusted.invalid/art",
                "storeGenre":"Rock","url":"https://private","tags":["private"]
            }},
            {"a":"no-tracks","t":"","extra":{"tracks":[]}}
        ]}});
        let music = project(&profile).unwrap();
        assert_eq!(
            music["albums"],
            json!([
                [
                    "123",
                    "¿Adiós, ya?",
                    "Invitado",
                    "Disco",
                    2022,
                    art,
                    142,
                    ["pop", "latino"]
                ],
                ["no-tracks", ""]
            ])
        );
        assert_eq!(
            music["saved"],
            json!([["extra", "Una", "Grupo", "Nuevo", 0, "", 0, ["rock"]]])
        );
    }

    #[test]
    fn rejects_unvalidated_payloads_in_music_fields() {
        for tuple in [
            json!(["id", "t", "extra"]),
            json!(["id", {"token":"hidden"}]),
            json!(["id", "https://private"]),
            json!(["id", "🎵".repeat(101)]),
            json!(["id", "t", "artist", "", 2201, "", 1, []]),
            json!([
                "id",
                "t",
                "artist",
                "",
                2000,
                "is1.mzstatic.com/image/thumb/../private",
                1,
                []
            ]),
            json!(["id","t","artist","",2000,"",1,[{"cookie":"private"}]]),
            json!([
                "id",
                "t",
                "artist",
                "",
                2000,
                "",
                9_007_199_254_740_992_u64,
                []
            ]),
        ] {
            assert_eq!(project(&json!({"orbit":[{"track":tuple}]})), Err(INVALID));
        }
        assert_eq!(
            project(&json!({"orbit":[{"track":["a","t"],"plays":4_294_967_296_u64}]})),
            Err(INVALID)
        );
        assert_eq!(
            project(&json!({"preferences":{"saved":[{"a":"a","extra":{"id":"b"}}]}})),
            Err(INVALID)
        );
        assert_eq!(
            project(&json!({"preferences":{"playlists":[{"title":"ok","tracks":[["id",""]]}]}})),
            Err(INVALID)
        );
    }

    #[test]
    fn snapshot_limits_include_all_sections() {
        let mut profile = json!({"preferences":{"playlists":[
            {"title":"Lista","tracks":vec![json!(["a","t"]); MAX_TRACKS]}
        ]}});
        assert!(project(&profile).is_ok());
        profile["preferences"]["saved"] = json!([{"a":"album","t":""}]);
        assert_eq!(project(&profile), Err(TOO_BIG));
        let too_many = vec![json!({"title":"Lista","tracks":[]}); MAX_PLAYLISTS + 1];
        assert_eq!(
            project(&json!({"preferences":{"playlists":too_many}})),
            Err(TOO_BIG)
        );
        let large = vec![json!({"track":["id","á".repeat(200)]}); 2500];
        assert_eq!(project(&json!({"orbit":large})), Err(TOO_BIG));
    }
}
