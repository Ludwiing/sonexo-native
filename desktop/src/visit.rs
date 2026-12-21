//! Keep a shared orbit open while choosing a planet, even when audio is
//! unavailable. A selection is a navigation event, never a playback credit.
use super::*;

impl Sonexo {
    pub(super) fn visiting_map(&self) -> Option<usize> {
        match self.view {
            Snapshot(k) if self.db.p.maps[k].orbit => Some(k),
            _ => None,
        }
    }

    pub(super) fn return_to_my_orbit(&mut self) {
        if self.visiting_map().is_none() {
            return;
        }
        self.go(Orbit);
        if !self.db.p.reduced && !self.galaxy.orbit_paused {
            self.galaxy.jump(galaxy::Trip::Home);
            if self.mirror {
                self.second.jump(galaxy::Trip::Home);
            }
        }
    }

    pub(super) fn pick_planet(&mut self, k: usize) {
        self.picked = k;
        if let Some(i) = self.graph[k].track {
            self.target_visit(i);
        }
    }

    pub(super) fn target_visit(&mut self, i: usize) {
        if self.visiting_map().is_none() {
            return;
        }
        // An invitation can span several pages. A visible moon is also a
        // valid destination, whereas unrelated playback must not move us.
        if !self.graph.iter().any(|n| n.track == Some(i)) {
            let Some(rank) = self.db.group(self.view).iter().position(|&j| i == j) else {
                return;
            };
            self.page = rank / 24;
            self.rebuild();
        }
        self.galaxy.visit_track(Some(i));
        self.second.visit_track(Some(i));
        self.picked = self
            .graph
            .iter()
            .position(|n| n.track == Some(i))
            .unwrap_or(0);
    }

    // Follow a queued or gapless handoff only if the previous track is
    // still selected. A new click wins over an older playback request.
    pub(super) fn visit_started(&mut self, i: usize) {
        if self.candidate.is_none()
            && self.successor == Some(i)
            && self.now.is_some()
            && self.galaxy.visitor_target() == self.now
        {
            self.target_visit(i);
        }
    }

    // Rank only planets in the invitation, including pages not on screen.
    // Keep the host's order on ties or when metadata is sparse.
    pub(super) fn visit_match(&self, i: usize, eligible: impl Fn(usize) -> bool) -> Option<usize> {
        let a = &self.db.t[i];
        let key = affinity::recording_key(a);
        self.db
            .group(self.view)
            .into_iter()
            .rev()
            .filter(|&j| {
                let b = &self.db.t[j];
                i != j
                    && eligible(j)
                    && affinity::recording_key(b) != key
                    && affinity::allows(a, b, self.db.p.lang, self.db.p.different)
            })
            .map(|j| (j, affinity::compare(a, &self.db.t[j], &self.db.p.weights)))
            .max_by(|(_, x), (_, y)| {
                (x.linked, !x.limited, x.star).cmp(&(y.linked, !y.limited, y.star))
                    .then(x.score.total_cmp(&y.score))
            })
            .map(|(j, _)| j)
    }

