//! Navigation and the graph don't own playback. Changing maps never stops audio.
mod depth;
mod discovery;
use crate::{
    affinity::{self, Match},
    library::{album_key, artist, Library},
    model::Track,
};
use std::collections::{BTreeMap, HashMap, HashSet};
#[derive(Debug, Copy, Clone, PartialEq, Eq, Hash)]
pub enum View {
    Song(usize),
    Album(usize),
    Artist(usize),
    Genre(usize),
    Orbit,
    DemoOrbit,
    Playlist(usize),
    Tracks(usize),
    Top(usize),
    Snapshot(usize),
}
use View::*;
/// The most songs the outer ring of a song map holds, on the widest window.
pub const OUTER_RING: usize = 19;
#[derive(Clone, Debug)]
pub struct Vertex {
    pub view: View,
    pub track: Option<usize>,
    pub parent: usize,
    pub score: Option<f64>,
    pub gold: bool,
}
impl Vertex {
    pub fn new(db: &Library, view: View) -> Self {
        let track = match view {
            Song(i) | Album(i) | Artist(i) | Tracks(i) | Top(i) => Some(i),
            Genre(g) => db.in_genre(g).first().copied(),
            Snapshot(m) => {
                db.p.maps
                    .get(m)
                    .filter(|m| !m.orbit)
                    .and_then(|m| db.identifier(&m.tracks[0]))
            }
            _ => None,
        };
        Self {
            view,
            track,
            parent: 0,
            score: None,
            gold: false,
        }
    }
    pub fn text(&self, db: &Library, en: bool) -> (String, String) {
        let label = |es: &str, eng: &str| if en { eng.to_owned() } else { es.to_owned() };
        match self.view {
            Song(i) => (db.t[i].title.clone(), db.t[i].artist.clone()),
            Tracks(i) | Album(i) => (db.t[i].album.clone(), artist(&db.t[i]).into()),
            Artist(i) | Top(i) => (artist(&db.t[i]).into(), db.t[i].album.clone()),
            Genre(g) => {
                let g = &db.genres[g];
                (
                    label(&g.name, &g.en),
                    crate::catalog::term(&g.parent, en).into(),
                )
            }
            DemoOrbit => (label("Tú", "You"), label("Órbita de ejemplo", "Demo orbit")),
            Orbit => (
                if db.p.name.is_empty() {
                    label("Tú", "You")
                } else {
                    db.p.name.clone()
                },
                label("Mi órbita", "My Orbit"),
            ),
            Playlist(k) => (db.p.lists[k].name.clone(), label("Lista", "Playlist")),
            Snapshot(k) => {
                if let Some(i) = self.track {
                    (db.t[i].title.clone(), db.t[i].artist.clone())
                } else {
                    (db.p.maps[k].name.clone(), label("De visita", "Visiting"))
                }
            }
        }
    }
}
/// Pick a qualified match before a relative best. Never use a moon, chart
/// position, unrelated suggestion or the center itself as a song's winner.
pub fn direct_leader(nodes: &[Vertex]) -> Option<usize> {
    let mut best: Option<usize> = None;
    for (i, v) in nodes.iter().enumerate().skip(1) {
        if v.parent != 0 || v.track.is_none() || !v.score.is_some_and(|s| s.is_finite() && s > 0.) {
            continue;
        }
        if best.is_none_or(|j| (v.gold, v.score) > (nodes[j].gold, nodes[j].score)) {
            best = Some(i);
        }
    }
    best
}

