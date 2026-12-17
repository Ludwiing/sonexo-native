//! Mi Órbita. Resolve the ellipse in its own plane first. Camera tilt,
//! perspective and fitting to the viewport are display transforms only.
//! Reference: https://science.nasa.gov/learn/basics-of-space-flight/chapter3-3/
use super::*;
use geometry::Projection;

// Mean anomaly advances uniformly. Newton solves E - e sin(E) = M.
// The UI uses modest eccentricities (<= 0.12), so three iterations suffice.
// Keep the angle unwrapped so there is no seam when a body passes periapsis.
pub(super) fn eccentric_anomaly(mean: f32, e: f32) -> f32 {
    let mut anomaly = mean;
    for _ in 0..3 {
        let (s, c) = anomaly.sin_cos();
        anomaly -= (anomaly - e * s - mean) / (1. - e * c);
    }
    anomaly
}

fn motion(radius: f32, base: f32) -> f32 {
    base / (radius * radius.sqrt())
}

#[derive(Default)]
pub(super) struct Clock {
    seconds: f64,
    rate: f64,
    orientation: Option<f32>,
}
impl Clock {
    pub fn time(&self) -> f32 {
        self.seconds as f32
    }
    pub fn running(&self, hold: bool) -> bool {
        !hold || self.rate > 0.0001
    }

    // Ease the orientation itself, keeping projected guides and the hit
    // surface in sync even if the user reverses a 2D / 3D switch mid-turn.
    pub fn orient(&mut self, dt: f32, depth: bool, reduced: bool) -> bool {
        let target = f32::from(depth);
        let mix = self.orientation.get_or_insert(target);
        *mix += (target - *mix) * (-(-dt / 0.095).exp_m1());
        if reduced || (target - *mix).abs() < 0.001 {
            *mix = target;
        }
        *mix != target
    }

    // Exact integral of d(rate)/dt = (target-rate)/tau. At equal wall
    // times 30, 60 and 120 Hz yield the same position, also during ramps.
    pub fn step(&mut self, dt: f32, speed: f32, paused: bool, hold: bool) {
        if paused {
            self.rate = 0.;
            return;
        }
        let dt = f64::from(dt);
        let target = if hold {
            0.
        } else {
            f64::from(speed.clamp(0.35, 2.0))
        };
        let tau = if hold { 0.047 } else { 0.28 };
        let mix = -(-dt / tau).exp_m1();
        self.seconds += target * dt + (self.rate - target) * tau * mix;
        self.rate += (target - self.rate) * mix;
    }
}
impl Galaxy {
    pub(super) fn orbit_camera(&self, stage: Rect) -> Camera {
        let mut cam = self.camera(stage);
        // Leave room for the two-line song credit below the nearest planet.
        cam.origin = stage.center() + self.pan - vec2(0., (stage.height() * 0.032).min(21.));
        cam.phase = self.clock.time();
        let orientation = self.clock.orientation.unwrap_or(f32::from(self.three_d));
        cam.orbit_depth = orientation;
        cam.pitch = (self.pitch + 0.14 + 0.052 * (cam.phase * 0.18).sin()) * orientation;
        cam.spin = self.spin * orientation;
        cam.zoom = self.zoom;
        cam
    }
}

/// Two in-plane axes and their signed components along the viewing
/// direction. Coordinates are camera-relative, before perspective.
#[derive(Clone, Copy)]
pub(super) struct Track {
    pub angle: f32,
    pub moon: bool,
    pub lane: usize,
    pub leader: bool,
    pub(super) origin: Pos2,
    center: Vec2,
    center_z: f32,
    u: Vec2,
    v: Vec2,
    z: Vec2,
}
impl Track {
    fn position(self, angle: f32) -> (Vec2, f32) {
        let unit = Vec2::angled(angle);
        (
            self.center + self.u * unit.x + self.v * unit.y,
            self.center_z + self.z.dot(unit),
        )
    }
    pub fn point(self, angle: f32) -> Projection {
        let (xy, depth) = self.position(angle);
        let gain = 1. / (1. - 0.074 * depth);
        Projection {
            at: self.origin + xy * gain,
            depth,
            gain,
        }
    }
}

