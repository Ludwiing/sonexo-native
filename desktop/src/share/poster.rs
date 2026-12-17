//! CPU renderer for the 9:16 story, independent of the window and GPU.
//! Still and video share a scene and the original catalog never provides audio.
use super::{validate, Map, Result};
use crate::{affinity, catalog, model::Track};
use ab_glyph::{point, Font, FontRef, ScaleFont};
use image::{Rgb, RgbImage, RgbaImage};
use std::{
    collections::{HashMap, HashSet},
    f32::consts::{PI, TAU},
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
    sync::atomic::{AtomicUsize, Ordering},
};

const W: u32 = 1080;
const H: u32 = 1920;
const CX: f32 = 540.;
const CY: f32 = 835.;
type Color = [u8; 3];
type Covers = HashMap<String, RgbaImage>;
const WHITE: Color = [250, 249, 255];
const GOLD: Color = [255, 213, 136];
const SOFT: Color = [194, 190, 218];
const PALETTES: [[Color; 3]; 3] = [
    [[255, 153, 155], [255, 54, 118], [110, 78, 255]],
    [[130, 251, 252], [36, 134, 255], [159, 95, 255]],
    [[255, 209, 127], [255, 119, 46], [209, 38, 110]],
];

fn mix(a: Color, b: Color, k: f32) -> Color {
    std::array::from_fn(|i| (a[i] as f32 + (b[i] as f32 - a[i] as f32) * k) as u8)
}
fn dot(im: &mut RgbImage, x: i32, y: i32, c: Color, a: f32) {
    if let Some(v) = im.get_pixel_mut_checked(x as u32, y as u32) {
        v.0 = mix(v.0, c, a)
    }
}
fn light(im: &mut RgbImage, x: f32, y: f32, r: f32, c: Color, strength: f32) {
    let inv = 1. / (r * r);
    for j in ((y - r) as i32).max(0)..=((y + r) as i32).min(im.height() as i32 - 1) {
        let row = (j as f32 - y).powi(2);
        for i in ((x - r) as i32).max(0)..=((x + r) as i32).min(im.width() as i32 - 1) {
            let t = 1. - (row + (i as f32 - x).powi(2)) * inv;
            if t > 0. {
                dot(im, i, j, c, t * t * t * strength)
            }
        }
    }
}
fn line(im: &mut RgbImage, a: (f32, f32), b: (f32, f32), c: Color, alpha: f32) {
    let steps = (b.0 - a.0).abs().max((b.1 - a.1).abs()).ceil().max(1.) as i32;
    for i in 0..steps {
        let k = i as f32 / steps as f32;
        let (x, y) = (a.0 + (b.0 - a.0) * k, a.1 + (b.1 - a.1) * k);
        let (ix, iy) = (x.floor() as i32, y.floor() as i32);
        let (fx, fy) = (x - ix as f32, y - iy as f32);
        for (o, u) in [(0, 1. - fx), (1, fx)] {
            for (p, v) in [(0, 1. - fy), (1, fy)] {
                dot(im, ix + o, iy + p, c, u * v * alpha);
            }
        }
    }
}
fn star(im: &mut RgbImage, x: f32, y: f32, r: f32, c: Color) {
    light(im, x, y, r * 2.6, c, 0.42);
    for j in -(r as i32)..=r as i32 {
        let w = (1. - (j as f32 / r).abs().sqrt()).powi(2) * r * 0.75;
        for i in -(w.ceil() as i32)..=w.ceil() as i32 {
            dot(
                im,
                x as i32 + i,
                y as i32 + j,
                c,
                (w - i.abs() as f32 + 0.8).clamp(0., 1.),
            );
        }
    }
}

struct Fonts {
    bold: FontRef<'static>,
    regular: FontRef<'static>,
}
impl Fonts {
    fn new() -> Self {
        Self {
            bold: FontRef::try_from_slice(include_bytes!("../../assets/OpenSans-Bold.ttf"))
                .expect("bundled font"),
            regular: FontRef::try_from_slice(include_bytes!("../../assets/OpenSans-Regular.ttf"))
                .expect("bundled font"),
        }
    }
}
#[derive(Copy, Clone)]
enum Align {
    Left,
    Center,
    Right,
}

