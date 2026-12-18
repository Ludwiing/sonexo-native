//! Native projection of Sonexo's flat slots and tilted disk. The initial
//! distance order is determined before rotation, never while dragging.
//! Geometry adapted from sr3m/sonexo, map/{network,layout} and explore3d (MIT).
use super::*;

pub(super) const PITCH: f32 = 0.24;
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
    pub phase: f32,
    pub zoom: f32,
    pub cover: f32,
    pub center_size: f32,
    pub radius: Vec2,
    pub shift: f32,
    pub flat: bool,
    pub orbit_depth: f32,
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
        let zoom = self.zoom * (1. - 0.08 * self.expansion);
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
        let t = 1. - smooth(self.transition);
        let base = if h < 460. { 0.16 } else { PITCH };
        let max = 35f32.to_radians();
        let tilt = max * ((base / max).asin() + self.phase * 0.074).sin();
        let (pitch, spin) = if self.three_d {
            (
                self.pitch - PITCH + tilt,
                self.spin + 0.14 * t + 0.12 * (self.phase * TAU / 120.).sin(),
            )
        } else {
            (0., 0.04 * (self.phase * TAU / 120.).sin())
        };
        Camera {
            stage,
            origin,
            pitch,
            spin,
            phase: self.phase,
            zoom,
            cover,
            center_size,
            radius: vec2(rx, ry) * (1. - 0.09 * t),
            shift,
            flat: !self.three_d,
            orbit_depth: f32::from(self.three_d),
        }
    }
}

