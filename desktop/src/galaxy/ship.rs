//! Sonexo courier. Local units span 100 from the engine lip to the nose.
//! Its bank changes the projected fin spans and the angle of the hatch.
use eframe::egui::{vec2, Color32 as C, Mesh, Painter, Pos2, Vec2};

type Ramp = [C; 4];
const fn rgb(c: u32) -> C {
    C::from_rgb((c >> 16) as u8, (c >> 8) as u8, c as u8)
}
const PEARL: Ramp = [rgb(0x54709b), rgb(0x86b0d2), rgb(0xd4e9fa), C::WHITE];
const CORAL: Ramp = [rgb(0x902049), rgb(0xec224d), rgb(0xff553d), rgb(0xffbe99)];
const STEEL: Ramp = [rgb(0x122243), rgb(0x374c6f), rgb(0x688dad), rgb(0xadccdf)];
const BLUE: Ramp = [rgb(0x104778), rgb(0x1679ae), rgb(0x2fe4ff), rgb(0xcaffff)];

struct Hull {
    mesh: Mesh,
    origin: Pos2,
    axis: Vec2,
    side: Vec2,
    key: f32,
    tilt: f32,
    feather: f32,
}

impl Hull {
    fn put(&mut self, x: f32, y: f32, color: C) {
        self.mesh
            .colored_vertex(self.origin + self.axis * x + self.side * y, color);
    }

    // Sample the visible semicircle of each turned station. A fixed light
    // above the map sweeps the highlight as the craft changes course.
    fn shell(&mut self, stations: &[(f32, f32)], ramp: Ramp) {
        const RINGS: [(f32, f32); 9] = [
            (-1., 0.),
            (-0.92, 0.39),
            (-0.71, 0.71),
            (-0.38, 0.92),
            (0., 1.),
            (0.38, 0.92),
            (0.71, 0.71),
            (0.92, 0.39),
            (1., 0.),
        ];
        let tones = RINGS.map(|(y, z)| {
            let l = (0.12 + z * 0.74 + self.key * y * 0.54).clamp(0., 1.) * 3.;
            let i = (l as usize).min(2);
            ramp[i].lerp_to_gamma(ramp[i + 1], l - i as f32)
        });
        for (n, &(x, radius)) in stations.iter().enumerate() {
            let k = self.mesh.vertices.len() as u32;
            self.put(x, -radius - self.feather, C::TRANSPARENT);
            for ((y, z), color) in RINGS.into_iter().zip(tones) {
                self.put(x + z * radius * self.tilt, y * radius, color);
            }
            self.put(x, radius + self.feather, C::TRANSPARENT);
            if n > 0 {
                for b in k..k + 10 {
                    self.mesh.add_triangle(b - 11, b, b + 1);
                    self.mesh.add_triangle(b - 11, b + 1, b - 10);
                }
            }
        }
    }
    fn face<const N: usize>(&mut self, vertices: [(f32, f32, C); N]) {
        let k = self.mesh.vertices.len() as u32;
        for (x, y, c) in vertices {
            self.put(x, y, c);
        }
        for i in 2..N as u32 {
            self.mesh.add_triangle(k, k + i - 1, k + i);
        }
        // Thin edge coverage keeps the wings from sparkling at map scale.
        let avg = vertices
            .iter()
            .fold(Vec2::ZERO, |v, (x, y, _)| v + vec2(*x, *y))
            / N as f32;
        let outer = k + N as u32;
        for (i, (x, y, _)) in vertices.into_iter().enumerate() {
            let d = vec2(x, y) - avg;
            let edge = d.normalized() * self.feather;
            self.put(x + edge.x, y + edge.y, C::TRANSPARENT);
            let j = ((i + 1) % N) as u32;
            self.mesh
                .add_triangle(k + i as u32, outer + i as u32, k + j);
            self.mesh.add_triangle(k + j, outer + i as u32, outer + j);
        }
    }

