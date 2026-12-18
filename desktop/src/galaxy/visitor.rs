//! Shared orbit flight. A selection steers even before the player is ready.
//! A hold belongs to the recording, independent of its index on this page.
use super::*;

use transit::{ease, Home, ARRIVAL};
const SUN_PERIOD: f32 = 5.6;
const TRACK_PERIOD: f32 = 3.8;

#[derive(Clone, Copy)]
struct Pose {
    at: Pos2,
    tangent: Vec2,
    length: f32,
    bank: f32,
    boost: f32,
    behind: bool,
}

struct Transfer {
    start: Pose,
    time: f32,
    duration: f32,
    radius: f32,
    bend: Vec2,
    bearing: f32,
    stage: Rect,
}

#[derive(Default)]
pub(super) struct Flight {
    map: Option<usize>,
    returning: bool,
    requested: Option<usize>,
    anchor: Option<usize>,
    home: Home,
    dock: Option<f32>,
    seconds: f32,
    angle: f32,
    transfer: Option<Transfer>,
    pose: Option<Pose>,
    trail: std::collections::VecDeque<Pos2>,
    since_dot: f32,
}

impl Galaxy {
    pub(crate) fn visitor_target(&self) -> Option<usize> {
        self.visitor.requested
    }
    pub fn visit(&mut self, map: Option<usize>) {
        if self.visitor.map != map {
            self.visitor = Flight {
                map,
                home: std::mem::take(&mut self.visitor.home),
                // Entering a paused orbit must still show the guest map.
                seconds: if self.orbit_paused { ARRIVAL } else { 0. },
                ..Default::default()
            };
        }
    }
    pub(crate) fn in_flight(&self) -> bool {
        self.visitor.entering() && !self.reduced
    }

    pub(crate) fn fly_home(&mut self) {
        if !self.orbit_paused && !self.reduced {
            self.visitor = Flight {
                returning: true,
                home: std::mem::take(&mut self.visitor.home),
                ..Default::default()
            };
        }
    }

    pub(crate) fn stop_return(&mut self) {
        if self.visitor.returning {
            self.visitor = Flight {
                home: std::mem::take(&mut self.visitor.home),
                ..Default::default()
            };
        }
    }

    pub(crate) fn skip_flight(&mut self) {
        self.stop_return();
        if self.visitor.entering() {
            // Land without a streak across the screen. Keep a planet that
            // was selected just before the user chose to skip the flight.
            self.visitor.seconds = ARRIVAL;
            self.visitor.angle = -0.54;
            self.visitor.pose = None;
            self.visitor.trail.clear();
            self.visitor.transfer = None;
        }
    }

    pub fn visit_track(&mut self, id: Option<usize>) {
        if self.visitor.map.is_some() {
            self.visitor.requested = id;
        }
    }
}

fn orbit(body: Rect, angle: f32, cam: Camera, star: bool) -> Pose {
    let depth = cam.orbit_depth;
    let e = if star { 0.082 } else { 0.047 };
    let a = orbits::eccentric_anomaly(angle, e);
    let (s, c) = a.sin_cos();
    let radius = body.width() * 0.5;
    let span = (cam.stage.height() / 495.).clamp(0.68, 1.25);
    let length = if star { 39. } else { 35. } * span * (1. + 0.12 * depth * s);
    let major = radius * 1.15 + length * if star { 1.46 } else { 1.08 };
    let minor = (major * (1. - depth * 0.36)).max(radius + length * 0.52);
    let u = Vec2::angled(-0.29 * depth);
    let v = vec2(-u.y, u.x);
    let shift = u * (major * (c - e)) + v * (minor * s);
    Pose {
        at: body.center() + shift,
        tangent: (u * (major * s) - v * (minor * c)).normalized(),
        length,
        bank: s * depth,
        boost: 0.07 + 0.10 * (c * 0.5 + 0.5),
        behind: s < -0.23 && depth > 0.35,
    }
}

