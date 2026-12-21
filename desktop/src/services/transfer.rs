//! Explicit, user-initiated private playlist writes. The caller owns confirmation.
//! Secrets are process values and are never persisted, logged or put in links.
use super::*;
use serde_json::json;
const SPOTIFY: &str = "https://api.spotify.com/v1";
const APPLE: &str = "https://api.music.apple.com/v1";
const GOOGLE: &str = "https://youtube.googleapis.com/youtube/v3";

fn token(key: &str) -> Response<String> {
    std::env::var(key)
        .ok()
        .filter(|v| !v.trim().is_empty())
        .ok_or_else(|| format!("Falta {key}"))
}

fn spotify_match(track: &Track, items: &[Value]) -> Option<String> {
    let (artist, title) = key(track);
    let album = clean(&track.album);
    let mut matches = vec![];
    for row in items {
        let id = string(row, "id");
        if id.len() != 22
            || !id.bytes().all(|c| c.is_ascii_alphanumeric())
            || row["is_playable"] == false
            || row["is_local"] == true
            || !row["restrictions"]["reason"].is_null()
            || clean(&string(row, "name")) != title
        {
            continue;
        }
        let artists = rows(&row["artists"])
            .iter()
            .map(|a| clean(&string(a, "name")))
            .collect::<Vec<_>>();
        if artists.first() != Some(&artist) && artists.join(" ") != artist {
            continue;
        }
        if !album.is_empty() && album == clean(&string(&row["album"], "name")) {
            return Some(id);
        }
        let isrc = string(&row["external_ids"], "isrc");
        matches.push((if isrc.is_empty() { id.clone() } else { isrc }, id));
    }
    let (isrc, id) = matches.first()?;
    matches
        .iter()
        .all(|(other, _)| other == isrc)
        .then(|| id.clone())
}

pub fn spotify_id(track: &Track, token: &str) -> Response<Option<String>> {
    if track.spotify.len() == 22 && track.spotify.bytes().all(|c| c.is_ascii_alphanumeric()) {
        return Ok(Some(track.spotify.clone()));
    }
    let (artist, title) = key(track);
    if artist.is_empty() || title.is_empty() {
        return Ok(None);
    }
    let query = format!("track:{title} artist:{artist}");
    let data = json(
        client()?
            .get(format!("{SPOTIFY}/search"))
            .bearer_auth(token)
            .query(&[("q", query.as_str()), ("type", "track"), ("limit", "10")]),
    )?;
    Ok(spotify_match(track, rows(&data["tracks"]["items"])))
}

fn no_match(ids: &[String]) -> Response<()> {
    if ids.is_empty() {
        return Err("Sin coincidencias seguras. No se creó ninguna lista.".into());
    }
    Ok(())
}

fn write(req: RequestBuilder) -> Response<Value> {
    json(req).map_err(|e| format!("{e} · Comprueba tu biblioteca antes de reintentar."))
}

fn spotify(title: &str, tracks: &[&Track]) -> Response<(String, usize)> {
    let token = crate::connect::token(true)?;
    let mut uris = vec![];
    for track in tracks {
        if let Some(id) = spotify_id(track, &token)? {
            let uri = format!("spotify:track:{id}");
            if !uris.contains(&uri) {
                uris.push(uri)
            }
        }
    }
    no_match(&uris)?;
    let request = |path: &str| -> Response<RequestBuilder> {
        Ok(client()?
            .post(format!("{SPOTIFY}/{path}"))
            .bearer_auth(&token))
    };
    let data = write(request("me/playlists")?.json(&json!({"name":title,"public":false})))?;
    let list = string(&data, "id");
    if list.is_empty() || !list.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err("Spotify · Comprueba la creación en tu biblioteca".into());
    }
    let url = format!("https://open.spotify.com/playlist/{list}");
    let mut added = 0;
    for batch in uris.chunks(100) {
        write(request(&format!("playlists/{list}/items"))?.json(&json!({"uris":batch})))
            .map_err(|err| format!("Spotify · {added}/{} · {url} · {err}", uris.len()))?;
        added += batch.len();
    }
    Ok((url, added))
}

