//! Local search ranking follows the text tiers from Sonexo's local.js. Counts
//! resolve equivalent song matches and never contribute to album scores.
use super::{key, Track};
use std::{collections::HashMap, sync::LazyLock};

// Search and lyric aliases never rewrite a stored recording ID or drop
// qualifiers such as live, remix or acoustic.
fn term(text: &str) -> String {
    if text.contains(['’', '‘', '\'']) {
        key(&text.replace(['’', '‘', '\''], ""))
    } else {
        key(text)
    }
}
// Keep a guest as part of the identity even when a provider moves the
// credit between title and artist. Leave all other version tags intact.
pub(crate) fn featured(title: &str) -> (&str, &str) {
    let title = title.trim();
    fn guest(tail: &str) -> Option<&str> {
        let (prefix, name) = tail.trim().split_once(' ')?;
        let prefix = prefix.trim_end_matches('.');
        (["feat", "ft", "featuring"]
            .iter()
            .any(|s| prefix.eq_ignore_ascii_case(s))
            && !name.trim().is_empty()
            && !name.contains(['(', ')', '[', ']']))
        .then_some(name.trim())
    }
    if let Some((base, tail)) = title
        .strip_suffix(')')
        .and_then(|s| s.rsplit_once('('))
        .or_else(|| title.strip_suffix(']').and_then(|s| s.rsplit_once('[')))
    {
        if let Some(name) = guest(tail).filter(|_| !base.trim().is_empty()) {
            return (base.trim_end(), name);
        }
    } else if title.contains(['f', 'F']) {
        for (i, _) in title.rmatch_indices(' ') {
            if let Some(name) = guest(&title[i + 1..]) {
                return (title[..i].trim_end(), name);
            }
        }
    }
    (title, "")
}

pub(crate) fn song_identity(title: &str, artist: &str) -> (String, String) {
    let (base, guest) = featured(title);
    let mut credit = term(artist);
    for marker in [" feat ", " ft ", " featuring "] {
        if credit.contains(marker) {
            credit = credit.replace(marker, " ");
        }
    }
    if !guest.is_empty() {
        let who = term(guest);
        if !credit.ends_with(&format!(" {who}")) {
            credit.push(' ');
            credit.push_str(&who);
        }
    }
    (term(base), credit)
}

fn title_credit(track: &Track, album: bool) -> (String, String) {
    if !album {
        return song_identity(&track.title, &track.artist);
    }
    let artist = if track.album_artist.is_empty() {
        &track.artist
    } else {
        &track.album_artist
    };
    (term(&track.album), term(artist))
}

struct Query {
    literal: String,
    joined: String,
    compact: String,
}
impl Query {
    fn new(input: &str) -> Self {
        let literal = term(input);
        let mut parts: Vec<_> = literal.split_whitespace().collect();
        if parts.len() >= 3 {
            let last = parts.len() - 1;
            if let Some(index) = (1..last)
                .rev()
                .find(|&i| matches!(parts[i], "de" | "by" | "por"))
            {
                parts.remove(index);
            }
        }
        if parts.len() > 2 {
            parts.retain(|s| !matches!(*s, "feat" | "ft" | "featuring"));
        }
        Self {
            joined: parts.join(" "),
            compact: literal.replace(' ', ""),
            literal,
        }
    }
    fn score(&self, t: &Track, album: bool, known_artist: bool, position: Option<usize>) -> f64 {
        let q = &self.literal;
        if q.is_empty() {
            return 0.;
        }
        let (name, artist) = title_credit(t, album);
        if name.is_empty() {
            return 0.;
        }
        let both = format!("{name} {artist}");
        let reverse = format!("{artist} {name}");
        let all = if !album && t.artist != t.album_artist {
            format!("{both} {}", term(&t.album_artist))
        } else {
            both.clone()
        };
        let compact = |value: &str| value.chars().filter(|&c| c != ' ').eq(self.compact.chars());
        let base = if both == *q || reverse == *q {
            650.
        } else if name == *q && (!album || artist != *q) {
            600.
        } else if both == self.joined
            || reverse == self.joined
            || compact(&both)
            || compact(&reverse)
            || (!q.contains(' ') && name.contains(' ') && compact(&name))
        {
            550.
        } else if artist == *q || (!q.contains(' ') && artist.contains(' ') && compact(&artist)) {
            if known_artist {
                600.
            } else {
                500.
            }
        } else if name.starts_with(q) {
            400.
        } else if both.starts_with(q) || reverse.starts_with(q) {
            360.
        } else if q.split_whitespace().all(|w| all.contains(w)) {
            300.
        } else if !self.joined.is_empty()
            && self.joined != *q
            && self.joined.split_whitespace().all(|w| all.contains(w))
        {
            250.
        } else {
            return 0.;
        };
        let popularity = if !album && t.streams > 0 {
            14. + 2. * (t.streams as f64).log10()
        } else if !album && t.rank > 0 {
            14. + 12. / f64::from(t.rank)
        } else {
            position.map_or(0., |i| 10. / (1. + i as f64 * 0.15))
        };
        let derivative = !q.contains("karaoke")
            && [
                "karaoke",
                "tribute to",
                "in the style of",
                "originally performed by",
                "homenaje a",
            ]
            .iter()
            .any(|term| both.contains(term));
        base + popularity + if album { 0. } else { 5. } + if t.external { 0. } else { 0.1 }
            - if derivative { 42. } else { 0. }
    }
}

/// Test the same text tiers before accepting a provider hit or a pending Enter.
pub(crate) fn search_score(t: &Track, input: &str, album: bool) -> f64 {
    Query::new(input).score(t, album, t.streams > 0, None)
}

pub(crate) fn provider_query(input: &str) -> String {
    Query::new(input).joined
}

