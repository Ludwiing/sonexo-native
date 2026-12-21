//! Credited YouTube videos with the usual decorations.
//!
//! Real uploads are rarely titled exactly "Artist - Title". They split the
//! title, the credit and the labels with "|" or " - ", and move the guest
//! credit around: "Trust In God (feat. Chris Brown) | Official Music Video |
//! Elevation Worship". Accept those, but only when every part of the title is
//! known: the song, its artist or guests, and labels that describe the same
//! recording. Anything else (covers, remixes, live takes, reactions or an
//! unknown subtitle) keeps the video out.

use super::{discovery, Track};

// The web's videoText removes apostrophes rather than splitting the word.
pub(super) fn clean(s: &str) -> String {
    super::clean(&s.replace(['’', '‘', '\''], ""))
}

/// Labels that only describe how the same recording is shown.
const LABELS: &[&str] = &[
    "official",
    "oficial",
    "official music video",
    "official video",
    "official audio",
    "official audio only",
    "audio only",
    "official lyric video",
    "official lyrics video",
    "official visualizer",
    "official visualiser",
    "official video clip",
    "official videoclip",
    "music video",
    "video",
    "audio",
    "videoclip",
    "video clip",
    "video oficial",
    "audio oficial",
    "video musical",
    "video musical oficial",
    "videoclip oficial",
    "visualizer",
    "visualiser",
    "lyric video",
    "lyrics video",
    "lyrics",
    "lyric",
    "letra",
    "letras",
    "con letra",
    "video con letra",
    "video lyric",
    "hd",
    "4k",
    "hq",
    "1080p",
    "remastered",
    "remaster",
    "single",
];

/// Words that mean another recording or no song at all, unless the
/// catalog title or album also uses them.
const OTHER: &[&str] = &[
    "live",
    "en vivo",
    "en directo",
    "cover",
    "covers",
    "remix",
    "karaoke",
    "instrumental",
    "acoustic",
    "acustico",
    "acustica",
    "sped up",
    "speed up",
    "slowed",
    "reverb",
    "nightcore",
    "8d",
    "reaction",
    "reaccion",
    "review",
    "tutorial",
    "lesson",
    "how to play",
    "interview",
    "entrevista",
    "trailer",
    "teaser",
    "playlist",
    "full album",
    "shorts",
    "mashup",
    "parody",
    "parodia",
    "hour",
    "hours",
    "horas",
    "loop",
    "drum cam",
    "guitar",
    "piano",
    "bass",
    "play along",
    "playthrough",
    "play through",
    "playalong",
    "intro",
    "edit",
    "version",
    "rehearsal",
    "demo",
];

const SEPARATORS: &[&str] = &[" | ", "|", "｜", " - ", " – ", " — ", " • ", " // ", " ~ "];

fn has(text: &str, phrase: &str) -> bool {
    format!(" {text} ").contains(&format!(" {phrase} "))
}

fn label(text: &str) -> bool {
    LABELS.contains(&text)
}

/// The song name without guest credits or trailing labels, and the guests.
fn song(text: &str) -> (String, Vec<String>) {
    let mut guests = vec![];
    let mut rest = String::new();
    let mut tail = text.trim();
    // Bracketed groups anywhere: "(feat. X)", "[Official Video]".
    while let Some(open) = tail.find(['(', '[']) {
        let close = if tail[open..].starts_with('(') {
            ')'
        } else {
            ']'
        };
        let Some(len) = tail[open..].find(close) else {
            break;
        };
        let inner = clean(&tail[open + 1..open + len]);
        rest.push_str(&tail[..open]);
        if let Some(guest) = credit(&inner) {
            guests.push(guest);
        } else if !label(&inner) {
            // Keep it: "(Part 2)" or "(Live)" still have to match.
            rest.push_str(&tail[open..open + len + 1]);
        }
        rest.push(' ');
        tail = &tail[open + len + 1..];
    }
    rest.push_str(tail);
    // "Song feat. Guest" without brackets.
    // Byte offsets are reused on the original UTF-8 string.
    let lower = rest.to_ascii_lowercase();
    if let Some(pos) = [" feat. ", " feat ", " ft. ", " ft ", " featuring "]
        .iter()
        .filter_map(|sep| lower.find(sep))
        .min()
    {
        if let Some(guest) = credit(&clean(&rest[pos..])) {
            guests.push(guest);
            rest.truncate(pos);
        }
    }
    let mut name = clean(&rest);
    // "Song Official Music Video" without a separator.
    while let Some(cut) = LABELS
        .iter()
        .filter(|&&l| l != "single")
        .filter_map(|l| name.strip_suffix(l).and_then(|s| s.strip_suffix(' ')))
        .map(str::len)
        .min()
    {
        name.truncate(cut);
    }
    (name, guests)
}

