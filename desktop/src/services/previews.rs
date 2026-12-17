//! Resolve authorized Apple previews without substituting a remix, tribute,
//! or an unrelated compilation. Only validated metadata is cached in memory.
use super::*;

fn matched(track: &Track, items: &[Track]) -> Option<String> {
    if let Some(url) = crate::enrich::preview_match(track, items).filter(|u| apple_preview(u)) {
        return Some(url);
    }
    // Apple labels Wham!'s exact track “Last Christmas (Single Version)”.
    // This is NOT a general suffix removal rule. Require a pinned Apple ID,
    // the same artist, and agreement with the selected edition.
    if !numeric(&track.apple) {
        return None;
    }
    let title = clean(&track.title);
    let artist = clean(&track.artist);
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    items
        .iter()
        .find(|row| {
            row.apple == track.apple
                && clean(&row.artist) == artist
                && apple_preview(&row.preview)
                && if numeric(&track.album_id) {
                    row.album_id == track.album_id
                } else {
                    track.album.is_empty() || clean(&row.album) == clean(&track.album)
                }
                && clean(&row.title) == format!("{title} single version")
        })
        .map(|v| v.preview.clone())
}

impl Lookups {
    // Reuse previously hydrated track, album and search results, including
    // during a cooldown. Do not hold the cache mutex while matching rows.
    fn cached_preview(&self, track: &Track) -> Option<String> {
        let entries: Vec<_> = self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .rev()
            .map(|(_, v)| v.clone())
            .collect();
        entries.into_iter().find_map(|v| {
            let (time, result) = v.get()?;
            if time.elapsed() >= Duration::from_secs(900) {
                return None;
            }
            let rows = result.as_ref().ok()?;
            if numeric(&track.apple) && !rows.iter().any(|row| row.apple == track.apple) {
                return None;
            }
            matched(track, rows)
        })
    }

    fn pending_album(&self, track: &Track) -> bool {
        if !numeric(&track.album_id) {
            return false;
        }
        let key = lookup_key("id", &track.album_id, "200");
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .any(|(k, v)| *k == key && v.get().is_none())
    }
}

struct Hold {
    id: String,
    until: Instant,
    terminal: bool,
}

#[derive(Default)]
struct Holds(VecDeque<Hold>);
impl Holds {
    fn update(&mut self, id: String, result: Response<String>, now: Instant) -> Response<String> {
        self.0
            .retain(|h| now.saturating_duration_since(h.until) < Duration::from_secs(15 * 60));
        let old = self
            .0
            .iter()
            .position(|h| h.id == id)
            .and_then(|i| self.0.remove(i));
        let Err(e) = result else { return result };
        if limit_provider(&e) != "Sonexo" {
            return Err(e);
        }
        // Multiple clicks during one hold are one response, not a second
        // 429. Preserve longer deadlines announced by a later response.
        let repeated = old.as_ref().is_some_and(|h| h.terminal || now >= h.until);
        let next = now + Duration::from_secs(limit_seconds(&e));
        let until = old.map_or(next, |h| h.until.max(next));
        if self.0.len() >= 64 {
            self.0.pop_front();
        }
        self.0.push_back(Hold {
            id,
            until,
            terminal: repeated,
        });
        let seconds = (until - now).as_secs_f64().ceil() as u64;
        Err(if repeated {
            limits::terminal_error(seconds)
        } else {
            limits::limited_error("Sonexo", seconds)
        })
    }
}

fn relay(track: &Track, endpoint: &str, args: &[(&str, &str)]) -> Response<Value> {
    let key = format!("preview/{:?}", args);
    let records = store().query(key, || {
        let response = get(endpoint, args)?;
        Ok(relay_record(track, &response).into_iter().collect())
    })?;
    let row = records
        .first()
        .ok_or("No hay muestra disponible para esta grabación")?;
    Ok(
        serde_json::json!({"artist":row.artist,"title":row.title,"url":row.preview,"album":row.album,"appleId":row.apple}),
    )
}

fn relay_record(track: &Track, data: &Value) -> Option<Track> {
    let id = provider_id(&data["appleId"])?;
    let url = data["url"].as_str()?;
    if !apple_preview(url) {
        return None;
    }
    let album = string(data, "album");
    // /api/preview has no collectionId. Its returned album must agree with
    // the selected edition if the song ID is not itself pinned.
    if !numeric(&track.apple) && !track.album.is_empty() && clean(&album) != clean(&track.album) {
        return None;
    }
    Some(Track {
        title: string(data, "title"),
        artist: string(data, "artist"),
        album,
        apple: id,
        album_id: track.album_id.clone(),
        preview: url.to_owned(),
        ..Default::default()
    })
}

