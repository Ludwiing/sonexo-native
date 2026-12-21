//! Artwork, route geometry, signals and labels. All points come from the
//! same projection as hit testing, including moving branches.
use super::*;
mod fusion;
fn font(p: &Painter, size: f32, bold: bool) -> FontId {
    let family = egui::FontFamily::Name("headline".into());
    if bold && p.fonts(|f| f.families().contains(&family)) {
        FontId::new(size, family)
    } else {
        FontId::proportional(size)
    }
}

fn caption(p: &Painter, at: Pos2, width: f32, text: &str, font: FontId, color: C) {
    if text.is_empty() {
        return;
    }
    let mut job = egui::text::LayoutJob::simple_singleline(text.to_owned(), font, color);
    job.wrap.max_width = width.max(16.);
    job.wrap.max_rows = 1;
    job.wrap.break_anywhere = true;
    let line = p.layout_job(job);
    let pt = at - line.size() / 2.;
    for offset in [vec2(1., 1.), vec2(0., 2.), vec2(-1., 0.), vec2(0., -1.)] {
        p.galley_with_override_text_color(pt + offset, line.clone(), tint(DARK, 0.75));
    }
    p.galley(pt, line, color);
}

/// Song-map covers keep the front side opaque and fade by steps behind the
/// disk, down to 46% at the far pole, as sonexo.app's `--air` does.
pub(super) fn back_air(depth: f32) -> f32 {
    let back = (-depth).clamp(0., 1.);
    (100. - (54. * back * back * (3. - 2. * back)).round()) / 100.
}

/// sonexo.app's quietLabel for a My Orbit song: its title only shows on
/// hover or while it plays when the orbit is zoomed out to 80% or less, the
/// cover is under 28 points or, below 110%, the song is past the first
/// turn of eight.
pub(super) fn quiet_title(zoom: f32, side: f32, rank: usize) -> bool {
    zoom <= 0.8 || side < 28. || (rank >= 8 && zoom < 1.1)
}

fn star(p: &Painter, r: Rect, round: bool) {
    let at = r.center() + vec2(1., -1.) * r.width() * if round { 0.36 } else { 0.5 };
    let radius = (r.width() * 0.15).clamp(8., 14.);
    p.circle_filled(at, radius + 1.6, C::from_rgb(25, 21, 25));
    p.circle_filled(at, radius, GOLD);
    let mut m = Mesh::default();
    let ink = C::from_rgb(40, 21, 8);
    m.colored_vertex(at, ink);
    for i in 0..10 {
        let dir = Vec2::angled(i as f32 * PI / 5. - PI * 0.5);
        m.colored_vertex(
            at + dir * radius * if i % 2 == 0 { 0.68 } else { 0.33 },
            ink,
        );
        m.add_triangle(0, i + 1, (i + 1) % 10 + 1);
    }
    p.add(m);
}

// sonexo.app draws no lane rings in Songs: only each planet's small tilted
// moon ring (`.orbitEllipse`), from the same frame as its moons.
fn orbit_guides(p: &Painter, nodes: &[Node], bodies: &[Body]) {
    for (i, b) in bodies.iter().enumerate() {
        let Some(track) = b.ring.filter(|t| t.moon && t.leader) else {
            continue;
        };
        let fade = nodes
            .get(i)
            .and_then(|n| bodies.get(n.parent))
            .map_or(1., |planet| planet.opacity);
        if fade < 0.01 {
            continue;
        }
        let points = (0..=48)
            .map(|s| track.point(TAU * s as f32 / 48.).at)
            .collect();
        p.add(Shape::line(
            points,
            Stroke::new(
                1.2_f32,
                C::from_rgba_unmultiplied(167, 216, 255, 98).gamma_multiply(fade),
            ),
        ));
    }
}

/// sonexo.app's `--line-alpha`: lines thin out as the orbit fills.
fn line_alpha(bodies: &[Body]) -> f32 {
    let songs = bodies.iter().skip(1).filter(|b| b.primary).count().max(1);
    (12. / songs as f32).clamp(0.32, 1.)
}

/// A song's gold arm, sonexo.app's spiralLink from the sun to the planet.
pub(super) fn arm(body: &Body) -> Option<Vec<Pos2>> {
    let track = body.track.filter(|_| body.primary)?;
    let (a, b) = (track.spiral_origin()?, track.spiral()?);
    let [c1, c2] = orbits::handles(&a, &b, false);
    Some(orbits::cubic(a.at, c1, c2, b.at, 32))
}