fn credit(text: &str) -> Option<String> {
    ["feat ", "ft ", "featuring ", "with ", "con "]
        .iter()
        .find_map(|p| text.strip_prefix(p))
        .map(str::trim)
        .filter(|g| !g.is_empty() && !OTHER.iter().any(|word| has(g, word)))
        .map(str::to_owned)
}

/// Match a catalog credit moved between artist and title. Keep distinct guests
/// and editions separate, even when a release ends in an upload label.
pub(super) fn identity(artist: &str, title: &str) -> (String, String, String) {
    let (title, mut guests) = song(title);
    let lower = artist.to_ascii_lowercase();
    let cut = [" feat. ", " feat ", " ft. ", " ft ", " featuring "]
        .iter()
        .filter_map(|sep| lower.find(sep))
        .min();
    let mut performer = artist;
    if let Some(pos) = cut {
        if let Some(guest) = credit(&clean(&artist[pos..])) {
            if !guests.contains(&guest) {
                guests.push(guest);
            }
            performer = &artist[..pos];
        }
    }
    (clean(performer), title, guests.join(" "))
}

/// The first credited artist: "Drake" for "Drake, Future & Molly Santana".
pub(super) fn lead(artist: &str) -> String {
    let lower = artist.to_ascii_lowercase();
    let cut = [
        ", ",
        " feat. ",
        " feat ",
        " ft. ",
        " ft ",
        " featuring ",
        " with ",
        " x ",
    ]
    .iter()
    .filter_map(|sep| lower.find(sep))
    .min()
    .unwrap_or(lower.len());
    clean(&artist[..cut])
}

pub(super) fn owned(track: &Track, channel: &str) -> bool {
    let owner = clean(&discovery::unescape(channel)).replace(' ', "");
    [lead(&track.artist), clean(&track.artist)]
        .into_iter()
        .any(|name| {
            let name = name.replace(' ', "");
            !name.is_empty()
                && (owner == name
                    || ["topic", "vevo", "official", "oficial", "music", "tv"]
                        .into_iter()
                        .any(|suffix| owner.strip_suffix(suffix) == Some(name.as_str())))
        })
}

/// Whether a YouTube title and channel credit this track. Stricter checks
/// run first: this one only widens which decorations are understood.
pub(super) fn credited(track: &Track, title: &str, channel: &str) -> bool {
    matches(track, title, channel, false)
}

/// The same check, also accepting a live take. Many artists, worship bands
/// above all, only publish live recordings, while the catalog title does
/// not say so. Callers try this only when no studio video matched.
pub(super) fn credited_live(track: &Track, title: &str, channel: &str) -> bool {
    matches(track, title, channel, true)
}

/// The loosest check, close to the web's search: the song's name appears in
/// the title and the lead artist in the title or the channel. Covers,
/// remixes, karaoke and reactions stay out; a live take is allowed.
pub(super) fn loose(track: &Track, title: &str, channel: &str) -> bool {
    if title.len() > 1024 || channel.len() > 1024 {
        return false;
    }
    let first = lead(&track.artist);
    let (_, wanted, guest) = identity(&track.artist, &track.title);
    if first.is_empty() || wanted.is_empty() {
        return false;
    }
    let known = format!(
        "{} {} {} live en vivo en directo",
        clean(&track.title),
        clean(&track.artist),
        clean(&track.album)
    );
    let title = discovery::unescape(title);
    let whole = clean(&title);
    if OTHER.iter().any(|w| has(&whole, w) && !has(&known, w)) {
        return false;
    }
    if !owned(track, channel) && !has(&whole, &first) {
        return false;
    }
    // Only allow extra context in a separate segment. "Another One" is
    // not "Another One Bites the Dust", even on the same channel.
    let mut parts = vec![title.as_str()];
    for sep in SEPARATORS {
        parts = parts.into_iter().flat_map(|p| p.split(sep)).collect();
    }
    let mut hit = false;
    for part in parts {
        let (name, guests) = song(part);
        if !guest.is_empty() && !guests.is_empty() && guests.join(" ") != guest {
            return false;
        }
        hit |= name == wanted
            || name == format!("{first} {wanted}")
            || name == format!("{wanted} {first}");
    }
    hit
}

