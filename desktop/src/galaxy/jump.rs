//! The flight through a black hole, ported from Sonexo's web return flight
//! (sr3m/sonexo src/features/share/orbit-flight.js and flight-sky.js, MIT).
//! The covers of the map you leave spiral into a black hole, a tunnel of
//! light carries the camera through it, the light folds into the destination
//! Sun and the new map appears with a flash at every cover. Playback is never
//! touched: the music keeps sounding throughout.
use super::*;
use egui::epaint::{CubicBezierShape, QuadraticBezierShape};

/// Seconds of the flight, as on the web ("return" route).
const DURATION: f32 = 4.1;
/// The destination settles over this long once it is revealed.
const SETTLE: f32 = 0.66;
/// The web marks arrival at 85 % of the flight.
const READY: f32 = 0.85;

fn span(t: f32, a: f32, b: f32) -> f32 {
    ((t - a) / (b - a)).clamp(0., 1.)
}
fn ease(t: f32, a: f32, b: f32) -> f32 {
    let u = span(t, a, b);
    u * u * (3. - 2. * u)
}
fn mix(a: f32, b: f32, u: f32) -> f32 {
    a + (b - a) * u
}
fn hex(rgb: u32) -> C {
    C::from_rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8)
}
/// Additive light: premultiplied color with zero alpha, like canvas "lighter".
fn light(color: C, alpha: f32) -> C {
    let a = alpha.clamp(0., 1.);
    C::from_rgba_premultiplied(
        (color.r() as f32 * a) as u8,
        (color.g() as f32 * a) as u8,
        (color.b() as f32 * a) as u8,
        0,
    )
}
/// Normal blending with an opacity.
fn over(color: C, alpha: f32) -> C {
    color.gamma_multiply(alpha.clamp(0., 1.))
}

#[derive(Clone, Copy)]
struct Star {
    angle: f32,
    depth: f32,
    weight: f32,
    blue: bool,
}

/// The same deterministic sky as the web (seeded linear congruential).
fn stars(count: usize) -> Vec<Star> {
    let mut seed: u32 = 59137;
    let mut random = move || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        seed as f32 / 4294967296.
    };
    (0..count)
        .map(|_| Star {
            angle: random() * TAU,
            depth: random(),
            weight: 0.35 + random().powi(2),
            blue: random() > 0.32,
        })
        .collect()
}

/// A drawing context in screen space with a local transform.
struct Pen<'a> {
    p: &'a Painter,
    origin: Pos2,
    rotation: f32,
    scale: Vec2,
    alpha: f32,
}
impl Pen<'_> {
    fn at(&self, x: f32, y: f32) -> Pos2 {
        let (s, c) = self.rotation.sin_cos();
        let (x, y) = (x * self.scale.x, y * self.scale.y);
        self.origin + vec2(x * c - y * s, x * s + y * c)
    }
    /// A radial light with the web's color stops (0, .17, .48, 1).
    fn glow(&self, x: f32, y: f32, r: f32, color: C, strength: f32) {
        let strength = strength * self.alpha;
        if r <= 0. || strength <= 0.003 {
            return;
        }
        let stops = [(0.0, 1.0), (0.17, 0.57), (0.48, 0.165), (1.0, 0.0)];
        let mut mesh = egui::Mesh::default();
        let segments = 40;
        let center = self.at(x, y);
        let first = mesh.vertices.len() as u32;
        mesh.colored_vertex(center, light(color, strength));
        for (ring, &(at, alpha)) in stops.iter().enumerate().skip(1) {
            for i in 0..segments {
                let th = i as f32 / segments as f32 * TAU;
                let pt = self.at(x + th.cos() * r * at, y + th.sin() * r * at);
                mesh.colored_vertex(pt, light(color, strength * alpha));
            }
            let base = first + 1 + ((ring - 1) * segments) as u32;
            for i in 0..segments as u32 {
                let j = (i + 1) % segments as u32;
                if ring == 1 {
                    mesh.add_triangle(first, base + i, base + j);
                } else {
                    let inner = base - segments as u32;
                    mesh.add_triangle(inner + i, base + i, base + j);
                    mesh.add_triangle(inner + i, base + j, inner + j);
                }
            }
        }
        self.p.add(mesh);
    }
    /// An elliptical arc stroke, additive.
    #[allow(clippy::too_many_arguments)]
    fn ring(&self, rx: f32, ry: f32, width: f32, color: C, alpha: f32, start: f32, end: f32) {
        let alpha = alpha * self.alpha;
        if alpha <= 0.004 || end <= start {
            return;
        }
        let n = (((end - start) / TAU) * 48.).ceil().max(4.) as usize;
        let points: Vec<Pos2> = (0..=n)
            .map(|i| {
                let th = start + (end - start) * i as f32 / n as f32;
                self.at(rx * th.cos(), ry * th.sin())
            })
            .collect();
        let w = (width
            * self
                .scale
                .x
                .abs()
                .min(self.scale.y.abs().max(self.scale.x.abs())))
        .max(0.6);
        self.p.add(egui::Shape::line(
            points,
            Stroke::new(w, light(color, alpha)),
        ));
    }
}

