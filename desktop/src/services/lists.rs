//! Only YouTube identifiers are extracted from pasted links. All upstream
//! destinations are fixed and public playlist requests send no user account.
use super::*;

fn safe_id(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn parse_url(input: &str) -> Option<Url> {
    let input = input.trim().replace("\\&", "&").replace("&amp;", "&");
    if input.len() > 4096 {
        return None;
    }
    let u = if input.contains("://") {
        Url::parse(&input)
    } else {
        Url::parse(&format!("https://{input}"))
    }
    .ok()?;
    if !matches!(u.scheme(), "http" | "https")
        || u.port().is_some()
        || !u.username().is_empty()
        || u.password().is_some()
    {
        return None;
    }
    if !matches!(
        u.host_str()?,
        "youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com" | "youtu.be"
    ) {
        return None;
    }
    Some(u)
}

fn one(u: &Url, key: &str) -> Option<String> {
    let mut all = u.query_pairs().filter(|(k, _)| k == key);
    let value = all.next()?.1.to_string();
    if all.next().is_some() {
        None
    } else {
        Some(value)
    }
}

pub fn video_id(input: &str) -> Option<String> {
    let id = input.trim();
    if id.len() == 11 && safe_id(id) {
        return Some(id.into());
    }
    let u = parse_url(input)?;
    let id = if u.host_str() == Some("youtu.be") {
        u.path().trim_matches('/').to_owned()
    } else if matches!(u.path(), "/watch" | "/watch/") {
        one(&u, "v")?
    } else {
        u.path()
            .strip_prefix("/shorts/")
            .or_else(|| u.path().strip_prefix("/embed/"))?
            .trim_end_matches('/')
            .to_owned()
    };
    (id.len() == 11 && safe_id(&id)).then_some(id)
}

fn playlist_id(input: &str) -> Option<(String, Option<String>)> {
    let u = parse_url(input)?;
    let id = one(&u, "list")?;
    if id != "RDMM" && (!(10..=100).contains(&id.len()) || !safe_id(&id)) {
        return None;
    }
    if !id.starts_with("RD") {
        return Some((id, None));
    }
    let seed = if u.query_pairs().any(|(k, _)| k == "v") || u.host_str() == Some("youtu.be") {
        Some(video_id(input)?)
    } else {
        id.strip_prefix("RDMM")
            .or_else(|| id.strip_prefix("RD"))
            .and_then(video_id)
    };
    if id == "RDMM" && seed.is_none() {
        return None;
    }
    Some((id, seed))
}

fn cleaned_title(s: &str) -> String {
    let mut result = s.trim();
    while let Some(pos) = result.rfind(['[', '(']) {
        let tail = &result[pos..];
        if !tail.ends_with([']', ')'])
            || !clean(tail).split_whitespace().all(|part| {
                matches!(
                    part,
                    "official"
                        | "oficial"
                        | "full"
                        | "hd"
                        | "4k"
                        | "music"
                        | "video"
                        | "audio"
                        | "lyrics"
                        | "lyric"
                        | "letra"
                        | "visualizer"
                        | "clip"
                )
            })
        {
            break;
        }
        result = result[..pos].trim_end();
    }
    result.to_owned()
}

fn imported(data: &Value) -> Response<(Vec<Track>, bool)> {
    let videos = rows(&data["videos"]);
    let mut seen = HashSet::new();
    let mut ids = HashSet::new();
    let mut result = vec![];
    for row in videos.iter().take(100) {
        let Some(youtube) = video_id(&string(row, "id")) else {
            continue;
        };
        let raw = string(row, "title");
        let owner = string(row, "channel");
        if raw.is_empty()
            || owner.is_empty()
            || matches!(clean(&raw).as_str(), "private video" | "deleted video")
        {
            continue;
        }
        let channel = owner
            .strip_suffix(" - Topic")
            .or_else(|| owner.strip_suffix("VEVO"))
            .unwrap_or(&owner)
            .trim();
        let mut title = raw.as_str();
        if let Some((base, credits)) = title.rsplit_once(" | ") {
            if clean(channel) == clean(credits) {
                title = base
            }
        }
        let title = cleaned_title(title).replace(['–', '—'], "-");
        let (artist, song) = title.split_once(" - ").unwrap_or((channel, &title));
        let title = song.trim().to_owned();
        let artist = artist.trim().to_owned();
        if artist.is_empty()
            || title.is_empty()
            || !ids.insert(youtube.clone())
            || !seen.insert((clean(&artist), clean(&title)))
        {
            continue;
        }
        result.push(Track {
            id: format!("yt:{youtube}"),
            external: true,
            title,
            artist,
            cover: format!("https://i.ytimg.com/vi/{youtube}/hqdefault.jpg"),
            sources: vec![format!("https://www.youtube.com/watch?v={youtube}")],
            youtube,
            ..Default::default()
        })
    }
    if result.is_empty() {
        return Err("No hay videos públicos accesibles".into());
    }
    Ok((result, data["partial"] == true || videos.len() > 100))
}

fn from_google(id: &str, api: &str) -> Response<(Vec<Track>, bool)> {
    let mut videos = vec![];
    let mut page = String::new();
    let mut partial = false;
    for _ in 0..2 {
        let mut request = client()?
            .get("https://youtube.googleapis.com/youtube/v3/playlistItems")
            .header("X-Goog-Api-Key", api)
            .query(&[
                ("part", "snippet"),
                ("playlistId", id),
                ("maxResults", "50"),
            ]);
        if !page.is_empty() {
            request = request.query(&[("pageToken", &page)])
        }
        let data = match json(request) {
            Ok(v) => v,
            Err(e) if videos.is_empty() => return Err(e),
            Err(_) => {
                partial = true;
                break;
            }
        };
        for item in rows(&data["items"]) {
            let s = &item["snippet"];
            videos.push(serde_json::json!({"id":s["resourceId"]["videoId"],"title":s["title"],"channel":s["videoOwnerChannelTitle"]}));
        }
        page = string(&data, "nextPageToken");
        partial = !page.is_empty();
        if page.is_empty() {
            break;
        }
    }
    imported(&serde_json::json!({"videos":videos,"partial":partial}))
}

// Public YouTube playlist JSON fallback. Reads only the embedded data structure,
// never runs page scripts or sends a visitor's account, cookies or history.
fn public_data(id: &str, seed: Option<&str>) -> Response<(Vec<Track>, bool)> {
    let request = if let Some(video) = seed {
        client()?.get("https://www.youtube.com/watch").query(&[
            ("v", video),
            ("list", id),
            ("start_radio", "1"),
        ])
    } else {
        client()?
            .get("https://www.youtube.com/playlist")
            .query(&[("list", id)])
    };
    let data = initial_data(request)?;
    parse_public(&data, seed.is_some())
}

fn initial_data(request: RequestBuilder) -> Response<Value> {
    let bytes = read(
        request
            .header("Accept-Language", "en-US")
            .timeout(Duration::from_secs(8)),
        4 * MIB,
    )?;
    let page = String::from_utf8_lossy(&bytes);
    let body = page
        .split_once("var ytInitialData")
        .and_then(|p| p.1.trim_start().strip_prefix('='))
        .ok_or("YouTube · lista no disponible")?;
    serde_json::Deserializer::from_str(body)
        .into_iter::<Value>()
        .next()
        .and_then(Result::ok)
        .ok_or_else(|| "YouTube · respuesta no válida".into())
}

fn field(value: &Value) -> String {
    value["simpleText"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| {
            rows(&value["runs"])
                .iter()
                .filter_map(|r| r["text"].as_str())
                .collect()
        })
}

fn parse_public(data: &Value, mix: bool) -> Response<(Vec<Track>, bool)> {
    let mut videos = vec![];
    let mut partial = mix;
    let mut stack = vec![&data["contents"]];
    while let Some(value) = stack.pop() {
        if videos.len() == 100 {
            partial = true;
            break;
        }
        let renderer = if mix {
            "playlistPanelVideoRenderer"
        } else {
            "playlistVideoRenderer"
        };
        if let Some(video) = value.get(renderer) {
            if video["isPlayable"] == false {
                continue;
            }
            let owner = video
                .get("shortBylineText")
                .unwrap_or(&video["longBylineText"]);
            videos.push(serde_json::json!({"id":video["videoId"],"title":field(&video["title"]),"channel":field(owner)}));
        } else if value.get("continuationItemRenderer").is_some() {
            partial = true
        } else if let Some(obj) = value.as_object() {
            stack.extend(obj.values().rev())
        } else if let Some(items) = value.as_array() {
            stack.extend(items.iter().rev())
        }
    }
    imported(&serde_json::json!({"videos":videos,"partial":partial}))
}

fn feed(id: &str) -> Response<(Vec<Track>, bool)> {
    let bytes = read(
        client()?
            .get("https://www.youtube.com/feeds/videos.xml")
            .query(&[("playlist_id", id)]),
        MIB / 2,
    )?;
    let page = String::from_utf8_lossy(&bytes);
    let videos=page.split("<entry>").skip(1).take(100).filter_map(|block|{
        let item=block.split_once("</entry>")?.0;
        let element=|tag:&str|->Option<String>{
            let inner=item.split_once(&format!("<{tag}>"))?.1.split_once(&format!("</{tag}>"))?.0;
            Some(discovery::unescape(inner))
        };
        Some(serde_json::json!({"id":element("yt:videoId")?,"title":element("title")?,"channel":element("name")?}))
    }).collect::<Vec<_>>();
    imported(&serde_json::json!({"videos":videos,"partial":true}))
}

pub fn playlist(url: &str) -> Response<(Vec<Track>, bool)> {
    let (id, seed) = playlist_id(url).ok_or("Pega una URL pública de YouTube que incluya list=")?;
    if seed.is_none() {
        if let Ok(key) = std::env::var("SONEXO_YOUTUBE_API_KEY") {
            if let Ok(result) = from_google(&id, &key) {
                return Ok(result);
            }
        }
    }
    let mut query = vec![("playlist", id.as_str())];
    if let Some(value) = seed.as_deref() {
        query.push(("seed", value))
    }
    get("https://www.sonexo.app/api/youtube", &query)
        .and_then(|v| imported(&v))
        .or_else(|_| public_data(&id, seed.as_deref()))
        .or_else(|e| if seed.is_none() { feed(&id) } else { Err(e) })
}

pub(super) fn search_video(
    track: &Track,
    token: Option<&str>,
    api_key: Option<&str>,
) -> Response<Option<String>> {
    let query = format!("{} {}", track.title, track.artist);
    let mut req = client()?
        .get("https://youtube.googleapis.com/youtube/v3/search")
        .query(&[
            ("part", "snippet"),
            ("type", "video"),
            ("q", query.as_str()),
            ("maxResults", "5"),
            ("order", "relevance"),
            ("fields", "items(id/videoId,snippet/liveBroadcastContent)"),
        ]);
    if let Some(token) = token {
        req = req.bearer_auth(token)
    }
    if let Some(key) = api_key {
        req = req.header("X-Goog-Api-Key", key)
    }
    let data = json(req)?;
    Ok(rows(&data["items"])
        .iter()
        .filter(|item| item["snippet"]["liveBroadcastContent"] != "upcoming")
        .find_map(|item| video_id(&string(&item["id"], "videoId"))))
}

fn search_result(track: &Track, data: &Value) -> Option<String> {
    let main = data
        .pointer("/contents/twoColumnSearchResultsRenderer/primaryContents")
        .or_else(|| data.pointer("/contents/singleColumnSearchResultsRenderer"))?;
    let (artist, title) = key(track);
    if artist.is_empty() || title.is_empty() {
        return None;
    }
    let terms = format!("{artist} {title}");
    rows(&main["sectionListRenderer"]["contents"])
        .iter()
        .flat_map(|s| rows(&s["itemSectionRenderer"]["contents"]))
        .filter_map(|item| item.get("videoRenderer"))
        .take(20)
        .filter(|v| v["isPlayable"] != false && v.get("upcomingEventData").is_none())
        .find_map(|v| {
            let raw = clean(&cleaned_title(&field(&v["title"])));
            let channel = clean(&field(&v["ownerText"]));
            let owner = channel
                .trim_end_matches(" topic")
                .trim_end_matches("vevo")
                .replace(' ', "");
            let direct = owner == artist.replace(' ', "") && title == raw;
            if direct || raw == terms || raw == format!("{title} {artist}") {
                video_id(&string(v, "videoId"))
            } else {
                None
            }
        })
}

pub fn youtube(track: &Track) -> Response<String> {
    if let Some(id) = video_id(&track.youtube) {
        return Ok(id);
    }
    if let Ok(key) = std::env::var("SONEXO_YOUTUBE_API_KEY") {
        if let Ok(Some(id)) = search_video(track, None, Some(&key)) {
            return Ok(id);
        }
    }
    if let Ok(data) = get(
        "https://www.sonexo.app/api/youtube",
        &[("title", &track.title), ("artist", &track.artist)],
    ) {
        if let Some(video) = video_id(&string(&data, "id")) {
            return Ok(video);
        }
    }
    let data = initial_data(
        client()?
            .get("https://www.youtube.com/results")
            .query(&[("search_query", format!("{} {}", track.artist, track.title))]),
    )?;
    search_result(track, &data).ok_or_else(|| "No se encontró un video".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn public_playlist_and_search_use_video_data_only() {
        let list = serde_json::json!({"contents":[{"playlistVideoRenderer":{
            "videoId":"aaaaaaaaaaa","title":{"runs":[{"text":"Sol - "},{"text":"Corazón"}]},
            "shortBylineText":{"simpleText":"SolVEVO"}}},{"continuationItemRenderer":{}}]});
        let (records, partial) = parse_public(&list, false).unwrap();
        assert!(partial);
        assert_eq!(records[0].artist, "Sol");
        let items = serde_json::json!({"contents":{"singleColumnSearchResultsRenderer":{"sectionListRenderer":{
            "contents":[{"itemSectionRenderer":{"contents":[
              {"videoRenderer":{"videoId":"bbbbbbbbbbb","title":{"simpleText":"Sol - Corazón (reaction)"}}},
              {"videoRenderer":{"videoId":"aaaaaaaaaaa","title":{"simpleText":"Sol - Corazón (Official Video)"}}}]}}]
        }}}});
        assert_eq!(
            search_result(&records[0], &items).as_deref(),
            Some("aaaaaaaaaaa")
        );
    }
    #[test]
    fn youtube_links_and_mixes() {
        assert_eq!(
            video_id("https://youtu.be/Abc-123_456?t=10").as_deref(),
            Some("Abc-123_456")
        );
        assert!(video_id("http://www.youtube.com.example.org/watch?v=Abc-123_456").is_none());
        assert!(
            playlist_id("https://www.youtube.com/playlist?list=PL123456789&list=PL012345678")
                .is_none()
        );
        assert!(playlist_id("https://www.youtube.com/playlist?list=RDMM").is_none());
        assert!(playlist_id("file://youtube.com/watch?list=PL123456789").is_none());
        let (id, seed) =
            playlist_id("music.youtube.com/watch?v=Abc-123_456&amp;list=RDMM&start_radio=1")
                .unwrap();
        assert_eq!(id, "RDMM");
        assert_eq!(seed.as_deref(), Some("Abc-123_456"));
    }
    #[test]
    fn first_recording_wins_and_private_videos_are_skipped() {
        let data = serde_json::json!({"partial":true,"videos":[
           {"id":"Abc-123_456","title":"Bella - Azul [Official Music Video]","channel":"BellaVEVO"},
           {"id":"1234567890A","title":"Oro","channel":"Sol - Topic"},
           {"id":"1234567890B","title":"Azul (Lyrics)","channel":"Bella - Topic"},
           {"id":"1234567890C","title":"[Private video]","channel":"Anon"}
        ]});
        let (tracks, partial) = imported(&data).unwrap();
        assert!(partial);
        assert_eq!(tracks.len(), 2);
        assert_eq!(&tracks[0].youtube, "Abc-123_456");
        assert_eq!(&tracks[0].title, "Azul");
        assert_eq!(&tracks[1].artist, "Sol");
    }
}
