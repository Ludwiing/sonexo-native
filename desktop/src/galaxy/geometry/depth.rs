//! Song branches beyond the first two rings. Based on branchSlots in
//! map/network.js and orbitLayer in explore3d.js (sr3m/sonexo, MIT).
use super::*;

/// Keep the current layer and six earlier ones. Crossfade at fractional
/// levels rather than popping an entire ring in or out during a pinch.
pub(super) fn retained(level: f32, band: f32) -> f32 {
    smooth(band + 7. - level)
}

#[derive(Clone, Copy)]
pub(super) struct Place {
    theta: f32,
    rank: usize,
    count: usize,
}

/// Order each ring around the resting angles of its parents. A constant
/// offset between successive rings creates logarithmic arms. Reconstruct
/// the inner angles even if their rings have since left the viewport, so
/// that crossing a level never switches the places of two visible songs.
pub(super) fn places(
    cam: Camera,
    level: f32,
    nodes: &[Node],
    first: &[(usize, f32)],
) -> Vec<Option<Place>> {
    let last = (level + 0.56).min(cam.reveal).min(13.) as usize;
    if last < 2 || !nodes.iter().any(|n| n.layer >= 2) {
        return Vec::new();
    }
    let limit = branch_slots(cam.stage, false);
    let mut rings = vec![Vec::new(); last + 1];
    for (i, n) in nodes.iter().enumerate() {
        if n.layer >= 2 && n.parent < i {
            if let Some(ring) = rings.get_mut(n.layer as usize) {
                ring.push(i);
            }
        }
    }
    let mut result = vec![None; nodes.len()];
    for (rank, &(i, theta)) in first.iter().enumerate() {
        result[i] = Some(Place {
            theta,
            rank,
            count: first.len(),
        });
    }
    for ring in rings.iter_mut().skip(2) {
        // On smaller screens favor branches whose parent has a slot.
        let parent = |i: usize| result[nodes[i].parent];
        if ring.len() > limit {
            ring.sort_by_key(|&i| parent(i).is_none());
            ring.truncate(limit);
        }
        let count = ring.len();
        if count == 0 {
            continue;
        }
        let step = TAU / count as f32;
        let angle = |i: usize| parent(i).map_or(0., |p| p.theta.rem_euclid(TAU));
        ring.sort_by(|&a, &b| angle(a).total_cmp(&angle(b)).then(a.cmp(&b)));
        // Center the sweep on +0.52 radians, even around the 0/2π seam
        // and when two songs are children of the same parent.
        let (sin, cos) = ring.iter().enumerate().fold((0., 0.), |(s, c), (k, &i)| {
            let delta = angle(i) - k as f32 * step;
            (s + delta.sin(), c + delta.cos())
        });
        let start = sin.atan2(cos) + 0.52;
        for (rank, &i) in ring.iter().enumerate() {
            let theta = start + rank as f32 * step;
            result[i] = Some(Place { theta, rank, count });
        }
    }
    result
}

impl Place {
    pub(super) fn project(
        self,
        cam: Camera,
        band: f32,
        i: usize,
        flat_at: impl Fn(Vec2) -> Projection,
    ) -> (Vec2, Projection, f32, Option<Slot>) {
        let (w, h) = (cam.stage.width().max(1.), cam.stage.height().max(1.));
        let mobile = w < 681.;
        let size = (w * if mobile { 0.115 } else { 0.055 })
            .min(h * 0.078)
            .round()
            .clamp(if mobile { 31. } else { 34. }, 70.);
        let phase = band * 2.39996;
        let j = self.rank as f32;
        let side = size * (0.95 + 0.08 * (phase + j * 8.13).sin());
        let (turn, radial, _) = planet_motion(cam.phase, i - 1, band, self.count);
        let reach = 0.73_f32.powf(-band);
        let scale = cam.zoom * reach;
        let theta = self.theta + turn;
        let world = Vec2::angled(theta) * reach;
        if cam.flat {
            let theta = theta + 0.096 * (j * 3.1 + phase).cos() * TAU / self.count as f32;
            let curve = |v: f32| v.signum() * v.abs().powf(0.83);
            let rx = w * 0.5 - size * 0.68 - if mobile { 6. } else { 24. };
            let ry = h * 0.5 - size * 0.61 - if h < 530. { 30. } else { 46. };
            let radius = radial * (0.98 + 0.041 * (phase + j * 7.4).cos());
            let offset = vec2(rx * curve(theta.cos()), ry * curve(theta.sin())) * radius;
            return (world, flat_at(offset * reach), side * scale, None);
        }
        let padding = if h < 460. {
            50.
        } else if mobile {
            72.
        } else {
            74.
        };
        let gutter = size * 0.51 + if mobile { 8. } else { 30. };
        let rx = (w * 0.28).max(w * 0.5 - (w * 0.052).max(gutter));
        let ry = (h * 0.22).max(h * 0.5 - padding - size * 0.48);
        let site = Slot {
            theta,
            band,
            radius: vec2(rx, ry) * scale * radial,
            ..Default::default()
        };
        let q = cam.on_disk(site);
        let factor = if h < 460. {
            0.69
        } else if mobile {
            0.8
        } else {
            0.9
        };
        let side =
            side * scale.min(1.26) * factor * (1. + q.depth * 0.31) * (1. - 0.28 * cam.edge());
        (world, q, side, Some(site))
    }
}
