//! MIT-licensed public IDs and upload metadata from sr3m/sonexo
//! src/data/youtube.js (youtubePicks and catalogVideoInfo). No media is bundled.
use super::{credited, topic_recording, video_id, OnceLock, Track};
use std::collections::HashMap;

type Video = (String, String, String); // ID, verified title and owner when available
type Index = HashMap<(String, String), Vec<(String, Vec<Video>)>>;

// The web also offers other editions as manual choices. Do not autoplay
// a concert or a remix in place of a studio recording after an embed error.
fn same_version(song: &str, upload: &str) -> bool {
    if upload.is_empty() {
        return true;
    }
    let upload = format!(" {} ", credited::clean(upload));
    let song = format!(" {song} ");
    [
        " live ",
        " en vivo ",
        " en directo ",
        " remix ",
        " acoustic ",
        " cover ",
    ]
    .iter()
    .all(|tag| !upload.contains(tag) || song.contains(tag))
}

fn index() -> &'static Index {
    static INDEX: OnceLock<Index> = OnceLock::new();
    INDEX.get_or_init(|| {
        let data: Vec<(String, String, Vec<Video>)> =
            serde_json::from_str(include_str!("../../../assets/youtube.json"))
                .expect("invalid bundled YouTube metadata");
        let mut index = Index::new();
        for (artist, title, mut videos) in data {
            let (artist, title, guest) = credited::identity(&artist, &title);
            videos.retain(|(_, upload, _)| same_version(&title, upload));
            if videos.is_empty() {
                continue;
            }
            if !guest.is_empty() {
                // Some shops write "Drake & Lil Durk" in the artist field.
                index
                    .entry((format!("{artist} {guest}"), title.clone()))
                    .or_default()
                    .push((guest.clone(), videos.clone()));
            }
            index
                .entry((artist, title))
                .or_default()
                .push((guest, videos));
        }
        index
    })
}

fn matches(track: &Track) -> Option<&'static [Video]> {
    let (artist, title, guest) = credited::identity(&track.artist, &track.title);
    if artist.is_empty() || title.is_empty() {
        return None;
    }
    let mut matched = index()
        .get(&(artist, title))?
        .iter()
        .filter(|(found, _)| guest.is_empty() || *found == guest);
    let (_, videos) = matched.next()?;
    if matched.any(|(_, other)| other != videos) {
        return None;
    }
    // A manually assigned ID can be a different recording. Only offer
    // alternatives to an ID that actually belongs to this catalog row.
    if !track.youtube.trim().is_empty() {
        let saved = video_id(&track.youtube)?;
        if !videos.iter().any(|(id, _, _)| *id == saved) {
            return None;
        }
    }
    Some(videos)
}

pub(super) fn ids(track: &Track) -> impl Iterator<Item = &'static str> {
    matches(track)
        .unwrap_or_default()
        .iter()
        .map(|(id, _, _)| id.as_str())
}

pub(super) fn topic(track: &Track) -> Option<&'static str> {
    // LOCAL_MUSIC has the verified ID pairs for stored choices. Upstream
    // sometimes groups different editions in a single list of alternatives.
    if !track.youtube.trim().is_empty() {
        return None;
    }
    matches(track)?.iter().find_map(|(id, title, owner)| {
        (!owner.is_empty()
            && topic_recording(track, &title.as_str().into(), &owner.as_str().into()))
        .then_some(id.as_str())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concert_alternatives_cannot_replace_a_studio_track_on_their_own() {
        let track = Track {
            artist: "Caramelos de Cianuro".into(),
            title: "Verónica".into(),
            ..Default::default()
        };
        assert_eq!(ids(&track).collect::<Vec<_>>(), ["z1L5JpLOa2w"]);
        let track = Track {
            youtube: "zRyd8FXJyjc".into(),
            ..track
        };
        assert_eq!(
            super::super::youtube_candidates(&track).unwrap(),
            ["zRyd8FXJyjc"]
        );
    }

    #[test]
    fn every_reference_is_a_bare_video_id() {
        for entries in index().values() {
            for (_, videos) in entries {
                assert!(!videos.is_empty());
                for (id, _, _) in videos {
                    assert_eq!(video_id(id).as_ref(), Some(id));
                }
            }
        }
    }

    #[test]
    fn guest_can_move_without_changing_the_recording_or_losing_the_alternative() {
        let song = |artist: &str, title: &str| Track {
            artist: artist.into(),
            title: title.into(),
            ..Default::default()
        };
        for (artist, title) in [
            ("Drake", "Laugh Now Cry Later (feat. Lil Durk)"),
            ("Drake", "Laugh Now Cry Later"),
            ("Drake", "Laugh Now Cry Later [ft. Lil Durk]"),
            ("Drake feat. Lil Durk", "Laugh Now Cry Later"),
            ("Drake & Lil Durk", "Laugh Now Cry Later"),
            ("Drake", "Laugh Now Cry Later featuring Lil Durk"),
        ] {
            assert_eq!(
                ids(&song(artist, title)).collect::<Vec<_>>(),
                ["JFm7YDVlqnI", "zbWpjizpJfI"]
            );
        }
        for suffix in [
            " (Live)",
            " (Remix)",
            " ft. Lil Durk - Live",
            " (feat. Another)",
        ] {
            assert!(ids(&song("Drake", &format!("Laugh Now Cry Later{suffix}")))
                .next()
                .is_none());
        }
        let mut track = song("Capinera", "Il volo");
        assert_eq!(ids(&track).next(), Some("CtAsw1pXWBw"));
        track.youtube = "aaaaaaaaaaa".into();
        assert!(ids(&track).next().is_none());
    }
}