fn matches(track: &Track, title: &str, channel: &str, live: bool) -> bool {
    if title.len() > 1024 || channel.len() > 1024 {
        return false;
    }
    let artist = clean(&track.artist);
    let first = lead(&track.artist);
    let (_, wanted, wanted_guests) = identity(&track.artist, &track.title);
    if artist.is_empty() || first.is_empty() || wanted.is_empty() {
        return false;
    }
    let title = discovery::unescape(title);
    let mut known = format!("{} {} {}", clean(&track.title), artist, clean(&track.album));
    if live {
        known.push_str(" live en vivo en directo");
    }
    let whole = clean(&title);
    if OTHER.iter().any(|w| has(&whole, w) && !has(&known, w)) {
        return false;
    }
    // Words the catalog credits: lead artist, other artists and guests.
    let people = format!("{artist} {wanted_guests}");
    let is_people = |text: &str| {
        !text.is_empty()
            && text
                .split(' ')
                .all(|w| has(&people, w) || w == "and" || w == "y")
    };
    let owned = owned(track, channel);
    let mut parts = vec![title];
    for sep in SEPARATORS {
        parts = parts
            .iter()
            .flat_map(|p| p.split(sep))
            .map(str::to_owned)
            .collect();
    }
    // "Live" is only allowed when the catalog says so too.
    let allowed: Vec<&str> = OTHER.iter().copied().filter(|w| has(&known, w)).collect();
    let (mut found, mut credited, mut guests) = (false, owned, vec![]);
    for part in parts {
        // Do not mistake "(Live)" after an unbracketed guest for part of
        // the guest's name. Strip it only for the explicit live fallback.
        let part = part.trim();
        let mut part = part;
        if live && part.ends_with([')', ']']) {
            if let Some(start) = part.rfind(['(', '[']) {
                if matches!(
                    clean(&part[start..]).as_str(),
                    "live" | "en vivo" | "en directo"
                ) {
                    part = part[..start].trim_end();
                }
            }
        }
        let (mut name, mut names) = song(part);
        guests.append(&mut names);
        if name != wanted {
            for w in &allowed {
                if let Some(rest) = name.strip_suffix(w).and_then(|s| s.strip_suffix(' ')) {
                    name.truncate(rest.len());
                }
            }
        }
        if name != wanted && (name.is_empty() || label(&name) || allowed.contains(&name.as_str())) {
            continue;
        }
        // "Song (Guest)": a credit in brackets without "feat.".
        let credit_only = name
            .strip_prefix(wanted.as_str())
            .and_then(|rest| rest.strip_prefix(' '))
            .is_some_and(|rest| is_people(rest) && !rest.split(' ').all(|w| has(&artist, w)));
        if name == wanted || credit_only {
            found = true;
        } else if let Some(rest) = name
            .strip_prefix(&first)
            .filter(|rest| rest.is_empty() || rest.starts_with(' '))
            .map(str::trim)
        {
            // "Artist", "Artist & Guest" or "Artist Song" in one part.
            if rest == wanted {
                found = true;
            } else if !rest.is_empty() && !is_people(rest) {
                return false;
            }
            credited = true;
        } else if name.strip_suffix(&first).map(str::trim) == Some(wanted.as_str()) {
            found = true;
            credited = true;
        } else if name == artist || is_people(&name) {
            credited |= name == artist;
        } else {
            return false;
        }
    }
    // A different guest is usually a different version of the song.
    let guests_match = wanted_guests.is_empty()
        || guests.is_empty()
        || guests.iter().all(|g| {
            g.split(' ')
                .all(|w| has(&people, w) || allowed.contains(&w))
        });
    found && credited && guests_match
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(artist: &str, title: &str) -> Track {
        Track {
            artist: artist.into(),
            title: title.into(),
            ..Default::default()
        }
    }

    #[test]
    fn decorated_titles_with_the_artist_credit_are_the_song() {
        let trust = track("Elevation Worship", "Trust In God (feat. Chris Brown)");
        for (title, channel) in [
            (
                "Trust In God (feat. Chris Brown) | Official Music Video | Elevation Worship",
                "Elevation Worship",
            ),
            (
                "Trust In God (feat. Chris Brown) | Elevation Worship",
                "Label",
            ),
            (
                "Elevation Worship - Trust In God ft. Chris Brown (Official Video)",
                "Label",
            ),
            (
                "Elevation Worship &amp; Chris Brown - Trust In God",
                "Label",
            ),
            ("Trust In God", "Elevation Worship"),
            ("Trust In God [Lyric Video]", "ElevationWorshipVEVO"),
            ("Trust In God Official Music Video", "Elevation Worship"),
        ] {
            assert!(credited(&trust, title, channel), "{title} / {channel}");
        }
        let sol = track("Sol, Luna", "Corazón");
        assert!(credited(&sol, "Sol – Corazón (Video Oficial)", "Discos"));
    }

    #[test]
    fn other_recordings_and_uncredited_uploads_stay_out() {
        let trust = track("Elevation Worship", "Trust In God (feat. Chris Brown)");
        for (title, channel) in [
            (
                "Trust In God | Live | Elevation Worship",
                "Elevation Worship",
            ),
            ("Trust In God (Cover) - Elevation Worship", "Someone"),
            (
                "Elevation Worship - Trust In God (Piano Instrumental)",
                "Someone",
            ),
            ("Trust In God (feat. Chris Brown)", "Random Lyrics"),
            (
                "Trust In God - Elevation Worship | Sunday Service",
                "Elevation Worship",
            ),
            (
                "Trust In God Again | Elevation Worship",
                "Elevation Worship",
            ),
            (
                "Trust In God (feat. Someone Else) | Elevation Worship",
                "Label",
            ),
            (
                "Elevation Worship - Graves Into Gardens",
                "Elevation Worship",
            ),
            ("Elevation Worship Reaction - Trust In God", "Someone"),
        ] {
            assert!(!credited(&trust, title, channel), "{title} / {channel}");
        }
        let live = Track {
            album: "Live in Nashville".into(),
            ..track("Elevation Worship", "Trust In God")
        };
        assert!(credited(
            &live,
            "Trust In God | Live | Elevation Worship",
            "Label"
        ));
        let been = track("Elevation Worship", "Been So Good (feat. Tiffany Hudson)");
        for title in [
            "Been So Good (feat. Tiffany Hudson) | Live | Elevation Worship",
            "Elevation Worship - Been So Good ft. Tiffany Hudson (Live)",
            "Been So Good | Elevation Worship (En Vivo)",
        ] {
            assert!(!credited(&been, title, "Elevation Worship"), "{title}");
            assert!(credited_live(&been, title, "Elevation Worship"), "{title}");
        }
        // A live take still needs the artist and no cover or remix.
        assert!(!credited_live(
            &been,
            "Been So Good (Live)",
            "Random Covers"
        ));
        assert!(!credited_live(
            &been,
            "Been So Good (Live Cover) | Elevation Worship",
            "Someone"
        ));
        let another = track("Elevation Worship", "Another One (feat. Chris Brown)");
        assert!(credited(
            &another,
            "Another One (Chris Brown) | Elevation Worship",
            "Elevation Worship"
        ));
        assert!(!credited(
            &another,
            "Another One (Chandler Moore) | Elevation Worship",
            "Elevation Worship"
        ));
        for (title, channel) in [
            (
                "Another One | Night Before Easter | Elevation Worship",
                "Elevation Worship",
            ),
            (
                "Another One - Elevation Worship & Chris Brown (Easter 2025)",
                "Label",
            ),
        ] {
            assert!(loose(&another, title, channel), "{title}");
        }
        for (title, channel) in [
            ("Another One (Cover)", "Elevation Worship"),
            ("Another One", "Someone Else"),
            ("Another Love | Elevation Worship", "Elevation Worship"),
        ] {
            assert!(!loose(&another, title, channel), "{title}");
        }
    }
}