// Depart tangentially, even if a second selection interrupts the first
// transfer. A local arc keeps the release independent of page changes and
// panning. Spiralling in with the moving goal avoids a stop on capture.
fn transfer(leg: &Transfer, goal: Pose, target: Pos2, u: f32, stage: Rect) -> Pos2 {
    let drift = (stage.center() - leg.stage.center()) * ease(u / 0.57);
    let normal = vec2(-leg.start.tangent.y, leg.start.tangent.x);
    let radius = normal * leg.radius;
    let rotation = egui::emath::Rot2::from_angle(-1.35 * leg.time);
    let departure =
        leg.start.at + drift + (rotation * radius) * (1. + 0.78 * ease(u / 0.61)) - radius;
    let incoming = goal.at + (goal.at - target) * (0.78 * (1. - ease((u - 0.44) / 0.56)));
    let cross = ease((u - 0.08) / 0.83);
    departure.lerp(incoming, cross) + leg.bend * (u * PI).sin().powi(2)
}

fn index(nodes: &[Node], id: Option<usize>) -> usize {
    id.and_then(|id| nodes.iter().skip(1).position(|n| n.track_id == Some(id)))
        .map_or(0, |i| i + 1)
}

impl Flight {
    pub fn can_follow(&self, id: usize) -> bool {
        !self.returning
            && (self.map.is_none() || (self.seconds >= ARRIVAL && self.requested == Some(id)))
    }

    pub fn dock_height(&mut self, height: f32, dt: f32, reduced: bool) -> f32 {
        if self.map.is_none() || reduced {
            self.dock = Some(height);
            return height;
        }
        let now = self.dock.get_or_insert(height);
        *now += (height - *now) * (-(-dt * 7.).exp_m1());
        if (height - *now).abs() < 0.15 {
            *now = height;
        }
        *now
    }

    pub fn entering(&self) -> bool {
        (self.map.is_some() || self.returning) && self.seconds < ARRIVAL
    }

    pub fn remember(&mut self, cam: Camera, nodes: &[Node], bodies: &[Body], orbit: bool) {
        if !self.entering() {
            self.home.remember(cam, nodes, bodies, orbit);
        }
    }

    pub fn approach(&self, cam: &mut Camera, dt: f32, reduced: bool) {
        if self.entering() && !reduced {
            transit::approach(cam, self.seconds + dt);
        }
    }

    pub fn hide_planets(&self) -> bool {
        self.entering() && self.seconds < 1.97
    }

    pub fn label_opacity(&self) -> f32 {
        if self.entering() {
            ease((self.seconds - 3.24) / 0.74)
        } else {
            1.
        }
    }

    fn launch(&self, cam: Camera, goal: Pose) -> Pose {
        let t = self.seconds;
        let stage = cam.stage;
        let port = self.home.port(stage, t);
        let r = port.width() * 0.58 + stage.height() * 0.075;
        let angle = 3.10 - 1.78 * t;
        let start = self.home.port(stage, 0.).center();
        let local = start + vec2(r * angle.cos(), r * 0.74 * angle.sin());
        let leave = ease((t - 0.29) / 0.67);
        let speed = ease((t - 0.44) / 0.98) * (1. - ease((t - 1.95) / 1.34));
        let pass = ease((t - 0.65) / 1.94);
        let cruise = stage.lerp_inside(vec2(
            0.49 + 0.149 * pass,
            0.602 - 0.229 * pass - 0.018 * (PI * pass).sin(),
        ));
        let capture = ease((t - 2.09) / (ARRIVAL - 2.09));
        let line = local.lerp(cruise, leave);
        let at = line.lerp(goal.at, capture)
            + vec2(
                stage.width() * 0.076,
                stage.height() * (-0.105 + 0.045 * (TAU * capture).sin()),
            ) * (PI * capture).sin();
        let path = vec2(angle.sin(), -0.74 * angle.cos()).normalized();
        let heading = egui::lerp(
            path..=(transit::horizon(stage) - cruise).normalized(),
            leave,
        )
        .normalized();
        let roll = (2.8 * t).sin() * 0.55;
        let scale = (stage.height() * 0.073).clamp(29., 78.) * (1. + 1.18 * speed);
        Pose {
            at,
            tangent: heading,
            length: scale + (goal.length - scale) * capture,
            bank: roll + (goal.bank - roll) * capture,
            boost: 0.13 + speed * 0.87,
            behind: false,
        }
    }

