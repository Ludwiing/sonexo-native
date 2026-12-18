//! Jump to a searched song. The ship leaves the current map, falls into a
//! black hole, comes out in the new song's orbit, circles the planet and
//! lands on it. Playback is never touched: the music keeps sounding.
use super::*;
use transit::{ease, horizon};

/// Seconds of the whole jump.
pub(super) const LENGTH: f32 = 3.7;
/// The new map stays hidden until the ship is through the hole.
const REVEAL: f32 = 1.6;

#[derive(Default)]
pub(super) struct Jump {
    seconds: Option<f32>,
}

fn bezier(a: Pos2, b: Pos2, c: Pos2, t: f32) -> Pos2 {
    let u = 1. - t;
    pos2(
        u * u * a.x + 2. * u * t * b.x + t * t * c.x,
        u * u * a.y + 2. * u * t * b.y + t * t * c.y,
    )
}

impl Jump {
    pub(super) fn start(&mut self) {
        self.seconds = Some(0.);
    }

    pub(super) fn active(&self) -> bool {
        self.seconds.is_some()
    }

    pub(super) fn step(&mut self, dt: f32) {
        if let Some(t) = &mut self.seconds {
            *t += dt.max(0.);
            if *t >= LENGTH {
                self.seconds = None;
            }
        }
    }

    pub(super) fn hide_planets(&self) -> bool {
        self.seconds.is_some_and(|t| t < REVEAL)
    }

    /// The new map grows out of the black hole.
    pub(super) fn approach(&self, cam: &mut Camera) {
        let Some(t) = self.seconds else { return };
        let f = ease((t - REVEAL) / 1.15);
        cam.origin = horizon(cam.stage).lerp(cam.origin, f);
        cam.zoom *= 0.05 + 0.95 * f;
    }

    pub(super) fn draw(&self, p: &Painter, stage: Rect, target: Option<Rect>, neon: bool) {
        let Some(t) = self.seconds else { return };
        let hole = horizon(stage);
        let start = stage.center();
        let unit = stage.height().min(stage.width()) * 0.07;
        // Star streaks rush toward the hole while the ship falls in.
        transit::warp(p, stage, t);
        // The hole opens, swallows the ship and closes with a flash.
        let open = ease(t / 0.7) * (1. - ease((t - 1.55) / 0.5));
        if open > 0.01 {
            black_hole(p, hole, unit * (0.6 + 0.6 * open), open, t, neon);
        }
        let flash = (1. - ((t - 1.75) / 0.35).abs()).clamp(0., 1.);
        if flash > 0. {
            p.circle_filled(
                hole,
                unit * 2.2 * flash,
                C::from_white_alpha((90. * flash) as u8),
            );
        }
        let ship = |at: Pos2, heading: Vec2, size: f32| {
            if size > 1. {
                ship::draw(p, at, heading, size, 0., 1., t);
            }
        };
        let length = (unit * 0.55).clamp(14., 34.);
        if t < 1.45 {
            // Leave the old planet and curve into the hole, accelerating.
            let k = ease(t / 1.0).powf(1.4);
            let bend = start + vec2(-unit * 2.5, -unit * 2.6);
            let at = if t < 1.0 {
                bezier(start, bend, hole, k)
            } else {
                // A final spiral around the event horizon.
                let s = (t - 1.0) / 0.45;
                let r = unit * 1.1 * (1. - s);
                hole + Vec2::angled(s * 7.5 + 2.2) * r
            };
            let ahead = if t < 1.0 {
                bezier(start, bend, hole, (k + 0.02).min(1.)) - at
            } else {
                Vec2::angled((t - 1.0) / 0.45 * 7.5 + 2.2 + PI / 2.)
            };
            let shrink = if t < 1.0 { 1. } else { 1. - (t - 1.0) / 0.45 };
            ship(at, ahead.normalized(), length * shrink);
            return;
        }
        let Some(target) = target else { return };
        let center = target.center();
        let radius = target.width() * 0.5 + length * 1.3;
        if (2.0..3.05).contains(&t) {
            // Out of the hole and into a turn around the new planet.
            let s = (t - 2.0) / 1.05;
            let angle = -1.9 + s * 4.6;
            let around = center + Vec2::angled(angle) * radius;
            let from = hole.lerp(around, ease(s * 2.2));
            let heading = Vec2::angled(angle + PI / 2.);
            ship(from, heading, length * ease(s * 3.));
        } else if t >= 3.05 {
            // Spiral down and land on the planet.
            let s = ((t - 3.05) / (LENGTH - 3.05)).clamp(0., 1.);
            let angle = -1.9 + 4.6 + s * 3.;
            let at = center + Vec2::angled(angle) * radius * (1. - ease(s));
            ship(at, Vec2::angled(angle + PI / 2.), length * (1. - s * 0.8));
            if s > 0.6 {
                let glow = (s - 0.6) / 0.4;
                p.circle_stroke(
                    center,
                    target.width() * (0.5 + 0.25 * glow),
                    Stroke::new(3.0_f32, C::from_white_alpha((150. * (1. - glow)) as u8)),
                );
            }
        }
    }
}