#[derive(Default)]
pub(super) struct Jump {
    seconds: Option<f32>,
    /// Covers of the map being left: node, rect.
    outgoing: Vec<(Node, Rect)>,
    origin: Option<Rect>,
    trip: Trip,
    sky: Vec<Star>,
}

/// Where the flight goes. Only the title differs.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Trip {
    /// To a song or album picked in search.
    #[default]
    Song,
    /// Back to My Orbit from a shared orbit.
    Home,
    /// Into My Orbit.
    Enter,
    /// Out of My Orbit.
    Leave,
}

// The painters keep the web helpers' parameter lists.
#[allow(clippy::too_many_arguments)]
impl Jump {
    /// `trip` names where the ship is going.
    pub(super) fn start(&mut self, outgoing: Vec<(Node, Rect)>, origin: Option<Rect>, trip: Trip) {
        if self.sky.is_empty() {
            self.sky = stars(420);
        }
        self.outgoing = outgoing;
        self.origin = origin;
        self.trip = trip;
        self.seconds = Some(0.);
    }

    pub(super) fn active(&self) -> bool {
        self.seconds.is_some()
    }

    pub(super) fn step(&mut self, dt: f32) {
        if let Some(s) = &mut self.seconds {
            *s += dt.max(0.);
            if *s >= DURATION * READY + SETTLE {
                self.finish();
            }
        }
    }

    pub(super) fn finish(&mut self) {
        self.seconds = None;
        self.outgoing.clear();
    }

    /// The new map stays hidden until the overlay starts to reveal it.
    pub(super) fn hide_planets(&self) -> bool {
        self.seconds.is_some_and(|s| s / DURATION < 0.745)
    }

    fn field(
        &self,
        pen: &Pen,
        size: f32,
        reach: f32,
        w: f32,
        h: f32,
        travel: f32,
        warp: f32,
        twist: f32,
    ) {
        let (cx, cy) = (pen.origin.x, pen.origin.y);
        let far = (cx.max(w - cx)).hypot(cy.max(h - cy)) / (1. - warp * 0.42) + 3.;
        for star in &self.sky {
            let z = (star.depth + travel + 1.).rem_euclid(1.);
            let r = z * z * reach;
            if r > far {
                continue;
            }
            let arc = twist / (1. + 8. * (r / size).powi(2));
            let a = star.angle + arc;
            let lens = warp * size * 0.085 * (-r / size * 3.).exp();
            let (dy, dx) = a.sin_cos();
            let end = r + lens;
            let tail = (1. - warp * 0.42) * r + lens;
            let bend = arc * 0.72 * warp;
            let alpha = pen.alpha * ((0.24 + z) * star.weight * (z * 9.).min(1.)).min(1.);
            let color = if star.blue {
                hex(0xb7d7ff)
            } else {
                hex(0xffe4c7)
            };
            let d = star.weight * (0.55 + z);
            if warp < 0.025 {
                pen.p.rect_filled(
                    Rect::from_min_size(pen.at(dx * r, dy * r), vec2(d, d)),
                    0.,
                    over(color, alpha),
                );
                continue;
            }
            let a0 = pen.at(dx * end, dy * end);
            let a1 = pen.at(
                dx * (tail + end) / 2. - dy * end * bend * 0.28,
                dy * (tail + end) / 2. + dx * end * bend * 0.28,
            );
            let (sb, cb) = (a + bend).sin_cos();
            let a2 = pen.at(cb * tail, sb * tail);
            pen.p.add(QuadraticBezierShape::from_points_stroke(
                [a0, a1, a2],
                false,
                C::TRANSPARENT,
                Stroke::new(d, over(color, alpha)),
            ));
        }
    }

