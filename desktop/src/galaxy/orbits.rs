//! Mi Órbita, as sonexo.app's Songs orbit: every song turns on its own
//! radius around the sun, at one shared counter-clockwise rate with a slow
//! sway of its own, on the same warped disk as the song map. Moons circle
//! each planet on a small tilted ring of their own.
//! Reference: sr3m/sonexo, account/orbit{,-layout}.js, explore3d.js and
//! core/orbit.js (MIT).
use super::*;
use geometry::{initial_tilt, planet_motion, Projection};

// Mean anomaly advances uniformly. Newton solves E - e sin(E) = M.
// The UI uses modest eccentricities (<= 0.12), so three iterations suffice.
// Keep the angle unwrapped so there is no seam when a body passes periapsis.
pub(super) fn eccentric_anomaly(mean: f32, e: f32) -> f32 {
    let mut anomaly = mean;
    for _ in 0..3 {
        let (s, c) = anomaly.sin_cos();
        anomaly -= (anomaly - e * s - mean) / (1. - e * c);
    }
    anomaly
}

/// sonexo.app's orbit time per clock second: its idle pace of 0.36 units a
/// second, with the personal orbit's turn accelerated 1.75 times.
pub(super) const WEB_TIME: f32 = 0.36 * 1.75;

/// sonexo.app's orbitRadii and orbitLane: the radius of each song by rank.
/// Scores separate the strongest favorites; the rank alone still keeps
/// tied songs on distinct radii. Weights must be in descending order.
pub(super) fn orbit_radii(weights: &[f32]) -> Vec<f32> {
    let n = weights.len();
    let spread = if n > 8 { 0.09 } else { 0.16 };
    let lane = |r: f32| r + spread * (1.6 - r).max(0.) * 2.3;
    if n < 2 {
        return vec![lane(0.88); n];
    }
    let top = weights[0];
    let range = top - weights[n - 1];
    (0..n)
        .map(|i| {
            let loss = if range > 0. {
                (top - weights[i]) / range
            } else {
                i as f32 / (n - 1) as f32
            };
            let base = if i < 8 {
                0.70 + 0.38 * i as f32 / 7f32.min((n - 1) as f32)
            } else {
                1.42 + 0.36 * ((i as f32).sqrt() - 8f32.sqrt())
            };
            lane(base + 0.16 * loss)
        })
        .collect()
}

/// sonexo.app's orbitBearing: whole turns of 8, 12, 16... songs, each turn
/// offset by half a cell from the one before.
pub(super) fn orbit_bearing(i: usize, total: usize) -> f32 {
    let (mut i, mut total, mut count, mut band) = (i, total, 8usize, 0usize);
    while i >= count {
        i -= count;
        total -= count;
        count += 4;
        band += 1;
    }
    (i as f32 * TAU / count.min(total).max(1) as f32 + band as f32 * PI / (count - 4) as f32)
        .rem_euclid(TAU)
}

fn outer_point(i: usize) -> f32 {
    1.58 + 0.36 * ((i as f32).sqrt() - 8f32.sqrt()).max(0.)
}

/// How much a crowded orbit shrinks to keep its outer songs on screen.
fn fit(n: usize) -> f32 {
    if n > 8 {
        0.72f32.max(1.31 / outer_point(n - 1))
    } else {
        1.
    }
}

/// sonexo.app's planetMotion on the first ring: one shared rate and a sway
/// bounded by the spacing of the songs. The angle decreases, so the orbit
/// turns counter-clockwise on screen.
pub(super) fn planet_turn(time: f32, index: usize, count: usize) -> f32 {
    planet_motion(time, index, 0., count).0
}

#[derive(Default)]
pub(super) struct Clock {
    seconds: f64,
    rate: f64,
    orientation: Option<f32>,
}
impl Clock {
    pub fn time(&self) -> f32 {
        self.seconds as f32
    }
    pub fn running(&self, hold: bool) -> bool {
        !hold || self.rate > 0.0001
    }

    // Ease the orientation itself, keeping projected guides and the hit
    // surface in sync even if the user reverses a 2D / 3D switch mid-turn.
    pub fn orient(&mut self, dt: f32, depth: bool, reduced: bool) -> bool {
        let target = f32::from(depth);
        let mix = self.orientation.get_or_insert(target);
        *mix += (target - *mix) * (-(-dt / 0.095).exp_m1());
        if reduced || (target - *mix).abs() < 0.001 {
            *mix = target;
        }
        *mix != target
    }

    // Exact integral of d(rate)/dt = (target-rate)/tau. At equal wall
    // times 30, 60 and 120 Hz yield the same position, also during ramps.
    pub fn step(&mut self, dt: f32, speed: f32, paused: bool, hold: bool) {
        if paused {
            self.rate = 0.;
            return;
        }
        let dt = f64::from(dt);
        let target = if hold {
            0.
        } else {
            f64::from(speed.clamp(0.35, 2.0))
        };
        let tau = if hold { 0.047 } else { 0.28 };
        let mix = -(-dt / tau).exp_m1();
        self.seconds += target * dt + (self.rate - target) * tau * mix;
        self.rate += (target - self.rate) * mix;
    }
}

/// sonexo.app's camera while a song plays in 3D: the disk turns and
/// shears slowly and rocks between ±35° of inclination (advanceTilt).
#[derive(Default, Clone, Copy)]
pub(super) struct AutoCamera {
    pub yaw: f32,
    pub shear: f32,
    /// Added to the user's inclination.
    pub tilt: f32,
    time: f32,
    phase: Option<f32>,
    face: f32,
}

fn advance_tilt(phase: &mut Option<f32>, face: &mut f32, angle: f32, seconds: f32) -> f32 {
    let max = 35f32.to_radians();
    let current = match *phase {
        Some(p) => p,
        None => {
            // Return by the side the user left, without passing edge-on.
            *face = (angle / PI).round() * PI;
            let a = angle - *face;
            if seconds >= 0. && a.abs() - max > seconds * 0.65 {
                return *face + a - a.signum() * seconds * 0.65;
            }
            (a / max).clamp(-1., 1.).asin()
        }
    };
    let next = (current + seconds * 0.135) % TAU;
    *phase = Some(next);
    *face + max * next.sin()
}

impl AutoCamera {
    /// Advance by `seconds` of orbit time. `inclination` is the disk's tilt
    /// as shown, including this camera's own share.
    pub fn advance(&mut self, seconds: f32, inclination: f32) {
        let wave = |t: f32| t * TAU / 120.;
        let before = wave(self.time);
        self.time += seconds;
        let after = wave(self.time);
        self.yaw = (self.yaw + 0.12 * (after.sin() - before.sin())) % TAU;
        self.shear =
            (self.shear + 0.07 * ((1.25 * after).sin() - (1.25 * before).sin())).clamp(-0.22, 0.22);
        let next = advance_tilt(&mut self.phase, &mut self.face, inclination, seconds * 0.6);
        self.tilt += next - inclination;
    }
    /// A manual tilt: the rocking starts again from where the user left it.
    pub fn release_tilt(&mut self) {
        self.phase = None;
    }
}