    pub fn step(
        &mut self,
        cam: Camera,
        nodes: &[Node],
        bodies: &[Body],
        dt: f32,
        reduced: bool,
    ) -> bool {
        if self.returning && (self.seconds + dt >= ARRIVAL || reduced) {
            *self = Self {
                home: std::mem::take(&mut self.home),
                ..Self::default()
            };
            return true;
        }
        if (self.map.is_none() && !self.returning) || bodies.is_empty() {
            return false;
        }
        let dt = if reduced { 0. } else { dt };
        let entering = self.entering() && !reduced;
        self.seconds = if reduced { ARRIVAL } else { self.seconds + dt };
        let at = if entering {
            0
        } else {
            index(nodes, self.requested)
        };
        let target = if at == 0 { None } else { self.requested };
        let body = bodies[at].rect;
        let stage = cam.stage;
        if self.anchor != target {
            if let Some(start) = self.pose {
                let radius = start.length * if self.anchor.is_none() { 2.25 } else { 1.7 };
                let delta = body.center() - start.at;
                let side = vec2(-delta.y, delta.x).normalized();
                let normal = if side.length_sq() < 0.01 {
                    Vec2::Y
                } else {
                    side
                };
                let bend = normal * if normal.y > 0. { -1. } else { 1. } * stage.height() * 0.145;
                let duration = 1.90 + 0.82 * (delta.length() / stage.width().max(1.) * 2.).min(1.);
                self.transfer = Some(Transfer {
                    start,
                    radius,
                    time: 0.,
                    duration,
                    bend,
                    bearing: (start.at - body.center()).angle(),
                    stage,
                });
                let approach = (start.at - body.center()).angle();
                self.angle = approach + 1.55;
            }
            self.anchor = target;
        }
        if reduced {
            self.transfer = None;
            self.trail.clear();
        }
        let period = if at == 0 { SUN_PERIOD } else { TRACK_PERIOD };
        self.angle = if entering {
            -0.54 + (ARRIVAL - self.seconds) * TAU / SUN_PERIOD
        } else {
            (self.angle - dt * TAU / period).rem_euclid(TAU)
        };
        let mut next = orbit(body, self.angle, cam, at == 0);
        if entering && self.seconds < ARRIVAL {
            let goal = next;
            next = self.launch(cam, goal);
            if self.seconds >= 2.05 {
                if let Some(prev) = self.pose {
                    let delta = next.at - prev.at;
                    let heading = if delta.length() > 0.01 {
                        delta.angle()
                    } else {
                        prev.tangent.angle()
                    };
                    next.tangent = Vec2::angled(
                        heading
                            + egui::emath::normalized_angle(goal.tangent.angle() - heading)
                                * ease((self.seconds - 3.62) / 0.48),
                    );
                }
            }
        }
        if let Some(leg) = self.transfer.as_mut() {
            leg.time += dt;
            let t = (leg.time / leg.duration).clamp(0., 1.);
            if t >= 1. {
                self.transfer = None;
            } else {
                let f = ease(t);
                let boost = (t * PI).sin().powi(2);
                let mut point = transfer(leg, next, body.center(), t, stage);
                // The destination can pan under our nose during a zoom.
                // Deflect smoothly, without flipping sides near its center.
                let offset = point - body.center();
                let clearance = body.width() * 0.5 + next.length * 0.69;
                // Keep an unwrapped bearing while close to a cover. Correcting
                // x/y separately can send the ship through a planet when the
                // moving map passes directly under the transfer curve.
                let turn = egui::emath::normalized_angle(offset.angle() - leg.bearing);
                let limit = dt * 6.8;
                let near = ease((clearance * 1.8 - offset.length()) / clearance);
                leg.bearing += turn + (turn.clamp(-limit, limit) - turn) * near;
                let envelope = ease(t / 0.24) * (1. - ease((t - 0.81) / 0.19));
                let safe =
                    body.center() + Vec2::angled(leg.bearing) * offset.length().max(clearance);
                point = point.lerp(safe, envelope);
                let delta = point - self.pose.unwrap_or(leg.start).at;
                let travel = if delta.length() > 0.001 {
                    delta.normalized()
                } else {
                    self.pose.unwrap_or(leg.start).tangent
                };
                let blend = ease((t - 0.78) / 0.22);
                let heading = travel.angle()
                    + egui::emath::normalized_angle(next.tangent.angle() - travel.angle()) * blend;
                next = Pose {
                    at: point,
                    tangent: Vec2::angled(heading),
                    length: leg.start.length * (1. - f) + next.length * f + boost * 18.,
                    bank: leg.start.bank * (1. - f) + next.bank * f,
                    boost: 0.18 + 0.82 * boost,
                    behind: false,
                };
            }
        }
        if reduced {
            next.boost = 0.;
        } else if let Some(prev) = self.pose {
            // A camera pan can briefly cancel the ship's screen velocity.
            // Steer along the shortest arc without flipping at that instant.
            let yaw = prev.tangent.angle();
            let turn = egui::emath::normalized_angle(next.tangent.angle() - yaw);
            let limit = dt * 6.8;
            next.tangent = Vec2::angled(yaw + turn.clamp(-limit, limit));
        }
        if self
            .pose
            .is_some_and(|prev| prev.at.distance(next.at) > 100.)
        {
            self.trail.clear();
        }
        self.pose = Some(next);
        self.since_dot += dt;
        if !reduced && self.since_dot >= 1. / 60. {
            self.since_dot %= 1. / 60.;
            self.trail.push_front(next.at);
            self.trail.truncate(20);
        }
        !reduced
    }

