use super::*;
use crate::catalog;

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-9, "{actual} != {expected}");
}

#[test]
fn upstream_all_23280_ranked_neighbors() {
    let tracks = catalog::load();
    let mut cases = include_str!("../../tests/fixtures/rankings.tsv").lines();
    for (preset, weights) in PRESETS.iter().enumerate() {
        for seed in 0..tracks.len() {
            let mut fields = cases.next().unwrap().split('\t');
            assert_eq!(fields.next().unwrap().parse::<usize>().unwrap(), preset);
            assert_eq!(fields.next().unwrap().parse::<usize>().unwrap(), seed);
            let ranked = rank(&tracks, seed, weights, 0, false, 8);
            assert_eq!(
                ranked.len(),
                8,
                "missing branches from {}",
                tracks[seed].title
            );
            for (i, m) in ranked {
                let mut v = fields.next().unwrap().split(',');
                let j = v.next().unwrap().parse::<usize>().unwrap();
                assert_eq!(
                    i, j,
                    "preset {preset}, seed {seed} ({})",
                    tracks[seed].title
                );
                close(m.score, v.next().unwrap().parse().unwrap());
                assert_eq!(m.star, v.next() == Some("1"));
                assert!(m.linked);
            }
            assert!(fields.next().is_none());
        }
    }
    assert!(cases.next().is_none());
}

#[test]
fn upstream_all_9216_album_comparisons() {
    let tracks = catalog::load();
    let mut albums: Vec<Vec<&Track>> = Vec::new();
    for t in &tracks {
        if albums
            .last()
            .is_none_or(|group| group[0].album_id != t.album_id)
        {
            albums.push(Vec::new());
        }
        albums.last_mut().unwrap().push(t);
    }
    assert_eq!(albums.len(), 96);
    let mut cases = include_str!("../../tests/fixtures/albums.tsv").lines();
    for (i, left) in albums.iter().enumerate() {
        let mut fields = cases.next().unwrap().split('\t');
        assert_eq!(fields.next().unwrap().parse::<usize>().unwrap(), i);
        for right in &albums {
            let mut v = fields.next().unwrap().split(',');
            let m = compare_albums(left, right, &PRESETS[0]);
            close(m.score, v.next().unwrap().parse().unwrap());
            assert_eq!(m.star, v.next() == Some("1"));
            assert_eq!(m.linked, v.next() == Some("1"));
            assert_eq!(m.mass, v.next().unwrap().parse::<u16>().unwrap());
        }
        assert!(fields.next().is_none());
    }
    assert!(cases.next().is_none());
}

#[test]
fn missing_weights_are_excluded_and_zeroes_count() {
    let a = Track {
        title: "First".into(),
        genres: vec!["pop".into()],
        themes: vec!["amor".into()],
        bpm: 105.,
        ..Default::default()
    };
    let b = Track {
        title: "Second".into(),
        themes: vec!["fiesta".into()],
        ..a.clone()
    };
    let mut w = [0, 50, 50, 100, 0, 0, 0, 0];
    let m = compare(&a, &b, &w);
    assert_eq!(m.mass, 200);
    assert_eq!(m.values[3], Some(0.));
    close(m.score, 50.);
    assert!(m.star);
    w[1] = 49;
    let almost = compare(&a, &b, &w);
    assert_eq!(almost.score.round(), 50.);
    assert!(!almost.star);
    let unknown = compare(&a, &Track::default(), &w);
    assert_eq!(unknown.mass, 0);
    assert!(!unknown.star && !unknown.linked);
}

#[test]
fn shuffle_and_language_filters_leave_the_base_map_unchanged() {
    let tracks = catalog::load();
    let initial = rank(&tracks, 0, &PRESETS[0], 0, false, 64);
    let visible = initial.iter().take(8).map(|r| r.0).collect::<Vec<_>>();
    let next = shuffle(&tracks, &initial, &visible, 8, &mut 42);
    assert_eq!(next.len(), 8);
    assert!(next.iter().all(|id| !visible.contains(id)));
    assert_eq!(next.iter().collect::<HashSet<_>>().len(), 8);
    assert_eq!(next, shuffle(&tracks, &initial, &visible, 8, &mut 42));
    let filtered = rank(&tracks, 0, &PRESETS[0], 1, true, 8);
    assert!(!filtered.is_empty());
    for (j, _) in filtered {
        assert_eq!(tracks[j].language, "en");
        assert_ne!(tracks[j].artist, tracks[0].artist);
    }
    assert_eq!(rank(&tracks, 0, &PRESETS[0], 0, false, 64), initial);
}

