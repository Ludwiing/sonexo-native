//! Local keyboard navigation only. No remote play or input commands travel
//! across the TV relay.
use super::*;
use egui::{Key, Modifiers, ViewportCommand};

fn control_id(ctx: &egui::Context) -> egui::Id {
    egui::Id::new(("tv-play-control", ctx.viewport_id()))
}

pub(super) fn remember_play(response: &egui::Response) {
    let id = control_id(&response.ctx);
    response.ctx.data_mut(|d| d.insert_temp(id, response.id));
}

pub(super) fn arrow(ctx: &egui::Context) -> Option<Key> {
    ctx.input(|i| {
        if !i.focused || !i.modifiers.is_none() {
            return None;
        }
        [
            Key::ArrowLeft,
            Key::ArrowRight,
            Key::ArrowUp,
            Key::ArrowDown,
        ]
        .into_iter()
        .find(|&key| i.key_pressed(key))
    })
}

/// The map consumes arrows while it owns keyboard selection. Hand off only
/// when Down was consumed and the selection could not move farther down.
pub(super) fn edge(ctx: &egui::Context, pressed: Option<Key>, hovered: Option<usize>) {
    let id = egui::Id::new(("tv-last-planet", ctx.viewport_id()));
    let previous = ctx.data_mut(|d| {
        let previous = d.get_temp::<usize>(id);
        if let Some(k) = hovered {
            d.insert_temp(id, k);
        } else {
            d.remove::<usize>(id);
        }
        previous.unwrap_or(0)
    });
    let Some(key) = pressed else { return };
    if ctx.input(|i| i.key_pressed(key)) || hovered.is_none() {
        return;
    }
    // egui applies its own directional focus at end-of-frame even after an
    // arrow was consumed. The canvas stores the selected planet itself.
    ctx.memory_mut(|m| {
        if let Some(id) = m.focused() {
            m.surrender_focus(id);
        }
    });
    if key == Key::ArrowDown && hovered == Some(previous) {
        let play = control_id(ctx);
        if let Some(button) = ctx.data(|d| d.get_temp::<egui::Id>(play)) {
            ctx.memory_mut(|m| m.request_focus(button));
        }
    }
}

pub(super) fn focus_ring(ctx: &egui::Context) {
    let Some(button) = ctx
        .memory(|m| m.focused())
        .and_then(|id| ctx.read_response(id))
    else {
        return;
    };
    if button.has_focus() && button.rect.height() < 120. && button.enabled() {
        ctx.layer_painter(egui::LayerId::new(
            egui::Order::Foreground,
            "tv-focus".into(),
        ))
        .rect_stroke(
            button.rect.expand(3.),
            10,
            Stroke::new(2.5_f32, C::from_rgb(95, 239, 232)),
            egui::StrokeKind::Outside,
        );
    }
}

