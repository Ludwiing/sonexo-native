//! Resolve public and private Sonexo tuples against the same local editions.
//! A title on a compilation is not unique. Keep the complete title (including
//! Live, Remix, etc.) and artist together and never override a pinned ID.
use crate::{
    library::{conflicting_edition, fold},
    model::Track,
};
use std::collections::HashMap;

fn label(text: &str) -> String {
    let key = fold(text);
    if key.is_empty() {
        text.trim().to_lowercase()
    } else {
        key
    }
}

fn labels(t: &Track) -> (String, String) {
    (label(&t.title), label(&t.artist))
}

#[derive(Default)]
pub(crate) struct RecordingIndex(HashMap<(String, String), Vec<usize>>);

impl RecordingIndex {
    pub(crate) fn new(catalog: &[Track]) -> Self {
        let mut index = Self::default();
        for (i, t) in catalog.iter().enumerate() {
            index.0.entry(labels(t)).or_default().push(i);
        }
        index
    }

    pub(crate) fn find<'a>(&self, catalog: &'a [Track], t: &Track) -> Option<&'a Track> {
        let album = label(&t.album);
        let mut best = None;
        let mut ambiguous = false;
        for &i in self.0.get(&labels(t))? {
            let row = &catalog[i];
            if conflicting_edition(t, row) {
                continue;
            }
            let same_track = !t.apple.is_empty() && t.apple == row.apple;
            let same_release = !t.album_id.is_empty() && t.album_id == row.album_id;
            let same_album = !album.is_empty() && album == label(&row.album);
            if !same_track
                && !same_release
                && !same_album
                && !album.is_empty()
                && !row.album.is_empty()
            {
                continue;
            }
            let rank = (
                same_track,
                same_release,
                same_album,
                t.title == row.title && t.artist == row.artist,
            );
            match best {
                Some((_, prev)) if rank < prev => continue,
                Some((_, prev)) if rank == prev => ambiguous = true,
                _ => {
                    best = Some((row, rank));
                    ambiguous = false;
                }
            }
        }
        // A sparse public tuple cannot choose between two different versions.
        if ambiguous {
            None
        } else {
            best.map(|(row, _)| row)
        }
    }
}