    fn black_hole(
        &self,
        p: &Painter,
        x: f32,
        y: f32,
        r: f32,
        time: f32,
        alpha: f32,
        sun: Option<(f32, f32, f32, f32)>,
    ) {
        if r < 0.4 || alpha <= 0.003 {
            return;
        }
        let rotation = -0.28 + 0.06 * (time * 2.).sin();
        let disk = Pen {
            p,
            origin: pos2(x, y),
            rotation,
            scale: vec2(r, r),
            alpha,
        };
        let flat = Pen {
            scale: vec2(r, r * 0.39),
            ..disk
        };
        flat.glow(0., 0., 4.8, hex(0xda4112), 0.75);
        disk.glow(0., 0., 2.3, hex(0xff5823), 0.43);
        // Doppler asymmetry and thin filaments in the bent far side.
        for i in 0..66 {
            let k = i as f32 / 66.;
            let f = (1. - k).powi(2) * (0.64 + 0.36 * (i as f32 * 21. + time * 3.).sin());
            let rx = 1.05 + k * 2.36;
            let ry = 1.02 + k * 0.83;
            let head = PI + (i as f32 * 2.39 + time * 1.6 / rx).rem_euclid(PI);
            disk.ring(rx, ry, 0.043, hex(0xfe6020), f * 0.36, PI, TAU);
            disk.ring(
                rx,
                ry,
                0.036,
                hex(0xffbb62),
                f * 0.56,
                head,
                (head + 0.71).min(TAU),
            );
            disk.ring(
                1.02 + k * 0.86,
                1.02 + k * 0.22,
                0.023,
                hex(0xfa4f20),
                f * 0.42,
                0.,
                PI,
            );
        }
        // The Sun you return to shows through the lens, then fades.
        if let Some((dx, dy, radius, a)) = sun {
            let lens = Pen {
                scale: vec2(1., 1.),
                rotation: 0.,
                alpha: alpha * a,
                ..disk
            };
            lens.glow(dx, dy, radius * 2.4, hex(0xff9e55), 0.8);
            lens.glow(dx, dy, radius * 1.1, hex(0xffd9a0), 0.9);
        }
        // The shadow.
        p.circle_filled(pos2(x, y), r * 1.01, over(hex(0x020106), alpha));
        disk.ring(1., 1., 0.046, hex(0xff741c), 0.8, 0., TAU);
        disk.ring(1., 1., 0.014, hex(0xfff6c5), 1., 0., TAU);
        let edge = Pen {
            scale: vec2(r, r * 0.145),
            ..disk
        };
        for i in 0..96 {
            let k = i as f32 / 96.;
            let rad = 1.02 + 3.1 * k;
            let bright = (1. - k).powi(2) * (0.72 + 0.27 * (49. * k + time * 3.).cos());
            let drift = 0.023 * (i as f32 * 2.31 + time * 2.).sin();
            let a = i as f32 * 4.3 - time * 4. / rad.powf(1.5);
            let color = if k < 0.16 {
                hex(0xffcd82)
            } else if k < 0.43 {
                hex(0xff6e29)
            } else {
                hex(0xff4816)
            };
            edge.ring(rad, rad + drift, 0.069, color, bright * 0.37, 0., PI);
            edge.ring(
                rad,
                rad + drift,
                0.048,
                hex(0xffcc8a),
                bright * 0.19,
                PI * 0.55,
                PI,
            );
            // The shadow occludes the far half of the equatorial disk.
            let phase = (a + 8. * PI).rem_euclid(TAU);
            if phase < PI {
                edge.ring(
                    rad,
                    rad,
                    0.042,
                    color,
                    bright * 0.63,
                    phase,
                    PI.min(phase + 1.52),
                );
            }
        }
        edge.glow(-1.32, 0.42, 1.72, hex(0xffb04b), 0.86);
        edge.glow(-1.45, 0.22, 0.95, hex(0xfff4de), 0.77);
    }

