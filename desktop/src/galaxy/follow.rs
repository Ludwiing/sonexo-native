//! Screen-space motion shared by the artwork, hit zones and music camera.
//! Based on sr3m/sonexo's orbitPlaybackFrame and personalOrbitZoom. Longer
//! circular flights preserve each projected cover's identity through a turn.
use super::*;

#[derive(Default)]
pub(super) struct Motion {
    previous: Vec<(usize, Rect)>,
    previous_zoom: f32,
    pub(super) arrival: Option<Arrival>,
    pub(super) observed: Option<usize>,
    target: Option<Target>,
}
impl Motion {
    pub(super) fn following(&self) -> bool {
        self.target.is_some()
    }
}
struct Target {
    start_zoom: f32,
    flight: Option<Flight>,
    goal: f32,
    elapsed: f32,
    at: usize,
    centered: bool,
}
pub(super) struct Tracking {
    at: usize,
    blend: f32,
}

pub(super) struct Arrival {
    from: Rect,
    elapsed: f32,
    flight: Option<Flight>,
}

// arc is half of the sweep angle. With one radian on either side of
// the midpoint the path rises 27% of its chord and begins tangentially
// in the same direction as the rotating album covers. The endpoint's
// tangent blends into the camera's continuous following movement.
#[derive(Clone, Copy)]
struct Flight {
    from: Pos2,
    seconds: f32,
    arc: f32,
}
impl Flight {
    fn new(from: Pos2, to: Pos2, stage: Rect) -> Self {
        let distance = from.distance(to);
        let span = stage.size().length().max(1.);
        let seconds = 1.10 + 0.55 * (distance / (span * 0.58)).min(1.);
        // When coming from off screen, bound the lateral excursion. The
        // midpoint still passes through a genuine arc rather than a line.
        let limit = stage.width().min(stage.height()) * 0.24;
        let mut arc = (2. * (2. * limit / distance.max(1.)).atan()).clamp(0.025, 1.);
        // Choose the side once. Prefer the orbital direction, switching to
        // the inward side only if it better clears the header or the dock.
        let clearance = |a| {
            [0.18, 0.34, 0.5]
                .into_iter()
                .map(|f| {
                    let p = arc_point(from, to, f, a);
                    (p.x - stage.left())
                        .min(stage.right() - p.x)
                        .min(p.y - stage.top())
                        .min(stage.bottom() - p.y)
                })
                .fold(f32::INFINITY, f32::min)
        };
        let forward = clearance(arc);
        if forward < 46. && clearance(-arc) > forward {
            arc = -arc;
        }
        Self { from, seconds, arc }
    }
}

// Equal angular increments sweep equal arc lengths. Easing the angle,
// not two separate axes, gives zero speed at either end with no overshoot.
pub(super) fn ease(t: f32) -> f32 {
    0.5 - 0.5 * (PI * t.clamp(0., 1.)).cos()
}
pub(super) fn arc_point(from: Pos2, to: Pos2, f: f32, angle: f32) -> Pos2 {
    if f <= 0. {
        return from;
    }
    if f >= 1. {
        return to;
    }
    let chord = from - to;
    let (s, c) = (angle * (1. - 2. * f)).sin_cos();
    let k = 0.5 / angle.sin();
    to + chord * (0.5 + s * k) + chord.rot90() * ((c - angle.cos()) * k)
}
pub(super) fn arc_rect(from: Rect, to: Rect, f: f32, angle: f32) -> Rect {
    if f <= 0. {
        return from;
    }
    if f >= 1. {
        return to;
    }
    Rect::from_center_size(
        arc_point(from.center(), to.center(), f, angle),
        from.size() + (to.size() - from.size()) * f,
    )
}