fn apple(title: &str, tracks: &[&Track]) -> Response<(String, usize)> {
    let dev = token("SONEXO_APPLE_TOKEN")?;
    let user = token("SONEXO_APPLE_USER_TOKEN")?;
    let data = json(
        client()?
            .get(format!("{APPLE}/me/storefront"))
            .bearer_auth(&dev)
            .header("Music-User-Token", &user),
    )?;
    let country = string(&data["data"][0], "id");
    if country.len() != 2 || !country.bytes().all(|b| b.is_ascii_alphabetic()) {
        return Err("Apple Music · Región no disponible".into());
    }
    let mut ids = vec![];
    for track in tracks {
        let term = format!("{} {}", track.title, track.artist);
        let data = json(
            client()?
                .get(format!("{APPLE}/catalog/{country}/search"))
                .bearer_auth(&dev)
                .query(&[("types", "songs"), ("limit", "15"), ("term", term.as_str())]),
        )?;
        let id = rows(&data["results"]["songs"]["data"])
            .iter()
            .filter(|row| {
                row["type"] == "songs"
                    && numeric(&string(row, "id"))
                    && clean(&string(&row["attributes"], "artistName")) == clean(&track.artist)
                    && clean(&string(&row["attributes"], "name")) == clean(&track.title)
            })
            .max_by_key(|row| {
                (
                    string(row, "id") == track.apple,
                    !track.album.is_empty()
                        && clean(&string(&row["attributes"], "albumName")) == clean(&track.album),
                )
            })
            .map(|r| string(r, "id"));
        if let Some(id) = id {
            if !ids.contains(&id) {
                ids.push(id)
            }
        }
    }
    no_match(&ids)?;
    let songs = ids
        .iter()
        .map(|id| json!({"id":id,"type":"songs"}))
        .collect::<Vec<_>>();
    let result=write(client()?.post(format!("{APPLE}/me/library/playlists")).bearer_auth(&dev).header("Music-User-Token",&user)
        .json(&json!({"attributes":{"name":title,"isPublic":false},"relationships":{"tracks":{"data":songs}}})))?;
    let item = &result["data"][0];
    if string(item, "id").is_empty() {
        return Err("Apple Music · Comprueba la creación en tu biblioteca".into());
    }
    let url = string(&item["attributes"], "url");
    let url = if url.starts_with("https://music.apple.com/") {
        url
    } else {
        "https://music.apple.com/library/playlists".into()
    };
    Ok((url, ids.len()))
}

fn watch_queue(tracks: &[&Track], limit: usize, require_center: bool) -> Response<(String, usize)> {
    // Never replace the shared song with a recommendation when its video is missing.
    // Resolve it first, then spend requests only on the slots we still need.
    let deadline = Instant::now() + Duration::from_secs(40);
    let mut ids = vec![];
    let mut remaining = tracks;
    if require_center {
        let (center, rest) = tracks.split_first().ok_or("La lista está vacía")?;
        ids.push(youtube(center).map_err(|e| format!("«{}» · {e}", center.title))?);
        remaining = rest;
    }
    while !remaining.is_empty() && ids.len() < limit {
        let (batch, rest) = remaining.split_at(remaining.len().min(3).min(limit - ids.len()));
        remaining = rest;
        // Keep the order even if network requests finish in a different order.
        // After the search budget, local IDs remain available without more requests.
        std::thread::scope(|scope| {
            let jobs = batch
                .iter()
                .map(|track| {
                    scope.spawn(move || {
                        if Instant::now() >= deadline {
                            video_id(&track.youtube)
                                .or_else(|| local_video(track).map(str::to_owned))
                        } else {
                            youtube(track).ok()
                        }
                    })
                })
                .collect::<Vec<_>>();
            for job in jobs {
                if let Ok(Some(id)) = job.join() {
                    if !ids.contains(&id) {
                        ids.push(id)
                    }
                }
            }
        });
    }
    no_match(&ids)?;
    let url = if ids.len() == 1 {
        format!("https://www.youtube.com/watch?v={}", ids[0])
    } else {
        format!(
            "https://www.youtube.com/watch_videos?video_ids={}",
            ids.join(",")
        )
    };
    Ok((url, ids.len()))
}

