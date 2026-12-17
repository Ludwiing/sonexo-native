//! The photosphere, corona and ejecta share a persistent texture atlas.
//! Dimensions and orbital timings follow Sonexo's solar-texture and orbit styles.
use super::*;
use std::sync::{Arc, Once, OnceLock};

const WAVES: [(f32, f32, f32); 4] = [
    (-0.7, 13., 5.),
    (0.16, 17., 13.),
    (2.8, 15., 4.),
    (4.2, 19., 11.),
];
const ATLAS: [usize; 2] = [896, 768];
const RADIUS: f32 = 146.;
struct Random(u32);
impl Random {
    fn unit(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.0 >> 8) as f32 / 16777216.
    }
}
fn smooth(x: f32) -> f32 {
    x * x * (3. - 2. * x)
}
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
struct Noise(Vec<f32>);
impl Noise {
    fn at(&self, x: f32, y: f32) -> f32 {
        let i = x.floor() as i32;
        let j = y.floor() as i32;
        let get = |u: i32, v: i32| self.0[((u & 255) + ((v & 255) << 8)) as usize];
        let u = smooth(x - i as f32);
        let v = smooth(y - j as f32);
        mix(
            mix(get(i, j), get(i + 1, j), u),
            mix(get(i, j + 1), get(i + 1, j + 1), u),
            v,
        )
    }
}
fn sphere(atlas: &mut egui::ColorImage, n: &Noise, rng: &mut Random) {
    // Project an angular surface coordinate instead of flat noise. The
    // increasing compression at the limb makes granules recede with depth.
    for y in 0..368 {
        for x in 0..368 {
            let p = vec2(x as f32 - 183.5, y as f32 - 183.5) / 180.;
            let r = p.length();
            if r >= 1. {
                continue;
            }
            let mu = (1. - r * r).sqrt();
            let uv = p * (146. * r.asin() / r.max(0.00001)) + Vec2::splat(256.);
            let u = uv.x + 15. * n.at(uv.x / 31., uv.y / 29.) + 3. * n.at(uv.y / 6., uv.x / 9.);
            let v = uv.y + 14. * n.at(uv.y / 30., uv.x / 24.) + 4. * n.at(uv.x / 9., uv.y / 6.);
            let cells = 0.39 * n.at(u / 20., v / 24.)
                + 0.27 * n.at(u / 7., v / 7.)
                + 0.24 * n.at(u / 2.6, v / 2.6)
                + 0.1 * rng.unit();
            let heat =
                0.49 + (cells - 0.5) * 1.29 + mu * 0.29 + 0.082 * (u / 36.).sin() * (v / 35.).sin();
            let edge = (1. - mu).powi(7);
            let green = (33. + heat * 228. + edge * 28.).clamp(42., 255.);
            let blue = ((heat - 0.555) * 394.).clamp(5., 231.);
            let alpha = ((1. - r) * 180.).clamp(0., 1.);
            atlas[(520 + x, y)] = C::from_rgba_premultiplied(
                (255. * alpha) as u8,
                (green * alpha) as u8,
                (blue * alpha) as u8,
                (255. * alpha) as u8,
            );
        }
    }
}

