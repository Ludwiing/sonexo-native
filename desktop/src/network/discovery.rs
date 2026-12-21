//! Expand a personal song map in rounds, following orbitSystemSteps in
//! sr3m/sonexo. Keep these recommendations separate from collection members.
use super::*;

const LIMIT: usize = 120;
const MIN_SCORE: f64 = 100. * 3.2 / 24.;

struct Entry<'a> {
    track: usize,
    album: String,
    title: String,
    recording: String,
    song: affinity::OrbitSong<'a>,
}

fn title(t: &Track) -> String {
    if t.affinity_key.is_empty() {
        affinity::title_key(&t.title)
    } else {
        t.affinity_key.clone()
    }
}

#[derive(Default)]
struct Seen {
    titles: HashSet<String>,
    recordings: HashSet<String>,
}
impl Seen {
    fn available(&self, row: &Entry<'_>) -> bool {
        !self.titles.contains(&row.title) && !self.recordings.contains(&row.recording)
    }
}

struct Choice {
    entry: usize,
    score: f64,
    limited: bool,
}

struct Source {
    parent: usize,
    choices: std::vec::IntoIter<Choice>,
}

impl Source {
    fn new(db: &Library, parent: usize, track: usize, pool: &[Entry<'_>], seen: &Seen) -> Self {
        let from = affinity::OrbitSong::new(&db.t[track]);
        let album = album_key(&db.t[track]);
        let mut choices: Vec<_> = pool
            .iter()
            .enumerate()
            .filter_map(|(entry, row)| {
                if !seen.available(row) || (db.p.different && !from.different_artist(&row.song)) {
                    return None;
                }
                let (score, limited) = from.score(&row.song, &db.p.weights, db.p.lang)?;
                (score >= MIN_SCORE).then_some(Choice {
                    entry,
                    score,
                    limited,
                })
            })
            .collect();
        let same_album = |c: &Choice| pool[c.entry].album == album;
        choices.sort_by(|a, b| {
            a.limited
                .cmp(&b.limited)
                .then_with(|| b.score.total_cmp(&a.score))
                .then_with(|| same_album(a).cmp(&same_album(b)))
        });
        // Prefer another cover scoring at least 40% of the leader. Never
        // promote a sparse store match above a measured alternative.
        let cutoff = choices.first().map_or(0., |c| c.score * 0.4);
        let mut covers = HashSet::new();
        let (mut first, rest): (Vec<_>, Vec<_>) = choices
            .into_iter()
            .partition(|c| !c.limited && c.score >= cutoff && covers.insert(&pool[c.entry].album));
        first.extend(rest);
        Self {
            parent,
            choices: first.into_iter(),
        }
    }

    fn take(&mut self, pool: &[Entry<'_>], seen: &mut Seen) -> Option<(Vertex, usize)> {
        let choice = self.choices.find(|c| seen.available(&pool[c.entry]))?;
        let row = &pool[choice.entry];
        seen.titles.insert(row.title.clone());
        seen.recordings.insert(row.recording.clone());
        Some((
            Vertex {
                view: Song(row.track),
                track: Some(row.track),
                parent: self.parent,
                score: (!choice.limited).then_some(choice.score),
                gold: false,
            },
            choice.entry,
        ))
    }
}

impl Library {
    /// Append in order. A positive band is a new center, zero a local moon.
    /// Each parent is the actual song compared, indexed in graph + output.
    pub(crate) fn discovery(&self, view: View, graph: &[Vertex]) -> Vec<(Vertex, u8)> {
        if !matches!(view, Orbit | DemoOrbit)
            && !matches!(view, Snapshot(i) if self.p.maps.get(i).is_some_and(|m| m.orbit))
        {
            return vec![];
        }
        let mut roots: Vec<_> = graph
            .iter()
            .enumerate()
            .skip(1)
            .filter_map(|(index, v)| match v.view {
                Song(i) if v.parent == 0 => Some((index, i)),
                _ => None,
            })
            .collect();
        if roots.is_empty() {
            return vec![];
        }
        // Visiting a snapshot must not use the guest's local hearts to
        // decide which of the host's songs are allowed to branch.
        if view == Orbit && roots.iter().any(|&(_, i)| self.stat(i).liked) {
            roots.retain(|&(_, i)| self.stat(i).liked);
        }
        let mut seen = Seen::default();
        for i in self
            .group(view)
            .into_iter()
            .chain(graph.iter().filter_map(|v| v.track))
        {
            seen.titles.insert(title(&self.t[i]));
            seen.recordings.insert(affinity::recording_key(&self.t[i]));
        }
        let pool: Vec<_> = (0..self.base)
            .chain((self.base..self.t.len()).rev().take(1600))
            .filter_map(|track| {
                let t = &self.t[track];
                let title = title(t);
                if matches!(
                    title.split_whitespace().next(),
                    None | Some("intro" | "skit" | "outro")
                ) || seen.titles.contains(&title)
                {
                    return None;
                }
                let recording = affinity::recording_key(t);
                if seen.recordings.contains(&recording) {
                    return None;
                }
                Some(Entry {
                    track,
                    album: album_key(t),
                    title,
                    recording,
                    song: affinity::OrbitSong::new(t),
                })
            })
            .collect();
        let mut frontier: Vec<_> = roots
            .into_iter()
            .map(|(index, track)| Source::new(self, index, track, &pool, &seen))
            .collect();
        let mut output = Vec::with_capacity(LIMIT);
        for layer in 1..=5 {
            if frontier.is_empty() || output.len() + 2 > LIMIT {
                break;
            }
            let mut next = Vec::new();
            let forks = if frontier.len() <= 5 { 2 } else { 1 };
            let moons = if frontier.len() > 15 { 2 } else { 3 };
            for _ in 0..forks {
                for source in &mut frontier {
                    if output.len() + 2 > LIMIT {
                        break;
                    }
                    let Some((center, index)) = source.take(&pool, &mut seen) else {
                        continue;
                    };
                    let row = &pool[index];
                    let mut child =
                        Source::new(self, graph.len() + output.len(), row.track, &pool, &seen);
                    let Some((moon, _)) = child.take(&pool, &mut seen) else {
                        // A center must have a satellite. Release the unused
                        // recording so another branch may still include it.
                        seen.titles.remove(&row.title);
                        seen.recordings.remove(&row.recording);
                        continue;
                    };
                    output.push((center, layer));
                    output.push((moon, 0));
                    next.push(child);
                }
            }
            for _ in 1..moons {
                for child in &mut next {
                    if output.len() == LIMIT {
                        return output;
                    }
                    if let Some((moon, _)) = child.take(&pool, &mut seen) {
                        output.push((moon, 0));
                    }
                }
            }
            frontier = next;
        }
        output
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arms_use_real_recordings_and_direct_affinity_without_editing_the_profile() {
        let db = Library::new(Default::default());
        let profile = serde_json::to_value(db.snapshot()).unwrap();
        let graph = db.graph(DemoOrbit, &[], 0);
        let outer = db.discovery(DemoOrbit, &graph);
        assert!((1..=LIMIT).contains(&outer.len()));
        assert!(outer.iter().any(|(_, band)| *band >= 3));
        let mut titles: HashSet<_> = graph
            .iter()
            .filter_map(|v| v.track.map(|i| title(&db.t[i])))
            .collect();
        let mut recordings: HashSet<_> = graph
            .iter()
            .filter_map(|v| v.track.map(|i| affinity::recording_key(&db.t[i])))
            .collect();
        for (k, (v, band)) in outer.iter().enumerate() {
            let i = v.track.unwrap();
            assert!(titles.insert(title(&db.t[i])));
            assert!(recordings.insert(affinity::recording_key(&db.t[i])));
            assert!(!v.gold);
            assert!(v.parent > 0 && v.parent < graph.len() + k);
            let (parent, generation) = if v.parent < graph.len() {
                assert_eq!(*band, 1);
                assert_eq!(graph[v.parent].parent, 0);
                (&graph[v.parent], 0)
            } else {
                let (p, level) = &outer[v.parent - graph.len()];
                assert!(*level > 0);
                (p, *level)
            };
            let j = parent.track.unwrap();
            let measured = affinity::compare(&db.t[j], &db.t[i], &db.p.weights);
            assert!(measured.linked && measured.score >= MIN_SCORE);
            assert_eq!(v.score, (!measured.limited).then_some(measured.score));
            if *band != 0 {
                assert_eq!(*band, generation + 1);
                assert!(*band <= 5);
                let count = outer
                    .iter()
                    .filter(|(child, depth)| child.parent == graph.len() + k && *depth == 0)
                    .count();
                assert!((1..=3).contains(&count));
            }
        }
        assert_eq!(profile, serde_json::to_value(db.snapshot()).unwrap());
    }

    #[test]
    fn only_visible_favorites_branch_and_all_pages_stay_reserved() {
        let mut db = Library::new(Default::default());
        for i in 0..28 {
            db.stat_mut(i).saved = true;
        }
        db.stat_mut(10).liked = true;
        let members: HashSet<_> = db.orbit().into_iter().map(|i| title(&db.t[i])).collect();
        for page in 0..2 {
            let graph = db.graph(Orbit, &[], page);
            let outer = db.discovery(Orbit, &graph);
            assert!(outer.iter().any(|(_, layer)| *layer == 1));
            for (v, layer) in &outer {
                if page == 0 && *layer == 1 {
                    assert_eq!(graph[v.parent].track, Some(10));
                }
                assert!(!members.contains(&title(&db.t[v.track.unwrap()])));
            }
        }
    }

    #[test]
    fn disabled_affinity_or_absent_planets_create_no_spurious_arms() {
        let mut db = Library::new(Default::default());
        assert!(db.discovery(Orbit, &db.graph(Orbit, &[], 0)).is_empty());
        db.p.weights = [0; 8];
        let graph = db.graph(DemoOrbit, &[], 0);
        assert!(db.discovery(DemoOrbit, &graph).is_empty());
        assert!(db.discovery(Song(7), &graph).is_empty());
    }
}