const YOUTUBE_SCOPE: &str = "https://www.googleapis.com/auth/youtube.force-ssl";

fn youtube_token() -> Response<String> {
    use crate::connect::oauth::{challenge, listen, random};
    if let Ok(bearer) = token("SONEXO_YOUTUBE_TOKEN") {
        return Ok(bearer);
    }
    let id = token("SONEXO_YOUTUBE_CLIENT_ID")?;
    if !id.ends_with(".apps.googleusercontent.com")
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
    {
        return Err("YouTube · Configura un cliente OAuth de escritorio".into());
    }
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))
        .map_err(|_| "YouTube · No se pudo abrir el puerto local")?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "YouTube · No se pudo configurar el puerto local")?;
    let redirect = format!(
        "http://{}/",
        listener
            .local_addr()
            .map_err(|_| "YouTube · Puerto no disponible")?
    );
    let state = random()?;
    let verifier = random()?;
    let mut authorize = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    authorize.query_pairs_mut().extend_pairs(&[
        ("client_id", id.as_str()),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("scope", YOUTUBE_SCOPE),
        ("access_type", "online"),
        ("state", &state),
        ("code_challenge", &challenge(&verifier)),
        ("code_challenge_method", "S256"),
    ]);
    open::that_detached(authorize.as_str())
        .map_err(|_| "YouTube · No se pudo abrir el navegador")?;
    let code = listen(listener, &state, None)?;
    let secret = token("SONEXO_YOUTUBE_CLIENT_SECRET").ok();
    let mut form = vec![
        ("client_id", id.as_str()),
        ("redirect_uri", &redirect),
        ("code", &code),
        ("grant_type", "authorization_code"),
        ("code_verifier", &verifier),
    ];
    if let Some(secret) = secret.as_deref() {
        form.push(("client_secret", secret))
    }
    let data = json(
        client()?
            .post("https://oauth2.googleapis.com/token")
            .form(&form),
    )?;
    if !data["scope"]
        .as_str()
        .is_some_and(|s| s.split_ascii_whitespace().any(|s| s == YOUTUBE_SCOPE))
    {
        return Err("YouTube · Permiso insuficiente para exportar".into());
    }
    data["access_token"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "YouTube · No se recibió una autorización".into())
}

fn google(title: &str, tracks: &[&Track]) -> Response<(String, usize)> {
    let token = youtube_token()?;
    let mut ids = vec![];
    for track in tracks {
        let id = match video_id(&track.youtube) {
            Some(id) => id,
            None => {
                let Some(id) = lists::search_video(track, Some(&token), None)? else {
                    continue;
                };
                id
            }
        };
        if !ids.contains(&id) {
            ids.push(id)
        }
    }
    // Verify all IDs before creating anything. An unavailable edition must
    // never leave an empty playlist in the subscriber's account.
    let mut available = HashSet::new();
    for batch in ids.chunks(50) {
        let data = json(
            client()?
                .get(format!("{GOOGLE}/videos"))
                .bearer_auth(&token)
                .query(&[
                    ("part", "status"),
                    ("id", &batch.join(",")),
                    ("fields", "items(id,status(privacyStatus,uploadStatus))"),
                ]),
        )?;
        for item in rows(&data["items"]) {
            if item["status"]["uploadStatus"] == "processed"
                && item["status"]["privacyStatus"] != "private"
            {
                available.insert(string(item, "id"));
            }
        }
    }
    ids.retain(|id| available.contains(id));
    no_match(&ids)?;
    let result = write(
        client()?
            .post(format!("{GOOGLE}/playlists?part=snippet,status"))
            .bearer_auth(&token)
            .json(&json!({"snippet":{"title":title},"status":{"privacyStatus":"private"}})),
    )?;
    let list = string(&result, "id");
    if list.is_empty()
        || !list
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    {
        return Err("YouTube · Comprueba la creación en tu biblioteca".into());
    }
    let url = format!("https://www.youtube.com/playlist?list={list}");
    for (i, id) in ids.iter().enumerate() {
        write(client()?.post(format!("{GOOGLE}/playlistItems?part=snippet")).bearer_auth(&token)
          .json(&json!({"snippet":{"playlistId":list,"resourceId":{"kind":"youtube#video","videoId":id}}})))
          .map_err(|err|format!("YouTube · {i}/{} · {url} · {err}",ids.len()))?;
    }
    Ok((url, ids.len()))
}