    fn lens(&mut self, x: f32, y: f32, width: f32, height: f32, fill: C, edge: C) {
        let k = self.mesh.vertices.len() as u32;
        self.put(x, y, fill);
        let steps = if width < 2. { 6 } else { 24 };
        let aa = edge != C::TRANSPARENT;
        let stride = if aa { 2 } else { 1 };
        let inner = (self.feather * 0.4).min(height * 0.65);
        for i in 0..steps {
            let (v, u) = (std::f32::consts::TAU * i as f32 / steps as f32).sin_cos();
            let a = k + 1 + i * stride;
            let b = k + 1 + (i + 1) % steps * stride;
            if aa {
                self.put(x + u * (width - inner), y + v * (height - inner), edge);
                self.put(
                    x + u * (width + inner),
                    y + v * (height + inner),
                    C::TRANSPARENT,
                );
                self.mesh.add_triangle(a, b, a + 1);
                self.mesh.add_triangle(b, b + 1, a + 1);
            } else {
                self.put(x + u * width, y + v * height, edge);
            }
            self.mesh.add_triangle(k, a, b);
        }
    }

    fn stabilizer(&mut self, side: f32, bank: f32) {
        // Swept leading edge, trailing bevel, ceramic inset, navigation lamp.
        let h = side * (1. + 0.16 * side * bank);
        let sheen = CORAL[1].lerp_to_gamma(CORAL[2], 0.5 + side * self.key * 0.5);
        self.face([
            (-42., 32. * h, CORAL[0]),
            (-30., 31. * h, CORAL[1]),
            (-18., 15. * h, CORAL[0]),
            (-36., 12. * h, STEEL[0]),
        ]);
        self.face([
            (-42., 32. * h, CORAL[1]),
            (-35., 22. * h, CORAL[0]),
            (-7., 12. * h, CORAL[1]),
            (-26., 31. * h, sheen),
            (-37., 35. * h, CORAL[2]),
        ]);
        self.face([
            (-38., 35. * h, CORAL[3]),
            (-26., 31. * h, CORAL[3]),
            (-7., 12. * h, CORAL[2]),
            (-21., 28. * h, sheen),
            (-33., 36. * h, CORAL[3]),
        ]);
        self.face([
            (-33., 22. * h, PEARL[1]),
            (-34., 25. * h, PEARL[2]),
            (-23., 25. * h, PEARL[3]),
            (-20., 22. * h, PEARL[1]),
        ]);
        self.lens(-37., 33. * h, 4., 4., BLUE[2], C::TRANSPARENT);
        self.lens(-37., 33. * h, 1.6, 1.6, C::WHITE, BLUE[2]);
    }

    fn cockpit(&mut self, bank: f32) {
        let x = 6. + 19. * self.tilt;
        let y = bank * 6. - 1.;
        let squash = 1. - 0.12 * bank * bank;
        for (r, core, edge) in [
            (12., STEEL[2], STEEL[0]),
            (10.7, PEARL[0], PEARL[3]),
            (9., BLUE[0], STEEL[0]),
            (7.7, BLUE[2], BLUE[0]),
        ] {
            self.lens(x, y, r, r * squash, core, edge);
        }
        for i in 0..6 {
            let (v, u) = (i as f32 * std::f32::consts::FRAC_PI_3).sin_cos();
            self.lens(
                x + 9.7 * u,
                y + 9.7 * v * squash,
                0.75,
                0.75,
                STEEL[0],
                STEEL[1],
            );
        }
        let glint = 3.6 * self.key;
        self.lens(x - 2., y + glint, 3.8, 2.6, C::WHITE, C::TRANSPARENT);
        self.lens(x - 2.4, y + glint, 1.5, 1.35, C::WHITE, BLUE[3]);
        self.lens(x + 3., y - glint, 1.1, 1., BLUE[3], BLUE[2]);
    }