// Blue bonds between similar songs follow the disk's ellipse. While a
// planet or one of its moons is under the pointer only its bonds show.
fn mutual_links(p: &Painter, bodies: &[Body], bonds: &[(usize, usize, f32)], focus: Option<usize>) {
    let alpha = line_alpha(bodies);
    for &(a, b, power) in bonds {
        let hot = focus == Some(a) || focus == Some(b);
        if focus.is_some() && !hot {
            continue;
        }
        let (Some(x), Some(y)) = (bodies.get(a), bodies.get(b)) else {
            continue;
        };
        let (Some(x), Some(y)) = (
            x.track.and_then(|t| t.spiral()),
            y.track.and_then(|t| t.spiral()),
        ) else {
            continue;
        };
        let [c1, c2] = orbits::handles(&x, &y, true);
        let affinity = power.clamp(0., 1.).powf(1.5);
        let (col, width) = if hot {
            (
                C::from_rgb(166, 222, 255).gamma_multiply(0.32 + 0.64 * affinity),
                2.2_f32,
            )
        } else {
            (
                C::from_rgb(145, 194, 255).gamma_multiply((0.14 + 0.64 * affinity) * alpha),
                1.4_f32,
            )
        };
        p.add(Shape::line(
            orbits::cubic(x.at, c1, c2, y.at, 32),
            Stroke::new(width, col),
        ));
    }
}

/// sonexo.app's golden signal light: a small beam that runs along an arm
/// by arc length, brightening after it leaves the sun and dimming before
/// it reaches the planet (motion.css `flowAlong`).
fn signal_light(p: &Painter, path: &[Pos2], s: f32, narrow: bool) {
    if path.len() < 2 {
        return;
    }
    let lengths: Vec<f32> = path.windows(2).map(|w| w[0].distance(w[1])).collect();
    let total: f32 = lengths.iter().sum();
    if total < 1. {
        return;
    }
    let mut left = s * total;
    let mut at = path[path.len() - 1];
    let mut dir = (path[path.len() - 1] - path[path.len() - 2]).normalized();
    for (k, &l) in lengths.iter().enumerate() {
        if left <= l && l > 0. {
            dir = (path[k + 1] - path[k]) / l;
            at = path[k] + dir * left;
            break;
        }
        left -= l;
    }
    let alpha = if s < 0.1 {
        0.25 + 0.73 * s / 0.1
    } else if s > 0.9 {
        0.98 - 0.73 * (s - 0.9) / 0.1
    } else {
        0.98
    };
    let (length, height) = if narrow { (9., 3.) } else { (12., 4.) };
    let gold = C::from_rgb(255, 186, 64);
    let mut mesh = Mesh::default();
    halo(
        &mut mesh,
        at,
        Vec2::splat(length * 0.75),
        gold,
        0.32 * alpha,
    );
    p.add(mesh);
    let tail = at - dir * length * 0.5;
    let core = at + dir * length * 0.1;
    p.line_segment(
        [tail, core],
        Stroke::new(height * 0.6, tint(gold, 0.55 * alpha)),
    );
    p.line_segment(
        [at - dir * length * 0.1, at + dir * length * 0.34],
        Stroke::new(height, tint(gold, alpha)),
    );
    p.circle_filled(
        at + dir * length * 0.34,
        height * 0.5,
        tint(C::from_rgb(255, 249, 220), alpha),
    );
}

// Fresnel-like edge lighting on the sunward side keeps the original
// covers legible, with the lit edge changing continuously along the orbit.
fn rim(p: &Painter, r: Rect, sun: Pos2, planet: bool) {
    let center = r.center();
    let size = r.width() * 0.5;
    let sunward = (sun - center).normalized();
    let mut mesh = Mesh::default();
    let count = if planet { 48 } else { 24 };
    for j in 0..=count {
        let unit = Vec2::angled(TAU * j as f32 / count as f32);
        let light = unit.dot(sunward);
        let edge = if light > 0. {
            C::from_rgb(255, 223, 151).gamma_multiply(0.1 + light.powi(2) * 0.83)
        } else {
            C::from_black_alpha((165. * -light) as u8)
        };
        mesh.colored_vertex(center + unit * (size + 0.55), edge);
        mesh.colored_vertex(
            center + unit * (size * if light > 0. { 0.94 } else { 0.76 }),
            C::TRANSPARENT,
        );
        if j > 0 {
            let k = 2 * j;
            mesh.add_triangle(k - 2, k - 1, k);
            mesh.add_triangle(k, k - 1, k + 1);
        }
    }
    p.add(mesh);
}