pub fn transfer(provider: &str, title: &str, tracks: &[Track]) -> Response<(String, usize)> {
    let mut seen = HashSet::new();
    let tracks = tracks
        .iter()
        .filter(|t| {
            !t.title.trim().is_empty() && !t.artist.trim().is_empty() && seen.insert(key(t))
        })
        .collect::<Vec<_>>();
    if tracks.is_empty() {
        return Err("La lista está vacía".into());
    }
    let title = title
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(100)
        .collect::<String>();
    let title = if title.is_empty() { "Sonexo" } else { &title };
    match provider {
        "spotify" => spotify(title, &tracks),
        "apple" => apple(title, &tracks),
        "queue" => watch_queue(&tracks, tracks.len(), false),
        "galaxy-queue" => watch_queue(&tracks, 20, true),
        "orbit-queue" => watch_queue(&tracks, 100, false),
        "youtube" | "ytmusic" => google(title, &tracks),
        _ => Err("Proveedor no reconocido".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn temporary_queue_respects_overrides_and_first_appearance() {
        let make = |title: &str, id: &str| Track {
            artist: "Sol".into(),
            title: title.into(),
            youtube: id.into(),
            ..Default::default()
        };
        let tracks = [
            make("Uno", "aaaaaaaaaaa"),
            make("Dos", "bbbbbbbbbbb"),
            make("Uno", "ccccccccccc"),
            make("Tres", "bbbbbbbbbbb"),
        ];
        let (url, n) = transfer("queue", "Test", &tracks).unwrap();
        assert_eq!(n, 2);
        assert_eq!(
            url,
            "https://www.youtube.com/watch_videos?video_ids=aaaaaaaaaaa,bbbbbbbbbbb"
        );
    }
    #[test]
    fn shared_queues_fill_missing_slots_without_promoting_a_missing_center() {
        let mut tracks: Vec<_> = (0..105)
            .map(|i| Track {
                title: format!("Tema {i}"),
                artist: "Sol".into(),
                youtube: format!("{i:011}"),
                ..Default::default()
            })
            .collect();
        tracks[2].youtube = tracks[1].youtube.clone();
        let (url, n) = transfer("galaxy-queue", "", &tracks).unwrap();
        assert_eq!(n, 20);
        assert!(url.ends_with("00000000020"));
        assert_eq!(transfer("orbit-queue", "", &tracks).unwrap().1, 100);
        assert_eq!(
            transfer("galaxy-queue", "", &tracks[..1]).unwrap().0,
            "https://www.youtube.com/watch?v=00000000000"
        );
        // Invalid input fails locally and must not trigger a fallback to track 1.
        tracks[0].youtube.clear();
        tracks[0].title = "a".repeat(201);
        assert!(transfer("galaxy-queue", "", &tracks).is_err());
        assert_eq!(transfer("orbit-queue", "", &tracks[..2]).unwrap().1, 1);
    }

    #[test]
    fn avoid_ambiguous_spotify_titles_and_alternate_versions() {
        let mut t = Track {
            artist: "Sol".into(),
            title: "Azul".into(),
            ..Default::default()
        };
        let items = json!([
          {"name":"Azul","artists":[{"name":"Sol"}],"album":{"name":"Sea"},"id":"aaaaaaaaaaaaaaaaaaaaaa"},
          {"name":"Azul","artists":[{"name":"Sol"}],"album":{"name":"Sky"},"id":"bbbbbbbbbbbbbbbbbbbbbb"}
        ]);
        assert_eq!(spotify_match(&t, rows(&items)), None);
        t.album = "Sky".into();
        assert_eq!(
            spotify_match(&t, rows(&items)).as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbb")
        );
        t.title = "Azul (Live)".into();
        assert_eq!(spotify_match(&t, rows(&items)), None);
    }
}
