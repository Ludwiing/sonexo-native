//! On-demand artwork and preview metadata. The player opens the returned
//! Apple URL itself. Audio bytes never pass through these workers.
use serde_json::Value;
use std::{
    collections::{BTreeSet, HashMap, VecDeque},
    fmt::Write,
    sync::{mpsc, Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

pub enum Event {
    Cover(String, Vec<u8>),
    Preview(u64, Option<String>),
}

struct Selection {
    id: u64,
    album: String,
    number: u32,
    title: String,
    artist: String,
}

pub struct Media {
    previews: mpsc::Sender<Selection>,
    covers: mpsc::Sender<String>,
    events: mpsc::Receiver<Event>,
    // None while queued, then a short cooldown even on a failed request.
    requested: HashMap<String, Option<Instant>>,
}

impl Media {
    pub fn new() -> Self {
        let (output, events) = mpsc::sync_channel(8);
        let (covers, incoming) = mpsc::channel::<String>();
        let incoming = Arc::new(Mutex::new(incoming));
        for _ in 0..2 {
            let jobs = incoming.clone();
            let done = output.clone();
            thread::spawn(move || loop {
                // Release the queue lock before starting a transfer.
                let next = jobs.lock().unwrap_or_else(|e| e.into_inner()).recv();
                let Ok(url) = next else { break };
                let bytes = fetch(&url, Resource::Cover).unwrap_or_default();
                if done.send(Event::Cover(url, bytes)).is_err() {
                    break;
                }
            });
        }
        let (previews, jobs) = mpsc::channel::<Selection>();
        thread::spawn(move || {
            let mut cache = Catalog::default();
            while let Ok(first) = jobs.recv() {
                // A user may skip several songs during one network request.
                let current = jobs.try_iter().last().unwrap_or(first);
                let url = cache.resolve(&current, |url| fetch(url, Resource::Metadata));
                if output.send(Event::Preview(current.id, url)).is_err() {
                    break;
                }
            }
        });
        Self {
            previews,
            covers,
            events,
            requested: HashMap::new(),
        }
    }

    pub fn request_cover(&mut self, url: &str) {
        if let Some(until) = self.requested.get(url) {
            if until.is_none_or(|time| time > Instant::now()) {
                return;
            }
        }
        if Resource::Cover.accepts(url) && self.covers.send(url.to_owned()).is_ok() {
            self.requested.insert(url.to_owned(), None);
        }
    }

    pub fn preview(
        &mut self,
        request_id: u64,
        album_id: &str,
        number: u32,
        title: &str,
        artist: &str,
    ) {
        let _ = self.previews.send(Selection {
            id: request_id,
            album: album_id.to_owned(),
            number,
            title: title.to_owned(),
            artist: artist.to_owned(),
        });
    }

    pub fn poll(&mut self) -> Option<Event> {
        while let Ok(event) = self.events.try_recv() {
            if let Event::Cover(url, bytes) = &event {
                self.requested
                    .insert(url.clone(), Some(Instant::now() + Duration::from_secs(30)));
                if bytes.is_empty() {
                    continue;
                }
            }
            return Some(event);
        }
        None
    }
}

fn numeric(id: &str) -> bool {
    (1..=15).contains(&id.len()) && !id.starts_with('0') && id.bytes().all(|b| b.is_ascii_digit())
}

fn apple_id(value: &Value) -> Option<String> {
    let id = match value {
        Value::String(s) => s.clone(),
        _ => value.as_u64()?.to_string(),
    };
    numeric(&id).then_some(id)
}

// Only the ASCII DNS names used by Apple's catalog are allowed. Parsing the
// authority separately also excludes credentials, ports and lookalike domains.
fn https_parts(url: &str) -> Option<(&str, &str)> {
    if url.len() > 2048
        || url
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
    {
        return None;
    }
    let (host, rest) = url.strip_prefix("https://")?.split_once('/')?;
    if !host.split('.').all(|label| {
        !label.is_empty()
            && label
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    }) {
        return None;
    }
    Some((host, rest.split(['?', '#']).next()?))
}

fn preview_url(url: &str) -> bool {
    let Some((host, path)) = https_parts(url) else {
        return false;
    };
    let path = path.to_ascii_lowercase();
    [".itunes.apple.com", ".itunes.com", ".mzstatic.com"]
        .iter()
        .any(|s| host.ends_with(s))
        && [".m4a", ".aac", ".mp3"].iter().any(|s| path.ends_with(s))
}

#[derive(Clone, Copy)]
enum Resource {
    Cover,
    Metadata,
}

impl Resource {
    fn accepts(self, url: &str) -> bool {
        let Some((host, path)) = https_parts(url) else {
            return false;
        };
        match self {
            Self::Cover => host.ends_with(".mzstatic.com") && path.starts_with("image/thumb/"),
            Self::Metadata => host == "itunes.apple.com",
        }
    }
}

fn clean(s: &str) -> String {
    s.nfkd()
        .filter(|c| !is_combining_mark(*c) && !matches!(c, '\'' | '’'))
        .flat_map(char::to_lowercase)
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn title_parts(title: &str) -> (&str, &str) {
    for (open, close) in [(" (", ')'), (" [", ']')] {
        if let Some((base, suffix)) = title.strip_suffix(close).and_then(|s| s.rsplit_once(open)) {
            if let Some((prefix, guests)) = suffix.split_once(' ') {
                if matches!(
                    prefix.to_ascii_lowercase().as_str(),
                    "ft." | "feat." | "featuring"
                ) && !guests.trim().is_empty()
                {
                    return (base, guests);
                }
            }
        }
    }
    (title, "")
}

struct Recording {
    title: String,
    lead: String,
    guests: BTreeSet<String>,
}

impl Recording {
    // Apple sometimes places the same guests in the title or artist field.
    // Version qualifiers such as 'Live' and 'Remix' stay part of the title.
    fn new(title: &str, artist: &str) -> Option<Self> {
        let (base, guests) = title_parts(title.trim());
        let title = clean(base);
        if title.is_empty() || artist.trim().is_empty() {
            return None;
        }
        let mut credits = format!("{artist},{guests}").to_lowercase();
        for sep in [" & ", " x ", " feat. ", " ft. ", " featuring ", " and "] {
            credits = credits.replace(sep, ",");
        }
        let mut names = credits.split(',').map(clean).filter(|s| !s.is_empty());
        let lead = names.next()?;
        let guests = names.filter(|name| *name != lead).collect();
        Some(Self {
            title,
            lead,
            guests,
        })
    }
}

struct Song {
    album: String,
    number: u32,
    key: Recording,
    url: String,
}

fn songs(bytes: &[u8]) -> Option<Vec<Song>> {
    let data: Value = serde_json::from_slice(bytes).ok()?;
    Some(
        data["results"]
            .as_array()?
            .iter()
            .take(201)
            .filter_map(|row| {
                if row["kind"] != "song" {
                    return None;
                }
                let url = row["previewUrl"].as_str().filter(|s| preview_url(s))?;
                apple_id(&row["trackId"])?;
                Some(Song {
                    album: apple_id(&row["collectionId"])?,
                    number: row["trackNumber"]
                        .as_u64()
                        .and_then(|n| n.try_into().ok())
                        .unwrap_or(0),
                    key: Recording::new(row["trackName"].as_str()?, row["artistName"].as_str()?)?,
                    url: url.to_owned(),
                })
            })
            .collect(),
    )
}

fn best(query: &Selection, key: &Recording, songs: &[Song]) -> Option<String> {
    let pinned = numeric(&query.album);
    let mut picked = None;
    let mut score = None;
    for song in songs {
        if (pinned && song.album != query.album)
            || key.title != song.key.title
            || key.lead != song.key.lead
        {
            continue;
        }
        // Excerpted albums use local numbering. A number breaks ties but can
        // never substitute for a title, lead artist or pinned edition.
        let same_number = pinned && query.number != 0 && query.number == song.number;
        let full_credit = key.guests == song.key.guests;
        if !full_credit && !key.guests.is_empty() && !(song.key.guests.is_empty() && same_number) {
            continue;
        }
        let rank = (full_credit, same_number);
        if score.is_none_or(|old| rank > old) {
            picked = Some(&song.url);
            score = Some(rank);
        }
    }
    picked.cloned()
}

fn encode(term: &str) -> String {
    let mut result = String::new();
    for b in term.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            result.push(b as char);
        } else {
            let _ = write!(result, "%{b:02X}");
        }
    }
    result
}

#[derive(Debug)]
enum Error {
    Unavailable,
    Limited,
}

type Response = Result<Vec<u8>, Error>;

#[derive(Default)]
struct Catalog {
    cache: VecDeque<(String, Instant, Vec<Song>)>,
    cooldown: Option<Instant>,
}

impl Catalog {
    fn rows(&mut self, url: String, get: &mut impl FnMut(&str) -> Response) -> &[Song] {
        let now = Instant::now();
        self.cache.retain(|(_, expires, _)| *expires > now);
        if let Some(index) = self.cache.iter().position(|(key, _, _)| *key == url) {
            return &self.cache[index].2;
        }
        if self.cooldown.is_some_and(|until| until > now) {
            return &[];
        }
        let rows = match get(&url) {
            Ok(data) => songs(&data).unwrap_or_default(),
            Err(Error::Limited) => {
                self.cooldown = Some(Instant::now() + Duration::from_secs(60));
                return &[];
            }
            Err(Error::Unavailable) => Vec::new(),
        };
        let ttl = Duration::from_secs(if rows.is_empty() { 30 } else { 900 });
        if self.cache.len() >= 24 {
            self.cache.pop_front();
        }
        self.cache.push_back((url, Instant::now() + ttl, rows));
        &self.cache.back().unwrap().2
    }

    fn resolve(
        &mut self,
        query: &Selection,
        mut get: impl FnMut(&str) -> Response,
    ) -> Option<String> {
        let key = Recording::new(&query.title, &query.artist)?;
        if numeric(&query.album) {
            let url = format!(
                "https://itunes.apple.com/lookup?id={}&entity=song&limit=200&country=US",
                query.album
            );
            if let Some(found) = best(query, &key, self.rows(url, &mut get)) {
                return Some(found);
            }
        }
        let term = format!("{} {}", title_parts(query.title.trim()).0, key.lead);
        let url = format!(
            "https://itunes.apple.com/search?term={}&entity=song&limit=40&country=US",
            encode(&term)
        );
        best(query, &key, self.rows(url, &mut get))
    }
}

#[cfg(not(target_os = "ios"))]
fn fetch(_: &str, _: Resource) -> Response {
    Err(Error::Unavailable)
}

#[cfg(target_os = "ios")]
fn fetch(url: &str, resource: Resource) -> Response {
    use crate::objc::*;
    use block2::RcBlock;

    const LIMIT: usize = 2 * 1024 * 1024;
    const TIMEOUT: Duration = Duration::from_secs(6);

    struct Pool(Id);
    impl Pool {
        fn new() -> Self {
            unsafe { Self(send0(class("NSAutoreleasePool"), "new")) }
        }
    }
    impl Drop for Pool {
        fn drop(&mut self) {
            unsafe { send0::<()>(self.0, "drain") }
        }
    }

    unsafe fn read(resource: Resource, data: Id, response: Id, error: Id) -> Response {
        if error != nil
            || response == nil
            || !send1::<bool, _>(response, "isKindOfClass:", class("NSHTTPURLResponse"))
        {
            return Err(Error::Unavailable);
        }
        let location: Id = send0(response, "URL");
        if !resource.accepts(&text(send0(location, "absoluteString"))) {
            return Err(Error::Unavailable);
        }
        match send0::<isize>(response, "statusCode") {
            429 => return Err(Error::Limited),
            200 => {}
            _ => return Err(Error::Unavailable),
        }
        if data == nil
            || (matches!(resource, Resource::Cover)
                && !text(send0(response, "MIMEType")).starts_with("image/"))
        {
            return Err(Error::Unavailable);
        }
        let len: usize = send0(data, "length");
        let bytes: *const u8 = send0(data, "bytes");
        if !(1..=LIMIT).contains(&len) || bytes.is_null() {
            return Err(Error::Unavailable);
        }
        // The NSData belongs to the completion handler. Only owned Rust
        // bytes may leave this scope or cross the worker channel.
        Ok(std::slice::from_raw_parts(bytes, len).to_vec())
    }

    if !resource.accepts(url) {
        return Err(Error::Unavailable);
    }
    let _pool = Pool::new();
    let (sender, result) = mpsc::channel();
    let completion = RcBlock::new(move |data: Id, response: Id, error: Id| {
        let _pool = Pool::new();
        let _ = sender.send(unsafe { read(resource, data, response, error) });
    });
    unsafe {
        let url: Id = send1(class("NSURL"), "URLWithString:", ns(url));
        if url == nil {
            return Err(Error::Unavailable);
        }
        // Use the protocol's cache policy for art, bypass stale cached
        // preview URLs after the in-memory metadata entry expires.
        let policy = match resource {
            Resource::Cover => 0usize,
            Resource::Metadata => 1usize,
        };
        let request: Id = send3(
            class("NSURLRequest"),
            "requestWithURL:cachePolicy:timeoutInterval:",
            url,
            policy,
            TIMEOUT.as_secs_f64(),
        );
        if request == nil {
            return Err(Error::Unavailable);
        }
        let session: Id = send0(class("NSURLSession"), "sharedSession");
        let task: Id = send2(
            session,
            "dataTaskWithRequest:completionHandler:",
            request,
            RcBlock::as_ptr(&completion),
        );
        if task == nil {
            return Err(Error::Unavailable);
        }
        send0::<()>(task, "resume");

        // Only the background worker waits. Enforce an overall deadline on
        // top of NSURLRequest's inactivity timeout, including slow trickles.
        let start = Instant::now();
        loop {
            match result.recv_timeout(Duration::from_millis(200)) {
                Ok(response) => return response,
                Err(mpsc::RecvTimeoutError::Timeout)
                    if start.elapsed() < TIMEOUT
                        && send0::<i64>(task, "countOfBytesExpectedToReceive") <= LIMIT as i64
                        && send0::<i64>(task, "countOfBytesReceived") <= LIMIT as i64 => {}
                _ => {
                    send0::<()>(task, "cancel");
                    return Err(Error::Unavailable);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const URL: &str = "https://audio-ssl.itunes.apple.com/sample.m4a?token=x%26y";

    fn track() -> Selection {
        Selection {
            id: 9,
            album: "42".into(),
            number: 4,
            title: "Día & Noche".into(),
            artist: "María & Sol".into(),
        }
    }

    fn row() -> Value {
        json!({
            "kind": "song", "trackId": 123, "collectionId": "42", "trackNumber": 4,
            "trackName": "Dia & Noche (feat. Sol)", "artistName": "Maria", "previewUrl": URL
        })
    }

    #[test]
    fn full_album_is_cached_and_numbers_break_ties() {
        let mut duplicate = row();
        duplicate["previewUrl"] = json!("https://a.mzstatic.com/alternate.aac");
        duplicate["trackNumber"] = json!(3);
        let mut other = row();
        other["trackName"] = json!("Otra");
        other["trackNumber"] = json!(10);
        let data = json!({"results": [{"wrapperType":"collection"}, duplicate, row(), other]});
        let mut catalog = Catalog::default();
        let mut query = track();
        let hit = catalog.resolve(&query, |url| {
            assert!(url.starts_with("https://itunes.apple.com/lookup?id=42&"));
            Ok(data.to_string().into_bytes())
        });
        assert_eq!(hit.as_deref(), Some(URL));
        // This excerpt has a different local number from the store.
        query.title = "Otra".into();
        query.artist = "María".into();
        query.number = 6;
        let hit = catalog.resolve(&query, |_| panic!("the other song is cached"));
        assert_eq!(hit.as_deref(), Some(URL));
    }

    #[test]
    fn conflicting_metadata_never_wins_on_number_alone() {
        let query = track();
        for (key, value) in [
            ("collectionId", json!(43)),
            ("kind", json!("music-video")),
            ("trackId", json!(-1)),
            ("trackName", json!("Día & Noche (Live)")),
            ("trackName", json!("Día & Noche (Remix)")),
            ("artistName", json!("Tributo a Maria")),
            ("trackName", json!("Día & Noche (feat. Luna)")),
        ] {
            let mut candidate = row();
            candidate[key] = value;
            let answer = Catalog::default().resolve(&query, |_| {
                Ok(json!({"results": [candidate]}).to_string().into_bytes())
            });
            assert_eq!(answer, None, "accepted {key}");
        }
    }

    #[test]
    fn fallback_escapes_query_and_preserves_signed_urls() {
        let mut urls = Vec::new();
        let mut data = row();
        let signed = format!("{URL}{}", "a".repeat(900));
        data["previewUrl"] = json!(signed);
        let hit = Catalog::default().resolve(&track(), |url| {
            urls.push(url.to_owned());
            if url.contains("/lookup") {
                return Ok(b"bad response".to_vec());
            }
            Ok(json!({"results": [data]}).to_string().into_bytes())
        });
        assert_eq!(urls.len(), 2);
        assert!(urls[1].contains("/search?term=D%C3%ADa%20%26%20Noche%20maria&"));
        assert_eq!(hit, Some(signed));
    }

    #[test]
    fn provider_limits_and_negative_results_do_not_amplify_traffic() {
        for reason in ["limited", "unavailable"] {
            let mut catalog = Catalog::default();
            let mut calls = 0;
            let hit = catalog.resolve(&track(), |_| {
                calls += 1;
                Err(if reason == "limited" {
                    Error::Limited
                } else {
                    Error::Unavailable
                })
            });
            assert!(hit.is_none());
            assert_eq!(calls, if reason == "limited" { 1 } else { 2 });
            assert!(catalog
                .resolve(&track(), |_| panic!("retry too soon"))
                .is_none());
        }
    }

    #[cfg(not(target_os = "ios"))]
    #[test]
    fn offline_workers_report_the_selection_and_throttle_failed_covers() {
        let mut media = Media::new();
        let cover = "https://is1-ssl.mzstatic.com/image/thumb/Music/400x400bb.jpg";
        media.request_cover(cover);
        media.request_cover(cover);
        assert_eq!(media.requested.len(), 1);
        media.preview(17, "42", 1, "Song", "Artist");
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut answered = false;
        while !answered || media.requested[cover].is_none() {
            if let Some(event) = media.poll() {
                assert!(matches!(event, Event::Preview(17, None)));
                answered = true;
            }
            assert!(Instant::now() < deadline, "offline worker stalled");
            thread::sleep(Duration::from_millis(1));
        }
        let retry = media.requested[cover];
        media.request_cover(cover);
        assert_eq!(media.requested[cover], retry);
    }

    #[test]
    fn untrusted_hosts_and_query_suffixes_are_rejected() {
        assert!(
            Resource::Cover.accepts("https://is1-ssl.mzstatic.com/image/thumb/Music/400x400bb.jpg")
        );
        assert!(!Resource::Cover.accepts(URL));
        assert!(preview_url(URL));
        for url in [
            "http://audio.itunes.apple.com/sample.aac",
            "https://audio.itunes.apple.com@evil.example/sample.m4a",
            "https://a.mzstatic.com.evil.example/sample.m4a",
            "https://foo:bar@a.mzstatic.com/sample.mp3",
            "https://a.mzstatic.com:123/sample.mp3",
            "https://a.mzstatic.com/file?next=sample.mp3",
            "https://a.mzstatic.com/file.mp3\n",
            "file:///sample.mp3",
        ] {
            assert!(!preview_url(url), "{url}");
        }
    }
}
pub(crate) fn valid_art(s:&str)->bool{ Resource::Cover.accepts(s) }
