//! Artist filtering is independent of recording IDs, history and song scores.
use super::{fold, lead, words, Track};

#[derive(Default)]
pub(super) struct Credits {
    names: Vec<String>,
}

impl Credits {
    pub(super) fn new(track: &Track) -> Self {
        let mut result = Self::default();
        // A compilation's album artist is not a performer on every song.
        let artist = fold(track.artist.trim());
        let artist = artist.strip_suffix(" - topic").unwrap_or(&artist);
        if matches!(
            words(artist).as_str(),
            "" | "various artists" | "varios artistas" | "unknown artist" | "artista desconocido"
        ) {
            return result;
        }
        result.add(artist);
        // Keep established artist identities (e.g. an orchestra leader).
        result.add(&fold(&lead(track)));
        let (_, guests) = crate::catalog::featured(&track.title);
        result.parse(artist.to_owned());
        if !guests.is_empty() {
            result.parse(fold(guests));
        }
        result
    }

    fn parse(&mut self, mut credit: String) {
        for sep in [
            " feat. ",
            " feat ",
            " ft. ",
            " ft ",
            " featuring ",
            " with ",
            " con ",
            " w/ ",
            " x ",
        ] {
            if credit.contains(sep) {
                credit = credit.replace(sep, ";");
            }
        }
        for name in credit.split(';') {
            self.add(name);
            // Keep ambiguous names such as Tyler, The Creator and Florence
            // & The Machine intact. Do not split every "and", "y" or "e".
            if name.contains(", the ") && !name.contains(" & ") {
                continue;
            }
            for part in name.split(", ") {
                self.add(part);
                if part.contains(" & ") && !part.contains(" & the ") {
                    for member in part.split(" & ") {
                        self.add(member);
                    }
                }
            }
        }
    }

    fn add(&mut self, artist: &str) {
        let name = words(artist);
        if !name.is_empty() && !self.names.contains(&name) {
            self.names.push(name);
        }
    }

    pub(super) fn different(&self, other: &Self) -> bool {
        !self.names.is_empty()
            && !other.names.is_empty()
            && self.names.iter().all(|name| !other.names.contains(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::affinity::{allows, recording_key, OrbitSong};

    fn song(artist: &str, title: &str) -> Track {
        Track {
            artist: artist.into(),
            title: title.into(),
            ..Track::default()
        }
    }

    #[test]
    fn collaborations_cannot_lead_back_to_a_credited_artist() {
        let songs = crate::catalog::load();
        for (title, artist) in [
            ("Die With A Smile", "Lady Gaga"),
            ("Olimpo", "Fuerza Regida"),
            ("Flower In A Hurricane", "Tame Impala"),
            ("VOGUE (feat. Tame Impala & FKA Twigs)", "Tame Impala"),
            ("Ran To Atlanta", "Drake"),
        ] {
            let joint = songs.iter().find(|s| s.title == title).unwrap();
            let solo = songs.iter().find(|s| s.artist == artist).unwrap();
            assert!(allows(joint, solo, 0, false));
            assert!(!allows(joint, solo, 0, true), "{title} to {artist}");
            assert!(!allows(solo, joint, 0, true), "{artist} to {title}");
            assert!(!OrbitSong::new(joint).different_artist(&OrbitSong::new(solo)));
            assert_eq!(recording_key(joint), joint.recording);
        }
    }

    #[test]
    fn matches_complete_credits_across_providers_and_keeps_distinct_names() {
        let solo = song("José O’Neill", "Canción");
        for other in [
            song("JOSE O'NEILL - Topic", "Tema"),
            song("Ana ft. José O'Neill", "Tema"),
            song("Ana", "Tema [feat. Jose O'Neill]"),
        ] {
            assert!(!allows(&solo, &other, 0, true));
        }
        for (a, b) in [
            ("Lady Gaga", "Lady Gaga Tribute"),
            ("Tyler, The Creator", "Tyler"),
            ("Florence & The Machine", "Florence"),
            ("Sia", "ROSALÍA"),
        ] {
            assert!(allows(&song(a, "A"), &song(b, "B"), 0, true));
        }
        assert!(!allows(&solo, &song("Various Artists", "B"), 0, true));
        assert!(!allows(&solo, &song("", "B"), 0, true));
    }
}