impl Galaxy {
    pub(super) fn orbit_camera(&self, stage: Rect) -> Camera {
        let mut cam = self.camera(stage);
        // As on sonexo.app the sun sits at the center of the stage.
        cam.origin = stage.center() + self.pan;
        cam.phase = self.clock.time();
        let orientation = self.clock.orientation.unwrap_or(f32::from(self.three_d));
        cam.orbit_depth = orientation;
        cam.pitch = self.orbit_inclination(stage) * orientation;
        cam.spin = (self.spin + self.orbit_auto.yaw) * orientation;
        cam.shear = self.orbit_auto.shear * orientation;
        cam.zoom = self.zoom;
        cam
    }
    /// The disk's inclination in 3D: the opening tilt, the user's drag and
    /// the rocking while a song plays.
    pub(super) fn orbit_inclination(&self, stage: Rect) -> f32 {
        initial_tilt(stage.height()) + self.pitch - PITCH + self.orbit_auto.tilt
    }
}

/// sonexo.app's `--moon-scale`: a moon's cover fills this share of its slot.
pub(super) const MOON_ART: f32 = 0.65;

/// How far a moon reaches out of its planet's depth for the depth sort.
const MOON_DEPTH: f32 = 0.03;

#[derive(Clone, Copy)]
enum Path {
    /// A song on the shared warped disk, around the sun at `origin`. `k`
    /// blends from the flat ellipse (2D) to the disk (3D).
    Disk {
        camera: Camera,
        axes: Vec2,
        lane: f32,
        band: f32,
        bearing: f32,
        k: f32,
    },
    /// A moon ring in screen space around its planet (satellitePlane).
    Ring {
        center: Vec2,
        center_z: f32,
        u: Vec2,
        v: Vec2,
        lean: f32,
    },
}

/// The camera a disk path projects with: centered on the sun at zero.
fn disk_camera(cam: Camera) -> Camera {
    Camera {
        origin: Pos2::ZERO,
        flat: false,
        ..cam
    }
}

/// One point of sonexo.app's spiral links: its position, the radial
/// direction per unit of radius and the tangent per radian.
#[derive(Clone, Copy)]
pub(super) struct Spiral {
    pub at: Pos2,
    u: Vec2,
    t: Vec2,
    angle: f32,
    bearing: f32,
    radius: f32,
}

/// sonexo.app's orbitHandles: the cubic between two spiral points. Peer
/// bonds follow the disk's ellipse; arms lean toward the shared spiral.
pub(super) fn handles(a: &Spiral, b: &Spiral, peer: bool) -> [Pos2; 2] {
    let turns = ((b.bearing - a.bearing) / TAU).round();
    let delta = b.angle - a.angle - turns * TAU;
    let dr = b.radius - a.radius;
    let bend = (delta.abs() * 0.8).min(0.48);
    let sweep = if peer {
        delta
    } else {
        delta + 0.55 * (0.92 * dr - delta).clamp(-bend, bend)
    };
    let k = 4. / 3. * (sweep / 4.).tan();
    let r = dr / 3.;
    [a.at + a.u * r + a.t * k, b.at - b.u * r - b.t * k]
}

/// Points along a cubic Bézier, both ends included.
pub(super) fn cubic(a: Pos2, c1: Pos2, c2: Pos2, b: Pos2, steps: usize) -> Vec<Pos2> {
    (0..=steps)
        .map(|i| {
            let t = i as f32 / steps as f32;
            let s = 1. - t;
            let v = a.to_vec2() * (s * s * s)
                + c1.to_vec2() * (3. * s * s * t)
                + c2.to_vec2() * (3. * s * t * t)
                + b.to_vec2() * (t * t * t);
            v.to_pos2()
        })
        .collect()
}

/// A song's or a moon's path. Positions are screen positions; depth is
/// toward the viewer.
#[derive(Clone, Copy)]
pub(super) struct Track {
    pub angle: f32,
    pub moon: bool,
    pub leader: bool,
    pub(super) origin: Pos2,
    path: Path,
}
impl Track {
    pub fn point(self, angle: f32) -> Projection {
        match self.path {
            Path::Disk {
                camera,
                axes,
                lane,
                band,
                k,
                ..
            } => {
                let radius = axes * lane;
                let flat = Vec2::angled(angle) * radius;
                if k <= 0. {
                    return Projection {
                        at: self.origin + flat,
                        depth: 0.,
                        gain: 1.,
                    };
                }
                let q = camera.on_disk(Slot {
                    theta: angle,
                    band,
                    radius,
                    ..Default::default()
                });
                Projection {
                    at: self.origin + flat * (1. - k) + q.at.to_vec2() * k,
                    depth: q.depth * k,
                    gain: 1. + (q.gain - 1.) * k,
                }
            }
            Path::Ring {
                center,
                center_z,
                u,
                v,
                lean,
            } => {
                let (s, c) = angle.sin_cos();
                Projection {
                    at: self.origin + center + u * c + v * s,
                    depth: center_z + MOON_DEPTH * lean * s,
                    gain: 1.,
                }
            }
        }
    }
    /// The size of the path: a song's radius on the disk or a moon ring's
    /// radius in points.
    pub fn scale(self) -> f32 {
        match self.path {
            Path::Disk { lane, .. } => lane,
            Path::Ring { u, .. } => u.length(),
        }
    }
    /// The same path, larger or smaller around its center.
    pub fn scaled(mut self, ratio: f32) -> Self {
        match &mut self.path {
            Path::Disk { lane, .. } => *lane *= ratio,
            Path::Ring { center, u, v, .. } => {
                *center *= ratio;
                *u *= ratio;
                *v *= ratio;
            }
        }
        self
    }
    /// Move a moon ring with its planet.
    pub fn translate(&mut self, delta: Vec2) {
        match &mut self.path {
            Path::Disk { .. } => self.origin += delta,
            Path::Ring { center, .. } => *center += delta,
        }
    }
    /// Where the path is centered: the sun, or a moon ring's planet.
    #[cfg(test)]
    pub fn anchor(self) -> Pos2 {
        match self.path {
            Path::Disk { .. } => self.origin,
            Path::Ring { center, .. } => self.origin + center,
        }
    }
    /// The same song seen by another camera.
    pub fn with_camera(mut self, cam: Camera) -> Self {
        if let Path::Disk { camera, k, .. } = &mut self.path {
            *camera = disk_camera(cam);
            *k = cam.orbit_depth;
            self.origin = cam.origin;
        }
        self
    }
    fn spiral_at(self, angle: f32, bearing: f32, lane: f32) -> Spiral {
        let epsilon = 0.025;
        let at = self.point(angle).at;
        let side = self.point(angle + epsilon).at;
        Spiral {
            at,
            u: (at - self.origin) / lane.max(0.001),
            t: (side - at) / epsilon,
            angle,
            bearing,
            radius: lane,
        }
    }
    /// sonexo.app's spiralPoint at the song.
    pub fn spiral(self) -> Option<Spiral> {
        match self.path {
            Path::Disk { lane, bearing, .. } => Some(self.spiral_at(self.angle, bearing, lane)),
            Path::Ring { .. } => None,
        }
    }
    /// sonexo.app's spiralOrigin: the sun end of a song's arm.
    pub fn spiral_origin(self) -> Option<Spiral> {
        let Path::Disk { lane, bearing, .. } = self.path else {
            return None;
        };
        let sweep = (0.95 * lane).min(1.35);
        let unit = Track {
            path: match self.path {
                Path::Disk {
                    camera, axes, k, ..
                } => Path::Disk {
                    camera,
                    axes,
                    lane: 1.,
                    band: 0.,
                    bearing,
                    k,
                },
                ring => ring,
            },
            ..self
        };
        let start = unit.point(self.angle - sweep).at - self.origin;
        Some(Spiral {
            at: self.origin,
            u: start,
            t: Vec2::ZERO,
            angle: self.angle - sweep,
            bearing: bearing - sweep,
            radius: 0.,
        })
    }
}