    pub fn guide(&self, p: &Painter, cam: Camera, nodes: &[Node], bodies: &[Body]) {
        let Some(id) = self.anchor else {
            return;
        };
        let idx = index(nodes, Some(id));
        if idx == 0 {
            return;
        }
        let body = bodies[idx].rect;
        let approach = self.transfer.as_ref().map_or(1., |t| t.time / t.duration);
        let fade = ease(approach / 0.48);
        let color = GOLD.lerp_to_gamma(AQUA, ease((approach - 0.40) / 0.60));
        let guide = (0..=72)
            .map(|i| orbit(body, i as f32 * TAU / 72., cam, false).at)
            .collect();
        p.add(Shape::line(
            guide,
            Stroke::new(1.1_f32, tint(color, fade * (0.27 + 0.25 * (1. - approach)))),
        ));
    }

    pub fn draw(&self, p: &Painter, cam: Camera, behind: bool) {
        let Some(craft) = self.pose else { return };

        if !behind && self.entering() {
            self.home.draw(p, cam.stage, self.seconds);
            transit::warp(p, cam.stage, self.seconds);
        }
        if behind != craft.behind {
            return;
        }
        let mut ink = p.clone();
        if self.returning {
            ink.multiply_opacity(1. - ease((self.seconds - ARRIVAL + 0.55) / 0.55));
        }
        let p = &ink;
        let mut last = craft.at;
        for (j, &point) in self.trail.iter().enumerate() {
            let a = (1. - j as f32 / 20.).powi(2);
            p.line_segment(
                [last, point],
                Stroke::new(1.8 * a + 0.45, tint(AQUA, a * 0.53)),
            );
            last = point;
        }
        ship::draw(
            p,
            craft.at,
            craft.tangent,
            craft.length,
            craft.bank,
            craft.boost,
            self.seconds,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data() -> (Camera, Vec<Node>, Vec<Body>) {
        let cam =
            Galaxy::default().orbit_camera(Rect::from_min_size(Pos2::ZERO, vec2(1280., 640.)));
        let mut nodes = vec![Node::default()];
        nodes.extend((1..=15).map(|n| Node {
            track_id: Some(n),
            ..Default::default()
        }));
        let bodies = layout(cam, &nodes, true);
        (cam, nodes, bodies)
    }

    #[test]
    fn a_paused_map_opens_at_the_destination_without_a_stuck_overlay() {
        let (cam, nodes, bodies) = data();
        let mut scene = Galaxy {
            orbit_paused: true,
            ..Default::default()
        };
        scene.visit(Some(5));
        scene.visitor.step(cam, &nodes, &bodies, 0., false);
        assert!(!scene.visitor.hide_planets());
        assert!(!scene.visitor.entering());
    }

    #[test]
    fn embedded_video_focus_keeps_the_ship_planets_and_camera_moving_without_input() {
        let (_, nodes, _) = data();
        let ctx = egui::Context::default();
        let mut time = 0.;
        let mut frame = |scene: &mut Galaxy, minimized: bool| {
            time += 1. / 60.;
            let mut raw = egui::RawInput {
                time: Some(time),
                screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(1024., 720.))),
                focused: false,
                events: vec![
                    egui::Event::PointerMoved(pos2(512., 389.)),
                    egui::Event::Key {
                        key: egui::Key::ArrowRight,
                        physical_key: None,
                        pressed: true,
                        repeat: false,
                        modifiers: egui::Modifiers::NONE,
                    },
                ],
                ..Default::default()
            };
            raw.viewports
                .entry(egui::ViewportId::ROOT)
                .or_default()
                .minimized = Some(minimized);
            let _ = ctx.run(raw, |ctx| {
                egui::CentralPanel::default()
                    .frame(egui::Frame::NONE)
                    .show(ctx, |ui| {
                        let hit = scene.show(ui, &nodes, true, None, false);
                        assert!(hit.hovered.is_none() && hit.clicked.is_none());
                    });
            });
            assert!(scene.keyboard.is_none() && scene.pointer_node.is_none());
            (scene.flow, scene.visitor.seconds, scene.zoom)
        };
        let mut scene = Galaxy {
            embedded_visible: true,
            keyboard: Some(1),
            pointer_node: Some(1),
            ..Default::default()
        };
        scene.visit(Some(0));
        scene.skip_flight();
        scene.visit_track(Some(3));
        let start = frame(&mut scene, false);
        let moved = frame(&mut scene, false);
        assert!(moved.0 > start.0 && moved.1 > start.1 && moved.2 > start.2);
        assert_eq!(frame(&mut scene, true), moved);
        scene.frozen = true;
        assert_eq!(frame(&mut scene, false), moved);
        scene.frozen = false;
        scene.orbit_paused = true;
        assert_eq!(frame(&mut scene, false), moved);
        scene.orbit_paused = false;
        scene.embedded_visible = false;
        assert_eq!(frame(&mut scene, false), moved);
        scene.embedded_visible = true;
        assert!(frame(&mut scene, false).1 > moved.1);
    }

