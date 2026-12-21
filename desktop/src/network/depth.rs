//! Song-map expansion from Sonexo's expandPool / branchOptions / extendChart.
//! These are display-only branches. Never feed them to the queue or the
//! first-ring affinity winner.
use super::*;

const LAST_LEVEL: u8 = 13;
const WINDOW: u8 = 9; // six retained layers, two extra, then the current layer
const ALTERNATIVES: usize = 7;

struct Entry<'a> {
    track: usize,
    album: String,
    song: affinity::OrbitSong<'a>,
    last: Option<u8>,
}

#[derive(Copy, Clone)]
struct Choice {
    entry: usize,
    score: Option<f64>,
    rank: f64,
}

struct Origin {
    parent: usize,
    track: usize,
    spot: (f64, f64),
    options: Vec<Choice>,
    uses: usize,
}

fn relation(a: usize, b: usize) -> (usize, usize) {
    (a.min(b), a.max(b))
}

// Approximate branchSlots in unit screen coordinates. The renderer fits
// these logical slots to the window, so resizing never re-ranks the catalog.
fn slot(level: u8, index: usize, count: usize) -> (f64, f64) {
    let phase = f64::from(level) * 2.39996;
    let j = index as f64;
    let theta = (j + 0.47 * phase.sin() + 0.096 * (j * 3.1 + phase).cos()) * std::f64::consts::TAU
        / count as f64;
    let radius = 0.5 * (0.98 + 0.041 * (phase + j * 7.4).cos());
    let curve = |v: f64| radius * v.signum() * v.abs().powf(0.83);
    (curve(theta.cos()), curve(theta.sin()))
}

