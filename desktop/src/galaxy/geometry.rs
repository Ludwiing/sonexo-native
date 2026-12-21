//! Native projection of Sonexo's flat slots and tilted disk. The initial
//! distance order is determined before rotation, never while dragging.
//! Geometry adapted from sr3m/sonexo, map/{network,layout} and explore3d (MIT).
use super::*;
mod depth;

pub(super) const PITCH: f32 = 0.24;
/// sonexo.app's initialTilt: the opening inclination of the disk.
pub(super) fn initial_tilt(h: f32) -> f32 {
    if h < 460. {
        0.16
    } else {
        PITCH
    }
}
pub(super) fn stage(bounds: Rect, player: f32) -> Rect {
    let top = if bounds.height() <= 500. {
        46.
    } else if bounds.width() <= 680. {
        52.
    } else {
        58.
    };
    let bottom = if player > 0. { player + 12. } else { 0. };
    Rect::from_min_max(
        bounds.min + vec2(0., top),
        bounds.max - vec2(0., bottom.min((bounds.height() - top - 180.).max(0.))),
    )
}

#[derive(Clone, Copy)]
pub(super) struct Camera {
    pub stage: Rect,
    pub origin: Pos2,
    pub pitch: f32,
    pub spin: f32,
    /// sonexo.app's orbit shear: each point of the disk turns by a slightly
    /// different angle, so neighbors bunch and spread slowly.
    pub shear: f32,
    pub phase: f32,
    pub zoom: f32,
    pub cover: f32,
    pub center_size: f32,
    pub radius: Vec2,
    pub shift: f32,
    pub flat: bool,
    pub orbit_depth: f32,
    /// The outermost ring that may show on the song map.
    pub reveal: f32,
}

#[derive(Clone, Copy)]
pub(super) struct Projection {
    pub at: Pos2,
    pub gain: f32,
    pub depth: f32,
}

