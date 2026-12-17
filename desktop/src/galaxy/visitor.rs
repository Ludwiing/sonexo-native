//! Shared orbit flight. Only a confirmed listen changes the destination.
//! A hold belongs to the recording, independent of its index on this page.
use super::*;

const ARRIVAL: f32 = 2.55;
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
    bend: Vec2,
    stage: Rect,
}

#[derive(Default)]
pub(super) struct Flight {
    map: Option<usize>,
    requested: Option<usize>,
    anchor: Option<usize>,
    seconds: f32,
    angle: f32,
    transfer: Option<Transfer>,
    pose: Option<Pose>,
    trail: std::collections::VecDeque<Pos2>,
    since_dot: f32,
}

impl Galaxy {
    pub fn visit(&mut self, map: Option<usize>) {
        if self.visitor.map != map {
            self.visitor = Flight {
                map,
                ..Default::default()
            };
        }
    }
    pub fn visit_track(&mut self, id: Option<usize>) {
        if self.visitor.map.is_some() {
            self.visitor.requested = id;
        }
    }
}

fn ease(t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn orbit(body: Rect, angle: f32, cam: Camera, star: bool) -> Pose {
    let depth = cam.orbit_depth;
    let e = if star { 0.082 } else { 0.047 };
    let a = orbits::eccentric_anomaly(angle, e);
    let (s, c) = a.sin_cos();
    let radius = body.width() * 0.5;
    let span = (cam.stage.height() / 495.).clamp(0.68, 1.25);
    let length = if star { 36. } else { 31. } * span * (1. + 0.12 * depth * s);
    let major = radius * 1.15 + length * if star { 1.46 } else { 1.08 };
    let minor = (major * (1. - depth * 0.36)).max(radius + length * 0.35);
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

// A cubic joining the launch and capture tangents, with an additional
// smooth lateral arc when both projected centers nearly coincide.
fn curve(leg: &Transfer, goal: Pose, u: f32, stage: Rect) -> Pos2 {
    let a = leg.start.at + (stage.center() - leg.stage.center());
    let b = goal.at;
    let reach = a.distance(b).mul_add(0.29, 24.).min(stage.height() * 0.42);
    let v = 1. - u;
    a + (b - a) * ease(u)
        + (leg.start.tangent * v - goal.tangent * u) * (reach * 3. * u * v)
        + leg.bend * (16. * u * u * v * v)
}

impl Flight {
    pub fn can_follow(&self, id: usize) -> bool {
        self.map.is_none() || self.requested == Some(id)
    }

    pub fn step(
        &mut self,
        cam: Camera,
        nodes: &[Node],
        bodies: &[Body],
        dt: f32,
        reduced: bool,
    ) -> bool {
        if self.map.is_none() || bodies.is_empty() {
            return false;
        }
        let dt = if reduced { 0. } else { dt };
        let at = self
            .requested
            .and_then(|id| nodes.iter().skip(1).position(|n| n.track_id == Some(id)))
            .map_or(0, |i| i + 1);
        let target = if at == 0 { None } else { self.requested };
        let body = bodies[at].rect;
        let stage = cam.stage;
        let changed = self.anchor != target;
        if changed || self.pose.is_none() {
            let old = self.pose;
            self.anchor = target;
            self.angle = if old.is_none() { 2.5 } else { 0.35 };
            // Arriving ships come from a retreating blue system at lower left.
            let start = old.unwrap_or(Pose {
                at: stage.lerp_inside(vec2(0.17, 0.68)),
                tangent: vec2(1., -0.36).normalized(),
                length: (stage.height() * 0.125).clamp(48., 104.),
                boost: 0.5,
                bank: 0.,
                behind: false,
            });
            let delta = body.center() - start.at;
            let direction = delta.normalized();
            let bend = if old.is_none() {
                vec2(stage.width() * 0.038, -stage.height() * 0.21)
            } else {
                let perp = vec2(-direction.y, direction.x);
                perp * if perp.y > 0. { -1. } else { 1. } * stage.height() * 0.135
            };
            let duration = if old.is_none() {
                ARRIVAL
            } else {
                1.45 + 0.79 * (delta.length() / stage.width().max(1.) * 2.).min(1.)
            };
            self.transfer = Some(Transfer {
                start,
                time: 0.,
                duration,
                bend,
                stage,
            });
        }
        if reduced {
            self.seconds = ARRIVAL;
            self.transfer = None;
            self.trail.clear();
        }
        self.seconds += dt;
        let period = if at == 0 { SUN_PERIOD } else { TRACK_PERIOD };
        self.angle = (self.angle - dt * TAU / period).rem_euclid(TAU);
        let mut next = orbit(body, self.angle, cam, at == 0);
        if let Some(leg) = self.transfer.as_mut() {
            leg.time += dt;
            let t = (leg.time / leg.duration).clamp(0., 1.);
            if t >= 1. {
                self.transfer = None;
            } else {
                let f = ease(t);
                let boost = (t * PI).sin().powi(2);
                let point = curve(leg, next, f, stage);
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

    pub fn draw(&self, p: &Painter, cam: Camera, behind: bool) {
        let Some(craft) = self.pose else { return };
        let t = (self.seconds / ARRIVAL).clamp(0., 1.);
        if !behind && t < 1. {
            // Use the actual destination and already projected planet positions.
            // The staging sky fades away before the first complete lap.
            departure(p, cam.stage, t);
        }
        if behind != craft.behind {
            return;
        }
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

fn departure(p: &Painter, stage: Rect, t: f32) {
    let opacity = 1. - ease((t - 0.14) / 0.74);
    let focus = stage.lerp_inside(vec2(0.59, 0.36));
    let boost = (t * PI).sin().powi(2);
    let mut p = p.clone();
    p.multiply_opacity(opacity);
    p.rect_filled(stage, 0, tint(C::from_rgb(5, 8, 23), 0.83));
    let extent = stage.size().length();
    for n in 0..225 {
        let k = n as f32;
        let dir = Vec2::angled(k * 2.3999631);
        let z = (k * 0.618034 + 0.1 * t + ease(t) * 0.93).fract();
        let r = z * z * extent;
        let a = focus + dir * r;
        let b = a + dir * (1.4 + boost * r * 0.14);
        p.line_segment(
            [a, b],
            Stroke::new(
                0.75 + (k * 0.113).fract() * 0.85,
                tint(C::from_rgb(179, 224, 255), z * 0.88),
            ),
        );
    }
    let f = ease(t / 0.53);
    let from = stage.lerp_inside(vec2(0.135 - 0.55 * f, 0.73 + 0.32 * f));
    let r = stage.height() * 0.054;
    for j in 1..=4 {
        let k = j as f32;
        let pt = |a: f32| {
            from + vec2(a.cos() + 0.18 * a.sin(), 0.48 * a.sin() - 0.21 * a.cos())
                * (1.6 + 1.23 * k)
                * r
        };
        p.add(Shape::line(
            (0..=80).map(|n| pt(TAU * n as f32 / 80.)).collect(),
            Stroke::new(1., tint(AQUA, 0.32)),
        ));
        p.circle_filled(
            pt(2.38 * k + t * 1.5 / k),
            r * (0.10 + k * 0.031),
            [AQUA, RED, C::LIGHT_BLUE, GOLD][j - 1],
        );
    }
    for j in (1..=20).rev() {
        p.circle_filled(from, r * (1. + 0.16 * j as f32), tint(AQUA, 0.03));
    }
    p.circle_filled(from, r, AQUA);
    p.circle_filled(from, r * 0.89, C::LIGHT_BLUE);
    p.circle_filled(from - vec2(r * 0.10, r * 0.12), r * 0.72, C::WHITE);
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
            if (200..875).contains(&step) {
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
        for _ in 0..210 {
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
