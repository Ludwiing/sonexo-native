//! Window-space controls share the same coordinate system as the projected map.
//! Keep gaps between groups free so a drag can start over the background.
use super::*;
use egui::Pos2;

const GLASS: C = C::from_rgba_premultiplied(16, 16, 22, 174);
const STROKE: C = C::from_rgba_premultiplied(28, 28, 28, 28);
const ICON: C = C::from_rgb(222, 222, 228);
const NEON: C = C::from_rgb(68, 228, 213);

fn capsule(ui: &Ui, r: Rect, fill: C, outline: C) {
    ui.painter().rect(
        r,
        r.height() * 0.5,
        fill,
        Stroke::new(1., outline),
        egui::StrokeKind::Inside,
    );
}

fn target(ui: &mut Ui, r: Rect, hint: &str) -> egui::Response {
    let response = ui.interact(r, ui.next_auto_id(), Sense::click());
    ui.skip_ahead_auto_ids(1);
    response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, true, hint));
    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(hint)
}

fn draw_text(ui: &Ui, r: Rect, s: &str, size: f32, ink: C) {
    ui.painter().text(
        r.center(),
        Align2::CENTER_CENTER,
        s,
        FontId::proportional(size),
        ink,
    );
}

fn pair(ui: &Ui, r: Rect, glyph: &str, title: &str, size: f32, ink: C) {
    let galley = ui
        .painter()
        .layout_no_wrap(title.to_owned(), bold(size), ink);
    let w = if glyph.is_empty() { 0. } else { 22. };
    let start = r.center() - vec2((galley.size().x + w) * 0.5, 0.);
    if w > 0. {
        ui.painter().text(
            start + vec2(8., 0.),
            Align2::CENTER_CENTER,
            glyph,
            FontId::proportional(17.),
            ink,
        );
    }
    ui.painter()
        .galley(start + vec2(w, -galley.size().y * 0.5), galley, ink);
}

fn tool(ui: &mut Ui, r: Rect, icon: &str, hint: &str, ink: C) -> bool {
    let button = target(ui, r, hint);
    if button.hovered() || button.has_focus() {
        capsule(
            ui,
            r,
            C::from_rgba_premultiplied(22, 22, 22, 22),
            C::TRANSPARENT,
        );
    }
    draw_text(
        ui,
        r,
        icon,
        if icon == ic::DOTS_THREE { 24. } else { 19. },
        ink,
    );
    button.clicked()
}

fn floating(ctx: &egui::Context, name: &str, bounds: Rect, paint: impl FnOnce(&mut Ui, Rect)) {
    egui::Area::new(egui::Id::new(name))
        .order(egui::Order::Middle)
        .fixed_pos(bounds.min)
        .movable(false)
        .fade_in(false)
        .default_size(bounds.size())
        .show(ctx, |ui| {
            ui.set_min_size(bounds.size());
            let r = Rect::from_min_size(ui.min_rect().min, bounds.size());
            paint(ui, r);
        });
}

fn centered(x: f32, y: f32, w: f32, h: f32) -> Rect {
    Rect::from_center_size(pos2(x, y), vec2(w, h))
}

fn logo(ui: &Ui, r: Rect, name: &'static str, png: &'static [u8]) {
    let id = egui::Id::new(name);
    let handle = ui
        .ctx()
        .data(|d| d.get_temp::<egui::TextureHandle>(id))
        .unwrap_or_else(|| {
            let rgba = image::load_from_memory(png)
                .expect("embedded logo")
                .into_rgba8();
            let pixels = egui::ColorImage::from_rgba_unmultiplied(
                [rgba.width() as usize, rgba.height() as usize],
                rgba.as_raw(),
            );
            let handle = ui
                .ctx()
                .load_texture(name, pixels, egui::TextureOptions::LINEAR);
            ui.ctx().data_mut(|d| d.insert_temp(id, handle.clone()));
            handle
        });
    ui.painter().image(
        handle.id(),
        r,
        Rect::from_min_max(Pos2::ZERO, pos2(1., 1.)),
        C::WHITE,
    );
}

