//! Fresh maps float into place. On song changes the live ring and its
//! connections stay opaque. Only the artwork in a replaced slot dissolves.
use super::*;

/// The seconds an entry takes at most, with its stagger.
pub(super) const SPAN: f32 = 0.72 + 8. * 0.023;

/// A CSS `cubic-bezier(x1, y1, x2, y2)` timing function at `x`.
pub(super) fn bezier(x1: f32, y1: f32, x2: f32, y2: f32, x: f32) -> f32 {
    if x <= 0. {
        return 0.;
    }
    if x >= 1. {
        return 1.;
    }
    let curve = |a: f32, b: f32, t: f32| {
        let u = 1. - t;
        3. * u * u * t * a + 3. * u * t * t * b + t * t * t
    };
    let (mut lo, mut hi) = (0f32, 1f32);
    for _ in 0..24 {
        let mid = (lo + hi) * 0.5;
        if curve(x1, x2, mid) < x {
            lo = mid
        } else {
            hi = mid
        }
    }
    curve(y1, y2, (lo + hi) * 0.5)
}
/// sonexo.app's `--ease`.
fn web_ease(x: f32) -> f32 {
    bezier(0.2, 0.7, 0.24, 1., x)
}
/// CSS `ease-in-out`.
fn ease_in_out(x: f32) -> f32 {
    bezier(0.42, 0., 0.58, 1., x)
}
/// The stagger of record `index` (the node index, the center being 0):
/// ((j + 1) % 9) × 23 ms for the web's record j = index − 1.
fn delay(index: usize) -> f32 {
    (index % 9) as f32 * 0.023
}

fn alpha(elapsed: f32, index: usize) -> f32 {
    web_ease((elapsed - delay(index)) / 0.44)
}

/// A fresh map's cover rises 9 px while it grows from 91%.
pub(super) fn float(elapsed: f32, index: usize) -> (f32, f32) {
    let f = web_ease((elapsed - delay(index)) / 0.44);
    (0.91 + 0.09 * f, 9. * (1. - f))
}
/// The center title fades in with the planets on a song change.
pub(super) fn center_title(elapsed: f32, song: bool) -> f32 {
    if song {
        ease_in_out(elapsed / 0.72)
    } else {
        1.
    }
}

impl Galaxy {
    /// The entry fade of record `i` on the song map.
    pub(super) fn entry_alpha(&self, i: usize) -> f32 {
        if self.entry_song || i == 0 || self.entry >= SPAN {
            1.
        } else {
            alpha(self.entry, i)
        }
    }
    pub(super) fn entry_wires(&self) -> f32 {
        if self.entry_song || self.entry >= SPAN {
            1.
        } else {
            web_ease(self.entry / 0.6)
        }
    }