#[derive(Clone, Copy)]
struct System {
    camera: Camera,
    axes: Vec2,
    diameter: f32,
    sun: f32,
    inner: usize,
    total: usize,
}
impl System {
    fn new(camera: Camera, total: usize) -> Self {
        let area = camera.stage.size();
        let unit = area.y.min(area.x * 0.60).max(10.);
        let two = total > 10;
        // Two full lanes instead of an almost empty second lane when
        // adding planet eleven. Keep the same order throughout each turn.
        let inner = if two {
            ((total as f32 * 0.37).round() as usize).max(4)
        } else {
            total
        };
        let density = if two {
            0.070 - (total - 11) as f32 * 0.00043
        } else if total < 6 {
            0.116
        } else {
            0.107 - (total - 6) as f32 * 0.004
        };
        let diameter = (unit * density).clamp(12., 94.);
        let edge = diameter * 1.26 + unit * 0.026;
        let mut axes = (area * 0.5 - Vec2::splat(edge)).max(area * 0.22);
        // A wide player strip must not squash the projected orbit into a line.
        axes.x = axes.x.min(axes.y * 2.12);
        let sun = (unit * if two { 0.132 } else { 0.176 }).clamp(24., 156.);
        Self {
            camera,
            axes,
            diameter,
            sun,
            inner,
            total,
        }
    }
    fn planet(self, index: usize) -> Track {
        let cam = self.camera;
        let lane = usize::from(index >= self.inner);
        let two = self.total > self.inner;
        let (rank, count, scale) = if lane == 0 {
            (index, self.inner, if two { 0.52 } else { 1. })
        } else {
            (index - self.inner, self.total - self.inner, 1.)
        };
        // The same gravitational parameter applies to both rings. With
        // one ring use a different time scale to keep music easy to browse.
        let rate = motion(scale, if two { 0.047 } else { 0.102 });
        let e: f32 = if two { 0.072 } else { 0.115 };
        let bearing =
            TAU * (rank as f32 + if lane == 0 { 0.49 } else { 0.15 }) / count.max(1) as f32;
        let angle = eccentric_anomaly(bearing + cam.spin - rate * cam.phase, e);
        let axes = self.axes * scale * cam.zoom;
        let tilt = cam.pitch
            + if two && lane == 0 {
                0.105 * cam.orbit_depth
            } else {
                0.
            };
        let (s, c) = tilt.sin_cos();
        // Fit both apsides. One focus coincides exactly with the star.
        let a = axes.x / (1. + e);
        let b = (1. - e * e).sqrt();
        let node = if lane == 0 { -0.095 } else { 0.078 } * cam.orbit_depth;
        let axis = Vec2::angled(node);
        let major = axis * a;
        Track {
            angle,
            moon: false,
            lane,
            leader: rank == 0,
            origin: cam.origin,
            center: -major * e,
            center_z: 0.,
            u: major,
            v: axis.rot90() * (axes.y * b * c),
            z: vec2(0., s * scale * b),
        }
    }
    fn moon(self, parent: Track, index: usize, rank: usize, count: usize) -> Track {
        let cam = self.camera;
        let (center, center_z) = parent.position(parent.angle);
        let phase = index as f32 * 2.399963;
        let tilt = cam.orbit_depth
            * (0.69 + 0.085 * (phase + cam.pitch).sin() + 0.13 * (cam.pitch - PITCH).sin());
        let direction = 0.42 * (phase + 0.8 + cam.spin).sin();
        let axis = Vec2::angled(direction);
        let radius = self.diameter * cam.zoom * 1.005;
        let mean = TAU * rank as f32 / count.max(1) as f32 + phase
            - cam.phase * (0.405 + 0.062 * (phase + 0.66).sin())
            + cam.spin;
        let e: f32 = 0.055;
        let b = (1. - e * e).sqrt();
        Track {
            angle: eccentric_anomaly(mean, e),
            moon: true,
            lane: parent.lane,
            leader: rank == 0,
            origin: cam.origin,
            center: center - axis * (e * radius),
            center_z,
            u: axis * radius,
            v: axis.rot90() * radius * b * tilt.cos(),
            z: vec2(0., 0.23 * b * tilt.sin()),
        }
    }
}

