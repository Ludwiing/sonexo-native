//! Transition between two real maps. The ship, the projected destination
//! and the exposure of the star field run on the same pausable flight clock.
use super::*;

pub(super) const ARRIVAL: f32 = 4.1;

pub(super) fn ease(t: f32) -> f32 {
    let x = t.clamp(0., 1.);
    x * x * (3. - 2. * x)
}

pub(super) fn horizon(stage: Rect) -> Pos2 {
    stage.lerp_inside(vec2(0.665, 0.345))
}

// Use the same camera for the planets, orbit guides and hit targets.
pub(super) fn approach(cam: &mut Camera, time: f32) {
    let f = ease((time - 1.92) / 2.05);
    cam.origin = horizon(cam.stage).lerp(cam.origin, f);
    cam.zoom *= 0.045 + 0.955 * f;
}

#[derive(Default)]
pub(super) struct Home {
    stage: Option<Rect>,
    sun: bool,
    time: f32,
    objects: Vec<(Node, Body)>,
}

impl Home {
    // Keep only the last small, visible group. No screenshots, account
    // information, network requests or GPU read-backs are needed.
    pub(super) fn remember(&mut self, cam: Camera, nodes: &[Node], bodies: &[Body], orbit: bool) {
        self.stage = Some(cam.stage);
        self.time = cam.phase;
        self.sun = orbit;
        let mut count = 0;
        for (i, (n, b)) in nodes.iter().zip(bodies).enumerate() {
            if i != 0 && (!b.primary || !b.rect.intersects(cam.stage) || b.opacity < 0.03) {
                continue;
            }
            if let Some((old, body)) = self.objects.get_mut(count) {
                *body = *b;
                if old.track_id != n.track_id
                    || old.title != n.title
                    || old.release != n.release
                    || old.subtitle != n.subtitle
                {
                    *old = n.clone();
                }
                old.texture = n.texture;
            } else {
                self.objects.push((n.clone(), *b));
            }
            count += 1;
            if count == 25 {
                break;
            }
        }
        self.objects.truncate(count);
    }

    fn source(&self, stage: Rect) -> Rect {
        self.objects
            .first()
            .map(|(_, b)| b.rect)
            .filter(|r| stage.shrink(32.).contains(r.center()))
            .unwrap_or_else(|| {
                Rect::from_center_size(stage.center(), Vec2::splat(stage.height() * 0.136))
            })
    }

    pub(super) fn port(&self, stage: Rect, time: f32) -> Rect {
        let old = self.stage.unwrap_or(stage);
        let base = self.source(old);
        let c = stage.center()
            + (base.center() - old.center()) * stage.size() / old.size().max(Vec2::splat(1.));
        let exit = ease((time - 0.30) / 1.32);
        let center = c.lerp(stage.lerp_inside(vec2(-0.09, 0.85)), exit * exit);
        Rect::from_center_size(center, base.size() * (1. - 0.94 * exit))
    }

    pub(super) fn draw(&self, p: &Painter, stage: Rect, time: f32) {
        if time >= 1.60 {
            return;
        }
        let mut p = p.clone();
        p.multiply_opacity(1. - ease((time - 0.85) / 0.75));
        let base = self.source(self.stage.unwrap_or(stage));
        let sun = self.port(stage, time);
        let scale = sun.width() / base.width().max(1.);
        let project = |pt| sun.center() + (pt - base.center()) * scale;
        for (_, b) in self.objects.iter().skip(1) {
            // The lines of My Orbit, as the live map draws them: each song's
            // gold arm and the moon rings.
            if let Some(track) = b.ring.or(b.track) {
                if let Some(arm) = painting::arm(b) {
                    let points = arm.into_iter().map(project).collect();
                    p.add(Shape::line(points, Stroke::new(1.1_f32, tint(GOLD, 0.31))));
                } else if track.moon && track.leader {
                    let points = (0..=48)
                        .map(|i| project(track.point(i as f32 * TAU / 48.).at))
                        .collect();
                    p.add(Shape::line(
                        points,
                        Stroke::new(1.2_f32, C::from_rgba_unmultiplied(167, 216, 255, 98)),
                    ));
                }
            } else {
                let to = project(b.rect.center());
                let points = (0..=30)
                    .map(|i| follow::arc_point(sun.center(), to, i as f32 / 30., 0.25))
                    .collect();
                p.add(Shape::line(points, Stroke::new(1.6_f32, tint(AQUA, 0.6))));
            }
        }
        for (i, (node, b)) in self.objects.iter().enumerate() {
            if self.sun && i == 0 {
                continue;
            }
            let rect = Rect::from_center_size(project(b.rect.center()), b.rect.size() * scale);
            if rect.width() < 2. || !stage.intersects(rect) {
                continue;
            }
            // Artwork may have been evicted while loading the invitation.
            if node
                .texture
                .is_some_and(|id| p.ctx().tex_manager().read().meta(id).is_none())
            {
                continue;
            }
            let rounding = (rect.width() * 0.5).round() as u8;
            art::draw_cover(&p, rect, node, rounding);
            p.rect_stroke(
                rect,
                rounding,
                Stroke::new(1.0_f32, tint(C::WHITE, 0.33)),
                StrokeKind::Inside,
            );
        }
        if self.sun || self.objects.is_empty() {
            super::sun::draw(&p, sun, self.time + time);
        }
    }
}