    #[test]
    fn skipped_launch_keeps_selection_and_return_clears_the_rocket() {
        let (cam, nodes, bodies) = data();
        let mut g = Galaxy::default();
        g.visit(Some(7));
        g.visit_track(Some(3));
        for _ in 0..35 {
            g.visitor.step(cam, &nodes, &bodies, 0.02, false);
        }
        assert!(g.in_flight());
        g.skip_flight();
        assert!(!g.in_flight() && g.visitor.pose.is_none() && g.visitor.trail.is_empty());
        g.visitor.step(cam, &nodes, &bodies, 0.02, false);
        assert_eq!(g.visitor.anchor, Some(3));
        g.visit(None);
        g.fly_home();
        assert!(g.in_flight());
        for _ in 0..260 {
            g.visit(None);
            g.visitor.step(cam, &nodes, &bodies, 0.02, false);
        }
        assert!(!g.in_flight() && g.visitor.pose.is_none());
        assert_eq!(g.visitor_target(), None);
        g.fly_home();
        g.skip_flight();
        assert!(!g.visitor.returning);
        assert!(!g.visitor.step(cam, &nodes, &bodies, 0.02, false));
    }

    #[test]
    fn flight_clock_agrees_at_different_refresh_rates() {
        let (cam, nodes, _) = data();
        let samples = |fps: usize| {
            let dt = 1. / fps as f32;
            let mut g = Galaxy::default();
            g.visit(Some(1));
            let mut poses = vec![];
            for frame in 1..=fps * 6 {
                let mut camera = cam;
                g.visitor.approach(&mut camera, dt, false);
                let bodies = layout(camera, &nodes, true);
                g.visitor.step(camera, &nodes, &bodies, dt, false);
                let pose = g.visitor.pose.unwrap();
                assert!(cam.stage.contains(pose.at));
                if frame % (fps / 10) == 0 {
                    poses.push(pose.at);
                }
            }
            poses
        };
        for (fast, slow) in samples(120).iter().zip(samples(30)) {
            assert!(fast.distance(slow) < 0.10);
        }
    }

