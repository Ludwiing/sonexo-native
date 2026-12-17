//! Retry-After on a rate-limited request (RFC 9110 §10.2.3).
use reqwest::header::{HeaderMap, DATE, RETRY_AFTER};
use std::time::{SystemTime, UNIX_EPOCH};

const DEFAULT: u64 = 60;
const MAX: u64 = 86_400;

pub(crate) fn seconds(headers: &HeaderMap, now: SystemTime) -> u64 {
    let Some(value) = headers
        .get(RETRY_AFTER)
        .and_then(|h| h.to_str().ok())
        .map(str::trim)
    else {
        return DEFAULT;
    };
    if !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) {
        return value.parse::<u64>().unwrap_or(MAX).clamp(1, MAX);
    }
    let Some(until) = timestamp(value) else {
        return DEFAULT;
    };
    // Use the provider's clock when available to tolerate local clock skew.
    let base = headers
        .get(DATE)
        .and_then(|h| h.to_str().ok())
        .and_then(timestamp)
        .unwrap_or_else(|| now.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs());
    until.saturating_sub(base).clamp(1, MAX)
}

// IMF-fixdate, e.g. "Sun, 06 Nov 1994 08:49:37 GMT".
fn timestamp(s: &str) -> Option<u64> {
    let s = s.trim();
    if s.len() != 29
        || !s.is_ascii()
        || &s[3..5] != ", "
        || &s[25..] != " GMT"
        || &s[7..8] != " "
        || &s[11..12] != " "
        || &s[16..17] != " "
        || &s[19..20] != ":"
        || &s[22..23] != ":"
    {
        return None;
    }
    let number = |v: &str| {
        v.bytes()
            .all(|b| b.is_ascii_digit())
            .then(|| v.parse::<u64>().ok())
            .flatten()
    };
    let day = number(&s[5..7])?;
    let month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec"
        .split(' ')
        .position(|m| m == &s[8..11])?;
    let year = number(&s[12..16])?;
    let (hour, min, sec) = (
        number(&s[17..19])?,
        number(&s[20..22])?,
        number(&s[23..25])?,
    );
    if year < 1970 || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    let leaps = |y: u64| y / 4 - y / 100 + y / 400;
    let feb = 28 + leaps(year) - leaps(year - 1);
    let months = [31, feb, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if day == 0 || day > months[month] {
        return None;
    }
    let days = (year - 1970) * 365 + leaps(year - 1) - leaps(1969)
        + months[..month].iter().sum::<u64>()
        + day
        - 1;
    let weekday = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][(days % 7) as usize];
    (weekday == &s[..3]).then_some(days * 86400 + hour * 3600 + min * 60 + sec)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    #[test]
    fn seconds_are_bounded_and_bad_headers_use_default() {
        let mut h = HeaderMap::new();
        assert_eq!(seconds(&h, UNIX_EPOCH), DEFAULT);
        for (raw, expected) in [
            ("42", 42),
            ("0", 1),
            ("999999999999999999999", MAX),
            ("-1", DEFAULT),
            ("1.5", DEFAULT),
            ("Sun, 29 Feb 2026 12:00:00 GMT", DEFAULT),
            ("Sun, 06 Nov 1994 24:00:00 GMT", DEFAULT),
        ] {
            h.insert(RETRY_AFTER, raw.parse().unwrap());
            assert_eq!(seconds(&h, UNIX_EPOCH), expected);
        }
    }

    #[test]
    fn utc_dates_use_server_clock_or_local_fallback() {
        let mut h = HeaderMap::new();
        h.insert(DATE, "Wed, 28 Feb 2024 23:59:50 GMT".parse().unwrap());
        h.insert(
            RETRY_AFTER,
            "Thu, 29 Feb 2024 00:00:02 GMT".parse().unwrap(),
        );
        assert_eq!(seconds(&h, UNIX_EPOCH), 12);
        h.insert(DATE, "invalid".parse().unwrap());
        h.insert(
            RETRY_AFTER,
            "Sun, 06 Nov 1994 08:49:37 GMT".parse().unwrap(),
        );
        let origin = UNIX_EPOCH + Duration::from_secs(784_111_777);
        assert_eq!(seconds(&h, origin - Duration::from_secs(123)), 123);
        assert_eq!(seconds(&h, origin + Duration::from_secs(123)), 1);
    }
}