fn routes(cam: Camera, from: Body, to: Body, travelling: bool) -> Vec<Pos2> {
    let a = from.rect.center();
    let b = to.rect.center();
    let samples = if to.primary { 36 } else { 19 };
    if let Some(end) = to.slot {
        let begin = from.slot.unwrap_or(Slot {
            theta: end.theta - 0.52,
            radius: Vec2::ZERO,
            shift: 0.,
            ..end
        });
        let da = a - cam.on_disk(begin).at;
        let db = b - cam.on_disk(end).at;
        return (0..=samples)
            .map(|i| {
                let t = i as f32 / samples as f32;
                let correction = if travelling {
                    da * (1. - t) + db * t
                } else {
                    da * (1. - t).powi(2) + db * t * t
                };
                cam.on_disk(begin.blend(end, t)).at + correction
            })
            .collect();
    }
    let d = b - a;
    let ratio = cam.stage.size();
    let bend = vec2(
        d.y * ratio.x / ratio.y * 0.15,
        -d.x * ratio.y / ratio.x * 0.12,
    );
    (0..=samples)
        .map(|i| {
            let t = i as f32 / samples as f32;
            a + d * t + bend * (t * (1. - t) * 2.6)
        })
        .collect()
}

fn guides(p: &Painter, cam: Camera, nodes: &[Node], bodies: &[Body], orbit: bool) {
    let guide = tint(
        C::from_rgb(185, 199, 228),
        if cam.zoom < 0.66 { 0.10 } else { 0.19 },
    );
    if orbit {
        orbit_guides(p, nodes, bodies);
    } else if !cam.flat && cam.zoom > 0.35 {
        for k in 0..=6 {
            let mut slots: Vec<_> = bodies
                .iter()
                .filter(|b| b.opacity > 0.25)
                .filter_map(|b| b.slot)
                // The guide keeps the ring flat where an orbit crosses the center.
                .map(|s| Slot { passage: 0., ..s })
                .filter(|s| s.band == k as f32)
                .collect();
            if slots.len() < 3 {
                continue;
            }
            slots.sort_by(|a, b| a.theta.rem_euclid(TAU).total_cmp(&b.theta.rem_euclid(TAU)));
            let mut line = vec![];
            for (index, a) in slots.iter().enumerate() {
                let b = slots[(index + 1) % slots.len()];
                for i in 0..14 {
                    line.push(cam.on_disk(a.blend(b, i as f32 / 14.)).at)
                }
            }
            line.push(line[0]);
            p.extend(Shape::dashed_line(
                &line,
                Stroke::new(0.86_f32, guide),
                3.,
                5.,
            ));
        }
    }
}

fn flare(p: &Painter, r: Rect, color: C, clock: f32) {
    let at = r.center();
    let radius = r.width() * 0.5;
    let mut mesh = Mesh::default();
    let strength = 0.92 + 0.08 * (clock * 1.45).cos();
    // The corona is made from tapered, translucent wedges. The lower lobe
    // fades out before the title so the letters remain legible.
    for i in 0..72 {
        let angle = i as f32 * TAU / 72. + clock * 0.025;
        let dir = Vec2::angled(angle);
        let q = 0.5 + 0.5 * (i as f32 * 18.28 + 0.28 * clock).sin();
        let span = radius * (1.21 + q * q * 0.70 - 0.38 * dir.y.max(0.));
        let chord = dir.rot90() * radius * (0.035 + 0.115 * q);
        let base = mesh.vertices.len() as u32;
        mesh.colored_vertex(
            at + dir * radius * 0.95,
            tint(color, (0.11 + 0.23 * q) * strength),
        );
        mesh.colored_vertex(at + dir * radius - chord, C::TRANSPARENT);
        mesh.colored_vertex(at + dir * span, C::TRANSPARENT);
        mesh.colored_vertex(at + dir * radius + chord, C::TRANSPARENT);
        mesh.add_triangle(base, base + 1, base + 2);
        mesh.add_triangle(base, base + 2, base + 3);
    }
    p.add(mesh);
}