/// Some artist reports contain songs without a full release record. Materialize
/// them only for matching searches. No cover, year or tempo is fabricated.
pub fn hits(query: &str) -> Vec<Track> {
    static HITS: LazyLock<Vec<Track>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../assets/hits.json")).expect("artist reports")
    });
    let q = Query::new(query);
    if q.literal.is_empty() {
        return Vec::new();
    }
    HITS.iter()
        .filter(|t| {
            let (name, artist) = title_credit(t, false);
            let both = format!("{artist} {name}");
            let reverse = format!("{name} {artist}");
            [&artist, &name, &both, &reverse].iter().any(|s| {
                **s == q.literal
                    || **s == q.joined
                    || s.chars().filter(|&c| c != ' ').eq(q.compact.chars())
            })
        })
        .cloned()
        .collect()
}

pub fn search(tracks: &[Track], input: &str, albums: bool) -> Vec<usize> {
    ranked_search(tracks, input, albums, &[])
}

/// Re-score local and remote matches together when the provider replies.
/// A partial local result must not stay ahead of an exact remote match.
pub(crate) fn ranked_search(
    tracks: &[Track],
    input: &str,
    albums: bool,
    provider: &[usize],
) -> Vec<usize> {
    let query = Query::new(input);
    if query.literal.is_empty() {
        if !input.trim().is_empty() {
            return Vec::new();
        }
        let mut chart: Vec<_> = (0..tracks.len()).filter(|&i| tracks[i].rank > 0).collect();
        chart.sort_by_key(|&i| tracks[i].rank);
        return chart;
    }
    let known_artist = tracks
        .iter()
        .any(|t| t.streams > 0 && term(&t.artist) == query.literal);
    let mut positions = HashMap::new();
    for (pos, &i) in provider.iter().enumerate() {
        positions.entry(i).or_insert(pos);
    }
    // Keep the best score of every display identity. Prefer the actual
    // release to a provisional chart entry, without losing its stream count.
    let mut seen = HashMap::new();
    let mut rows: Vec<(usize, f64)> = Vec::new();
    for (i, t) in tracks.iter().enumerate() {
        let position = positions.get(&i).copied();
        let value = query.score(t, albums, known_artist, position);
        if value == 0. && (position.is_none() || albums && t.album.trim().is_empty()) {
            continue;
        }
        let idx = *seen.entry(title_credit(t, albums)).or_insert(rows.len());
        if idx == rows.len() {
            rows.push((i, value));
        } else {
            let (old, score) = &mut rows[idx];
            if tracks[*old].id.starts_with("kworb-") && !t.id.starts_with("kworb-") {
                *old = i;
            }
            *score = score.max(value);
        }
    }
    rows.sort_by(|a, b| b.1.total_cmp(&a.1));
    rows.into_iter().map(|(i, _)| i).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn song(name: &str, artist: &str) -> Track {
        Track {
            artist: artist.into(),
            title: name.into(),
            ..Default::default()
        }
    }

    #[test]
    fn featured_credits_and_accents_do_not_merge_homonyms_or_versions() {
        let tracks = [
            song("Dímelo (feat. María)", "Javi"),
            song("Dimelo", "Javi & Maria"),
            song("Dímelo", "Otra banda"),
            song("Dímelo (Acústico)", "Javi"),
            song("Dímelo (Remix)", "Javi"),
            song("Dímelo (feat. Julio)", "Javi"),
        ];
        assert_eq!(search(&tracks, "dimelo ft. maria javi", false), [0]);
        assert_eq!(search(&tracks, "dimelo de otra banda", false), [2]);
        assert_eq!(search(&tracks, "DIMÉLO", false), [0, 2, 5, 3, 4]);
        assert_eq!(search(&tracks, "Dimelo Acustico", false), [3]);
        assert_eq!(search(&tracks, "Dimelo Remix", false), [4]);
    }

    #[test]
    fn the_best_complete_release_replaces_a_provisional_chart_row() {
        let tracks = [
            Track {
                id: "kworb-cancion".into(),
                streams: 100_000,
                ..song("It’s Time", "Brisa")
            },
            Track {
                id: "itunes:123".into(),
                album: "Luna".into(),
                ..song("It's Time", "Brisa")
            },
            song("Its Time", "Ariel"),
            song("Its Time", "Sol"),
        ];
        assert_eq!(
            ranked_search(&tracks, "Its Time", false, &[3, 2, 1]),
            [1, 3, 2]
        );
        assert_eq!(search(&tracks, "It’s time por Brisa", false), [1]);
        assert!(search(&tracks, "...", false).is_empty());
    }

    #[test]
    fn upstream_discovery_queries() {
        let mut tracks = super::super::load();
        for (q, title) in [
            ("Drake", "One Dance"),
            ("Radiohead", "Creep"),
            ("Thornhill", "Obsession"),
            ("Arkangel Thornhill", "Arkangel"),
            ("El ultimo polvo Caramelos de Cianuro", "El Último Polvo"),
            ("Caramelos de Cianuro", "Rubia Sol Morena Luna"),
            ("Verano de Caramelos de Cianuro", "Verano"),
            ("TameImpalaLetItHappen", "Let It Happen"),
            (
                "FeelsLikeWeOnlyGoBackwards",
                "Feels Like We Only Go Backwards",
            ),
            ("Yellow by Coldplay", "Yellow"),
        ] {
            tracks.extend(hits(q));
            assert_eq!(tracks[search(&tracks, q, false)[0]].title, title, "{q}");
        }
        let albums = search(&tracks, "currents", true);
        assert_eq!(albums.len(), 1);
        assert_eq!(tracks[albums[0]].album, "Currents");
    }
}
