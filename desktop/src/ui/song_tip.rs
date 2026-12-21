//! Branch details for the zoomed-out song map. A branch is compared with its
//! immediate parent and separately with the center, never by multiplying edges.
use super::*;

#[derive(Clone)]
struct Tip {
    index: usize,
    root: usize,
    source: usize,
    song: usize,
    center: String,
    branch: Option<String>,
    context: String,
    card: Rect,
    until: f64,
}

fn position(stage: Rect, cover: Rect, height: f32) -> Option<Rect> {
    let area = stage.shrink(9.);
    let w = area.width().min(284.);
    if w < 206. || area.height() < height {
        return None;
    }
    let x = (cover.center().x - w / 2.).clamp(area.left(), area.left() + (area.width() - w));
    let y =
        (cover.center().y - height / 2.).clamp(area.top(), area.top() + (area.height() - height));
    [
        pos2(x, cover.top() - height - 15.),
        pos2(x, cover.bottom() + 15.),
        pos2(cover.right() + 15., y),
        pos2(cover.left() - w - 15., y),
    ]
    .into_iter()
    .map(|min| Rect::from_min_size(min, vec2(w, height)))
    .find(|r| area.contains_rect(*r))
}

impl Sonexo {
    fn describe_branch(&self, index: usize) -> Option<Tip> {
        let Song(root) = self.view else { return None };
        let node = self.graph.get(index)?;
        let song = node.track?;
        let source = self.graph.get(node.parent)?.track?;
        if song == root {
            return None;
        }
        let edge = self.db.measure(self.view, source, song);
        let label = |m: &affinity::Match| {
            if m.mass == 0 {
                self.tr("Sin datos de afinidad", "No affinity data")
                    .to_owned()
            } else {
                m.label(self.en)
            }
        };
        let with = |i: usize| {
            let title = short(&self.db.t[i].title, 22);
            if self.en {
                format!("with “{title}”")
            } else {
                format!("con «{title}»")
            }
        };
        let mut center = label(&edge);
        let mut context = String::new();
        let mut branch = None;
        if source != root {
            branch = Some(format!(
                "{} {}",
                center,
                if edge.mass == 0 || edge.limited {
                    self.tr("en esta rama", "on this branch")
                } else {
                    self.tr("de afinidad en esta rama", "affinity on this branch")
                }
            ));
            center = label(&self.db.measure(self.view, root, song));
            let title = short(&self.db.t[source].title, 15);
            context = if self.en {
                format!("With “{title}” · ")
            } else {
                format!("Con «{title}» · ")
            };
        }
        center.push_str(&format!(" {}", with(root)));
        let n = edge.criteria.iter().filter(|&&v| v).count();
        if edge.mass == 0 {
            context.push_str(self.tr("Sin criterios medibles", "No measurable criteria"));
        } else {
            context.push_str(&format!(
                "{n} {}",
                if n == 1 {
                    self.tr("criterio en común", "shared criterion")
                } else {
                    self.tr("criterios en común", "shared criteria")
                }
            ));
        }
        Some(Tip {
            index,
            root,
            source,
            song,
            center,
            branch,
            context,
            card: Rect::NOTHING,
            until: 0.,
        })
    }

