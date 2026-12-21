//! Only YouTube identifiers are extracted from pasted links. All upstream
//! destinations are fixed and public playlist requests send no user account.
use super::*;

mod picks;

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
    Ok(search_videos(track, token, api_key)?.into_iter().next())
}

fn terms(track: &Track) -> String {
    format!("{} {}", track.title, track.artist)
        .replace(['"', '“', '”'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn search_videos(
    track: &Track,
    token: Option<&str>,
    api_key: Option<&str>,
) -> Response<Vec<String>> {
    let query = terms(track);
    let mut req = client()?
        .get("https://youtube.googleapis.com/youtube/v3/search")
        .query(&[
            ("part", "snippet"),
            ("type", "video"),
            ("q", query.as_str()),
            ("maxResults", "15"),
            ("order", "relevance"),
            (
                "fields",
                "items(id/videoId,snippet(title,channelTitle,liveBroadcastContent))",
            ),
        ]);
    if let Some(token) = token {
        req = req.bearer_auth(token)
    }
    if let Some(key) = api_key {
        req = req
            .header("X-Goog-Api-Key", key)
            .query(&[("videoEmbeddable", "true"), ("videoSyndicated", "true")]);
    }
    let data = json(req)?;
    Ok(api_videos(track, &data))
}

fn api_videos(track: &Track, data: &Value) -> Vec<String> {
    ranked(
        track,
        rows(&data["items"]).iter().take(15).filter_map(|item| {
            let info = &item["snippet"];
            if matches!(
                info["liveBroadcastContent"].as_str(),
                Some("upcoming" | "live")
            ) {
                return None;
            }
            Some((
                result_id(&item["id"]["videoId"])?,
                &info["title"],
                &info["channelTitle"],
            ))
        }),
    )
}

// API fields must be bare IDs, even though the manual input also accepts links.
fn result_id(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| s.len() == 11 && safe_id(s))
}

fn exact_video(track: &Track, name: &Value, channel: &Value) -> bool {
    let Some(name) = name.as_str() else {
        return false;
    };
    let channel = channel.as_str().unwrap_or_default();
    if name.len() > 1024 || channel.len() > 1024 {
        return false;
    }
    let (artist, title) = key(track);
    if artist.is_empty() || title.is_empty() {
        return false;
    }
    let raw = clean(&cleaned_title(&discovery::unescape(name)));
    let owner = clean(&discovery::unescape(channel)).replace(' ', "");
    let compact = artist.replace(' ', "");
    let owned = owner == compact
        || ["topic", "vevo", "official", "oficial", "music"]
            .into_iter()
            .any(|suffix| owner.strip_suffix(suffix) == Some(compact.as_str()));
    let matches = |text: &str| {
        (owned && text == title)
            || text == format!("{artist} {title}")
            || text == format!("{title} {artist}")
    };
    matches(&raw)
        || credited::credited(track, name, channel)
        || [
            " official music video",
            " official video",
            " official audio",
            " video oficial",
            " audio oficial",
            " video musical oficial",
        ]
        .into_iter()
        .any(|suffix| raw.strip_suffix(suffix).is_some_and(matches))
}

// Rank only credited, matching recordings. Use the web's preference for
// short artist-owned uploads and lyrics, retaining provider order on ties.
fn ranked<'a>(
    track: &Track,
    videos: impl Iterator<Item = (&'a str, &'a Value, &'a Value)>,
) -> Vec<String> {
    let (_, wanted, _) = credited::identity(&track.artist, &track.title);
    let mut matches = Vec::new();
    let mut seen = HashSet::new();
    for (id, name, channel) in videos {
        let Some(title) = name.as_str().filter(|s| !s.is_empty() && s.len() <= 1024) else {
            continue;
        };
        let owner = channel.as_str().unwrap_or_default();
        if owner.len() > 1024 || !seen.insert(id) {
            continue;
        }
        let owned = credited::owned(track, owner);
        let rank = if exact_video(track, name, channel) {
            let text = credited::clean(&discovery::unescape(title));
            let extra = format!(" {text} ").replacen(&format!(" {wanted} "), " ", 1);
            let lyrics = extra
                .split_whitespace()
                .any(|s| matches!(s, "lyric" | "lyrics" | "letra" | "letras"));
            if owned
                && (text == wanted
                    || (!lyrics && (extra.contains("official") || extra.contains("audio only")))
                    || extra.trim() == "remastered")
            {
                0
            } else if lyrics {
                1
            } else {
                2
            }
        } else if credited::credited_live(track, title, owner) {
            3
        } else if credited::loose(track, title, owner) {
            4
        } else {
            continue;
        };
        let key = if rank < 3 {
            (rank, !owned, title.trim().encode_utf16().count())
        } else {
            (rank, false, 0)
        };
        matches.push((key, id));
    }
    matches.sort_by_key(|(key, _)| *key);
    matches
        .into_iter()
        .take(10)
        .map(|(_, id)| id.to_owned())
        .collect()
}

// Only use metadata for declared IDs, never undeclared suggestions.
fn search_results(track: &Track, data: &Value) -> Vec<String> {
    candidates(track, data, false)
}

fn candidates(track: &Track, data: &Value, exact_only: bool) -> Vec<String> {
    let Some(primary) = result_id(&data["id"]) else {
        return vec![];
    };
    let ids = std::iter::once(primary).chain(
        rows(&data["alternatives"])
            .iter()
            .take(19)
            .filter_map(result_id),
    );
    ranked(
        track,
        ids.filter_map(|id| {
            let row = rows(&data["candidates"])
                .iter()
                .take(20)
                .find(|row| result_id(&row["id"]) == Some(id))?;
            if exact_only && !exact_video(track, &row["title"], &row["channel"]) {
                return None;
            }
            Some((id, &row["title"], &row["channel"]))
        }),
    )
}

#[cfg(test)]
fn search_result(track: &Track, data: &Value) -> Option<String> {
    search_results(track, data).into_iter().next()
}

fn public_search_request(track: &Track) -> Response<RequestBuilder> {
    let query = terms(track);
    Ok(client()?
        .get("https://www.youtube.com/results")
        .query(&[("search_query", query.as_str())])
        // Decline the consent page in Europe. No account or history is sent.
        .header("Cookie", "SOCS=CAI"))
}

/// Videos in the main column of a YouTube results page, in the shape of
/// the Sonexo API answer: an ID, alternatives and their titles and channels.
/// Ads, shelves, playlists, Shorts and upcoming premieres are skipped.
fn search_page(page: &Value) -> Value {
    let contents = &page["contents"];
    let main = if contents["twoColumnSearchResultsRenderer"].is_object() {
        &contents["twoColumnSearchResultsRenderer"]["primaryContents"]
    } else if contents["singleColumnSearchResultsRenderer"].is_object() {
        &contents["singleColumnSearchResultsRenderer"]
    } else {
        contents
    };
    let sections = rows(&main["sectionListRenderer"]["contents"]);
    let mut candidates: Vec<Value> = vec![];
    'sections: for section in sections {
        for item in rows(&section["itemSectionRenderer"]["contents"]) {
            let v = &item["videoRenderer"];
            let Some(id) = result_id(&v["videoId"]) else {
                continue;
            };
            if v["upcomingEventData"].is_object()
                || v["isPlayable"] == Value::Bool(false)
                || v["navigationEndpoint"]["commandMetadata"]["webCommandMetadata"]["url"]
                    .as_str()
                    .is_some_and(|url| url.starts_with("/shorts/"))
                || candidates.iter().any(|c| c["id"] == id)
            {
                continue;
            }
            let title = field(&v["title"]);
            let mut channel = field(&v["ownerText"]);
            if channel.is_empty() {
                channel = field(&v["shortBylineText"]);
            }
            candidates.push(serde_json::json!({"id": id, "title": title, "channel": channel}));
            if candidates.len() == 20 {
                break 'sections;
            }
        }
    }
    let ids: Vec<&Value> = candidates.iter().map(|c| &c["id"]).collect();
    serde_json::json!({
        "id": ids.first().cloned().cloned().unwrap_or(Value::Null),
        "alternatives": ids.iter().skip(1).cloned().cloned().collect::<Vec<_>>(),
        "candidates": candidates,
    })
}

/// One final lookup when a bundled video or Art Track was rejected. Do
/// not repeat the original search, request a user's credentials, or swap
/// a rejected studio recording for a live or loosely related title.
pub(crate) fn replacement_videos(track: &Track) -> Response<Vec<String>> {
    let page = initial_data(public_search_request(track)?)?;
    Ok(candidates(track, &search_page(&page), true))
}

fn public_video_request(track: &Track) -> Response<RequestBuilder> {
    let mut req = client()?
        .get("https://www.sonexo.app/api/youtube")
        .timeout(Duration::from_millis(6800))
        .query(&[
            ("artist", track.artist.trim()),
            ("title", track.title.trim()),
            ("details", "1"),
            ("search", "1"),
        ]);
    if let Some(mbid) = track
        .id
        .strip_prefix("mb:")
        .and_then(|id| id.rsplit(':').next())
        .filter(|id| discovery::is_uuid(id))
    {
        req = req.query(&[("mbid", mbid)]);
    }
    Ok(req)
}

pub fn youtube(track: &Track) -> Response<String> {
    youtube_candidates(track)?
        .into_iter()
        .next()
        .ok_or_else(|| "No se encontró un video".into())
}

/// Keep alternatives for the embedded player. An explicit ID always starts
/// first and never makes a network request while building this list.
pub fn youtube_candidates(track: &Track) -> Response<Vec<String>> {
    let saved = video_id(&track.youtube);
    if saved.is_none()
        && [&track.artist, &track.title].iter().any(|s| {
            s.encode_utf16().count() > 200 || s.chars().any(char::is_control) || clean(s).is_empty()
        })
    {
        return Err("Artista o título no válido".into());
    }
    if let Some(first) = saved.or_else(|| local_video(track).map(str::to_owned)) {
        let mut ids = vec![first];
        for id in picks::ids(track) {
            if !ids.iter().any(|v| v == id) {
                ids.push(id.to_owned());
            }
        }
        return Ok(ids);
    }
    if let Ok(key) = std::env::var("SONEXO_YOUTUBE_API_KEY") {
        if !key.trim().is_empty() {
            match search_videos(track, None, Some(key.trim())) {
                Ok(ids) if !ids.is_empty() => return Ok(ids),
                Err(e) if is_limited(&e) => return Err(e),
                _ => {}
            }
        }
    }
    // Search YouTube directly first. Sonexo can return a browser challenge.
    let direct = initial_data(public_search_request(track)?).map(|page| search_page(&page));
    if let Ok(data) = &direct {
        let ids = search_results(track, data);
        if !ids.is_empty() {
            return Ok(ids);
        }
    }
    match json(public_video_request(track)?) {
        Ok(data) => {
            let ids = search_results(track, &data);
            if ids.is_empty() {
                Err("No se encontró un video".into())
            } else {
                Ok(ids)
            }
        }
        Err(e) if is_limited(&e) => Err(e),
        Err(_) if direct.is_ok() => Err("No se encontró un video".into()),
        Err(e) => Err(direct.err().unwrap_or(e)),
    }
}

// Topic metadata is a strong hint, not a promise about the pixels in a video.
// Keep this stricter than exact_video: stripping "(Official Video)" here would
// silently select the very clip the listener wanted to avoid.
fn topic_recording(track: &Track, title: &Value, channel: &Value) -> bool {
    let (Some(title), Some(channel)) = (title.as_str(), channel.as_str()) else {
        return false;
    };
    if title.len() > 1024 || channel.len() > 1024 {
        return false;
    }
    let channel = discovery::unescape(channel).replace(['–', '—'], "-");
    let Some((owner, suffix)) = channel.rsplit_once(" - ") else {
        return false;
    };
    let (artist, song) = key(track);
    let title = discovery::unescape(title);
    suffix.trim().eq_ignore_ascii_case("topic")
        && !artist.is_empty()
        && !song.is_empty()
        && (clean(owner) == artist || credited::clean(owner) == credited::lead(&track.artist))
        && same_recording(track, &title)
        && cleaned_title(&title) == title
}

/// Decorations that name the same studio recording on an Art Track. Live,
/// remix, acoustic, sped-up and similar versions are never in this list.
fn same_edition(tag: &str) -> bool {
    let words: Vec<&str> = tag.split_whitespace().collect();
    let year = |w: &str| w.len() == 4 && w.bytes().all(|b| b.is_ascii_digit());
    match words.as_slice() {
        [w] => matches!(*w, "remaster" | "remastered" | "mono" | "stereo"),
        [a, b] => {
            (year(a) && matches!(*b, "remaster" | "remastered" | "mix" | "version"))
                || (matches!(*a, "remastered" | "remaster") && (year(b) || *b == "version"))
                || matches!(
                    (*a, *b),
                    ("single", "version")
                        | ("album", "version")
                        | ("radio", "edit")
                        | ("mono", "version")
                        | ("stereo", "version")
                        | ("original", "version")
                )
        }
        [a, b, c] => {
            (*a == "remastered" && *b == "in" && year(c))
                || (year(a) && matches!(*b, "remaster" | "remastered") && *c == "version")
                || (matches!(*a, "digitally") && *b == "remastered" && year(c))
        }
        _ => false,
    }
}

/// Remove trailing "(…)", "[…]" or " - …" groups that only name the same
/// recording, and featured-artist credits inside the title.
fn base_title(title: &str) -> String {
    let mut rest = title.trim().replace(['–', '—'], "-");
    loop {
        let trimmed = rest.trim_end();
        let tail = if trimmed.ends_with([')', ']']) {
            trimmed
                .rfind(['(', '['])
                .map(|pos| (pos, &trimmed[pos + 1..trimmed.len() - 1]))
        } else {
            trimmed.rfind(" - ").map(|pos| (pos, &trimmed[pos + 3..]))
        };
        match tail {
            Some((pos, tag)) if pos > 0 && same_edition(&clean(tag)) => {
                rest = trimmed[..pos].to_owned();
            }
            _ => break,
        }
    }
    credited::identity("", &rest).1
}

/// The same studio recording, allowing remaster, edition and featured
/// artist differences between the catalog and the Art Track title.
fn same_recording(track: &Track, found: &str) -> bool {
    let (_, a, guest_a) = credited::identity(&track.artist, &track.title);
    let (_, b, guest_b) = credited::identity("", found);
    if !guest_a.is_empty() && !guest_b.is_empty() && guest_a != guest_b {
        return false;
    }
    if a.is_empty() || b.is_empty() {
        return false;
    }
    a == b || {
        let (a, b) = (base_title(&track.title), base_title(found));
        !a.is_empty() && a == b
    }
}

fn topic_candidate(track: &Track, data: &Value) -> Option<String> {
    let primary = result_id(&data["id"])?;
    std::iter::once(primary)
        .chain(
            rows(&data["alternatives"])
                .iter()
                .take(9)
                .filter_map(result_id),
        )
        .find(|id| {
            rows(&data["candidates"]).iter().take(10).any(|row| {
                result_id(&row["id"]) == Some(*id)
                    && topic_recording(track, &row["title"], &row["channel"])
            })
        })
        .map(str::to_owned)
}

// Artist, recording, Topic ID, optional corresponding catalog video.
// sr3m/sonexo src/data/youtube.js (youtubePicks + catalogVideoInfo, MIT).
// YouTube oEmbed additionally confirmed Thornhill - Topic and Wham! - Topic
// for Arkangel and Last Christmas. Alternative order alone proves nothing.
const LOCAL_MUSIC: &[(&str, &str, &str, Option<&str>)] = &[
    // YouTube oEmbed title and author_name checked for each Topic ID.
    // Spiritbox - Topic and the label's official upload (riserecords).
    ("Spiritbox", "Hurt You", "WSxIJvWqXC0", Some("ots5los164Q")),
    (
        "Favorite Weapon",
        "Thorn",
        "_RQ5jS_Lr6E",
        Some("efuUry7MY0w"),
    ),
    (
        "Thornhill",
        "Leather Wings",
        "B3JOUQ_vSEc",
        Some("pvW1_cgwgw0"),
    ),
    // Over and Over / Iris: The Goo Goo Dolls - Topic, official clips
    // under Goo Goo Dolls. Treat You Better: Shawn Mendes - Topic / VEVO.
    (
        "The Goo Goo Dolls",
        "Over and Over",
        "nc0VH_UuOCA",
        Some("OJG0EXOVqpE"),
    ),
    (
        "The Goo Goo Dolls",
        "Iris",
        "Dy_eP-mqWow",
        Some("NdYWuo9OFAw"),
    ),
    (
        "Shawn Mendes",
        "Treat You Better",
        "Mnhq1n6MSgk",
        Some("lY2yjAdbvdQ"),
    ),
    ("Shawn Mendes", "Treat You Better", "qSay_8xzijg", None),
    ("Sia", "Snowman", "ZSRzCbpIxZo", Some("J_QGZspO4gg")),
    ("Thornhill", "Arkangel", "87DbU_dHJTg", Some("ew04Md9YUvk")),
    (
        "Thornhill",
        "Blue Velvet",
        "T0Ubfweiaxc",
        Some("9Ty32V6ja0Q"),
    ),
    (
        "Thornhill",
        "The Hellfire Club",
        "bHy1CZjLi34",
        Some("cEfhtQFaLqU"),
    ),
    (
        "Wham!",
        "Last Christmas",
        "STuLEs-QOi4",
        Some("E8gmARGvPlI"),
    ),
    ("ERRA", "Vanish Canvas", "UC0gsXvs2OQ", Some("W9Mr0Z8nIHg")),
    (
        "Caramelos de Cianuro",
        "Verano",
        "b10jbEc-1jo",
        Some("lvOqPo8T-Uo"),
    ),
    (
        "Mac DeMarco",
        "Treat Her Better",
        "wUiFHn2hPdc",
        Some("wCA7Rq0EBU4"),
    ),
    ("Drake", "Dust", "cdpofb3Pzx8", Some("9Qpe2qlERWY")),
    (
        "Drake",
        "Whisper My Name",
        "m1R221hG4J8",
        Some("YhUqxWR4mnE"),
    ),
    ("Drake", "Shabang", "alREBKH_AJg", Some("MoR47PedfaU")),
    (
        "Drake",
        "Burning Bridges",
        "x9vAtL3ghUI",
        Some("bpD-JVy2zV4"),
    ),
    (
        "Drake",
        "National Treasures",
        "sfDPlxAQ_vM",
        Some("JffHTWti1es"),
    ),
    (
        "Drake",
        "What Did I Miss?",
        "85stUoBMbcY",
        Some("weU76DGHKU0"),
    ),
    ("Drake", "Plot Twist", "XLjHztmFhnQ", Some("QW29Ly55Kvs")),
    (
        "Drake",
        "Make Them Remember",
        "OzSX0r2JJ_Q",
        Some("Nq5bP2RdZ6A"),
    ),
    ("Drake", "Don’t Worry", "fH5j1LX4C-U", Some("e3Td8oVfhjs")),
    // These recordings already use their Topic ID in the native catalog.
    // oEmbed credits John Lennon - Topic (Remastered 2010) and Paul
    // McCartney - Topic (Edited Version / Remastered 2011). Preserve
    // the exact catalog credits instead of ignoring editions globally.
    (
        "John Lennon, The Plastic Ono Band, Yoko Ono & The Harlem Community Choir",
        "Happy Xmas (War Is Over)",
        "s8jtfgvSCJ4",
        None,
    ),
    (
        "Paul McCartney",
        "Wonderful Christmastime (Edited Version)",
        "2TfWo3GsIII",
        None,
    ),
    ("Arctic Monkeys", "No. 1 Party Anthem", "mGUjVbsYG6E", None),
    ("Mac DeMarco", "Goodbye Weekend", "ZM8mlA_P8-I", None),
    ("Mac DeMarco", "Let My Baby Stay", "cGNZGp1BaMA", None),
    ("M83", "Year One, One UFO", "_No8J08lGnQ", None),
    ("Drake", "Make Them Pay", "XSiEA19SeNE", None),
    ("Drake", "B’s On The Table", "IrOTmo_OTUo", None),
    ("Drake", "2 Hard 4 The Radio", "Q8eOdXdSxJQ", None),
    ("Drake", "Firm Friends", "6xQgI_e9VMg", None),
    ("Bobby Helms", "Jingle Bell Rock", "Z0ajuTaHBtM", None),
    (
        "Caramelos de Cianuro",
        "El Último Polvo",
        "95IqxappWs8",
        None,
    ),
    (
        "KAROL G, Judeline & rusowsky",
        "BbY WOW",
        "ljAH6jNaApU",
        None,
    ),
    // Additional public references for songs imported without a native ID.
    // Preserve edition labels, even when the upstream picks group them.
    ("Shakira", "Antología", "ZGsjpuUrKGc", None),
    ("a-ha", "Take on Me", "HzdD8kbDzZA", Some("djV11Xbc914")),
    (
        "Queen",
        "Bohemian Rhapsody",
        "BSTsnWoslP4",
        Some("fJ9rUzIMcZQ"),
    ),
    (
        "Wham!",
        "Everything She Wants",
        "7clk5w5g6bE",
        Some("Yf_Lwe6p-Cg"),
    ),
    (
        "Wham!",
        "Everything She Wants (Remastered)",
        "OtVuivhlwEg",
        None,
    ),
    (
        "Fleetwood Mac",
        "Dreams (2004 Remaster)",
        "swJOIjjW69U",
        None,
    ),
    (
        "Fleetwood Mac",
        "Dreams (2004 Remaster)",
        "5oWyMakvQew",
        None,
    ),
    ("Drake", "Firm Friends", "nZttjylChnI", None),
    (
        "Drake",
        "Ran To Atlanta",
        "KrKeZZafngg",
        Some("ipOSrQNrp1U"),
    ),
    (
        "Caramelos de Cianuro",
        "El Último Polvo",
        "8-ZlpD71rhg",
        None,
    ),
    (
        "Caramelos de Cianuro",
        "Último Polvo (En Vivo)",
        "0h5sUDrJm2Y",
        None,
    ),
    (
        "Martin Garrix",
        "This Dream of You",
        "nV2_ehKrjHg",
        Some("zzCGlkpn3Vc"),
    ),
    (
        "Martin Garrix",
        "Catharina",
        "IQhkoEX-ju4",
        Some("G00dmXhboaw"),
    ),
    (
        "Ytram, Elderbrook & Martin Garrix",
        "Fire",
        "HutrjE2GLcM",
        None,
    ),
    ("Martin Garrix & Zedd", "Follow", "kHDoNY3d3UU", None),
    (
        "Martin Garrix & Sentinel",
        "Hurricane (feat. Bonn)",
        "WOs7XrWpqCE",
        None,
    ),
    (
        "Martin Garrix",
        "We Are The People (feat. Bono & The Edge) [Official UEFA EURO 2020 Song]",
        "VjPXdubfIG8",
        None,
    ),
];

fn local_recording(track: &Track) -> Option<(&'static str, Option<&'static str>)> {
    let id = if track.youtube.trim().is_empty() {
        None
    } else {
        Some(video_id(&track.youtube)?)
    };
    let (artist, title) = key(track);
    // Only these specific artist credits differ between the native store
    // and the verified source. Do not drop "The" or featured artists globally.
    let artist = match (artist.as_str(), title.as_str()) {
        ("goo goo dolls", _) => "the goo goo dolls",
        ("drake future molly santana", "ran to atlanta") => "drake",
        (name, _) => name,
    };
    // A pasted ID may designate a different version. Never fall back to
    // matching just its name when the ID is present but unrecognized.
    LOCAL_MUSIC.iter().find_map(|&(owner, song, topic, clip)| {
        if let Some(id) = id.as_deref() {
            if id != topic && Some(id) != clip {
                return None;
            }
        }
        let artist_ok = (id.is_some() && track.artist.trim().is_empty()) || artist == clean(owner);
        let title_ok = (id.is_some() && track.title.trim().is_empty()) || title == clean(song);
        (artist_ok && title_ok).then_some((topic, clip))
    })
}

fn local_music(track: &Track) -> Option<&'static str> {
    local_recording(track)
        .map(|(topic, _)| topic)
        .or_else(|| picks::topic(track))
}