impl Library {
    /// Every pair of saved songs similar enough for a blue bond, strongest
    /// first. Hovering a planet shows all of its pairs, as sonexo.app's
    /// orbitBonds with a focus does.
    pub fn orbit_pairs(&self, nodes: &[Vertex], all: bool) -> Vec<(usize, usize, f32)> {
        let saved = nodes
            .iter()
            .enumerate()
            .skip(1)
            .filter(|(_, v)| v.parent == 0)
            .filter_map(|(k, v)| {
                let i = v.track?;
                let s = self.stat(i);
                (all || s.liked || s.saved).then_some((k, i))
            })
            .collect::<Vec<_>>();
        let mut links = Vec::new();
        for (idx, &(a, i)) in saved.iter().enumerate() {
            for &(b, j) in &saved[idx + 1..] {
                let m = affinity::compare(&self.t[i], &self.t[j], &self.p.weights);
                let score = m.score as f32 / 100.;
                if m.linked && !m.limited && score >= 3.2 / 24. {
                    links.push((a, b, score));
                }
            }
        }
        links.sort_by(|a, b| b.2.total_cmp(&a.2));
        links
    }
    pub fn group(&self, view: View) -> Vec<usize> {
        match view {
            Song(i) => vec![i],
            Album(i) | Tracks(i) => self.album(i),
            Artist(i) | Top(i) => self.by_artist(i).into_iter().take(10).collect(),
            Genre(g) => self.in_genre(g),
            Orbit => self.orbit(),
            DemoOrbit => [
                "1440838039:let it happen",
                "1498121188:the adults are talking",
                "663097964:do i wanna know",
                "19468976:rosalia",
                "697194953:one more time",
                "1428764777:the louvre",
                "1109714933:15 step",
                "1122775993:the scientist",
            ]
            .into_iter()
            .filter_map(|id| self.ids.get(id).copied())
            .collect(),
            Playlist(k) => self.ids_for(&self.p.lists[k].ids),
            Snapshot(k) => self.p.maps[k]
                .tracks
                .iter()
                .filter_map(|t| self.identifier(t))
                .collect(),
        }
    }
    fn refs(&self, rows: &[usize]) -> Vec<&Track> {
        rows.iter().map(|&i| &self.t[i]).collect()
    }
    /// Unlike the Top 10 list, artist similarity samples songs in catalog
    /// order. Visit recent imported albums first, preserving track order
    /// within each edition. This is the order used in musical-network.js.
    fn artist_groups(&self) -> BTreeMap<String, Vec<usize>> {
        let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
        let mut seen = HashSet::new();
        let mut include = |index: usize| {
            let t = &self.t[index];
            let who = artist(t);
            if who.is_empty() || matches!(who, "Various Artists" | "Varios artistas") {
                return;
            }
            let first = t
                .title
                .split(|c: char| !c.is_alphanumeric())
                .next()
                .unwrap_or_default();
            if ["intro", "skit", "outro"]
                .iter()
                .any(|word| first.eq_ignore_ascii_case(word))
            {
                return;
            }
            if seen.insert(affinity::recording_key(t)) {
                groups.entry(who.to_owned()).or_default().push(index);
            }
        };
        let mut recent: Vec<Vec<usize>> = Vec::new();
        let mut lookup = HashMap::new();
        for (i, t) in self.t.iter().enumerate() {
            if !t.external {
                include(i);
                continue;
            }
            let k = *lookup.entry(album_key(t)).or_insert_with(|| {
                recent.push(Vec::new());
                recent.len() - 1
            });
            recent[k].push(i);
        }
        let mut budget = 1600usize;
        for disc in recent.into_iter().rev() {
            if budget == 0 {
                break;
            }
            for &j in disc.iter().take(budget) {
                include(j)
            }
            budget = budget.saturating_sub(disc.len() + 1);
        }
        groups
    }
    fn artist_measure(&self, anchor: usize, a: &[usize], b: &[usize]) -> Match {
        let language = self.p.lang;
        let eligible = |&i: &usize| affinity::allows(&self.t[anchor], &self.t[i], language, false);
        let left: Vec<_> = a
            .iter()
            .copied()
            .filter(|i| language != 1 || eligible(i))
            .map(|i| &self.t[i])
            .collect();
        let right: Vec<_> = b
            .iter()
            .copied()
            .filter(eligible)
            .map(|i| &self.t[i])
            .collect();
        affinity::compare_artists(&left, &right, &self.p.weights)
    }
    pub fn measure(&self, view: View, i: usize, j: usize) -> Match {
        match view {
            Album(_) => affinity::compare_albums(
                &self.refs(&self.album(i)),
                &self.refs(&self.album(j)),
                &self.p.weights,
            ),
            Artist(_) => {
                let groups = self.artist_groups();
                let group = |k: usize| {
                    groups
                        .get(artist(&self.t[k]))
                        .map(Vec::as_slice)
                        .unwrap_or_default()
                };
                self.artist_measure(i, group(i), group(j))
            }
            _ => affinity::compare(&self.t[i], &self.t[j], &self.p.weights),
        }
    }
    pub fn graph(&self, view: View, override_rows: &[usize], page: usize) -> Vec<Vertex> {
        let mut result = vec![Vertex::new(self, view)];
        let mut push = |node: View, m: Option<Match>| {
            let mut v = Vertex::new(self, node);
            if let Some(m) = m {
                v.score = (m.linked && !m.limited).then_some(m.score);
                v.gold = m.star && m.linked;
            }
            result.push(v)
        };
        match view {
            Song(i) => {
                if override_rows.is_empty() {
                    for (j, m) in self.ranked(i, 8) {
                        push(Song(j), Some(m))
                    }
                } else {
                    for &j in override_rows {
                        if !self.p.different || affinity::allows(&self.t[i], &self.t[j], 0, true) {
                            push(Song(j), Some(self.measure(view, i, j)))
                        }
                    }
                }
            }
            Album(i) | Artist(i) => {
                let albums = matches!(view, Album(_));
                let key = |t: &Track| {
                    if albums {
                        album_key(t)
                    } else {
                        artist(t).to_owned()
                    }
                };
                let mut groups = if albums {
                    let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
                    for (j, t) in self.t.iter().enumerate() {
                        groups.entry(key(t)).or_default().push(j);
                    }
                    groups
                } else {
                    self.artist_groups()
                };
                let seed = groups.remove(&key(&self.t[i])).unwrap_or_default();
                let a = self.refs(&seed);
                let mut pairs = Vec::new();
                for v in groups.values() {
                    let m = if albums {
                        if self.p.lang != 0
                            && !a.iter().any(|from| {
                                v.iter().any(|&j| {
                                    affinity::allows(from, &self.t[j], self.p.lang, false)
                                })
                            })
                        {
                            continue;
                        }
                        affinity::compare_albums(&a, &self.refs(v), &self.p.weights)
                    } else {
                        self.artist_measure(i, &seed, v)
                    };
                    if m.linked && m.score > 0. {
                        pairs.push((v[0], m))
                    }
                }
                pairs.sort_by(|a, b| {
                    (albums && b.1.star)
                        .cmp(&(albums && a.1.star))
                        .then(b.1.score.total_cmp(&a.1.score))
                });
                if albums {
                    // Reserve the first pass for distinct album artists.
                    let mut seen = HashSet::new();
                    let (mut unique, rest): (Vec<_>, Vec<_>) = pairs
                        .into_iter()
                        .partition(|(j, _)| seen.insert(artist(&self.t[*j])));
                    unique.extend(rest);
                    pairs = unique;
                }
                for (j, m) in pairs.into_iter().take(8) {
                    push(if albums { Album(j) } else { Artist(j) }, Some(m))
                }
            }
            Genre(g) => {
                let links = self.genres[g].links(&self.genres);
                for (j, _) in links.iter().take(8) {
                    push(Genre(*j), None)
                }
                for (node, (_, s)) in result.iter_mut().skip(1).zip(links) {
                    node.score = Some(s as f64 / 24. * 100.)
                }
            }
            Orbit | DemoOrbit | Playlist(_) | Top(_) | Tracks(_) => {
                let list = self.group(view);
                for &j in list.iter().skip(page * 24).take(24) {
                    push(Song(j), None)
                }
            }
            Snapshot(k) => {
                let map = &self.p.maps[k];
                let start = if map.orbit { page * 24 } else { 1 };
                for (idx, t) in map
                    .tracks
                    .iter()
                    .enumerate()
                    .skip(start)
                    .take(if map.orbit { 24 } else { 8 })
                {
                    if let Some(i) = self.identifier(t) {
                        let mut v = Vertex::new(self, Song(i));
                        if !map.orbit {
                            let edge = map.edge(idx);
                            v.score = (edge.linked && !edge.origin).then_some(map.scores[idx]);
                            v.gold = edge.star;
                        }
                        result.push(v)
                    }
                }
            }
        }
        // Diversification and shuffle change display order. Only a direct,
        // qualified match can get a gold star. Keep the first tie, as on web.
        let leader = direct_leader(&result).filter(|&i| result[i].gold);
        for (i, v) in result.iter_mut().enumerate().skip(1) {
            v.gold = Some(i) == leader;
        }
        if matches!(
            view,
            Song(_) | Orbit | DemoOrbit | Playlist(_) | Snapshot(_)
        ) {
            let mut seen: HashSet<_> = result
                .iter()
                .filter_map(|n| n.track.map(|i| affinity::recording_key(&self.t[i])))
                .collect();
            if matches!(view, Orbit | DemoOrbit | Playlist(_) | Snapshot(_)) {
                for j in self.group(view) {
                    seen.insert(affinity::recording_key(&self.t[j]));
                }
            }
            // A song map shows one outer ring of distinct songs, as on
            // sonexo.app: each neighbor in turn adds its best song that is
            // not on the map yet, up to the 19 slots of the widest ring.
            let ring = match view {
                Song(_) => true,
                Snapshot(k) => !self.p.maps[k].orbit,
                _ => false,
            };
            if ring {
                let mut options: Vec<_> = (1..result.len())
                    .filter_map(|parent| {
                        let i = result[parent].track?;
                        Some((parent, self.ranked(i, 64).into_iter()))
                    })
                    .collect();
                let mut added = 0;
                while added < OUTER_RING && !options.is_empty() {
                    options.retain_mut(|(parent, ranks)| {
                        if added >= OUTER_RING {
                            return true;
                        }
                        let Some((j, m)) = ranks.by_ref().find(|(j, _)| {
                            if let Song(seed) = view {
                                if self.p.different
                                    && !affinity::allows(&self.t[seed], &self.t[*j], 0, true)
                                {
                                    return false;
                                }
                            }
                            seen.insert(affinity::recording_key(&self.t[*j]))
                        }) else {
                            return false;
                        };
                        result.push(Vertex {
                            view: Song(j),
                            track: Some(j),
                            parent: *parent,
                            score: (!m.limited).then_some(m.score),
                            gold: false,
                        });
                        added += 1;
                        true
                    });
                }
                return result;
            }
            for parent in 1..result.len() {
                let Some(i) = result[parent].track else {
                    continue;
                };
                let ranks = self.ranked(i, 64);
                let plays = self.stat(i).plays;
                let n = 5
                    + (plays >= 5) as usize
                    + (plays >= 21) as usize
                    + ranks
                        .first()
                        .is_some_and(|m| !m.1.limited && m.1.score >= 80.)
                        as usize;
                for (j, m) in ranks
                    .into_iter()
                    .filter(|(j, _)| seen.insert(affinity::recording_key(&self.t[*j])))
                    .take(n)
                {
                    result.push(Vertex {
                        view: Song(j),
                        track: Some(j),
                        parent,
                        score: (!m.limited).then_some(m.score),
                        gold: false,
                    })
                }
            }
        }
        result
    }
}
/// The web client caps each song at its two strongest available links.
/// Compute once per page, never on the animation thread's frame loop.
pub fn cap_bonds(mut links: Vec<(usize, usize, f32)>, nodes: usize) -> Vec<(usize, usize, f32)> {
    let mut degree = vec![0u8; nodes];
    links.retain(|&(a, b, _)| {
        if degree[a] >= 2 || degree[b] >= 2 {
            return false;
        }
        degree[a] += 1;
        degree[b] += 1;
        true
    });
    links
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn relative_leader_only_uses_positive_direct_links_and_preserves_ties() {
        let db = Library::new(Default::default());
        let mut rows: Vec<_> = (0..6).map(|i| Vertex::new(&db, Song(i))).collect();
        for (row, score) in rows.iter_mut().zip([100., 8., 75., 75., 99., f64::NAN]) {
            row.score = Some(score);
        }
        rows[4].parent = 1;
        assert_eq!(direct_leader(&rows), Some(2));
        rows[1].gold = true;
        rows[1].score = Some(61.);
        assert_eq!(direct_leader(&rows), Some(1));
        rows[3].gold = true;
        assert_eq!(direct_leader(&rows), Some(3));
        for row in &mut rows[1..=3] {
            row.score = Some(0.);
        }
        assert_eq!(direct_leader(&rows), None);
    }

    #[test]
    fn snapshot_leader_does_not_treat_any_positive_percentage_as_a_star() {
        use crate::share::{Evidence, Map};
        let mut db = Library::new(Default::default());
        let link = Evidence {
            star: true,
            linked: true,
            origin: false,
            criteria: [true, true, false, false, false, false, false, false],
        };
        db.p.maps.push(Map {
            evidence: vec![
                link,
                Evidence {
                    linked: false,
                    ..link
                },
                Evidence {
                    origin: true,
                    ..link
                },
                Evidence {
                    star: false,
                    ..link
                },
                link,
                link,
            ],
            name: "Reference".into(),
            tracks: db.t[..7].to_vec(),
            orbit: false,
            weights: affinity::PRESETS[0],
            scores: vec![0., 1., 99., 98., 90., 52., 78.],
        });
        let graph = db.graph(Snapshot(0), &[], 0);
        assert_eq!(direct_leader(&graph), Some(6));
        assert_eq!(graph.iter().filter(|v| v.gold).count(), 1);
        assert!(!graph[1].gold);
        db.p.maps[0].scores[5..].fill(49.99);
        let graph = db.graph(Snapshot(0), &[], 0);
        assert_eq!(direct_leader(&graph), Some(4));
        assert!(!graph.iter().any(|v| v.gold));
    }

    #[test]
    fn outer_branches_do_not_repeat_recordings() {
        let db = Library::new(Default::default());
        let v = db.graph(Song(0), &[], 0);
        let mut seen = HashSet::new();
        assert!(v.len() > 9);
        for (k, n) in v.iter().enumerate() {
            assert!(k == 0 || n.parent < k);
            assert!(seen.insert(affinity::recording_key(&db.t[n.track.unwrap()])))
        }
        assert!(v.iter().filter(|n| n.gold).count() <= 1)
    }
    #[test]
    fn song_maps_have_one_outer_ring_shared_by_their_neighbors() {
        let db = Library::new(Default::default());
        for seed in [0, 7, 120] {
            let v = db.graph(Song(seed), &[], 0);
            let neighbors = v.iter().skip(1).filter(|n| n.parent == 0).count();
            let outer: Vec<_> = v.iter().filter(|n| n.parent != 0).collect();
            assert_eq!(outer.len(), OUTER_RING, "{seed}");
            // Each neighbor adds its next song in turn.
            for parent in 1..=neighbors {
                let own = outer.iter().filter(|n| n.parent == parent).count();
                assert!(own <= OUTER_RING.div_ceil(neighbors), "{seed}: {own}");
            }
            // Outer songs only branch from first-ring neighbors.
            assert!(outer.iter().all(|n| v[n.parent].parent == 0));
        }
    }
    #[test]
    fn upstream_artist_groups_preserve_all_repertoires() {
        let db = Library::new(Default::default());
        let groups = db.artist_groups();
        assert_eq!(groups.len(), 85);
        for line in include_str!("../tests/fixtures/artists.tsv").lines() {
            let mut fields = line.split('\t');
            let name = fields.next().unwrap();
            let expected: Vec<_> = fields
                .next()
                .unwrap()
                .split(',')
                .map(|s| s.parse::<usize>().unwrap())
                .collect();
            assert_eq!(groups.get(name), Some(&expected), "{name}");
        }
    }

    #[test]
    fn artist_panel_reports_the_same_scores_as_the_map() {
        let db = Library::new(Default::default());
        let seed = db.search("Let It Happen")[0];
        let view = Artist(seed);
        let map = db.graph(view, &[], 0);
        assert!(map.len() > 1);
        for v in map.iter().skip(1) {
            let m = db.measure(view, seed, v.track.unwrap());
            assert_eq!(v.score, Some(m.score));
        }
    }
}
