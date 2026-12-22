//! Affinity Loop follows musical links. Display order also diversifies artists
//! and albums, so the first visible neighbor need not be the best next song.
use super::*;

#[derive(Default)]
struct Choices {
    qualified: Option<(usize, f64)>,
    fallback: Option<(usize, f64)>,
    limited: Option<(usize, f64)>,
}

impl Choices {
    fn consider(&mut self, i: usize, m: &affinity::Match, other_artist: bool) {
        if !m.linked || m.score <= 0. || !m.score.is_finite() {
            return;
        }
        if m.limited {
            if self.limited.is_none_or(|(_, best)| m.score > best) {
                self.limited = Some((i, m.score));
            }
        } else {
            self.offer(i, m.score, m.star || other_artist);
        }
    }

    fn offer(&mut self, i: usize, score: f64, qualified: bool) {
        if score <= 0. || !score.is_finite() {
            return;
        }
        let slot = if qualified {
            &mut self.qualified
        } else {
            &mut self.fallback
        };
        if slot.is_none_or(|(_, best)| score > best) {
            *slot = Some((i, score));
        }
    }
}

fn title(t: &Track) -> std::borrow::Cow<'_, str> {
    if t.affinity_key.is_empty() {
        affinity::title_key(&t.title).into()
    } else {
        t.affinity_key.as_str().into()
    }
}

impl Sonexo {
    /// Only confirmed playback extends history. On the first play after an
    /// upgrade, preserve the older 50 IDs before the visible history rotates.
    pub(super) fn remember_play(&mut self, i: usize) {
        if self.db.p.heard_keys.is_empty() {
            for j in self.db.ids_for(&self.db.p.history).into_iter().rev() {
                recent(
                    &mut self.db.p.heard_keys,
                    &affinity::recording_key(&self.db.t[j]),
                    500,
                );
            }
        }
        let key = affinity::recording_key(&self.db.t[i]);
        recent(&mut self.db.p.heard_keys, &key, 500);
        recent(&mut self.db.p.history, &self.db.t[i].id, 50);
        self.visited.insert(key);
    }

    pub(super) fn begin_loop(&mut self) {
        self.visited.clear();
        self.visited
            .extend(self.db.p.heard_keys.iter().take(500).cloned());
        // Profiles from before heard_keys still have a short history of IDs.
        for i in self.db.ids_for(&self.db.p.history) {
            self.visited.insert(affinity::recording_key(&self.db.t[i]));
        }
        if self.is_orbit() {
            // Saved tracks may be favorites precisely because they were heard.
            for i in self.db.group(self.view) {
                self.visited.remove(&affinity::recording_key(&self.db.t[i]));
            }
        }
    }

    fn available(&self, j: usize) -> bool {
        let t = &self.db.t[j];
        (!self.db.p.offline || self.db.p.files.contains_key(&t.id))
            && !self.visited.contains(&affinity::recording_key(t))
    }

    fn shared_galaxy(&self, seed: usize) -> Option<&share::Map> {
        let Snapshot(k) = self.view else { return None };
        let map = &self.db.p.maps[k];
        (!map.orbit && self.graph[0].track == Some(seed)).then_some(map)
    }