// All rays are indexed analytically, rather than spawned once per rendered
// frame. Their lengths track the shutter interval during the speed ramp.
pub(super) fn warp(p: &Painter, stage: Rect, time: f32) {
    let envelope = ease((time - 0.54) / 0.95) * (1. - ease((time - 2.01) / 1.10));
    if envelope <= 0. {
        return;
    }
    let speed = ease((time - 0.80) / 0.72) * (1. - ease((time - 1.91) / 0.72));
    let center = horizon(stage);
    let span = stage.size().length() * 0.81;
    let mut mesh = Mesh::default();
    let cyan = C::from_rgb(80, 211, 255);
    let iris = C::from_rgb(152, 129, 255);
    let gain = speed * envelope;
    halo(&mut mesh, center, stage.size() * 0.76, iris, gain * 0.18);
    halo(
        &mut mesh,
        center,
        Vec2::splat(span * 0.32),
        cyan,
        gain * 0.21,
    );
    halo(
        &mut mesh,
        center,
        vec2(span * 0.22, span * 0.014),
        cyan,
        gain * 0.50,
    );
    halo(
        &mut mesh,
        center,
        Vec2::splat(span * 0.049),
        C::WHITE,
        gain * 0.90,
    );
    let integral = |t: f32| {
        let x = (t / 0.72).clamp(0., 1.);
        0.72 * x.powi(3) * (1. - 0.5 * x) + (t - 0.72).max(0.)
    };
    let distance = 0.078 * time + 0.91 * (integral(time - 0.80) - integral(time - 1.91));
    for n in 0..650 {
        let k = n as f32;
        let lane = (k * 0.37123).fract();
        let z = (k * 0.7548777 + distance * (0.85 + 0.34 * lane)).fract();
        let axis = Vec2::angled(k * 2.3999631);
        let col = match n % 7 {
            0 | 1 => iris,
            2 | 3 => cyan,
            4 => C::from_rgb(255, 211, 167),
            _ => C::WHITE,
        };
        let radius = span * (0.016 + 0.995 * z * z * z);
        let head = center + axis * radius;
        let len = 1.2 + speed * (radius * 0.48 + span * 0.014) * (0.45 + lane);
        let a = envelope * (0.45 + 0.55 * lane) * ease(z / 0.39) * (1. - ease((z - 0.91) / 0.09));
        let tail = head - axis * len;
        for (w, light) in [(3.2, 0.18), (0.83, 0.97)] {
            let side = axis.rot90() * (w * (0.52 + z + lane * 0.62));
            let i = mesh.vertices.len() as u32;
            mesh.colored_vertex(head, tint(col, light * a));
            mesh.colored_vertex(head + side, C::TRANSPARENT);
            mesh.colored_vertex(tail, C::TRANSPARENT);
            mesh.colored_vertex(head - side, C::TRANSPARENT);
            mesh.add_triangle(i, i + 1, i + 2);
            mesh.add_triangle(i, i + 2, i + 3);
        }
    }
    p.add(mesh);
}