impl Library {
    pub(crate) fn song_depth(&self, graph: &[Vertex]) -> Vec<(Vertex, u8)> {
        let Some(Song(center)) = graph.first().map(|v| v.view) else {
            return vec![];
        };
        let mut parents: Vec<_> = graph
            .iter()
            .enumerate()
            .filter_map(|(i, v)| (v.parent != 0).then_some((i, v.track?)))
            .collect();
        if parents.is_empty() {
            return vec![];
        }

        let root = affinity::OrbitSong::new(&self.t[center]);
        let mut seen = HashMap::new();
        let mut links = HashSet::new();
        for node in graph {
            if let Some(i) = node.track {
                seen.insert(
                    affinity::recording_key(&self.t[i]),
                    u8::from(node.parent != 0),
                );
                if let Some(j) = graph[node.parent].track {
                    links.insert(relation(i, j));
                }
            }
        }
        let mut keys = HashSet::from([affinity::recording_key(&self.t[center])]);
        let mut pool: Vec<_> = (0..self.base)
            .chain((self.base..self.t.len()).rev().take(1600))
            .filter_map(|track| {
                let t = &self.t[track];
                let first = t.title.split(|c: char| !c.is_alphanumeric()).next()?;
                if ["intro", "skit", "outro"]
                    .iter()
                    .any(|s| first.eq_ignore_ascii_case(s))
                {
                    return None;
                }
                let song = affinity::OrbitSong::new(t);
                if !root.allows(&song, &self.p.weights, self.p.lang)
                    || (self.p.different && !root.different_artist(&song))
                {
                    return None;
                }
                let key = affinity::recording_key(t);
                let last = seen.get(&key).copied();
                keys.insert(key).then(|| Entry {
                    track,
                    album: album_key(t),
                    song,
                    last,
                })
            })
            .collect();

        let mut result = vec![];
        let mut widths = [0usize; LAST_LEVEL as usize + 1];
        widths[1] = parents.len();
        for level in 2..=LAST_LEVEL {
            // Give small collections enough material for all visible rings.
            let available: Vec<_> = pool
                .iter()
                .enumerate()
                .filter(|(_, e)| e.last.is_none_or(|last| level - last >= WINDOW))
                .collect();
            let recent = level.saturating_sub(WINDOW - 1) as usize;
            let used: usize = widths[recent..level as usize].iter().sum();
            let mut count = ((available.len() + used) / WINDOW as usize).clamp(1, OUTER_RING);
            // The original desktop ring can already hold nineteen items
            // even in a small genre. Save enough to reach the first reuse.
            if level < WINDOW {
                let remaining = (WINDOW - level) as usize;
                count = count.min(available.len().div_ceil(remaining).max(1));
            }
            // A slot can lose at most count - 1 choices to its neighbors.
            let capacity = count - 1 + ALTERNATIVES;
            let mut origins = vec![];
            for (index, &(parent, track)) in parents.iter().enumerate() {
                let from = affinity::OrbitSong::new(&self.t[track]);
                let album = album_key(&self.t[track]);
                let mut options: Vec<_> = available
                    .iter()
                    .filter_map(|&(entry, row)| {
                        if row.album == album
                            || (self.p.different && !from.different_artist(&row.song))
                        {
                            return None;
                        }
                        let (score, limited) =
                            from.score(&row.song, &self.p.weights, self.p.lang)?;
                        let freshness =
                            row.last.map_or(100., |last| f64::from(level - last) * 0.18);
                        let novelty =
                            if row.last.is_some() && links.contains(&relation(track, row.track)) {
                                0.
                            } else {
                                20.
                            };
                        // Web affinity uses a 24-point scale. Limited evidence
                        // can fill a gap, but must not replace a measured match.
                        let rank = freshness + novelty + (score * 0.24).min(18.)
                            - if limited { 200. } else { 0. };
                        Some(Choice {
                            entry,
                            score: (!limited).then_some(score),
                            rank,
                        })
                    })
                    .collect();
                if options.is_empty() {
                    continue;
                }
                let order =
                    |a: &Choice, b: &Choice| b.rank.total_cmp(&a.rank).then(a.entry.cmp(&b.entry));
                if options.len() > capacity {
                    options.select_nth_unstable_by(capacity, order);
                    options.truncate(capacity);
                }
                options.sort_unstable_by(order);
                origins.push(Origin {
                    parent,
                    track,
                    spot: slot(level - 1, index, parents.len()),
                    options,
                    uses: 0,
                });
            }
            if origins.is_empty() {
                break;
            }

            parents.clear();
            let mut artists = HashMap::new();
            let mut nearest = Vec::with_capacity(origins.len());
            for j in 0..count {
                let (x, y) = slot(level, j, count);
                nearest.clear();
                for (k, origin) in origins.iter().enumerate() {
                    let (px, py) = origin.spot;
                    let distance =
                        (x - 0.73 * px).hypot(y - 0.73 * py) + 0.125 * origin.uses as f64;
                    nearest.push((k, distance));
                }
                nearest.sort_by(|a, b| a.1.total_cmp(&b.1));
                let mut best = None;
                let mut high = f64::NEG_INFINITY;
                let mut max_distance = f64::INFINITY;
                for &(k, distance) in &nearest {
                    if distance > max_distance {
                        break;
                    }
                    for &opt in origins[k]
                        .options
                        .iter()
                        .filter(|c| pool[c.entry].last != Some(level))
                        .take(ALTERNATIVES)
                    {
                        let name = artist(&self.t[pool[opt.entry].track]);
                        let repeats = artists.get(name).copied().unwrap_or(0usize);
                        let rank = opt.rank - distance * 38. - repeats as f64 * 4.;
                        if rank > high {
                            best = Some((k, opt, name));
                            high = rank;
                            max_distance = distance + 0.16;
                        }
                    }
                }
                let Some((k, choice, name)) = best else {
                    continue;
                };
                let row = &mut pool[choice.entry];
                row.last = Some(level);
                *artists.entry(name).or_default() += 1;
                let origin = &mut origins[k];
                origin.uses += 1;
                links.insert(relation(origin.track, row.track));
                parents.push((graph.len() + result.len(), row.track));
                let mut v = Vertex::new(self, Song(row.track));
                v.parent = origin.parent;
                v.score = choice.score;
                result.push((v, level));
            }
            widths[level as usize] = parents.len();
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn song_layers_follow_real_previous_level_links_without_visible_repeats() {
        let db = Library::new(Default::default());
        // Exercise both a wide catalog and a smaller, genre-filtered one.
        for seed in [0, 415] {
            let base = db.graph(Song(seed), &[], 0);
            let extra = db.song_depth(&base);
            assert_eq!(extra.last().map(|v| v.1), Some(13));
            let mut layers: Vec<_> = base
                .iter()
                .map(|n| (n.track.unwrap(), u8::from(n.parent != 0)))
                .collect();
            let mut shown: HashMap<_, _> = layers
                .iter()
                .map(|&(i, d)| (affinity::recording_key(&db.t[i]), d))
                .collect();
            let mut counts = [0; LAST_LEVEL as usize + 1];
            for (v, level) in extra {
                let (parent, prior) = layers[v.parent];
                assert_eq!(level, prior + 1);
                let i = v.track.unwrap();
                assert_eq!(v.view, Song(i));
                assert!(!v.gold);
                assert_ne!(i, seed);
                assert_ne!(album_key(&db.t[parent]), album_key(&db.t[i]));
                let m = affinity::compare(&db.t[parent], &db.t[i], &db.p.weights);
                assert!(m.linked);
                assert_eq!(v.score, (!m.limited).then_some(m.score));
                if let Some(last) = shown.insert(affinity::recording_key(&db.t[i]), level) {
                    assert!(level - last >= WINDOW);
                }
                counts[level as usize] += 1;
                layers.push((i, level));
            }
            assert!(counts[2..].iter().all(|n| (1..=OUTER_RING).contains(n)));
        }
    }

    #[test]
    fn song_layers_stop_when_there_are_no_eligible_branches() {
        let mut db = Library::new(Default::default());
        assert!(db.song_depth(&[]).is_empty());
        assert!(db.song_depth(&[Vertex::new(&db, Song(0))]).is_empty());
        let mut graph = db.graph(Song(0), &[], 0);
        graph[0].view = Orbit;
        assert!(db.song_depth(&graph).is_empty());
        graph[0].view = Song(0);
        db.p.weights = [0; 8];
        assert!(db.song_depth(&graph).is_empty());
    }
}