/// The scene of sonexo.app's orbit layout for the songs on this stage.
struct System {
    camera: Camera,
    origin: Pos2,
    k: f32,
    axes: Vec2,
    lanes: Vec<f32>,
    phase: f32,
    unit: f32,
    total: usize,
    compact: bool,
    unfold: f32,
    time: f32,
}
impl System {
    fn new(cam: Camera, weights: &[f32]) -> Self {
        let total = weights.len();
        let (w, h) = (cam.stage.width().max(1.), cam.stage.height().max(1.));
        let compact = h < 270.;
        let small = w < 600.;
        let density = (8. / total.max(1) as f32).sqrt().clamp(0.76, 1.);
        let unit = (w.min(h) * 0.185).clamp(if compact { 40. } else { 50. }, 142.) * density;
        let wide_pair = w > h * 1.25 && total <= 2;
        let phase = if wide_pair {
            if compact {
                0.
            } else {
                -0.17
            }
        } else {
            -PI / 2. + if total > 2 { 0.04 } else { 0.23 }
        };
        let fit = fit(total);
        let rx = w * if wide_pair {
            0.258
        } else if small {
            0.267
        } else {
            0.28
        };
        let ry = if compact {
            (h * 0.29).min((h / 2. - 25.).max(4.)) / fit
        } else {
            h * 0.294
        };
        Self {
            camera: disk_camera(cam),
            origin: cam.origin,
            k: cam.orbit_depth,
            axes: vec2(rx, ry) * cam.zoom,
            lanes: orbit_radii(weights).into_iter().map(|l| l * fit).collect(),
            phase,
            unit,
            total,
            compact,
            unfold: 0.,
            time: cam.phase * WEB_TIME,
        }
    }
    fn planet(&self, rank: usize) -> Track {
        let bearing = self.phase + orbit_bearing(rank, self.total);
        Track {
            angle: bearing + planet_turn(self.time, rank, self.total.min(8)),
            moon: false,
            leader: false,
            origin: self.origin,
            path: Path::Disk {
                camera: self.camera,
                axes: self.axes,
                lane: self.lanes[rank],
                band: 0.,
                bearing,
                k: self.k,
            },
        }
    }
    /// sonexo.app's sizeOf for a song: smaller toward the back and edge-on.
    fn planet_size(&self, rank: usize, depth: f32) -> f32 {
        let factor = if self.total <= 3 {
            0.58
        } else {
            0.49 - 0.055 * (rank as f32 / 8.).min(1.)
        };
        let least = if self.compact {
            21.
        } else if self.total > 8 {
            25.
        } else {
            31.
        };
        let least = least
            * (1.
                - self.unfold
                    * if self.camera.stage.width() < 600. {
                        0.54
                    } else {
                        0.40
                    });
        let edge = self.camera.edge() * self.k;
        let gain = (1. + 0.31 * depth) * (1. - 0.28 * edge);
        (self.unit * factor * self.camera.zoom * gain).clamp(least, 136.)
    }
    fn moon_ring_radius(&self, size: f32) -> f32 {
        size * if self.total <= 3 { 1.31 } else { 1.13 }
    }
    /// sonexo.app's satellitePlane and orbitMoonPoint for moon `index` of
    /// `count` around the planet of rank `parent`, seen at `seen` with `size`.
    fn moon(
        &self,
        planet: &Track,
        seen: Projection,
        size: f32,
        parent: usize,
        index: usize,
        count: usize,
    ) -> Track {
        let cam = self.camera;
        let p = parent as f32 * 2.4;
        // The user's share of the inclination, as sonexo.app's pitch.
        let pitch = cam.pitch - initial_tilt(cam.stage.height()) * self.k;
        let tilt = 0.83 + 0.09 * (p + pitch).sin();
        let roll = 0.39 * (p + 0.8 + planet.angle + cam.spin).sin();
        let axis = Vec2::angled(roll);
        let outer = matches!(planet.path, Path::Disk {band, ..} if band > 0.);
        let (r, turn) = if outer {
            (
                size * 1.2,
                p - self.time * (0.34 + 0.035 * (parent % 5) as f32),
            )
        } else {
            (
                self.moon_ring_radius(size),
                0.8 + p - self.time * (0.39 + 0.04 * (parent % 4) as f32),
            )
        };
        Track {
            angle: turn + index as f32 * TAU / count.max(1) as f32,
            moon: true,
            leader: index == 0,
            origin: self.origin,
            path: Path::Ring {
                center: seen.at - self.origin,
                center_z: seen.depth,
                u: axis * r,
                v: vec2(-axis.y, axis.x) * r * tilt.cos(),
                lean: tilt.sin(),
            },
        }
    }
}

/// Seconds for a planet to settle after its slot, lane or ring changes.
const SETTLE: f32 = 1.0;
/// Seconds to spiral in on entry or spiral out on exit.
const ENTRY: f32 = 1.1;
/// How far outside its orbit a planet starts, or ends when it leaves.
const FAR: f32 = 1.75;

type Key = (Option<usize>, String, String, usize);

#[derive(Clone, Copy)]
struct Memory {
    /// Last target angle on the disk, and its radius.
    angle: f32,
    scale: f32,
    /// Offsets at the start of the current glide, and its progress.
    from_angle: f32,
    from_scale: f32,
    t: f32,
    /// 0 to 1 while entering.
    grow: f32,
    seen: bool,
}

impl Memory {
    fn eased(&self, settle: f32) -> f32 {
        let x = (self.t / settle).clamp(0., 1.);
        x * x * (3. - 2. * x)
    }
    /// Current visual offsets: they reach exactly zero and one.
    fn offsets(&self, settle: f32) -> (f32, f32) {
        let k = 1. - self.eased(settle);
        (self.from_angle * k, 1. + (self.from_scale - 1.) * k)
    }
}

/// A planet that left the orbit keeps drifting outward while it fades.
struct Ghost {
    node: Node,
    track: Track,
    size: Vec2,
    life: f32,
}

/// The layout is recomputed every frame from each song's rank. This keeps
/// the motion continuous: a planet that changes slot, lane or ring glides
/// along its orbit to the new place, and songs enter and leave the orbit the
/// same way, spiralling in or out while they fade.
#[derive(Default)]
pub(super) struct Smooth {
    planets: std::collections::HashMap<Key, Memory>,
    ghosts: Vec<Ghost>,
    last: Vec<(Key, Node, Track, Vec2)>,
    /// False until the first frame of a map: it opens already in place.
    started: bool,
    moving: bool,
}

fn wrap(angle: f32) -> f32 {
    (angle + PI).rem_euclid(TAU) - PI
}

/// A stable identity per planet, numbering repeated songs.
fn keys(nodes: &[Node], bodies: &[Body]) -> Vec<Option<Key>> {
    let mut seen = std::collections::HashMap::new();
    (0..bodies.len().min(nodes.len()))
        .map(|i| {
            if i == 0 || !bodies[i].primary || bodies[i].track.is_none() {
                return None;
            }
            let n = &nodes[i];
            let base = (n.track_id, n.title.clone(), n.subtitle.clone());
            let nth = seen.entry(base.clone()).or_insert(0usize);
            *nth += 1;
            Some((base.0, base.1, base.2, *nth))
        })
        .collect()
}

impl Smooth {
    pub(super) fn clear(&mut self) {
        *self = Self::default();
    }

    /// Something is still gliding, entering or leaving.
    pub(super) fn animating(&self) -> bool {
        self.moving || !self.ghosts.is_empty()
    }

