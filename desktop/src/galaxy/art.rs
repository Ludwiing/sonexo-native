//! Deterministic covers when a provider image is missing. These are generated
//! locally from the recording's display credits, never used for scoring.
use super::*;
use egui::{ColorImage, TextureHandle, TextureOptions};
use std::collections::VecDeque;

pub(super) fn seed(node: &Node) -> u32 {
    node.title
        .bytes()
        .chain([0])
        .chain(node.subtitle.bytes())
        .fold(2166136261u32, |s, b| (s ^ b as u32).wrapping_mul(16777619))
}

// Native adaptation of shared/artwork.js and the four substitute styles in
// Sonexo base.css. Use release credits to keep the placeholder consistent
// between the map, the list and the larger player texture.
const PALETTES: [[u32; 2]; 32] = [
    [0x7c42ab, 0xf75352],
    [0xe56039, 0x9d3222],
    [0xe6a181, 0x54559b],
    [0x2874ab, 0xe87533],
    [0xf3955f, 0x9c4249],
    [0x101214, 0x222231],
    [0x54accb, 0xeebe6d],
    [0x17191c, 0xbba683],
    [0xce2d37, 0x761526],
    [0xe9952a, 0x264a50],
    [0x353332, 0x995232],
    [0xa08d84, 0x281c15],
    [0xf48355, 0x2aa6b4],
    [0x1f683d, 0x648b26],
    [0xe0bbaa, 0x382f42],
    [0xee6c88, 0x5449b1],
    [0xe97c40, 0x221b27],
    [0xf9a122, 0xd558a1],
    [0xc3312a, 0x381312],
    [0x20577d, 0x1b2030],
    [0x3483ae, 0xf9947e],
    [0x31324a, 0x63596b],
    [0x1d4875, 0xe06587],
    [0x242d7c, 0xd12c39],
    [0xbf896d, 0x4f5761],
    [0x2152a1, 0xf03e13],
    [0xc47927, 0x181c25],
    [0xef6876, 0x6d3f9b],
    [0x676275, 0x131324],
    [0x8297a0, 0x353844],
    [0x4a3636, 0x151216],
    [0xd1d1d1, 0x1b1b1b],
];

fn art(seed: u32, n: usize) -> ColorImage {
    let [start, end] = PALETTES[seed as usize % PALETTES.len()];
    let rgb = |c: u32| [(c >> 16) as f32, ((c >> 8) & 255) as f32, (c & 255) as f32];
    let (a, b) = (rgb(start), rgb(end));
    let mut buf = ColorImage::new([n, n], C::BLACK);
    for y in 0..n {
        for x in 0..n {
            let point = vec2(x as f32, y as f32) / n as f32;
            let ramp = point.dot(vec2(0.57, 0.43));
            let offset = point - vec2(0.68, 0.6);
            let light = match seed % 4 {
                0 => {
                    ((offset * vec2(0.8, 1.2)).length() * TAU * 31.)
                        .cos()
                        .max(0.)
                        .powi(4)
                        * 0.16
                }
                1 if offset.length() < 0.52 => {
                    (offset.dot(vec2(1., -0.3)) * TAU * 11.)
                        .cos()
                        .max(0.)
                        .powi(3)
                        * 0.16
                }
                2 => (1. - offset.length() * 1.95).max(0.).powi(2) * 0.78,
                3 if offset.length() < 0.49 => (offset.length() * TAU * 40.).cos() * 0.063,
                _ => 0.,
            };
            let channel = |i: usize| {
                let v = a[i] + (b[i] - a[i]) * ramp;
                (v + (255. - v) * light) as u8
            };
            buf[(x, y)] = C::from_rgb(channel(0), channel(1), channel(2));
        }
    }
    buf
}