    pub(super) fn visit_affinity(&mut self) {
        if self.visiting_map().is_none() {
            return;
        }
        let from = self
            .galaxy
            .visitor_target()
            .unwrap_or_else(|| self.center());
        // Avoid an endless A-B-A-B trip when two songs are mutual best
        // matches. The navigation history is reset on a new map.
        let next = self
            .visit_match(from, |j| !self.seen.contains(&j))
            .or_else(|| {
                self.seen.clear();
                self.visit_match(from, |_| true)
            });
        if let Some(i) = next {
            self.seen.push(from);
            self.inspect = false;
            self.failures = 0;
            self.play(i);
        } else {
            self.note(self.tr(
                "No hay otro planeta que cumpla tus filtros de afinidad.",
                "No other planet matches your affinity filters.",
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn invitation(ctx: &egui::Context, count: usize) -> (Sonexo, Vec<usize>) {
        let mut app = Sonexo::new(ctx);
        app.db.p.language = 1;
        app.db.p.reduced = true;
        let tracks = (0..count)
            .map(|n| Track {
                id: format!("visit-{n}"),
                title: format!("Planet {n}"),
                artist: format!("Artist {n}"),
                genres: vec!["Rock".into()],
                tags: vec!["Guitarras".into()],
                bpm: if n == 0 || n + 1 == count { 121. } else { 84. },
                ..Default::default()
            })
            .collect();
        app.db.p.maps.push(share::Map {
            evidence: Vec::new(),
            orbit: true,
            name: "Invitación".into(),
            tracks,
            scores: vec![0.; count],
            weights: affinity::PRESETS[0],
        });
        app.open_map(0);
        let ids = app.db.group(app.view);
        (app, ids)
    }

    #[test]
    fn opening_an_invitation_keeps_my_own_affinity_preferences() {
        let (mut app, _) = invitation(&egui::Context::default(), 4);
        app.db.p.weights = affinity::PRESETS[3];
        app.open_map(0);
        assert_eq!(app.db.p.weights, affinity::PRESETS[3]);
        app.return_to_my_orbit();
        assert_eq!(app.db.p.weights, affinity::PRESETS[3]);
    }

    #[test]
    fn direct_return_ignores_history_and_preserves_queue_and_saved_music() {
        let (mut app, ids) = invitation(&egui::Context::default(), 4);
        app.db.stat_mut(ids[2]).saved = true;
        app.prev = vec![Song(ids[0])];
        app.now = Some(ids[0]);
        app.queue.push_back(ids[3]);
        app.pick_planet(2);
        app.return_to_my_orbit();
        assert_eq!(app.view, Orbit);
        assert_eq!(app.now, Some(ids[0]));
        assert_eq!(app.queue.front(), Some(&ids[3]));
        assert_eq!(app.db.orbit(), [ids[2]]);
        assert!(app.galaxy.visitor_target().is_none() && !app.galaxy.in_flight());
        assert_eq!(app.db.p.maps.len(), 1);
        app.db.p.reduced = false;
        app.galaxy.reduced = false;
        app.open_map(0);
        app.return_to_my_orbit();
        // The way home is the black-hole flight, not the rocket.
        assert!(app.galaxy.flying() && !app.galaxy.in_flight());
    }

    #[test]
    fn selection_wins_over_late_audio_and_only_gapless_successors_take_over() {
        let (mut app, ids) = invitation(&egui::Context::default(), 3);
        assert_eq!(app.galaxy.visitor_target(), None);
        app.now = Some(ids[0]);
        app.successor = Some(ids[2]);
        app.advance(false);
        assert_eq!(app.galaxy.visitor_target(), None);
        app.candidate = Some(ids[0]);
        app.pick_planet(2);
        app.visit_started(ids[0]);
        app.candidate = None;
        app.visit_started(ids[2]);
        assert_eq!(app.galaxy.visitor_target(), Some(ids[1]));
        assert_eq!(app.second.visitor_target(), Some(ids[1]));
        app.pick_planet(1);
        app.visit_started(ids[2]);
        assert_eq!(app.galaxy.visitor_target(), Some(ids[2]));
        app.travel(false);
        assert_eq!(app.galaxy.visitor_target(), None);
        app.travel(true);
        assert_eq!(app.second.visitor_target(), None);
    }

    #[test]
    fn best_match_crosses_pages_without_restarting_the_visit_or_faking_plays() {
        let (mut app, ids) = invitation(&egui::Context::default(), 25);
        app.pick_planet(1);
        app.visit_affinity();
        assert_eq!(app.view, Snapshot(0));
        assert_eq!(app.page, 1);
        assert_eq!(app.galaxy.visitor_target(), Some(ids[24]));
        assert_eq!(app.graph[1].track, Some(ids[24]));
        assert_eq!(app.db.stat(ids[24]).plays, 0);
        assert_eq!(app.audio.current, None);
        app.visit_affinity();
        assert_eq!(app.page, 0);
        assert_ne!(app.galaxy.visitor_target(), Some(ids[0]));
    }

    #[test]
    fn affinity_loop_respects_the_invitation_and_explicit_queue() {
        let (mut app, ids) = invitation(&egui::Context::default(), 3);
        app.now = Some(ids[0]);
        app.audio.current = app.now;
        app.pick_planet(1);
        app.db.p.offline = false;
        app.toggle_auto();
        assert_eq!(app.successor, Some(ids[2]));
        for &i in &ids {
            app.visited.insert(affinity::recording_key(&app.db.t[i]));
        }
        app.plan();
        assert_eq!(app.successor, None);
        app.enqueue(ids[1]);
        assert_eq!(app.successor, Some(ids[1]));
    }

    #[test]
    fn gold_affinity_button_uses_selected_planet_instead_of_leaving_for_comparison() {
        use egui::{Event, PointerButton, Pos2, RawInput, Rect};
        for size in [egui::vec2(840., 460.), egui::vec2(1440., 900.)] {
            let ctx = egui::Context::default();
            let (mut app, ids) = invitation(&ctx, 3);
            app.pick_planet(1);
            app.inspect = true;
            let mut draw = |events| {
                ctx.run(
                    RawInput {
                        screen_rect: Some(Rect::from_min_size(Pos2::ZERO, size)),
                        events,
                        focused: true,
                        ..Default::default()
                    },
                    |c| app.render(c),
                )
                .shapes
                .into_iter()
                .find_map(|shape| match shape.shape {
                    egui::Shape::Text(t) if t.galley.text() == "Mayor afinidad" => {
                        Some(t.pos + t.galley.size() * 0.5)
                    }
                    _ => None,
                })
            };
            for _ in 0..3 {
                draw(vec![]);
            }
            let pos = draw(vec![]).expect("shared orbit should have an affinity button");
            draw(vec![Event::PointerMoved(pos)]);
            for pressed in [true, false] {
                draw(vec![Event::PointerButton {
                    pos,
                    button: PointerButton::Primary,
                    pressed,
                    modifiers: egui::Modifiers::NONE,
                }]);
            }
            assert_eq!(app.galaxy.visitor_target(), Some(ids[2]));
            assert_eq!(app.panel, None);
            assert_eq!(app.view, Snapshot(0));
        }
    }
}