fn comet(p: &Painter, at: Pos2, dir: Vec2, color: C, weight: f32) {
    let mut mesh = Mesh::default();
    let len = 14. + weight * 8.;
    let tip = at + dir * 1.3;
    for (width, tint_color, alpha) in [
        (5.0, color, 0.34),
        (2.5, color, 0.78),
        (1.2, C::WHITE, 0.78),
    ] {
        let k = mesh.vertices.len() as u32;
        mesh.colored_vertex(at, tint(tint_color, alpha));
        mesh.colored_vertex(at + dir.rot90() * width, C::TRANSPARENT);
        mesh.colored_vertex(at - dir * len, C::TRANSPARENT);
        mesh.colored_vertex(at - dir.rot90() * width, C::TRANSPARENT);
        mesh.add_triangle(k, k + 1, k + 2);
        mesh.add_triangle(k, k + 2, k + 3);
    }
    halo(&mut mesh, at, Vec2::splat(12.), color, 0.27);
    halo(&mut mesh, at, Vec2::splat(5.), color, 0.7);
    halo(&mut mesh, at, Vec2::splat(3.2), C::WHITE, 0.65);
    p.add(mesh);
    p.circle_filled(tip, 1.25 + weight * 0.45, C::WHITE);
}

fn wire(
    p: &Painter,
    points: Vec<Pos2>,
    weight: f32,
    color: C,
    win: bool,
    phase: Option<f32>,
    primary: bool,
) {
    let width = if primary {
        1.8 + 2.1 * weight * weight + if win { 1. } else { 0. }
    } else {
        1.12 + 0.4 * weight * weight
    };
    let alpha = if win {
        1.
    } else if primary {
        0.60 + 0.30 * weight.powf(1.5)
    } else {
        0.33 + 0.12 * weight
    };
    let light = phase.map(|t| {
        let u = t.fract() * (points.len() - 1) as f32;
        let i = (u as usize).min(points.len() - 2);
        let direction = points[i + 1] - points[i];
        (points[i] + direction * u.fract(), direction.normalized())
    });
    p.add(Shape::line(points, Stroke::new(width, tint(color, alpha))));
    if let Some((pt, dir)) = light {
        comet(p, pt, dir, color, weight);
    }
}

impl Galaxy {
    /// My Orbit's lines, as sonexo.app's Songs orbit: a faint gold arm from
    /// the sun to every song, the blue bonds and the travelling lights.
    fn orbit_links(
        &self,
        p: &Painter,
        cam: Camera,
        nodes: &[Node],
        bodies: &[Body],
        hovered: Option<usize>,
    ) {
        // A hovered moon inspects its planet.
        let focus = hovered.filter(|&i| i > 0 && i < nodes.len()).map(|i| {
            if bodies[i].primary || nodes[i].layer > 0 {
                i
            } else {
                nodes[i].parent
            }
        });
        let alpha = line_alpha(bodies) * if focus.is_some() { 0.45 } else { 1. };
        let mut arms = Vec::new();
        for (i, b) in bodies.iter().enumerate().skip(1) {
            if nodes[i].layer > 0 {
                let parent = nodes[i].parent;
                if b.opacity < 0.01 {
                    continue;
                }
                if let (Some(a), Some(end)) = (
                    bodies[parent].track.and_then(|t| t.spiral()),
                    b.track.and_then(|t| t.spiral()),
                ) {
                    let [c1, c2] = orbits::handles(&a, &end, false);
                    let (col, width) = if focus == Some(i) || focus == Some(parent) {
                        (AQUA, 2.2_f32)
                    } else if nodes[i].score.is_some_and(|s| s >= 50.) {
                        (C::from_rgba_unmultiplied(244, 164, 213, 174), 1.35)
                    } else {
                        (C::from_rgba_unmultiplied(157, 202, 255, 148), 1.1)
                    };
                    p.add(Shape::line(
                        orbits::cubic(a.at, c1, c2, end.at, 22),
                        Stroke::new(width, tint(col, b.opacity)),
                    ));
                }
                continue;
            }
            let Some(points) = arm(b) else {
                continue;
            };
            // The next song's arm stands out in gold.
            let stroke = if nodes.get(i).is_some_and(|n| n.queued) {
                Stroke::new(3_f32, tint(GOLD, b.opacity))
            } else {
                Stroke::new(
                    1.4_f32,
                    C::from_rgb(255, 186, 78).gamma_multiply(0.44 * alpha * b.opacity),
                )
            };
            p.add(Shape::line(points.clone(), stroke));
            arms.push(points);
        }
        // A focused planet shows all its bonds, not only the two of the overview.
        let bonds = if focus.is_some() && !self.focus_bonds.is_empty() {
            &self.focus_bonds
        } else {
            &self.bonds
        };
        mutual_links(p, bodies, bonds, focus);
        if self.reduced || cam.zoom <= 0.8 {
            return;
        }
        let narrow = cam.stage.width() < 681.;
        for (rank, path) in arms.iter().take(if narrow { 2 } else { 4 }).enumerate() {
            let duration = 4. + (rank % 3) as f32 * 0.7;
            let s = ((self.lights + 0.65 + 1.27 * rank as f32) / duration).fract();
            signal_light(p, path, s, narrow);
        }
    }