#[allow(clippy::too_many_arguments)]
fn label(
    im: &mut RgbImage,
    font: &FontRef<'_>,
    s: &str,
    pos: (f32, f32),
    size: f32,
    width: f32,
    align: Align,
    color: Color,
) {
    let mut scale = font.as_scaled(size);
    let advance = |f: &ab_glyph::PxScaleFont<&FontRef<'_>>, ch| f.h_advance(f.glyph_id(ch));
    let total = s.chars().map(|ch| advance(&scale, ch)).sum::<f32>();
    if total > width {
        scale = font.as_scaled(size * (width / total).max(0.72))
    }
    let mut chars = Vec::new();
    let mut w = 0.;
    for ch in s.chars() {
        let a = advance(&scale, ch);
        if w + a > width {
            let ell = advance(&scale, '…');
            while w + ell > width {
                if let Some(c) = chars.pop() {
                    w -= advance(&scale, c)
                } else {
                    break;
                }
            }
            chars.push('…');
            w += ell;
            break;
        }
        chars.push(ch);
        w += a;
    }
    let mut x = pos.0
        - match align {
            Align::Left => 0.,
            Align::Center => w / 2.,
            Align::Right => w,
        };
    let y = pos.1 + (scale.ascent() + scale.descent()) * 0.5;
    for ch in chars {
        let mut glyph = scale.scaled_glyph(ch);
        glyph.position = point(x, y);
        x += advance(&scale, ch);
        if let Some(outline) = scale.outline_glyph(glyph) {
            let b = outline.px_bounds().min;
            outline.draw(|i, j, a| dot(im, i as i32 + b.x as i32, j as i32 + b.y as i32, color, a));
        }
    }
}

fn artwork(song: &Track, covers: &Covers, fonts: &Fonts, pal: &[Color; 3]) -> RgbImage {
    if let Some(art) = covers
        .get(&song.cover)
        .filter(|im| im.width() > 0 && im.height() > 0)
    {
        let resized = image::imageops::resize(art, 264, 264, image::imageops::FilterType::Triangle);
        return image::DynamicImage::ImageRgba8(resized).into_rgb8();
    }
    let hash = song
        .title
        .bytes()
        .fold(0u32, |s, c| s.wrapping_mul(31).wrapping_add(c as u32));
    let accent = mix(pal[1], pal[2], (hash % 100) as f32 / 100.);
    let mut canvas = RgbImage::from_fn(264, 264, |x, y| {
        let u = x as f32 / 264.;
        let v = y as f32 / 264.;
        let a = (u * 9. + v * 6. + (hash % 20) as f32).sin();
        let b = ((u - 0.5).hypot(v - 0.5) * 25. - a * 1.3).cos();
        let k = (0.45 + 0.23 * a + 0.16 * b + 0.16 * u).clamp(0., 1.);
        Rgb(mix([12, 12, 35], accent, k))
    });
    light(&mut canvas, 132., 132., 165., [0, 2, 19], 0.72);
    let initials = song
        .title
        .split_whitespace()
        .filter_map(|s| s.chars().find(|c| c.is_alphanumeric()))
        .take(2)
        .collect::<String>()
        .to_uppercase();
    label(
        &mut canvas,
        &fonts.bold,
        &initials,
        (132., 132.),
        145.,
        231.,
        Align::Center,
        WHITE,
    );
    canvas
}
fn tile(im: &mut RgbImage, sprite: &RgbImage, x: f32, y: f32, size: f32, border: Color) {
    let r = size / 2.;
    let corner = (size * 0.16).clamp(3., 27.);
    let edge = (size * 0.017).clamp(1., 3.);
    let k = 264. / size;
    for j in (y - r).floor() as i32..(y + r).ceil() as i32 {
        for i in (x - r).floor() as i32..(x + r).ceil() as i32 {
            let dx = i as f32 - x;
            let dy = j as f32 - y;
            let ax = dx.abs() - r + corner;
            let ay = dy.abs() - r + corner;
            let d =
                corner - ((ax.max(0.).powi(2) + ay.max(0.).powi(2)).sqrt() + ax.max(ay).min(0.));
            if d <= 0. {
                continue;
            }
            let col = sprite
                .get_pixel(
                    (((dx + r) * k) as u32).min(263),
                    (((dy + r) * k) as u32).min(263),
                )
                .0;
            dot(
                im,
                i,
                j,
                mix(border, col, (d - edge).clamp(0., 1.)),
                d.min(1.),
            );
        }
    }
}