fn smooth(t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

/// The song map rocks between ±35°, starting from its opening tilt, like
/// sonexo.app's advanceTilt: 0.135 rad per unit of orbit time.
pub(super) fn auto_tilt(base: f32, time: f32) -> f32 {
    let max = 35f32.to_radians();
    max * ((base / max).clamp(-1., 1.).asin() + time * 0.135).sin()
}

impl Galaxy {
    pub(super) fn camera(&self, stage: Rect) -> Camera {
        let w = stage.width();
        let h = stage.height();
        let short = h < 430.;
        let compact = h < 580. || w < 790.;
        let cover = if short {
            (h * 0.18).clamp(38., 74.)
        } else if compact {
            (h * 0.151).min(w * 0.102).min(98.)
        } else {
            (h * 0.126).min(w * 0.091).min(128.).floor() * 1.05
        }
        .round();
        let center_size = if short {
            (h * 0.245).clamp(45., 98.)
        } else if compact {
            (w * 0.172).min(h * 0.218).min(151.)
        } else {
            (w * 0.168).min(h * 0.209).min(198.)
        }
        .round();
        // The zoom-out over the song: 65% at mid-song, 50% on a narrow window.
        let peak: f32 = if w < 681. { 0.50 } else { 0.65 };
        // As orbitZoom, the peak is measured from the chosen zoom when the
        // map is zoomed out, and from the opening zoom when it is zoomed in,
        // so a zoomed-in map still pulls back to the same 65%.
        let e = self.expansion;
        let zoom = if self.zoom > 1. {
            self.zoom.powf(1. - e) * peak.powf(e)
        } else {
            self.zoom * peak.powf(e)
        };
        // While the map pulls back, only one more ring (two on a narrow
        // window) enters beyond the rings the chosen zoom already shows.
        let reveal = if self.expansion > 0. {
            let level = (self.zoom.ln() / 0.73_f32.ln()).max(0.);
            (level + 0.56).floor() + if w < 681. { 2. } else { 1. }
        } else {
            f32::INFINITY
        };
        let cy = (h * if short {
            0.385
        } else if compact {
            0.421
        } else {
            0.442
        })
        .round();
        let shift = h * 0.5 - cy - if short { 17. } else { 15. };
        let origin = pos2(
            stage.center().x.round(),
            stage.top() + h * 0.5 + (cy - h * 0.5) * zoom.min(1.),
        ) + self.pan;
        let rx = (w * 0.28).max(w * 0.5 - (w * 0.087).max(cover * 0.51 + 30.));
        let pad = if h < 460. {
            50.
        } else if compact {
            74.
        } else {
            94.
        };
        let ry = (h * 0.22).max(h * 0.5 - pad - cover * 0.48);
        let base = initial_tilt(h);
        let tilt = auto_tilt(base, self.phase);
        let wave = self.phase * TAU / 120.;
        let (pitch, spin, shear) = if self.three_d {
            (
                self.pitch - PITCH + tilt,
                self.spin + 0.12 * wave.sin(),
                (0.07 * (1.25 * wave).sin()).clamp(-0.22, 0.22),
            )
        } else {
            // The flat map turns by the flat orbit matrix in layout().
            (0., 0., 0.)
        };
        Camera {
            stage,
            origin,
            pitch,
            spin,
            shear,
            phase: self.phase,
            zoom,
            cover,
            center_size,
            radius: vec2(rx, ry),
            shift,
            flat: !self.three_d,
            orbit_depth: f32::from(self.three_d),
            reveal,
        }
    }
}

impl Camera {
    pub(super) fn edge(&self) -> f32 {
        smooth((self.pitch.sin().abs() - 0.48) / 0.52)
    }
    pub fn project(&self, local: Vec2, z: f32) -> Projection {
        self.vector(local, z, self.radius * self.zoom, 0.)
    }
    fn vector(&self, local: Vec2, z: f32, radius: Vec2, shift: f32) -> Projection {
        let (s, c) = self.spin.sin_cos();
        let x = local.x * c - local.y * s;
        let y = local.x * s + local.y * c;
        let (sin, cos) = self.pitch.sin_cos();
        let depth = y * sin + z * cos;
        let up = y * cos - z * sin;
        let gain = 1. / (1. - 0.06 * depth.clamp(-8., 8.));
        let spread = if self.flat {
            0.
        } else {
            0.12 + (0.5 + 2. * up).clamp(0., 1.)
                * if self.stage.width() <= 680. {
                    0.70
                } else {
                    0.30
                }
        };
        let screen = vec2(
            x * (1. + spread * y * y).sqrt(),
            up * (1. + spread * x * x).sqrt(),
        ) * gain;
        Projection {
            at: self.origin + radius * screen + vec2(0., shift),
            gain,
            depth,
        }
    }
    pub fn on_disk(self, slot: Slot) -> Projection {
        let theta = slot.theta;
        let z = 0.12 * (2. * theta + 0.52 - slot.band * 0.61).sin();
        let lift = z * 1.9 + 0.11 * (theta * 3. - slot.band * 0.83).cos();
        let radial = (1. - z * z).sqrt();
        let height = z + self.edge() * lift;
        let spin = self.spin + self.shear * shear_drift(theta, slot.band);
        // A crossing orbit tilts toward the vertical and loses its relief,
        // so its planet goes straight through the center.
        let passage = slot.passage.clamp(0., 1.);
        let pitch = self.pitch + (PI / 2. - self.pitch) * passage;
        let cam = Camera {
            spin,
            pitch,
            ..self
        };
        cam.vector(
            Vec2::angled(theta) * radial,
            height * (1. - passage),
            slot.radius,
            slot.shift * (1. - passage),
        )
    }
    pub fn action_center(&self, b: Body) -> Pos2 {
        let h = self.stage.height();
        let gap = if h < 430. {
            82.
        } else if h < 560. {
            95.
        } else {
            107.
        };
        let mut p = b.rect.center_bottom() + vec2(0., gap);
        p.y = p.y.min(self.stage.bottom() - 22.);
        p
    }
}

#[derive(Clone, Copy, Default)]
pub(super) struct Slot {
    pub theta: f32,
    pub band: f32,
    pub radius: Vec2,
    pub shift: f32,
    /// How far a crossing orbit has swung toward the vertical, so that its
    /// planet passes in front of and through the center, as on sonexo.app.
    pub passage: f32,
}
impl Slot {
    pub fn blend(self, to: Slot, t: f32) -> Slot {
        let sweep = (to.theta - self.theta + PI).rem_euclid(TAU) - PI;
        Slot {
            theta: self.theta + sweep * t,
            band: self.band + (to.band - self.band) * t,
            radius: self.radius + (to.radius - self.radius) * t,
            shift: self.shift + (to.shift - self.shift) * t,
            passage: self.passage + (to.passage - self.passage) * t,
        }
    }
}

#[derive(Clone, Copy)]
pub(super) struct Body {
    pub world: Vec2,
    pub depth: f32,
    pub rect: Rect,
    pub opacity: f32,
    pub primary: bool,
    pub slot: Option<Slot>,
    pub track: Option<orbits::Track>,
    /// The orbit as laid out. A planet gliding to a new lane or slot moves
    /// on a rescaled copy of `track`; its ring is still drawn from this one,
    /// so the other planets of the lane stay on the drawn ring.
    pub ring: Option<orbits::Track>,
    /// Room between a planet's cover and its title, so the title sits
    /// below its moon ring as on sonexo.app (`--label-gap`).
    pub label_gap: f32,
}

fn flat_slots(cam: Camera, count: usize) -> Vec<Vec2> {
    let w = cam.stage.width();
    let h = cam.stage.height();
    let cy = if h < 430. {
        h * 0.385
    } else if h < 580. || w < 790. {
        h * 0.421
    } else {
        h * 0.442
    };
    let high = (h * 0.182).max((if w < 900. { 65. } else { 77. }) + cam.cover * 0.53);
    let lower = (h * 0.761).min(h - 121. - cam.cover * 0.5);
    let wide = w.min(1810.);
    let mut positions = vec![
        vec2(-0.199 * wide, high + 12. - cy),
        vec2(0.187 * wide, high - 1. - cy),
        vec2(-0.372 * wide, h * 0.389 - cy),
        vec2(0.379 * wide, h * 0.392 - cy),
        vec2(-0.181 * wide, lower - cy),
        vec2(0.189 * wide, lower - 12. - cy),
        vec2(-0.355 * wide, h * 0.655 - cy),
        vec2(0.36 * wide, h * 0.684 - cy),
    ];
    if h < 580. || w < 790. {
        let upper = -(cy - 0.20 * h);
        let bottom = 0.715 * h - cy;
        positions = vec![
            vec2(-w * 0.215, upper),
            vec2(w * 0.215, upper),
            vec2(-w * 0.385, -0.09 * h),
            vec2(w * 0.385, -0.09 * h),
            vec2(-w * 0.215, bottom),
            vec2(w * 0.215, bottom),
            vec2(-w * 0.37, h * 0.22),
            vec2(w * 0.37, h * 0.22),
        ];
    }
    if count == 4 {
        positions = vec![positions[0], positions[1], positions[4], positions[5]]
    } else if count <= 2 {
        positions = vec![vec2(0.29 * w, 0.), vec2(-0.29 * w, 0.)]
    }
    positions.truncate(count);
    positions.sort_by(|a, b| a.length_sq().total_cmp(&b.length_sq()));
    positions
}

// Each disk is sampled once at rest to assign the nearest positions to the
// highest scores. Movement never changes queue order or a node's identity.
fn ranked_angles(cam: Camera, count: usize) -> Vec<(usize, f32)> {
    if count == 1 {
        return vec![(0, 0.)];
    }
    let count = if count == 3 { 4 } else { count };
    let step = TAU / count as f32;
    let phase = if count % 4 == 0 {
        0.5
    } else if count % 2 == 1 {
        -0.25
    } else {
        0.
    };
    let front = Camera {
        pitch: if cam.stage.height() < 460. {
            0.16
        } else {
            PITCH
        },
        spin: 0.,
        shear: 0.,
        ..cam
    };
    let mut slots = (0..count)
        .map(|i| {
            let theta = -PI + step * (i as f32 + phase);
            let site = Slot {
                theta,
                radius: cam.radius,
                shift: cam.shift,
                ..Default::default()
            };
            let d = front.on_disk(site).at.distance_sq(cam.origin);
            (d, i, theta)
        })
        .collect::<Vec<_>>();
    slots.sort_by(|a, b| a.0.total_cmp(&b.0));
    slots.into_iter().map(|(_, i, t)| (i, t)).collect()
}
/// The share of the shear each point of a ring receives, sonexo.app's
/// orbitSample drift. It changes along the ring and from ring to ring.
pub(super) fn shear_drift(theta: f32, band: f32) -> f32 {
    0.38 * (1.57 * band + 0.61).cos() + 0.62 * (theta + 0.37 - 0.83 * band).sin()
}

/// sonexo.app's planetEase: sway and breathing fade in over the first two
/// units of orbit time, also after a jump back before the start.
pub(super) fn planet_ease(time: f32) -> f32 {
    smooth((time.abs() / 2.).min(1.))
}

/// How far a planet has turned and how far it reaches, after sonexo.app's
/// planetMotion (explore3d.js). Each ring stays round and centered while
/// its planets sway and breathe at their own rhythm. Outer rings are
/// slower, and the sway is bounded by the spacing so that neighbors never
/// overtake each other. The angle decreases: the map turns
/// counter-clockwise. Returns the turn, the radius factor and the ease.
pub(super) fn planet_motion(time: f32, index: usize, depth: f32, count: usize) -> (f32, f32, f32) {
    let phase = (index as f32 + 1.) * 2.399963 + depth * 0.83;
    let speed = 0.21 / (1. + depth * 0.42);
    let wave = 0.25 + 0.12 * phase.cos();
    let swing = speed.min(1. / count.max(1) as f32);
    let ease = planet_ease(time);
    let turn = -(speed * time + swing * (wave * time + phase).sin() * ease);
    let radius = if ease > 0. {
        1. + ease * (0.012 * (phase + time * 0.19).cos() - 0.016)
    } else {
        1.
    };
    (turn, radius, ease)
}

/// How many songs the song map's outer ring holds on this stage, as
/// sonexo.app's branchSlots for the first outer ring: 7 to 19, or 5 to 11
/// on a narrow window.
pub(super) fn ring_slots(stage: Rect) -> usize {
    branch_slots(stage, true)
}

fn branch_slots(stage: Rect, first: bool) -> usize {
    let (w, h) = (stage.width(), stage.height());
    let (low, high) = if w < 681. { (5., 11.) } else { (7., 19.) };
    let reserve = if first { 3. } else { 0. };
    (((w + h) / 132.).round() - reserve).clamp(low, high) as usize
}

/// The outer ring's evenly spaced places. Records are taken around the ring
/// in the order of their parents' resting angles, and the ring is turned so
/// that each lands as near its parent as the even spacing allows. Returns
/// each shown record's node index, its resting angle and the ring's count.
fn outer_ring(
    cam: Camera,
    nodes: &[Node],
    homes: &[f32],
    ranks: &[usize],
) -> (Vec<(usize, f32)>, usize) {
    let mut outer: Vec<usize> = (1..nodes.len())
        .filter(|&i| nodes[i].layer == 0 && nodes[i].parent != 0 && nodes[i].parent < i)
        .collect();
    outer.truncate(ring_slots(cam.stage));
    let count = outer.len();
    if count == 0 {
        return (vec![], 0);
    }
    let home = |i: usize| {
        let parent = nodes[i].parent;
        if parent == 0 || nodes[parent].parent != 0 || homes.is_empty() {
            0.
        } else {
            homes[ranks[parent] % homes.len()].rem_euclid(TAU)
        }
    };
    // A stable order: by the parent's angle, then by node order.
    outer.sort_by(|&a, &b| home(a).total_cmp(&home(b)).then(a.cmp(&b)));
    let step = TAU / count as f32;
    // The turn that brings the places nearest their parents overall.
    let (sin, cos) = outer.iter().enumerate().fold((0., 0.), |(s, c), (k, &i)| {
        let off = home(i) - k as f32 * step;
        (s + off.sin(), c + off.cos())
    });
    let start = if sin == 0. && cos == 0. {
        0.
    } else {
        sin.atan2(cos)
    };
    let places = outer
        .into_iter()
        .enumerate()
        .map(|(k, i)| (i, start + k as f32 * step))
        .collect();
    (places, count)
}

/// sonexo.app's flat orbit matrix: in 2D the map turns, skews and squashes
/// slightly around the center while covers stay upright.
pub(super) fn flat_matrix(w: f32, h: f32, wave: f32) -> [f32; 4] {
    let amplitude = 0.055_f32.min(0.08 * w / h).min(0.08 * h / w);
    let turn = amplitude * wave.sin();
    let skew = 0.38 * amplitude * (wave * 1.25).sin();
    let tilt = 1. - 0.035 * (0.75 * wave).sin();
    let (s, c) = turn.sin_cos();
    [c, (s + skew) * tilt, -s + skew, c * tilt]
}
fn apply(m: [f32; 4], v: Vec2) -> Vec2 {
    vec2(m[0] * v.x + m[2] * v.y, m[1] * v.x + m[3] * v.y)
}

pub(super) fn layout(mut cam: Camera, nodes: &[Node], orbit: bool) -> Vec<Body> {
    let mut primary = vec![];
    let mut counts = vec![0usize; nodes.len()];
    let mut ranks = vec![0usize; nodes.len()];
    for (i, node) in nodes.iter().enumerate().skip(1) {
        if node.parent == 0 || node.parent >= i {
            primary.push(i)
        } else if !orbit || node.layer == 0 {
            ranks[i] = counts[node.parent];
            counts[node.parent] += 1;
        }
    }
    let n = primary.len();
    let score = |i: usize| nodes[i].score.unwrap_or(0.);
    if !orbit {
        primary.sort_by(|&a, &b| score(b).total_cmp(&score(a)))
    }
    for (rank, &i) in primary.iter().enumerate() {
        ranks[i] = rank
    }
    if orbit {
        return orbits::system(cam, nodes, n, &ranks, &counts);
    }
    let deepest = nodes.iter().map(|n| n.layer).max().unwrap_or(0);
    if deepest >= 2 {
        // A playing song can pull the camera farther out than the last
        // available layer. Keep the final ring at the viewport edge.
        cam.zoom = cam.zoom.max(0.73_f32.powi(deepest as i32));
    }
    let level = cam.zoom.ln() / 0.73_f32.ln();
    let min = primary.last().map(|&i| score(i)).unwrap_or(0.);
    let max = primary.first().map(|&i| score(i)).unwrap_or(0.);
    let angles = ranked_angles(cam, n.min(8));
    let flat = flat_slots(cam, n.min(8));
    let slots = if n.min(8) == 3 { 4 } else { n.min(8) };
    let (w, h) = (cam.stage.width().max(1.), cam.stage.height().max(1.));
    // One or two orbits of the first ring cross the center, except on a
    // short narrow window where the ring already passes close to it.
    let crossing = |k: usize| {
        slots >= 4 && (w > 680. || h >= 500.) && (k == 0 || (slots >= 6 && k == slots / 2))
    };
    // Where each first-ring planet rests, as an angle on the outer ellipse.
    let homes: Vec<f32> = if cam.flat {
        flat.iter()
            .map(|p| (p.y / (0.342 * h)).atan2(p.x / (0.448 * w)))
            .collect()
    } else {
        angles.iter().map(|a| a.1).collect()
    };
    let (outer, outer_count) = outer_ring(cam, nodes, &homes, &ranks);
    let branches = depth::places(cam, level, nodes, &outer);
    // Positions in 2D are turned by the flat orbit matrix around the center.
    let matrix = flat_matrix(w, h, cam.phase * TAU / 120.);
    let flat_at = |offset: Vec2| {
        let local = apply(matrix, offset * cam.zoom) / cam.radius;
        cam.vector(local, 0., cam.radius, 0.)
    };
    let mut result: Vec<Body> = Vec::with_capacity(nodes.len());
    for (i, node) in nodes.iter().enumerate() {
        let parent = if node.parent < i { node.parent } else { 0 };
        let rank = ranks[i];
        let primary = parent == 0;
        let mut slot = None;
        let mut opacity = 1.;
        let (world, mut q, mut side) = if i == 0 {
            let size = cam.center_size * cam.zoom.clamp(0.32, 1.0);
            (Vec2::ZERO, cam.project(Vec2::ZERO, 0.), size)
        } else if primary {
            if deepest >= 2 {
                opacity = depth::retained(level, 0.);
            }
            let strength = if max > min {
                ((score(i) - min) / (max - min)).clamp(0., 1.)
            } else {
                0.
            };
            let pull = if h < 580. || w < 681. { 0.09 } else { 0.19 };
            let reach = 1. - pull * strength;
            let cover = cam.cover
                * if min == max {
                    1.
                } else {
                    0.68 + 0.32 * strength
                };
            let layer = rank / 8;
            let layer_radius = 1. + layer as f32 * 0.9;
            let (k, theta) = angles[rank % 8];
            let (turn, radial, ease) = planet_motion(cam.phase, i - 1, layer as f32, slots);
            if cam.flat && layer == 0 {
                // sonexo.app's flatPlanets: each planet turns around the
                // center on an ellipse proportional to the stage, and the
                // first ring is drawn in toward a comfortable reach.
                let at = flat[rank] * reach;
                let norm = vec2(at.x / w, at.y / h);
                let angle = norm.y.atan2(norm.x);
                let length = norm.length();
                let pulled = length.min((0.49 - cover / (2. * w.min(h))).max(0.28));
                let r = (length + (pulled - length) * ease) * radial;
                let offset = vec2(w * r * (angle + turn).cos(), h * r * (angle + turn).sin());
                (
                    Vec2::angled(theta + turn) * reach,
                    flat_at(offset),
                    cover * cam.zoom,
                )
            } else {
                let t = theta + turn + layer as f32 * 0.3;
                let scale = reach * cam.zoom * radial * layer_radius;
                let site = Slot {
                    theta: t,
                    band: layer as f32,
                    radius: cam.radius * scale,
                    shift: cam.shift * scale * (1. - cam.edge()),
                    passage: if layer == 0 && crossing(k) {
                        ease * 0.94
                    } else {
                        0.
                    },
                };
                let q = cam.on_disk(site);
                slot = Some(site);
                let factor = if h < 460. { 0.69 } else { 0.90 };
                let size = cover.round()
                    * cam.zoom
                    * factor
                    * (1. + q.depth * 0.31)
                    * (1. - 0.28 * cam.edge());
                (Vec2::angled(t) * reach, q, size)
            }
        } else if node.layer >= 2 {
            if let Some(place) = branches.get(i).copied().flatten() {
                let band = node.layer as f32;
                opacity = depth::retained(level, band) * smooth((level - band + 0.56) / 0.56);
                let (world, q, side, site) = place.project(cam, band, i, flat_at);
                slot = site;
                (world, q, side)
            } else {
                opacity = 0.;
                (Vec2::ZERO, cam.project(Vec2::ZERO, 0.), 0.)
            }
        } else {
            // The outer ring: one evenly spaced ring of distinct songs.
            let band = 1.;
            let place = outer.iter().find(|(j, _)| *j == i).map(|&(_, t)| t);
            opacity = if place.is_none() || band > cam.reveal {
                0.
            } else {
                ((level - band + 1.) * 2.0).clamp(0., 1.)
            };
            if deepest >= 2 {
                opacity *= depth::retained(level, band);
            }
            let rest = place.unwrap_or(homes.get(ranks[parent] % 8).copied().unwrap_or(0.));
            let (turn, radial, _) = planet_motion(cam.phase, i - 1, band, outer_count);
            let theta = rest + turn;
            let reach = 1. / 0.73_f32.powf(band);
            let side = (h * 0.078).clamp(30., 70.) * (reach * cam.zoom).min(1.26) * 0.87;
            let radius = vec2(w * 0.448, h * 0.342);
            let world = Vec2::angled(theta) * reach;
            let q = if cam.flat {
                let offset = vec2(theta.cos() * radius.x, theta.sin() * radius.y) * reach * radial
                    + vec2(0., cam.shift);
                flat_at(offset)
            } else {
                let site = Slot {
                    theta,
                    band,
                    radius: radius * reach * radial * cam.zoom,
                    shift: cam.shift * cam.zoom,
                    passage: 0.,
                };
                slot = Some(site);
                cam.on_disk(site)
            };
            (world, q, side)
        };
        // bestPin in render.js keeps the strongest first-ring match
        // reachable after the first ring has left the visible window.
        if i > 0 && primary && node.gold && deepest >= 2 && level > 6. {
            let pin = (cam.center_size * 0.3).clamp(26., 46.);
            let t = smooth(level - 6.);
            q.at = q.at.lerp(cam.origin + vec2(pin * 0.92, -pin * 0.46), t);
            q.depth *= 1. - t;
            side += (pin - side) * t;
            opacity = 1.;
            if t >= 1. {
                slot = None;
            }
        }
        // Every record stays on its orbit, as on sonexo.app: one passing below
        // the center song goes behind its buttons instead of being pushed
        // down off the orbit and back up.
        let rect = Rect::from_center_size(q.at, Vec2::splat(side.max(9.)));
        result.push(Body {
            world,
            depth: q.depth,
            rect,
            opacity,
            primary,
            slot,
            track: None,
            ring: None,
            label_gap: 0.,
        });
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn planets_follow_the_web_planet_motion() {
        // At rest nothing has moved.
        assert_eq!(planet_motion(0., 3, 0., 8), (0., 1., 0.));
        // Mean rates: 0.21 rad per unit on the first ring (about 83 s per
        // turn at 0.36 units per second), 0.21 / 1.42 on the second.
        for (depth, rate) in [(0., 0.21), (1., 0.21 / 1.42)] {
            let long = 4000.;
            let (turn, _, _) = planet_motion(long, 2, depth, 8);
            assert!((turn / long + rate).abs() < 1e-4, "{depth}");
        }
        assert!((TAU / (0.21 * 0.36) - 83.1).abs() < 0.2);
        for index in 0..19 {
            for step in 0..400 {
                let time = step as f32 * 0.37;
                let (turn, radius, ease) = planet_motion(time, index, 0., 8);
                // The sway is bounded by the spacing of the ring.
                assert!((turn + 0.21 * time).abs() <= 0.125 + 1e-5);
                // The ring stays round: each planet breathes within 3%.
                assert!((0.971..=1.).contains(&radius), "{radius}");
                assert_eq!(ease, planet_ease(time));
            }
        }
        // Neighbors never overtake one another.
        for count in [4, 6, 8] {
            let step = TAU / count as f32;
            for k in 0..800 {
                let time = k as f32 * 0.25;
                for j in 0..count {
                    let a = j as f32 * step + planet_motion(time, j, 0., count).0;
                    let b = (j + 1) as f32 * step + planet_motion(time, j + 1, 0., count).0;
                    assert!(b - a > 0.2 * step, "{count} {time}");
                }
            }
        }
    }
    #[test]
    fn song_map_rings_stay_round_and_centered_while_turning() {
        let scene = Galaxy::default();
        let stage = Rect::from_min_size(Pos2::ZERO, vec2(1280., 720.));
        let mut nodes = vec![Node::default(); 9];
        for (i, n) in nodes.iter_mut().enumerate().skip(1) {
            n.score = Some(90. - i as f32);
        }
        for step in 0..200 {
            let cam = Camera {
                phase: step as f32 * 0.9,
                ..scene.camera(stage)
            };
            for body in &layout(cam, &nodes, false)[1..] {
                let slot = body.slot.unwrap();
                let reach = body.world.length();
                let ratio = slot.radius.x / (cam.radius.x * reach * cam.zoom);
                assert!((0.971..=1.0001).contains(&ratio), "{ratio}");
            }
        }
    }
    #[test]
    fn shear_turns_each_point_of_the_ring_by_its_own_share() {
        let stage = Rect::from_min_size(Pos2::ZERO, vec2(1280., 720.));
        let scene = Galaxy::default();
        assert_eq!(scene.camera(stage).shear, 0.);
        // 0.07 × sin(1.25 φ), φ = 2π t / 120: about 267 s per cycle.
        let quarter = 120. / 1.25 / 4.;
        let cam = Galaxy {
            phase: quarter,
            ..Default::default()
        }
        .camera(stage);
        assert!((cam.shear - 0.07).abs() < 1e-5);
        assert!((120_f32 / 1.25 / 0.36 - 266.7).abs() < 0.1);
        // The shear is part of each point's own turn.
        let slot = |theta| Slot {
            theta,
            band: 0.,
            radius: cam.radius,
            shift: cam.shift,
            ..Default::default()
        };
        for theta in [0.3, 1.9, 4.1] {
            let turned = Camera {
                spin: cam.spin + cam.shear * shear_drift(theta, 0.),
                shear: 0.,
                ..cam
            };
            assert!(
                cam.on_disk(slot(theta))
                    .at
                    .distance(turned.on_disk(slot(theta)).at)
                    < 1e-3
            );
        }
        // Different points turn by different amounts.
        assert!((shear_drift(0.3, 0.) - shear_drift(4.1, 0.)).abs() > 0.5);
        // The flat map has no shear.
        let flat = Galaxy {
            phase: quarter,
            three_d: false,
            ..Default::default()
        };
        assert_eq!(flat.camera(stage).shear, 0.);
    }
    #[test]
    fn tilt_rocks_at_the_web_rate_from_the_opening_angle() {
        let max = 35f32.to_radians();
        assert!((auto_tilt(PITCH, 0.) - PITCH).abs() < 1e-6);
        // One full ±35° cycle takes 2π / 0.135 units of orbit time, about
        // 129 s at the default pace of 0.36 units per second.
        let period = TAU / 0.135;
        assert!((period / 0.36 - 129.3).abs() < 0.5);
        assert!((auto_tilt(PITCH, period) - PITCH).abs() < 1e-4);
        let peak = (0..2000)
            .map(|i| auto_tilt(PITCH, period * i as f32 / 2000.))
            .fold(f32::MIN, f32::max);
        assert!((peak - max).abs() < 1e-4);
        // A quarter cycle after the start the disk is already past the peak.
        let quarter = auto_tilt(PITCH, period * 0.25);
        assert!(quarter < max && quarter > PITCH);
    }
    fn map(primaries: usize, outer: usize) -> Vec<Node> {
        let mut nodes = vec![Node::default()];
        for i in 1..=primaries {
            nodes.push(Node {
                score: Some(90. - i as f32),
                ..Default::default()
            });
        }
        for k in 0..outer {
            nodes.push(Node {
                parent: 1 + k % primaries,
                score: Some(50.),
                ..Default::default()
            });
        }
        nodes
    }
    fn wide() -> Rect {
        Rect::from_min_size(Pos2::ZERO, vec2(1280., 720.))
    }
    fn deep_map() -> Vec<Node> {
        let mut nodes = map(8, 19);
        for layer in 2..=13 {
            let previous = nodes.len() - 19;
            for k in 0..19 {
                nodes.push(Node {
                    layer,
                    parent: previous + k,
                    ..Default::default()
                });
            }
        }
        nodes
    }
    #[test]
    fn deep_songs_do_not_change_the_opening_map_or_the_first_outer_ring() {
        let shallow = map(8, 19);
        let deep = deep_map();
        for zoom in [1., 0.73] {
            let cam = Galaxy {
                zoom,
                phase: 5.,
                ..Default::default()
            }
            .camera(wide());
            let before = layout(cam, &shallow, false);
            let after = layout(cam, &deep, false);
            for (a, b) in before.iter().zip(&after) {
                assert_eq!(a.rect, b.rect);
                assert_eq!(a.opacity, b.opacity);
            }
            assert!(after[before.len()..].iter().all(|b| b.opacity == 0.));
        }
    }
    #[test]
    fn deep_zoom_keeps_seven_spread_rings_and_an_accessible_best_match() {
        let stage = Rect::from_min_size(Pos2::ZERO, vec2(1920., 760.));
        let mut nodes = deep_map();
        nodes[1].gold = true;
        for three_d in [true, false] {
            for level in 7..=13 {
                let cam = Galaxy {
                    zoom: 0.73_f32.powi(level),
                    three_d,
                    ..Default::default()
                }
                .camera(stage);
                let bodies = layout(cam, &nodes, false);
                assert_eq!(bodies[0].rect.center(), cam.origin);
                assert_eq!(bodies[1].opacity, 1.);
                assert!(bodies[1].rect.center().distance(cam.origin) < 55.);
                assert!(bodies[2..9].iter().all(|b| b.opacity < 1e-5));
                let mut span = Rect::NOTHING;
                for (k, ring) in bodies[9..].chunks_exact(19).enumerate() {
                    let band = k as i32 + 1;
                    for (rank, b) in ring.iter().enumerate() {
                        assert!(b.rect.is_finite());
                        let placed = band != 1 || rank < ring_slots(stage);
                        if placed && (level - 6..=level).contains(&band) {
                            assert!(b.opacity > 0.999, "N{level}, band {band}");
                            if band == level {
                                span.extend_with(b.rect.center());
                            }
                        } else {
                            assert!(b.opacity < 1e-5, "N{level}, band {band}");
                        }
                    }
                }
                assert!(span.width() > stage.width() * 0.8);
                assert!(span.height() > stage.height() * 0.6);
            }
        }
    }
    #[test]
    fn consecutive_rings_form_logarithmic_arms_and_respect_auto_zoom() {
        let mut nodes = deep_map();
        let cam = Galaxy {
            zoom: 0.73_f32.powi(13),
            ..Default::default()
        }
        .camera(wide());
        let bodies = layout(cam, &nodes, false);
        let last = nodes.len() - 19;
        let ring = &bodies[last..];
        assert_eq!(ring.iter().filter(|b| b.opacity > 0.).count(), 15);
        for (k, b) in ring.iter().enumerate().filter(|(_, b)| b.opacity > 0.) {
            let home = bodies[nodes[last + k].parent].slot.unwrap();
            let slot = b.slot.unwrap();
            let sweep = (slot.theta - home.theta + PI).rem_euclid(TAU) - PI;
            assert!((sweep - 0.52).abs() < 1e-4);
            assert!((home.radius.x / slot.radius.x - 0.73).abs() < 1e-4);
        }
        nodes.truncate(last);
        let pulled_back = layout(cam, &nodes, false);
        assert!(pulled_back[last - 19].slot.unwrap().radius.x > wide().width() * 0.4);
        let limited = layout(Camera { reveal: 11., ..cam }, &nodes, false);
        assert!(limited[last - 19..].iter().all(|b| b.opacity == 0.));
    }
    #[test]
    fn one_or_two_first_ring_orbits_cross_the_center() {
        let scene = Galaxy::default();
        for (count, crossing) in [(3, 1), (4, 1), (5, 1), (6, 2), (8, 2)] {
            let nodes = map(count, 0);
            // At rest every orbit lies on the disk.
            let rest = layout(scene.camera(wide()), &nodes, false);
            assert!(rest[1..].iter().all(|b| b.slot.unwrap().passage == 0.));
            let cam = Camera {
                phase: 9.,
                ..scene.camera(wide())
            };
            let bodies = layout(cam, &nodes, false);
            let passages: Vec<f32> = bodies[1..]
                .iter()
                .map(|b| b.slot.unwrap().passage)
                .collect();
            let swung = passages.iter().filter(|&&p| p > 0.).count();
            assert_eq!(swung, crossing, "{count}");
            assert!(passages.iter().all(|&p| p == 0. || (p - 0.94).abs() < 1e-6));
        }
        // The crossing planet passes right by the center song.
        let nodes = map(8, 0);
        let mut nearest = f32::MAX;
        let mut farthest = 0f32;
        for step in 0..600 {
            let cam = Camera {
                phase: 2. + step as f32 * 0.06,
                ..scene.camera(wide())
            };
            let bodies = layout(cam, &nodes, false);
            for b in &bodies[1..] {
                if b.slot.unwrap().passage > 0. {
                    let d = b.rect.center().distance(cam.origin);
                    nearest = nearest.min(d);
                    farthest = farthest.max(d);
                }
            }
        }
        assert!(nearest < 0.2 * farthest, "{nearest} {farthest}");
        // Not on a short, narrow window, nor on the flat map.
        let short = Rect::from_min_size(Pos2::ZERO, vec2(640., 460.));
        let cam = Camera {
            phase: 9.,
            ..scene.camera(short)
        };
        assert!(layout(cam, &nodes, false)[1..]
            .iter()
            .all(|b| b.slot.unwrap().passage == 0.));
    }
    #[test]
    fn the_flat_map_turns_every_ring_counter_clockwise() {
        let scene = Galaxy {
            three_d: false,
            zoom: 0.6,
            ..Default::default()
        };
        let nodes = map(8, 12);
        let angle = |phase: f32, i: usize| {
            let cam = Camera {
                phase,
                ..scene.camera(wide())
            };
            let b = layout(cam, &nodes, false)[i];
            let d = b.rect.center() - cam.origin;
            // Stage-proportional angle; screen y points down.
            (d.y / wide().height()).atan2(d.x / wide().width())
        };
        for i in [1, 4, 8, 9, 14] {
            let mut total = 0.;
            let mut last = angle(3., i);
            for step in 1..=200 {
                let now = angle(3. + step as f32 * 0.1, i);
                total += (now - last + PI).rem_euclid(TAU) - PI;
                last = now;
            }
            // About 20 units of orbit time at 0.21 (first ring) or 0.21/1.42.
            assert!(total < -1.5, "{i}: {total}");
        }
        // The camera itself no longer wobbles the flat map.
        assert_eq!(scene.camera(wide()).spin, 0.);
        let m = flat_matrix(1280., 720., 0.);
        assert_eq!(m, [1., 0., 0., 1.]);
        let m = flat_matrix(1280., 720., PI / 2.);
        // The amplitude is min(0.055, 0.08 w / h, 0.08 h / w) = 0.045 here.
        assert!((m[0] - 0.045f32.cos()).abs() < 1e-6);
    }
    #[test]
    fn the_outer_ring_is_one_evenly_spaced_ring() {
        assert_eq!(ring_slots(wide()), 12);
        assert_eq!(
            ring_slots(Rect::from_min_size(Pos2::ZERO, vec2(2400., 1400.))),
            19
        );
        assert_eq!(
            ring_slots(Rect::from_min_size(Pos2::ZERO, vec2(900., 400.))),
            7
        );
        assert_eq!(
            ring_slots(Rect::from_min_size(Pos2::ZERO, vec2(600., 900.))),
            8
        );
        assert_eq!(
            ring_slots(Rect::from_min_size(Pos2::ZERO, vec2(400., 400.))),
            5
        );
        let scene = Galaxy {
            zoom: 0.73,
            ..Default::default()
        };
        let cam = scene.camera(wide());
        let nodes = map(8, 19);
        let bodies = layout(cam, &nodes, false);
        let shown: Vec<&Body> = bodies[9..].iter().filter(|b| b.opacity > 0.).collect();
        assert_eq!(shown.len(), 12);
        let mut thetas: Vec<f32> = shown
            .iter()
            .map(|b| b.slot.unwrap().theta.rem_euclid(TAU))
            .collect();
        thetas.sort_by(f32::total_cmp);
        let step = TAU / 12.;
        for k in 0..12 {
            let gap = (thetas[(k + 1) % 12] - thetas[k]).rem_euclid(TAU);
            assert!((gap - step).abs() < 1e-4, "{gap}");
        }
        // All on the same ring, one step out from the first.
        assert!(shown.iter().all(|b| b.slot.unwrap().band == 1.));
        let radius = shown[0].slot.unwrap().radius;
        assert!(shown
            .iter()
            .all(|b| (b.slot.unwrap().radius - radius).length() < 1e-3));
        // Each record lands near the planet it branches from.
        let angles = ranked_angles(cam, 8);
        let mut ranks = [0; 9];
        let mut primary: Vec<usize> = (1..9).collect();
        primary.sort_by(|&a, &b| nodes[b].score.unwrap().total_cmp(&nodes[a].score.unwrap()));
        for (r, &i) in primary.iter().enumerate() {
            ranks[i] = r;
        }
        for (i, b) in bodies.iter().enumerate().skip(9) {
            if b.opacity == 0. {
                continue;
            }
            let home = angles[ranks[nodes[i].parent]].1;
            let off = (b.slot.unwrap().theta - home + PI).rem_euclid(TAU) - PI;
            assert!(off.abs() < 1.2, "{i}: {off}");
        }
        // At the opening zoom the ring stays out of sight.
        let rest = layout(Galaxy::default().camera(wide()), &nodes, false);
        assert!(rest[9..].iter().all(|b| b.opacity == 0.));
    }
}
