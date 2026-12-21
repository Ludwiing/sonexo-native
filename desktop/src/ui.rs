use super::*;
use egui::{
    pos2, vec2, Align2, Color32 as C, FontId, Frame, Rect, RichText as R, Sense, Stroke, Ui,
};
use egui_phosphor::regular as ic;

mod controls;
mod options;
mod personal;
mod profile;
mod song_tip;
mod transport;
mod tv_remote;

pub const AQUA: C = C::from_rgb(255, 43, 78);
pub const LILAC: C = C::from_rgb(255, 126, 150);
pub const GOLD: C = C::from_rgb(255, 212, 117);
pub const FG: C = C::from_rgb(247, 247, 250);
pub const SOFT: C = C::from_rgb(184, 184, 195);
pub const BG: C = C::from_rgb(5, 6, 10);
pub const SHEET: C = C::from_rgb(27, 27, 31);
const SURFACE: C = C::from_rgb(41, 41, 48);
const LINE: C = C::from_rgb(55, 55, 63);
const PINK: C = C::from_rgb(255, 98, 122);

pub fn icon() -> egui::IconData {
    let img = image::load_from_memory(include_bytes!("../assets/sonexo-header.png"))
        .unwrap()
        .into_rgba8();
    egui::IconData {
        width: img.width(),
        height: img.height(),
        rgba: img.into_raw(),
    }
}

pub(super) fn round_art(painter: &egui::Painter, rect: Rect, texture: Option<egui::TextureId>) {
    let radius = rect.width().min(rect.height()) * 0.5;
    if let Some(id) = texture {
        painter.add(egui::Shape::from(
            egui::epaint::RectShape::filled(rect, radius, C::WHITE)
                .with_texture(id, Rect::from_min_max(pos2(0., 0.), pos2(1., 1.))),
        ));
    } else {
        painter.circle_filled(rect.center(), radius, SURFACE);
        painter.text(
            rect.center(),
            Align2::CENTER_CENTER,
            ic::MUSIC_NOTES,
            FontId::proportional(radius),
            SOFT,
        );
    }
}
pub fn install(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    fonts.font_data.insert(
        "Sans".into(),
        egui::FontData::from_static(include_bytes!("../assets/OpenSans-Regular.ttf")).into(),
    );
    fonts.font_data.insert(
        "Headline".into(),
        egui::FontData::from_static(include_bytes!("../assets/OpenSans-Bold.ttf")).into(),
    );
    fonts
        .families
        .get_mut(&egui::FontFamily::Proportional)
        .unwrap()
        .insert(0, "Sans".into());
    egui_phosphor::add_to_fonts(&mut fonts, egui_phosphor::Variant::Regular);
    fonts.families.insert(
        egui::FontFamily::Name("headline".into()),
        vec![
            "Headline".into(),
            "phosphor".into(),
            "Sans".into(),
            "NotoEmoji-Regular".into(),
        ],
    );
    ctx.set_fonts(fonts);
    ctx.style_mut(|s| {
        s.visuals = egui::Visuals::dark();
        let v = &mut s.visuals;
        v.panel_fill = BG;
        v.window_fill = SHEET;
        v.window_stroke = Stroke::new(1.0_f32, LINE);
        v.window_corner_radius = 16.into();
        v.extreme_bg_color = BG;
        v.faint_bg_color = SURFACE;
        v.widgets.noninteractive.bg_stroke = Stroke::new(1.0_f32, LINE);
        v.widgets.noninteractive.fg_stroke.color = FG;
        v.widgets.inactive.weak_bg_fill = SURFACE;
        v.widgets.inactive.bg_fill = SURFACE;
        v.widgets.inactive.fg_stroke.color = FG;
        v.widgets.hovered.weak_bg_fill = C::from_rgb(57, 57, 66);
        v.widgets.hovered.bg_stroke = Stroke::new(1.0_f32, LILAC);
        v.widgets.active.bg_fill = AQUA;
        v.widgets.active.fg_stroke.color = AQUA;
        v.hyperlink_color = AQUA;
        v.selection.bg_fill = C::from_rgb(110, 32, 52);
        v.selection.stroke.color = AQUA;
        s.spacing.item_spacing = vec2(7., 8.);
        s.spacing.button_padding = vec2(10., 7.);
        s.spacing.interact_size.y = 30.;
        s.spacing.slider_width = 150.;
        s.text_styles
            .insert(egui::TextStyle::Body, FontId::proportional(14.));
        s.text_styles
            .insert(egui::TextStyle::Button, FontId::proportional(14.));
        s.text_styles.insert(egui::TextStyle::Heading, bold(21.));
    })
}
pub(super) fn bold(size: f32) -> FontId {
    FontId::new(size, egui::FontFamily::Name("headline".into()))
}
pub fn section(ui: &mut Ui, text: &str) {
    ui.add_space(6.);
    ui.label(
        R::new(text.to_uppercase())
            .font(bold(11.))
            .extra_letter_spacing(1.2)
            .color(SOFT),
    );
}
pub fn muted(ui: &mut Ui, text: impl AsRef<str>) {
    ui.label(R::new(text.as_ref()).size(13.).color(SOFT));
}
pub fn action(ui: &mut Ui, icon: &str, text: &str, primary: bool) -> bool {
    let s = if icon.is_empty() {
        text.into()
    } else {
        format!("{icon}  {text}")
    };
    // Same shapes as the web's .chip and .primary: pill-shaped, a raised
    // dark fill with a thin outline, or the accent fill with bold text.
    let fill = ui.visuals().widgets.active.bg_fill;
    let ink = if primary {
        // White on the red accent like the web; dark on a light Neon fill.
        let [r, g, b, _] = fill.to_array();
        if 0.299 * r as f32 + 0.587 * g as f32 + 0.114 * b as f32 > 160. {
            BG
        } else {
            C::WHITE
        }
    } else {
        CHIP_INK
    };
    let mut label = R::new(s).size(14.).color(ink);
    if primary {
        label = label.strong();
    }
    let btn = egui::Button::new(label)
        .corner_radius(20)
        .min_size(vec2(0., 36.))
        .fill(if primary { fill } else { CHIP })
        .stroke(if primary {
            Stroke::NONE
        } else {
            Stroke::new(1.0_f32, CHIP_LINE)
        });
    let response = ui.add(btn);
    if response.hovered() && !primary {
        ui.painter()
            .rect_filled(response.rect, 20, C::from_white_alpha(6));
    }
    response.clicked()
}