fn orbit_point(angle: f32, r: f32) -> (f32, f32, f32) {
    let (s, c) = angle.sin_cos();
    let (x, y) = (r * c, r * s * 0.78);
    // The same tilted disk projects the star field, dust, covers and links.
    (CX + x * 0.94 + y * 0.341, CY - x * 0.341 + y * 0.94, s)
}
fn curve(im: &mut RgbImage, a: (f32, f32), b: (f32, f32), c: Color, strength: f32) {
    let mut last = a;
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    for i in 1..=32 {
        let t = i as f32 / 32.;
        let bend = t * (1. - t) * 0.43;
        let next = (a.0 + dx * t + dy * bend, a.1 + dy * t - dx * bend);
        line(im, last, next, c, strength);
        if strength > 0.55 {
            line(
                im,
                (last.0 + 1., last.1 + 1.),
                (next.0 + 1., next.1 + 1.),
                c,
                strength * 0.5,
            )
        }
        last = next;
    }
}
struct Planet {
    art: RgbImage,
    moons: Vec<RgbImage>,
    gold: bool,
}
struct Scene {
    back: RgbImage,
    root: Option<RgbImage>,
    planets: Vec<Planet>,
    dust: Vec<(f32, f32, f32, Color)>,
    palette: [Color; 3],
    top: Vec<usize>,
}
fn identity(t: &Track) -> String {
    affinity::recording_key(t)
}

impl Scene {
    fn new(map: &Map, index: usize, covers: &Covers) -> Result<Self> {
        validate(map)?;
        let palette = PALETTES[index.min(2)];
        let [light_color, accent, cool] = palette;
        let fonts = Fonts::new();
        let mut seed = map.tracks[0]
            .title
            .bytes()
            .fold(32u32, |s, x| s.wrapping_mul(31).wrapping_add(x as u32));
        let mut rand = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed as f32 / u32::MAX as f32
        };
        let mut back = RgbImage::from_pixel(W, H, Rgb([7, 7, 21]));
        light(&mut back, 145., 725., 915., cool, 0.22);
        light(&mut back, 920., 868., 928., accent, 0.23);
        light(&mut back, CX, CY, 490., accent, 0.27);
        for _ in 0..1540 {
            let x = rand() * 1080.;
            let y = rand() * 1920.;
            if rand() < 0.021 && (390.0..=1260.0).contains(&y) {
                star(&mut back, x, y, 3. + rand() * 7., WHITE)
            } else {
                let strength = if (390.0..=1260.0).contains(&y) {
                    0.78
                } else {
                    0.27
                };
                light(
                    &mut back,
                    x,
                    y,
                    0.9 + rand() * 1.6,
                    WHITE,
                    rand() * strength,
                )
            }
        }
        for radius in [266., 380., 488.] {
            let mut last = orbit_point(0., radius);
            for j in 1..=365 {
                let p = orbit_point(j as f32 * TAU / 365., radius);
                line(&mut back, (last.0, last.1), (p.0, p.1), light_color, 0.19);
                last = p;
            }
        }
        let mut dust = Vec::new();
        for _ in 0..9600 {
            let r = 125. + rand() * 468.;
            let a = (r / 330.).ln() * 2.14
                + if rand() > 0.5 { PI } else { 0. }
                + (rand() + rand() - 1.) * 1.35;
            let col = mix(
                if rand() > 0.5 { cool } else { accent },
                WHITE,
                rand().powi(4),
            );
            dust.push((a, r, rand(), col));
        }
        let root = (!map.orbit).then(|| artwork(&map.tracks[0], covers, &fonts, &palette));
        let offset = usize::from(!map.orbit);
        let mut top = (offset..map.tracks.len().min(offset + 8)).collect::<Vec<_>>();
        if !map.orbit {
            top.sort_by(|&a, &b| map.scores[b].total_cmp(&map.scores[a]));
        }
        let lead = if map.orbit {
            None
        } else {
            top.iter().copied().find(|&i| {
                let m = affinity::compare(&map.tracks[0], &map.tracks[i], &map.weights);
                m.star && m.linked
            })
        };