    fn direct_choices(&self, seed: usize, include: impl Fn(usize) -> bool) -> Choices {
        let mut choices = Choices::default();
        let snapshot = self.shared_galaxy(seed);
        if self.view != Song(seed) && snapshot.is_none() {
            return choices;
        }
        let a = &self.db.t[seed];
        let key = title(a);
        let p = &self.db.p;
        for node in self.graph.iter().skip(1).filter(|n| n.parent == 0) {
            let Some(j) = node.track else { continue };
            let b = &self.db.t[j];
            if !include(j)
                || !self.available(j)
                || title(b) == key
                || !affinity::allows(a, b, p.lang, p.different)
            {
                continue;
            }
            if let Some(map) = snapshot {
                if !node.score.is_some_and(|s| s > 0.) {
                    continue;
                }
                let Some((k, _)) = map
                    .tracks
                    .iter()
                    .enumerate()
                    .skip(1)
                    .find(|(_, t)| self.db.identifier(t) == Some(j))
                else {
                    continue;
                };
                let edge = map.edge(k);
                if edge.linked && !edge.origin {
                    choices.offer(j, map.scores[k], edge.star || p.different);
                }
            } else {
                // The map hides percentages for limited evidence. Keep those
                // linked neighbors eligible as a last resort, including when
                // a video is missing. A provider suggestion alone isn't a link.
                let m = affinity::compare(a, b, &p.weights);
                if m.limited || node.score.is_some_and(|s| s > 0.) {
                    choices.consider(j, &m, p.different);
                }
            }
        }
        choices
    }

    pub(super) fn known_video_alternate(&self, seed: usize, missing: usize) -> Option<usize> {
        let missing_key = affinity::recording_key(&self.db.t[missing]);
        let choices = self.direct_choices(seed, |i| {
            let t = &self.db.t[i];
            affinity::recording_key(t) != missing_key
                && (services::video_id(&t.youtube).is_some() || services::local_video(t).is_some())
        });
        choices
            .qualified
            .or(choices.fallback)
            .or(choices.limited)
            .map(|(i, _)| i)
    }

    pub(super) fn next_in_loop(&self, seed: usize) -> Option<usize> {
        if self.is_orbit() {
            return self.next_in_orbit(seed);
        }
        // A shared origin can reappear as an alternate edition in the catalog.
        let origins: HashSet<_> = self
            .shared_galaxy(seed)
            .into_iter()
            .flat_map(|map| map.tracks.iter().skip(1).zip(&map.evidence))
            .filter(|(_, edge)| edge.origin)
            .map(|(track, _)| title(track))
            .collect();
        let allowed = |j: usize| origins.is_empty() || !origins.contains(&title(&self.db.t[j]));
        let direct = self.direct_choices(seed, allowed);
        if let Some((i, _)) = direct.qualified {
            return Some(i);
        }
        let mut catalog = Choices::default();
        let p = &self.db.p;
        if p.different {
            // Compilations can hide the only eligible artist behind the
            // representative chosen for an album. Inspect each recording.
            let a = &self.db.t[seed];
            let key = title(a);
            for (i, b) in self.db.t.iter().enumerate() {
                let candidate = title(b);
                if key == candidate
                    || matches!(
                        candidate.split_whitespace().next(),
                        Some("intro" | "skit" | "outro")
                    )
                    || !self.available(i)
                    || !allowed(i)
                    || !affinity::allows(a, b, p.lang, true)
                {
                    continue;
                }
                catalog.consider(i, &affinity::compare(a, b, &p.weights), true);
            }
        } else {
            let albums = self
                .db
                .t
                .iter()
                .map(album_key)
                .collect::<HashSet<_>>()
                .len();
            for (i, m) in self.db.ranked(seed, albums.max(32)) {
                if self.available(i) && allowed(i) {
                    catalog.consider(i, &m, false);
                }
            }
        }
        catalog
            .qualified
            .or(direct.fallback)
            .or(catalog.fallback)
            .or(direct.limited)
            .or(catalog.limited)
            .map(|(i, _)| i)
    }

