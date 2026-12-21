//! My Orbit controls live above the sky. Keep their targets out of the
//! map gesture layer even when the orbit contains only the Sun.
use super::*;

pub(super) const INVITE_SPACE: f32 = 125.;
const SUN: C = C::from_rgb(255, 216, 131);
const INK: C = C::from_rgb(39, 25, 5);
const BAR: C = C::from_rgb(19, 21, 33);
const CHIP: C = C::from_rgb(31, 33, 45);

fn strip(ctx: &egui::Context, id: &'static str, bounds: Rect, draw: impl FnOnce(&mut Ui, Rect)) {
    egui::Area::new(id.into())
        .order(egui::Order::Middle)
        .fixed_pos(bounds.min)
        .default_size(bounds.size())
        .movable(false)
        .fade_in(false)
        .show(ctx, |ui| {
            let (r, _) = ui.allocate_exact_size(bounds.size(), Sense::hover());
            draw(ui, r);
        });
}

fn capsule(ui: &Ui, r: Rect) {
    ui.painter().rect(
        r,
        r.height() / 2.,
        BAR,
        Stroke::new(1.0_f32, C::from_white_alpha(33)),
        egui::StrokeKind::Inside,
    );
}

fn chip(ui: &mut Ui, r: Rect, icon: &str, label: &str, hint: &str, active: bool) -> bool {
    let b = ui.interact(r, ui.next_auto_id(), Sense::click());
    ui.skip_ahead_auto_ids(1);
    b.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, true, hint));
    let hot = b.hovered() || b.has_focus();
    let fill = match (active, hot) {
        (true, true) => C::from_rgb(255, 228, 163),
        (true, false) => SUN,
        (false, true) => C::from_rgb(48, 50, 65),
        (false, false) => CHIP,
    };
    let text = if active {
        INK
    } else if icon == ic::INFINITY {
        SUN
    } else {
        FG
    };
    let p = ui.painter();
    p.rect_filled(r, r.height() / 2., fill);
    if label.is_empty() {
        p.text(
            r.center(),
            Align2::CENTER_CENTER,
            icon,
            FontId::proportional(19.),
            text,
        );
    } else {
        let font = if r.width() > 104. {
            bold(13.)
        } else {
            bold(12.)
        };
        let galley = p.layout_no_wrap(label.to_owned(), font, text);
        let with_icon = !icon.is_empty() && r.width() >= galley.size().x + 32.;
        let offset = if with_icon { 22. } else { 0. };
        let start = r.center() - vec2((galley.size().x + offset) * 0.5, 0.);
        if with_icon {
            p.text(
                start + vec2(8., 0.),
                Align2::CENTER_CENTER,
                icon,
                FontId::proportional(17.),
                text,
            );
        }
        p.galley(start + vec2(offset, -0.5 * galley.size().y), galley, text);
    }
    b.on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(hint)
        .clicked()
}

fn area(x: f32, y: f32, w: f32, h: f32) -> Rect {
    Rect::from_center_size(pos2(x, y), vec2(w, h))
}