        let mut used = map.tracks.iter().map(identity).collect::<HashSet<_>>();
        let mut bundled = catalog::load();
        let mut planets = Vec::new();
        for (i, t) in map.tracks.iter().enumerate().skip(offset).take(8) {
            let gold = lead == Some(i);
            let art = artwork(t, covers, &fonts, &palette);
            // Generate only musical neighbors. No random songs stand in for missing matches.
            bundled.push(t.clone());
            let choices = affinity::rank(&bundled, bundled.len() - 1, &map.weights, 0, false, 128);
            bundled.pop();
            let mut moons = Vec::new();
            for (idx, _) in choices {
                if let Some(candidate) = bundled.get(idx).filter(|s| used.insert(identity(s))) {
                    moons.push(artwork(candidate, covers, &fonts, &palette));
                    if moons.len() == 12 {
                        break;
                    }
                }
            }
            planets.push(Planet { art, moons, gold });
        }
        top.truncate(3);
        lettering(&mut back, map, &fonts, &palette, &planets, &top);
        Ok(Self {
            back,
            root,
            planets,
            dust,
            palette,
            top: top.iter().map(|i| i - offset).collect(),
        })
    }

    fn frame(&self, t: f32) -> RgbImage {
        let mut image = self.back.clone();
        let [light_color, accent, cool] = self.palette;
        let phase = -1.34 * t;
        let zoom = 1. + 0.06 * t * t * (3. - 2. * t);
        for &(a, r, s, c) in &self.dust {
            let (x, y, z) = orbit_point(a + phase, r * zoom);
            light(
                &mut image,
                x,
                y,
                (1. + 2.1 * s.powi(4)) * (1. + 0.24 * z),
                c,
                (0.18 + 0.6 * s) * ((620. - r) / 140.).min(1.),
            );
        }
        let n = self.planets.len();
        let mut visible = Vec::new();
        for (i, p) in self.planets.iter().enumerate() {
            let a = phase + TAU * (i as f32 + 0.42) / n as f32;
            let (x, y, z) = orbit_point(a, 365. * zoom);
            let color = if p.gold { GOLD } else { light_color };
            curve(
                &mut image,
                (CX, CY),
                (x, y),
                color,
                if p.gold { 0.92 } else { 0.52 },
            );
            for (j, moon) in p.moons.iter().enumerate() {
                let lane = if j < 5 { 0. } else { 1. };
                let count = if j < 5 { 5. } else { 7. };
                let b = a + ((j as f32 - lane * 5. + 0.5) / count - 0.5) * TAU / n as f32 * 0.90;
                let (mx, my, mz) = orbit_point(b, (471. + lane * 52.) * zoom);
                curve(&mut image, (x, y), (mx, my), cool, 0.24);
                tile(
                    &mut image,
                    moon,
                    mx,
                    my,
                    (28. + 5. * mz) * zoom,
                    mix(cool, WHITE, 0.3),
                );
            }
            visible.push((i, x, y, z));
        }
        visible.sort_by(|a, b| a.3.total_cmp(&b.3));
        for (i, x, y, z) in visible {
            let p = &self.planets[i];
            let emphasis = self
                .top
                .iter()
                .position(|v| *v == i)
                .map(|j| {
                    let u = (t * self.top.len() as f32 - j as f32).clamp(0., 1.);
                    (u * PI).sin().powi(2)
                })
                .unwrap_or(0.);
            let size = (if p.gold { 124. } else { 104. } + z * 10. + 18. * emphasis) * zoom;
            let c = if p.gold { GOLD } else { light_color };
            light(&mut image, x, y, size * 1.16, c, 0.42 + 0.4 * emphasis);
            tile(&mut image, &p.art, x, y, size, c);
            if p.gold {
                star(&mut image, x + size * 0.42, y - size * 0.42, 25., GOLD)
            }
        }
        if let Some(root) = &self.root {
            let size = if n == 0 { 336. } else { 212. };
            light(&mut image, CX, CY, 217., accent, 0.71);
            light(&mut image, CX, CY, 181., WHITE, 0.65);
            tile(&mut image, root, CX, CY, size * zoom, WHITE);
        } else {
            light(&mut image, CX, CY, 265., [255, 128, 22], 0.89);
            light(&mut image, CX, CY, 174., GOLD, 1.);
            for j in -103..=103 {
                for i in -103..=103 {
                    let (x, y) = (i as f32, j as f32);
                    let r = (x * x + y * y).sqrt() / 100.;
                    let flare = (x * 0.11 + phase).sin() * (y * 0.12 + phase).cos();
                    let c = mix(
                        [255, 249, 214],
                        [255, 151, 44],
                        (r.powi(3) + flare * 0.09).clamp(0., 1.),
                    );
                    dot(
                        &mut image,
                        CX as i32 + i,
                        CY as i32 + j,
                        c,
                        ((1. - r) * 60.).clamp(0., 1.),
                    );
                }
            }
        }
        image
    }
}

