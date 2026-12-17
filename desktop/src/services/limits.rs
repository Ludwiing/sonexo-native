//! Small independent cooldowns for catalog metadata, the web relay and audio.
//! Workers return immediately during a hold. No waiting on the UI thread.
use super::{waittime, Duration, Instant, Mutex, Response, Url, VecDeque};
use reqwest::header::HeaderMap;
use std::time::SystemTime;

pub(crate) fn limited_error(service: &str, seconds: u64) -> String {
    format!("{service} · Límite temporal. Reintenta en {seconds} s.")
}
fn parts(e: &str) -> Option<(&str, u64)> {
    let (name, t) = e.split_once(" · Límite temporal. Reintenta en ")?;
    Some((name, t.strip_suffix(" s.")?.parse().ok()?))
}
pub(crate) fn is_limited(e: &str) -> bool {
    parts(e).is_some()
}
pub(crate) fn limit_seconds(e: &str) -> u64 {
    parts(e).map_or(60, |v| v.1.clamp(1, 86400))
}
// Preserve the standard delay grammar for all 429s. A second failed
// relay window changes the action to source selection, never the deadline.
const REPEATED: &str = "Sonexo · Audio";
pub(crate) fn terminal_error(seconds: u64) -> String {
    limited_error(REPEATED, seconds)
}
pub(crate) fn preview_terminal(e: &str) -> bool {
    parts(e).is_some_and(|(name, _)| name == REPEATED)
}
pub(crate) fn limit_provider(e: &str) -> &str {
    match parts(e) {
        Some((REPEATED, _)) => "Sonexo",
        Some((name, _)) => name,
        None => "",
    }
}
pub(crate) fn preview_message(e: &str, en: bool) -> String {
    if preview_terminal(e) {
        if en {
            "Sonexo is still rate limited. Open Audio to choose another source."
        } else {
            "Sonexo sigue limitado. Abre Audio para elegir otra fuente."
        }
        .to_owned()
    } else {
        limit_message(e, en)
    }
}
pub(crate) fn limit_message(e: &str, en: bool) -> String {
    if let (true, Some((name, t))) = (en, parts(e)) {
        format!("{name} · Request limit reached. Try again in {t} s.")
    } else {
        e.to_owned()
    }
}

pub(crate) struct Gate {
    name: &'static str,
    until: Mutex<Option<Instant>>,
}
impl Gate {
    const fn new(name: &'static str) -> Self {
        Self {
            name,
            until: Mutex::new(None),
        }
    }
    pub(crate) fn check(&self) -> Response<()> {
        self.check_at(Instant::now())
    }
    fn check_at(&self, now: Instant) -> Response<()> {
        let until = *self.until.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(deadline) = until.filter(|&t| t > now) {
            let remaining = (deadline - now).as_secs_f64().ceil() as u64;
            return Err(limited_error(self.name, remaining));
        }
        Ok(())
    }
    pub(crate) fn pause(&self, headers: &HeaderMap) -> String {
        let delay = waittime::seconds(headers, SystemTime::now());
        self.pause_at(Instant::now(), delay)
    }
    fn pause_at(&self, now: Instant, delay: u64) -> String {
        let mut state = self.until.lock().unwrap_or_else(|e| e.into_inner());
        let next = now + Duration::from_secs(delay);
        let deadline = state.unwrap_or(next).max(next);
        *state = Some(deadline);
        limited_error(self.name, (deadline - now).as_secs_f64().ceil() as u64)
    }
}

pub(crate) static AUDIO: Gate = Gate::new("Apple Music");
static APPLE: Gate = Gate::new("iTunes");
static SONEXO: Gate = Gate::new("Sonexo");
static LYRICS: Gate = Gate::new("LRCLIB");
static MB: Gate = Gate::new("MusicBrainz");
static LB: Gate = Gate::new("ListenBrainz");
pub(super) fn gate(url: &Url) -> Option<&'static Gate> {
    match url.host_str()? {
        "www.sonexo.app" | "sonexo.app" => Some(&SONEXO),
        "itunes.apple.com" => Some(&APPLE),
        "lrclib.net" => Some(&LYRICS),
        "musicbrainz.org" => Some(&MB),
        "labs.api.listenbrainz.org" => Some(&LB),
        _ => None,
    }
}

// One slot per actual Apple request, independent of the number of callers
// waiting for that album. Smooth bursts while keeping interactive waits short.
#[derive(Default)]
struct Quota {
    starts: VecDeque<Instant>,
}
impl Quota {
    fn reserve(&mut self, now: Instant) -> Response<Duration> {
        let window = Duration::from_secs(60);
        self.starts
            .retain(|&t| now.saturating_duration_since(t) < window);
        if self.starts.len() >= 18 {
            let remaining = (self.starts[0] + window - now).as_secs_f64().ceil() as u64;
            return Err(limited_error("iTunes", remaining.max(1)));
        }
        let slot = self
            .starts
            .back()
            .map_or(now, |&last| now.max(last + Duration::from_millis(700)));
        if slot > now + Duration::from_secs(2) {
            return Err(limited_error("iTunes", 3));
        }
        self.starts.push_back(slot);
        Ok(slot - now)
    }
}
pub(super) fn before(url: &Url) -> Response<()> {
    let Some(provider) = gate(url) else {
        return Ok(());
    };
    provider.check()?;
    if url.host_str() == Some("itunes.apple.com") {
        static RATE: Mutex<Quota> = Mutex::new(Quota {
            starts: VecDeque::new(),
        });
        let delay = RATE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .reserve(Instant::now())?;
        std::thread::sleep(delay);
        provider.check()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_quota_blocks_only_its_provider_and_does_not_shorten_an_earlier_wait() {
        let a = Gate::new("Apple Music");
        let b = Gate::new("Sonexo");
        let now = Instant::now();
        let msg = a.pause_at(now, 42);
        assert!(is_limited(&msg));
        assert_eq!(limit_seconds(&msg), 42);
        assert!(limit_message(&msg, true).contains("42 s."));
        assert!(b.check_at(now).is_ok());
        let t = now + Duration::from_millis(3200);
        assert_eq!(limit_seconds(&a.pause_at(t, 1)), 39);
        assert_eq!(limit_seconds(&a.check_at(t).unwrap_err()), 39);
        assert!(a.check_at(now + Duration::from_secs(42)).is_ok());
        assert!(!is_limited("HTTP 404 Not Found"));
    }
    #[test]
    fn apple_bursts_are_spaced_and_the_rolling_window_reopens() {
        let mut q = Quota::default();
        let now = Instant::now();
        assert_eq!(q.reserve(now).unwrap(), Duration::ZERO);
        assert_eq!(q.reserve(now).unwrap(), Duration::from_millis(700));
        assert_eq!(q.reserve(now).unwrap(), Duration::from_millis(1400));
        assert!(q.reserve(now).is_err());
        for n in 3..18 {
            q.reserve(now + Duration::from_secs(n)).unwrap();
        }
        assert_eq!(
            limit_seconds(&q.reserve(now + Duration::from_secs(49)).unwrap_err()),
            11
        );
        assert!(q.reserve(now + Duration::from_secs(60)).is_ok());
    }
}
