//! Resolve sparse chart rows without losing the chart identity, preferences,
//! or measured musical features. Call from the background provider worker.
use crate::{model::Track, services};
use std::{
    collections::{BTreeSet, HashMap},
    sync::LazyLock,
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

fn clean(s: &str) -> String {
    s.nfkd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .filter(|&c| c != '\'' && c != '’')
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}
fn numeric(id: &str) -> bool {
    (1..=15).contains(&id.len()) && !id.starts_with('0') && id.bytes().all(|b| b.is_ascii_digit())
}
// A store may put guests in the title instead of artistName. Do not
// strip other qualifiers such as Live, Remix, or Acústico.
fn title_parts(name: &str) -> (&str, &str) {
    for (open, close) in [(" (", ')'), (" [", ']')] {
        if let Some((base, credit)) = name.strip_suffix(close).and_then(|s| s.rsplit_once(open)) {
            if let Some((prefix, guests)) = credit.split_once(' ') {
                if matches!(
                    prefix.to_ascii_lowercase().as_str(),
                    "feat." | "ft." | "featuring"
                ) && !guests.trim().is_empty()
                {
                    return (base, guests);
                }
            }
        }
    }
    (name, "")
}

const SEPARATORS: [&str; 7] = [
    ", ",
    " & ",
    " x ",
    " feat. ",
    " ft. ",
    " featuring ",
    " and ",
];

fn credits(artist: &str, guests: &str) -> (String, BTreeSet<String>) {
    let mut all = format!("{artist}, {guests}").to_lowercase();
    for sep in SEPARATORS {
        all = all.replace(sep, ",");
    }
    let mut names = all.split(',').map(clean).filter(|s| !s.is_empty());
    let lead = names.next().unwrap_or_default();
    let rest = names.filter(|name| *name != lead).collect();
    (lead, rest)
}

// Use one stable request for the chart and album forms of a collaboration.
// The short query broadens discovery only. matches() checks every credit.
pub(crate) fn search_term(t: &Track) -> String {
    let (title, _) = title_parts(t.title.trim());
    let artist = t.artist.trim();
    let lower = artist.to_ascii_lowercase();
    let end = SEPARATORS
        .iter()
        .filter_map(|s| lower.find(s))
        .min()
        .unwrap_or(artist.len());
    format!("{title} {}", &artist[..end])
}

fn matches(t: &Track, other: &Track) -> Option<u8> {
    // Numeric IDs fix the edition. A translated title cannot move a recording
    // with an existing provider ID onto an unrelated compilation.
    if numeric(&t.album_id) && t.album_id != other.album_id {
        return None;
    }
    if numeric(&t.apple) && t.apple != other.apple {
        return None;
    }
    if !t.album.is_empty() && !numeric(&t.album_id) && clean(&t.album) != clean(&other.album) {
        return None;
    }
    let (title, guests) = title_parts(&t.title);
    let (name, featured) = title_parts(&other.title);
    let title = clean(title);
    if title.is_empty() || title != clean(name) {
        return None;
    }
    let (lead, collaborators) = credits(&t.artist, guests);
    let (artist, others) = credits(&other.artist, featured);
    if lead.is_empty() || lead != artist {
        return None;
    }
    if collaborators == others {
        let exact =
            clean(&t.artist) == clean(&other.artist) && clean(&t.title) == clean(&other.title);
        return Some(if exact { 3 } else { 2 });
    }
    // Sparse charts may list the lead alone. In the opposite direction,
    // require a confirmed album and track number before omitting guests.
    let same_track = numeric(&t.album_id) && t.number != 0 && t.number == other.number;
    (collaborators.is_empty() || (others.is_empty() && same_track)).then_some(1)
}

fn best_row<'a>(t: &Track, rows: &'a [Track], preview: bool) -> Option<&'a Track> {
    let mut best = None;
    let mut score = None;
    for row in rows {
        if preview && row.preview.is_empty() {
            continue;
        }
        if let Some(n) = matches(t, row) {
            let rank = (n, !row.preview.is_empty());
            if score.is_none_or(|old| rank > old) {
                best = Some(row);
                score = Some(rank)
            }
        }
    }
    best
}

pub(crate) fn preview_match(t: &Track, rows: &[Track]) -> Option<String> {
    best_row(t, rows, true).map(|row| row.preview.clone())
}