fn substitute(node: &Node, side: usize) -> ColorImage {
    use ab_glyph::{point, Font, FontRef, ScaleFont};
    let title = if node.release.is_empty() {
        &node.title
    } else {
        &node.release
    };
    let artist = node.subtitle.split(" · ").next().unwrap_or("");
    let mut image = art(
        title
            .chars()
            .map(|c| c as u32)
            .fold(0u32, u32::wrapping_add),
        side,
    );
    if side < 64 {
        return image;
    }
    let font = FontRef::try_from_slice(include_bytes!("../../assets/OpenSans-Bold.ttf")).unwrap();
    let w = side as f32;
    let mut write = |text: &str, left: f32, baseline: f32, size: f32| {
        let scale = font.as_scaled(size * w);
        let mut x = w * left;
        for ch in text.chars() {
            let id = scale.glyph_id(ch);
            let advance = scale.h_advance(id);
            if x + advance > 0.94 * w {
                break;
            }
            let glyph = id.with_scale_and_position(scale.scale(), point(x, baseline * w));
            if let Some(path) = scale.outline_glyph(glyph) {
                let origin = path.px_bounds().min;
                path.draw(|dx, dy, alpha| {
                    let x = origin.x as i32 + dx as i32;
                    let y = origin.y as i32 + dy as i32;
                    if (0..side as i32).contains(&x) && (0..side as i32).contains(&y) {
                        let pixel = &mut image[(x as usize, y as usize)];
                        let brighten =
                            |i: usize| (pixel[i] as f32 + (255 - pixel[i]) as f32 * alpha) as u8;
                        *pixel = C::from_rgb(brighten(0), brighten(1), brighten(2));
                    }
                });
            }
            x += advance;
        }
    };
    write(&artist.to_uppercase(), 0.095, 0.15, 0.083);
    let mut lines = vec![String::new()];
    for word in title.split_whitespace().take(32) {
        if lines.last().unwrap().chars().count() + word.chars().count() > 14
            && !lines.last().unwrap().is_empty()
        {
            if lines.len() == 3 {
                break;
            }
            lines.push(String::new());
        }
        let line = lines.last_mut().unwrap();
        if !line.is_empty() {
            line.push(' ');
        }
        line.push_str(word);
    }
    for (index, line) in lines.iter().enumerate() {
        write(
            line,
            0.084,
            0.888 - 0.112 * (lines.len() - index - 1) as f32,
            0.137,
        );
    }
    image
}

#[derive(Clone, Default)]
struct ArtCache(VecDeque<((u32, usize), TextureHandle)>);

pub(super) fn fallback(p: &Painter, node: &Node, side: f32) -> egui::TextureId {
    let key = (
        seed(node)
            ^ node
                .release
                .bytes()
                .fold(0u32, |s, b| s.wrapping_mul(31).wrapping_add(u32::from(b))),
        if side > 104. {
            224
        } else if side > 35. {
            112
        } else {
            48
        },
    );
    let id = egui::Id::new("sonexo.procedural.art");
    let existing = p.ctx().data_mut(|data| {
        let cache = &mut data.get_temp_mut_or_default::<ArtCache>(id).0;
        let at = cache.iter().position(|item| item.0 == key)?;
        let item = cache.remove(at)?;
        let tex = item.1.id();
        cache.push_front(item);
        Some(tex)
    });
    if let Some(tex) = existing {
        return tex;
    }
    let handle = p.ctx().load_texture(
        "sonexo-cover",
        substitute(node, key.1),
        TextureOptions::LINEAR,
    );
    let tex = handle.id();
    p.ctx().data_mut(|data| {
        let cache = &mut data.get_temp_mut_or_default::<ArtCache>(id).0;
        cache.push_front((key, handle));
        cache.truncate(256);
    });
    tex
}

pub fn cover(p: &Painter, rect: Rect, node: &Node) {
    draw_cover(p, rect, node, rounding(rect))
}

/// A circular cover, as in round-cover mode and the web profile cards.
pub fn round_cover(p: &Painter, rect: Rect, node: &Node) {
    draw_cover(
        p,
        rect,
        node,
        (rect.width().min(rect.height()) / 2.).min(255.) as u8,
    )
}