thread_local! {static ENGLISH:std::cell::Cell<bool>=const{std::cell::Cell::new(false)};}
/// Set on the export worker before drawing to keep concurrent exports independent.
pub fn set_english(english: bool) {
    ENGLISH.set(english);
}

fn lettering(
    im: &mut RgbImage,
    map: &Map,
    f: &Fonts,
    pal: &[Color; 3],
    planets: &[Planet],
    top: &[usize],
) {
    let [light_color, _, _] = *pal;
    let en = ENGLISH.get();
    let tr = |es, en_text| if en { en_text } else { es };
    let (title, subtitle, kind) = if map.orbit {
        let songs = map.tracks.len();
        let artists = map
            .tracks
            .iter()
            .map(|t| t.artist.to_lowercase())
            .collect::<HashSet<_>>()
            .len();
        let s = match songs {
            1 => tr("canción", "song"),
            _ => tr("canciones", "songs"),
        };
        let a = match artists {
            1 => tr("artista", "artist"),
            _ => tr("artistas", "artists"),
        };
        (
            tr("Mi órbita", "My orbit"),
            format!("{songs} {s}   ·   {artists} {a}"),
            tr("MI MÚSICA", "MY MUSIC"),
        )
    } else {
        (
            map.tracks[0].title.as_str(),
            map.tracks[0].artist.clone(),
            tr("MI GALAXIA", "MY GALAXY"),
        )
    };
    for y in -40..=40 {
        for x in -40..=40 {
            let r = (x as f32).hypot(y as f32);
            let wave = (x as f32 * 0.12).sin() * 13.;
            let stroke = (2.4 - (r - 32.).abs()).clamp(0., 1.);
            if stroke > 0. {
                dot(im, 104 + x, 129 + y, light_color, stroke)
            }
            if x.abs() < 24 {
                dot(
                    im,
                    104 + x,
                    129 + y,
                    light_color,
                    (3.1 - (y as f32 - wave).abs()).clamp(0., 1.),
                );
            }
            if (x - 23) * (x - 23) + (y + 22) * (y + 22) < 49 {
                dot(im, 104 + x, 129 + y, pal[2], 1.);
            }
        }
    }
    label(
        im,
        &f.bold,
        "sonexo",
        (156., 126.),
        70.,
        245.,
        Align::Left,
        WHITE,
    );
    label(
        im,
        &f.bold,
        kind,
        (1004., 132.),
        34.,
        480.,
        Align::Right,
        light_color,
    );
    label(
        im,
        &f.bold,
        title,
        (CX, 263.),
        84.,
        934.,
        Align::Center,
        WHITE,
    );
    label(
        im,
        &f.regular,
        &subtitle,
        (CX, 342.),
        48.,
        927.,
        Align::Center,
        SOFT,
    );
    let y0 = 1355. + (3 - top.len()) as f32 * 44.;
    if !top.is_empty() {
        let heading = if map.orbit {
            tr("EN MI ÓRBITA", "IN MY ORBIT")
        } else {
            tr("MAYOR AFINIDAD", "CLOSEST MATCHES")
        };
        label(
            im,
            &f.bold,
            heading,
            (82., y0),
            32.,
            612.,
            Align::Left,
            light_color,
        );
        line(im, (82., y0 + 35.), (997., y0 + 35.), light_color, 0.26);
    }
    for (j, &i) in top.iter().enumerate() {
        let t = &map.tracks[i];
        let planet = &planets[i - usize::from(!map.orbit)];
        let c = if planet.gold { GOLD } else { light_color };
        let y = y0 + 102. + j as f32 * 110.;
        let width = if map.orbit { 728. } else { 585. };
        label(
            im,
            &f.bold,
            &format!("{:02}", j + 1),
            (82., y),
            36.,
            58.,
            Align::Left,
            c,
        );
        tile(im, &planet.art, 191., y, 80., c);
        label(
            im,
            &f.bold,
            &t.title,
            (259., y - 19.),
            43.,
            width,
            Align::Left,
            WHITE,
        );
        label(
            im,
            &f.regular,
            &t.artist,
            (259., y + 23.),
            34.,
            width,
            Align::Left,
            SOFT,
        );
        if !map.orbit {
            label(
                im,
                &f.bold,
                &format!("{:.0}%", map.scores[i]),
                (994., y),
                47.,
                130.,
                Align::Right,
                c,
            );
        }
    }
    for side in [-1., 1.] {
        line(
            im,
            (CX + side * 305., 1798.),
            (CX + side * 132., 1798.),
            light_color,
            0.38,
        );
        star(im, CX + side * 126., 1798., 12., light_color);
    }
    label(
        im,
        &f.bold,
        "sonexo.app",
        (CX, 1797.),
        37.,
        202.,
        Align::Center,
        WHITE,
    );
}