    pub(super) fn apply(&mut self, nodes: &[Node], bodies: &mut [Body], dt: f32, reduced: bool) {
        let instant = reduced || !self.started;
        self.started = true;
        self.moving = false;
        let dt = dt.max(0.);
        let settle = if reduced { 0.25 } else { SETTLE };
        for m in self.planets.values_mut() {
            m.seen = false;
        }
        let ids = keys(nodes, bodies);
        let mut moved = vec![None; bodies.len()];
        for (i, key) in ids.iter().enumerate() {
            let (Some(key), Some(mut t)) = (key, bodies[i].track) else {
                continue;
            };
            let angle = t.angle;
            let scale = t.scale();
            let m = self.planets.entry(key.clone()).or_insert(Memory {
                angle,
                scale,
                // A new planet arrives from far outside, a quarter turn back.
                from_angle: if instant { 0. } else { -0.9 },
                from_scale: if instant { 1. } else { FAR },
                t: 0.,
                grow: if instant { 1. } else { 0. },
                seen: false,
            });
            // Natural orbital motion is small per frame. A larger step is a
            // new slot, lane or ring: keep the planet where it is shown and
            // glide from there.
            let step = wrap(angle - m.angle);
            let resized = m.scale > 0. && ((scale / m.scale) - 1.).abs() > 0.02;
            if step.abs() > 0.2 || resized {
                let (a, s) = m.offsets(settle);
                m.from_angle = wrap(a - if step.abs() > 0.2 { step } else { 0. });
                m.from_scale = if resized {
                    s * m.scale / scale.max(0.001)
                } else {
                    s
                };
                m.t = 0.;
            }
            m.angle = angle;
            m.scale = scale;
            m.t += dt;
            m.grow = (m.grow + dt / ENTRY).min(1.);
            m.seen = true;
            let (off_angle, ratio) = m.offsets(settle);
            if off_angle == 0. && ratio == 1. && m.grow >= 1. {
                continue;
            }
            self.moving = true;
            let before = t.point(t.angle).at;
            t = t.scaled(ratio);
            t.angle = angle + off_angle;
            let q = t.point(t.angle);
            let g = m.grow;
            let b = &mut bodies[i];
            b.rect = Rect::from_center_size(q.at, b.rect.size());
            b.depth = q.depth;
            b.world *= ratio;
            b.opacity *= g * g * (3. - 2. * g);
            b.track = Some(t);
            moved[i] = Some(q.at - before);
        }
        // Moons follow their planet.
        for i in 1..bodies.len().min(nodes.len()) {
            let parent = nodes[i].parent;
            if bodies[i].primary || nodes[i].layer > 0 || parent >= i {
                continue;
            }
            if let Some(delta) = moved.get(parent).copied().flatten() {
                let fade = bodies[parent].opacity;
                let b = &mut bodies[i];
                b.rect = b.rect.translate(delta);
                if let Some(t) = &mut b.track {
                    t.translate(delta);
                }
                // A moon's ring circles its planet wherever the planet is.
                if let Some(t) = &mut b.ring {
                    t.translate(delta);
                }
                b.opacity *= fade;
            }
        }
        // Songs that left this frame become ghosts that spiral outward.
        let now: std::collections::HashSet<_> = ids.iter().flatten().cloned().collect();
        if !instant {
            for (key, node, track, size) in self.last.drain(..) {
                if !now.contains(&key) && self.ghosts.len() < 24 {
                    self.ghosts.push(Ghost {
                        node,
                        track,
                        size,
                        life: 1.,
                    });
                }
            }
        }
        self.planets.retain(|_, m| m.seen);
        self.last = ids
            .iter()
            .enumerate()
            .filter_map(|(i, key)| {
                Some((
                    key.clone()?,
                    nodes[i].clone(),
                    bodies[i].track?,
                    bodies[i].rect.size(),
                ))
            })
            .collect();
        for g in &mut self.ghosts {
            g.life -= dt / ENTRY;
        }
        self.ghosts.retain(|g| g.life > 0.);
    }

    /// Departing planets to paint behind the orbit: node, rect and opacity.
    pub(super) fn ghosts(&self, cam: Camera) -> Vec<(Node, Rect, f32)> {
        self.ghosts
            .iter()
            .map(|g| {
                let out = 1. - g.life;
                let ratio = 1. + (FAR - 1.) * out * out;
                // It keeps turning with the disk as the camera moves.
                let mut t = g.track.with_camera(cam).scaled(ratio);
                t.angle += 0.9 * out * out;
                let q = t.point(t.angle);
                let alpha = g.life * g.life * (3. - 2. * g.life);
                (g.node.clone(), Rect::from_center_size(q.at, g.size), alpha)
            })
            .collect()
    }
}