impl Sonexo {
    pub(super) fn personal_header(&mut self, ctx: &egui::Context, x: f32, y: f32, bar: f32) {
        let modes = [
            (1, ic::VINYL_RECORD, self.tr("Álbumes", "Albums")),
            (0, ic::MUSIC_NOTES, self.tr("Canciones", "Songs")),
            (3, ic::WAVEFORM, self.tr("Géneros", "Genres")),
            (2, ic::USERS, self.tr("Artistas", "Artists")),
        ];
        let mode = self.orbit_mode;
        let count = self.group_count;
        let songs = mode == 0 && count > 0;
        let title = modes.iter().find(|m| m.0 == mode).unwrap_or(&modes[1]).2;
        // On wide windows the modes stay in the regular navigation row.
        // The second row then has space for both affinity actions in full.
        let wide = x >= 465.;
        let tab_y = if wide { y } else { 88. };
        let y = if wide { 88. } else { y };
        let width = if songs && wide {
            624.
        } else if songs {
            bar
        } else if count > 0 {
            245.
        } else {
            174.
        };
        let empty = count == 0;
        strip(ctx, "my-orbit-top", area(x, y, width, 50.), |ui, r| {
            capsule(ui, r);
            let title_x = r.left() + 16.;
            let p = ui.painter();
            p.text(
                pos2(title_x, y - 8.),
                Align2::LEFT_CENTER,
                self.tr("Mi Órbita", "My Orbit"),
                bold(14.),
                FG,
            );
            p.text(
                pos2(title_x, y + 10.),
                Align2::LEFT_CENTER,
                format!("{title} · {count}"),
                FontId::proportional(11.),
                SOFT,
            );
            let step = if width < 335. && songs { 32. } else { 38. };
            let cell = |i: f32| area(r.right() - 6. - (0.5 + i) * step, y, step - 2., step - 2.);
            if chip(
                ui,
                cell(0.),
                ic::X,
                "",
                self.tr("Volver al mapa", "Back to map"),
                false,
            ) {
                self.toggle_personal_orbit();
                return;
            }
            if empty {
                return;
            }
            if chip(
                ui,
                cell(1.),
                ic::SHARE,
                "",
                self.tr("Compartir Mi Órbita", "Share My Orbit"),
                false,
            ) {
                self.open(Share);
            }
            if chip(
                ui,
                cell(2.),
                ic::LIST,
                "",
                self.tr("Ver lista", "View list"),
                false,
            ) {
                self.show_group(Orbit);
            }
            if !songs {
                return;
            }
            let looping = self.auto;
            if chip(ui, cell(3.), ic::INFINITY, "", "Affinity Loop", looping) {
                self.toggle_auto();
            }
            let start = r.left() + 110.;
            let end = cell(3.).left() - 4.;
            let labels = [
                self.tr("Por afinidad", "By affinity"),
                self.tr("Ruta de afinidad", "Affinity path"),
            ];
            let gap = 4.;
            let size = (end - start - gap) * 0.5;
            let buttons = [(ic::PLAY, false), (ic::PATH, true)];
            for (i, (ic, route)) in buttons.into_iter().enumerate() {
                let rect = area(
                    start + size * 0.5 + i as f32 * (size + gap),
                    y,
                    size,
                    step - 2.,
                );
                let label = if size >= 107. || (!route && size >= 82.) {
                    labels[i]
                } else {
                    ""
                };
                if chip(ui, rect, ic, label, labels[i], !looping && !route) {
                    let rows = self.db.orbit();
                    let path = self.db.path(&rows, route, &mut self.rng);
                    self.ordered(path);
                }
            }
        });
        if self.view != Orbit {
            return;
        }
        strip(ctx, "my-orbit-tabs", area(x, tab_y, 416., 40.), |ui, r| {
            capsule(ui, r);
            for (i, (k, ic, label)) in modes.into_iter().enumerate() {
                let rect = area(r.left() + 55. + 102. * i as f32, r.center().y, 100., 32.);
                if chip(ui, rect, ic, label, label, k == mode) && mode != k {
                    self.select_orbit_mode(k);
                }
            }
        });
        if self.group_count == 0 {
            self.orbit_invite(ctx, x);
            return;
        }
        strip(ctx, "my-orbit-motion", area(58., 88., 92., 40.), |ui, r| {
            capsule(ui, r);
            let paused = self.galaxy.orbit_paused || self.db.p.reduced;
            let label = if self.db.p.reduced {
                self.tr("Movimiento reducido · Ajustes", "Reduced motion · Settings")
            } else if paused {
                self.tr("Reanudar órbitas", "Resume orbits")
            } else {
                self.tr("Pausar órbitas", "Pause orbits")
            };
            if chip(
                ui,
                area(36., 88., 32., 32.),
                if paused { ic::PLAY } else { ic::PAUSE },
                "",
                label,
                false,
            ) {
                if self.db.p.reduced {
                    self.open(Settings)
                } else {
                    self.galaxy.orbit_paused = !self.galaxy.orbit_paused;
                }
            }
            if chip(
                ui,
                area(78., 88., 44., 32.),
                "",
                &format!("{}×", self.galaxy.orbit_speed),
                self.tr("Velocidad de las órbitas", "Orbit speed"),
                false,
            ) {
                self.galaxy.orbit_speed = match self.galaxy.orbit_speed {
                    v if v < 1. => 1.,
                    v if v < 1.5 => 1.5,
                    v if v < 2. => 2.,
                    _ => 0.5,
                };
            }
        });
    }