    /// Continuous logarithmic arcs through the exit of the hole.
    fn passage(&self, p: &Painter, x: f32, y: f32, u: f32, size: f32, reach: f32, alpha: f32) {
        let power = (PI * u).sin().powi(2);
        if power < 0.001 {
            return;
        }
        let warm = ((u - 0.3) / 0.48).clamp(0., 1.);
        let pen = Pen {
            p,
            origin: pos2(x, y),
            rotation: 0.,
            scale: vec2(1., 1.),
            alpha,
        };
        pen.glow(
            0.,
            0.,
            size * 0.98,
            hex(0x294cad),
            power * (0.58 - 0.33 * warm),
        );
        pen.glow(
            0.,
            0.,
            size * 0.42,
            hex(0x78beff),
            power * (0.66 - 0.46 * warm),
        );
        pen.glow(0., 0., size * 0.29, hex(0xffab68), warm * power * 0.66);
        for star in self.sky.iter().take(156) {
            let z = (star.depth + u * 0.77).rem_euclid(1.);
            let strength = star.weight * (z * PI).sin();
            if strength < 0.06 {
                continue;
            }
            let lightness = (strength * 3.2).floor().min(3.);
            let r = size * 0.038 + reach * 0.73 * z * z;
            let a = star.angle + u * 0.87 - 1.04 * (r / size).ln();
            let sweep = (0.21 + 0.26 * power) * (1.15 - 0.64 * z);
            let end = r * (1. + sweep);
            let b = a - 1.04 * (1. + sweep).ln();
            let (x0, y0) = (r * a.cos(), r * a.sin());
            let (x1, y1) = (end * b.cos(), end * b.sin());
            let d = sweep / 3.;
            let e = d / (1. + sweep);
            let points = [
                pen.at(x0, y0),
                pen.at(x0 + d * (x0 + 1.04 * y0), y0 + d * (y0 - 1.04 * x0)),
                pen.at(x1 - e * (x1 + 1.04 * y1), y1 - e * (y1 - 1.04 * x1)),
                pen.at(x1, y1),
            ];
            let color = if star.blue {
                hex(0x91c8ff)
            } else {
                hex(0xffba85)
            };
            let width = 0.62 + lightness * 0.31;
            let a = alpha * power * (0.14 + 0.16 * lightness);
            p.add(CubicBezierShape::from_points_stroke(
                points,
                false,
                C::TRANSPARENT,
                Stroke::new(width, light(color, a)),
            ));
            p.add(CubicBezierShape::from_points_stroke(
                points,
                false,
                C::TRANSPARENT,
                Stroke::new(width * 4.5, light(color, a * 0.14)),
            ));
        }
    }