pub fn preview_with(map: &Map, palette: usize, covers: &Covers) -> Result<RgbImage> {
    let frame = Scene::new(map, palette, covers)?.frame(0.);
    Ok(image::imageops::resize(
        &frame,
        432,
        768,
        image::imageops::FilterType::Triangle,
    ))
}

pub fn image_with(path: &Path, map: &Map, palette: usize, covers: &Covers) -> Result<()> {
    let frame = Scene::new(map, palette, covers)?.frame(0.);
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 94)
        .encode_image(&frame)
        .map_err(|e| e.to_string())?;
    fs::write(path, out).map_err(|e| e.to_string())
}

const ENCODER: &str = "MP4 requires FFmpeg and libx264 / MP4 requiere FFmpeg y libx264";
const BAD_AUDIO: &str = "Choose 15 s of audible local audio / Elige 15 s de audio local con sonido";
const CANCELLED: &str = "Canceled / Cancelado";
fn ffmpeg() -> Command {
    let mut cmd = Command::new("ffmpeg");
    cmd.args(["-v", "error", "-nostdin"]).stdin(Stdio::null());
    cmd
}
fn audio_input(cmd: &mut Command, file: &Path, start: f32) {
    cmd.args([
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "wav,mp3,ogg,mov,flac,aac,aiff,matroska,webm",
        "-ss",
        &format!("{start:.3}"),
        "-i",
    ])
    .arg(file);
}
fn check_audio(path: &Path, start: f32) -> Result<std::path::PathBuf> {
    if !path.is_file() || !(0.0..=86_400.).contains(&start) {
        return Err(BAD_AUDIO.into());
    }
    let path = path.canonicalize().map_err(|_| BAD_AUDIO)?;
    let mut probe = ffmpeg();
    audio_input(&mut probe, &path, start);
    let samples = probe
        .args([
            "-map", "0:a:0", "-t", "15", "-ar", "8000", "-ac", "1", "-f", "s16le", "pipe:1",
        ])
        .output()
        .map_err(|_| ENCODER)?;
    if !samples.status.success()
        || samples.stdout.len() < 239_200
        || !samples
            .stdout
            .chunks_exact(2)
            .any(|v| i16::from_le_bytes([v[0], v[1]]).unsigned_abs() > 32)
    {
        return Err(BAD_AUDIO.into());
    }
    Ok(path)
}