    #[test]
    fn actual_home_folds_away_and_the_incoming_system_uses_one_camera() {
        let (cam, nodes, mut bodies) = data();
        let mut g = Galaxy::default();
        bodies[0].rect = bodies[0].rect.translate(vec2(-52., 28.));
        g.visitor.remember(cam, &nodes, &bodies, true);
        g.visit(Some(7));
        assert!(
            g.visitor
                .home
                .port(cam.stage, 0.)
                .center()
                .distance(bodies[0].rect.center())
                < 0.01
        );
        let mut last_zoom = 0.;
        g.visit_track(Some(5));
        for _ in 0..300 {
            let mut projected = cam;
            g.visitor.approach(&mut projected, 1. / 60., false);
            assert!(projected.zoom >= last_zoom && projected.zoom <= cam.zoom);
            last_zoom = projected.zoom;
            let projected_bodies = layout(projected, &nodes, true);
            g.visitor
                .step(projected, &nodes, &projected_bodies, 1. / 60., false);
            if g.visitor.entering() {
                assert!(g.visitor.anchor.is_none());
                assert!(!g.visitor.can_follow(5));
            }
        }
        assert_eq!(last_zoom, cam.zoom);
        assert_eq!(g.visitor.anchor, Some(5));
        assert!(g.visitor.can_follow(5));
    }

    #[test]
    fn selected_planets_steer_without_audio_and_manual_panning_wins() {
        let (cam, nodes, _) = data();
        let mut g = Galaxy::default();
        g.visit(Some(3));
        g.visitor.seconds = ARRIVAL;
        for track in [9, 2] {
            g.visit_track(Some(track));
            for i in 0..220 {
                let frame = g
                    .track_playing(&nodes, cam.stage, true, 1. / 60., true)
                    .unwrap();
                let mut projected = g.orbit_camera(cam.stage);
                let mut bodies = layout(projected, &nodes, true);
                g.center_playing(&mut projected, &mut bodies, frame);
                g.visitor.step(projected, &nodes, &bodies, 1. / 60., false);
                if i > 175 {
                    assert!(bodies[track].rect.center().distance(cam.stage.center()) < 0.01);
                    assert!(g.visitor.transfer.is_none());
                    let pose = g.visitor.pose.unwrap();
                    assert!(
                        pose.at.distance(cam.stage.center()) > bodies[track].rect.width() * 0.5
                    );
                }
            }
            assert_eq!(g.visitor.anchor, Some(track));
            g.drag(vec2(0., 10.));
            assert!(g
                .track_playing(&nodes, cam.stage, true, 1. / 60., true)
                .is_none());
        }
    }