fn merge(t: &Track, rows: &[Track]) -> Option<Track> {
    let row = best_row(t, rows, false)?;
    let mut result = t.clone();
    if !numeric(&result.apple) {
        result.apple.clone_from(&row.apple)
    }
    if !numeric(&result.album_id) {
        result.album_id.clone_from(&row.album_id)
    }
    if result.album.is_empty() {
        result.album.clone_from(&row.album)
    }
    if result.album_artist.is_empty() {
        result.album_artist.clone_from(&row.album_artist)
    }
    if result.duration == 0 {
        result.duration = row.duration
    }
    if result.year == 0 {
        result.year = row.year
    }
    if result.number == 0 {
        result.number = row.number
    }
    if !row.preview.is_empty() {
        result.preview.clone_from(&row.preview)
    }
    if !row.cover.is_empty() && (result.cover.is_empty() || result.cover.starts_with("https://is"))
    {
        result.cover.clone_from(&row.cover)
    }
    if result.genres.is_empty() {
        result.genres.clone_from(&row.genres);
        result.inferred = row.inferred;
    }
    if result.album_genres.is_empty() {
        result.album_genres.clone_from(&row.album_genres)
    }
    if result.tags.is_empty() {
        result.tags.clone_from(&row.tags)
    }
    for source in &row.sources {
        if !result.sources.contains(source) {
            result.sources.push(source.clone())
        }
    }
    Some(result)
}

pub fn hydrate(t: &Track) -> Result<Track, String> {
    if t.artist.trim().is_empty() || t.title.trim().is_empty() {
        return Err("Faltan el título o el artista".into());
    }
    let id = if numeric(&t.album_id) {
        &t.album_id
    } else {
        &t.apple
    };
    let rows = if numeric(id) {
        services::itunes("id", id, "200")?
    } else {
        let query = search_term(t);
        if query.chars().count() > 220 {
            return Err("Consulta demasiado larga".into());
        }
        services::itunes("term", &query, "40")?
    };
    merge(t, &rows).ok_or_else(|| "Sin coincidencia para esta edición / Edition unavailable".into())
}

static ALTERNATIVES: LazyLock<HashMap<String, Vec<String>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../assets/cover_sources.json"))
        .expect("known edition artwork")
});