/// The web's .chip colors.
pub const CHIP: C = C::from_rgb(32, 31, 34);
pub const CHIP_LINE: C = C::from_rgb(50, 51, 57);
pub const CHIP_INK: C = C::from_rgb(226, 226, 231);
/// Tint links, emphasis, primary buttons and selections of one panel with
/// the theme accent, so the Neon theme reaches My profile as well.
pub fn themed(ui: &mut Ui, accent: C) {
    if accent == AQUA {
        return;
    }
    let v = ui.visuals_mut();
    v.hyperlink_color = accent;
    v.widgets.active.bg_fill = accent;
    v.widgets.active.fg_stroke.color = accent;
    v.widgets.hovered.bg_stroke = Stroke::new(1.0_f32, accent);
    v.selection.stroke.color = accent;
    v.selection.bg_fill = accent.gamma_multiply(0.3);
}
pub fn glyph(ui: &mut Ui, g: &str, name: &str, active: bool) -> bool {
    glyph_color(ui, g, name, if active { AQUA } else { SOFT }, active)
}
pub fn glyph_color(ui: &mut Ui, g: &str, name: &str, color: C, on: bool) -> bool {
    let (r, response) = ui.allocate_exact_size(vec2(30., 32.), Sense::click());
    let hot = response.hovered() || response.has_focus();
    if hot || on {
        ui.painter().rect_filled(
            r,
            8,
            if on {
                color.gamma_multiply(0.13)
            } else {
                SURFACE
            },
        );
    }
    ui.painter().text(
        r.center(),
        Align2::CENTER_CENTER,
        g,
        FontId::proportional(20.),
        if hot { FG } else { color },
    );
    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(name)
        .clicked()
}
pub fn clock(s: f32) -> String {
    let t = s as u32;
    format!("{}:{:02}", t / 60, t % 60)
}
pub fn short(s: &str, n: usize) -> String {
    if s.chars().count() > n {
        format!(
            "{}…",
            s.chars().take(n.saturating_sub(1)).collect::<String>()
        )
    } else {
        s.into()
    }
}
impl Sonexo {
    pub(super) fn draw_track(&mut self, ui: &mut Ui, i: usize, size: f32) {
        let texture = self.art(i);
        let t = &self.db.t[i];
        let n = Node {
            title: t.title.clone(),
            release: t.album.clone(),
            subtitle: t.artist.clone(),
            texture,
            ..Default::default()
        };
        let (rect, _) = ui.allocate_exact_size(vec2(size, size), Sense::hover());
        galaxy::cover(ui.painter(), rect, &n)
    }
    pub(super) fn mode(&self) -> usize {
        match self.view {
            Album(_) | Tracks(_) => 1,
            Artist(_) | Top(_) => 2,
            Genre(_) => 3,
            _ => 0,
        }
    }
    fn inspector(&mut self, ctx: &egui::Context) {
        if !self.inspect {
            return;
        }
        let width = (ctx.screen_rect().width() * 0.225).clamp(282., 338.);
        let frame = Frame::new()
            .fill(SHEET)
            .stroke(Stroke::new(1.0_f32, LINE))
            .inner_margin(17)
            .corner_radius(20);
        egui::Area::new("info".into())
            .movable(false)
            .order(egui::Order::Middle)
            .anchor(Align2::RIGHT_TOP, vec2(-16., 66.))
            .show(ctx, |ui| {
                frame.show(ui, |ui| {
                    ui.set_width(width);
                    egui::ScrollArea::vertical()
                        .auto_shrink([false, true])
                        .max_height((ctx.screen_rect().height() - 176.).max(250.))
                        .show(ui, |ui| self.inspector_inner(ui));
                });
            });
    }
    fn inspector_inner(&mut self, ui: &mut Ui) {
        let initial_view = self.view;
        let vertex = self.graph[self.picked].clone();
        let view = vertex.view;
        let (title, subtitle) = vertex.text(&self.db, self.en);
        let i = self.selected();
        let t = self.db.t[i].clone();
        ui.horizontal(|ui| {
            let h = if self.picked != 0 {
                self.tr("Selección", "Selection")
            } else {
                self.tr("En el centro", "In focus")
            };
            ui.label(
                R::new(h.to_uppercase())
                    .color(AQUA)
                    .font(bold(11.))
                    .extra_letter_spacing(1.6),
            );
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if glyph(ui, ic::X, self.tr("Cerrar", "Close"), false) {
                    if self.picked > 0 {
                        self.picked = 0
                    } else {
                        self.inspect = false
                    }
                }
                if vertex.track.is_some()
                    && glyph(
                        ui,
                        ic::DOTS_THREE,
                        self.tr("Ficha completa", "Full details"),
                        false,
                    )
                {
                    self.open(Details)
                }
            });
        });
        if matches!(view, Orbit | DemoOrbit | Playlist(_))
            || matches!(view,Snapshot(k) if self.db.p.maps[k].orbit)
        {
            ui.heading(title);
            let rows = self.db.group(view);
            if rows.is_empty() {
                muted(ui,self.tr("Marca canciones con el corazón o el marcador para crear tu órbita. También aparecen tras 21 reproducciones.","Like or bookmark songs to build your orbit. A song also appears after 21 plays."));
                if action(
                    ui,
                    ic::MAGNIFYING_GLASS,
                    self.tr("Buscar canciones", "Find songs"),
                    true,
                ) {
                    self.new_search(0, None)
                }
                return;
            }
            muted(
                ui,
                format!("{} {}", rows.len(), self.tr("canciones", "songs")),
            );
            if action(ui, ic::LIST, self.tr("Abrir lista", "Open list"), true) {
                self.show_group(view)
            }
            if action(
                ui,
                ic::PLAY,
                self.tr("Ruta de afinidad", "Affinity path"),
                false,
            ) {
                let order = self.db.path(&rows, true, &mut self.rng);
                self.ordered(order)
            }
        } else if let Genre(g) = view {
            ui.heading(title);
            muted(ui, subtitle);
            if action(
                ui,
                ic::LIST,
                self.tr("Explorar canciones", "Explore songs"),
                true,
            ) {
                self.show_group(view)
            }
            if action(
                ui,
                ic::SHUFFLE,
                self.tr("Sorpréndeme", "Surprise me"),
                false,
            ) {
                let options: Vec<_> = (0..self.db.genres.len())
                    .filter(|&k| k != g && !self.db.in_genre(k).is_empty())
                    .collect();
                if !options.is_empty() {
                    let g = options[(random(&mut self.rng) * options.len() as f64) as usize];
                    self.go(Genre(g));
                    return;
                }
            }
            section(ui, self.tr("Estilos conectados", "Connected styles"));
            let links = self.db.genres[g].links(&self.db.genres);
            for (j, _) in links {
                let genre = &self.db.genres[j];
                if ui
                    .selectable_label(false, if self.en { &genre.en } else { &genre.name })
                    .clicked()
                {
                    self.go(Genre(j));
                    return;
                }
            }
            return;
        } else {
            ui.horizontal(|ui| {
                self.draw_track(ui, i, 64.);
                ui.vertical(|ui| {
                    ui.set_max_width(ui.available_width() - 1.);
                    ui.spacing_mut().item_spacing.y = 2.;
                    ui.add(
                        egui::Label::new(R::new(&title).font(bold(17.)))
                            .wrap()
                            .selectable(false),
                    );
                    ui.add(egui::Label::new(R::new(&subtitle).color(SOFT).size(13.)).truncate());
                });
            });
            let mut metadata = vec![];
            if t.year > 0 {
                metadata.push(t.year.to_string())
            }
            if t.bpm > 0. {
                metadata.push(format!("{:.0} BPM", t.bpm))
            }
            if t.duration > 0 {
                metadata.push(clock(t.duration as f32))
            }
            if !metadata.is_empty() {
                muted(ui, metadata.join("    ·    "))
            }
            if t.rank > 0
                && ui
                    .link(format!(
                        "Spotify Global   #{}   ·   {}",
                        t.rank, self.db.p.chart_date
                    ))
                    .clicked()
            {
                self.open(Chart)
            }
            ui.horizontal(|ui| {
                let playing = self.audio.current == Some(i) && !self.audio.paused;
                if action(
                    ui,
                    if playing { ic::PAUSE } else { ic::PLAY },
                    if playing {
                        self.tr("Pausa", "Pause")
                    } else {
                        self.tr("Escuchar", "Play")
                    },
                    true,
                ) {
                    self.play_planet(self.picked);
                }
                let a = self.db.stat(i);
                if glyph_color(
                    ui,
                    ic::HEART,
                    self.tr("Me gusta", "Like"),
                    if a.liked { PINK } else { SOFT },
                    a.liked,
                ) {
                    self.toggle_mark(i, true)
                }
                if glyph(
                    ui,
                    ic::BOOKMARK_SIMPLE,
                    self.tr("Guardar canción", "Save song"),
                    a.saved,
                ) {
                    self.toggle_mark(i, false)
                }
                if glyph(
                    ui,
                    ic::LIST_PLUS,
                    self.tr("Reproducir después", "Play next"),
                    false,
                ) {
                    self.enqueue(i)
                }
            });
            if self.view != initial_view {
                return;
            }
            if self.picked > 0
                && action(
                    ui,
                    ic::CROSSHAIR,
                    self.tr("Explorar desde aquí", "Explore from here"),
                    false,
                )
            {
                self.go(view);
                return;
            }
            ui.horizontal_wrapped(|ui| {
                match view {
                    Artist(_) | Top(_) => {
                        if action(ui, ic::CHART_LINE_UP, "Top 10", false) {
                            self.go(Top(i));
                            self.show_group(Top(i))
                        }
                    }
                    Album(_) | Tracks(_) => {
                        if action(ui, ic::LIST, self.tr("Ver disco", "Tracklist"), false) {
                            self.show_group(Album(i))
                        }
                    }
                    _ => {
                        if action(ui, ic::DISC, self.tr("Álbum", "Album"), false) {
                            self.show_group(Album(i))
                        }
                    }
                }
                if action(ui, ic::HEADPHONES, "Audio", false) {
                    self.open_media(i)
                }
            });
            if self.picked > 0 {
                let j = self.graph[vertex.parent].track.unwrap_or(self.center());
                let comparison = self.db.measure(self.view, j, i);
                if comparison.mass > 0 {
                    section(ui, self.tr("Conexión", "Connection"));
                    ui.label(
                        R::new(format!(
                            "{}   ·   {}",
                            comparison.label(self.en),
                            short(&self.db.t[j].title, 22)
                        ))
                        .color(AQUA),
                    );
                    if !comparison.shared.is_empty() {
                        muted(
                            ui,
                            comparison
                                .shared
                                .iter()
                                .take(5)
                                .map(|s| catalog::term(s, self.en))
                                .collect::<Vec<_>>()
                                .join("  ·  "),
                        )
                    }
                    if self.center() != j {
                        let c = self.db.measure(self.view, self.center(), i);
                        muted(
                            ui,
                            format!(
                                "{}   ·   {}",
                                c.label(self.en),
                                self.tr("respecto al centro", "with center")
                            ),
                        )
                    }
                    if action(
                        ui,
                        ic::ARROWS_LEFT_RIGHT,
                        self.tr("Ver comparación", "Compare"),
                        false,
                    ) {
                        self.compare(j, i)
                    }
                }
            }
        }
        ui.add_space(4.);
        ui.separator();
        let mut links: Vec<_> = self
            .graph
            .iter()
            .enumerate()
            .skip(1)
            .filter(|(_, v)| v.parent == 0)
            .map(|(k, v)| (k, v.clone()))
            .collect();
        if links.is_empty() {
            muted(
                ui,
                self.tr(
                    "No hay conexiones con estos datos y filtros.",
                    "No matches with these filters and data.",
                ),
            );
            return;
        }
        section(
            ui,
            if self.is_orbit() {
                self.tr("Planetas", "Planets")
            } else {
                self.tr("Conexiones", "Connections")
            },
        );
        for (k, v) in links.drain(..) {
            let Some(j) = v.track else { continue };
            let (a, b) = v.text(&self.db, self.en);
            let (r, res) = ui.allocate_exact_size(vec2(ui.available_width(), 46.), Sense::click());
            let p = ui.painter();
            if res.hovered() || self.picked == k {
                p.rect_filled(r, 9, SURFACE);
            }
            let art = Node {
                title: a.clone(),
                release: self.db.t[j].album.clone(),
                subtitle: b.clone(),
                texture: self.art(j),
                ..Default::default()
            };
            galaxy::cover(
                p,
                Rect::from_center_size(r.left_center() + vec2(20., 0.), vec2(36., 36.)),
                &art,
            );
            let col = if v.gold { GOLD } else { SOFT };
            let n = ((r.width() - 104.) / 7.) as usize;
            let text = p.with_clip_rect(Rect::from_min_max(r.min, r.max - vec2(55., 0.)));
            text.text(
                r.left_center() + vec2(49., -9.),
                Align2::LEFT_CENTER,
                short(&a, n),
                FontId::proportional(13.5),
                FG,
            );
            text.text(
                r.left_center() + vec2(49., 10.),
                Align2::LEFT_CENTER,
                short(&b, n + 3),
                FontId::proportional(12.),
                SOFT,
            );
            if let Some(s) = v.score {
                p.text(
                    r.right_center() - vec2(3., 0.),
                    Align2::RIGHT_CENTER,
                    format!("{}{s:.0}%", if v.gold { "★ " } else { "" }),
                    FontId::proportional(13.),
                    col,
                );
            }
            if res
                .on_hover_cursor(egui::CursorIcon::PointingHand)
                .on_hover_text(format!("{a} · {b}"))
                .clicked()
            {
                self.pick_planet(k)
            }
        }
    }
    fn reveal_layers(&mut self) {
        if self.layers.is_some() {
            return;
        }
        let mut zoom = self.galaxy.zoom.min(self.galaxy.shown_zoom());
        if self.mirror {
            zoom = zoom.min(self.second.zoom);
        }
        let extra = match self.view {
            Song(_) if zoom < 0.72 => self.db.song_depth(&self.graph),
            Orbit | DemoOrbit | Snapshot(_)
                if zoom < 0.91 && (self.view != Orbit || self.orbit_mode == 0) =>
            {
                self.db.discovery(self.view, &self.graph)
            }
            _ => return,
        };
        let base = self.graph.len();
        let mut layers = Vec::with_capacity(extra.len());
        for (node, layer) in extra {
            self.graph.push(node);
            layers.push(layer);
        }
        self.layers = Some((base, layers));
    }
    fn scene(&mut self, ctx: &egui::Context) {
        self.reveal_layers();
        // A small catalog can run out of comparable songs before N13.
        // Keep the zoom readout and both cameras on the last available ring.
        if let (Song(_), Some((_, layers))) = (self.view, &self.layers) {
            let min = layers
                .iter()
                .max()
                .map_or(0.16, |&depth| 0.73_f32.powi(i32::from(depth)));
            self.galaxy.zoom = self.galaxy.zoom.max(min);
            self.second.zoom = self.second.zoom.max(min);
        }
        let map_covers = self.map_covers();
        let orbit = self.is_orbit() || matches!(self.view, Tracks(_) | Top(_));
        let empty_orbit = self.view == Orbit && self.group_count == 0;
        let mut nodes = Vec::new();
        for k in 0..self.graph.len() {
            let v = &self.graph[k];
            let (title, mut subtitle) = v.text(&self.db, self.en);
            if k == 0 && empty_orbit {
                subtitle.clear();
            }
            if k == 0 {
                if let Song(i) = v.view {
                    let bpm = self.db.t[i].bpm;
                    if bpm > 0. {
                        subtitle.push_str(&format!(" · {bpm:.0} BPM"));
                    }
                }
            }
            let layer = self
                .layers
                .as_ref()
                .and_then(|(base, layers)| layers.get(k.checked_sub(*base)?))
                .copied()
                .unwrap_or_default();
            let mut node = Node {
                layer,
                liked: orbit && v.track.is_some_and(|i| self.db.stat(i).liked),
                track_id: v.track,
                title,
                release: v
                    .track
                    .map(|i| self.db.t[i].album.clone())
                    .unwrap_or_default(),
                subtitle,
                score: v.score.map(|s| s as f32),
                gold: v.gold,
                parent: v.parent,
                queued: v.track.is_some()
                    && self.successor == v.track
                    && (orbit
                        || ((self.auto || self.audio.embedded())
                            && v.parent == 0
                            && matches!(self.view, Song(_)))),
                quick_action: matches!(v.view, Song(_)) && !orbit,
                // Songs mode ranks by personal score; its radii follow the score.
                weight: match v.track {
                    Some(i)
                        if k > 0 && v.parent == 0 && self.view == Orbit && self.orbit_mode == 0 =>
                    {
                        self.db.stat(i).score() as f32
                    }
                    _ => 0.,
                },
                texture: None,
            };
            if let Some(i) = v.track {
                node.texture = if map_covers[k] {
                    self.art(i)
                } else {
                    self.textures.get(&self.db.t[i].cover).map(|t| t.id())
                }
            }
            nodes.push(node)
        }
        let visual_time = self.audio.visual_position();
        let progress = self
            .audio
            .current
            .filter(|&i| {
                self.graph[0].track == Some(i)
                    && !self.audio.is_spotify()
                    && self.audio.duration > 0.
            })
            .map(|_| visual_time / self.audio.duration);
        // Keep the final merged image during any gap before the next
        // audio stream confirms Started. Never fly to a loading preview.
        let waiting = (self.auto || self.audio.embedded())
            && self.candidate.is_some()
            && self.candidate == self.successor
            && self.now.is_some()
            && self.now == self.graph[0].track
            && self.galaxy.playing_id == self.now
            && self.galaxy.playing_duration > 0.;
        let hold = self.audio.embedded()
            && self.audio.loading
            && self.now.is_some()
            && self.galaxy.playing_id == self.now;
        let playing = if waiting || hold {
            self.now
        } else {
            self.audio.current.filter(|_| !self.audio.loading)
        };
        let index = playing.and_then(|i| self.graph.iter().position(|v| v.track == Some(i)));
        // Between songs the merge stays as it ended: complete once the song
        // is over, as on sonexo.app, while the queued video loads.
        let (time, duration) = if waiting || (hold && self.song_ended) {
            (self.galaxy.playing_duration, self.galaxy.playing_duration)
        } else if hold {
            (self.galaxy.playing_elapsed, self.galaxy.playing_duration)
        } else {
            (visual_time, self.audio.duration)
        };
        let visit = self.visiting_map();
        for scene in [&mut self.galaxy, &mut self.second] {
            scene.visit(visit);
            scene.playing_id = playing;
            scene.playing = index;
            scene.playing_elapsed = time;
            scene.playing_duration = duration;
        }
        self.galaxy.three_d = self.db.p.depth;
        self.galaxy.neon = self.db.p.neon;
        self.galaxy.en = self.en;
        self.galaxy.round = self.db.p.round_covers;
        self.galaxy.rotate = self.db.p.rotate;
        self.galaxy.reduced = self.db.p.reduced;
        self.galaxy.input_blocked = self.panel.is_some();
        self.galaxy.embedded_visible = self.audio.embedded()
            && !self.player_closed
            && (self.panel.is_none() || self.panel == Some(Lyrics))
            && !ctx.input(|i| i.viewport().minimized.unwrap_or(false));
        self.galaxy.duration = duration;
        self.galaxy.bpm = self.db.t[self.center()].bpm as f32;
        self.galaxy.player_height = if self.player_closed {
            0.
        } else {
            self.dock_size(ctx).y
        };
        if empty_orbit {
            // Leave room for the invitation above the player. The sky still fills
            // the viewport and the Sun remains centred in its available region.
            self.galaxy.player_height += personal::INVITE_SPACE;
        }
        let tv = self.panel.is_none()
            && !self.player_closed
            && ctx.input(|i| i.viewport().fullscreen.unwrap_or(false));
        let arrow = tv_remote::arrow(ctx);
        let hit = egui::CentralPanel::default()
            .frame(Frame::NONE)
            .show(ctx, |ui| {
                let event = self
                    .galaxy
                    .show(ui, &nodes, orbit, progress, self.audio.paused);
                if let Some((index, r)) = event.hover_action {
                    if let Some(i) = self.graph[index].track {
                        let p = ui.painter();
                        let c = r.center();
                        if index == 0 {
                            p.circle(
                                c,
                                r.width() / 2.,
                                C::from_rgba_premultiplied(15, 15, 23, 224),
                                Stroke::new(1.0_f32, C::from_gray(100)),
                            );
                            p.text(
                                c,
                                Align2::CENTER_CENTER,
                                ic::HEART,
                                FontId::proportional(r.width() * 0.55),
                                if self.db.stat(i).liked { PINK } else { FG },
                            );
                        } else {
                            p.circle_filled(c, 16., AQUA);
                            if self.audio.current == Some(i) && !self.audio.paused {
                                p.text(
                                    c,
                                    Align2::CENTER_CENTER,
                                    ic::PAUSE,
                                    FontId::proportional(17.),
                                    C::WHITE,
                                );
                            } else {
                                p.add(egui::Shape::convex_polygon(
                                    vec![c + vec2(-4., -6.), c + vec2(6., 0.), c + vec2(-4., 6.)],
                                    C::WHITE,
                                    Stroke::NONE,
                                ));
                            }
                        }
                    }
                }
                event
            })
            .inner;
        if tv {
            tv_remote::edge(ctx, arrow, hit.hovered);
        }
        if let Some(center) = hit.action_center.filter(|_| self.panel.is_none()) {
            self.central_actions(ctx, center, hit.badge_center);
        }
        if self.mirror {
            let initial_view = self.view;
            self.second.orbit_speed = self.galaxy.orbit_speed;
            self.second.orbit_paused = self.galaxy.orbit_paused;
            self.second.neon = self.db.p.neon;
            self.second.round = self.db.p.round_covers;
            self.second.three_d = self.db.p.depth;
            self.second.reduced = self.db.p.reduced;
            ctx.show_viewport_immediate(
                egui::ViewportId::from_hash_of("mirror"),
                egui::ViewportBuilder::default()
                    .with_title("Sonexo · TV")
                    .with_inner_size([1100., 720.]),
                |ctx, _| self.mirror_screen(ctx, &nodes, orbit, progress),
            );
            if self.view != initial_view {
                return; // The main window's hit indices belong to the old graph.
            }
        }
        if self.branch_tip(ctx, hit.song_tip) || self.panel.is_some() {
            return;
        }
        if let Some(k) = hit.pressed_action {
            if let Some(i) = self.graph[k].track {
                if k == 0 {
                    self.toggle_mark(i, true)
                } else {
                    self.play_planet(k);
                    return;
                }
            }
        }
        if let Some(k) = hit.enqueue {
            if let Some(i) = self.graph[k].track {
                self.enqueue(i)
            }
        }
        if let Some(k) = hit.secondary {
            self.picked = k;
            if self.graph[k].track.is_some() {
                self.open(Details)
            } else {
                self.show_group(self.graph[k].view)
            }
        } else if let Some(k) = hit.double_clicked.or(hit.clicked) {
            let v = self.graph[k].view;
            if k == 0 {
                self.picked = 0;
                self.galaxy.recenter();
                match v {
                    Album(i) if hit.double_clicked.is_some() => self.go(Tracks(i)),
                    Song(_) => self.open(Details),
                    _ if orbit => self.inspect = false,
                    _ => self.show_group(v),
                }
            } else if self.visiting_map().is_some() {
                self.pick_planet(k);
                self.inspect = hit.double_clicked.is_none();
                if !self.inspect {
                    if let Some(i) = self.graph[k].track {
                        self.manual(i);
                    }
                }
            } else if orbit && self.picked != k {
                self.picked = k;
                self.inspect = true
            } else {
                self.go(v)
            }
        }
        if self.galaxy.zoom < 0.77 && !self.db.p.saver {
            if let Song(i) = self.view {
                self.expand(self.view, i, false)
            }
        }
    }
    pub(super) fn render(&mut self, ctx: &egui::Context) {
        if self.update_tick(ctx) {
            return;
        }
        self.tick(ctx);
        self.en = if self.db.p.language == 0 {
            self.os_en
        } else {
            self.db.p.language == 2
        };
        if ctx.input(|i| i.key_pressed(egui::Key::Escape)) {
            if self.panel.is_some() {
                self.back()
            } else if self.inspect {
                self.inspect = false;
                self.picked = 0
            } else if ctx.input(|i| i.viewport().fullscreen.unwrap_or(false)) {
                ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(false))
            } else if self.picked > 0 {
                self.picked = 0
            } else {
                self.travel(false)
            }
        }
        if self.panel.is_none()
            && !ctx.wants_keyboard_input()
            && ctx.input_mut(|i| i.consume_key(egui::Modifiers::NONE, egui::Key::Slash))
        {
            self.new_search(self.mode(), None)
        }
        // Space plays and pauses on the map and while the lyrics are open.
        if (self.panel.is_none() || self.panel == Some(Lyrics))
            && !ctx.wants_keyboard_input()
            && ctx.input_mut(|i| i.consume_key(egui::Modifiers::NONE, egui::Key::Space))
        {
            self.manual(self.current())
        }
        self.scene(ctx);
        if self.panel != Some(Search) {
            self.header(ctx);
        }
        let video = self.player(ctx);
        self.toolbar(ctx);
        self.inspector(ctx);
        // A native child is always on top of the GL canvas. Give dialogs
        // priority, including on the frame when the user opens one.
        // The lyrics leave the player uncovered, so the video keeps playing.
        let uncovered = self.panel.is_none() || self.panel == Some(Lyrics);
        if let Some(rect) = video.filter(|_| uncovered && self.audio.embedded()) {
            self.audio.show_video(ctx, rect);
        }
        self.dialog(ctx);
        if self.panel.is_none() && ctx.input(|i| i.viewport().fullscreen.unwrap_or(false)) {
            tv_remote::focus_ring(ctx);
        }
        self.update_banner(ctx);
        if let Some((s, t)) = &self.toast {
            if t.elapsed() < Duration::from_secs(5) {
                egui::Area::new("note".into())
                    .order(egui::Order::Tooltip)
                    .anchor(
                        Align2::CENTER_BOTTOM,
                        vec2(
                            0.,
                            if self.player_closed {
                                -75.
                            } else {
                                -self.dock_size(ctx).y - 28.
                            },
                        ),
                    )
                    .show(ctx, |ui| {
                        Frame::new()
                            .fill(SURFACE)
                            .stroke(Stroke::new(1.0_f32, LINE))
                            .corner_radius(12)
                            .inner_margin(14)
                            .show(ui, |ui| {
                                ui.set_max_width(500.);
                                ui.label(R::new(s).color(FG));
                            });
                    });
            }
        }
    }
}

#[cfg(all(
    test,
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
mod planet_tests;