    fn branch_action(&self, song: usize) -> Option<&'static str> {
        if self.audio.current? == song || (!self.auto && !self.queue.is_empty()) {
            return None;
        }
        Some(if self.queue.front() == Some(&song) {
            self.tr("Quitar de la cola", "Remove from queue")
        } else if self.auto {
            self.tr("Siguiente en cola", "Play next")
        } else {
            self.tr("Siguiente en Affinity Loop", "Play next in Affinity Loop")
        })
    }

    pub(super) fn branch_tip(
        &mut self,
        ctx: &egui::Context,
        hit: Option<(usize, Rect, Rect)>,
    ) -> bool {
        let id = egui::Id::new(("song-branch", ctx.viewport_id()));
        let old = ctx.data_mut(|d| {
            let prev = d.get_temp::<Tip>(id);
            d.remove::<Tip>(id);
            prev
        });
        let (now, pointer, dismiss) = ctx.input(|i| {
            (
                i.time,
                i.pointer.hover_pos(),
                !i.focused || i.key_pressed(egui::Key::Escape) || i.pointer.is_decidedly_dragging(),
            )
        });
        if dismiss || self.panel.is_some() || self.galaxy.zoom >= 0.64 || self.galaxy.flight_hides()
        {
            return false;
        }
        // Keep the card still during the short crossing from the cover to the
        // button. A navigation or re-ranked branch invalidates the old target.
        let old = old.filter(|t| {
            self.view == Song(t.root)
                && self.graph.get(t.index).is_some_and(|v| {
                    v.track == Some(t.song)
                        && self.graph.get(v.parent).and_then(|p| p.track) == Some(t.source)
                })
        });
        let inside = old.as_ref().is_some_and(|t| {
            pointer.is_some_and(|p| t.card.contains(p)) && self.branch_action(t.song).is_some()
        });
        let mut tip = if let Some((k, cover, mut stage)) = hit.filter(|_| !inside) {
            let Some(mut t) = old
                .filter(|t| t.index == k)
                .or_else(|| self.describe_branch(k))
            else {
                return false;
            };
            if self.player_closed {
                stage.max.y -= 58.;
            }
            let mut height = 118.;
            if !self.db.t[t.song].album.is_empty() {
                height += 21.;
            }
            if t.branch.is_some() {
                height += 20.;
            }
            if self.branch_action(t.song).is_some() {
                height += 46.;
            }
            let Some(card) = position(stage, cover, height) else {
                return false;
            };
            t.card = card;
            t
        } else if let Some(t) = old.filter(|t| {
            pointer.is_some() && self.branch_action(t.song).is_some() && (inside || now < t.until)
        }) {
            t
        } else {
            return false;
        };
        if inside || hit.is_some() {
            tip.until = now + 0.35;
        } else {
            ctx.request_repaint_after(Duration::from_secs_f64(tip.until - now));
        }
        let action = self.branch_action(tip.song);
        let clicked = egui::Area::new(id.with("card"))
            .order(egui::Order::Foreground)
            .movable(false)
            .constrain(false)
            .fade_in(false)
            .interactable(action.is_some())
            .fixed_pos(tip.card.min)
            .default_size(tip.card.size())
            .show(ctx, |ui| {
                ui.set_min_size(tip.card.size());
                self.paint_branch(ui, &tip, action)
            })
            .inner;
        if clicked {
            if self.queue.front() == Some(&tip.song) {
                self.queue.pop_front();
                self.plan();
            } else {
                if !self.auto {
                    self.toggle_auto();
                }
                self.enqueue(tip.song);
            }
            return true;
        }
        ctx.data_mut(|d| d.insert_temp(id, tip));
        inside && action.is_some() && ctx.input(|i| i.pointer.any_click())
    }

    fn paint_branch(&self, ui: &Ui, tip: &Tip, action: Option<&str>) -> bool {
        let p = ui.painter();
        let r = tip.card;
        let color = if self.graph[tip.index].gold {
            GOLD
        } else if self.db.p.neon {
            self.accent()
        } else {
            PINK
        };
        let fill = if self.db.p.neon {
            C::from_rgb(21, 24, 48)
        } else {
            SHEET
        };
        p.rect(
            r,
            14,
            fill,
            Stroke::new(1.0_f32, color.gamma_multiply(0.48)),
            egui::StrokeKind::Inside,
        );
        let line = |y: f32, text: &str, font, ink| {
            let mut job = egui::text::LayoutJob::simple_singleline(text.to_owned(), font, ink);
            job.wrap = egui::text::TextWrapping::truncate_at_width(r.width() - 28.);
            let galley = p.layout_job(job);
            let pos = pos2(r.center().x, r.top() + y) - galley.size() / 2.;
            p.galley(pos, galley, ink);
        };
        let track = &self.db.t[tip.song];
        line(23., &track.title, bold(16.), FG);
        line(44., &track.artist, FontId::proportional(14.), SOFT);
        let mut y = 61.;
        if !track.album.is_empty() {
            line(
                y + 4.,
                &format!("{} · {}", self.tr("Álbum", "Album"), track.album),
                FontId::proportional(14.),
                SOFT,
            );
            y += 21.;
        }
        p.hline(
            r.left() + 16. ..=r.right() - 16.,
            r.top() + y,
            Stroke::new(1.0_f32, C::from_white_alpha(36)),
        );
        line(y + 18., &tip.center, bold(14.), color);
        if let Some(branch) = &tip.branch {
            line(y + 39., branch, FontId::proportional(13.), FG);
            y += 20.;
        }
        line(y + 39., &tip.context, FontId::proportional(12.5), SOFT);
        let Some(action) = action else { return false };
        let button = Rect::from_center_size(
            r.center_bottom() - vec2(0., 31.),
            vec2(r.width() - 28., 38.),
        );
        let response = ui
            .interact(button, ui.id().with((tip.song, action)), Sense::click())
            .on_hover_cursor(egui::CursorIcon::PointingHand);
        p.rect(
            button,
            19,
            GOLD.gamma_multiply(if response.hovered() { 0.18 } else { 0.06 }),
            Stroke::new(1.0_f32, GOLD.gamma_multiply(0.5)),
            egui::StrokeKind::Inside,
        );
        let icon = if self.queue.front() == Some(&tip.song) {
            ic::X
        } else {
            ic::QUEUE
        };
        line(
            r.height() - 31.,
            &format!("{icon}  {action}"),
            bold(13.),
            GOLD,
        );
        response.clicked()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn card_stays_off_the_dock_and_cover() {
        let stage = Rect::from_min_max(pos2(0., 60.), pos2(1280., 640.));
        for point in [pos2(22., 80.), pos2(1258., 615.), pos2(640., 360.)] {
            let cover = Rect::from_center_size(point, vec2(40., 40.));
            let card = position(stage, cover, 205.).unwrap();
            assert!(stage.contains_rect(card) && !card.intersects(cover));
        }
        let cover = Rect::from_center_size(pos2(420., 165.), vec2(36., 36.));
        let narrow = Rect::from_min_size(pos2(0., 50.), vec2(840., 230.));
        let card = position(narrow, cover, 205.).unwrap();
        assert!(card.left() > cover.right() && narrow.contains_rect(card));
    }

    #[test]
    fn branch_uses_two_distinct_comparisons_and_never_fakes_missing_evidence() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.en = false;
        app.view = Song(0);
        app.graph = (0..3).map(|i| Vertex::new(&app.db, Song(i))).collect();
        app.graph[2].parent = 1;
        let tip = app.describe_branch(2).unwrap();
        assert_eq!((tip.root, tip.source, tip.song), (0, 1, 2));
        assert!(tip.center.contains(&short(&app.db.t[0].title, 22)));
        assert!(tip.context.contains(&short(&app.db.t[1].title, 15)));
        assert!(tip.branch.unwrap().contains("en esta rama"));
        assert!(app.describe_branch(1).unwrap().branch.is_none());
        app.db.p.weights = [0; 8];
        let tip = app.describe_branch(2).unwrap();
        assert!(tip.center.starts_with("Sin datos"));
        assert!(!tip.branch.unwrap().contains('%'));
        app.view = Orbit;
        assert!(app.describe_branch(2).is_none());
    }

    #[test]
    fn crossing_the_gap_then_clicking_queues_without_restarting_or_navigating() {
        use egui::{Event, Modifiers, PointerButton, RawInput};
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.en = false;
        app.view = Song(0);
        app.graph = (0..3).map(|i| Vertex::new(&app.db, Song(i))).collect();
        app.graph[2].parent = 1;
        app.galaxy.zoom = 0.16;
        app.audio.current = Some(0);
        app.audio.paused = true;
        app.auto = false;
        let cover = Rect::from_center_size(pos2(410., 370.), vec2(38., 38.));
        let stage = Rect::from_min_max(pos2(0., 60.), pos2(1024., 570.));
        let frame = |app: &mut Sonexo, pos: egui::Pos2, click: Option<bool>| {
            let mut events = vec![Event::PointerMoved(pos)];
            if let Some(pressed) = click {
                events.push(Event::PointerButton {
                    pos,
                    button: PointerButton::Primary,
                    pressed,
                    modifiers: Modifiers::NONE,
                });
            }
            let _ = ctx.run(
                RawInput {
                    screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(1024., 768.))),
                    focused: true,
                    events,
                    ..Default::default()
                },
                |c| {
                    app.branch_tip(c, cover.contains(pos).then_some((2, cover, stage)));
                },
            );
        };
        let click = |app: &mut Sonexo| {
            frame(app, cover.center(), None);
            frame(app, cover.center_top() - vec2(0., 8.), None);
            let button = cover.center_top() - vec2(0., 46.);
            frame(app, button, None);
            frame(app, button, Some(true));
            frame(app, button, Some(false));
        };
        click(&mut app);
        assert!(app.auto && app.audio.paused);
        assert_eq!(app.audio.current, Some(0));
        assert_eq!(app.view, Song(0));
        assert_eq!(app.queue, [2]);
        assert_eq!(app.successor, Some(2));
        click(&mut app);
        assert!(app.queue.is_empty() && app.auto);
        app.auto = false;
        app.queue.push_back(1);
        assert!(app.branch_action(2).is_none());
    }
}