impl Camera {
    fn edge(&self) -> f32 {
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
        self.vector(
            Vec2::angled(theta) * radial,
            height,
            slot.radius,
            slot.shift,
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
}
impl Slot {
    pub fn blend(self, to: Slot, t: f32) -> Slot {
        let sweep = (to.theta - self.theta + PI).rem_euclid(TAU) - PI;
        Slot {
            theta: self.theta + sweep * t,
            band: self.band + (to.band - self.band) * t,
            radius: self.radius + (to.radius - self.radius) * t,
            shift: self.shift + (to.shift - self.shift) * t,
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
// Preserve the reference map's exact opening composition and ranking.
// The whole ring shares one focal ellipse, including its far side. Forcing
// two of the records edge-on used to send them straight through the center.
fn drift(time: f32, theta: f32, band: f32) -> (f32, f32) {
    let e = 0.085;
    let mean = theta - e * theta.sin() - 0.174 * time / (1. + band * 0.52);
    let anomaly = orbits::eccentric_anomaly(mean, e);
    let (sin, cos) = anomaly.sin_cos();
    let point = vec2(cos - e, (1. - e * e).sqrt() * sin);
    let blend = smooth(time / 3.);
    let angle = anomaly + blend * ((point.y.atan2(point.x) - anomaly + PI).rem_euclid(TAU) - PI);
    let radius = 1. + blend * (point.length() / (1. + e) - 1.);
    (angle, radius)
}

pub(super) fn layout(cam: Camera, nodes: &[Node], orbit: bool) -> Vec<Body> {
    let mut primary = vec![];
    let mut counts = vec![0usize; nodes.len()];
    let mut ranks = vec![0usize; nodes.len()];
    for (i, node) in nodes.iter().enumerate().skip(1) {
        if node.parent == 0 || node.parent >= i {
            primary.push(i)
        } else {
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
    let min = primary.last().map(|&i| score(i)).unwrap_or(0.);
    let max = primary.first().map(|&i| score(i)).unwrap_or(0.);
    let angles = ranked_angles(cam, n.min(8));
    let flat = flat_slots(cam, n.min(8));
    let mut result: Vec<Body> = Vec::with_capacity(nodes.len());
    for (i, node) in nodes.iter().enumerate() {
        let parent = if node.parent < i { node.parent } else { 0 };
        let rank = ranks[i];
        let depth = usize::from(parent != 0);
        let primary = depth == 0;
        let mut slot = None;
        let mut opacity = 1.;
        let (world, q, side) = if i == 0 {
            let size = cam.center_size * cam.zoom.clamp(0.32, 1.0);
            (Vec2::ZERO, cam.project(Vec2::ZERO, 0.), size)
        } else if primary {
            let strength = if max > min {
                ((score(i) - min) / (max - min)).clamp(0., 1.)
            } else {
                0.
            };
            let pull = if cam.stage.height() < 580. || cam.stage.width() < 681. {
                0.09
            } else {
                0.19
            };
            let reach = 1. - pull * strength;
            let cover = cam.cover
                * if min == max {
                    1.
                } else {
                    0.68 + 0.32 * strength
                };
            let layer = rank / 8;
            let layer_radius = 1. + layer as f32 * 0.9;
            let (_, theta) = angles[rank % 8];
            if cam.flat && layer == 0 {
                let local = flat[rank] * reach * cam.zoom / cam.radius;
                let q = cam.vector(local, 0., cam.radius, 0.);
                (Vec2::angled(theta) * reach, q, cover * cam.zoom)
            } else {
                let (angle, radial) = drift(cam.phase, theta, layer as f32);
                let t = angle + layer as f32 * 0.3;
                let scale = reach * cam.zoom * radial * layer_radius;
                let site = Slot {
                    theta: t,
                    band: layer as f32,
                    radius: cam.radius * scale,
                    shift: cam.shift * scale * (1. - cam.edge()),
                };
                let q = cam.on_disk(site);
                slot = Some(site);
                let factor = if cam.stage.height() < 460. {
                    0.69
                } else {
                    0.90
                };
                let size = cover.round()
                    * cam.zoom
                    * factor
                    * (1. + q.depth * 0.31)
                    * (1. - 0.28 * cam.edge());
                (Vec2::angled(t) * reach, q, size)
            }
        } else {
            let p = result[parent];
            let band = (rank / 2 + 1) as f32;
            let level = cam.zoom.ln() / 0.73_f32.ln();
            opacity = ((level - band + 1.) * 2.0).clamp(0., 1.);
            let theta = p.world.y.atan2(p.world.x);
            let reach = 1. / 0.73_f32.powf(band);
            let sign = if rank % 2 == 0 { -1. } else { 1. };
            let theta = theta
                + sign * PI * 0.48 / n.max(3) as f32
                + 0.22 * (band * 0.75).sin()
                + cam.phase * (0.174 - 0.174 / (1. + band * 0.52));
            let radius = vec2(cam.stage.width() * 0.448, cam.stage.height() * 0.342);
            let site = Slot {
                theta,
                band,
                radius: radius * reach * cam.zoom,
                shift: cam.shift * cam.zoom,
            };
            let world = Vec2::angled(theta) * reach;
            let q = if cam.flat {
                cam.vector(world, 0., radius * cam.zoom, cam.shift * cam.zoom)
            } else {
                slot = Some(site);
                cam.on_disk(site)
            };
            let side =
                (cam.stage.height() * 0.078).clamp(30., 70.) * (reach * cam.zoom).min(1.26) * 0.87;
            (world, q, side)
        };
        let mut rect = Rect::from_center_size(q.at, Vec2::splat(side.max(9.)));
        if i > 0 && cam.zoom >= 0.64 && cam.stage.contains(cam.origin) {
            // Let a near-side record pass under the center controls. The
            // screen-space adjustment eases in just outside the button row
            // and is shared by the cover, hit test, label and route endpoint.
            let controls = cam.action_center(result[0]);
            let half = if cam.stage.width() < 1200. {
                151.
            } else {
                182.
            };
            let dx = q.at.x - controls.x;
            let radius = side * 0.5;
            let clearance = half + radius + 6.;
            let target = controls.y + 27. + radius;
            let down = smooth((q.at.y - cam.origin.y - 8.) / 52.);
            let overlap = smooth((clearance + 23. - dx.abs()) / 23.);
            let shift = (target - q.at.y).max(0.) * down * overlap;
            // The old sideways detour changed sign as x crossed zero,
            // jumping across the entire control bar in one frame. Keep
            // the same smooth arc on short screens with a smaller cover.
            let space = (cam.stage.bottom() - controls.y - 28.).max(9.);
            let shrink = (radius - space * 0.5).max(0.) * down * overlap;
            rect = rect.shrink(shrink).translate(vec2(0., shift - shrink));
        }
        result.push(Body {
            world,
            depth: q.depth,
            rect,
            opacity,
            primary,
            slot,
            track: None,
            ring: None,
        });
    }
    result
}