pub fn preview(track: &Track) -> Response<String> {
    static HOLDS: Mutex<Holds> = Mutex::new(Holds(VecDeque::new()));
    let id = format!("{:?}", (&track.apple, &track.album_id, key(track)));
    let result = if apple_preview(&track.preview) {
        Ok(track.preview.clone())
    } else if let Some(url) = store().cached_preview(track) {
        Ok(url)
    } else {
        let mut pending = store().pending_album(track);
        resolve_preview(
            track,
            |field, value, limit| {
                if pending && field == "track" {
                    pending = false;
                    let album = apple_query("id", &track.album_id, "200");
                    match album {
                        Ok(rows) if matched(track, &rows).is_some() => return Ok(rows),
                        Err(e) if is_limited(&e) => return Err(e),
                        _ => {}
                    }
                }
                apple_query(field, value, limit)
            },
            |endpoint, args| relay(track, endpoint, args),
        )
    };
    HOLDS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .update(id, result, Instant::now())
}

pub(super) fn resolve_preview(
    track: &Track,
    mut lookup: impl FnMut(&str, &str, &str) -> Response<Vec<Track>>,
    relay: impl FnOnce(&str, &[(&str, &str)]) -> Response<Value>,
) -> Response<String> {
    if apple_preview(&track.preview) {
        return Ok(track.preview.clone());
    }
    let term = crate::enrich::search_term(track);
    for (field, value, limit) in [
        ("track", track.apple.as_str(), "1"),
        ("id", track.album_id.as_str(), "200"),
        ("term", term.as_str(), "40"),
    ] {
        if (field != "term" && !numeric(value))
            || (field == "id" && value == track.apple)
            || value.trim().is_empty()
        {
            continue;
        }
        match lookup(field, value, limit) {
            Ok(rows) => {
                if let Some(url) = matched(track, &rows) {
                    return Ok(url);
                }
            }
            Err(e) if is_limited(&e) => return Err(e),
            Err(_) => continue,
        }
    }
    let mut args = vec![
        ("title", track.title.as_str()),
        ("artist", track.artist.as_str()),
        ("album", track.album.as_str()),
    ];
    if let Some(id) = [&track.apple, &track.album_id]
        .into_iter()
        .find(|s| numeric(s))
    {
        args.push(("appleId", id));
    }
    let data = relay("https://www.sonexo.app/api/preview", &args)?;
    relay_record(track, &data)
        .and_then(|row| matched(track, &[row]))
        .ok_or_else(|| "No hay muestra disponible para esta grabación".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Metadata observed in a US iTunes track lookup, with example URLs.
    fn songs() -> Value {
        json!({"resultCount":2,"results":[
           {"wrapperType":"track","kind":"song","artistName":"Wham!",
            "trackId":1775741899,"collectionId":1775741745,
            "trackName":"Last Christmas (Single Version)","collectionName":"Last Christmas - Single",
            "trackNumber":1,"trackTimeMillis":264960,
            "previewUrl":"https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/example.plus.aac.p.m4a"},
           {"wrapperType":"track","kind":"song","artistName":"Sia",
            "trackId":1440098017,"collectionId":1440098012,
            "trackName":"Snowman","collectionName":"Everyday Is Christmas (Deluxe)",
            "trackNumber":3,"trackTimeMillis":165900,
            "previewUrl":"https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/snow.plus.aac.p.m4a"}
        ]})
    }

    fn song(id: &str) -> Track {
        crate::catalog::load()
            .into_iter()
            .find(|t| t.apple == id)
            .unwrap()
    }

    #[test]
    fn exact_track_lookup_precedes_search_and_relay() {
        let fixture = songs();
        for (index, id) in ["1775741899", "1440098017"].into_iter().enumerate() {
            let t = song(id);
            let result = resolve_preview(
                &t,
                |field, value, _| {
                    assert_eq!((field, value), ("track", id));
                    catalog_rows(&fixture, field, value)
                },
                |_, _| panic!("a valid Apple preview must not depend on Sonexo"),
            );
            assert_eq!(result.unwrap(), fixture["results"][index]["previewUrl"]);
        }
    }

    #[test]
    fn single_suffix_requires_matching_id_edition_artist_and_title() {
        let t = song("1775741899");
        let row = &songs()["results"][0];
        for (key, value) in [
            ("trackName", json!("Last Christmas (Live)")),
            ("trackName", json!("Last Christmas (Remix)")),
            ("artistName", json!("Wham Tribute")),
            ("collectionId", json!(123)),
            ("trackId", json!(123)),
            ("previewUrl", json!("https://cdn.example.com/clip.m4a")),
        ] {
            let mut candidate = row.clone();
            candidate[key] = value;
            assert_eq!(matched(&t, &[parse_song(&candidate).unwrap()]), None);
        }
        let no_id = Track {
            apple: String::new(),
            ..t
        };
        assert_eq!(matched(&no_id, &[parse_song(row).unwrap()]), None);
    }

    #[test]
    fn long_signed_urls_and_string_ids_are_preserved_from_catalog_or_relay() {
        let t = song("1775741899");
        let mut row = songs()["results"][0].clone();
        let url = format!(
            "https://audio-ssl.itunes.apple.com/sample.m4a?token={}",
            "a".repeat(600)
        );
        row["trackId"] = json!(t.apple);
        row["collectionId"] = json!(t.album_id);
        row["previewUrl"] = json!(url);
        assert_eq!(parse_song(&row).unwrap().preview, url);
        let result=resolve_preview(&t,|_,_,_|Ok(vec![]),|endpoint,args|{
            assert!(endpoint.ends_with("/api/preview"));
            assert!(args.contains(&("appleId","1775741899")));
            Ok(json!({"appleId":1775741899,"title":row["trackName"],"artist":t.artist,"album":t.album,"url":url}))
        }).unwrap();
        assert_eq!(result, url);
    }

    #[test]
    fn a_cached_album_resolves_snowman_without_extra_requests() {
        let cache = Lookups::default();
        let t = song("1440098017");
        let mut data = songs();
        data["results"].as_array_mut().unwrap().insert(
            0,
            json!({"wrapperType":"collection","collectionId":1440098012}),
        );
        let album = cache
            .query(lookup_key("id", &t.album_id, "200"), || {
                catalog_rows(&data, "id", &t.album_id)
            })
            .unwrap();
        assert_eq!(album.len(), 1);
        assert_eq!(album[0].number, 3);
        assert_eq!(cache.cached_preview(&t), Some(album[0].preview.clone()));
        assert!(cache.cached_preview(&song("1775741899")).is_none());
    }

    #[test]
    fn second_sonexo_window_preserves_deadline_and_offers_sources() {
        let mut state = Holds::default();
        let at = Instant::now();
        let limit = |s| Err(limited_error("Sonexo", s));
        let first = state.update("one".into(), limit(60), at).unwrap_err();
        assert_eq!(limit_provider(&first), "Sonexo");
        assert!(!preview_terminal(&first));
        let early = state
            .update("one".into(), limit(58), at + Duration::from_secs(2))
            .unwrap_err();
        assert!(!preview_terminal(&early));
        assert_eq!(limit_seconds(&early), 58);
        let later = at + Duration::from_secs(61);
        let other = state.update("two".into(), limit(7), later).unwrap_err();
        assert!(!preview_terminal(&other));
        let again = state.update("one".into(), limit(125), later).unwrap_err();
        assert!(preview_terminal(&again) && is_limited(&again));
        assert_eq!(limit_seconds(&again), 125);
        assert_eq!(limit_provider(&again), "Sonexo");
        assert!(preview_message(&again, true).contains("another source"));
        assert!(preview_message(&again, false).contains("otra fuente"));
        state
            .update("one".into(), Ok("clip".into()), later)
            .unwrap();
        assert!(!preview_terminal(
            &state.update("one".into(), limit(60), later).unwrap_err()
        ));
    }

    #[test]
    fn track_error_can_use_album_but_429_never_fans_out() {
        let t = song("1440098017");
        let mut queries = Vec::new();
        let result = resolve_preview(
            &t,
            |field, value, _| {
                queries.push(field.to_owned());
                if field == "track" {
                    return Err("HTTP 404".into());
                }
                catalog_rows(&songs(), field, value)
            },
            |_, _| panic!("no relay"),
        );
        assert!(result.is_ok());
        assert_eq!(queries, ["track", "id"]);
        let error = resolve_preview(
            &t,
            |field, _, _| {
                assert_eq!(field, "track");
                Err(limited_error("iTunes", 83))
            },
            |_, _| panic!("no relay after Apple 429"),
        )
        .unwrap_err();
        assert_eq!(limit_seconds(&error), 83);
    }
}