    fn next_in_orbit(&self, seed: usize) -> Option<usize> {
        let p = &self.db.p;
        let a = &self.db.t[seed];
        let key = affinity::recording_key(a);
        let eligible = |j: usize| {
            let b = &self.db.t[j];
            j != seed
                && self.available(j)
                && affinity::recording_key(b) != key
                && affinity::allows(a, b, p.lang, p.different)
        };
        let visiting = self.visiting_map().is_some();
        if visiting && !p.different {
            return self.visit_match(seed, eligible);
        }
        let centers = self.db.group(self.view);
        // Revealing more of the map must never change the playback queue.
        let graph = self.playback_graph();
        let moons = graph
            .iter()
            .filter(|n| n.parent != 0 && !visiting)
            .filter_map(|n| n.track);
        if p.different {
            let mut choices = Choices::default();
            for j in centers.into_iter().chain(moons).filter(|&j| eligible(j)) {
                choices.consider(j, &affinity::compare(a, &self.db.t[j], &p.weights), true);
            }
            return choices.qualified.or(choices.limited).map(|(i, _)| i);
        }
        // Follow the visible bonds and moons in both directions. A heard
        // parent can bridge a moon to another planet without playing it twice.
        let mut links = vec![Vec::new(); graph.len()];
        for &(i, j, score) in &self.galaxy.bonds {
            links[i].push((j, f64::from(score) * 100.));
            links[j].push((i, f64::from(score) * 100.));
        }
        for (i, n) in graph.iter().enumerate().filter(|(_, n)| n.parent != 0) {
            if let Some(score) = n.score.filter(|&s| s > 0.) {
                links[n.parent].push((i, score));
                links[i].push((n.parent, score));
            }
        }
        if let Some(start) = graph.iter().position(|n| n.track == Some(seed)) {
            let mut pending = VecDeque::from([start]);
            let mut seen = HashSet::from([start]);
            while let Some(i) = pending.pop_front() {
                links[i].sort_by(|a, b| b.1.total_cmp(&a.1));
                for &(j, _) in &links[i] {
                    if seen.insert(j) {
                        if let Some(next) = self.graph[j].track.filter(|&t| eligible(t)) {
                            return Some(next);
                        }
                        pending.push_back(j);
                    }
                }
            }
        }
        // The sun connects the other centers, even on later pages. A
        // finished route must not silently switch to the global catalog.
        centers.into_iter().chain(moons).find(|&i| eligible(i))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The first neighbor has only a genre. It can score highly even though
    // the following two tracks also share tempo and have stronger evidence.
    fn fixture() -> (Sonexo, [usize; 4]) {
        let mut app = Sonexo::new(&egui::Context::default());
        app.db.p.offline = true;
        app.db.p.weights = [0, 90, 60, 0, 0, 0, 0, 0];
        let ids = [120., 0., 128., 121.]
            .into_iter()
            .enumerate()
            .map(|(i, bpm)| {
                let id = format!("loop-{i}");
                app.db.p.files.insert(id.clone(), format!("test-{i}.wav"));
                app.db.insert(Track {
                    id: id.clone(),
                    title: format!("Song {i}"),
                    artist: format!("Singer {i}"),
                    album_id: id,
                    bpm,
                    genres: vec!["Test genre".into()],
                    ..Track::default()
                })
            })
            .collect::<Vec<_>>();
        app.now = Some(ids[0]);
        app.audio.current = app.now;
        app.view = Song(ids[0]);
        app.graph = ids
            .iter()
            .map(|&i| {
                let mut v = Vertex::new(&app.db, Song(i));
                if i != ids[0] {
                    v.score = Some(
                        affinity::compare(&app.db.t[ids[0]], &app.db.t[i], &app.db.p.weights).score,
                    );
                }
                v
            })
            .collect();
        app.auto = true;
        (app, ids.try_into().unwrap())
    }

    #[test]
    fn missing_video_can_use_a_limited_neighbor_but_not_an_unlinked_suggestion() {
        let (mut app, [seed, sparse, _, missing]) = fixture();
        app.db.t[sparse].external = true;
        app.db.t[sparse].youtube = "Abc-123_456".into();
        app.graph.truncate(2);
        app.graph[1].score = None;
        assert_eq!(app.known_video_alternate(seed, missing), Some(sparse));
        app.db.t[sparse].genres.clear();
        assert_eq!(app.known_video_alternate(seed, missing), None);
    }

    #[test]
    fn direct_loop_ranks_music_not_position_and_honors_manual_next() {
        let (mut app, [_, sparse, weaker, best]) = fixture();
        app.plan();
        assert_eq!(app.successor, Some(best));
        app.visited.insert(affinity::recording_key(&app.db.t[best]));
        app.plan();
        assert_eq!(app.successor, Some(weaker));
        app.enqueue(sparse);
        assert_eq!(app.successor, Some(sparse));
    }

    #[test]
    fn catalog_match_outranks_a_visible_fallback_and_does_not_recycle_exhausted_songs() {
        let (mut app, [_, sparse, weaker, best]) = fixture();
        app.graph.truncate(2);
        app.plan();
        assert_eq!(app.successor, Some(best));
        for i in [best, weaker] {
            app.visited.insert(affinity::recording_key(&app.db.t[i]));
        }
        app.plan();
        assert_eq!(app.successor, Some(sparse));
        app.visited
            .insert(affinity::recording_key(&app.db.t[sparse]));
        app.plan();
        assert_eq!(app.successor, None);
        app.advance(true);
        assert!(!app.auto && app.candidate.is_none());
    }

    #[test]
    fn other_artist_searches_past_the_first_track_of_a_compilation() {
        let (mut app, [seed, sparse, valid, best]) = fixture();
        app.db.p.different = true;
        app.db.t[best].artist = app.db.t[seed].artist.clone();
        app.db.t[valid].album_id = app.db.t[best].album_id.clone();
        app.db.t[sparse].title = format!("{} (Remastered)", app.db.t[seed].title);
        app.graph.truncate(2);
        app.plan();
        assert_eq!(app.successor, Some(valid));
        app.db.p.files.remove(&app.db.t[valid].id);
        app.plan();
        assert_eq!(app.successor, None);
    }

    #[test]
    fn previous_plays_are_remembered_but_orbit_centers_remain_playable() {
        let (mut app, [seed, sparse, weaker, best]) = fixture();
        app.db.p.history.push(app.db.t[weaker].id.clone());
        app.db
            .p
            .heard_keys
            .push(affinity::recording_key(&app.db.t[best]));
        app.db.p = serde_json::from_slice(&serde_json::to_vec(&app.db.p).unwrap()).unwrap();
        app.begin_loop();
        app.plan();
        assert_eq!(app.successor, Some(sparse));
        app.db.stat_mut(seed).liked = true;
        app.db.stat_mut(best).liked = true;
        app.view = Orbit;
        app.graph = vec![
            Vertex::new(&app.db, Orbit),
            Vertex::new(&app.db, Song(seed)),
        ];
        app.begin_loop();
        app.plan();
        assert_eq!(app.successor, Some(best));
        app.visited.insert(affinity::recording_key(&app.db.t[best]));
        app.plan();
        assert_eq!(app.successor, None);
        app.db.p.clear_activity();
        assert!(app.db.p.heard_keys.is_empty());
        app.begin_loop();
        assert!(app.visited.is_empty());
    }

    #[test]
    fn confirmed_plays_upgrade_old_history_and_keep_500_distinct_recordings_locally() {
        let (mut app, [old, current, _, _]) = fixture();
        app.db.p.history.push(app.db.t[old].id.clone());
        let old_key = affinity::recording_key(&app.db.t[old]);
        for i in 0..499 {
            app.db.t[current].recording = format!("take-{i}");
            app.remember_play(current);
        }
        assert_eq!(app.db.p.heard_keys.last(), Some(&old_key));
        app.remember_play(old);
        app.db.t[current].recording = "newest".into();
        app.remember_play(current);
        assert_eq!(app.db.p.heard_keys.len(), 500);
        assert_eq!(app.db.p.heard_keys[1], old_key);
        assert!(!app.db.p.heard_keys.iter().any(|key| key == "take-0"));
        assert_eq!(app.db.p.history.len(), 2);
    }

    #[test]
    fn a_moon_can_follow_a_heard_parent_to_another_saved_planet() {
        let (mut app, [moon, unrelated, parent, linked]) = fixture();
        app.view = Orbit;
        for i in [unrelated, parent, linked] {
            app.db.stat_mut(i).saved = true;
        }
        app.graph = [
            Orbit,
            Song(unrelated),
            Song(parent),
            Song(linked),
            Song(moon),
        ]
        .into_iter()
        .map(|v| Vertex::new(&app.db, v))
        .collect();
        app.graph[4].parent = 2;
        app.graph[4].score = Some(70.);
        app.galaxy.bonds = vec![(2, 3, 0.9)];
        app.visited
            .insert(affinity::recording_key(&app.db.t[parent]));
        app.plan();
        assert_eq!(app.successor, Some(linked));
    }

    #[test]
    fn a_shared_origin_cannot_return_as_a_catalog_fallback() {
        let (mut app, [seed, _, other, origin]) = fixture();
        let edge = share::Evidence {
            origin: false,
            linked: true,
            star: true,
            criteria: [false, true, true, false, false, false, false, false],
        };
        app.db.p.maps.push(share::Map {
            name: "Shared".into(),
            tracks: [seed, origin, other].map(|i| app.db.t[i].clone()).into(),
            scores: vec![100., 99., 70.],
            orbit: false,
            weights: app.db.p.weights,
            evidence: vec![
                share::Evidence {
                    origin: true,
                    ..edge
                },
                edge,
            ],
        });
        app.open_map(0);
        assert_eq!(app.successor, Some(other));
        app.db.p.different = true;
        app.visited
            .insert(affinity::recording_key(&app.db.t[other]));
        app.plan();
        assert_ne!(app.successor, Some(origin));
    }

    #[test]
    fn different_artist_defers_an_inherited_repeat_but_keeps_an_explicit_one() {
        let (mut app, [seed, _, other, same]) = fixture();
        app.db.t[same].artist = app.db.t[seed].artist.clone();
        app.db.p.different = true;
        app.queue = VecDeque::from([same, other]);
        app.ordered_tracks = HashSet::from([same, other]);
        app.plan();
        assert_eq!(app.successor, Some(other));
        app.toggle_auto();
        assert_eq!(app.successor, Some(same));
        app.toggle_auto();
        assert_eq!(app.successor, Some(other));
        app.consume_queued(other);
        assert_eq!(app.queue, [same]);
        app.enqueue(same);
        assert_eq!(app.successor, Some(same));
        assert_eq!(app.current(), seed);
    }

    #[test]
    fn filtered_song_map_and_recommendation_exclude_the_previous_artist() {
        let mut app = Sonexo::new(&egui::Context::default());
        let seed = app.db.search("The Scientist Coldplay")[0];
        let repeat = app.db.search("Trouble Coldplay")[0];
        app.db.p.offline = false;
        app.db.p.saver = true;
        app.go(Song(seed));
        app.auto = true;
        app.now = Some(seed);
        app.plan();
        assert_eq!(app.successor, Some(repeat));
        app.db.p.different = true;
        app.refresh_affinity();
        let next = app.successor.unwrap();
        assert_ne!(next, repeat);
        assert_ne!(app.db.t[next].artist, app.db.t[seed].artist);
        assert!(app
            .graph
            .iter()
            .any(|v| v.track == Some(next) && v.parent == 0));
        for v in app.graph.iter().skip(1) {
            let t = &app.db.t[v.track.unwrap()];
            assert!(affinity::allows(&app.db.t[seed], t, 0, true));
            assert!(affinity::allows(
                &app.db.t[app.graph[v.parent].track.unwrap()],
                t,
                0,
                true
            ));
        }
        app.db.p.different = false;
        app.refresh_affinity();
        assert_eq!(app.successor, Some(repeat));
    }
}
