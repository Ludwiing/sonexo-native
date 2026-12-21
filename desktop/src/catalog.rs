//! Offline metadata and editorial genre graph. See assets/SOURCES.md for the
//! source revision, attribution and the distinction between editions and songs.
use crate::model::Track;
use serde::Deserialize;
use std::{collections::HashMap, sync::LazyLock};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};
#[path = "catalog/search.rs"]
mod search;
pub(crate) use search::{featured, provider_query, ranked_search, search_score, song_identity};
pub use search::{hits, search};

pub const CHART_DATE: &str = "2026-12-15";
pub const CHART_SOURCE: &str = "https://kworb.net/spotify/country/global_daily.html";
pub const ARTISTS_DATE: &str = "2026-12-12";
pub const TOP_ARTISTS: [&str; 3] = ["Olivia Rodrigo", "Morgan Wallen", "Ella Langley"];

/// The first 426 items preserve the upstream 32-edition catalog order.
/// The seven seasonal recordings follow, then linked, artist and chart editions.
/// A chart rank is metadata on an existing recording, never a duplicate row.
pub fn load() -> Vec<Track> {
    serde_json::from_str(include_str!("../assets/catalog.json"))
        .expect("embedded catalog must match Track")
}

#[derive(Clone, Debug, Deserialize, Default)]
pub struct Genre {
    pub name: String,
    pub en: String,
    pub parent: String,
    pub aliases: Vec<String>,
    pub related: Vec<String>,
    pub derived: Vec<String>,
    pub origins: Vec<String>,
}

pub fn genres() -> Vec<Genre> {
    serde_json::from_str(include_str!("../assets/genres.json"))
        .expect("embedded genre graph must match Genre")
}

/// Translate known terms for display only. Keep the stored labels untouched.
pub fn term(text: &str, en: bool) -> &str {
    static TERMS: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../assets/terms.json")).expect("embedded terms")
    });
    if en {
        TERMS
            .get(&text.to_lowercase())
            .map(String::as_str)
            .unwrap_or(text)
    } else {
        text
    }
}

fn key(label: &str) -> String {
    let mut out = String::with_capacity(label.len());
    let mut separator = false;
    for ch in label.nfd().filter(|&c| !is_combining_mark(c)) {
        if ch.is_alphanumeric() {
            if separator {
                out.push(' ');
                separator = false;
            }
            out.extend(ch.to_lowercase());
        } else {
            separator = !out.is_empty();
        }
    }
    out
}

/// Accept the Spanish name, English name or any published alias. Examples
/// include "Urbano latino", "Latin urban" and "Música urbana".
pub fn genre_index(query: &str, genres: &[Genre]) -> Option<usize> {
    let label = key(query);
    genres.iter().position(|g| g.aliases.contains(&label))
}

impl Genre {
    /// As in the source map, derivatives outrank ordinary parent/child edges.
    /// Repeated edges keep the highest weight, with stable ties.
    pub fn links(&self, genres: &[Genre]) -> Vec<(usize, u8)> {
        let mut links = Vec::new();
        for (i, g) in genres.iter().enumerate() {
            let score = if self.derived.contains(&g.name) || self.origins.contains(&g.name) {
                24
            } else if g.parent == self.name {
                22
            } else if self.parent == g.name {
                20
            } else if self.related.contains(&g.name) {
                15
            } else {
                continue;
            };
            links.push((i, score));
        }
        links.sort_by_key(|&(_, score)| std::cmp::Reverse(score));
        links
    }
}