/// Resolve a public video locally for normal playback or as an alternative
/// to an unavailable Topic track. The caller owns explicit user overrides.
pub fn local_video(track: &Track) -> Option<&'static str> {
    if let Some((topic, clip)) = local_recording(track) {
        return Some(clip.unwrap_or(topic));
    }
    if !track.youtube.trim().is_empty() {
        return None;
    }
    // Imported recordings can also match a single unambiguous reference in
    // the bundled catalog. Build this small index once, on the lookup worker.
    use std::collections::HashMap;
    type Videos = HashMap<(String, String), Option<String>>;
    static VIDEOS: OnceLock<Videos> = OnceLock::new();
    let catalog = VIDEOS.get_or_init(|| {
        let mut videos = Videos::new();
        for entry in crate::catalog::load() {
            let Some(id) = video_id(&entry.youtube) else {
                continue;
            };
            videos
                .entry(key(&entry))
                .and_modify(|old| {
                    if old.as_ref() != Some(&id) {
                        *old = None;
                    }
                })
                .or_insert(Some(id));
        }
        videos
    });
    catalog
        .get(&key(track))
        .and_then(Option::as_deref)
        .or_else(|| picks::ids(track).next())
}

/// Resolve an Art Track independently of the user's normal video choice.
/// Only the official visible YouTube player receives the resulting ID.
pub fn youtube_music(track: &Track) -> Response<String> {
    use std::{collections::HashMap, sync::Mutex, time::Instant};
    // Art Tracks found during this run. A hit keeps the same cover for the
    // whole session; a miss is retried after half an hour.
    type Found = HashMap<(String, String, String), (Option<String>, Instant)>;
    static FOUND: OnceLock<Mutex<Found>> = OnceLock::new();
    let cache = FOUND.get_or_init(Default::default);
    let id = (
        track.artist.clone(),
        track.title.clone(),
        track.youtube.clone(),
    );
    if let Ok(found) = cache.lock() {
        match found.get(&id) {
            Some((Some(video), _)) => return Ok(video.clone()),
            Some((None, at)) if at.elapsed() < Duration::from_secs(1800) => {
                return Err("No se encontró una versión de YouTube Music con portada".into())
            }
            _ => {}
        }
    }
    let api = std::env::var("SONEXO_YOUTUBE_API_KEY").ok();
    let result = find_music(track, api.as_deref(), json);
    // Only cache definite answers, never network failures or cooldowns.
    let definite = match &result {
        Ok(_) => true,
        Err(e) => e.starts_with("No se encontró"),
    };
    if definite {
        if let Ok(mut found) = cache.lock() {
            if found.len() >= 2000 {
                found.clear();
            }
            found.insert(id, (result.as_ref().ok().cloned(), Instant::now()));
        }
    }
    result
}