// Keep the destination untouched on failure or cancellation. FFmpeg receives
// frames via stdin. No shell, playlist uploads, stream access or window capture.
pub fn video_with(
    path: &Path,
    map: &Map,
    palette: usize,
    audio: Option<(&Path, f32)>,
    progress: &AtomicUsize,
    covers: &Covers,
) -> Result<()> {
    let cancelled = || progress.load(Ordering::Acquire) == usize::MAX;
    if cancelled() {
        return Err(CANCELLED.into());
    }
    let scene = Scene::new(map, palette, covers)?;
    let mut cmd = ffmpeg();
    cmd.args([
        "-f",
        "rawvideo",
        "-pixel_format",
        "rgb24",
        "-video_size",
        "1080x1920",
        "-framerate",
        "30",
        "-i",
        "pipe:0",
    ]);
    if let Some((src, start)) = audio {
        let file = check_audio(src, start)?;
        if path.canonicalize().ok().as_ref() == Some(&file) {
            return Err(BAD_AUDIO.into());
        }
        audio_input(&mut cmd, &file, start);
        cmd.args([
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-af",
            "afade=t=out:st=14.8:d=0.2",
        ]);
    } else {
        cmd.arg("-an");
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let tmp = path.with_file_name(format!(".sonexo-{}-{now}.mp4", std::process::id()));
    if tmp.exists() {
        return Err(ENCODER.into());
    }
    let mut child = cmd
        .args([
            "-map_metadata",
            "-1",
            "-c:v",
            "libx264",
            "-threads",
            "4",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-t",
            "15",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-n",
            "-f",
            "mp4",
        ])
        .arg(&tmp)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| ENCODER)?;
    let encoded = (|| -> Result<()> {
        let mut pipe = child.stdin.take().ok_or(ENCODER)?;
        for i in 0..450 {
            if cancelled() {
                return Err(CANCELLED.into());
            }
            pipe.write_all(scene.frame(i as f32 / 449.).as_raw())
                .map_err(|_| ENCODER)?;
            let _ = progress.fetch_update(Ordering::AcqRel, Ordering::Acquire, |old| {
                (old != usize::MAX).then_some(i * 100 / 450)
            });
        }
        drop(pipe);
        let status = child.wait().map_err(|_| ENCODER)?;
        if cancelled() {
            return Err(CANCELLED.into());
        }
        if !status.success() {
            return Err(ENCODER.into());
        }
        fs::rename(&tmp, path).map_err(|e| e.to_string())?;
        progress.store(100, Ordering::Release);
        Ok(())
    })();
    if encoded.is_err() {
        let _ = child.kill();
        let _ = child.wait();
        let _ = fs::remove_file(tmp);
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Map {
        let mut songs = catalog::load();
        songs.truncate(1);
        Map {
            name: "Test".into(),
            orbit: false,
            tracks: songs,
            scores: vec![100.],
            weights: affinity::PRESETS[0],
        }
    }

    #[test]
    fn cancellation_never_needs_an_encoder() {
        let progress = AtomicUsize::new(usize::MAX);
        let result = video_with(
            Path::new("unused.mp4"),
            &sample(),
            0,
            None,
            &progress,
            &Covers::new(),
        );
        assert_eq!(result, Err(CANCELLED.to_string()));
    }

    #[test]
    fn offline_story_is_a_portrait_jpeg() {
        let path = std::env::temp_dir().join(format!("sonexo-{}-poster.jpg", std::process::id()));
        image_with(&path, &sample(), 0, &Covers::new()).unwrap();
        let dimensions = image::image_dimensions(&path).unwrap();
        fs::remove_file(path).unwrap();
        assert_eq!(dimensions, (1080, 1920));
    }

    #[test]
    #[ignore = "requires FFmpeg with libx264 and ffprobe"]
    fn mp4_contains_exactly_fifteen_seconds() {
        let path = std::env::temp_dir().join(format!("sonexo-{}-story.mp4", std::process::id()));
        let progress = AtomicUsize::new(0);
        video_with(&path, &sample(), 1, None, &progress, &Covers::new()).unwrap();
        assert_eq!(progress.load(Ordering::Acquire), 100);
        let probe = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "stream=width,height,duration,r_frame_rate,nb_frames",
                "-of",
                "json",
            ])
            .arg(&path)
            .output()
            .unwrap();
        fs::remove_file(path).unwrap();
        let info: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
        let streams = info["streams"].as_array().unwrap();
        assert_eq!(streams.len(), 1);
        assert_eq!(streams[0]["width"], 1080);
        assert_eq!(streams[0]["height"], 1920);
        assert_eq!(streams[0]["duration"], "15.000000");
        assert_eq!(streams[0]["r_frame_rate"], "30/1");
        assert_eq!(streams[0]["nb_frames"], "450");
    }
}