pub(super) fn system(
    cam: Camera,
    nodes: &[Node],
    total: usize,
    ranks: &[usize],
    counts: &[usize],
) -> Vec<Body> {
    let model = System::new(cam, total);
    let mut result: Vec<Body> = Vec::with_capacity(nodes.len());
    for (i, node) in nodes.iter().enumerate() {
        let parent = if node.parent >= i { 0 } else { node.parent };
        let primary = parent == 0;
        let track = if i == 0 {
            None
        } else if primary {
            Some(model.planet(ranks[i]))
        } else {
            result[parent]
                .track
                .map(|planet| model.moon(planet, ranks[parent], ranks[i], counts[parent]))
        };
        let q = track.map(|t| t.point(t.angle)).unwrap_or(Projection {
            at: cam.origin,
            depth: 0.,
            gain: 1.,
        });
        let diameter = if i == 0 {
            model.sun
        } else if primary {
            model.diameter
        } else {
            model.diameter * 0.305
        };
        let scale = cam.zoom.min(if primary { 2.6 } else { 3.2 });
        let size = (diameter * scale * q.gain * (1. + q.depth * 0.14)).clamp(2., 400.);
        let world = track
            .map(|t| t.position(t.angle).0 / (cam.zoom * model.axes.x.max(model.axes.y).max(1.)))
            .unwrap_or_default();
        result.push(Body {
            world,
            rect: Rect::from_center_size(q.at, Vec2::splat(size)),
            depth: q.depth,
            primary,
            track,
            opacity: 1.,
            slot: None,
        });
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(total: usize, moons: usize) -> Vec<Node> {
        let mut nodes = vec![Node::default(); total + 1];
        for parent in 1..=total {
            nodes.extend(vec![
                Node {
                    parent,
                    ..Default::default()
                };
                moons
            ]);
        }
        nodes
    }
    fn camera() -> Camera {
        Galaxy::default().orbit_camera(geometry::stage(
            Rect::from_min_size(Pos2::ZERO, vec2(1363., 936.)),
            218.,
        ))
    }
    #[test]
    fn focal_ellipse_sweeps_equal_areas_and_inner_ring_is_faster() {
        let e = 0.115;
        let mut previous = 0.;
        for step in 1..=720 {
            let mean = step as f32 * TAU / 360.;
            let angle = eccentric_anomaly(mean, e);
            let sector = angle - e * angle.sin();
            assert!((sector - previous - TAU / 360.).abs() < 0.000004);
            previous = sector;
        }
        let near = eccentric_anomaly(0.01, e);
        let far = eccentric_anomaly(PI + 0.01, e) - PI;
        assert!(near > 1.2 * far);
        let model = System::new(camera(), 8);
        let t = model.planet(0);
        assert!((t.center + t.u * e).length() < 0.001);
        let a = 0.52;
        let ratio = motion(1., 0.047) / motion(a, 0.047);
        assert!((ratio * ratio - a * a * a).abs() < 0.00001);
    }

    #[test]
    fn low_windows_do_not_teleport_songs_across_the_player() {
        let nodes = scene(8, 0);
        for (w, h) in [(853., 480.), (1280., 720.), (1363., 936.)] {
            let stage = geometry::stage(Rect::from_min_size(Pos2::ZERO, vec2(w, h)), 218.);
            let mut cam = Galaxy::default().camera(stage);
            let mut previous = layout(cam, &nodes, false);
            for step in 1..=3600 {
                cam.spin = TAU * step as f32 / 3600.;
                let bodies = layout(cam, &nodes, false);
                for (prev, next) in previous.iter().zip(&bodies) {
                    let distance = prev.rect.center().distance(next.rect.center());
                    assert!(distance < 9., "jump of {distance} at {w}x{h} frame {step}");
                }
                previous = bodies;
            }
        }
    }

    #[test]
    fn same_orbit_at_30_60_and_120_hz() {
        let mut results = Vec::new();
        for hz in [30, 60, 120] {
            let mut clock = Clock::default();
            let dt = 1. / hz as f32;
            clock.step(dt, 1., false, false);
            assert!(clock.time() > 0.);
            for _ in 1..10 * hz {
                clock.step(dt, 1., false, false)
            }
            let a = System::new(camera(), 8).planet(0);
            let b = System::new(
                Camera {
                    phase: clock.time(),
                    ..camera()
                },
                8,
            )
            .planet(0);
            assert!((0.15..0.19).contains(&((a.angle - b.angle) / TAU)));
            for _ in 0..hz {
                clock.step(dt, 1., false, true);
            }
            assert!(!clock.running(true));
            let before_pause = clock.time();
            for _ in 0..hz {
                clock.step(dt, 1., true, false);
            }
            assert_eq!(before_pause, clock.time());
            for _ in 0..hz {
                clock.step(dt, 2., false, false);
            }
            results.push(clock.time());
        }
        for t in &results {
            assert!((t - results[0]).abs() < 0.00001)
        }
    }
    #[test]
    fn every_guide_uses_the_same_projection_as_its_bodies() {
        let nodes = scene(24, 8);
        for zoom in [0.42, 1., 2.] {
            let cam = Camera {
                phase: 7.4,
                spin: 1.7,
                pitch: 0.71,
                zoom,
                ..camera()
            };
            let bodies = layout(cam, &nodes, true);
            assert_eq!(
                bodies
                    .iter()
                    .filter_map(|b| b.track)
                    .filter(|t| t.leader)
                    .count(),
                26
            );
            for (i, b) in bodies.iter().enumerate().skip(1) {
                let t = b.track.unwrap();
                let p = t.point(t.angle);
                assert!(p.at.distance(b.rect.center()) < 0.001);
                assert_eq!(p.depth, b.depth);
                if t.moon {
                    let depth = bodies[nodes[i].parent].depth;
                    assert!(t.point(PI / 2.).depth > depth);
                    assert!(t.point(-PI / 2.).depth < depth);
                }
            }
        }
    }
    #[test]
    fn albums_stay_visible_through_a_full_revolution() {
        for count in [8, 10, 11, 17, 24] {
            let nodes = scene(count, 8);
            for step in 0..180 {
                let cam = Camera {
                    phase: step as f32 * 0.4,
                    ..camera()
                };
                let bodies = layout(cam, &nodes, true);
                for (i, body) in bodies.iter().enumerate() {
                    assert!(
                        cam.stage.contains_rect(body.rect),
                        "count={count}, index={i}, step={step}"
                    );
                    if body.primary {
                        for other in &bodies[..i] {
                            assert!(
                                !body.rect.intersects(other.rect),
                                "overlap count={count}, i={i}, step={step}, {:?} {:?}",
                                body.rect,
                                other.rect
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn selecting_a_moving_moon_respects_pause_and_input_focus() {
        let ctx = egui::Context::default();
        let screen = Rect::from_min_size(Pos2::ZERO, vec2(1024., 720.));
        let nodes = scene(8, 5);
        let mut view = Galaxy::default();
        let mut time = 0.;
        let mut frame = |view: &mut Galaxy, focused: bool, events: Vec<egui::Event>| {
            time += 1. / 60.;
            let raw = egui::RawInput {
                focused,
                events,
                time: Some(time),
                screen_rect: Some(screen),
                ..Default::default()
            };
            let mut hit = Event::default();
            let _ = ctx.run(raw, |ctx| {
                egui::CentralPanel::default()
                    .frame(egui::Frame::NONE)
                    .show(ctx, |ui| {
                        hit = view.show(ui, &nodes, true, None, false);
                    });
            });
            hit
        };
        frame(&mut view, true, vec![]);
        let t = view.flow;
        assert!(t > 0.);
        frame(&mut view, false, vec![]);
        assert_eq!(view.flow, t);
        view.frozen = true;
        frame(&mut view, true, vec![]);
        view.frozen = false;
        view.reduced = true;
        frame(&mut view, true, vec![]);
        view.reduced = false;
        view.orbit_paused = true;
        frame(&mut view, true, vec![]);
        assert_eq!(view.flow, t);
        view.orbit_paused = false;
        frame(&mut view, true, vec![]);
        assert!(view.flow > t);
        let map = layout(view.orbit_camera(geometry::stage(screen, 0.)), &nodes, true);
        let target = map[9].rect.center();
        let input = |pressed| egui::Event::PointerButton {
            pos: target,
            button: egui::PointerButton::Primary,
            pressed,
            modifiers: egui::Modifiers::NONE,
        };
        let hit = frame(
            &mut view,
            true,
            vec![egui::Event::PointerMoved(target), input(true)],
        );
        assert_eq!(hit.hovered, Some(9));
        let hit = frame(&mut view, true, vec![input(false)]);
        assert_eq!(hit.clicked, Some(9));
        assert!(hit.action_center.is_none());
    }
}