fn find_music(
    track: &Track,
    api_key: Option<&str>,
    mut fetch: impl FnMut(RequestBuilder) -> Response<Value>,
) -> Response<String> {
    if [&track.artist, &track.title]
        .iter()
        .any(|s| s.encode_utf16().count() > 200 || s.chars().any(char::is_control))
    {
        return Err("Artista o título no válido".into());
    }
    if let Some(id) = local_music(track) {
        return Ok(id.to_owned());
    }
    if clean(&track.artist).is_empty() || clean(&track.title).is_empty() {
        return Err("Artista o título no válido".into());
    }
    // At most two metadata requests. Propagate failures (including cooldowns)
    // immediately. A successful lookup with no suitable track can try one
    // additional source. The public request never sees the user's API key.
    let data = fetch(public_video_request(track)?)?;
    if let Some(id) = topic_candidate(track, &data) {
        return Ok(id);
    }
    if let Some(key) = api_key.map(str::trim).filter(|key| !key.is_empty()) {
        let query = format!("{} {} Topic", track.artist.trim(), track.title.trim());
        let request = client()?
            .get("https://youtube.googleapis.com/youtube/v3/search")
            .timeout(Duration::from_secs(5))
            .header("X-Goog-Api-Key", key)
            .query(&[
                ("part", "snippet"),
                ("type", "video"),
                ("q", query.as_str()),
                ("maxResults", "15"),
                ("videoEmbeddable", "true"),
                ("videoSyndicated", "true"),
                (
                    "fields",
                    "items(id/videoId,snippet(title,channelTitle,liveBroadcastContent))",
                ),
            ]);
        let results = fetch(request)?;
        for row in rows(&results["items"]).iter().take(15) {
            let Some(id) = result_id(&row["id"]["videoId"]) else {
                continue;
            };
            let info = &row["snippet"];
            if info["liveBroadcastContent"] == "none"
                && topic_recording(track, &info["title"], &info["channelTitle"])
            {
                return Ok(id.to_owned());
            }
        }
    } else if let Some(id) = video_id(&track.youtube) {
        // Never play a saved video on trust. Verify an otherwise unknown ID
        // against YouTube's metadata, without loading a watch page or HTML.
        let known = rows(&data["candidates"]).iter().take(10).any(|row| {
            result_id(&row["id"]) == Some(id.as_str())
                && row["channel"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty())
                && row["title"].as_str().is_some_and(|s| !s.trim().is_empty())
        });
        if !known {
            let watch = format!("https://www.youtube.com/watch?v={id}");
            let request = client()?
                .get("https://www.youtube.com/oembed")
                .timeout(Duration::from_secs(4))
                .query(&[("url", watch.as_str()), ("format", "json")]);
            let info = fetch(request)?;
            if info["type"] == "video"
                && info["provider_name"] == "YouTube"
                && topic_recording(track, &info["title"], &info["author_name"])
            {
                return Ok(id);
            }
        }
    }
    Err("No se encontró una versión de YouTube Music con portada".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verified_music_ids_resolve_locally_without_changing_the_selected_video() {
        let mut ids = HashSet::new();
        for &(artist, title, topic, clip) in LOCAL_MUSIC {
            for id in [Some(topic), clip].into_iter().flatten() {
                assert_eq!(video_id(id).as_deref(), Some(id));
                assert!(ids.insert(id), "duplicate recording ID: {id}");
                let track = Track {
                    artist: artist.into(),
                    title: title.into(),
                    youtube: id.into(),
                    ..Default::default()
                };
                assert_eq!(
                    find_music(&track, Some("fixture"), |_| panic!("unexpected request")).unwrap(),
                    topic
                );
                assert_eq!(youtube(&track).unwrap(), id);
            }
        }
    }

    #[test]
    fn invited_recordings_with_or_without_a_clip_skip_music_requests() {
        for (artist, title, clip, topic) in [
            (
                "Shawn Mendes",
                "Treat You Better",
                "lY2yjAdbvdQ",
                "Mnhq1n6MSgk",
            ),
            (
                "The Goo Goo Dolls",
                "Over and Over",
                "OJG0EXOVqpE",
                "nc0VH_UuOCA",
            ),
            (
                "Goo Goo Dolls",
                "Over and Over",
                "OJG0EXOVqpE",
                "nc0VH_UuOCA",
            ),
            ("The Goo Goo Dolls", "Iris", "NdYWuo9OFAw", "Dy_eP-mqWow"),
            ("Sia", "Snowman", "J_QGZspO4gg", "ZSRzCbpIxZo"),
            (
                "Drake, Future & Molly Santana",
                "Ran To Atlanta",
                "ipOSrQNrp1U",
                "KrKeZZafngg",
            ),
            ("Thornhill", "Arkangel", "ew04Md9YUvk", "87DbU_dHJTg"),
            ("Drake", "Dust", "9Qpe2qlERWY", "cdpofb3Pzx8"),
            ("Drake", "Shabang", "MoR47PedfaU", "alREBKH_AJg"),
            ("Wham!", "Last Christmas", "E8gmARGvPlI", "STuLEs-QOi4"),
        ] {
            for youtube in [String::new(), format!("https://youtu.be/{clip}")] {
                let track = Track {
                    artist: artist.into(),
                    title: title.into(),
                    youtube,
                    ..Default::default()
                };
                assert_eq!(
                    find_music(&track, None, |_| panic!("network")).unwrap(),
                    topic
                );
                assert_eq!(local_video(&track), Some(clip));
                assert_eq!(super::youtube(&track).unwrap(), clip);
            }
        }
    }

    #[test]
    fn default_topic_can_choose_the_video_and_manual_links_remain_authoritative() {
        let catalog = crate::catalog::load();
        let mut shawn = catalog
            .iter()
            .find(|t| t.title == "Treat You Better")
            .unwrap()
            .clone();
        assert_eq!(shawn.youtube, "Mnhq1n6MSgk");
        assert_eq!(local_music(&shawn), Some("Mnhq1n6MSgk"));
        assert_eq!(local_video(&shawn), Some("lY2yjAdbvdQ"));
        shawn.youtube = "https://youtu.be/Abc-123_456".into();
        assert_eq!(local_video(&shawn), None);
        assert_eq!(youtube(&shawn).unwrap(), "Abc-123_456");

        let mut song = Track {
            artist: "Coldplay".into(),
            title: "The Scientist".into(),
            ..Default::default()
        };
        assert_eq!(local_video(&song), Some("RB-RcX5DS5A"));
        song.title.push_str(" (Live)");
        assert_eq!(local_video(&song), None);
    }

    #[test]
    fn music_does_not_substitute_a_known_id_for_a_different_edition() {
        for (artist, title, id) in [
            ("Another artist", "Arkangel", "ew04Md9YUvk"),
            ("Thornhill", "Arkangel (Live)", "ew04Md9YUvk"),
            ("Drake", "Dust", "MoR47PedfaU"),
            ("Drake", "Dust", "aaaaaaaaaaa"),
            ("Drake", "Dust", "https://example.org/9Qpe2qlERWY"),
            ("Drake", "Shabang (Remix)", ""),
            ("Fleetwood Mac", "Dreams", "swJOIjjW69U"),
            ("Caramelos de Cianuro", "El Último Polvo", "0h5sUDrJm2Y"),
            ("Sia", "Snowman", "AQMZT8pf1HQ"),
            ("", "Dust", ""),
            ("Drake", "", ""),
        ] {
            let track = Track {
                artist: artist.into(),
                title: title.into(),
                youtube: id.into(),
                ..Default::default()
            };
            assert_eq!(local_music(&track), None, "{artist} {title} {id}");
        }
    }

    fn music_track() -> Track {
        Track {
            artist: "Sol & Luna".into(),
            title: "Corazón".into(),
            youtube: "aaaaaaaaaaa".into(),
            ..Default::default()
        }
    }

    #[test]
    fn music_chooses_a_declared_topic_track_over_the_catalog_clip() {
        let track = music_track();
        let result = find_music(&track, Some("private-fixture"), |request| {
            let req = request.build().unwrap();
            assert_eq!(req.url().host_str(), Some("www.sonexo.app"));
            assert!(!req.headers().contains_key("x-goog-api-key"));
            assert!(!req.headers().contains_key("authorization"));
            Ok(serde_json::json!({
                "id":"aaaaaaaaaaa","alternatives":["bbbbbbbbbbb","ccccccccccc"],
                "candidates":[
                    {"id":"aaaaaaaaaaa","title":"Corazón","channel":"Sol & Luna"},
                    {"id":"bbbbbbbbbbb","title":"Corazón (Official Video)","channel":"Sol & Luna - Topic"},
                    {"id":"ccccccccccc","title":"Corazon","channel":"Sol &amp; Luna – Topic"}
                ]
            }))
        });
        assert_eq!(result.unwrap(), "ccccccccccc");
        assert_eq!(track.youtube, "aaaaaaaaaaa");
    }

    #[test]
    fn art_tracks_match_remasters_guests_and_the_lead_artist_only() {
        let track = |artist: &str, title: &str| Track {
            artist: artist.into(),
            title: title.into(),
            ..Default::default()
        };
        let yes =
            |t: &Track, title: &str, owner: &str| topic_recording(t, &title.into(), &owner.into());
        let beatles = track("The Beatles", "Let It Be");
        for title in [
            "Let It Be",
            "Let It Be (Remastered 2009)",
            "Let It Be - Remastered 2009",
            "Let It Be - 2009 Remaster",
            "Let It Be (Single Version)",
            "Let It Be [Mono]",
        ] {
            assert!(yes(&beatles, title, "The Beatles - Topic"), "{title}");
        }
        for title in [
            "Let It Be (Live)",
            "Let It Be - Live at the BBC",
            "Let It Be (Remix)",
            "Let It Be (Acoustic)",
            "Let It Be (Instrumental)",
            "Let It Be (Sped Up)",
            "Let It Be (Official Video)",
            "Let It Be Naked",
        ] {
            assert!(!yes(&beatles, title, "The Beatles - Topic"), "{title}");
        }
        let guests = track("Drake, Future & Molly Santana", "Ran To Atlanta");
        assert!(yes(&guests, "Ran To Atlanta", "Drake - Topic"));
        assert!(yes(
            &guests,
            "Ran To Atlanta (feat. Future)",
            "Drake - Topic"
        ));
        assert!(!yes(&guests, "Ran To Atlanta", "Future - Topic"));
        let feat = track(
            "Calvin Harris feat. Rihanna",
            "This Is What You Came For (feat. Rihanna)",
        );
        assert!(yes(
            &feat,
            "This Is What You Came For",
            "Calvin Harris - Topic"
        ));
        // Group names with "&" stay whole.
        let duo = track("Simon & Garfunkel", "The Boxer");
        assert!(yes(&duo, "The Boxer", "Simon & Garfunkel - Topic"));
        assert!(!yes(&duo, "The Boxer", "Simon - Topic"));
    }

    #[test]
    fn music_rejects_mismatches_and_undeclared_ids() {
        let track = music_track();
        for (title, owner) in [
            ("Corazón (Live)", "Sol & Luna - Topic"),
            ("Corazón Remix", "Sol & Luna - Topic"),
            ("Corazón", "Luna - Topic"),
            ("Corazón", "Sol & Luna VEVO"),
            ("Corazón", "Sol & Luna - Topic Extra"),
            ("Corazón", "Sol & Luna Topic"),
            ("Corazón", ""),
        ] {
            assert!(!topic_recording(&track, &title.into(), &owner.into()));
        }
        let result = find_music(&track, None, |_| {
            Ok(serde_json::json!({
                "id":"aaaaaaaaaaa", "alternatives":["https://youtu.be/bbbbbbbbbbb"],
                "candidates":[
                    {"id":"aaaaaaaaaaa","title":"Corazón","channel":"Sol & Luna VEVO"},
                    {"id":"bbbbbbbbbbb","title":"Corazón","channel":"Sol & Luna - Topic"}
                ]
            }))
        });
        assert!(result.is_err());
    }

    #[test]
    fn music_data_api_is_keyed_and_excludes_concert_streams() {
        let mut calls = 0;
        let id = find_music(&music_track(), Some("fixture"), |request| {
            calls += 1;
            let req = request.build().unwrap();
            assert!(!req.headers().contains_key("authorization"));
            if calls == 1 {
                return Ok(Value::Null);
            }
            assert_eq!(req.url().host_str(), Some("youtube.googleapis.com"));
            assert_eq!(req.headers()["x-goog-api-key"], "fixture");
            assert!(!req.url().as_str().contains("fixture"));
            assert!(req
                .url()
                .query_pairs()
                .any(|(k, v)| k == "videoEmbeddable" && v == "true"));
            Ok(serde_json::json!({"items":[
                {"id":{"videoId":"aaaaaaaaaaa"},"snippet":{"title":"Corazón","channelTitle":"Sol & Luna - Topic","liveBroadcastContent":"live"}},
                {"id":{"videoId":"bbbbbbbbbbb"},"snippet":{"title":"Corazón","channelTitle":"Sol & Luna - Topic","liveBroadcastContent":"none"}}
            ]}))
        });
        assert_eq!(id.unwrap(), "bbbbbbbbbbb");
        assert_eq!(calls, 2);
    }

    #[test]
    fn music_verifies_unknown_id_with_oembed_without_following_user_urls() {
        let mut track = music_track();
        track.youtube = "https://youtu.be/aaaaaaaaaaa?list=ignored".into();
        for owner in ["Sol & Luna - Topic", "Sol & Luna"] {
            let mut calls = 0;
            let result = find_music(&track, None, |request| {
                calls += 1;
                if calls == 1 {
                    return Ok(serde_json::json!({"id":null}));
                }
                let req = request.build().unwrap();
                assert_eq!(req.url().host_str(), Some("www.youtube.com"));
                assert_eq!(req.url().path(), "/oembed");
                assert!(!req.url().as_str().contains("ignored"));
                assert!(!req.headers().contains_key("authorization"));
                Ok(serde_json::json!({"provider_name":"YouTube","type":"video",
                    "title":"Corazón","author_name":owner}))
            });
            assert_eq!(result.is_ok(), owner.ends_with(" - Topic"));
            assert_eq!(calls, 2);
        }
    }

    #[test]
    fn music_stops_at_rate_limits_and_rejects_invalid_input_before_network() {
        let cooldown = limited_error("Sonexo", 38);
        let mut calls = 0;
        let result = find_music(&music_track(), Some("fixture"), |_| {
            calls += 1;
            Err(cooldown.clone())
        });
        assert_eq!(calls, 1);
        assert_eq!(result.unwrap_err(), cooldown);
        let mut invalid = music_track();
        invalid.title.clear();
        assert!(find_music(&invalid, None, |_| panic!("network")).is_err());
    }

    #[test]
    fn public_playlist_and_search_use_video_data_only() {
        let list = serde_json::json!({"contents":[{"playlistVideoRenderer":{
            "videoId":"aaaaaaaaaaa","title":{"runs":[{"text":"Sol - "},{"text":"Corazón"}]},
            "shortBylineText":{"simpleText":"SolVEVO"}}},{"continuationItemRenderer":{}}]});
        let (records, partial) = parse_public(&list, false).unwrap();
        assert!(partial);
        assert_eq!(records[0].artist, "Sol");
        let items = serde_json::json!({
            "id":"bbbbbbbbbbb","alternatives":["aaaaaaaaaaa"],"candidates":[
                {"id":"bbbbbbbbbbb","title":"Sol - Corazón (reaction)","channel":"Sol"},
                {"id":"aaaaaaaaaaa","title":"Sol - Corazón (Official Video)","channel":"Label"}
            ]
        });
        assert_eq!(
            search_result(&records[0], &items).as_deref(),
            Some("aaaaaaaaaaa")
        );
    }

    #[test]
    fn direct_video_needs_matching_metadata_and_a_declared_bare_id() {
        let track = Track {
            artist: "Sol".into(),
            title: "Corazón".into(),
            ..Default::default()
        };
        let mut data = serde_json::json!({
            "id":"aaaaaaaaaaa","alternatives":["bbbbbbbbbbb"],"candidates":[
                {"id":"aaaaaaaaaaa","title":"Corazón","channel":"Luna - Topic"},
                {"id":"bbbbbbbbbbb","title":"Sol - Corazón (Cover)","channel":"SolVEVO"},
                {"id":"ccccccccccc","title":"Sol - Corazón","channel":"Sol"}
            ]
        });
        assert_eq!(search_result(&track, &data), None);
        data["candidates"][1]["title"] = "Corazon".into();
        assert_eq!(search_result(&track, &data).as_deref(), Some("bbbbbbbbbbb"));
        data["candidates"][0]["channel"] = "Sol - Topic".into();
        assert_eq!(search_result(&track, &data).as_deref(), Some("aaaaaaaaaaa"));
        // Without a studio video, the artist's live take plays.
        let mut live = data.clone();
        live["candidates"][0]["channel"] = "Luna - Topic".into();
        live["candidates"][1]["title"] = "Sol - Corazón (Live)".into();
        assert_eq!(search_result(&track, &live).as_deref(), Some("bbbbbbbbbbb"));
        data["id"] = "https://youtu.be/aaaaaaaaaaa".into();
        assert_eq!(search_result(&track, &data), None);
        assert_eq!(
            search_result(&track, &serde_json::json!({"id":"aaaaaaaaaaa"})),
            None
        );
    }

    // Real network check: cargo test --release real_youtube -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_youtube_search_finds_videos() {
        for (artist, title) in [
            ("Loathe", "Theme"),
            ("Elevation Worship", "Another One (feat. Chris Brown)"),
            ("Elevation Worship", "Been So Good (feat. Tiffany Hudson)"),
            ("Elevation Worship", "Trust In God (feat. Chris Brown)"),
            (
                "Elevation Worship",
                "When Wind Meets Fire (feat. Chandler Moore)",
            ),
            ("Spiritbox", "Hurt You"),
            ("Tame Impala", "Nangs"),
        ] {
            let track = Track {
                artist: artist.into(),
                title: title.into(),
                ..Default::default()
            };
            std::thread::sleep(Duration::from_secs(5));
            let id = youtube(&track).unwrap_or_else(|e| panic!("{artist} - {title}: {e}"));
            assert_eq!(video_id(&id).as_deref(), Some(id.as_str()));
            println!("{artist} - {title}: {id}");
        }
    }
    #[test]
    fn a_youtube_results_page_gives_the_main_column_videos() {
        let video = |id: &str, title: &str, channel: &str| {
            serde_json::json!({"videoRenderer":{"videoId":id,
                "title":{"runs":[{"text":title}]},
                "ownerText":{"runs":[{"text":channel}]}}})
        };
        let page = serde_json::json!({"contents":{"twoColumnSearchResultsRenderer":{
        "primaryContents":{"sectionListRenderer":{"contents":[
            {"itemSectionRenderer":{"contents":[
                {"adSlotRenderer":{}},
                video("aaaaaaaaaaa", "Loathe - Theme (Reaction)", "Someone"),
                {"videoRenderer":{"videoId":"ddddddddddd","upcomingEventData":{},
                    "title":{"runs":[{"text":"Loathe - Theme"}]}}},
                video("bbbbbbbbbbb", "Loathe - Theme", "Loathe"),
                video("bad id", "Loathe - Theme", "Loathe"),
                video("ccccccccccc", "Theme", "Loathe - Topic")
            ]}}
        ]}}}}});
        let data = search_page(&page);
        assert_eq!(data["id"], "aaaaaaaaaaa");
        assert_eq!(
            data["alternatives"],
            serde_json::json!(["bbbbbbbbbbb", "ccccccccccc"])
        );
        assert_eq!(data["candidates"][1]["channel"], "Loathe");
        let track = Track {
            artist: "Loathe".into(),
            title: "Theme".into(),
            ..Default::default()
        };
        assert_eq!(
            search_results(&track, &data),
            ["ccccccccccc", "bbbbbbbbbbb"]
        );
        assert_eq!(search_page(&serde_json::json!({}))["id"], Value::Null);
    }
    #[test]
    fn rejected_video_can_find_official_audio_but_not_a_live_take_or_cover() {
        let t = Track {
            artist: "Morgan Wallen".into(),
            title: "Everything I Love".into(),
            ..Default::default()
        };
        let data = serde_json::json!({
            "id":"MEv4Hzf8Hhw",
            "alternatives":["IVdNtA0M2tM", "Q8RUBHlK4-A", "aaaaaaaaaaa"],
            "candidates":[
                {"id":"MEv4Hzf8Hhw","title":"Morgan Wallen - Everything I Love (Lyric Video)","channel":"Morgan Wallen"},
                {"id":"IVdNtA0M2tM","title":"Morgan Wallen - Everything I Love (Live)","channel":"Morgan Wallen"},
                {"id":"Q8RUBHlK4-A","title":"Morgan Wallen - Everything I Love (Audio Only)","channel":"Morgan Wallen"},
                {"id":"aaaaaaaaaaa","title":"Morgan Wallen - Everything I Love (Cover)","channel":"Someone else"}
            ]
        });
        assert_eq!(candidates(&t, &data, true), ["Q8RUBHlK4-A", "MEv4Hzf8Hhw"]);
    }

    #[test]
    fn rank_before_truncating_and_accept_single_column_search() {
        let track = Track {
            title: "Make Them Cry".into(),
            artist: "Drake".into(),
            ..Default::default()
        };
        let item = |id: &str, title: &str| {
            serde_json::json!({"videoRenderer":{
                "videoId":id, "title":{"simpleText": title},
                "ownerText":{"simpleText":"Drake"}
            }})
        };
        let mut cards = vec![item("other_song1", "Make Them Pay")];
        for i in 0..10 {
            cards.push(item(
                &format!("video_0000{i}"),
                "Drake - Make Them Cry (Official Audio)",
            ));
        }
        cards.push(item("uxNuuys19XE", "Make Them Cry"));
        let page = serde_json::json!({"contents":{"singleColumnSearchResultsRenderer":{
            "sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":cards}}]}
        }}});
        let ids = search_results(&track, &search_page(&page));
        assert_eq!(ids.len(), 10);
        assert_eq!(ids[0], "uxNuuys19XE");
        assert_eq!(ids[1], "video_00000");
        assert!(!ids.iter().any(|v| v == "other_song1"));
    }

    #[test]
    fn keyed_search_and_playlist_export_do_not_take_an_unrelated_first_hit() {
        let track = Track {
            title: "Another One (feat. Chris Brown)".into(),
            artist: "Elevation Worship".into(),
            ..Default::default()
        };
        let row = |id: &str, title: &str, owner: &str| {
            serde_json::json!({
                "id":{"videoId":id}, "snippet":{"title":title, "channelTitle":owner, "liveBroadcastContent":"none"}
            })
        };
        let data = serde_json::json!({"items":[
            row("aaaaaaaaaaa","Another One Bites the Dust", "Elevation Worship"),
            row("bbbbbbbbbbb","Another One", "FakeElevationWorshipCovers"),
            row("ccccccccccc","Another One (feat. Someone Else)", "Elevation Worship"),
            row("ddddddddddd","Another One (Remix)", "Elevation Worship"),
            row("eeeeeeeeeee","Another One (Live)", "Elevation Worship"),
            row("fffffffffff","Another One", "Elevation Worship - Topic")
        ]});
        assert_eq!(api_videos(&track, &data), ["fffffffffff", "eeeeeeeeeee"]);
    }

    #[test]
    fn music_keeps_versions_and_handles_non_ascii_before_a_credit() {
        let track = Track {
            title: "İz (feat. Selin)".into(),
            artist: "İpek feat. Selin".into(),
            ..Default::default()
        };
        let matched = |title: &str| topic_recording(&track, &title.into(), &"İpek - Topic".into());
        assert!(matched("İz ft. Selin"));
        assert!(!matched("İz ft. Emre"));
        assert!(!matched("İz ft. Selin - Live"));
        assert!(!matched("İz (feat. Selin Remix)"));
    }

    #[test]
    fn public_video_lookup_is_anonymous_and_saved_ids_skip_the_network() {
        let track = Track {
            artist: "Sol & Luna".into(),
            title: "Corazón".into(),
            youtube: "Abc-123_456".into(),
            ..Default::default()
        };
        assert_eq!(youtube(&track).unwrap(), "Abc-123_456");
        let req = public_video_request(&track).unwrap().build().unwrap();
        assert_eq!(
            req.url().origin().ascii_serialization(),
            "https://www.sonexo.app"
        );
        assert_eq!(req.url().path(), "/api/youtube");
        let fields = req
            .url()
            .query_pairs()
            .into_owned()
            .collect::<std::collections::HashMap<_, _>>();
        assert_eq!(fields.len(), 4);
        assert_eq!(fields["artist"], track.artist);
        assert_eq!(fields["title"], track.title);
        assert_eq!(fields["details"], "1");
        assert_eq!(fields["search"], "1");
        for header in ["authorization", "cookie", "x-goog-api-key"] {
            assert!(!req.headers().contains_key(header));
        }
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