/// Return the preferred node first, followed by all other memberships.
/// Recordings inherit parent families, never sideways links. An editorial
/// recording-specific assignment supersedes its album's broader labels.
pub fn memberships(track: &Track, genres: &[Genre]) -> Vec<usize> {
    let mut groups = Vec::new();
    let mut focus = None;
    let specific = track.editorial
        || (track.external && !track.genres.is_empty() && track.genres != track.album_genres);
    let mut include = |labels: &[String]| {
        let mut preferred = None;
        for label in labels {
            let Some(i) = genre_index(label, genres) else {
                continue;
            };
            let mut node = Some(i);
            while let Some(k) = node {
                // A later label can refine the focus within the same family.
                if preferred.is_none() || preferred == Some(k) {
                    preferred = Some(i);
                }
                if groups.contains(&k) {
                    break;
                }
                groups.push(k);
                let parent = &genres[k].parent;
                node = if parent.is_empty() {
                    None
                } else {
                    genres.iter().position(|g| &g.name == parent)
                };
            }
        }
        focus = focus.or(preferred);
    };
    if specific {
        include(&track.genres);
    }
    if !track.editorial {
        include(&track.profile);
        if !specific {
            include(&track.genres);
            include(&track.album_genres);
            if !track.external {
                include(&track.tags);
            }
        }
    }
    if let Some(i) = focus {
        groups.retain(|&k| k != i);
        groups.insert(0, i);
    }
    groups
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn bundled_data_is_complete_and_ordered() {
        let songs = load();
        assert_eq!(songs.len(), 582);
        assert_eq!(
            songs.iter().map(|t| &t.id).collect::<HashSet<_>>().len(),
            songs.len()
        );
        let mut positions = HashMap::new();
        for t in &songs {
            let position = positions.entry(&t.album_id).or_insert(0);
            *position += 1;
            assert_eq!(*position, t.number);
            assert!(t.sources[0].starts_with("https://music.apple.com/"));
            assert!(t.preview.is_empty());
            assert!(t.spotify.is_empty() || t.spotify.len() == 22);
            assert!(t.youtube.is_empty() || t.youtube.len() == 11);
        }
        assert_eq!(positions.len(), 96);
        assert_eq!(songs[0].title, "Let It Happen");
        assert_eq!(songs[0].duration, 466);
        assert_eq!(songs[425].title, "Heroine");
        assert_eq!(songs[426].title, "Last Christmas");
        assert_eq!(songs.iter().filter(|t| t.bpm > 0.).count(), 334);
        assert_eq!(
            songs[..426].iter().filter(|t| !t.themes.is_empty()).count(),
            343
        );
        assert_eq!(songs.iter().filter(|t| !t.chords.is_empty()).count(), 37);
        assert_eq!(songs.iter().filter(|t| !t.structure.is_empty()).count(), 34);
    }

    #[test]
    fn dated_charts_are_valid() {
        let songs = load();
        let mut chart: Vec<_> = songs.iter().filter(|t| t.rank != 0).collect();
        chart.sort_by_key(|t| t.rank);
        assert_eq!(chart.len(), 50);
        for (i, t) in chart.iter().enumerate() {
            assert_eq!(t.rank as usize, i + 1);
            assert!(t.sources.iter().any(|s| s == CHART_SOURCE));
            assert!(!t.spotify.is_empty());
        }
        assert_eq!(chart[0].title, "Last Christmas");
        for name in TOP_ARTISTS {
            assert_eq!(
                songs
                    .iter()
                    .filter(|t| t.album_artist == name
                        && t.sources.iter().any(|s| s.contains("billboard.com")))
                    .count(),
                4
            );
        }
    }

    #[test]
    fn genre_edges_resolve_in_both_languages() {
        let graph = genres();
        assert_eq!(graph.len(), 101);
        assert_eq!(graph.iter().filter(|g| g.parent.is_empty()).count(), 14);
        for (i, g) in graph.iter().enumerate() {
            assert_eq!(genre_index(&g.name, &graph), Some(i));
            assert_eq!(genre_index(&g.en, &graph), Some(i));
            if !g.parent.is_empty() {
                assert!(genre_index(&g.parent, &graph).is_some());
            }
            for other in g.related.iter().chain(&g.derived).chain(&g.origins) {
                let j = genre_index(other, &graph).unwrap();
                assert!(graph[j].links(&graph).iter().any(|&(k, _)| k == i));
            }
        }
        let rock = genre_index("Rock", &graph).unwrap();
        let post = genre_index("post rock", &graph).unwrap();
        assert!(graph[rock].links(&graph).contains(&(post, 24)));
        assert_eq!(
            genre_index("Reggaetón", &graph),
            genre_index("regueton", &graph)
        );
        assert_eq!(term("percusión caribeña", true), "Caribbean percussion");
    }

    #[test]
    fn mixed_album_preserves_recording_genres() {
        let graph = genres();
        let songs = load();
        let bachata = genre_index("Bachata", &graph).unwrap();
        let list: Vec<_> = songs
            .iter()
            .filter(|t| t.album == "Bachata Rosa" && memberships(t, &graph).contains(&bachata))
            .map(|t| t.title.as_str())
            .collect();
        assert_eq!(
            list,
            [
                "Como Abeja al Panal",
                "Estrellitas y Duendes",
                "Burbujas de Amor",
                "Bachata Rosa"
            ]
        );
        let salsa = songs.iter().find(|t| t.title == "Carta de Amor").unwrap();
        let groups = memberships(salsa, &graph);
        assert_eq!(graph[groups[0]].name, "Salsa");
        assert!(groups.contains(&genre_index("Latin music", &graph).unwrap()));
        assert!(!groups.contains(&genre_index("Latin jazz", &graph).unwrap()));
    }
}
