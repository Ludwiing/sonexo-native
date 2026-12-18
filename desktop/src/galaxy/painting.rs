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

// The same orbital frames drive the guide and each thumbnail. Fade
// the far side so that the near arc reads as a foreground crescent.
fn orbit_guides(p: &Painter, bodies: &[Body]) {
    for b in bodies {
        let Some(track) = b.ring.filter(|t| t.leader) else {
            continue;
        };
        let steps = if track.moon { 48 } else { 144 };
        let near = track.point(PI * 0.5).depth >= track.point(-PI * 0.5).depth;
        for half in 0..2 {
            let bright = (half == 0) == near;
            let tint = if track.moon {
                C::from_rgba_premultiplied(32, 38, 49, if bright { 65 } else { 108 })
            } else if track.lane == 0 {
                C::from_rgba_premultiplied(79, 60, 36, 96)
            } else {
                C::from_rgba_premultiplied(50, 56, 75, 96)
            };
            let points = (0..=steps)
                .map(|s| track.point(PI * (half as f32 + s as f32 / steps as f32)).at)
                .collect();
            p.add(Shape::line(
                points,
                Stroke::new(
                    if track.moon { 0.92_f32 } else { 1.12_f32 },
                    tint.gamma_multiply(if bright { 1. } else { 0.58 }),
                ),
            ));
        }
    }
}

fn mutual_links(
    p: &Painter,
    bodies: &[Body],
    bonds: &[(usize, usize, f32)],
    hovered: Option<usize>,
) {
    for &(a, b, power) in bonds {
        let (Some(x), Some(y)) = (bodies.get(a), bodies.get(b)) else {
            continue;
        };
        let (x, y) = (x.rect.center(), y.rect.center());
        let hot = hovered == Some(a) || hovered == Some(b);
        let col = C::from_rgb(87, 172, 255).gamma_multiply(if hot {
            0.76
        } else {
            0.10 + 0.36 * power.powf(1.5)
        });
        let bend = (y - x).rot90() * 0.091;
        let pts = (0..=28)
            .map(|n| {
                let t = n as f32 / 28.;
                x.lerp(y, t) + bend * (4. * t * (1. - t))
            })
            .collect();
        p.add(Shape::line(
            pts,
            Stroke::new(if hot { 1.9 } else { 0.7 + power }, col),
        ));
    }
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

fn guides(p: &Painter, cam: Camera, bodies: &[Body], orbit: bool) {
    let guide = tint(
        C::from_rgb(185, 199, 228),
        if cam.zoom < 0.66 { 0.10 } else { 0.19 },
    );
    if orbit {
        orbit_guides(p, bodies);
    } else if !cam.flat {
        for k in 0..=6 {
            let mut slots: Vec<_> = bodies
                .iter()
                .filter(|b| b.opacity > 0.25)
                .filter_map(|b| b.slot)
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
        // incoming album is swallowed. The map changes when the next song
        // starts; it does not fade out first.
        let edges = p.clone();
        guides(&edges, cam, bodies, orbit);
        if orbit {
            mutual_links(p, bodies, &self.bonds, hovered);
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
            if orbit && !b.primary && !hot {
                continue;
            }
            let parent = bodies[n.parent.min(i - 1)];
            let points = routes(
                cam,
                parent,
                b,
                pose.is_some_and(|s| s.index == i || s.index == n.parent),
            );
            if orbit {
                let selected = hot || n.queued;
                let ink = if b.primary {
                    C::from_rgb(254, 172, 60)
                } else {
                    C::from_rgb(140, 207, 255)
                };
                let weight = if selected { 0.92 } else { 0.26 };
                let w = if selected { 1.75_f32 } else { 1.05_f32 };
                // The highlight travels with the planet along its own ring.
                // There is no free-running spark cutting across the radius.
                if !self.reduced && b.primary {
                    if let Some(track) = b.track {
                        let bright = self.playing == Some(i) || selected;
                        let sweep = if bright { 0.58 } else { 0.35 };
                        let mut prev = track.point(track.angle).at;
                        for step in 1..=24 {
                            let t = step as f32 / 24.;
                            let next = track.point(track.angle + sweep * t).at;
                            let intensity = (1. - t).powi(2);
                            let stroke = if bright { 3.6 } else { 2.25 };
                            let glow = if bright { 0.93 } else { 0.58 };
                            p.line_segment(
                                [prev, next],
                                Stroke::new(
                                    stroke * (1. - t * 0.68),
                                    ink.gamma_multiply(intensity * glow),
                                ),
                            );
                            prev = next;
                        }
                    }
                }
                p.add(Shape::line(
                    points,
                    Stroke::new(w, ink.gamma_multiply(weight)),
                ));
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
                tint(col, b.opacity),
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
            } else {
                (0.96 + b.depth * 0.23).clamp(0.79, 1.)
            };
            let fade = liquid
                .as_ref()
                .map_or(1., |q| if active && !paired { 1. } else { q.base(i) });
            if fade < 0.001 {
                continue;
            }
            p.set_opacity(air * b.opacity * fade);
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
            let shadow = egui::epaint::RectShape::filled(
                r.translate(vec2(0., 9.)),
                corner,
                tint(C::BLACK, 0.58),
            )
            .with_blur_width(24.);
            p.add(shadow);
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
        if cam.zoom < 0.966 && !self.visitor.entering() {
            let alpha = if cam.zoom < 0.44 {
                0.70
            } else if cam.zoom < 0.66 {
                0.55
            } else {
                0.38
            };
            art::mist(p, cam.stage, self.flow, alpha)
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
        let pose = if orbital {
            None
        } else {
            fusion::Pose::new(self, nodes)
        };
        let mut center_label = p.clone();
        if let Some(pose) = pose {
            center_label.multiply_opacity(pose.caption(0));
        }
        let h = cam.stage.height();
        let compact = h < 430.;
        let narrow = h < 560.;
        let far = cam.zoom < 0.64;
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
            if orbital && !body.primary && !active {
                continue;
            }
            if !active && (side < 23. || (!body.primary && cam.zoom > 0.72)) {
                continue;
            }
            let size = if playing && !compact {
                16.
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
            let desired = measure(&n.title, font_id.clone())
                .max(measure(&n.subtitle, FontId::proportional(sub_size)))
                + 8.;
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
            } else if orbital && body.primary && (playing || !active) {
                // Measure the projected minor axis instead of chasing the
                // nearest moon. The title then holds its place as moons pass.
                let clearance = if cam.zoom >= 1.45 || playing {
                    1.23
                } else {
                    1.16
                };
                side * (clearance - 0.12 * cam.orbit_depth) + 14.
            } else {
                side * 0.5 + if far { 13. } else { 18. }
            };
            let mut chosen = None;
            for dir in [1., -1.] {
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
            reserved.push(bounds.expand(2.));
            let mut label = p.clone();
            label.multiply_opacity(body.opacity * caption_alpha);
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