fn reveal(zoom: f32, start: f32, end: f32) -> f32 {
    let t = ((start - zoom) / (start - end)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn outer_edge(zoom: f32) -> f32 {
    3.54 + 0.55 * reveal(zoom, 0.76, 0.39)
}

/// Keep the dust attached to the same disk while panning, turning and zooming.
pub(super) fn dust_plane(cam: Camera, total: usize) -> (Vec2, f32, f32) {
    let model = System::new(cam, &vec![0.; total]);
    let angle = model.phase - 0.21 * model.time + cam.spin * model.k;
    let flatten = 1. - model.k * (1. - cam.pitch.cos().abs());
    let size = model.axes * vec2(1., flatten) * (outer_edge(cam.zoom) / 0.43);
    (size, angle, reveal(cam.zoom, 0.91, 0.36))
}

impl System {
    // orbitArms in sonexo.app. Only centers take a slot in the next turn.
    // Use their parents' unwrapped angles so rotation never reorders a band.
    fn arms(&mut self, nodes: &[Node], ranks: &[usize]) -> Vec<Option<Track>> {
        let depth = nodes.iter().map(|n| n.layer).max().unwrap_or(0);
        if depth == 0 {
            return vec![];
        }
        self.unfold = reveal(self.camera.zoom, 0.91, 0.74);
        for lane in &mut self.lanes {
            *lane *= 1. + 0.13 * self.unfold;
        }
        let inner = 2.04 + 0.5 * ((self.total as f32 - 8.) / 24.).clamp(0., 1.);
        let step = (outer_edge(self.camera.zoom) - inner) / (depth - 1).max(1) as f32;
        let mut angles = vec![0.; nodes.len()];
        let mut arms = vec![None; nodes.len()];
        let mut bands = vec![vec![]; depth as usize + 1];
        for (i, n) in nodes.iter().enumerate().skip(1) {
            if n.parent == 0 || n.parent >= i {
                angles[i] = orbit_bearing(ranks[i], self.total);
            } else if n.layer > 0 {
                bands[n.layer as usize].push(i);
            }
        }
        for (layer, band) in bands.iter_mut().enumerate().skip(1) {
            if band.is_empty() {
                continue;
            }
            band.sort_by(|&a, &b| angles[nodes[a].parent].total_cmp(&angles[nodes[b].parent]));
            let pitch = TAU / band.len() as f32;
            let start = band
                .iter()
                .enumerate()
                .map(|(j, &i)| angles[nodes[i].parent] - pitch * j as f32)
                .sum::<f32>()
                / band.len() as f32;
            for (j, &i) in band.iter().enumerate() {
                let jitter = 0.12 * (2.4 * j as f32 + 2. * layer as f32).sin();
                angles[i] = start + pitch * j as f32 + 0.39 + 0.42 * jitter;
                let bearing = self.phase + angles[i];
                let (turn, radial, _) =
                    planet_motion(self.time, j + layer * 7, 0., band.len().max(12));
                arms[i] = Some(Track {
                    angle: bearing + turn,
                    moon: false,
                    leader: false,
                    origin: self.origin,
                    path: Path::Disk {
                        camera: self.camera,
                        axes: self.axes,
                        lane: (inner + step * (layer as f32 - 1. + jitter)) * radial,
                        band: layer as f32,
                        bearing,
                        k: self.k,
                    },
                });
            }
        }
        arms
    }
}

pub(super) fn system(
    cam: Camera,
    nodes: &[Node],
    total: usize,
    ranks: &[usize],
    counts: &[usize],
) -> Vec<Body> {
    let mut weights = vec![0.; total];
    for (i, node) in nodes.iter().enumerate().skip(1) {
        if node.parent == 0 || node.parent >= i {
            weights[ranks[i]] = node.weight;
        }
    }
    let mut model = System::new(cam, &weights);
    let arms = model.arms(nodes, ranks);
    let moon_least = if model.compact {
        10.
    } else if total > 8 {
        11.
    } else {
        14.
    };
    let moon_least = moon_least * (1. - 0.2 * model.unfold);
    // Each planet's projected center, depth and size, for its moons.
    let mut planets = vec![
        (
            Projection {
                at: Pos2::ZERO,
                depth: 0.,
                gain: 1.
            },
            0.
        );
        nodes.len()
    ];
    let reach = model.axes.x.max(model.axes.y).max(1.);
    let mut result: Vec<Body> = Vec::with_capacity(nodes.len());
    for (i, node) in nodes.iter().enumerate() {
        let parent = if node.parent >= i { 0 } else { node.parent };
        let primary = parent == 0;
        let mut opacity = 1.;
        let mut label_gap = 0.;
        let (track, q, size) = if i == 0 {
            let q = Projection {
                at: cam.origin,
                depth: 0.,
                gain: 1.,
            };
            (None, q, model.unit * cam.zoom)
        } else if primary {
            let t = model.planet(ranks[i]);
            let q = t.point(t.angle);
            let size = model.planet_size(ranks[i], q.depth);
            planets[i] = (q, size);
            // The title clears the moon ring, as drawSystem's labelGap.
            label_gap = 7.;
            if counts[i] > 0 {
                let ring = model.moon(&t, q, size, ranks[i], 0, 1);
                if let Path::Ring { u, v, .. } = ring.path {
                    let extent = u.y.hypot(v.y);
                    let diameter = (size * 0.46).clamp(moon_least, 52.);
                    label_gap = (extent + (diameter - size) / 2. + 8.).round().max(7.);
                }
            }
            (Some(t), q, size)
        } else if let Some(t) = arms.get(i).copied().flatten() {
            let band = node.layer as f32;
            opacity = model
                .unfold
                .min(reveal(cam.zoom, 1.01 - 0.09 * band, 0.91 - 0.09 * band));
            let q = t.point(t.angle);
            let least = if model.compact {
                9.
            } else if cam.stage.width() < 600. {
                12.
            } else {
                15.
            };
            let scale = (1. + 0.31 * q.depth) * (1. - 0.28 * model.camera.edge() * model.k);
            let size = (model.unit * cam.zoom * (0.46 - 0.032 * band) * scale).max(least);
            planets[i] = (q, size);
            label_gap = 0.65 * size + 6.;
            (Some(t), q, size)
        } else {
            let (seen, planet) = planets[parent];
            let home = result[parent].track.unwrap_or(model.planet(0));
            let outer = nodes[parent].layer > 0;
            let rank = if outer { parent } else { ranks[parent] };
            let t = model.moon(&home, seen, planet, rank, ranks[i], counts[parent]);
            let q = t.point(t.angle);
            let lean = match t.path {
                Path::Ring { lean, .. } => lean,
                Path::Disk { .. } => 0.,
            };
            // The moon's own depth on its tilted ring sets size and light.
            let z = t.angle.sin() * lean;
            let best = if ranks[i] == 0 { 1.15 } else { 1. };
            opacity = 1. + 0.34 * z.min(0.);
            // The cover fills 65% of the moon's slot (`--moon-scale`); hit-testing
            // widens it back to the slot.
            let slot = (planet * 0.46).clamp(moon_least, 52.) * best * (1. + 0.21 * z);
            let size = if outer {
                opacity *= result[parent].opacity;
                (planet * 0.32).max(6.) * (1. + 0.21 * z)
            } else {
                slot * MOON_ART
            };
            (Some(t), q, size)
        };
        result.push(Body {
            world: (q.at - cam.origin) / reach,
            rect: Rect::from_center_size(q.at, Vec2::splat(size.clamp(2., 400.))),
            depth: q.depth,
            primary,
            track,
            ring: track.filter(|t| t.moon),
            opacity,
            slot: None,
            label_gap,
        });
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(total: usize, moons: usize) -> Vec<Node> {
        let mut nodes = vec![Node::default(); total + 1];
        for parent in 1..=total {
            nodes.extend(vec![
                Node {
                    parent,
                    ..Default::default()
                };
                moons
            ]);
        }
        nodes
    }
    fn camera() -> Camera {
        Galaxy::default().orbit_camera(geometry::stage(
            Rect::from_min_size(Pos2::ZERO, vec2(1363., 936.)),
            218.,
        ))
    }

    #[test]
    fn discovery_unfolds_across_the_stage_without_moving_home_moons_at_normal_zoom() {
        let mut nodes = scene(8, 3);
        let base = nodes.len();
        let mut cam = camera();
        let original = geometry::layout(cam, &nodes, true);
        let mut parents: Vec<_> = (1..=8).collect();
        for layer in 1..=5 {
            for parent in &mut parents {
                let i = nodes.len();
                nodes.push(Node {
                    parent: *parent,
                    layer,
                    ..Default::default()
                });
                nodes.push(Node {
                    parent: i,
                    ..Default::default()
                });
                *parent = i;
            }
        }
        let near = geometry::layout(cam, &nodes, true);
        for (a, b) in near.iter().zip(&original) {
            assert_eq!(a.rect, b.rect);
        }
        assert!(near[base..].iter().all(|b| b.opacity == 0.));
        cam.zoom = 0.65;
        let opening = geometry::layout(cam, &nodes, true);
        assert!(opening[base].opacity > 0.9 && opening[base + 1].opacity > 0.6);
        assert!(opening.last().unwrap().opacity == 0.);
        cam.zoom = 0.33;
        for depth in [0., 1.] {
            cam.orbit_depth = depth;
            let far = geometry::layout(cam, &nodes, true);
            let mut bounds = Rect::NOTHING;
            for pair in far[base..].chunks_exact(2) {
                let (planet, moon) = (pair[0], pair[1]);
                bounds.extend_with(planet.rect.center());
                assert!(!planet.primary && planet.ring.is_none() && moon.ring.is_some());
                assert!(planet.opacity > 0.99 && moon.opacity > 0.6);
                assert!(
                    moon.rect.center().distance(planet.rect.center()) < 1.3 * planet.rect.width()
                );
            }
            assert!(bounds.width() > cam.stage.width() * 0.65);
            assert!(bounds.height() > cam.stage.height() * 0.61);
        }
    }

    fn songs(ids: &[usize]) -> Vec<Node> {
        let mut nodes = vec![Node::default()];
        nodes.extend(ids.iter().map(|&id| Node {
            track_id: Some(id),
            title: format!("song {id}"),
            ..Default::default()
        }));
        nodes
    }

    fn frame(smooth: &mut Smooth, nodes: &[Node], dt: f32) -> Vec<Body> {
        let cam = camera();
        let mut bodies = geometry::layout(cam, nodes, true);
        smooth.apply(nodes, &mut bodies, dt, false);
        bodies
    }

    #[test]
    fn reordered_planets_glide_and_settle_instead_of_jumping() {
        let mut smooth = Smooth::default();
        let before = songs(&[1, 2, 3, 4, 5, 6]);
        let first = frame(&mut smooth, &before, 0.016);
        let start = first[1].rect.center();
        // Song 1 moves from the first slot to the last, as after a play.
        let after = songs(&[2, 3, 4, 5, 6, 1]);
        let next = frame(&mut smooth, &after, 0.016);
        assert!(next[6].rect.center().distance(start) < 12., "jumped");
        let target = geometry::layout(camera(), &after, true)[6].rect.center();
        let mut last = next;
        for _ in 0..240 {
            last = frame(&mut smooth, &after, 0.016);
        }
        assert!(last[6].rect.center().distance(target) < 2.);
        assert!(!smooth.animating());
    }
    #[test]
    fn moon_rings_and_arms_stay_on_their_gliding_planet() {
        let mut smooth = Smooth::default();
        // Every planet changes slot and radius when the first song moves
        // to the end, so they all glide.
        let ids: Vec<usize> = (1..=24).collect();
        let with_moons = |ids: &[usize]| {
            let mut nodes = songs(ids);
            for parent in 1..=ids.len() {
                for _ in 0..3 {
                    nodes.push(Node {
                        parent,
                        ..Default::default()
                    });
                }
            }
            nodes
        };
        frame(&mut smooth, &with_moons(&ids), 0.016);
        let mut moved = ids.clone();
        moved.rotate_left(1);
        let nodes = with_moons(&moved);
        let gliding = frame(&mut smooth, &nodes, 0.016);
        let target = geometry::layout(camera(), &nodes, true);
        assert!(smooth.animating());
        // Some planet really glides on another radius in this frame.
        assert!(gliding.iter().zip(&target).any(|(b, t)| {
            matches!((b.track, t.track), (Some(a), Some(g)) if !a.moon && a.scale() != g.scale())
        }));
        for (i, b) in gliding.iter().enumerate().skip(1) {
            let t = b.track.unwrap();
            if b.primary {
                // The arm ends exactly on the planet as drawn.
                let end = t.spiral().unwrap().at;
                assert!(end.distance(b.rect.center()) < 0.01);
                assert!(
                    t.spiral_origin()
                        .unwrap()
                        .at
                        .distance(gliding[0].rect.center())
                        < 0.01
                );
            } else {
                let planet = gliding[nodes[i].parent].rect.center();
                assert!(b.ring.unwrap().anchor().distance(planet) < 0.01);
                assert!(t.anchor().distance(planet) < 0.01);
            }
        }
    }
    #[test]
    fn songs_enter_and_leave_the_orbit_the_same_spiralling_way() {
        let mut smooth = Smooth::default();
        let few = songs(&[1, 2, 3]);
        // The first frame of a map is already in place.
        assert!(frame(&mut smooth, &few, 0.016)[1].opacity > 0.99);
        let more = songs(&[1, 2, 3, 4]);
        let entering = frame(&mut smooth, &more, 0.016);
        assert!(entering[4].opacity < 0.05, "fades in");
        let settled = geometry::layout(camera(), &more, true)[4].rect.center();
        let sun = entering[0].rect.center();
        assert!(entering[4].rect.center().distance(sun) > settled.distance(sun));
        for _ in 0..120 {
            frame(&mut smooth, &more, 0.016);
        }
        // Song 2 leaves: it keeps drawing as a ghost moving outward.
        frame(&mut smooth, &songs(&[1, 3, 4]), 0.016);
        let ghost = smooth.ghosts(camera());
        assert_eq!(ghost.len(), 1);
        assert_eq!(ghost[0].0.track_id, Some(2));
        let near = ghost[0].1.center().distance(sun);
        for _ in 0..30 {
            frame(&mut smooth, &songs(&[1, 3, 4]), 0.016);
        }
        let later = smooth.ghosts(camera());
        assert!(later[0].1.center().distance(sun) > near && later[0].2 < ghost[0].2);
        for _ in 0..90 {
            frame(&mut smooth, &songs(&[1, 3, 4]), 0.016);
        }
        assert!(smooth.ghosts(camera()).is_empty());
    }
    #[test]
    fn eccentric_anomaly_sweeps_equal_areas() {
        let e = 0.115;
        let mut previous = 0.;
        for step in 1..=720 {
            let mean = step as f32 * TAU / 360.;
            let angle = eccentric_anomaly(mean, e);
            let sector = angle - e * angle.sin();
            assert!((sector - previous - TAU / 360.).abs() < 0.000004);
            previous = sector;
        }
        let near = eccentric_anomaly(0.01, e);
        let far = eccentric_anomaly(PI + 0.01, e) - PI;
        assert!(near > 1.2 * far);
    }

    fn close(a: &[f32], b: &[f32]) {
        assert_eq!(a.len(), b.len());
        for (x, y) in a.iter().zip(b) {
            assert!((x - y).abs() < 1e-3, "{a:?} != {b:?}");
        }
    }
    #[test]
    fn radii_bearings_and_turns_match_the_web() {
        close(&orbit_radii(&[0.]), &[1.145]);
        close(
            &orbit_radii(&[0.; 8]),
            &[1.0312, 1.08, 1.1287, 1.1775, 1.2262, 1.275, 1.3237, 1.3725],
        );
        close(
            &orbit_radii(&[0.; 11]),
            &[
                0.8863, 0.942, 0.9978, 1.0535, 1.1092, 1.165, 1.2207, 1.2765, 1.5588, 1.6258,
                1.7002,
            ],
        );
        close(
            &orbit_radii(&[20., 14., 8., 2.]),
            &[1.0312, 1.145, 1.2587, 1.3725],
        );
        let bearings: Vec<f32> = (0..11).map(|i| orbit_bearing(i, 11)).collect();
        // The first turn of 8, then a turn of 3 offset by half a cell of 12.
        let expected: Vec<f32> = (0..8)
            .map(|k| k as f32 * TAU / 8.)
            .chain((0..3).map(|k| TAU / 16. + k as f32 * TAU / 3.))
            .collect();
        close(&bearings, &expected);
        let bearings: Vec<f32> = (0..5).map(|i| orbit_bearing(i, 5)).collect();
        close(&bearings, &[0., 1.2566, 2.5133, 3.7699, 5.0265]);
        close(
            &[
                planet_turn(10., 0, 8),
                planet_turn(10., 3, 4),
                planet_turn(0.5, 2, 8),
            ],
            &[-2.00418, -1.89063, -0.12221],
        );
    }
    #[test]
    fn every_planet_has_its_own_radius_and_one_shared_rate() {
        for n in [2, 8, 11, 24] {
            let lanes = orbit_radii(&vec![0.; n]);
            assert!(lanes.windows(2).all(|w| w[1] > w[0]), "{n}: {lanes:?}");
        }
        for i in 0..8 {
            for step in 0..2000 {
                let t = step as f32 * 0.1;
                assert!((planet_turn(t, i, 8) + 0.21 * t).abs() <= 0.125 + 1e-4);
            }
        }
    }
    #[test]
    fn planets_turn_counterclockwise_from_the_top() {
        let nodes = scene(8, 0);
        let cam = camera();
        let sun = cam.origin;
        let start = layout(cam, &nodes, true)[1].rect.center();
        assert!(
            start.y < sun.y - 100. && (start.x - sun.x).abs() < 40.,
            "{start:?}"
        );
        let later = layout(Camera { phase: 2., ..cam }, &nodes, true)[1]
            .rect
            .center();
        // Counter-clockwise with y down: the top planet moves left.
        assert!(later.x < start.x - 20., "{start:?} {later:?}");
        // The sun is at the center of the ellipse, not at a focus.
        let bodies = layout(cam, &scene(8, 0), true);
        let mean = bodies[1..]
            .iter()
            .fold(Vec2::ZERO, |s, b| s + (b.rect.center() - sun))
            / 8.;
        assert!(mean.x.abs() < 30., "{mean:?}");
    }
    #[test]
    fn arms_start_at_the_sun_and_end_on_the_planet() {
        let nodes = scene(11, 2);
        for depth in [0., 0.5, 1.] {
            let cam = Camera {
                phase: 13.,
                orbit_depth: depth,
                ..camera()
            };
            let bodies = layout(cam, &nodes, true);
            for b in bodies.iter().skip(1).filter(|b| b.primary) {
                let arm = painting::arm(b).unwrap();
                assert!(arm[0].distance(bodies[0].rect.center()) < 0.01);
                assert!(arm.last().unwrap().distance(b.rect.center()) < 0.01);
            }
        }
    }
    #[test]
    fn bonds_follow_the_disk_ellipse() {
        let cam = Camera {
            orbit_depth: 0.,
            pitch: 0.,
            ..camera()
        };
        let model = System::new(cam, &[0.; 8]);
        let mut a = model.planet(0);
        let mut b = a;
        a.angle = 0.;
        b.angle = 1.2;
        let (x, y) = (a.spiral().unwrap(), b.spiral().unwrap());
        let [c1, c2] = handles(&x, &y, true);
        let mid = cubic(x.at, c1, c2, y.at, 2)[1];
        let expected = a.point(0.6).at;
        let lane = model.axes.x * model.lanes[0];
        assert!(
            mid.distance(expected) < 0.015 * lane,
            "{mid:?} {expected:?}"
        );
    }
    #[test]
    fn moons_circle_their_planet_on_a_tilted_ring() {
        let nodes = scene(8, 5);
        let bodies = layout(camera(), &nodes, true);
        for parent in 1..=8 {
            let planet = bodies[parent];
            let moons: Vec<_> = (9..nodes.len())
                .filter(|&i| nodes[i].parent == parent)
                .collect();
            let r = planet.rect.width() * 1.13;
            let mut angles = vec![];
            for &i in &moons {
                let t = bodies[i].track.unwrap();
                let d = bodies[i].rect.center().distance(planet.rect.center());
                assert!(
                    d <= r + 0.5 && d >= r * (0.83f32 + 0.09).cos() - 0.5,
                    "{d} {r}"
                );
                angles.push(t.angle);
                // The cover fills 65% of its slot, as `--moon-scale`.
                let slot = (planet.rect.width() * 0.46).clamp(14., 52.);
                let w = bodies[i].rect.width();
                assert!(w <= slot * 1.15 * 1.21 * MOON_ART + 1e-3, "{w} {slot}");
                assert!(w >= slot * 0.79 * MOON_ART - 1e-3, "{w} {slot}");
            }
            for w in angles.windows(2) {
                assert!((w[1] - w[0] - TAU / 5.).abs() < 1e-4);
            }
        }
    }
    #[test]
    fn titles_quiet_down_as_on_the_web() {
        use painting::quiet_title;
        // The first turn of eight keeps its titles at the opening zoom.
        assert!(!quiet_title(1., 40., 0) && !quiet_title(1., 40., 7));
        // Past it, titles wait for 110%, hover or playback.
        assert!(quiet_title(1., 40., 8) && !quiet_title(1.1, 40., 8));
        // Zoomed out to 80% or with a small cover, every title is quiet.
        assert!(quiet_title(0.8, 40., 0) && quiet_title(1.5, 27., 0));
    }
    #[test]
    fn auto_camera_turns_shears_and_rocks_within_bounds() {
        let mut auto = AutoCamera::default();
        let start = 0.24;
        let mut max_tilt: f32 = 0.;
        for _ in 0..36000 {
            auto.advance(0.6 * 0.36 / 6., start + auto.tilt);
            assert!(auto.shear.abs() <= 0.22);
            max_tilt = max_tilt.max((start + auto.tilt).abs());
        }
        assert!(max_tilt <= 35f32.to_radians() + 1e-3);
        assert!(max_tilt > 34f32.to_radians());
        assert!(auto.yaw.abs() <= 0.24 + 1e-3);
        // A tilt beyond the limit returns gradually, without a jump.
        let mut steep = AutoCamera::default();
        steep.advance(0.1, 1.2);
        assert!((steep.tilt + 0.1 * 0.6 * 0.65).abs() < 1e-4);
    }

    #[test]
    fn low_windows_do_not_teleport_songs_across_the_player() {
        let nodes = scene(8, 0);
        for (w, h) in [(853., 480.), (1280., 720.), (1363., 936.)] {
            let stage = geometry::stage(Rect::from_min_size(Pos2::ZERO, vec2(w, h)), 218.);
            let mut cam = Galaxy::default().camera(stage);
            let mut previous = layout(cam, &nodes, false);
            for step in 1..=3600 {
                cam.spin = TAU * step as f32 / 3600.;
                let bodies = layout(cam, &nodes, false);
                for (prev, next) in previous.iter().zip(&bodies) {
                    let distance = prev.rect.center().distance(next.rect.center());
                    assert!(distance < 9., "jump of {distance} at {w}x{h} frame {step}");
                }
                previous = bodies;
            }
        }
    }

    #[test]
    fn same_orbit_at_30_60_and_120_hz() {
        let mut results = Vec::new();
        for hz in [30, 60, 120] {
            let mut clock = Clock::default();
            let dt = 1. / hz as f32;
            clock.step(dt, 1., false, false);
            assert!(clock.time() > 0.);
            for _ in 1..10 * hz {
                clock.step(dt, 1., false, false)
            }
            let a = System::new(camera(), &[0.; 8]).planet(0);
            let b = System::new(
                Camera {
                    phase: clock.time(),
                    ..camera()
                },
                &[0.; 8],
            )
            .planet(0);
            assert!((0.17..0.24).contains(&((a.angle - b.angle) / TAU)));
            for _ in 0..hz {
                clock.step(dt, 1., false, true);
            }
            assert!(!clock.running(true));
            let before_pause = clock.time();
            for _ in 0..hz {
                clock.step(dt, 1., true, false);
            }
            assert_eq!(before_pause, clock.time());
            for _ in 0..hz {
                clock.step(dt, 2., false, false);
            }
            results.push(clock.time());
        }
        for t in &results {
            assert!((t - results[0]).abs() < 0.00001)
        }
    }
    #[test]
    fn every_guide_uses_the_same_projection_as_its_bodies() {
        let nodes = scene(24, 8);
        for zoom in [0.42, 1., 2.] {
            let cam = Camera {
                phase: 7.4,
                spin: 1.7,
                pitch: 0.71,
                zoom,
                ..camera()
            };
            let bodies = layout(cam, &nodes, true);
            assert_eq!(
                bodies
                    .iter()
                    .filter_map(|b| b.track)
                    .filter(|t| t.leader)
                    .count(),
                24
            );
            for (i, b) in bodies.iter().enumerate().skip(1) {
                let t = b.track.unwrap();
                let p = t.point(t.angle);
                assert!(p.at.distance(b.rect.center()) < 0.001);
                assert_eq!(p.depth, b.depth);
                if t.moon {
                    let depth = bodies[nodes[i].parent].depth;
                    assert!(t.point(PI / 2.).depth > depth);
                    assert!(t.point(-PI / 2.).depth < depth);
                }
            }
        }
    }
    #[test]
    fn planets_stay_visible_and_apart_through_a_revolution() {
        // About one and a half turns of the orbit.
        for count in [8, 10, 11, 17, 24] {
            let nodes = scene(count, 5);
            for step in 0..180 {
                let cam = Camera {
                    phase: step as f32 * 0.9,
                    ..camera()
                };
                let bodies = layout(cam, &nodes, true);
                for (i, body) in bodies.iter().enumerate().skip(1) {
                    let at = body.rect.center();
                    let d = body.rect.width();
                    let at_step = format!("count={count}, index={i}, step={step}");
                    if !body.primary {
                        if count <= 11 {
                            assert!(cam.stage.expand(8.).contains(at), "{at_step}");
                        }
                        continue;
                    }
                    if count <= 17 {
                        assert!(cam.stage.contains_rect(body.rect), "{at_step}");
                    } else {
                        assert!(cam.stage.expand(d / 2.).contains(at), "{at_step}");
                    }
                    for other in bodies[1..i].iter().filter(|b| b.primary) {
                        let gap = at.distance(other.rect.center());
                        let least = if count <= 17 {
                            (d + other.rect.width()) / 2.
                        } else {
                            0.7 * d.max(other.rect.width())
                        };
                        assert!(gap > least, "overlap {at_step}: {gap} {least}");
                    }
                }
            }
        }
    }

    /// Draw the geometry of an orbit as a PNG, to compare with recordings of
    /// sonexo.app: `SONEXO_ORBIT_PNG=out.png cargo test dump_orbit_png --
    /// --ignored`. `SONEXO_ORBIT_PHASE` sets the clock (default 33 s).
    #[test]
    #[ignore]
    fn dump_orbit_png() {
        let Ok(path) = std::env::var("SONEXO_ORBIT_PNG") else {
            return;
        };
        let phase = std::env::var("SONEXO_ORBIT_PHASE")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(33.);
        let bounds = Rect::from_min_size(Pos2::ZERO, vec2(1280., 720.));
        let cam = Camera {
            phase,
            ..Galaxy::default().orbit_camera(geometry::stage(bounds, 218.))
        };
        let nodes = scene(11, 5);
        let bodies = layout(cam, &nodes, true);
        let mut img = image::RgbaImage::from_pixel(1280, 720, image::Rgba([11, 11, 18, 255]));
        let mut blend = |x: i32, y: i32, c: [u8; 3], a: f32| {
            if x < 0 || y < 0 || x >= 1280 || y >= 720 {
                return;
            }
            let p = img.get_pixel_mut(x as u32, y as u32);
            for (channel, &target) in p.0.iter_mut().zip(&c) {
                *channel = (*channel as f32 * (1. - a) + target as f32 * a) as u8;
            }
        };
        // Depth, points, color, alpha and the radius of a disc (0 for a line).
        type Shape = (f32, Vec<Pos2>, [u8; 3], f32, f32);
        let mut shapes: Vec<Shape> = vec![];
        for b in bodies.iter().skip(1) {
            if let Some(arm) = painting::arm(b) {
                shapes.push((-9., arm, [255, 186, 78], 0.44, 0.));
            }
        }
        for (a, z) in [(1, 2), (2, 6), (3, 9), (5, 11), (7, 10)] {
            let (x, y) = (
                bodies[a].track.unwrap().spiral().unwrap(),
                bodies[z].track.unwrap().spiral().unwrap(),
            );
            let [c1, c2] = handles(&x, &y, true);
            shapes.push((-9., cubic(x.at, c1, c2, y.at, 48), [145, 194, 255], 0.6, 0.));
        }
        for (i, b) in bodies.iter().enumerate() {
            if let Some(t) = b.ring.filter(|t| t.leader) {
                let ring = (0..=64).map(|s| t.point(TAU * s as f32 / 64.).at).collect();
                shapes.push((b.depth - 0.001, ring, [167, 216, 255], 0.4, 0.));
            }
            let color = if i == 0 {
                [255, 176, 48]
            } else if b.primary {
                [216, 216, 224]
            } else {
                [127, 168, 216]
            };
            let depth = if i == 0 { 0. } else { b.depth };
            shapes.push((
                depth,
                vec![b.rect.center()],
                color,
                b.opacity,
                b.rect.width() / 2.,
            ));
        }
        shapes.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (_, points, color, alpha, radius) in shapes {
            if radius > 0. {
                let c = points[0];
                let r = radius.ceil() as i32;
                for dy in -r..=r {
                    for dx in -r..=r {
                        if ((dx * dx + dy * dy) as f32) <= radius * radius {
                            blend(c.x as i32 + dx, c.y as i32 + dy, color, alpha);
                        }
                    }
                }
                continue;
            }
            for w in points.windows(2) {
                let steps = w[0].distance(w[1]).ceil().max(1.) as usize;
                for s in 0..steps {
                    let p = w[0].lerp(w[1], s as f32 / steps as f32);
                    blend(p.x as i32, p.y as i32, color, alpha);
                }
            }
        }
        img.save(path).unwrap();
    }

    #[test]
    fn selecting_a_moving_moon_respects_pause_and_input_focus() {
        let ctx = egui::Context::default();
        let screen = Rect::from_min_size(Pos2::ZERO, vec2(1024., 720.));
        let nodes = scene(8, 5);
        let mut view = Galaxy::default();
        let mut time = 0.;
        let mut frame = |view: &mut Galaxy, focused: bool, events: Vec<egui::Event>| {
            time += 1. / 60.;
            let raw = egui::RawInput {
                focused,
                events,
                time: Some(time),
                screen_rect: Some(screen),
                ..Default::default()
            };
            let mut hit = Event::default();
            let _ = ctx.run(raw, |ctx| {
                egui::CentralPanel::default()
                    .frame(egui::Frame::NONE)
                    .show(ctx, |ui| {
                        hit = view.show(ui, &nodes, true, None, false);
                    });
            });
            hit
        };
        frame(&mut view, true, vec![]);
        let t = view.flow;
        assert!(t > 0.);
        frame(&mut view, false, vec![]);
        assert_eq!(view.flow, t);
        view.frozen = true;
        frame(&mut view, true, vec![]);
        view.frozen = false;
        view.reduced = true;
        frame(&mut view, true, vec![]);
        view.reduced = false;
        view.orbit_paused = true;
        frame(&mut view, true, vec![]);
        assert_eq!(view.flow, t);
        view.orbit_paused = false;
        frame(&mut view, true, vec![]);
        assert!(view.flow > t);
        let map = layout(view.orbit_camera(geometry::stage(screen, 0.)), &nodes, true);
        let target = map[9].rect.center();
        let input = |pressed| egui::Event::PointerButton {
            pos: target,
            button: egui::PointerButton::Primary,
            pressed,
            modifiers: egui::Modifiers::NONE,
        };
        let hit = frame(
            &mut view,
            true,
            vec![egui::Event::PointerMoved(target), input(true)],
        );
        assert_eq!(hit.hovered, Some(9));
        let hit = frame(&mut view, true, vec![input(false)]);
        assert_eq!(hit.clicked, Some(9));
        assert!(hit.action_center.is_none());
    }
}
