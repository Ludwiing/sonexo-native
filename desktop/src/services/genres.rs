//! Genre lookups use tags on recordings. Free text in a title does not prove a genre.
use super::*;
use crate::catalog::{genre_index, genres, memberships};

fn tagged_recording(row: &Value) -> Option<Track> {
    if string(row, "source") != "lb" {
        return parse_song(row);
    }
    let release = string(row, "release");
    let id = string(row, "id");
    let artist = string(row, "artist");
    let title = string(row, "title");
    let album = string(row, "album");
    if !discovery::is_uuid(&release)
        || !discovery::is_uuid(&id)
        || artist.is_empty()
        || album.is_empty()
        || title.is_empty()
    {
        return None;
    }
    Some(Track {
        id: format!("mb:{release}:{id}"),
        artist,
        title,
        album,
        cover: format!("https://coverartarchive.org/release/{release}/front-250"),
        album_id: release,
        year: row["year"]
            .as_u64()
            .filter(|n| *n <= 2200)
            .unwrap_or_default() as u16,
        sources: vec![format!("https://musicbrainz.org/recording/{id}")],
        external: true,
        ..Default::default()
    })
}

fn from_directory(data: &Value, name: &str) -> Vec<Track> {
    let mut seen = HashSet::new();
    rows(&data["results"])
        .iter()
        .take(150)
        .filter_map(tagged_recording)
        .filter(|t| seen.insert(key(t)))
        .map(|mut t| {
            if !t.genres.contains(&name.to_string()) {
                t.genres.insert(0, name.to_owned())
            }
            t
        })
        .collect()
}
pub fn directory(g: usize) -> Response<Vec<Track>> {
    let genres = genres();
    let genre = genres.get(g).ok_or("Unknown genre")?;
    let term = genre.en.to_lowercase();
    // Use an exact tag first. The desktop client can still query Apple if the relay is down.
    if let Ok(data) = get("https://www.sonexo.app/api/search", &[("genre", &term)]) {
        let v = from_directory(&data, &genre.name);
        if !v.is_empty() {
            return Ok(v);
        }
    }
    let data = get(
        "https://itunes.apple.com/search",
        &[
            ("term", &term),
            ("attribute", "genreIndex"),
            ("country", "US"),
            ("entity", "song"),
            ("limit", "100"),
        ],
    )?;
    let mut out = Vec::new();
    for row in rows(&data["results"]).iter().take(100) {
        if let Some(mut t) = parse_song(row) {
            if genre_index(&string(row, "primaryGenreName"), &genres) == Some(g) {
                t.genres.insert(0, genre.name.clone())
            }
            if memberships(&t, &genres).contains(&g) {
                out.push(t)
            }
        }
    }
    Ok(out)
}
#[test]
fn directory_ignores_invalid_mbids_and_merges_repeats() {
    let row = serde_json::json!({"id":"abcdefab-1234-abcd-1234-123456789012","source":"lb","artist":"A","title":"B","album":"C","release":"00000000-abcd-abcd-1234-123456789012"});
    let data = serde_json::json!({"results":[row,row,{"source":"lb","release":"invalid"}]});
    let r = from_directory(&data, "Bachata");
    assert_eq!(r.len(), 1);
    assert_eq!(r[0].genres, ["Bachata"]);
}