impl Sonexo {
    fn accent(&self) -> C {
        if self.db.p.neon {
            NEON
        } else {
            AQUA
        }
    }

    fn orbit_header(&mut self, ctx: &egui::Context, x: f32, y: f32, bar: f32) {
        floating(ctx, "orbit-header", centered(x, y, bar, 42.), |ui, r| {
            capsule(ui, r, GLASS, STROKE);
            let name = match self.view {
                Orbit => self.tr("Mi órbita", "My Orbit"),
                DemoOrbit => self.tr("Ejemplo", "Demo"),
                Playlist(_) => self.tr("Lista", "Playlist"),
                Tracks(_) => self.tr("Álbum", "Album"),
                Top(_) => self.tr("Top 10", "Top 10"),
                _ => self.tr("Órbita", "Orbit"),
            };
            let n = self.group_count;
            let label = centered(r.left() + 4. + (bar - 206.) * 0.5, y, bar - 206., 34.);
            capsule(ui, label, C::from_rgb(62, 47, 29), C::TRANSPARENT);
            pair(ui, label, ic::PLANET, &format!("{name}  ·  {n}"), 13., GOLD);
            if target(
                ui,
                label,
                self.tr("Ver lista de canciones", "View song list"),
            )
            .clicked()
            {
                self.show_group(self.view)
            }
            let cell = |dx| centered(r.right() - dx, y, 36., 36.);
            let paused = self.galaxy.orbit_paused || self.db.p.reduced;
            let hint = if self.db.p.reduced {
                self.tr(
                    "Movimiento reducido activo · Ajustes",
                    "Reduced motion active · Settings",
                )
            } else if paused {
                self.tr("Reanudar órbitas", "Resume orbits")
            } else {
                self.tr("Pausar órbitas", "Pause orbits")
            };
            if tool(
                ui,
                cell(181.),
                if paused { ic::PLAY } else { ic::PAUSE },
                hint,
                GOLD,
            ) {
                if self.db.p.reduced {
                    self.open(Settings)
                } else {
                    self.galaxy.orbit_paused = !self.galaxy.orbit_paused;
                }
            }
            let speed = centered(r.right() - 139., y, 48., 32.);
            let button = target(
                ui,
                speed,
                self.tr("Velocidad de las órbitas", "Orbit speed"),
            );
            capsule(
                ui,
                speed,
                if button.hovered() { SURFACE } else { GLASS },
                STROKE,
            );
            draw_text(
                ui,
                speed,
                &format!("{}×", self.galaxy.orbit_speed),
                13.5,
                GOLD,
            );
            if button.clicked() {
                self.galaxy.orbit_speed = match self.galaxy.orbit_speed {
                    v if v < 1. => 1.,
                    v if v < 1.5 => 1.5,
                    v if v < 2. => 2.,
                    _ => 0.5,
                };
            }
            ui.painter().vline(
                r.right() - 109.,
                y - 10. ..=y + 10.,
                Stroke::new(1., STROKE),
            );
            if tool(
                ui,
                cell(90.),
                ic::PLAYLIST,
                self.tr("Reproducir en orden", "Play in order"),
                ICON,
            ) {
                self.ordered(self.db.group(self.view));
            }
            if tool(
                ui,
                cell(55.),
                ic::SHARE,
                self.tr("Guardar y compartir", "Save and share"),
                ICON,
            ) {
                self.open(Share)
            }
            if tool(
                ui,
                cell(20.),
                ic::X,
                self.tr("Salir de la órbita", "Leave orbit"),
                ICON,
            ) {
                if self.prev.is_empty() {
                    self.go(Song(self.center()));
                } else {
                    self.travel(false);
                }
            }
        });
    }
    pub(super) fn header(&mut self, ctx: &egui::Context) {
        let w = ctx.screen_rect().width();
        let edge = (0.014 * w).clamp(8., 32.);
        let compact = w < 1040.;
        let full = w >= 1310.;
        let word = if compact { 84. } else { 96. };
        let x = w * 0.5;
        let bar = if w < 910. {
            306.
        } else if compact {
            334.
        } else if !full {
            360.
        } else if w < 1512. {
            426.
        } else {
            (w * 0.301).clamp(448., 500.)
        };
        let y = 29.;
        let accent = self.accent();
        let selected = if self.db.p.neon { BG } else { C::WHITE };
        floating(
            ctx,
            "brand",
            Rect::from_min_size(pos2(edge, 9.), vec2(43. + word, 40.)),
            |ui, r| {
                if self.db.p.neon {
                    logo(
                        ui,
                        centered(edge + 17.5, y, 35., 35.),
                        "neon",
                        include_bytes!("../../assets/sonexo-header-neon.png"),
                    );
                } else {
                    logo(
                        ui,
                        centered(edge + 17.5, y, 35., 35.),
                        "mark",
                        include_bytes!("../../assets/sonexo-header.png"),
                    );
                }
                logo(
                    ui,
                    centered(edge + 43. + word * 0.5, y, word, word / 6.),
                    "wordmark",
                    include_bytes!("../../assets/sonexo-wordmark.png"),
                );
                if target(
                    ui,
                    r,
                    self.tr("Sonexo · Otra canción", "Sonexo · Another song"),
                )
                .clicked()
                {
                    self.home();
                }
            },
        );
        if !self.prev.is_empty() || !self.forward.is_empty() {
            floating(
                ctx,
                "trail",
                centered(edge + word + 95., y, 76., 41.),
                |ui, r| {
                    capsule(ui, r, GLASS, STROKE);
                    for (idx, forward) in [false, true].into_iter().enumerate() {
                        let rect = centered(r.left() + 20. + 36. * idx as f32, y, 36., 36.);
                        let enabled = if forward {
                            !self.forward.is_empty()
                        } else {
                            !self.prev.is_empty()
                        };
                        let icon = if forward {
                            ic::CARET_RIGHT
                        } else {
                            ic::CARET_LEFT
                        };
                        if enabled {
                            if tool(
                                ui,
                                rect,
                                icon,
                                if forward {
                                    self.tr("Adelante", "Forward")
                                } else {
                                    self.tr("Atrás", "Back")
                                },
                                ICON,
                            ) {
                                self.travel(forward);
                            }
                        } else {
                            draw_text(ui, rect, icon, 17., C::from_gray(93));
                        }
                    }
                },
            );
        }
        if self.is_orbit() || matches!(self.view, Tracks(_) | Top(_)) {
            self.orbit_header(ctx, x, y, bar);
        } else {
            floating(ctx, "modes", centered(x, y, bar, 42.), |ui, r| {
                capsule(ui, r, GLASS, STROKE);
                let modes = [
                    (1, ic::VINYL_RECORD, self.tr("Álbumes", "Albums")),
                    (0, ic::MUSIC_NOTES, self.tr("Canciones", "Songs")),
                    (3, ic::WAVEFORM, self.tr("Géneros", "Genres")),
                    (2, ic::USERS, self.tr("Artistas", "Artists")),
                ];
                let width = (bar - 14.) / 4.;
                for (ix, (k, g, t)) in modes.into_iter().enumerate() {
                    let rect = centered(
                        r.left() + 4. + (width + 2.) * ix as f32 + width / 2.,
                        y,
                        width,
                        34.,
                    );
                    let on = k == self.mode() && !self.is_orbit();
                    let b = target(ui, rect, t);
                    let over = b.hovered() || b.has_focus();
                    if on || over {
                        capsule(
                            ui,
                            rect,
                            if on {
                                accent
                            } else {
                                C::from_rgba_premultiplied(18, 18, 18, 18)
                            },
                            C::TRANSPARENT,
                        );
                    }
                    pair(
                        ui,
                        rect,
                        if full { g } else { "" },
                        t,
                        if compact { 12.1 } else { 12.6 },
                        if on {
                            selected
                        } else if over {
                            FG
                        } else {
                            SOFT
                        },
                    );
                    if b.clicked() {
                        let i = self.center();
                        if on && k >= 2 {
                            self.new_search(k, None);
                        } else {
                            self.go(match k {
                                1 => Album(i),
                                2 => Artist(i),
                                3 => Genre(self.db.genre(i)),
                                _ => Song(i),
                            });
                        }
                    }
                }
            });
        }
        floating(
            ctx,
            "find",
            centered(x + bar / 2. + 30., y, 40., 40.),
            |ui, r| {
                capsule(ui, r, GLASS, STROKE);
                if tool(
                    ui,
                    r,
                    ic::MAGNIFYING_GLASS,
                    self.tr("Buscar música   /", "Search music   /"),
                    ICON,
                ) {
                    self.new_search(self.mode(), None);
                }
            },
        );
        let right = w - edge;
        let allow_shuffle = !compact && matches!(self.view, Song(_));
        let tools = if allow_shuffle { 138. } else { 92. };
        let size = tools + 112.;
        floating(
            ctx,
            "tools",
            centered(right - size / 2., y, size, 46.),
            |ui, r| {
                let orbit = centered(r.left() + 23., y, 46., 46.);
                capsule(
                    ui,
                    orbit,
                    if self.is_orbit() {
                        C::from_rgb(70, 54, 30)
                    } else {
                        GLASS
                    },
                    STROKE,
                );
                if tool(
                    ui,
                    orbit,
                    ic::PLANET,
                    self.tr("Mi órbita", "My Orbit"),
                    GOLD,
                ) {
                    if self.view == Orbit && !self.prev.is_empty() {
                        self.travel(false)
                    } else if self.db.orbit().is_empty() {
                        self.open(BringOrbit)
                    } else {
                        self.go(Orbit)
                    }
                }
                let group = centered(r.left() + 56. + tools * 0.5, y, tools, 46.);
                capsule(ui, group, GLASS, STROKE);
                let cube = centered(group.left() + 23., y, 46., 46.);
                if self.db.p.depth {
                    capsule(ui, cube, accent, C::TRANSPARENT);
                }
                if tool(
                    ui,
                    cube,
                    ic::CUBE,
                    if self.db.p.depth {
                        self.tr("Volver al mapa 2D", "Back to the 2D map")
                    } else {
                        self.tr("Explorar en 3D", "Explore in 3D")
                    },
                    if self.db.p.depth { selected } else { ICON },
                ) {
                    self.db.p.depth = !self.db.p.depth;
                    self.dirty = true;
                    self.galaxy.recenter()
                }
                if allow_shuffle
                    && tool(
                        ui,
                        centered(group.left() + 69., y, 46., 46.),
                        ic::SHUFFLE,
                        self.tr("Barajar afinidad", "Shuffle affinity"),
                        ICON,
                    )
                {
                    self.shuffle();
                }
                if tool(
                    ui,
                    centered(group.right() - 23., y, 46., 46.),
                    ic::SLIDERS_HORIZONTAL,
                    self.tr("Ajustar afinidad", "Adjust affinity"),
                    ICON,
                ) {
                    self.open(Affinity);
                }
                let more = centered(right - 23., y, 46., 46.);
                capsule(ui, more, GLASS, STROKE);
                if tool(
                    ui,
                    more,
                    ic::DOTS_THREE,
                    self.tr("Más opciones", "More options"),
                    ICON,
                ) {
                    self.more = !self.more;
                }
            },
        );
        if self.more {
            self.menu(ctx, edge);
        }
    }