#[test]
fn edits_invalidate_cached_profiles() {
    let mut tracks = catalog::load();
    let w = [0, 0, 0, 0, 0, 0, 100, 0];
    tracks[0].chords = "G#m E B F#".into();
    tracks[1].chords = "Am F C G".into();
    close(compare(&tracks[0], &tracks[1], &w).score, 100.);
    tracks[1].chords = "G G G G".into();
    close(compare(&tracks[0], &tracks[1], &w).score, 0.);
}

#[test]
fn versions_preserve_subtitles_and_collaborators() {
    for variant in [
        "Obsesión (Live)",
        "Obsesión - Live at Madison Square Garden, 2007",
        "Obsesion [En Vivo en Santo Domingo]",
        "Obsesión (Acústico)",
        "Obsesión - Alternate Take 3",
        "Obsesión - 2023 Remaster",
        "Obsesión (English Remix)",
        "Obsesión (feat. Invitado) - Radio Edit",
        "Obsesión Live at the Apollo",
    ] {
        assert_eq!(title_key(variant), "obsesion", "{variant}");
    }
    assert_eq!(title_key("9:15 (Nueve & Quince)"), "9 15 nueve quince");
    assert_ne!(title_key("Forever - Live Forever"), "forever");
    let t = Track {
        title: "Thunder Road (Live)".into(),
        artist: "Bruce Springsteen & The E Street Band".into(),
        ..Default::default()
    };
    assert_eq!(recording_key(&t), "bruce springsteen|thunder road");
}

#[test]
fn artist_comparison_is_symmetric_and_counts_unlinked_tracks() {
    let make = |title: &str, genres: Vec<String>| Track {
        title: title.into(),
        genres,
        ..Default::default()
    };
    let a = make("First", vec!["pop".into()]);
    let b = make("Second", vec!["pop".into()]);
    let c = make("Third", vec!["jazz".into()]);
    let left = [&a, &c];
    let right = [&b];
    let ab = compare_artists(&left, &right, &PRESETS[0]);
    let ba = compare_artists(&right, &left, &PRESETS[0]);
    close(ab.score, 75.);
    close(ab.score, ba.score);
    assert!(!ab.star);
}

#[test]
fn word_frequency_is_local_to_one_comparison() {
    assert_eq!(word_affinity("", "casa"), None);
    close(word_affinity("Árbol, SOL", "sol arbol").unwrap(), 1.);
    close(word_affinity("a a b", "b").unwrap(), 1. / 5_f64.sqrt());
    let tracks = catalog::load();
    let (a, b) = (&tracks[0], &tracks[1]);
    let prior = compare(a, b, &PRESETS[0]);
    let manual = compare_with_words(a, b, &PRESETS[0], 0.3);
    assert_eq!(manual.values[3], Some(0.3));
    assert_eq!(prior, compare(a, b, &PRESETS[0]));
}

#[test]
fn upstream_all_7140_artist_comparisons() {
    let tracks = catalog::load();
    let lines = include_str!("../../tests/fixtures/artists.tsv");
    let groups: Vec<_> = lines
        .lines()
        .map(|line| {
            let mut fields = line.split('\t');
            let artist = fields.next().unwrap();
            let songs: Vec<_> = fields
                .next()
                .unwrap()
                .split(',')
                .map(|k| &tracks[k.parse::<usize>().unwrap()])
                .collect();
            (artist, songs)
        })
        .collect();
    assert_eq!(groups.len(), 85);
    for ((artist, left), line) in groups.iter().zip(lines.lines()) {
        let mut fields = line.split('\t').skip(2);
        for (target, right) in &groups {
            if artist == target {
                continue;
            }
            let (score, star) = fields.next().unwrap().split_once(',').unwrap();
            let m = compare_artists(left, right, &PRESETS[0]);
            close(m.score, score.parse().unwrap());
            assert_eq!(m.star, star == "1", "{artist} → {target}");
        }
        assert!(fields.next().is_none());
    }
}