pub(super) fn draw_cover(p: &Painter, rect: Rect, node: &Node, round: u8) {
    let texture = node
        .texture
        .unwrap_or_else(|| fallback(p, node, rect.width()));
    let shape = egui::epaint::RectShape::filled(rect, round, C::WHITE)
        .with_round_to_pixels(false)
        .with_texture(texture, Rect::from_min_max(Pos2::ZERO, pos2(1., 1.)));
    p.add(shape);
}

// Same bundled background images and deterministic stellar distribution
// as Sonexo's motion layer. Source: sr3m/sonexo, src/features/motion (MIT).
fn texture(p: &Painter, key: &str, bytes: &[u8]) -> Option<TextureHandle> {
    let id = egui::Id::new(key);
    let mut tex = p.ctx().data(|data| data.get_temp::<TextureHandle>(id));
    if tex.is_none() {
        let decoded = image::load_from_memory(bytes).ok()?;
        let rgba = decoded.to_rgba8();
        let pixels = ColorImage::from_rgba_unmultiplied(
            [rgba.width() as usize, rgba.height() as usize],
            rgba.as_raw(),
        );
        let handle = p
            .ctx()
            .load_texture(key.to_string(), pixels, TextureOptions::LINEAR);
        p.ctx()
            .data_mut(|data| data.insert_temp(id, handle.clone()));
        tex = Some(handle);
    }
    tex
}

pub(super) fn dust(p: &Painter, cam: Camera, total: usize) {
    let (size, angle, alpha) = orbits::dust_plane(cam, total);
    if alpha < 0.01 {
        return;
    }
    let Some(handle) = texture(
        p,
        "sonexo.orbit-dust",
        include_bytes!("../../assets/orbit-dust-640.webp"),
    ) else {
        return;
    };
    // Feather the outer dust into the native sky with concentric rings.
    let mut mesh = Mesh::with_texture(handle.id());
    let vertex = |v: Vec2, fade: f32| {
        let (sin, cos) = angle.sin_cos();
        let pos = cam.origin + size * vec2(cos * v.x - sin * v.y, sin * v.x + cos * v.y);
        egui::epaint::Vertex {
            pos,
            uv: pos2(0.5, 0.5) + v,
            color: tint(C::WHITE, alpha * fade),
        }
    };
    const N: u32 = 64;
    mesh.vertices.push(vertex(Vec2::ZERO, 0.73));
    for (radius, fade) in [(0.21, 0.67), (0.34, 0.55), (0.44, 0.36), (0.5, 0.)] {
        let start = mesh.vertices.len() as u32;
        for i in 0..N {
            mesh.vertices.push(vertex(
                Vec2::angled(TAU * i as f32 / N as f32) * radius,
                fade,
            ));
            let a = start + i;
            let b = start + (i + 1) % N;
            if start == 1 {
                mesh.add_triangle(0, a, b);
            } else {
                mesh.add_triangle(a - N, a, b);
                mesh.add_triangle(a - N, b, b - N);
            }
        }
    }
    p.add(mesh);
}