    fn best_pair(&self) -> Option<(usize, usize)> {
        let link = self
            .graph
            .iter()
            .skip(1)
            .find(|v| v.gold)
            .or_else(|| self.graph.iter().skip(1).find(|v| v.score.is_some()))?;
        Some((self.graph.get(link.parent)?.track?, link.track?))
    }

    fn menu(&mut self, ctx: &egui::Context, edge: f32) {
        let r = egui::Area::new("options".into())
            .movable(false)
            .anchor(Align2::RIGHT_TOP, vec2(-edge, 61.))
            .order(egui::Order::Foreground)
            .show(ctx, |ui| {
                Frame::new()
                    .fill(SHEET)
                    .stroke(Stroke::new(1., LINE))
                    .corner_radius(18)
                    .inner_margin(10)
                    .show(ui, |ui| {
                        ui.set_width(258.);
                        egui::ScrollArea::vertical()
                            .id_salt("main-menu")
                            .max_height((ctx.screen_rect().height() - 98.).max(155.))
                            .auto_shrink([false, true])
                            .show(ui, |ui| {
                                ui.set_width(244.);
                                ui.spacing_mut().item_spacing.y = 2.;
                                let mut item = |g: &str, label: &str| {
                                    ui.add_sized(
                                        [237., 36.],
                                        egui::Button::new(
                                            R::new(format!("{g}   {label}")).size(14.),
                                        )
                                        .frame(false),
                                    )
                                    .clicked()
                                };
                                let mut done = true;
                                if item(
                                    ic::BOOKMARKS_SIMPLE,
                                    self.tr("Mi biblioteca", "My library"),
                                ) {
                                    self.open(Shelf)
                                } else if item(ic::PLANET, self.tr("Mi órbita", "My Orbit")) {
                                    if self.db.orbit().is_empty() {
                                        self.open(BringOrbit)
                                    } else {
                                        self.go(Orbit)
                                    }
                                } else if item(
                                    ic::GOOGLE_LOGO,
                                    self.tr("Entrar con Google", "Sign in with Google"),
                                ) {
                                    self.google_web()
                                } else if item(
                                    ic::ARROWS_CLOCKWISE,
                                    self.tr("Actualizaciones", "Updates"),
                                ) {
                                    self.open(Updates)
                                } else if item(
                                    ic::CLOUD_ARROW_DOWN,
                                    self.tr("Traer mi órbita", "Import my orbit"),
                                ) {
                                    self.open(BringOrbit)
                                } else if item(
                                    ic::HEADPHONES,
                                    self.tr("Audio y servicios", "Audio and services"),
                                ) {
                                    self.open_media(self.selected())
                                } else if item(ic::QUEUE, self.tr("A continuación", "Up next")) {
                                    self.open(Queue)
                                } else if item(
                                    ic::ARROWS_LEFT_RIGHT,
                                    self.tr("Comparar", "Compare"),
                                ) {
                                    let j = if self.picked > 0 {
                                        self.selected()
                                    } else {
                                        self.graph
                                            .get(1)
                                            .and_then(|v| v.track)
                                            .unwrap_or(self.center())
                                    };
                                    self.compare(self.center(), j);
                                } else if item(
                                    ic::SIDEBAR_SIMPLE,
                                    self.tr("Ficha musical", "Recording details"),
                                ) {
                                    self.inspect = !self.inspect
                                } else if item(ic::CHART_LINE_UP, "Spotify · Top 50") {
                                    self.open(Chart)
                                } else if item(ic::DOWNLOAD_SIMPLE, self.tr("Importar", "Import")) {
                                    self.open(Import)
                                } else if item(
                                    ic::SHARE,
                                    self.tr("Guardar y compartir", "Save and share"),
                                ) {
                                    self.open(Share)
                                } else if item(
                                    ic::BROADCAST,
                                    self.tr("Segunda pantalla", "Second screen"),
                                ) {
                                    self.open(Cast)
                                } else if item(ic::GEAR_SIX, self.tr("Ajustes", "Settings")) {
                                    self.open(Settings)
                                } else if matches!(self.view, Song(_))
                                    && item(
                                        ic::SHUFFLE,
                                        self.tr("Barajar afinidad", "Shuffle affinity"),
                                    )
                                {
                                    self.shuffle()
                                } else if !self.override_rows.is_empty()
                                    && item(
                                        ic::ARROW_COUNTER_CLOCKWISE,
                                        self.tr("Restaurar afinidad", "Restore affinity"),
                                    )
                                {
                                    self.override_rows.clear();
                                    self.rebuild()
                                } else {
                                    done = false;
                                }
                                if done {
                                    self.more = false;
                                }
                            });
                    });
            });
        if ctx.input(|i| {
            i.pointer.any_pressed()
                && i.pointer
                    .interact_pos()
                    .is_some_and(|p| p.y > 58. && !r.response.rect.contains(p))
        }) {
            self.more = false;
        }
    }