    fn orbit_invite(&mut self, ctx: &egui::Context, x: f32) {
        let screen = ctx.screen_rect();
        let dock = if self.player_closed {
            // The zoom and rotate strip spans up to 320 points at the left.
            if screen.width() < 1120. {
                55.
            } else {
                0.
            }
        } else {
            self.dock_size(ctx).y
        };
        let y = screen.bottom() - dock - 52.;
        strip(
            ctx,
            "my-orbit-welcome",
            area(x, y - 26., 444., 104.),
            |ui, r| {
                let p = ui.painter();
                let lines = if self.orbit_mode == 0 {
                    [
                        self.tr(
                            "Puedes importar tu órbita desde Ajustes.",
                            "You can import your orbit from Settings.",
                        ),
                        self.tr(
                            "También puedes guardar música o marcar Me gusta.",
                            "You can also save songs or mark your favorites.",
                        ),
                    ]
                } else {
                    [
                        self.tr(
                            "Guarda música para explorar esta vista.",
                            "Save music to explore this view.",
                        ),
                        self.tr(
                            "También puedes traer tu órbita desde Sonexo.",
                            "You can also import your orbit from Sonexo.",
                        ),
                    ]
                };
                for (i, line) in lines.iter().enumerate() {
                    p.text(
                        pos2(x, r.top() + 14. + i as f32 * 21.),
                        Align2::CENTER_CENTER,
                        *line,
                        FontId::proportional(15.),
                        C::from_rgb(228, 223, 216),
                    );
                }
                let profile_label = self.tr("Mi perfil", "My profile");
                let search = self.tr("Buscar música", "Find music");
                let demo = self.tr("Ver ejemplo", "View demo");
                if chip(
                    ui,
                    area(x - 143., y, 148., 40.),
                    ic::USER_CIRCLE,
                    profile_label,
                    profile_label,
                    true,
                ) {
                    self.open(WebProfile);
                }
                if chip(
                    ui,
                    area(x + 12., y, 146., 40.),
                    ic::MAGNIFYING_GLASS,
                    search,
                    search,
                    false,
                ) {
                    self.new_search(0, None);
                }
                if chip(
                    ui,
                    area(x + 155., y, 124., 40.),
                    ic::PLANET,
                    demo,
                    demo,
                    false,
                ) {
                    self.go(DemoOrbit);
                }
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_orbit_opens_profile_above_the_player_at_minimum_size() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.db.p.language = 1;
        app.toggle_personal_orbit();
        let frame = |app: &mut Sonexo, events| {
            let result = ctx.run(
                egui::RawInput {
                    screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(840., 460.))),
                    focused: true,
                    events,
                    ..Default::default()
                },
                |c| app.render(c),
            );
            result.shapes.into_iter().find_map(|s| match s.shape {
                egui::Shape::Text(t) if t.galley.text() == "Mi perfil" => {
                    Some(t.pos + t.galley.size() * 0.5)
                }
                _ => None,
            })
        };
        for _ in 0..3 {
            frame(&mut app, vec![]);
        }
        let pos = frame(&mut app, vec![])
            .expect("My profile should be visible even with the player open");
        assert!(pos.y < 460. - app.dock_size(&ctx).y - 14.);
        frame(&mut app, vec![egui::Event::PointerMoved(pos)]);
        for pressed in [true, false] {
            frame(
                &mut app,
                vec![egui::Event::PointerButton {
                    pos,
                    button: egui::PointerButton::Primary,
                    pressed,
                    modifiers: egui::Modifiers::NONE,
                }],
            );
        }
        assert_eq!(app.panel, Some(WebProfile));
        assert_eq!(app.view, Orbit);
        assert_eq!(app.group_count, 0);
    }
}