    #[test]
    fn visitor_holds_for_repeated_laps_then_tracks_a_playing_planet() {
        let (cam, nodes, mut bodies) = data();
        let mut galaxy = Galaxy::default();
        assert!(!galaxy.visitor.step(cam, &nodes, &bodies, 0.01, false));
        galaxy.visit(Some(4));
        let mut last = None::<Pose>;
        for step in 0..1100 {
            if step == 875 {
                galaxy.visit_track(Some(9));
            }
            galaxy.visitor.step(cam, &nodes, &bodies, 1. / 60., false);
            let pose = galaxy.visitor.pose.unwrap();
            if let Some(prev) = last {
                assert!(pose.at.distance(prev.at) < 18., "frame {step}");
                let turn =
                    egui::emath::normalized_angle(pose.tangent.angle() - prev.tangent.angle());
                assert!(turn.abs() <= 6.81 / 60., "abrupt turn at {step}");
            }
            last = Some(pose);
            if ((ARRIVAL * 60.).ceil() as usize..875).contains(&step) {
                assert!(pose.at.distance(bodies[0].rect.center()) < 155.);
                assert!(!galaxy.visitor.can_follow(9));
            }
        }
        assert_eq!(galaxy.visitor.anchor, Some(9));
        assert!(galaxy.visitor.transfer.is_none());
        let mut positions = vec![];
        for _ in 0..228 {
            bodies[9].rect = bodies[9].rect.translate(vec2(0.11, -0.04));
            galaxy.visitor.step(cam, &nodes, &bodies, 1. / 60., false);
            let offset = galaxy.visitor.pose.unwrap().at - bodies[9].rect.center();
            assert!(offset.length() > bodies[9].rect.width() * 0.5 && offset.length() < 110.);
            positions.push(offset);
        }
        assert!(positions.iter().any(|off| off.x > 30.));
        assert!(positions.iter().any(|off| off.x < -30.));
        galaxy.visit(None);
        assert!(galaxy.visitor.pose.is_none());
    }

    #[test]
    fn transfer_can_be_redirected_paused_or_reduced_without_replaying_the_intro() {
        let (cam, nodes, bodies) = data();
        let mut scene = Galaxy::default();
        scene.visit(Some(2));
        for _ in 0..270 {
            scene.visitor.step(cam, &nodes, &bodies, 1. / 60., false);
        }
        scene.visit_track(Some(3));
        for _ in 0..15 {
            scene.visitor.step(cam, &nodes, &bodies, 1. / 60., false);
        }
        let p = scene.visitor.pose.unwrap().at;
        scene.visit_track(Some(1));
        scene.visitor.step(cam, &nodes, &bodies, 0., false);
        assert_eq!(scene.visitor.pose.unwrap().at, p);
        scene.visitor.step(cam, &nodes, &bodies, 0.05, true);
        let fixed = scene.visitor.pose.unwrap().at;
        scene.visitor.step(cam, &nodes, &bodies, 0.05, true);
        assert_eq!(scene.visitor.pose.unwrap().at, fixed);
        assert!(scene.visitor.transfer.is_none());
        assert!(scene.visitor.trail.is_empty());
        scene.visit_track(Some(70));
        scene.visitor.step(cam, &nodes, &bodies, 0.05, true);
        assert_eq!(scene.visitor.anchor, None);
        scene.visit(Some(5));
        assert_eq!(scene.visitor.requested, None);
    }
}