    pub(super) fn toolbar(&mut self, ctx: &egui::Context) {
        let r = ctx.screen_rect();
        let w = r.width();
        let compact = w < 1310. && !self.player_closed;
        let inset = if compact { 12. } else { (w * 0.024).min(54.) };
        let y = r.height() - 44.;
        let width = if w < 990. {
            134.
        } else if compact {
            148.
        } else {
            178.
        };
        let rotate = if compact { 42. } else { 105. };
        let left = width + 10. + rotate;
        let accent = if self.db.p.neon {
            NEON
        } else {
            C::from_rgb(255, 110, 132)
        };
        let hint = self.tr("Centrar mapa", "Center map");
        floating(
            ctx,
            "zoom",
            centered(inset + left / 2., y, left, 42.),
            |ui, rect| {
                let z = centered(rect.left() + width / 2., y, width, 42.);
                ui.painter().rect(
                    z,
                    15,
                    C::from_rgba_premultiplied(13, 13, 13, 13),
                    Stroke::new(1., STROKE),
                    egui::StrokeKind::Inside,
                );
                let step = width / 178.;
                let cell = |x: f32, s: f32| centered(rect.left() + x * step, y, s * step, 36.);
                if tool(
                    ui,
                    cell(22., 39.),
                    ic::MINUS,
                    self.tr("Alejar", "Zoom out"),
                    ICON,
                ) {
                    self.galaxy.zoom_by(0.82)
                }
                let reset = cell(66., 49.);
                draw_text(
                    ui,
                    reset,
                    &format!("{:.0}%", self.galaxy.zoom * 100.),
                    if compact { 12. } else { 14. },
                    ICON,
                );
                if target(ui, reset, self.tr("Restablecer zoom", "Reset zoom")).clicked() {
                    self.galaxy.zoom_by(1. / self.galaxy.zoom);
                }
                if tool(
                    ui,
                    cell(108., 34.),
                    ic::PLUS,
                    self.tr("Acercar", "Zoom in"),
                    ICON,
                ) {
                    self.galaxy.zoom_by(1.22)
                }
                ui.painter()
                    .rect_filled(cell(131., 1.).shrink2(vec2(0., 8.)), 0, STROKE);
                if tool(ui, cell(155., 40.), ic::CROSSHAIR, hint, ICON) {
                    self.galaxy.recenter();
                }
                if self.db.p.depth {
                    let rr = centered(rect.right() - rotate * 0.5, y, rotate, 42.);
                    let active = self.db.p.rotate;
                    let c = if active { accent } else { ICON };
                    capsule(
                        ui,
                        rr,
                        C::from_rgba_premultiplied(14, 14, 14, 14),
                        if active {
                            accent.gamma_multiply(0.68)
                        } else {
                            STROKE
                        },
                    );
                    if compact {
                        draw_text(ui, rr, ic::PLANET, 19., c)
                    } else {
                        pair(ui, rr, ic::PLANET, self.tr("Girar", "Rotate"), 14., c)
                    }
                    if target(
                        ui,
                        rr,
                        if active {
                            self.tr("Arrastrar para desplazar", "Drag to pan")
                        } else {
                            self.tr("Arrastrar para girar", "Drag to rotate")
                        },
                    )
                    .clicked()
                    {
                        self.db.p.rotate = !active;
                        self.dirty = true
                    }
                }
            },
        );
        let full = ctx.input(|i| i.viewport().fullscreen.unwrap_or(false));
        floating(
            ctx,
            "fullscreen",
            centered(w - inset - 21., y, 42., 42.),
            |ui, r| {
                ui.painter().rect(
                    r,
                    12,
                    C::from_rgba_premultiplied(22, 22, 22, 22),
                    Stroke::new(1., STROKE),
                    egui::StrokeKind::Inside,
                );
                if tool(
                    ui,
                    r,
                    if full {
                        ic::CORNERS_IN
                    } else {
                        ic::CORNERS_OUT
                    },
                    self.tr("Pantalla completa   F11", "Fullscreen   F11"),
                    ICON,
                ) {
                    ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(!full))
                }
            },
        );
        if self.panel.is_none() && ctx.input(|i| i.key_pressed(egui::Key::F11)) {
            ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(!full))
        }
        if self.is_orbit() || matches!(self.view, Tracks(_) | Top(_)) {
            let pages = self.group_count.div_ceil(24).max(1);
            let width = if pages > 1 { 126. } else { 42. };
            floating(
                ctx,
                "pages",
                centered(w - inset - 54. - width * 0.5, y, width, 42.),
                |ui, r| {
                    capsule(ui, r, GLASS, STROKE);
                    if tool(
                        ui,
                        centered(r.center().x, y, 42., 42.),
                        ic::LIST,
                        self.tr("Ver lista", "Show list"),
                        FG,
                    ) {
                        self.show_group(self.view)
                    }
                    if pages > 1 {
                        for (x, delta, ic, hint) in [
                            (
                                r.left() + 21.,
                                pages - 1,
                                ic::CARET_LEFT,
                                self.tr("Anterior", "Previous"),
                            ),
                            (
                                r.right() - 21.,
                                1,
                                ic::CARET_RIGHT,
                                self.tr("Siguiente", "Next"),
                            ),
                        ] {
                            if tool(ui, centered(x, y, 42., 42.), ic, hint, ICON) {
                                self.page = (self.page + delta) % pages;
                                self.rebuild()
                            }
                        }
                    }
                },
            );
        } else if let Some((a, b)) = self.best_pair() {
            let tiny = w < 1050. && !self.player_closed;
            let width = if tiny {
                42.
            } else if self.en {
                131.
            } else {
                151.
            };
            let distance = if compact { 52. } else { 62. };
            floating(
                ctx,
                "leader",
                centered(w - inset - distance - width * 0.5, y, width, 40.),
                |ui, r| {
                    capsule(
                        ui,
                        r,
                        C::from_rgba_premultiplied(37, 31, 19, 205),
                        C::from_rgba_premultiplied(56, 47, 29, 64),
                    );
                    let hint = format!("{} · {}", self.db.t[b].title, self.db.t[b].artist);
                    let button = target(ui, r, &hint);
                    let color = if button.hovered() { FG } else { GOLD };
                    if tiny {
                        draw_text(ui, r, ic::STAR, 18., color)
                    } else {
                        pair(
                            ui,
                            r,
                            ic::STAR,
                            self.tr("Mayor afinidad", "Best match"),
                            13.5,
                            color,
                        );
                    }
                    if button.clicked() {
                        self.compare(a, b);
                    }
                },
            );
        }
    }

    pub(super) fn central_actions(
        &mut self,
        ctx: &egui::Context,
        center: Pos2,
        badge: Option<Pos2>,
    ) {
        let screen = ctx.screen_rect();
        let k = if screen.width() < 1200. || screen.height() < 715. {
            0.82
        } else {
            1.
        };
        let main = matches!(self.view, Song(_));
        let i = self.center();
        let stat = self.db.stat(i);
        let linked = self.db.p.files.contains_key(&self.db.t[i].id);
        let accent = self.accent();
        let h = 37. * k;
        let source = if self.spotify {
            "Spotify"
        } else if linked {
            self.tr("Archivo", "File")
        } else {
            self.tr("Muestra", "Preview")
        };
        if main && self.db.t[i].rank > 0 && self.galaxy.zoom > 0.91 && self.galaxy.zoom < 1.09 {
            let label = format!(
                "#{} Global  ·  Spotify  ·  {}",
                self.db.t[i].rank, self.db.p.chart_date
            );
            let y = badge.map_or(0., |b| b.y);
            if y > 83. {
                floating(
                    ctx,
                    "top-chart",
                    centered(center.x, y, 260. * k, 34. * k),
                    |ui, r| {
                        capsule(ui, r, C::from_rgba_premultiplied(30, 29, 35, 210), STROKE);
                        pair(ui, r, ic::GLOBE, &label, 11.8 * k, ICON);
                        if target(ui, r, "Spotify · Top 50").clicked() {
                            self.open(Chart);
                        }
                    },
                );
            }
        }
        let width = if main { 357. } else { 183. };
        let bounds = Rect::from_center_size(center, vec2(width * k, h));
        if !screen.intersects(bounds)
            || center.y < 68.
            || (!self.player_closed && center.y > screen.bottom() - dock_size(ctx).y - 32.)
        {
            return;
        }
        floating(ctx, "song-actions", bounds, |ui, r| {
            let cell = |at: f32| centered(r.left() + at * k, r.center().y, h, h);
            let fill = C::from_rgba_premultiplied(26, 26, 26, 40);
            let playing = self.audio.current == Some(i) && !self.audio.paused;
            let btn = cell(18.5);
            capsule(ui, btn, accent, C::TRANSPARENT);
            let press = target(
                ui,
                btn,
                if playing {
                    self.tr("Pausa", "Pause")
                } else {
                    self.tr("Reproducir", "Play")
                },
            );
            let p = btn.center();
            let ink = if self.db.p.neon { BG } else { C::WHITE };
            if playing {
                for dx in [-3.2, 3.2] {
                    ui.painter().rect_filled(
                        Rect::from_center_size(p + vec2(dx, 0.) * k, vec2(4., 13.) * k),
                        1,
                        ink,
                    );
                }
            } else {
                ui.painter().add(egui::Shape::convex_polygon(
                    vec![
                        p + vec2(-4.5, -6.8) * k,
                        p + vec2(7., 0.) * k,
                        p + vec2(-4.5, 6.8) * k,
                    ],
                    ink,
                    Stroke::NONE,
                ));
            }
            if press.clicked() {
                if main || playing {
                    self.manual(i)
                } else {
                    self.ordered(self.db.group(self.view))
                }
            }
            if !main {
                let rr = centered(r.left() + 113. * k, r.center().y, 140. * k, h);
                capsule(ui, rr, fill, STROKE);
                pair(
                    ui,
                    rr,
                    ic::LIST,
                    self.tr("Ver lista", "Show list"),
                    13. * k,
                    FG,
                );
                if target(ui, rr, self.tr("Ver lista", "Show list")).clicked() {
                    self.show_group(self.view);
                }
                return;
            }
            let src = centered(r.left() + 94. * k, r.center().y, 104. * k, h);
            capsule(ui, src, fill, STROKE);
            pair(
                ui,
                src,
                if self.spotify {
                    ic::SPOTIFY_LOGO
                } else {
                    ic::MUSIC_NOTES
                },
                source,
                13. * k,
                FG,
            );
            if target(ui, src, self.tr("Fuente de audio", "Audio source")).clicked() {
                self.open_media(i);
            }
            let items = [
                (ic::CHAT_CENTERED_TEXT, self.tr("Letra", "Lyrics"), false),
                (
                    ic::INFINITY,
                    self.tr("Bucle de afinidad", "Affinity Loop"),
                    self.auto,
                ),
                (ic::VINYL_RECORD, self.tr("Ver álbum", "View album"), false),
                (
                    ic::SHARE,
                    self.tr("Compartir o guardar galaxia", "Share or save galaxy"),
                    false,
                ),
                (
                    ic::BOOKMARK_SIMPLE,
                    self.tr("Guardar canción", "Save song"),
                    stat.saved,
                ),
            ];
            for (n, (g, t, on)) in items.into_iter().enumerate() {
                let rect = cell(169.5 + 42. * n as f32);
                capsule(ui, rect, fill, STROKE);
                if tool(ui, rect, g, t, if on { PINK } else { FG }) {
                    match n {
                        0 => {
                            self.edit_track = i;
                            self.open(Lyrics);
                        }
                        1 => self.toggle_auto(),
                        2 => self.show_group(Album(i)),
                        3 => self.open(Share),
                        _ => self.toggle_mark(i, false),
                    }
                }
            }
        });
    }
}