fn cloud(p: &Painter, r: Rect, key: &str, bytes: &[u8], alpha: f32) {
    if let Some(handle) = texture(p, key, bytes) {
        p.image(
            handle.id(),
            r,
            Rect::from_min_max(Pos2::ZERO, pos2(1., 1.)),
            tint(C::WHITE, alpha),
        );
    }
}
pub(super) fn sky(p: &Painter, r: Rect, neon: bool, offset: Vec2, time: f32, cam: Camera) {
    let bg = if neon { C::from_rgb(7, 8, 26) } else { DARK };
    p.rect_filled(r, 0, bg);
    let mut mesh = Mesh::default();
    let size = r.size() + vec2(72., 144.);
    let center = r.center() + vec2(0., 22.) + offset;
    let phase = (time * PI / 42.).cos();
    let x = cam.spin.sin();
    let y = (cam.pitch - PITCH).sin();
    let drift = vec2(
        size.x * (0.035 * x - 0.012 * phase),
        size.y * (0.03 * y - 0.009 * phase),
    );
    let sky = Rect::from_center_size(center + drift, size * (1.19 - 0.023 * phase));
    cloud(
        p,
        sky,
        "sonexo.sky",
        include_bytes!("../../assets/nebula-soft.webp"),
        0.4,
    );
    if neon {
        halo(
            &mut mesh,
            sky.lerp_inside(vec2(0.23, 0.74)),
            sky.size() * vec2(0.4, 0.3),
            C::from_rgb(29, 223, 255),
            0.12,
        );
        halo(
            &mut mesh,
            sky.lerp_inside(vec2(0.77, 0.28)),
            sky.size() * vec2(0.42, 0.28),
            C::from_rgb(143, 66, 255),
            0.19,
        );
    } else {
        halo(
            &mut mesh,
            sky.lerp_inside(vec2(0.26, 0.73)),
            sky.size() * vec2(0.37, 0.24),
            C::from_rgb(69, 91, 168),
            0.2,
        );
        halo(
            &mut mesh,
            sky.lerp_inside(vec2(0.71, 0.46)),
            sky.size() * vec2(0.31, 0.22),
            C::from_rgb(158, 69, 100),
            0.10,
        );
        halo(
            &mut mesh,
            sky.lerp_inside(vec2(0.74, 0.17)),
            sky.size() * vec2(0.33, 0.23),
            C::from_rgb(62, 81, 150),
            0.17,
        );
    }
    let mut seed = 4137u32;
    let mut random = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed as f64 / 4294967296.) as f32
    };
    let span = 1.32 * size.x.max(size.y / 0.6) / 1600.;
    let theta = (10. * x + 3. * y).to_radians();
    let (s, c) = theta.sin_cos();
    let shift = vec2(
        size.x * (0.05 * x - 0.006 * (time * PI / 26.).cos()),
        size.y * (0.04 * y + 0.018 * (1. - cam.spin.cos())),
    );
    for i in 0..1520 {
        let px = (random() * 1600.).round();
        let (py, shade, diameter, alpha, glow) = if i < 470 {
            let py = (random() * 960.).round();
            let mid = vec2((px - 800.) / 650., (py - 480.) / 420.).length() < 0.75;
            let k = random().powi(2) * if mid { 2. } else { 3.25 };
            let idx = k as usize;
            (
                py,
                C::from_rgb(206, 218, 255),
                [0.95, 1.25, 1.60, 2.1][idx],
                [0.24, 0.38, 0.53, 0.74][idx],
                k > 3.07,
            )
        } else {
            let j = (i - 470) % 3;
            let scatter = (random() + random() + random() - 1.5) * 230.;
            let py =
                if j == 0 { 430. } else { 790. } - 0.29 * px + scatter + 44. * (px / 230.).sin();
            (
                py,
                [
                    C::from_rgb(192, 214, 255),
                    C::from_rgb(214, 204, 255),
                    C::from_rgb(255, 224, 218),
                ][j],
                [0.78, 1., 1.2][j],
                [0.3, 0.26, 0.25][j],
                false,
            )
        };
        let d = vec2(px - 800., py - 480.);
        let at = center + shift + vec2(d.x * c - d.y * s, d.x * s + d.y * c) * span;
        if !r.contains(at) {
            continue;
        }
        let k = (0.82 - 0.12 * (time * PI / 26.).cos()) * alpha;
        if glow {
            halo(&mut mesh, at, Vec2::splat(6.), shade, 0.14)
        }
        let side = (diameter * span).max(0.8);
        mesh.add_colored_rect(
            Rect::from_center_size(at, Vec2::splat(side)),
            tint(shade, k * 0.83),
        );
    }
    p.add(mesh);
}
pub(super) fn mist(p: &Painter, r: Rect, time: f32, alpha: f32) {
    let drift = (time * PI / 24.).cos();
    let at = r.center() + vec2(-0.08, 0.15) * r.size() * drift;
    cloud(
        p,
        Rect::from_center_size(at, r.size() * vec2(1.15, 0.8)),
        "sonexo.mist",
        include_bytes!("../../assets/nebula-mist.webp"),
        alpha,
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reproducible_fallback() {
        let img = art(8, 32);
        assert!(art(8, 32) == img);
        assert!(art(11, 32) != img);
    }
}
