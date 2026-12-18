//! Personal map projections keep the same play queue and recording identities.
use super::*;

impl Library {
    pub(super) fn personal_groups(&self, mode: usize) -> Vec<Vertex> {
        // Preserve personal rank on ties. Each member contributes its own score,
        // while an independently bookmarked album has a minimum score of three.
        let mut groups = Vec::<(Vertex, f64)>::new();
        let mut index = HashMap::<String, usize>::new();
        let mut add = |key: String, view: View, song: usize, score: Option<f64>| {
            if key.is_empty() {
                return;
            }
            let k = *index.entry(key).or_insert_with(|| {
                let node = Vertex {
                    view,
                    track: Some(song),
                    parent: 0,
                    score: None,
                    gold: false,
                };
                groups.push((node, 0.));
                groups.len() - 1
            });
            let total = &mut groups[k].1;
            *total = match score {
                Some(n) => *total + n,
                None => total.max(3.),
            };
        };
        for i in self.orbit() {
            let t = &self.t[i];
            let score = Some(self.stat(i).score());
            match mode {
                1 if !t.album.is_empty() => add(album_key(t), Album(i), i, score),
                2 => add(artist(t).trim().to_lowercase(), Artist(i), i, score),
                3 => {
                    for &g in &self.members[i] {
                        add(g.to_string(), Genre(g), i, score)
                    }
                }
                _ => {}
            }
        }
        if mode == 1 {
            for i in self.ids_for(&self.p.albums) {
                add(album_key(&self.t[i]), Album(i), i, None);
            }
        }
        groups.sort_by(|a, b| b.1.total_cmp(&a.1));
        groups.into_iter().map(|(node, _)| node).collect()
    }
}

impl Sonexo {
    pub(crate) fn toggle_personal_orbit(&mut self) {
        // The same black-hole flight as a song picked in search.
        self.galaxy.jump(if self.view == Orbit {
            galaxy::Trip::Leave
        } else {
            galaxy::Trip::Enter
        });
        if self.view == Orbit {
            if self.prev.is_empty() {
                self.change(Song(self.current()));
            } else {
                self.travel(false);
            }
        } else {
            let mode = self.mode();
            self.go(Orbit);
            self.select_orbit_mode(mode);
        }
    }
    pub(crate) fn select_orbit_mode(&mut self, mode: usize) {
        if self.view != Orbit || mode > 3 || self.orbit_mode == mode {
            return;
        }
        self.orbit_mode = mode;
        self.inspect = false;
        self.page = 0;
        self.rebuild();
        self.galaxy.recenter();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orbit_is_a_map_even_with_no_music_and_back_restores_the_source() {
        let mut app = Sonexo::new(&egui::Context::default());
        let origin = app.view;
        app.open(Options);
        app.toggle_personal_orbit();
        assert_eq!(app.view, Orbit);
        assert!(app.panel.is_none());
        assert_eq!(app.graph.len(), 1);
        assert_eq!(app.group_count, 0);
        assert_eq!(app.graph[0].track, None);
        app.toggle_personal_orbit();
        assert_eq!(app.view, origin);
    }
    #[test]
    fn entering_and_leaving_my_orbit_fly_through_the_black_hole() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.galaxy.reduced = false;
        app.toggle_personal_orbit();
        assert!(app.galaxy.flying());
        app.galaxy = Default::default();
        app.toggle_personal_orbit();
        assert!(app.galaxy.flying());
        // Reduced motion turns the flight off.
        app.galaxy = Default::default();
        app.galaxy.reduced = true;
        app.toggle_personal_orbit();
        assert!(!app.galaxy.flying());
    }
    #[test]
    fn switching_groups_preserves_members_queue_and_album_bookmarks() {
        let mut app = Sonexo::new(&egui::Context::default());
        let i = app.center();
        let saved = (0..app.db.t.len())
            .find(|&j| album_key(&app.db.t[i]) != album_key(&app.db.t[j]))
            .unwrap();
        app.db.p.albums.push(app.db.t[saved].id.clone());
        app.queue.push_back(i);
        app.toggle_personal_orbit();
        app.select_orbit_mode(1);
        assert_eq!(app.graph[1].view, Album(saved));
        app.toggle_mark(i, true);
        assert_eq!(app.group_count, 2);
        app.select_orbit_mode(2);
        assert_eq!(app.group_count, 1);
        assert_eq!(app.graph[1].view, Artist(i));
        app.select_orbit_mode(3);
        assert_eq!(app.group_count, app.db.members[i].len());
        for vertex in &app.graph[1..] {
            assert!(matches!(vertex.view, Genre(g) if app.db.members[i].contains(&g)));
            assert_eq!(vertex.track, Some(i));
        }
        app.select_orbit_mode(0);
        assert_eq!(app.graph[1].view, Song(i));
        assert_eq!(app.db.orbit(), vec![i]);
        assert_eq!(app.queue, VecDeque::from([i]));
        app.toggle_mark(i, true);
        assert_eq!(app.graph.len(), 1);
    }
}