// Rasterize filaments once into premultiplied light. A small footprint with
// bilinear coverage keeps the wisps continuous when zooming and rotating.
fn filament(atlas: &mut egui::ColorImage, p: Vec2, strength: f32, warmth: f32) {
    let x = p.x.floor() as i32;
    let y = p.y.floor() as i32;
    if x < 0 || x >= ATLAS[0] as i32 - 1 || y < 0 || y >= ATLAS[1] as i32 - 1 {
        return;
    }
    let fx = p.x - x as f32;
    let fy = p.y - y as f32;
    for (dx, wx) in [(0, 1. - fx), (1, fx)] {
        for (dy, wy) in [(0, 1. - fy), (1, fy)] {
            let slot = &mut atlas[((x + dx) as usize, (y + dy) as usize)];
            let s = strength * wx * wy;
            *slot = C::from_rgba_premultiplied(
                (slot.r() as f32 + s) as u8,
                (slot.g() as f32 + s * warmth) as u8,
                (slot.b() as f32 + s * (warmth - 0.29).max(0.) * 0.36) as u8,
                (slot.a() as f32 + s * 0.53) as u8,
            );
        }
    }
}
fn corona(atlas: &mut egui::ColorImage, n: &Noise, rng: &mut Random) {
    let center = Vec2::splat(256.);
    for _ in 0..4600 {
        let d = Vec2::angled(TAU * rng.unit());
        let spread = n.at(d.x * 18., d.y * 18.);
        let height = 8. + rng.unit().powi(3) * (14. + 77. * spread);
        let drift = 10. * (rng.unit() - 0.5);
        let steps = (height * 1.24).ceil() as i32;
        let intensity = 10. + 29. * rng.unit();
        for j in 0..steps {
            let t = j as f32 / steps as f32;
            let p = center + d * (140. + height * t) + d.rot90() * (drift * t * t);
            filament(atlas, p, intensity * (1. - 0.84 * t), 0.50 - 0.27 * t);
        }
    }
    // Curved field lines anchored at both feet, with a cooler red fringe.
    for (angle, h, w) in [
        (-0.7, 75., 25.),
        (0.16, 30., 23.),
        (1.62, 28., 18.),
        (2.8, 53., 16.),
        (4.2, 41., 29.),
        (3.7, 22., 15.),
    ] {
        let d = Vec2::angled(angle);
        for _ in 0..86 {
            let height = h * (0.52 + 0.53 * rng.unit());
            let span = w * (0.66 + 0.53 * rng.unit());
            let lean = 8. * (rng.unit() - 0.5);
            let hot = rng.unit();
            for i in 0..188 {
                let t = i as f32 / 187.;
                let arch = 4. * t * (1. - t);
                let x = 140. + height * arch;
                let y = span * (t * 2. - 1.) * (0.76 + 1.32 * arch) + lean * arch;
                let p = center + d * x + d.rot90() * y;
                filament(atlas, p, 14. + 21. * hot.powi(4), 0.22 + 0.37 * hot.powi(3));
            }
        }
    }
}
fn wave(atlas: &mut egui::ColorImage, k: usize, rng: &mut Random) {
    let origin = vec2((k * 224) as f32, 640.);
    let lean = 15. * (rng.unit() - 0.5);
    for _ in 0..114 {
        let width = 54. + 25. * rng.unit();
        let extension = 138. + 43. * rng.unit();
        let c = rng.unit();
        for i in 0..350 {
            let a = i as f32 / 349. * PI;
            let s = a.sin();
            let x = 15. + extension * s;
            let y = width * a.cos() * (0.46 + 1.28 * s) + lean * s;
            let p = origin + vec2(x, y);
            filament(atlas, p, (28. + c * 38.) * s * s, 0.3 + 0.52 * s.powi(4));
        }
    }
    for _ in 0..100 {
        let y = (rng.unit() - 0.5) * 160.;
        let p = origin + vec2(199. - y * y * 0.01 + rng.unit() * 18., y);
        filament(atlas, p, 44. + rng.unit() * 168., 0.8);
    }
}
fn atlas_image() -> egui::ColorImage {
    let mut rng = Random(42);
    let n = Noise((0..65536).map(|_| rng.unit()).collect());
    let mut atlas = egui::ColorImage::new(ATLAS, C::TRANSPARENT);
    sphere(&mut atlas, &n, &mut rng);
    corona(&mut atlas, &n, &mut rng);
    for i in 0..4 {
        wave(&mut atlas, i, &mut rng)
    }
    atlas
}
fn shared_atlas() -> Arc<egui::ColorImage> {
    static PIXELS: OnceLock<Arc<egui::ColorImage>> = OnceLock::new();
    PIXELS.get_or_init(|| Arc::new(atlas_image())).clone()
}

/// Trigger once while the main map is being initialized. A separate
/// window or a closed and reopened orbit can share the same source atlas.
pub(super) fn prepare() {
    static START: Once = Once::new();
    START.call_once(|| {
        let _ = std::thread::Builder::new()
            .name("solar-atlas".into())
            .spawn(shared_atlas);
    });
}
fn texture(p: &Painter) -> egui::TextureHandle {
    let id = egui::Id::new("sonexo-solar-layers");
    if let Some(tex) = p.ctx().data(|d| d.get_temp::<egui::TextureHandle>(id)) {
        return tex;
    }
    // Never hold a Context data lock while uploading the texture.
    let tex = p.ctx().load_texture(
        "solar",
        egui::ImageData::Color(shared_atlas()),
        egui::TextureOptions::LINEAR,
    );
    p.ctx().data_mut(|d| d.insert_temp(id, tex.clone()));
    tex
}
fn layer(m: &mut Mesh, at: Pos2, size: Vec2, angle: f32, uv: Rect, alpha: f32) {
    let scale = vec2(ATLAS[0] as f32, ATLAS[1] as f32);
    let bounds = Rect::from_min_max(
        (uv.min.to_vec2() / scale).to_pos2(),
        (uv.max.to_vec2() / scale).to_pos2(),
    );
    let base = m.vertices.len();
    m.add_rect_with_uv(
        Rect::from_center_size(at, size),
        bounds,
        C::WHITE.gamma_multiply(alpha),
    );
    let rot = egui::emath::Rot2::from_angle(angle);
    for v in &mut m.vertices[base..] {
        v.pos = at + rot * (v.pos - at)
    }
}