impl Sonexo {
    pub(super) fn mirror_screen(
        &mut self,
        ctx: &egui::Context,
        nodes: &[Node],
        orbit: bool,
        progress: Option<f32>,
    ) {
        let full = ctx.input(|i| i.viewport().fullscreen.unwrap_or(false));
        let key = |k| {
            ctx.input_mut(|i| {
                i.focused && i.modifiers.is_none() && i.consume_key(Modifiers::NONE, k)
            })
        };
        if ctx.input(|i| i.viewport().close_requested()) {
            self.mirror = false;
            return;
        }
        if key(Key::Escape) {
            if full {
                ctx.send_viewport_cmd(ViewportCommand::Fullscreen(false));
            } else {
                self.mirror = false;
                return;
            }
        } else if key(Key::F11) {
            ctx.send_viewport_cmd(ViewportCommand::Fullscreen(!full));
        }
        let active = self.panel.is_none();
        let playing = self.audio.current.is_some() && !self.audio.paused;
        let mut play = false;
        let mut next = false;
        egui::TopBottomPanel::bottom("tv-transport")
            .resizable(false)
            .frame(Frame::new().fill(BG).inner_margin(10))
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    let mut button = |icon, hint, enabled| {
                        ui.add_enabled(
                            enabled,
                            egui::Button::new(R::new(icon).size(24.)).min_size(vec2(56., 44.)),
                        )
                        .on_hover_text(hint)
                    };
                    let start = button(
                        if playing { ic::PAUSE } else { ic::PLAY },
                        self.tr("Reproducir o pausar", "Play or pause"),
                        active,
                    );
                    remember_play(&start);
                    play = start.clicked();
                    next = button(ic::SKIP_FORWARD, self.tr("Siguiente", "Next"), active).clicked();
                    if button(
                        if full {
                            ic::CORNERS_IN
                        } else {
                            ic::CORNERS_OUT
                        },
                        self.tr("Pantalla completa · F11", "Fullscreen · F11"),
                        true,
                    )
                    .clicked()
                    {
                        ctx.send_viewport_cmd(ViewportCommand::Fullscreen(!full));
                    }
                    if button(
                        ic::X,
                        self.tr("Cerrar segunda pantalla", "Close second display"),
                        true,
                    )
                    .clicked()
                    {
                        self.mirror = false;
                    }
                    if ui.available_width() > 160. {
                        let hint = if active {
                            self.tr(
                                "Flechas · Elegir    Intro · Reproducir    Mayús+Intro · Encolar",
                                "Arrows · Select    Enter · Play    Shift+Enter · Queue",
                            )
                        } else {
                            self.tr(
                                "Cierra el panel en Sonexo para elegir música",
                                "Close the panel in Sonexo to choose music",
                            )
                        };
                        ui.add(egui::Label::new(R::new(hint).size(16.).color(SOFT)).truncate());
                    }
                });
            });
        let pressed = arrow(ctx);
        let hit = egui::CentralPanel::default()
            .frame(Frame::NONE)
            .show(ctx, |ui| {
                self.second
                    .show(ui, nodes, orbit, progress, self.audio.paused)
            })
            .inner;
        if !active || !self.mirror {
            return;
        }
        edge(ctx, pressed, hit.hovered);
        focus_ring(ctx);
        if next {
            self.advance(true);
        } else if play || (!ctx.wants_keyboard_input() && key(Key::Space)) {
            self.manual(self.current());
        } else if let Some(k) = hit.enqueue {
            if let Some(i) = self.graph.get(k).and_then(|v| v.track) {
                self.enqueue(i);
            }
        } else if let Some(k) = hit.pressed_action.or(hit.double_clicked).or(hit.clicked) {
            if let Some(vertex) = self.graph.get(k) {
                let (view, track) = (vertex.view, vertex.track);
                if track.is_some() {
                    self.play_planet(k);
                } else if view != self.view {
                    self.go(view);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn frame(
        ctx: &egui::Context,
        app: &mut Sonexo,
        key: Option<Key>,
        mods: Modifiers,
        full: bool,
    ) -> egui::FullOutput {
        let mut input = egui::RawInput {
            screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(1080., 720.))),
            modifiers: mods,
            ..Default::default()
        };
        input
            .viewports
            .get_mut(&egui::ViewportId::ROOT)
            .unwrap()
            .fullscreen = Some(full);
        if let Some(key) = key {
            input.events.push(egui::Event::Key {
                key,
                physical_key: None,
                pressed: true,
                repeat: false,
                modifiers: mods,
            });
        }
        let nodes = [
            Node::default(),
            Node {
                title: "Right".into(),
                ..Default::default()
            },
        ];
        ctx.run(input, |ctx| app.mirror_screen(ctx, &nodes, false, None))
    }

    #[test]
    fn down_transfers_focus_from_last_planet_to_controls_and_dialog_blocks_playback() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.mirror = true;
        app.db.p.offline = true;
        app.graph = vec![Vertex::new(&app.db, Song(0)), Vertex::new(&app.db, Song(1))];
        frame(&ctx, &mut app, None, Modifiers::NONE, false);
        frame(&ctx, &mut app, Some(Key::ArrowDown), Modifiers::NONE, false);
        frame(&ctx, &mut app, Some(Key::ArrowDown), Modifiers::NONE, false);
        let play = control_id(&ctx);
        let id = ctx.data(|d| d.get_temp::<egui::Id>(play)).unwrap();
        assert!(ctx.memory(|m| m.has_focus(id)));
        frame(
            &ctx,
            &mut app,
            Some(Key::ArrowRight),
            Modifiers::NONE,
            false,
        );
        assert!(!ctx.memory(|m| m.has_focus(id)));
        app.open(Search);
        frame(
            &ctx,
            &mut app,
            Some(Key::ArrowRight),
            Modifiers::NONE,
            false,
        );
        frame(&ctx, &mut app, Some(Key::Enter), Modifiers::SHIFT, false);
        assert!(app.queue.is_empty());
        assert!(app.audio.current.is_none());
    }

    #[test]
    fn mirror_queues_with_keyboard_and_escape_exits_fullscreen_before_closing() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.mirror = true;
        app.db.p.offline = true;
        app.graph = vec![Vertex::new(&app.db, Song(0)), Vertex::new(&app.db, Song(1))];
        frame(&ctx, &mut app, None, Modifiers::NONE, false);
        frame(
            &ctx,
            &mut app,
            Some(Key::ArrowRight),
            Modifiers::NONE,
            false,
        );
        frame(&ctx, &mut app, Some(Key::Enter), Modifiers::SHIFT, false);
        assert_eq!(app.queue.front(), Some(&1));
        let out = frame(&ctx, &mut app, Some(Key::Escape), Modifiers::NONE, true);
        assert!(app.mirror);
        assert!(out
            .viewport_output
            .values()
            .any(|v| v.commands.contains(&ViewportCommand::Fullscreen(false))));
        frame(&ctx, &mut app, Some(Key::Escape), Modifiers::NONE, false);
        assert!(!app.mirror);
    }
}