    // The new cover is painted first at normal opacity. Draw the old one
    // over it in the same moving slot, never fading both through black.
    pub(super) fn blend_cover(&self, p: &Painter, i: usize, node: &Node, r: Rect, corner: u8) {
        if self.outgoing.is_empty() || self.entry >= 0.42 || i == 0 {
            return;
        }
        let Some((_, old, _)) = self.outgoing.iter().find(|(slot, old, from)| {
            *slot == i
                && old.track_id != node.track_id
                && from.center().distance(r.center()) < r.width().max(24.)
        }) else {
            return;
        };
        // Cover requests can evict a texture while the next map loads.
        if old
            .texture
            .is_some_and(|id| p.ctx().tex_manager().read().meta(id).is_none())
        {
            return;
        }
        let mut overlay = p.clone();
        overlay.multiply_opacity(1. - follow::ease(self.entry / 0.42));
        art::draw_cover(&overlay, r, old, corner);
    }
    pub(super) fn entry_title(&self) -> f32 {
        if self.entry >= SPAN {
            1.
        } else {
            center_title(self.entry, self.entry_song)
        }
    }
    /// A fresh map's covers float up into place. Applied once after layout
    /// so painting and hit testing agree.
    pub(super) fn float_in(&self, bodies: &mut [Body]) {
        if self.entry_song || self.entry >= SPAN {
            return;
        }
        for (i, b) in bodies.iter_mut().enumerate().skip(1) {
            let (scale, drop) = float(self.entry, i);
            b.rect =
                Rect::from_center_size(b.rect.center() + vec2(0., drop), b.rect.size() * scale);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bezier_matches_css_timing_functions() {
        for x in [0., 0.25, 0.5, 0.75, 1.] {
            // cubic-bezier(0, 0, 1, 1) is linear.
            assert!((bezier(0., 0., 1., 1., x) - x).abs() < 1e-4);
        }
        assert!((ease_in_out(0.5) - 0.5).abs() < 1e-4);
        assert!(ease_in_out(0.1) < 0.1 && ease_in_out(0.9) > 0.9);
        // The web's --ease rises fast and lands softly.
        assert!(web_ease(0.25) > 0.6);
        assert_eq!(web_ease(-1.), 0.);
        assert!((web_ease(2.) - 1.).abs() < 1e-6);
    }
    #[test]
    fn song_changes_keep_all_rings_and_links_opaque() {
        for frame in 0..60 {
            let scene = Galaxy {
                entry: frame as f32 / 60.,
                entry_song: true,
                ..Default::default()
            };
            assert_eq!(scene.entry_wires(), 1.);
            for index in 0..256 {
                assert_eq!(scene.entry_alpha(index), 1.);
            }
        }
        assert_eq!(center_title(0., true), 0.);
        assert_eq!(center_title(0., false), 1.);
        assert_eq!(alpha(0.022, 1), 0.);
        assert!(alpha(0.03, 1) > 0.);
        assert_eq!(alpha(0.18, 8), 0.);
    }
    #[test]
    fn fresh_maps_float_covers_up_without_twisting_the_ring() {
        assert_eq!(float(0., 1).0, 0.91);
        assert_eq!(float(0., 1).1, 9.);
        let (scale, drop) = float(0.023 + 0.44, 1);
        assert!((scale - 1.).abs() < 1e-5 && drop.abs() < 1e-4);
        // Entry does not move the ring: the camera is the same at its start
        // and its end.
        let stage = Rect::from_min_size(Pos2::ZERO, vec2(1280., 720.));
        let start = Galaxy {
            transition: 0.,
            ..Default::default()
        }
        .camera(stage);
        let end = Galaxy::default().camera(stage);
        assert_eq!((start.spin, start.radius), (end.spin, end.radius));
        // Only a fresh map moves the covers.
        let mut nodes = vec![Node::default(); 5];
        for (i, n) in nodes.iter_mut().enumerate().skip(1) {
            n.score = Some(90. - i as f32);
        }
        let rest = layout(end, &nodes, false);
        let mut song = rest.clone();
        let scene = Galaxy {
            entry: 0.1,
            entry_song: true,
            ..Default::default()
        };
        scene.float_in(&mut song);
        assert!(song.iter().zip(&rest).all(|(a, b)| a.rect == b.rect));
        assert!(scene.entry_alpha(1) == 1. && scene.entry_alpha(0) == 1.);
        let fresh = Galaxy {
            entry: 0.1,
            ..Default::default()
        };
        let mut moved = rest.clone();
        fresh.float_in(&mut moved);
        assert_eq!(moved[0].rect, rest[0].rect);
        for (a, b) in moved.iter().zip(&rest).skip(1) {
            assert!(a.rect.center().y > b.rect.center().y);
            assert!(a.rect.width() < b.rect.width());
        }
        // Done: everything is in place and opaque.
        let done = Galaxy::default();
        assert_eq!(done.entry_alpha(3), 1.);
        assert_eq!(done.entry_wires(), 1.);
    }
}
