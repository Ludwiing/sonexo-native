//! Public My Orbit snapshots follow src/features/share/orbit-data.js.
//! The server derives its static card from the music when points are absent.
use super::{post_public, valid_alias, PublicTrack, Result, Track, INVALID};
use serde::Serialize;
use std::sync::{Arc, OnceLock};

#[derive(Default)]
pub(crate) struct OrbitShare {
    pub alias: String,
    pub preview: Option<Arc<OrbitPreview>>,
    pub result: Option<Arc<OnceLock<Result<String>>>>,
    pub error: Option<String>,
}

/// Keep the reviewed bytes frozen even if a sync changes the library.
pub(crate) struct OrbitPreview {
    pub alias: String,
    pub songs: Vec<String>,
    pub albums: Vec<String>,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
struct PublicOrbit<'a> {
    view: &'static str,
    orbit: Vec<PublicTrack>,
    albums: Vec<PublicTrack>,
    alias: &'a str,
}

fn music_label(s: &str) -> bool {
    let value = s.trim().to_lowercase();
    !value.contains("://")
        && !value.starts_with('/')
        && !value.contains('\\')
        && !["file:", "data:", "javascript:"]
            .iter()
            .any(|p| value.starts_with(p))
}

fn album_artist(t: &Track) -> &str {
    if t.album_artist.trim().is_empty() {
        &t.artist
    } else {
        &t.album_artist
    }
}

fn public_item(t: &Track, album: bool) -> Result<PublicTrack> {
    let mut item = if album {
        // A saved album is represented by a track in the desktop library.
        // Do not disclose which track was used as its representative.
        PublicTrack::encode(&Track {
            album: t.album.clone(),
            artist: album_artist(t).to_owned(),
            album_id: t.album_id.clone(),
            cover: t.cover.clone(),
            genres: t.album_genres.clone(),
            ..Default::default()
        })?
    } else {
        PublicTrack::encode(t)?
    };
    if let PublicTrack::Full(_, song, artist, title, _, _, _, genres) = &mut item {
        if ![song, artist, title].iter().all(|s| music_label(s)) {
            return Err(INVALID.into());
        }
        genres.retain(|s| music_label(s));
    }
    item.validate_fields(album)?;
    Ok(item)
}

impl OrbitPreview {
    pub fn prepare(songs: &[Track], albums: &[&Track], mode: usize, alias: &str) -> Result<Self> {
        let count = songs.len() + albums.len();
        if !(1..=500).contains(&count) {
            return Err(
                "Máximo de 500 canciones y álbumes en total / Up to 500 songs and albums combined"
                    .into(),
            );
        }
        let alias = alias.trim();
        let alias = if alias.is_empty() { "Guest" } else { alias };
        if !valid_alias(alias) {
            return Err("Revisa el nombre público (máximo 32 caracteres) / Check the public name (up to 32 characters)".into());
        }
        let data = PublicOrbit {
            view: if songs.is_empty() {
                "albums"
            } else {
                match mode {
                    1 => "albums",
                    2 => "artists",
                    3 => "genres",
                    _ => "songs",
                }
            },
            orbit: songs
                .iter()
                .map(|t| public_item(t, false))
                .collect::<Result<_>>()?,
            albums: albums
                .iter()
                .map(|t| public_item(t, true))
                .collect::<Result<_>>()?,
            alias,
        };
        let bytes = serde_json::to_vec(&data).map_err(|_| INVALID)?;
        if bytes.len() > 512 * 1024 {
            return Err("La órbita supera 512 KiB / Orbit exceeds 512 KiB".into());
        }
        Ok(Self {
            alias: alias.to_owned(),
            songs: songs
                .iter()
                .map(|t| format!("{} · {}", t.title, t.artist))
                .collect(),
            albums: albums
                .iter()
                .map(|t| format!("{} · {}", t.album, album_artist(t)))
                .collect(),
            bytes,
        })
    }

    /// Only after the second, explicit click. Never fall back to a shortener.
    pub fn publish(&self) -> Result<String> {
        post_public(self.bytes.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::share::{published_url, Shared};

    fn sample() -> Track {
        Track {
            id: "PRIVATE:identity".into(),
            artist: "Artista".into(),
            album: "Disco".into(),
            title: "Canción".into(),
            album_id: "345".into(),
            apple: "678".into(),
            preview: "file:///PRIVATE.ogg".into(),
            cover: "https://example.org/PRIVATE".into(),
            youtube: "PRIVATE".into(),
            sources: vec!["https://example.org/PRIVATE".into()],
            genres: vec!["Rock".into(), "file:///PRIVATE".into()],
            ..Default::default()
        }
    }

    #[test]
    fn public_snapshot_is_frozen_and_narrow() {
        let mut song = sample();
        let album = Track {
            title: "PRIVATE-album-track".into(),
            apple: "123123".into(),
            ..sample()
        };
        let draft = OrbitPreview::prepare(std::slice::from_ref(&song), &[&album], 2, "").unwrap();
        song.title = "Changed after review".into();
        assert_eq!((draft.songs.len(), draft.albums.len()), (1, 1));
        assert!(!draft.songs[0].contains(&song.title));
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&draft.bytes).unwrap(),
            serde_json::json!({
                "view":"artists", "alias":"Guest",
                "orbit":[["345","Canción","Artista","Disco",0,"",678,["Rock"]]],
                "albums":[["345","","Artista","Disco",0,"",0,[]]]
            })
        );
        let map = serde_json::from_slice::<Shared>(&draft.bytes)
            .unwrap()
            .decode(&[])
            .unwrap();
        assert_eq!(map.name, "Órbita de Guest");
        assert_eq!(map.tracks[0].title, "Canción");
        assert!(map.tracks[0].preview.is_empty());
        assert_eq!(map.tracks[0].apple, "678");
    }

    #[test]
    fn public_snapshot_validates_the_entire_selection_and_link() {
        let item = sample();
        let draft = OrbitPreview::prepare(&[], &[&item], 0, " Luna O’Neill ").unwrap();
        let map = serde_json::from_slice::<Shared>(&draft.bytes)
            .unwrap()
            .decode(std::slice::from_ref(&item))
            .unwrap();
        assert_eq!(map.name, "Órbita de Luna O’Neill · Pistas del catálogo");
        assert_eq!(map.tracks.len(), 1);
        assert!(OrbitPreview::prepare(&[], &[], 1, "Guest").is_err());
        assert!(OrbitPreview::prepare(&vec![item.clone(); 500], &[], 1, "Guest").is_ok());
        assert!(OrbitPreview::prepare(&vec![item.clone(); 500], &[&item], 1, "Guest").is_err());
        assert!(OrbitPreview::prepare(&[], &[&item], 1, "mail@example.org").is_err());
        for title in [
            "file:///tmp/private",
            "/home/user/private",
            "C:\\private",
            "https://example.org",
        ] {
            assert!(OrbitPreview::prepare(
                &[Track {
                    title: title.into(),
                    ..sample()
                }],
                &[],
                0,
                ""
            )
            .is_err());
        }
        assert!(published_url(br#"{"id":"https://example.org"}"#).is_err());
        assert_eq!(
            published_url(br#"{"id":"g-12abcDEF567"}"#).unwrap(),
            "https://www.sonexo.app/g-12abcDEF567"
        );
    }
}