    fn exhaust(&mut self, boost: f32, time: f32) {
        let reach =
            (20. + 58. * boost) * (1. + 0.045 * (time * 10.).sin() + 0.028 * (time * 17.).cos());
        let haze = C::from_rgb_additive(6, 105, 180);
        self.lens(
            -53. - reach * 0.21,
            0.,
            reach * 0.88,
            20. + boost * 7.,
            haze,
            C::TRANSPARENT,
        );
        // Fold a graded jet around its centerline. Every edge fades to zero.
        for side in [-1., 1.] {
            let k = self.mesh.vertices.len() as u32;
            self.put(-50. - reach, 0., C::TRANSPARENT);
            self.put(-49., 0., C::WHITE);
            self.put(-49., 4. * side, BLUE[3]);
            self.put(-49., 8. * side, BLUE[2]);
            self.put(-49., 13. * side, C::TRANSPARENT);
            for i in 1..4 {
                self.mesh.add_triangle(k, k + i, k + i + 1);
            }
        }
        for i in 0..3 {
            let t = 0.12 + i as f32 * 0.22 + 0.013 * (time * 6. - i as f32).sin();
            self.lens(
                -50. - reach * t,
                0.,
                reach * 0.14,
                (1. - t) * 5.,
                C::from_rgb_additive(130, 206, 214),
                C::TRANSPARENT,
            );
        }
    }
}

pub(super) fn draw(
    p: &Painter,
    center: Pos2,
    heading: Vec2,
    length: f32,
    bank: f32,
    throttle: f32,
    time: f32,
) {
    if length < 1. || heading.length_sq() < 1e-8 {
        return;
    }
    let forward = heading.normalized();
    let normal = vec2(-forward.y, forward.x);
    let bank = bank.clamp(-1., 1.);
    let scale = length / 100.;
    let mut hull = Hull {
        mesh: Mesh::default(),
        origin: center,
        axis: forward * (scale * (1. - 0.10 * bank * bank)),
        side: normal * scale,
        key: normal.dot(vec2(-0.36, -0.93)),
        tilt: bank * 0.22,
        feather: 0.85 / (scale * p.ctx().pixels_per_point()),
    };
    hull.mesh.vertices.reserve(1024);
    hull.mesh.indices.reserve(4800);
    hull.exhaust(throttle.clamp(0., 1.), time);
    for side in [-1., 1.] {
        hull.stabilizer(side, bank);
    }
    hull.shell(&[(-50., 12.), (-47., 12.), (-40., 8.), (-35., 9.)], STEEL);
    hull.shell(&[(-50., 12.4), (-48., 12.4)], BLUE);
    hull.shell(&[(-42., 9.), (-40., 9.)], PEARL);
    hull.shell(&[(-38., 12.), (-33., 14.), (-30., 15.)], STEEL);
    hull.shell(
        &[
            (-33., 14.),
            (-25., 17.),
            (-12., 20.),
            (0., 20.5),
            (12., 19.8),
            (23., 17.4),
            (27., 16.),
        ],
        PEARL,
    );
    hull.shell(&[(-33., 14.6), (-29., 16.), (-24., 17.8)], CORAL);
    hull.shell(&[(-24., 17.8), (-22., 18.)], STEEL);
    hull.shell(&[(23., 17.7), (26., 16.6)], STEEL);
    hull.shell(
        &[
            (25., 17.),
            (31., 14.7),
            (38., 11.3),
            (44., 7.4),
            (49., 3.1),
            (50., 0.),
        ],
        CORAL,
    );
    for x in [-18., -14., -10.] {
        let x = x + 19. * hull.tilt;
        let y = -2. + bank * 5.;
        hull.face([
            (x, y - 4., STEEL[1]),
            (x + 2.2, y - 4., STEEL[0]),
            (x + 2.2, y + 4., STEEL[1]),
            (x, y + 4., PEARL[0]),
        ]);
    }
    hull.cockpit(bank);
    p.add(hull.mesh);
}