/// A dark core, a bright photon ring and a tilted accretion disk whose
/// brightness rotates around it.
fn black_hole(p: &Painter, at: Pos2, radius: f32, alpha: f32, time: f32, neon: bool) {
    let warm = if neon {
        C::from_rgb(68, 228, 213)
    } else {
        C::from_rgb(255, 150, 90)
    };
    // A faint halo: the hole itself must read as darkness, not a star.
    for (k, r) in [(0.035, 3.0), (0.05, 2.2)] {
        p.circle_filled(at, radius * r, warm.gamma_multiply(alpha * (k)));
    }
    // Light from the far side of the disk bends over the top of the hole.
    let lens: Vec<Pos2> = (0..=40)
        .map(|i| {
            let th = PI + i as f32 / 40. * PI;
            at + vec2(th.cos() * radius * 1.32, th.sin() * radius * 1.18)
        })
        .collect();
    p.add(egui::Shape::line(
        lens,
        Stroke::new(3.0_f32, warm.gamma_multiply(alpha * (0.55))),
    ));
    // Accretion disk: an ellipse drawn in short segments.
    let segments = 72;
    for ring in 0..3 {
        let rx = radius * (1.55 + ring as f32 * 0.32);
        let ry = rx * 0.2;
        let points: Vec<Pos2> = (0..=segments)
            .map(|i| {
                let th = i as f32 / segments as f32 * TAU;
                let (s, c) = (-0.32_f32).sin_cos();
                let (x, y) = (th.cos() * rx, th.sin() * ry);
                at + vec2(x * c - y * s, x * s + y * c)
            })
            .collect();
        for i in 0..segments {
            let th = i as f32 / segments as f32 * TAU;
            let bright = 0.35 + 0.65 * (0.5 + 0.5 * (th - time * (3.2 - ring as f32 * 0.7)).cos());
            let color = warm.gamma_multiply(alpha * bright * (0.9 - ring as f32 * 0.25));
            p.line_segment(
                [points[i], points[i + 1]],
                Stroke::new(2.6 - ring as f32 * 0.6, color),
            );
        }
    }
    // Event horizon and photon ring.
    p.circle_filled(at, radius, C::BLACK.gamma_multiply(alpha));
    p.circle_stroke(
        at,
        radius * 1.08,
        Stroke::new(
            2.0_f32,
            C::from_rgb(255, 244, 228).gamma_multiply(alpha * 0.9),
        ),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_jump_hides_the_map_then_reveals_it_and_ends() {
        let mut jump = Jump::default();
        assert!(!jump.active());
        jump.start();
        assert!(jump.hide_planets());
        jump.step(REVEAL + 0.01);
        assert!(!jump.hide_planets() && jump.active());
        jump.step(LENGTH);
        assert!(!jump.active());
    }

    #[test]
    fn the_new_map_grows_out_of_the_hole() {
        let stage = Rect::from_min_size(Pos2::ZERO, vec2(1200., 800.));
        let mut jump = Jump::default();
        jump.start();
        let mut cam = Galaxy::default().camera(stage);
        let (origin, zoom) = (cam.origin, cam.zoom);
        jump.approach(&mut cam);
        assert!(cam.origin.distance(horizon(stage)) < 1. && cam.zoom < zoom * 0.1);
        jump.step(LENGTH - 0.01);
        let mut cam = Galaxy::default().camera(stage);
        jump.approach(&mut cam);
        assert!(cam.origin.distance(origin) < 1. && (cam.zoom - zoom).abs() < 0.01);
    }
}
