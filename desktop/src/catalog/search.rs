//! Local search ranking follows the text tiers from Sonexo's local.js. Counts
//! resolve equivalent song matches and never contribute to album scores.
use super::{key, Track};
use std::{collections::HashSet, sync::LazyLock};

struct Query {
    literal: String,
    joined: String,
    compact: String,
}
impl Query {
    fn new(input: &str) -> Self {
        let literal = key(input);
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
        Self {
            joined: parts.join(" "),
            compact: literal.replace(' ', ""),
            literal,
        }
    }
    fn score(&self, t: &Track, album: bool, known_artist: bool) -> f64 {
        let q = &self.literal;
        let name = key(if album { &t.album } else { &t.title });
        let artist = key(if album && !t.album_artist.is_empty() {
            &t.album_artist
        } else {
            &t.artist
        });
        let both = format!("{name} {artist}");
        let reverse = format!("{artist} {name}");
        let all = if !album && t.artist != t.album_artist {
            format!("{both} {}", key(&t.album_artist))
        } else {
            both.clone()
        };
        let base = if both == *q || reverse == *q {
            650.
        } else if name == *q && (!album || artist != *q) {
            600.
        } else if both == self.joined
            || reverse == self.joined
            || both.chars().filter(|&c| c != ' ').eq(self.compact.chars())
            || reverse
                .chars()
                .filter(|&c| c != ' ')
                .eq(self.compact.chars())
        {
            550.
        } else if artist == *q {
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
        } else if self.joined != *q && self.joined.split_whitespace().all(|w| all.contains(w)) {
            250.
        } else {
            return 0.;
        };
        let popularity = if album {
            0.
        } else if t.streams > 0 {
            14. + 2. * (t.streams as f64).log10()
        } else if t.rank > 0 {
            14. + 12. / f64::from(t.rank)
        } else {
            0.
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
            let artist = key(&t.artist);
            let name = key(&t.title);
            [
                artist.as_str(),
                name.as_str(),
                &format!("{artist} {name}"),
                &format!("{name} {artist}"),
            ]
            .iter()
            .any(|s| *s == q.literal || *s == q.joined)
        })
        .cloned()
        .collect()
}

pub fn search(tracks: &[Track], query: &str, albums: bool) -> Vec<usize> {
    let query = Query::new(query);
    if query.literal.is_empty() {
        let mut chart: Vec<_> = (0..tracks.len()).filter(|&i| tracks[i].rank > 0).collect();
        chart.sort_by_key(|&i| tracks[i].rank);
        return chart;
    }
    let known_artist = tracks
        .iter()
        .any(|t| t.streams > 0 && key(&t.artist) == query.literal);
    let mut seen = HashSet::new();
    let mut rows = Vec::new();
    for (i, t) in tracks.iter().enumerate() {
        if albums
            && (t.album.trim().is_empty() || !seen.insert((&t.album_id, &t.album_artist, &t.album)))
        {
            continue;
        }
        let value = query.score(t, albums, known_artist);
        if value > 0. {
            rows.push((i, value))
        }
    }
    rows.sort_by(|a, b| b.1.total_cmp(&a.1));
    rows.into_iter().map(|(i, _)| i).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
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
