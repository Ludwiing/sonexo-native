//! Native implementation of Sonexo's loopPose and loopMorph, MIT, sr3m.
//! Only the projected copy moves. Navigation, ranking and orbital slots stay
//! intact when seeking, switching views or disabling the affinity loop.
use super::*;

fn ease(t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

#[derive(Copy, Clone)]
pub(super) struct Pose {
    pub index: usize,
    pub outgoing: f32,
    pub fraction: f32,
    /// How far the incoming album has left its orbit toward the center.
    pub lead: f32,
}
impl Pose {
    pub fn new(scene: &Galaxy, nodes: &[Node]) -> Option<Self> {
        let duration = scene.playing_duration;
        if scene.reduced
            || scene.playing != Some(0)
            || !duration.is_finite()
            || duration <= 0.
            || !scene.playing_elapsed.is_finite()
        {
            return None;
        }
        let index = nodes
            .iter()
            .enumerate()
            .skip(1)
            .find(|(_, n)| n.queued && n.parent == 0)?
            .0;
        // The last three seconds merge the next album, like the web. For a
        // YouTube song that span ends when the next video usually starts, so
        // the planet is swallowed while it loads, not before.
        let total = duration + scene.handoff.clamp(0., 4.);
        let fraction = (scene.playing_elapsed / total).clamp(0., 1.);
        let remaining = (1. - fraction) * total;
        let merge = 3_f32.min(total * 0.2);
        let outgoing = ease(remaining / merge);
        // The incoming album stays on its orbit for most of the song. It
        // leaves it only in the approach window and reaches its closest point
        // as the merge begins, as it did when it drifted in all song long.
        let window = approach_window(total);
        let lead = ease((window - remaining) / (window - merge).max(0.01));
        Some(Self {
            index,
            outgoing,
            fraction,
            lead,
        })
    }
    pub fn project(self, from: Rect, to: Rect) -> Rect {
        let distance = from.center().distance(to.center()).max(1.);
        let gap = (to.width() + from.width()) * 0.55;
        let approach = (0.8 * (1. - gap / distance).max(0.) + 0.05).min(0.67);
        if self.fraction <= 0. {
            return from;
        }
        if self.outgoing <= 0. {
            return to;
        }
        // The incoming album spirals off its live orbit. Keep the radial
        // envelope used by the liquid mask and turn the radius, never the
        // artwork. egui's positive Y points down, so rot90 follows the
        // decreasing azimuth of the song map. The audio clock drives both
        // components and the final angular speed falls to zero at handoff.
        let lead = self.lead;
        let collapse = 1. - self.outgoing;
        let radial = from.center() - to.center();
        let sweep = 0.32 * approach * lead + 1.30 * collapse * (1. + 0.32 * self.outgoing);
        let (s, c) = sweep.sin_cos();
        let reach = (1. - approach * lead) * self.outgoing;
        let center = to.center() + (radial * c + radial.rot90() * s) * reach;
        let grow = 1. - (1. - 0.2 * lead) * self.outgoing;
        Rect::from_center_size(center, from.size() + (to.size() - from.size()) * grow)
    }
    pub fn caption(self, i: usize) -> f32 {
        if i == self.index {
            ((0.68 - self.lead) / 0.2).clamp(0., 1.)
        } else if i == 0 {
            self.rim()
        } else {
            1.
        }
    }
    pub fn rim(self) -> f32 {
        1. - ease((1. - self.outgoing) / 0.2)
    }
}

// Cross sections normal to the joining axis are sampled more densely at
// the tips. Reuse the same strip mesh for both upright album textures.
pub(super) struct Liquid {
    pub pose: Pose,
    pub alpha: f32,
    pub blend: f32,
    pub round: f32,
    offset: Vec2,
    a: f32,
    b: f32,
    join: f32,
}
impl Liquid {
    pub fn new(pose: Pose, incoming: Rect, focus: Rect) -> Self {
        let mix = 1. - pose.outgoing;
        let offset = (incoming.center() - focus.center()) / focus.width().max(1.);
        let a = 0.5 * (1. - 0.32 * mix);
        let b = incoming.width() / (2. * focus.width().max(1.));
        let gap = offset.length() - a - b;
        Self {
            pose,
            offset,
            a,
            b,
            join: ease((0.19 - gap) / 0.19),
            round: ease(mix / 0.22) * ease((1. - mix) / 0.23),
            blend: ease((mix - 0.18) / 0.64),
            alpha: ease((mix - 0.015) / 0.1) * ease((0.98 - mix) / 0.12) * ease((0.19 - gap) / 0.1),
        }
    }
    pub fn base(&self, i: usize) -> f32 {
        if i == 0 {
            (1. - self.alpha) * (1. - self.blend)
        } else if i == self.pose.index {
            // As both profiles coincide, restore the final disk underneath
            // the mesh. Otherwise two half-transparent layers produce a
            // visible dark pulse just before handing off to the next track.
            1. - self.alpha * ease((self.pose.outgoing - 0.14) / 0.08)
        } else {
            // The rest of the map stays as it is.
            1.
        }
    }
    fn half_width(&self, u: f32) -> f32 {
        let d = self.offset.length();
        let left = self.a * self.a - u * u;
        let right = self.b * self.b - (u - d) * (u - d);
        let soft = 0.24_f32.min(self.a.min(self.b) * 0.84) * ease(d / 0.5);
        let h = if soft > 0. {
            (1. - (left - right).abs() / soft).max(0.)
        } else {
            0.
        };
        (left.max(right) + soft * h * h * 0.25).max(0.).sqrt()
    }
    fn mesh(&self, focus: Rect, incoming: bool, texture: egui::TextureId) -> Mesh {
        const ROWS: u32 = 18;
        const COLS: u32 = 72;
        let mut mesh = Mesh::with_texture(texture);
        mesh.reserve_vertices(((COLS + 1) * (ROWS + 1)) as usize);
        mesh.reserve_triangles((COLS * ROWS * 2) as usize);
        let d = self.offset.length();
        let axis = if d > 0. { self.offset / d } else { Vec2::X };
        let low = (-self.a).min(d - self.b);
        let high = self.a.max(d + self.b);
        let bleed = 1. + 0.16 * self.join * (1. - self.blend);
        let fade = ease((1. - self.blend) / 0.34);
        for column in 0..=COLS {
            let u = low + (high - low) * (0.5 - 0.5 * (PI * column as f32 / COLS as f32).cos());
            let half = self.half_width(u);
            for row in 0..=ROWS {
                let v = half * (row as f32 * 2. / ROWS as f32 - 1.);
                let q = axis * u + axis.rot90() * v;
                let local = if incoming {
                    (q - self.offset) / (self.b * bleed).max(0.001)
                } else {
                    q / (self.a * bleed)
                };
                // Smoothly clamp the atlas at the outside of a disk. The
                // radial mask and axial wipe keep a hard album corner from
                // appearing at the narrowest part of the neck.
                let source = local / local.length().max(1.);
                let uv = pos2(0.5 + source.x * 0.5, 0.5 + source.y * 0.5);
                let alpha = if incoming {
                    let edge = 0.06 - 0.65 * self.blend;
                    let axial = ease((local.dot(axis) * 0.5 + 0.5 - edge) / 0.45);
                    let radial = ease((1.2 - 0.2 * fade - local.length()) / (0.2 + 0.07 * fade));
                    let old_weight = ease(
                        (1.2 - 0.2 * fade - q.length() / (self.a * bleed)) / (0.2 + 0.07 * fade),
                    );
                    let seam = ease((u - self.a * 0.52) / (d - self.a * 0.52).max(0.05));
                    let bridge = seam + (1. - seam) * self.blend;
                    self.alpha * (radial * axial + (1. - radial) * (1. - old_weight) * bridge)
                } else {
                    self.alpha * ease(self.pose.outgoing / 0.17)
                };
                mesh.vertices.push(egui::epaint::Vertex {
                    pos: focus.center() + q * focus.width(),
                    uv,
                    color: tint(C::WHITE, alpha),
                });
                if column > 0 && row > 0 {
                    let k = column * (ROWS + 1) + row;
                    mesh.add_triangle(k - ROWS - 2, k - 1, k);
                    mesh.add_triangle(k - ROWS - 2, k, k - ROWS - 1);
                }
            }
        }
        mesh
    }
    pub fn draw(&self, p: &Painter, focus: Rect, nodes: &[Node]) {
        if self.alpha < 0.002 {
            return;
        }
        for i in [0, self.pose.index] {
            let texture = nodes[i]
                .texture
                .unwrap_or_else(|| art::fallback(p, &nodes[i], focus.width()));
            p.add(self.mesh(focus, i != 0, texture));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(elapsed: f32, duration: f32) -> (Galaxy, [Node; 2]) {
        let scene = Galaxy {
            playing: Some(0),
            playing_elapsed: elapsed,
            playing_duration: duration,
            ..Default::default()
        };
        (
            scene,
            [
                Node::default(),
                Node {
                    queued: true,
                    ..Default::default()
                },
            ],
        )
    }

    #[test]
    fn approach_and_fade_are_bound_to_audio_time() {
        let from = Rect::from_center_size(pos2(300., 0.), Vec2::splat(60.));
        let to = Rect::from_center_size(Pos2::ZERO, Vec2::splat(160.));
        for (duration, tail) in [(30., 3.), (201., 3.), (5., 1.)] {
            let (mut scene, nodes) = fixture(0., duration);
            assert_eq!(Pose::new(&scene, &nodes).unwrap().project(from, to), from);
            scene.playing_elapsed = duration - tail * 0.5;
            let pose = Pose::new(&scene, &nodes).unwrap();
            assert!((pose.outgoing - 0.5).abs() < 0.0001);
            assert_eq!(pose.caption(1), 0.);
            let mid = pose.project(from, to);
            assert_eq!(mid, Pose::new(&scene, &nodes).unwrap().project(from, to));
            assert!(mid.center().x > 0. && mid.center().x < 150.);
            scene.playing_elapsed = duration;
            assert_eq!(Pose::new(&scene, &nodes).unwrap().project(from, to), to);
            scene.reduced = true;
            assert!(Pose::new(&scene, &nodes).is_none());
            scene.reduced = false;
            scene.playing = Some(1);
            assert!(Pose::new(&scene, &nodes).is_none());
        }
    }

    #[test]
    fn the_incoming_album_stays_on_its_orbit_until_the_last_seconds() {
        let from = Rect::from_center_size(pos2(300., 0.), Vec2::splat(60.));
        let to = Rect::from_center_size(Pos2::ZERO, Vec2::splat(160.));
        let (mut scene, nodes) = fixture(0., 200.);
        for elapsed in [1., 60., 120., 191.9] {
            scene.playing_elapsed = elapsed;
            let pose = Pose::new(&scene, &nodes).unwrap();
            assert_eq!(pose.project(from, to), from, "{elapsed}");
            assert_eq!(pose.caption(1), 1., "{elapsed}");
        }
        scene.playing_elapsed = 196.;
        let near = Pose::new(&scene, &nodes).unwrap().project(from, to);
        assert!(near.center().distance(to.center()) < 290.);
    }

    #[test]
    fn the_rest_of_the_map_stays_visible_while_a_planet_is_swallowed() {
        let (mut scene, nodes) = fixture(0., 30.);
        let to = Rect::from_center_size(Pos2::ZERO, Vec2::splat(160.));
        for elapsed in [27.5, 29., 29.9] {
            scene.playing_elapsed = elapsed;
            let pose = Pose::new(&scene, &nodes).unwrap();
            let q = Liquid::new(
                pose,
                pose.project(Rect::from_center_size(pos2(300., 0.), Vec2::splat(60.)), to),
                to,
            );
            for other in [2, 5] {
                assert_eq!(q.base(other), 1., "{elapsed}");
                assert_eq!(pose.caption(other), 1., "{elapsed}");
            }
        }
    }
    #[test]
    fn a_youtube_song_is_swallowed_while_the_next_video_starts() {
        let (mut scene, nodes) = fixture(0., 200.);
        // Without a handoff the merge ends with the song.
        scene.playing_elapsed = 200.;
        assert_eq!(Pose::new(&scene, &nodes).unwrap().outgoing, 0.);
        // With one, the song ends half merged and the merge finishes as the
        // next video starts.
        scene.handoff = 1.5;
        assert!((Pose::new(&scene, &nodes).unwrap().outgoing - 0.5).abs() < 0.0001);
        scene.playing_elapsed = 201.5;
        assert_eq!(Pose::new(&scene, &nodes).unwrap().outgoing, 0.);
        scene.playing_elapsed = 198.;
        assert!(Pose::new(&scene, &nodes).unwrap().outgoing > 0.9);
    }

    #[test]
    fn curved_approach_sweeps_in_orbit_direction_and_lands_at_rest() {
        let to = Rect::from_center_size(pos2(540., 290.), Vec2::splat(160.));
        let (mut scene, nodes) = fixture(0., 30.);
        for delta in [
            vec2(360., 0.),
            vec2(0., -250.),
            vec2(-320., 80.),
            vec2(160., 145.),
        ] {
            let from = Rect::from_center_size(to.center() + delta, Vec2::splat(72.));
            let mut previous = delta;
            for frame in 0..=180 {
                scene.playing_elapsed = 27. + frame as f32 / 60.;
                let current = Pose::new(&scene, &nodes).unwrap().project(from, to);
                let v = current.center() - to.center();
                // Every sample continues the same turn while closing in.
                assert!(v.length() <= previous.length() + 0.001);
                assert!(v.dot(previous.rot90()) >= -0.002);
                if frame == 90 {
                    assert!(v.dot(delta.normalized().rot90()) > 40.);
                    assert!(v.dot(delta) > 0.);
                }
                if frame == 180 {
                    assert_eq!(current, to);
                    assert!(previous.length() < 0.03);
                }
                previous = v;
            }
        }
    }
    #[test]
    fn bridge_neck_and_upright_textures_share_one_finite_outline() {
        let (scene, nodes) = fixture(28.5, 30.);
        let pose = Pose::new(&scene, &nodes).unwrap();
        let to = Rect::from_center_size(Pos2::ZERO, Vec2::splat(160.));
        for delta in [vec2(120., 0.), vec2(0., 120.), vec2(-84., 84.), Vec2::ZERO] {
            let q = Liquid::new(
                pose,
                Rect::from_center_size(delta.to_pos2(), Vec2::splat(110.)),
                to,
            );
            assert!(q.alpha > 0.95);
            assert!(q.half_width(q.offset.length() * 0.5) > 0.);
            let first = q.mesh(to, false, egui::TextureId::Managed(1));
            let second = q.mesh(to, true, egui::TextureId::Managed(2));
            assert!(first.is_valid() && second.is_valid());
            assert_ne!(first.texture_id, second.texture_id);
            for (a, b) in first.vertices.iter().zip(&second.vertices) {
                assert_eq!(a.pos, b.pos);
                assert!(a.pos.is_finite());
                assert!(a.uv.is_finite() && b.uv.is_finite());
                if a.pos.x.abs() > 0.01 {
                    assert_eq!((a.uv.x - 0.5).signum(), a.pos.x.signum())
                }
            }
        }
    }
}