/// Prefer the checked 400px thumbnail for a known base edition. A failed
/// download can fall back to the original reference, then Cover Art Archive.
pub fn cover(t: &Track) -> Result<image::RgbaImage, String> {
    let alternatives = ALTERNATIVES
        .get(&t.album_id)
        .map(Vec::as_slice)
        .unwrap_or_default();
    let mut candidates = Vec::new();
    if let Some(apple) = alternatives.first() {
        candidates.push(apple.clone())
    }
    if !t.cover.is_empty() && !candidates.contains(&t.cover) {
        candidates.push(t.cover.clone())
    }
    candidates.extend(alternatives.iter().skip(1).cloned());
    if t.cover.contains(".mzstatic.com/image/thumb/") {
        if let Some((path, _)) = t.cover.rsplit_once('/') {
            let smaller = format!("{path}/256x256bb.jpg");
            if !candidates.contains(&smaller) {
                candidates.push(smaller)
            }
        }
    }
    for url in candidates {
        if let Ok(img) = services::cover(&url) {
            return Ok(img);
        }
    }
    Err("Portada no disponible / Cover unavailable".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn chart_merge_keeps_rank_and_rejects_wrong_artist_or_edition() {
        let t = Track {
            title: "Yellow".into(),
            artist: "Coldplay".into(),
            rank: 5,
            id: "original".into(),
            bpm: 87.,
            ..Default::default()
        };
        let good = Track {
            album: "Parachutes".into(),
            album_id: "1122782080".into(),
            apple: "12345".into(),
            duration: 267,
            genres: vec!["Alternative".into()],
            ..t.clone()
        };
        let mut wrong = good.clone();
        wrong.artist = "Coldplay Tribute".into();
        assert!(merge(&t, &[wrong.clone()]).is_none());
        wrong.artist = "Coldplay".into();
        wrong.title = "Yellow (Live)".into();
        assert!(merge(&t, &[wrong]).is_none());
        let mut song = merge(&t, std::slice::from_ref(&good)).unwrap();
        assert_eq!(song.rank, 5);
        assert_eq!(song.id, t.id);
        assert_eq!(song.album, "Parachutes");
        assert_eq!(song.duration, 267);
        assert_eq!(song.bpm, 87.);
        assert_eq!(song.genres, good.genres);
        song.apple = "999".into();
        assert!(merge(&song, &[good]).is_none());
    }

    #[test]
    fn exact_credit_wins_and_cover_fallbacks_match_every_base_edition() {
        let t = Track {
            title: "Song".into(),
            artist: "Sól".into(),
            ..Default::default()
        };
        let joint = Track {
            title: "Song (feat. Jo)".into(),
            artist: "Sol & Jo".into(),
            album: "Collaboration".into(),
            ..Default::default()
        };
        let exact = Track {
            title: "Song".into(),
            artist: "Sol".into(),
            album: "Solo".into(),
            ..Default::default()
        };
        assert!(merge(&t, std::slice::from_ref(&joint)).is_some());
        assert_eq!(merge(&t, &[joint, exact]).unwrap().album, "Solo");
        assert_eq!(ALTERNATIVES.len(), 32);
        for t in crate::catalog::load().into_iter().filter(|t| !t.external) {
            assert!(ALTERNATIVES[&t.album_id][0].ends_with("/400x400bb.jpg"));
        }
    }

    #[test]
    fn chart_and_album_share_one_resenha_query_and_preview() {
        let song = crate::catalog::load()
            .into_iter()
            .find(|t| t.album_id == "6839342661" && t.title == "Resenha 011")
            .unwrap();
        let sparse = Track {
            artist: "DG e Batidão Stronda".into(),
            title: song.title.clone(),
            rank: 34,
            ..Default::default()
        };
        let alternate = Track {
            artist: "DG e Batidao Stronda".into(),
            title: "Resenha 011 (feat. MC Jvila, Mc Don Juan & MC Livinho)".into(),
            preview: "https://audio-ssl.itunes.apple.com/clip.m4a".into(),
            ..song.clone()
        };
        assert_eq!(search_term(&song), "Resenha 011 DG e Batidão Stronda");
        assert_eq!(search_term(&song), search_term(&sparse));
        let rows = [song.clone(), alternate.clone()];
        assert_eq!(preview_match(&song, &rows), Some(alternate.preview.clone()));
        assert_eq!(
            preview_match(&sparse, &rows),
            Some(alternate.preview.clone())
        );
        assert_eq!(merge(&sparse, &rows).unwrap().preview, alternate.preview);
        assert_eq!(merge(&song, &rows).unwrap().rank, 34);
    }

    #[test]
    fn shorter_search_must_not_match_a_different_recording() {
        let song = Track {
            artist: "Lead & Guest".into(),
            title: "Hit".into(),
            album_id: "1001".into(),
            number: 1,
            ..Default::default()
        };
        let matched = Track {
            artist: "Lead".into(),
            title: "Hit [feat. Guest]".into(),
            preview: "https://audio-ssl.itunes.apple.com/hit.m4a".into(),
            ..song.clone()
        };
        assert_eq!(
            preview_match(&song, std::slice::from_ref(&matched)),
            Some(matched.preview.clone())
        );
        for wrong in [
            Track {
                artist: "Lead Tribute".into(),
                ..matched.clone()
            },
            Track {
                title: "Hit (feat. Another Guest)".into(),
                ..matched.clone()
            },
            Track {
                title: "Hit (Live)".into(),
                ..matched.clone()
            },
            Track {
                title: "Hit (Remix)".into(),
                ..matched.clone()
            },
            Track {
                title: "Hit".into(),
                number: 3,
                ..matched.clone()
            },
            Track {
                album_id: "1002".into(),
                ..matched.clone()
            },
            Track {
                preview: String::new(),
                ..matched.clone()
            },
        ] {
            assert!(preview_match(&song, &[wrong]).is_none());
        }
        let without_id = Track {
            album_id: String::new(),
            ..song
        };
        let lead_only = Track {
            title: "Hit".into(),
            ..matched
        };
        assert!(preview_match(&without_id, &[lead_only]).is_none());
    }
}