// Monotone cubic interpolation. Match velocity across keyframes, and stop
// at local extrema without overshooting the opacity or size envelope.
fn ejection(t: f32) -> [f32; 4] {
    const FRAMES: [[f32; 5]; 6] = [
        [0., 0.66, 0.46, 0.35, 0.],
        [0.15, 0.79, 0.68, 0.56, 0.95],
        [0.32, 1.16, 0.74, 0.76, 0.88],
        [0.47, 1.74, 0.71, 1.01, 0.54],
        [0.70, 2.68, 0.55, 1.28, 0.18],
        [0.88, 3.42, 0.42, 1.48, 0.],
    ];
    if !(0.0..0.88).contains(&t) {
        return [0.; 4];
    }
    let i = FRAMES.partition_point(|k| k[0] <= t) - 1;
    let a = FRAMES[i];
    let b = FRAMES[i + 1];
    let dt = b[0] - a[0];
    let u = (t - a[0]) / dt;
    std::array::from_fn(|j| {
        let k = j + 1;
        let slope =
            |l: usize| (FRAMES[l + 1][k] - FRAMES[l][k]) / (FRAMES[l + 1][0] - FRAMES[l][0]);
        let velocity = |l: usize| {
            if l == 0 || l == 5 {
                return 0.;
            }
            let p = slope(l - 1);
            let q = slope(l);
            if p * q <= 0. {
                0.
            } else {
                2. * p * q / (p + q)
            }
        };
        mix(a[k], b[k], smooth(u))
            + dt * u * (1. - u) * ((1. - u) * velocity(i) - u * velocity(i + 1))
    })
}

pub(super) fn draw(p: &Painter, rect: Rect, time: f32) {
    let r = rect.width().min(rect.height()) * 0.5;
    if r <= 0. || !r.is_finite() || !p.clip_rect().intersects(rect.expand(r * 3.5)) {
        return;
    }
    let t = if time.is_finite() { time } else { 0. };
    let center = rect.center();
    let phase = 0.5 - 0.5 * (TAU * t / 11.).cos();
    let mut glow = Mesh::default();
    for (size, color, alpha) in [
        (3.58, C::from_rgb(250, 103, 29), 0.24),
        (2.12, C::from_rgb(255, 102, 12), 0.35),
        (1.52, C::from_rgb(255, 151, 10), 0.66),
        (1.14, C::from_rgb(255, 221, 67), 0.94),
    ] {
        halo(
            &mut glow,
            center,
            Vec2::splat(r * size),
            color,
            alpha * (0.92 + phase * 0.08),
        );
    }
    p.add(glow);
    let tex = texture(p);
    let mut m = Mesh::with_texture(tex.id());
    let uv = |x, y, w, h| Rect::from_min_size(pos2(x, y), vec2(w, h));
    layer(
        &mut m,
        center,
        Vec2::splat(r * 512. / RADIUS * (0.99 + 0.07 * phase)),
        (-2. + 6. * phase).to_radians(),
        uv(0., 0., 512., 512.),
        0.86 + 0.14 * phase,
    );
    for (i, (angle, period, delay)) in WAVES.iter().copied().enumerate() {
        let [distance, sx, sy, opacity] = ejection(((t + delay) / period).rem_euclid(1.));
        if opacity <= 0.001 {
            continue;
        }
        let width = r * 512. / RADIUS * 0.36;
        layer(
            &mut m,
            center + Vec2::angled(angle) * width * (0.69 + (distance - 0.69) * 0.35),
            vec2(sx * width, sy * width * 256. / 224.),
            angle,
            uv(i as f32 * 224., 512., 224., 256.),
            opacity * (1.55 - distance * 0.53).clamp(0., 1.),
        );
    }
    layer(
        &mut m,
        center,
        Vec2::splat(r * 368. / 180.),
        TAU * t / 88.,
        uv(520., 0., 368., 368.),
        1.,
    );
    p.add(m);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_uploads_once_per_context() {
        let ctx = egui::Context::default();
        let render = |t| {
            ctx.run(egui::RawInput::default(), |ctx| {
                let painter = ctx.layer_painter(egui::LayerId::background());
                draw(
                    &painter,
                    Rect::from_center_size(pos2(200., 200.), Vec2::splat(114.)),
                    t,
                );
            })
        };
        let count = |frame: egui::FullOutput| {
            frame
                .textures_delta
                .set
                .iter()
                .filter(|(_, delta)| delta.image.size() == ATLAS)
                .count()
        };
        assert_eq!(count(render(0.)), 1);
        assert_eq!(count(render(1.)), 0);
    }
    #[test]
    fn photosphere_is_opaque_and_ejections_fade() {
        prepare();
        let image = shared_atlas();
        assert_eq!(image[(704, 184)].a(), 255);
        assert_eq!(image[(520, 0)].a(), 0);
        assert_eq!(ejection(0.)[3], 0.);
        assert_eq!(ejection(0.88)[3], 0.);
        for i in 0..1000 {
            assert!((0.0..=1.).contains(&ejection(i as f32 / 1000.)[3]));
        }
    }
}