    /// Paint the flight over the map. `target` is the destination center
    /// cover and `points` the destination's other covers. `cover` paints a
    /// cover image. Returns true when Skip was pressed.
    pub(super) fn draw(
        &self,
        ui: &egui::Ui,
        stage: Rect,
        canvas: Rect,
        target: Option<Rect>,
        points: &[Rect],
        en: bool,
        cover: &dyn Fn(&Painter, Rect, &Node),
    ) -> bool {
        let Some(seconds) = self.seconds else {
            return false;
        };
        // The backdrop and streaks cover the whole window, behind the player
        // too. The hole stays centered on the map above it.
        let p = ui.painter_at(canvas);
        let t = (seconds / DURATION).min(1.);
        let (w, h) = (stage.width(), stage.height());
        let size = w.min(h);
        let reach = canvas.width().hypot(canvas.height());
        let local = |x: f32, y: f32| stage.min + vec2(x, y);
        let origin = self.origin.unwrap_or(Rect::from_center_size(
            stage.center(),
            Vec2::splat(size * 0.14),
        ));
        let ox = origin.center().x - stage.min.x;
        let oy = origin.center().y - stage.min.y;
        let settled = ease(seconds - DURATION * READY, 0., SETTLE);
        let reveal = ease(t, 0.745, 0.84);
        // Everything drawn by the flight fades as the new map is revealed.
        let veil = 1. - reveal;
        if t < 0.60 {
            // Inward: the map's covers spiral into the hole.
            let align = ease(t, 0.04, 0.33);
            let pull = ease(t, 0.02, 0.48);
            let cross = ease(t, 0.42, 0.59);
            let sun = (size * 0.16).min(origin.width() / 2.);
            let dx = -sun * 1.18 * (1. - align);
            let dy = sun * 0.42 * (1. - align);
            let x = mix(ox.clamp(0.25 * w, 0.75 * w), w / 2., ease(t, 0.18, 0.53)) - dx;
            let y = mix(oy.clamp(0.25 * h, 0.75 * h), h / 2., ease(t, 0.18, 0.53)) - dy;
            p.rect_filled(canvas, 0., over(hex(0x03030c), ease(t, 0.31, 0.52)));
            let hole = local(x, y);
            for (i, (node, rect)) in self.outgoing.iter().enumerate() {
                let f = span(
                    t,
                    0.055 + 0.014 * (i % 6) as f32,
                    0.36 + 0.017 * (i % 7) as f32,
                );
                let a = 4.7 * f * f;
                let d = rect.center() - hole;
                let shrink = 1. - f * f;
                let (s, c) = a.sin_cos();
                let at = hole + vec2(d.x * c - d.y * s, d.y * c + d.x * s) * shrink;
                let k = 1. - 0.98 * f.powi(3);
                if k > 0.02 {
                    cover(&p, Rect::from_center_size(at, rect.size() * k), node);
                }
            }
            let pen = Pen {
                p: &p,
                origin: hole,
                rotation: 0.,
                scale: vec2(1., 1.),
                alpha: pull * (1. - cross),
            };
            self.field(
                &pen,
                size,
                reach,
                canvas.right(),
                canvas.bottom(),
                -0.6 * pull,
                0.56 * pull,
                2.75 * pull,
            );
            // The whole hole and its disk stay inside the stage: it swells a
            // little while the ship crosses instead of filling the screen.
            let radius = size * (0.105 * ease(t, 0.015, 0.26) + 0.035 * pull) * (1. + 0.22 * cross);
            self.black_hole(
                &p,
                hole.x,
                hole.y,
                radius,
                seconds * 4. / DURATION * 4.,
                1. - ease(t, 0.485, 0.59),
                Some((
                    dx,
                    dy,
                    sun * (1. - 0.72 * ease(t, 0.09, 0.43)),
                    ease(t, 0., 0.048) * (1. - ease(t, 0.40, 0.50)),
                )),
            );
        } else {
            p.rect_filled(canvas, 0., over(hex(0x050612), veil));
        }
        let target_center = target.map(|r| r.center());
        if t > 0.425 && t < 0.84 {
            // Through the hole: same center, phase and velocity.
            let u = span(t, 0.425, 0.825);
            let exit = ease(t, 0.60, 0.795);
            let goal = target_center.unwrap_or(stage.center());
            let at = local(w / 2., h / 2.).lerp(goal, exit);
            self.passage(&p, at.x, at.y, u, size, reach, veil);
            if let Some(target) = target {
                // The inverted arc folds into the destination.
                let glow = ease(t, 0.60, 0.717);
                let pen = Pen {
                    p: &p,
                    origin: at,
                    rotation: 0.,
                    scale: vec2(1., 1.),
                    alpha: veil,
                };
                pen.glow(0., 0., size * 0.61, hex(0xff9e55), glow * 0.70);
                let r = target.width() / 2. * (0.51 + 0.49 * exit);
                pen.glow(0., 0., r * 1.6, hex(0xffcf8a), glow * 0.8);
                p.circle_stroke(
                    at,
                    r + size * 0.078 * (1. - exit).powf(1.8),
                    Stroke::new(
                        2.0_f32,
                        light(hex(0xfff1d6), glow * veil * 0.62 * (1. - exit)),
                    ),
                );
            }
        }
        if t >= 0.70 {
            if let Some(center) = target_center {
                for (i, rect) in points.iter().take(48).enumerate() {
                    let appear = ease(t, 0.70 + (i % 6) as f32 * 0.009, 0.845);
                    if appear <= 0. {
                        continue;
                    }
                    let bend = 0.93 * (1. - appear);
                    let d = rect.center() - center;
                    let (s, c) = bend.sin_cos();
                    let at = center + vec2(d.x * c - d.y * s, d.y * c + d.x * s) * appear;
                    let r = (rect.width() / 2. * 0.98).min(44.) * (1. + settled * 0.4);
                    let pen = Pen {
                        p: &p,
                        origin: at,
                        rotation: 0.,
                        scale: vec2(1., 1.),
                        alpha: appear * (1. - settled),
                    };
                    let tint = [hex(0x79beff), hex(0xffb68c), hex(0xd39bff)][i % 3];
                    pen.glow(0., 0., r * 1.35, tint, 1.);
                    pen.glow(0., 0., r * 0.5, hex(0xfff6e8), 1.);
                }
            }
        }
        // Title and Skip, as in the web dialog.
        let title = ease(t, 0., 0.08) * (1. - ease(t, 0.52, 0.69));
        if title > 0.01 {
            let at = pos2(stage.center().x, stage.top() + stage.height() * 0.16);
            p.text(
                at - vec2(0., 16.),
                egui::Align2::CENTER_CENTER,
                "SONEXO",
                egui::FontId::proportional(11.),
                over(C::from_gray(200), title),
            );
            let name = match (self.trip, en) {
                (Trip::Home, false) => "Regresando a Mi Órbita",
                (Trip::Home, true) => "Returning to My Orbit",
                (Trip::Enter, false) => "Entrando en Mi Órbita",
                (Trip::Enter, true) => "Entering My Orbit",
                (Trip::Leave, false) => "Saliendo de Mi Órbita",
                (Trip::Leave, true) => "Leaving My Orbit",
                (Trip::Song, false) => "Viajando a otra canción",
                (Trip::Song, true) => "Traveling to another song",
            };
            p.text(
                at + vec2(0., 6.),
                egui::Align2::CENTER_CENTER,
                name,
                egui::FontId::proportional(20.),
                over(C::WHITE, title),
            );
        }
        let fade = 1. - ease(seconds - DURATION * READY, 0., 0.2);
        let skip = Rect::from_center_size(
            pos2(stage.right() - 70., stage.bottom() - 44.),
            vec2(104., 38.),
        );
        let response = ui.interact(skip, ui.id().with("flight-skip"), egui::Sense::click());
        p.rect(
            skip,
            19.,
            over(hex(0x201f22), 0.92 * fade),
            Stroke::new(1.0_f32, over(hex(0x323339), fade)),
            egui::StrokeKind::Inside,
        );
        p.text(
            skip.center(),
            egui::Align2::CENTER_CENTER,
            if en { "Skip  ›" } else { "Omitir  ›" },
            egui::FontId::proportional(14.),
            over(C::from_rgb(226, 226, 231), fade),
        );
        response.clicked()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_flight_hides_the_new_map_then_reveals_it_and_ends() {
        let mut jump = Jump::default();
        assert!(!jump.active());
        jump.start(vec![], None, Trip::Song);
        assert!(jump.hide_planets());
        jump.step(DURATION * 0.76);
        assert!(!jump.hide_planets() && jump.active());
        jump.step(DURATION);
        assert!(!jump.active());
    }

    #[test]
    fn the_sky_matches_the_web_seed() {
        let sky = stars(3);
        // First draw of the web's LCG with seed 59137.
        let first = (59137u32.wrapping_mul(1664525).wrapping_add(1013904223)) as f32 / 4294967296.;
        assert!((sky[0].angle - first * TAU).abs() < 1e-5);
        assert!(sky.iter().all(|s| (0.35..=1.35).contains(&s.weight)));
    }

    #[test]
    fn ease_and_span_match_the_web_helpers() {
        assert_eq!(span(0.5, 0., 1.), 0.5);
        assert_eq!(ease(0.5, 0., 1.), 0.5);
        assert_eq!(ease(-1., 0., 1.), 0.);
        assert_eq!(ease(2., 0., 1.), 1.);
    }
}