impl Galaxy {
    pub(super) fn interrupt_motion(&mut self) {
        self.motion.observed = self.visitor_target().or(self.playing_id);
        self.motion.target = None;
        self.motion.arrival = None;
    }
    pub(super) fn begin_map(&mut self, nodes: &[Node], orbit: bool) {
        let carry = self.carries_orbit(nodes, orbit);
        if carry {
            self.frame_view();
        } else {
            self.recenter();
        }
        if orbit {
            self.motion.observed = None;
            return;
        }
        let Some(first) = nodes.first().filter(|n| n.quick_action) else {
            return;
        };
        let Some(id) = first.track_id else { return };
        if let Some(&(_, r)) = self.motion.previous.iter().find(|(i, _)| *i == id) {
            if !carry && matches!(self.root, Some(Root::Map(_, false))) {
                self.zoom = self.motion.previous_zoom.clamp(0.73_f32.powi(13), 4.);
            }
            if !self.reduced {
                self.motion.arrival = Some(Arrival {
                    from: r,
                    elapsed: 0.,
                    flight: None,
                });
            }
        }
    }
    pub(super) fn track_playing(
        &mut self,
        nodes: &[Node],
        stage: Rect,
        orbit: bool,
        dt: f32,
        paused: bool,
    ) -> Option<Tracking> {
        if self.reduced {
            self.interrupt_motion();
            return None;
        }
        let selected = if orbit { self.visitor_target() } else { None };
        if dt <= 0. || (orbit && self.orbit_paused) {
            return None;
        }
        // Stay attached to a moving planet while its audio is paused. Hold
        // the lens and the progress of an unfinished flight, not the disk.
        if paused && selected.is_none() {
            if orbit && self.motion.observed == self.playing_id {
                if let Some(t) = self.motion.target.as_ref().filter(|t| {
                    self.playing == Some(t.at)
                        && nodes
                            .get(t.at)
                            .is_some_and(|n| n.track_id == self.playing_id)
                }) {
                    return Some(Tracking {
                        at: t.at,
                        blend: t.flight.map_or(0., |f| ease(t.elapsed / f.seconds)),
                    });
                }
            }
            return None;
        }
        let Some(id) = selected.or(self.playing_id) else {
            self.motion.observed = None;
            self.motion.target = None;
            return None;
        };
        let Some(i) = selected
            .and_then(|_| nodes.iter().position(|n| n.track_id == Some(id)))
            .or(self.playing)
            .filter(|&i| nodes.get(i).is_some_and(|n| n.track_id == Some(id)))
        else {
            self.motion.target = None;
            return None;
        };
        if orbit && !self.visitor.can_follow(id) {
            return None;
        }
        if !orbit && !nodes[i].quick_action {
            return None;
        }
        // A neighbor played from its cover on the song map only plays, as
        // sonexo.app's playSample: the camera stays framed on the center song
        // and the orbit keeps turning.
        if !orbit && i > 0 {
            self.motion.observed = Some(id);
            self.motion.target = None;
            return None;
        }
        let changed = self.motion.observed != Some(id);
        let moved = self.motion.target.as_ref().is_some_and(|t| t.at != i);
        if changed || moved {
            self.motion.observed = Some(id);
            let returning = self.motion.target.is_some();
            self.motion.target = None;
            if i > 0 || (!orbit && returning) {
                let goal = if i == 0 {
                    1.
                } else if orbit && nodes[i].layer.max(nodes[nodes[i].parent].layer) > 0 {
                    // Stay far enough out to see the selected discovery system.
                    let band = nodes[i].layer.max(nodes[nodes[i].parent].layer);
                    (0.91 - 0.09 * band as f32).min(0.74)
                } else if nodes[i].parent != 0 && !orbit {
                    // Outer map records only appear at a distance.
                    self.zoom.min(0.73)
                } else {
                    let focus = if nodes[i].parent != 0 {
                        2.2
                    } else if stage.height() < 270. {
                        1.55
                    } else {
                        1.8
                    };
                    self.zoom.max(focus)
                };
                self.motion.target = Some(Target {
                    start_zoom: self.zoom,
                    flight: None,
                    goal,
                    elapsed: 0.,
                    at: i,
                    centered: false,
                });
                self.velocity = Vec2::ZERO;
            }
        }
        let target = self.motion.target.as_mut()?;
        let t = target
            .flight
            .map_or(0., |f| (target.elapsed / f.seconds).min(1.));
        let blend = ease(t);
        if t < 1. {
            self.zoom = target.start_zoom + (target.goal - target.start_zoom) * blend;
            // Leave some room to see the transfer between two magnified
            // planets. Zero slope at both endpoints avoids a lens snap.
            if orbit && target.start_zoom > 1.1 && target.goal > 1.1 {
                let amount = (target.start_zoom.min(target.goal) - 1.1).min(0.62);
                self.zoom -= amount * 4. * blend * (1. - blend);
            }
            target.elapsed += dt;
        } else if i == 0 {
            self.motion.target = None;
            self.pan = Vec2::ZERO;
            self.zoom = 1.;
            return None;
        } else if !target.centered {
            target.centered = true;
            self.zoom = target.goal;
        } else if orbit
            && self.playing_id == Some(id)
            && !paused
            && self.playing_duration > 0.
            && self.playing_duration.is_finite()
            && self.playing_elapsed.is_finite()
        {
            // Reach the exact target at the end of the approach, then
            // follow the track-length lens without jumping after a seek.
            let duration = self.playing_duration;
            let amount = expansion((self.playing_elapsed / duration).clamp(0., 1.), duration)
                * (duration / 100.).min(1.);
            let distance = if stage.width() <= 680. { 0.50 } else { 0.35 };
            let desired = target.goal * (1. - distance * amount);
            let step = target.goal * 0.018 * dt;
            self.zoom += (desired - self.zoom).clamp(-step, step);
        } else {
            self.zoom = target.goal;
        }
        Some(Tracking { at: i, blend })
    }
    pub(super) fn center_playing(
        &mut self,
        cam: &mut Camera,
        bodies: &mut [Body],
        tracking: Tracking,
    ) {
        let Some(body) = bodies.get(tracking.at) else {
            return;
        };
        let aim = if tracking.at == 0 {
            cam.origin - self.pan
        } else {
            cam.stage.center()
        };
        let Some(target) = self.motion.target.as_mut() else {
            return;
        };
        let at = body.rect.center();
        // The world keeps rotating and magnifying during the flight. Keep
        // the original screen position fixed, solving pan *after* projection
        // each frame so the selected node never retreats from its target.
        let path = target
            .flight
            .get_or_insert_with(|| Flight::new(at, aim, cam.stage));
        let delta = arc_point(path.from, aim, tracking.blend, path.arc) - at;
        self.pan += delta;
        cam.origin += delta;
        for b in bodies {
            b.rect = b.rect.translate(delta);
            if let Some(t) = b.track.as_mut() {
                t.origin += delta;
            }
            // The drawn ring moves with the camera too.
            if let Some(t) = b.ring.as_mut() {
                t.origin += delta;
            }
        }
    }
    pub(super) fn arrive(&mut self, bodies: &mut [Body], dt: f32, stage: Rect) {
        if let Some(shot) = self.motion.arrival.as_mut() {
            let dest = bodies[0].rect;
            let path = shot
                .flight
                .get_or_insert_with(|| Flight::new(shot.from.center(), dest.center(), stage));
            let f = ease(shot.elapsed / path.seconds);
            bodies[0].rect = arc_rect(shot.from, dest, f, path.arc);
            shot.elapsed += dt;
            if f >= 1. {
                self.motion.arrival = None;
            }
        }
    }
    pub(super) fn remember_frame(&mut self, nodes: &[Node], bodies: &[Body], stage: Rect) {
        self.motion.previous.clear();
        self.motion.previous_zoom = if self.motion.following() {
            1.
        } else {
            self.zoom
        };
        for (n, b) in nodes.iter().zip(bodies).skip(1) {
            if let Some(i) = n
                .track_id
                .filter(|_| b.opacity > 0.03 && b.rect.intersects(stage))
            {
                self.motion.previous.push((i, b.rect));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn songs() -> Vec<Node> {
        (0..5)
            .map(|i| Node {
                title: format!("song {i}"),
                track_id: Some(i),
                quick_action: true,
                parent: if i == 4 { 2 } else { 0 },
                ..Default::default()
            })
            .collect()
    }
    fn rect() -> Rect {
        Rect::from_min_size(Pos2::ZERO, vec2(1160., 668.))
    }
    fn step(scene: &mut Galaxy, nodes: &[Node], dt: f32, paused: bool) -> Vec<Body> {
        scene.clock.step(dt, 1., false);
        let track = scene.track_playing(nodes, rect(), true, dt, paused);
        let mut cam = scene.orbit_camera(rect());
        let mut bodies = layout(cam, nodes, true);
        if let Some(t) = track {
            scene.center_playing(&mut cam, &mut bodies, t);
        }
        bodies
    }
    #[test]
    fn playing_planets_and_moons_stay_centered_at_different_frame_rates() {
        for hz in [30, 60, 120] {
            let nodes = songs();
            let mut view = Galaxy::default();
            for (id, scale) in [(1, 1.8), (4, 2.2)] {
                view.playing = Some(id);
                view.playing_id = Some(id);
                let dt = 1. / hz as f32;
                for i in 0..hz * 3 {
                    let bodies = step(&mut view, &nodes, dt, false);
                    let b = bodies[id];
                    let t = b.track.unwrap();
                    assert!(b.rect.center().distance(t.point(t.angle).at) < 0.001);
                    // Every drawn ring follows the camera with its planets.
                    for b in &bodies {
                        if let (Some(r), Some(t)) = (b.ring, b.track) {
                            assert!(r.origin.distance(t.origin) < 0.001);
                        }
                    }
                    if i > hz * 5 / 3 {
                        assert!(b.rect.center().distance(rect().center()) < 0.001);
                        assert!((view.zoom - scale).abs() < 0.001);
                    }
                }
            }
        }
    }
    #[test]
    fn pause_recenter_and_drag_override_playback() {
        let mut view = Galaxy {
            playing: Some(1),
            playing_id: Some(1),
            ..Default::default()
        };
        let nodes = songs();
        for _ in 0..20 {
            step(&mut view, &nodes, 1. / 60., false);
        }
        let x = (view.pan, view.zoom);
        assert!(view.zoom > 1. && view.zoom < 1.8);
        for _ in 0..20 {
            step(&mut view, &nodes, 1. / 60., true);
        }
        assert_eq!(x.1, view.zoom);
        // The approach stays paused while the underlying disk keeps moving.
        let paused = step(&mut view, &nodes, 1. / 60., true);
        let resumed = step(&mut view, &nodes, 1. / 60., false);
        assert!(paused[1].rect.center().distance(resumed[1].rect.center()) < 0.1);
        view.drag(vec2(17., 10.));
        let y = (view.pan, view.zoom);
        step(&mut view, &nodes, 1. / 60., false);
        assert_eq!(y, (view.pan, view.zoom));
        view.recenter();
        step(&mut view, &nodes, 1. / 60., false);
        assert_eq!(view.zoom, 1.);
        view.reduced = true;
        view.playing = Some(4);
        view.playing_id = Some(4);
        step(&mut view, &nodes, 1. / 60., false);
        assert_eq!(view.zoom, 1.);
    }
    #[test]
    fn selected_art_moves_from_last_projection_with_manual_zoom_preserved() {
        let mut view = Galaxy {
            zoom: 0.85,
            root: Some(Root::Map(3, false)),
            ..Default::default()
        };
        let mut nodes = songs();
        let before = layout(view.camera(rect()), &nodes, false);
        view.remember_frame(&nodes, &before, rect());
        let origin = before[2].rect;
        nodes.swap(0, 2);
        view.recenter();
        view.begin_map(&nodes, false);
        assert_eq!(view.zoom, 0.85);
        let goal = layout(view.camera(rect()), &nodes, false);
        let mut next = goal.clone();
        let dst = goal[0].rect;
        let seconds = Flight::new(origin.center(), dst.center(), rect()).seconds;
        view.arrive(&mut next, seconds / 2., rect());
        assert_eq!(next[0].rect, origin);
        next.clone_from(&goal);
        view.arrive(&mut next, seconds / 2., rect());
        let chord = origin.center() - dst.center();
        let midway = next[0].rect.center() - dst.center();
        assert!(midway.dot(chord.rot90()).abs() > 0.20 * chord.length_sq());
        assert!((midway.dot(chord) / chord.length_sq() - 0.5).abs() < 0.0001);
        next.clone_from(&goal);
        view.arrive(&mut next, 0.001, rect());
        assert_eq!(next[0].rect, dst);
        assert!(view.motion.arrival.is_none());
    }
    #[test]
    fn curved_flight_has_a_slow_departure_and_landing_without_reversing() {
        let to = rect().center();
        for from in [
            pos2(100., 280.),
            pos2(1050., 42.),
            pos2(990., 602.),
            pos2(2250., 320.),
        ] {
            let flight = Flight::new(from, to, rect());
            assert!((1.10..=1.6501).contains(&flight.seconds));
            let mut last = from;
            let dist = from.distance(to);
            let mut peak = 0.0_f32;
            for i in 1..=120 {
                let here = arc_point(from, to, ease(i as f32 / 120.), flight.arc);
                assert!(here.distance(to) <= last.distance(to) + 0.001);
                let speed = here.distance(last) / dist;
                peak = peak.max(speed);
                if matches!(i, 1 | 120) {
                    assert!(speed < 0.0003);
                }
                last = here;
            }
            assert!(peak < 0.016);
            assert_eq!(last, to);
        }
    }
    #[test]
    fn changing_playback_traces_a_single_arc_even_while_planets_turn() {
        let nodes = songs();
        let mut scene = Galaxy::default();
        let dt = 1. / 120.;
        for id in [1, 2, 4] {
            scene.playing = Some(id);
            scene.playing_id = Some(id);
            let origin = step(&mut scene, &nodes, dt, false)[id].rect.center();
            let chord = origin - rect().center();
            let mut last = origin;
            let mut sag = 0.0_f32;
            for _ in 0..210 {
                let at = step(&mut scene, &nodes, dt, false)[id].rect.center();
                let delta = at - rect().center();
                assert!(delta.length() <= last.distance(rect().center()) + 0.001);
                sag = sag.max(delta.dot(chord.rot90()).abs() / chord.length_sq());
                assert!(last.distance(at) < chord.length() * 0.016);
                last = at;
            }
            assert!(sag > 0.10, "{id}: {sag}");
            assert!(last.distance(rect().center()) < 0.001);
        }
    }
    #[test]
    fn a_neighbor_played_on_the_song_map_only_plays() {
        let nodes = songs();
        let mut view = Galaxy {
            zoom: 0.9,
            ..Default::default()
        };
        for id in [1, 4] {
            view.playing = Some(id);
            view.playing_id = Some(id);
            for _ in 0..120 {
                let track = view.track_playing(&nodes, rect(), false, 1. / 60., false);
                assert!(track.is_none());
            }
            // The camera stays framed on the center song.
            assert_eq!((view.pan, view.zoom), (Vec2::ZERO, 0.9));
            assert!(!view.motion.following());
        }
        // Pausing it does not hold the orbit either.
        assert!(view
            .track_playing(&nodes, rect(), false, 1. / 60., true)
            .is_none());
        assert!(!view.motion.following());
    }
}