    // Apply once before sorting, painting and hit-testing. Never write an
    // intermediate position back into the stored recommendation graph.
    pub(super) fn merge_projection(&self, nodes: &[Node], bodies: &mut [Body]) {
        if let Some(pose) = fusion::Pose::new(self, nodes) {
            let body = bodies[pose.index];
            bodies[pose.index].rect = pose.project(body.rect, bodies[0].rect);
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn paint(
        &self,
        p: &Painter,
        cam: Camera,
        nodes: &[Node],
        bodies: &[Body],
        visible: &[usize],
        hovered: Option<usize>,
        orbit: bool,
    ) {
        if self.jump.hide_planets() {
            return;
        }
        if orbit && self.visitor.hide_planets() {
            self.visitor.draw(p, cam, false);
            return;
        }
        let base = if self.neon { AQUA } else { RED };
        let best = nodes.iter().position(|n| n.gold);
        let pose = if orbit {
            None
        } else {
            fusion::Pose::new(self, nodes)
        };
        let liquid =
            pose.map(|pose| fusion::Liquid::new(pose, bodies[pose.index].rect, bodies[0].rect));
        // The other planets, their links and names stay visible while the
        // next album is swallowed.
        let overview = orbit && cam.zoom < 0.91 && nodes.iter().any(|n| n.layer > 0);
        if overview {
            art::dust(p, cam, bodies.iter().skip(1).filter(|b| b.primary).count());
        } else if !orbit && cam.zoom < 0.966 {
            art::mist(p, cam.stage, self.flow, (0.966 - cam.zoom) * 0.12);
        }
        let edges = p.clone();
        guides(&edges, cam, nodes, bodies, orbit);
        if orbit {
            self.orbit_links(p, cam, nodes, bodies, hovered);
        }
        let beat = if self.bpm > 0. {
            (60. / self.bpm).clamp(0.38, 0.65)
        } else {
            0.52
        };
        for &i in visible {
            if i == 0 {
                continue;
            }
            let n = &nodes[i];
            let b = bodies[i];
            let hot = hovered == Some(i);
            // Arms are drawn with the bonds; only a hovered moon shows here.
            if orbit && (b.primary || n.layer > 0 || !hot) {
                continue;
            }
            let far = !orbit && self.song_center && cam.zoom < 0.35;
            if far && n.gold && b.primary && b.slot.is_none() {
                continue;
            }
            let mut parent = bodies[n.parent.min(i - 1)];
            if far && (parent.opacity < 0.03 || parent.primary && parent.slot.is_none()) {
                parent = bodies[0];
            }
            let points = routes(
                cam,
                parent,
                b,
                pose.is_some_and(|s| s.index == i || s.index == n.parent),
            );
            if orbit {
                p.add(Shape::line(
                    points,
                    Stroke::new(1.75_f32, C::from_rgb(140, 207, 255).gamma_multiply(0.92)),
                ));
                continue;
            }
            if far {
                let line = if hot {
                    AQUA
                } else {
                    C::from_rgb(149, 143, 205)
                };
                let alpha = if hot { 0.88 } else { 0.31 };
                let stroke = Stroke::new(
                    if hot { 1.8_f32 } else { 1.3 },
                    tint(line, alpha * b.opacity * self.entry_wires()),
                );
                if hot {
                    p.extend(Shape::dashed_line(&points, stroke, 5., 5.));
                } else {
                    p.add(Shape::line(points, stroke));
                }
                continue;
            }
            let score = n.score.unwrap_or(48.) / 100.;
            let win = Some(i) == best || n.queued;
            let col = if win {
                GOLD
            } else if hot && !self.neon {
                C::from_rgb(255, 114, 132)
            } else {
                base
            };
            let light = (!self.reduced && b.primary && (win || i % 4 != 0)).then(|| {
                let slot = if win { 0 } else { i % 6 };
                self.flow / (beat * [18., 16., 20., 17., 18., 16.][slot]) + (slot as f32 + 0.5) / 6.
            });
            wire(
                &edges,
                points,
                score,
                tint(col, b.opacity * self.entry_wires()),
                win,
                light,
                b.primary,
            );
        }
        if orbit {
            self.visitor.guide(p, cam, nodes, bodies);
            self.visitor.draw(p, cam, true);
        }
        for &i in visible {
            let mut p = p.clone();
            let n = &nodes[i];
            let b = bodies[i];
            let active = hovered == Some(i);
            let incoming = pose.is_some_and(|s| s.index == i);
            let paired = incoming || i == 0;
            let playing = orbit && i != 0 && self.playing == Some(i);
            let air = if active || i == 0 || n.gold || incoming || playing {
                1.
            } else if orbit {
                // Songs behind the sun dim as on sonexo.app; a moon's light
                // is already in its opacity.
                if b.primary {
                    (1. + 0.38 * b.depth.min(0.)).max(0.)
                } else {
                    1.
                }
            } else {
                back_air(b.depth)
            };
            let fade = liquid
                .as_ref()
                .map_or(1., |q| if active && !paired { 1. } else { q.base(i) });
            if fade < 0.001 {
                continue;
            }
            let entry = if orbit { 1. } else { self.entry_alpha(i) };
            p.set_opacity(air * b.opacity * fade * entry);
            let r = if i != 0 && active && !incoming {
                b.rect
                    .expand(b.rect.width() * 0.027)
                    .translate(vec2(0., -3.))
            } else {
                b.rect
            };
            let corner = if self.round {
                (r.width() * 0.5).round().min(245.) as u8
            } else {
                let round = liquid.as_ref().filter(|_| paired).map_or(0., |q| q.round);
                rounding(r).max((r.width() * 0.5 * round).min(245.) as u8)
            };
            if overview && b.ring.is_some() && r.width() < 10. && !active && !playing {
                p.circle_filled(
                    r.center(),
                    (r.width() * 0.36).clamp(1.6, 3.),
                    if n.gold {
                        GOLD
                    } else {
                        C::from_rgb(175, 211, 250)
                    },
                );
                continue;
            }
            if r.width() >= 24. {
                let shadow = egui::epaint::RectShape::filled(
                    r.translate(vec2(0., 9.)),
                    corner,
                    tint(C::BLACK, 0.58),
                )
                .with_blur_width(24.);
                p.add(shadow);
            }
            if i == 0 && orbit {
                super::sun::draw(&p, r, self.flow);
                continue;
            }
            let mut frame = p.clone();
            if let Some(pose) = pose.filter(|_| paired) {
                frame.multiply_opacity(pose.rim());
            }
            if i == 0 || n.gold || active || n.queued || playing {
                let p = frame.clone();
                let c = if !playing && (n.gold || n.queued) {
                    GOLD
                } else {
                    base
                };
                let gap = if i == 0 { 1.25 } else { 2. };
                let mut light = Mesh::default();
                halo(
                    &mut light,
                    r.center(),
                    r.size() * if i == 0 { 1.28 } else { 1.04 },
                    c,
                    if i == 0 { 0.20 } else { 0.10 },
                );
                halo(
                    &mut light,
                    r.center(),
                    r.size() * 0.79,
                    c,
                    if i == 0 { 0.39 } else { 0.16 },
                );
                p.add(light);
                if i == 0 {
                    flare(&p, r, c, self.flow);
                    p.add(
                        egui::epaint::RectShape::filled(r.expand(3.), corner + 3, tint(c, 0.68))
                            .with_blur_width(15.),
                    );
                }
                p.rect_filled(r.expand(gap + 2.), corner + gap as u8 + 2, c);
                p.rect_filled(
                    r.expand(gap),
                    corner + gap as u8,
                    if i == 0 {
                        C::from_rgb(255, 237, 239)
                    } else {
                        C::from_rgb(20, 21, 26)
                    },
                );
            }
            art::draw_cover(&p, r, n, corner);
            if !orbit && !active && !incoming {
                self.blend_cover(&p, i, n, r, corner);
            }
            if overview && b.ring.is_none() && !playing {
                let col = if n.liked {
                    C::from_rgb(254, 106, 143)
                } else {
                    C::from_rgba_unmultiplied(201, 224, 255, 196)
                };
                p.rect_stroke(
                    r.expand(0.7),
                    corner.saturating_add(1),
                    Stroke::new(if n.liked { 1.9_f32 } else { 1. }, col),
                    StrokeKind::Middle,
                );
            }
            if orbit && self.round {
                rim(&p, r, bodies[0].rect.center(), b.primary);
            }
            p.rect_stroke(
                r,
                corner,
                Stroke::new(1.0_f32, tint(C::WHITE, 0.12)),
                StrokeKind::Inside,
            );
            if playing {
                p.rect_stroke(
                    r.expand(2.),
                    corner.saturating_add(2),
                    Stroke::new(3.0_f32, base),
                    StrokeKind::Middle,
                );
            }
            if n.gold {
                star(&frame, r, self.round)
            }
        }
        if let Some(q) = liquid {
            q.draw(p, bodies[0].rect, nodes);
        }
        let mut label_layer = p.clone();
        if orbit {
            label_layer.multiply_opacity(self.visitor.label_opacity());
        }
        self.labels(&label_layer, cam, nodes, bodies, visible, hovered);
        if orbit {
            self.visitor.draw(p, cam, false);
        }
    }

    fn labels(
        &self,
        p: &Painter,
        cam: Camera,
        nodes: &[Node],
        bodies: &[Body],
        visible: &[usize],
        hovered: Option<usize>,
    ) {
        let focus = bodies[0];
        let orbital = bodies.get(1).is_some_and(|b| b.track.is_some());
        if !orbital && self.song_center && self.zoom < 0.35 {
            return;
        }
        let overview = orbital
            && cam.zoom <= 0.74
            && cam.stage.width() >= 720.
            && cam.stage.height() >= 390.
            && nodes.iter().any(|n| n.layer > 0);
        let pose = if orbital {
            None
        } else {
            fusion::Pose::new(self, nodes)
        };
        let mut center_label = p.clone();
        if let Some(pose) = pose {
            center_label.multiply_opacity(pose.caption(0));
        }
        if !orbital {
            center_label.multiply_opacity(self.entry_title());
        }
        let h = cam.stage.height();
        let compact = h < 430.;
        let narrow = h < 560.;
        // The user's zoom, not the zoom-out over the song, sets the label size.
        let far = if orbital { cam.zoom } else { self.zoom } < 0.64;
        let title_size = if orbital {
            15.
        } else if far {
            14.
        } else if compact {
            17.
        } else if narrow {
            20.
        } else {
            (cam.stage.width() * 0.018).clamp(22., 30.)
        };
        let y = focus.rect.bottom()
            + if orbital {
                23.
            } else if far {
                15.
            } else if compact {
                21.
            } else if narrow {
                28.
            } else {
                34.
            };
        let title = pos2(focus.rect.center().x, y);
        let sub = title + vec2(0., if narrow { 22. } else { 28. });
        let width = if orbital {
            (p.layout_no_wrap(nodes[0].title.clone(), font(p, title_size, true), C::WHITE)
                .size()
                .x
                + 14.)
                .clamp(44., 230.)
        } else if far {
            160.
        } else {
            (cam.stage.width() * 0.273).min(334.)
        };
        let mut reserved = visible
            .iter()
            .map(|&i| bodies[i].rect.expand(4.))
            .collect::<Vec<_>>();
        reserved.push(Rect::from_center_size(title, vec2(width, title_size + 4.)));
        caption(
            &center_label,
            title,
            width,
            &nodes[0].title,
            font(p, title_size, true),
            C::from_rgb(247, 247, 247),
        );
        if !far && !orbital {
            reserved.push(Rect::from_center_size(sub, vec2(width, 20.)));
            reserved.push(Rect::from_center_size(
                cam.action_center(focus),
                vec2(364., 41.),
            ));
            caption(
                &center_label,
                sub,
                width,
                &nodes[0].subtitle,
                font(p, if narrow { 14. } else { 16. }, false),
                C::from_rgb(193, 194, 201),
            );
        }
        let mut order = visible.to_vec();
        order.sort_by_key(|&i| {
            (
                hovered != Some(i),
                self.playing != Some(i),
                !nodes[i].gold,
                !bodies[i].primary,
            )
        });
        let mut labels = 0;
        for i in order {
            if i == 0 {
                continue;
            }
            let body = bodies[i];
            let n = &nodes[i];
            let side = body.rect.width();
            let playing = orbital && self.playing == Some(i);
            let selected =
                orbital && self.visitor_target().is_some() && self.visitor_target() == n.track_id;
            let active = hovered == Some(i) || playing || selected;
            let caption_alpha = pose.map_or(1., |s| {
                if active && s.index != i {
                    1.
                } else {
                    s.caption(i)
                }
            });
            if caption_alpha < 0.01 {
                continue;
            }
            if overview && !active && (labels >= 12 || body.ring.is_some() || body.opacity < 0.5) {
                continue;
            }
            if !overview && orbital && !body.primary && !active {
                continue;
            }
            if !overview && orbital && body.primary && !active {
                let rank = bodies[1..i].iter().filter(|b| b.primary).count();
                if quiet_title(cam.zoom, side, rank) {
                    continue;
                }
            }
            if !overview && !active && (side < 23. || (!body.primary && cam.zoom > 0.72)) {
                continue;
            }
            let size = if playing && !compact {
                16.
            } else if overview {
                12.
            } else if far {
                11.5
            } else if compact {
                12.
            } else if cam.flat {
                14.5
            } else {
                13.
            };
            let font_id = font(p, size, true);
            let sub_size = if narrow { 11. } else { 12. };
            let measure = |t: &str, f: FontId| p.layout_no_wrap(t.to_owned(), f, C::WHITE).size().x;
            let subtitle_width = if far {
                0.
            } else {
                measure(&n.subtitle, FontId::proportional(sub_size))
            };
            let desired = measure(&n.title, font_id.clone()).max(subtitle_width) + 8.;
            let at = body.rect.center();
            let max_width = (cam.stage.width() * 0.175).min(228.) * if far { 0.74 } else { 1. };
            let max = desired
                .min(max_width)
                .min(2. * (at.x - cam.stage.left()).min(cam.stage.right() - at.x) - 8.);
            if max < 25. {
                continue;
            }
            let subtitle = !far && !n.subtitle.is_empty();
            let label_height = if subtitle { 38. } else { 17. };
            let delta = if selected {
                side * 0.64 + if narrow { 51. } else { 65. }
            } else if orbital && (body.primary || n.layer > 0) && (playing || !active) {
                // Below the moon ring, as sonexo.app's `--label-gap`: the
                // title holds its place as the moons pass.
                side * 0.5 + body.label_gap + 9.
            } else {
                side * 0.5 + if far { 13. } else { 18. }
            };
            // As on sonexo.app, a song above the sun puts its title above.
            let dirs = if orbital && body.primary && !selected && at.y < bodies[0].rect.center().y {
                [-1., 1.]
            } else {
                [1., -1.]
            };
            let mut chosen = None;
            for dir in dirs {
                let y = at.y + dir * delta + if subtitle { (dir - 1.) * 9.5 } else { 0. };
                let pos = pos2(at.x, y);
                let mut w = max;
                loop {
                    let rect = Rect::from_center_size(
                        pos + if subtitle { vec2(0., 9.5) } else { Vec2::ZERO },
                        vec2(w, label_height),
                    );
                    if cam.stage.contains_rect(rect)
                        && (!reserved.iter().any(|r| r.intersects(rect)) || active)
                    {
                        chosen = Some((pos, rect));
                        break;
                    }
                    if w <= 58. {
                        break;
                    }
                    w = (w - 16.).max(58.);
                }
                if chosen.is_some() {
                    break;
                }
            }
            let Some((pos, bounds)) = chosen else {
                continue;
            };
            labels += 1;
            reserved.push(bounds.expand(2.));
            let mut label = p.clone();
            // Titles behind the disk dim less than their covers.
            let air = if orbital || active || n.gold {
                1.
            } else {
                back_air(body.depth).max(0.76)
            };
            let entry = if orbital { 1. } else { self.entry_alpha(i) };
            label.multiply_opacity(body.opacity * caption_alpha * air * entry);
            caption(
                &label,
                pos,
                bounds.width(),
                &n.title,
                font_id,
                if n.gold {
                    C::from_rgb(255, 220, 140)
                } else {
                    C::from_rgb(241, 241, 244)
                },
            );
            if subtitle {
                caption(
                    &label,
                    pos + vec2(0., 19.),
                    bounds.width(),
                    &n.subtitle,
                    FontId::proportional(sub_size),
                    C::from_rgb(182, 183, 193),
                );
            }
        }
    }
}
