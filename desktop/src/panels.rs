use super::*;
use egui::{RichText as R, Ui};
use egui_phosphor::regular as ic;
use ui::{action, glyph, muted, section, short, AQUA, LILAC, SOFT};
mod guide;
mod media;
mod scoring;
mod search;
mod sharing;
impl Sonexo {
    pub(super) fn dialog(&mut self, ctx: &egui::Context) {
        let Some(p) = self.panel else { return };
        let title = match p {
            Search => return self.search_dialog(ctx),
            Options => self.tr("Más opciones", "More options"),
            Shelf => self.tr("Mi biblioteca", "My library"),
            Compare => self.tr("Comparar", "Compare"),
            Affinity if self.is_orbit() => self.tr("Ajustar afinidad", "Adjust affinity"),
            Affinity => self.tr("Conexiones", "Connections"),
            Settings => self.tr("Ajustes", "Settings"),
            GitHub => self.tr("Biblioteca en GitHub", "GitHub library"),
            WebProfile => self.tr("Mi perfil", "My profile"),
            GoogleSetup => self.tr("Google en este equipo", "Google on this device"),
            OrbitLink => self.tr("Órbita de sonexo.app", "Sonexo.app orbit"),
            Updates => self.tr("Actualizaciones", "Updates"),
            Queue => self.tr("A continuación", "Up next"),
            Lyrics => self.tr("Letra", "Lyrics"),
            Share => self.tr("Guardar y compartir", "Save and share"),
            BringOrbit => self.tr("Traer mi órbita de Sonexo", "Bring my orbit from Sonexo"),
            Import => self.tr("Importar", "Import"),
            Details => self.tr("Ficha musical", "Recording details"),
            Collection => self.tr("Repertorio", "Tracklist"),
            Media => self.tr("Audio y servicios", "Audio and services"),
            Cast => self.tr("Segunda pantalla", "Second screen"),
            Chart => "Spotify · Top 50",
            Edit => self.tr("Acordes y estructura", "Chords and structure"),
            Help => self.tr("Guía de Sonexo", "Sonexo guide"),
        };
        // All measurements use logical points. A cached egui area can be tiny
        // after Back or after an initially empty list, so recompute the actual
        // scroll viewport from the window every frame, including after resize.
        let screen = ctx.screen_rect().size();
        let padding = if screen.y < 560. { 16 } else { 22 };
        let drawer = matches!(p, Options | Affinity);
        let width = if drawer {
            screen.x.min(440.) - 2. * padding as f32 - 2.
        } else {
            (screen.x * 0.70)
                .clamp(540., 700.)
                .min((screen.x - 2. * padding as f32 - 36.).max(160.))
        };
        let limit = match p {
            WebProfile => 700.,
            GitHub => 480.,
            GoogleSetup => 310.,
            OrbitLink => 420.,
            Edit | Updates | BringOrbit | Import => 500.,
            _ => 700.,
        };
        let body = if drawer {
            (screen.y - 2. * padding as f32 - 62.).max(80.)
        } else {
            (screen.y - 2. * padding as f32 - 96.).clamp(80., limit)
        };
        // The lyrics sit above the YouTube player, which keeps playing and
        // stays visible: YouTube pauses a covered player.
        let beside_video = p == Lyrics && self.audio.embedded() && !self.player_closed;
        let top = 64.;
        let body = if beside_video {
            (screen.y - self.dock_size(ctx).y - 30. - top - 2. * padding as f32 - 70.).max(120.)
        } else {
            body
        };
        let id = egui::Id::new(("pane", p as u8));
        let area = egui::Modal::default_area(id).default_size(egui::vec2(
            width + 2. * padding as f32,
            body + 2. * padding as f32 + 55.,
        ));
        let area = if drawer {
            egui::Modal::default_area(id)
                .anchor(egui::Align2::RIGHT_TOP, egui::Vec2::ZERO)
                .default_size(egui::vec2(screen.x.min(440.), screen.y))
        } else if beside_video {
            area.anchor(egui::Align2::CENTER_TOP, egui::vec2(0., top))
        } else {
            area
        };
        let entering = !ctx.memory(|m| m.areas().visible_last_frame(&area.layer()));
        let frame = egui::Frame::window(&ctx.style()).inner_margin(padding);
        let frame = if drawer {
            frame
                .corner_radius(0)
                .fill(if p == Affinity && self.db.p.neon {
                    egui::Color32::from_rgb(24, 26, 48)
                } else {
                    egui::Color32::from_rgb(26, 25, 27)
                })
        } else {
            frame
        };
        let response = egui::Modal::new(id)
            .area(area)
            .frame(frame)
            .backdrop_color(egui::Color32::from_black_alpha(174))
            .show(ctx, |ui| {
                ui.set_width(width);
                if drawer {
                    ui.set_height(screen.y - 2. * padding as f32 - 2.);
                } else {
                    ui.set_max_height(body + 56.);
                }
                ui.horizontal(|ui| {
                    if !self.back_panel.is_empty()
                        && glyph(ui, ic::CARET_LEFT, self.tr("Volver", "Back"), false)
                    {
                        self.back()
                    }
                    if p == Affinity {
                        ui.label(
                            R::new(ic::SLIDERS_HORIZONTAL)
                                .size(21.)
                                .color(self.accent()),
                        );
                    }
                    ui.heading(title);
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if glyph(ui, ic::X, self.tr("Cerrar", "Close"), false) {
                            self.close()
                        }
                    });
                });
                ui.separator();
                let scroll = ("scroll", p as u8);
                if entering {
                    let id = ui.make_persistent_id(egui::Id::new(scroll));
                    egui::scroll_area::State::default().store(ctx, id);
                }
                egui::ScrollArea::vertical()
                    .id_salt(scroll)
                    .min_scrolled_height(body)
                    .max_height(body)
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.set_width(width - 18.);
                        if self.panel != Some(p) {
                            return;
                        }
                        // Every panel follows the Neon theme, like the web.
                        ui::themed(ui, self.accent());
                        match p {
                            Search => unreachable!(),
                            Options => self.options_panel(ui),
                            Help => self.guide_panel(ui),
                            Shelf => self.shelf(ui),
                            Compare => self.compare_panel(ui),
                            Affinity => self.affinity_panel(ui, entering),
                            Settings => self.settings(ui),
                            WebProfile => self.web_profile(ui),
                            GitHub => self.github_panel(ui),
                            GoogleSetup => self.google_panel(ui),
                            OrbitLink => self.orbit_link_panel(ui),
                            Updates => self.update_panel(ui),
                            Queue => self.next_panel(ui),
                            Lyrics => self.lyrics_panel(ui),
                            Share => self.share_panel(ui),
                            BringOrbit => self.orbit_import_panel(ui),
                            Import => self.import_panel(ui),
                            Details => self.details(ui),
                            Collection => self.collection_panel(ui),
                            Media => self.media_panel(ui),
                            Cast => self.cast_panel(ui),
                            Chart => self.chart_panel(ui),
                            Edit => self.edit_panel(ui),
                        }
                    });
            });
        if response.backdrop_response.clicked() {
            self.close()
        }
    }
    fn row(&mut self, ui: &mut Ui, v: View, pos: usize, vote: bool) -> bool {
        let Some(i) = Vertex::new(&self.db, v).track else {
            return false;
        };
        let (a, b) = Vertex::new(&self.db, v).text(&self.db, self.en);
        let mut clicked = false;
        ui.push_id((pos, i), |ui| {
            ui.horizontal(|ui| {
                if pos > 0 {
                    ui.add_sized(
                        [27., 34.],
                        egui::Label::new(R::new(format!("{pos:02}")).color(SOFT).size(12.)),
                    );
                }
                self.draw_track(ui, i, 38.);
                let w = ui.available_width() - if vote { 116. } else { 40. };
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 1.;
                    ui.set_width(w.max(30.));
                    let r = ui
                        .add(
                            egui::Label::new(R::new(&a).size(14.5).color(ui::FG))
                                .sense(egui::Sense::click())
                                .truncate(),
                        )
                        .on_hover_cursor(egui::CursorIcon::PointingHand)
                        .on_hover_text(a.clone());
                    clicked |= r.clicked();
                    clicked |= ui
                        .add(
                            egui::Label::new(R::new(&b).size(12.).color(SOFT))
                                .sense(egui::Sense::click())
                                .truncate(),
                        )
                        .on_hover_cursor(egui::CursorIcon::PointingHand)
                        .clicked();
                });
                if vote {
                    if glyph(
                        ui,
                        ic::HEART,
                        self.tr("Me gusta", "Like"),
                        self.db.stat(i).liked,
                    ) {
                        self.toggle_mark(i, true)
                    }
                    if glyph(
                        ui,
                        ic::BOOKMARK_SIMPLE,
                        self.tr("Guardar canción", "Bookmark"),
                        self.db.stat(i).saved,
                    ) {
                        self.toggle_mark(i, false)
                    }
                }
                if glyph(
                    ui,
                    if self.audio.current == Some(i) && !self.audio.paused {
                        ic::PAUSE
                    } else {
                        ic::PLAY
                    },
                    self.tr("Escuchar", "Play"),
                    false,
                ) {
                    if self.panel == Some(Collection)
                        && self.collection == self.view
                        && self.visiting_map().is_some()
                    {
                        self.close();
                    }
                    self.manual(i)
                }
            })
        });
        clicked
    }
    fn chart_panel(&mut self, ui: &mut Ui) {
        ui.horizontal(|ui| {
            ui.hyperlink_to(
                format!("Kworb  ·  {}", self.db.p.chart_date),
                catalog::CHART_SOURCE,
            );
            if !self.db.p.offline
                && action(
                    ui,
                    ic::ARROWS_CLOCKWISE,
                    self.tr("Actualizar", "Refresh"),
                    false,
                )
            {
                self.job(|| Reply::Chart(services::chart()))
            }
        });
        let mut rows: Vec<_> = (0..self.db.t.len())
            .filter(|&i| self.db.t[i].rank > 0)
            .collect();
        rows.sort_by_key(|&i| self.db.t[i].rank);
        for i in rows {
            if self.row(ui, Song(i), self.db.t[i].rank as usize, true) {
                self.go(Song(i));
                break;
            }
        }
    }
    fn settings(&mut self, ui: &mut Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        section(ui, tr("Cuentas e importación", "Accounts and import"));
        ui.horizontal_wrapped(|ui| {
            if action(
                ui,
                ic::GOOGLE_LOGO,
                tr("Cuenta de Google", "Google account"),
                false,
            ) {
                self.open(GoogleSetup);
            }
            if action(
                ui,
                ic::PLANET,
                tr("Órbita de sonexo.app", "Sonexo.app orbit"),
                false,
            ) {
                self.open(OrbitLink);
            }
        });
        muted(
            ui,
            tr(
                "El perfil de Google se guarda en este equipo. Puedes importar tus canciones desde sonexo.app.",
                "Google profile details stay on this device. You can import songs from sonexo.app.",
            ),
        );
        ui.horizontal_wrapped(|ui| {
            if action(
                ui,
                ic::ARROWS_CLOCKWISE,
                tr("Actualizaciones", "Updates"),
                false,
            ) {
                self.open(Updates);
            }
            muted(ui, concat!("Sonexo Native  ·  ", env!("CARGO_PKG_VERSION")));
        });
        ui.separator();
        section(ui, tr("Idioma de la interfaz", "Interface language"));
        ui.horizontal(|ui| {
            for (k, name) in [tr("Sistema", "System"), "Español", "English"]
                .iter()
                .enumerate()
            {
                if ui
                    .selectable_value(&mut self.db.p.language, k as u8, *name)
                    .clicked()
                {
                    self.dirty = true
                }
            }
        });
        section(ui, tr("Vista", "Display"));
        ui.horizontal(|ui| {
            self.dirty |= ui
                .selectable_value(&mut self.db.p.neon, true, tr("Neón", "Neon"))
                .changed();
            self.dirty |= ui
                .selectable_value(&mut self.db.p.neon, false, tr("Clásico", "Classic"))
                .changed();
            ui.separator();
            self.dirty |= ui
                .checkbox(
                    &mut self.db.p.round_covers,
                    tr("Portadas circulares", "Round covers"),
                )
                .changed();
        });
        self.dirty |= ui
            .checkbox(
                &mut self.db.p.reduced,
                tr("Reducir movimiento", "Reduce motion"),
            )
            .changed();
        self.dirty |= ui
            .checkbox(&mut self.db.p.saver, tr("Ahorrar datos", "Data saver"))
            .changed();
        if ui
            .checkbox(&mut self.db.p.offline, tr("Sin conexión", "Offline"))
            .changed()
        {
            self.dirty = true;
            if self.db.p.offline {
                self.github = Default::default();
                self.tv.disconnect();
                self.spotify = false;
                self.remote_after = None;
                self.candidate = None;
                self.audio.stop();
                self.auto = false;
                self.plan()
            }
        }
        muted(ui,tr("Las búsquedas y las solicitudes de música en línea envían títulos e identificadores a los proveedores.","Online searches and music requests send titles and identifiers to providers."));
        ui.horizontal_wrapped(|ui| {
            if action(ui, ic::BROADCAST, "TV", false) {
                self.open(Cast)
            }
            if action(ui, ic::HEADPHONES, "Audio", false) {
                self.open_media(self.current())
            }
            if action(ui, ic::CHART_LINE_UP, "Top 50", false) {
                self.open(Chart)
            }
            if action(ui, ic::DOWNLOAD_SIMPLE, tr("Importar", "Import"), false) {
                self.open(Import)
            }
        });
        self.profile_panel(ui);
        self.dirty |= ui
            .add(
                egui::TextEdit::singleline(&mut self.db.p.name)
                    .hint_text(tr("Tu nombre en Mi órbita", "Display name for My Orbit"))
                    .char_limit(36),
            )
            .changed();
        muted(
            ui,
            tr(
                "Al borrar la actividad se conservan los Me gusta, los marcadores y las listas.",
                "Clearing activity preserves likes, bookmarks and playlists.",
            ),
        );
        ui.collapsing(tr("Borrar actividad", "Clear activity"), |ui| {
            if action(
                ui,
                ic::TRASH,
                tr("Confirmar borrado", "Confirm deletion"),
                false,
            ) {
                self.db.p.clear_activity();
                self.dirty = true;
                self.rebuild();
                self.note(tr("Actividad borrada", "Activity cleared"))
            }
        });
        section(ui, tr("Acerca de Sonexo Native", "About Sonexo Native"));
        muted(
            ui,
            format!(
                "{} {}  ·  {} {}",
                self.db.t.len(),
                tr("grabaciones", "recordings"),
                self.db.genres.len(),
                tr("géneros", "genres")
            ),
        );
        ui.hyperlink_to("sr3m/sonexo   ·   MIT", "https://github.com/sr3m/sonexo");
        ui.collapsing(tr("Datos y créditos", "Data and credits"), |ui| {
            ui.label(include_str!("../assets/SOURCES.md"));
            ui.label(include_str!("../LICENSE"));
        });
    }
    fn details(&mut self, ui: &mut Ui) {
        let i = self.selected();
        let t = self.db.t[i].clone();
        ui.horizontal(|ui| {
            self.draw_track(ui, i, 92.);
            ui.vertical(|ui| {
                ui.heading(&t.title);
                ui.label(&t.artist);
                muted(ui, &t.album);
            });
        });
        let stats = self.db.stat(i);
        ui.horizontal_wrapped(|ui| {
            if action(ui, ic::PLAY, self.tr("Escuchar", "Play"), true) {
                self.play_planet(self.picked)
            }
            if action(
                ui,
                ic::LIST_PLUS,
                self.tr("Reproducir después", "Play next"),
                false,
            ) {
                self.enqueue(i)
            }
            if glyph(ui, ic::HEART, self.tr("Me gusta", "Like"), stats.liked) {
                self.toggle_mark(i, true)
            }
            if glyph(
                ui,
                ic::BOOKMARK_SIMPLE,
                self.tr("Guardar", "Save"),
                stats.saved,
            ) {
                self.toggle_mark(i, false)
            }
        });
        if self.panel != Some(Details) {
            return;
        }
        let parent = self.graph[self.graph[self.picked].parent]
            .track
            .unwrap_or(self.center());
        let j = if parent != i {
            parent
        } else {
            crate::network::direct_leader(&self.graph)
                .and_then(|k| self.graph[k].track)
                .unwrap_or(i)
        };
        if i != j {
            let m = self.db.measure(self.view, i, j);
            if m.mass > 0 {
                section(ui, self.tr("Afinidad", "Affinity"));
                ui.colored_label(
                    AQUA,
                    format!("{}    ·    {}", m.label(self.en), self.db.t[j].title),
                );
                muted(
                    ui,
                    m.shared
                        .iter()
                        .map(|s| catalog::term(s, self.en))
                        .collect::<Vec<_>>()
                        .join("   ·   "),
                );
            }
        }
        ui.horizontal_wrapped(|ui| {
            if action(
                ui,
                ic::ARROWS_LEFT_RIGHT,
                self.tr("Comparar", "Compare"),
                false,
            ) {
                self.compare(i, j)
            }
            if action(ui, ic::MICROPHONE_STAGE, self.tr("Letra", "Lyrics"), false) {
                self.edit_track = i;
                self.open(Lyrics)
            }
            if action(ui, ic::MUSIC_NOTES, self.tr("Acordes", "Chords"), false) {
                self.start_edit(i)
            }
            if action(ui, ic::HEADPHONES, "Audio", false) {
                self.open_media(i)
            }
        });
        section(ui, self.tr("Explorar", "Explore"));
        ui.horizontal_wrapped(|ui| {
            if action(ui, ic::CROSSHAIR, self.tr("Centrar", "Center"), false) {
                self.go(Song(i))
            }
            if action(ui, ic::DISC, self.tr("Álbum", "Album"), false) {
                self.show_group(Album(i))
            }
            if action(
                ui,
                ic::MICROPHONE_STAGE,
                self.tr("Artista", "Artist"),
                false,
            ) {
                self.go(Artist(i))
            }
            if action(
                ui,
                ic::SPARKLE,
                self.tr("Lista similar", "Similar playlist"),
                false,
            ) {
                let mix = self.db.mix(i);
                self.make_list(format!("{} · Mix", t.title), mix)
            }
        });
        ui.horizontal_wrapped(|ui| {
            for g in &t.genres {
                if ui.link(catalog::term(g, self.en)).clicked() {
                    if let Some(k) = catalog::genre_index(g, &self.db.genres) {
                        self.go(Genre(k))
                    }
                }
            }
        });
        muted(
            ui,
            t.profile
                .iter()
                .chain(&t.themes)
                .map(|s| catalog::term(s, self.en))
                .collect::<Vec<_>>()
                .join("   ·   "),
        );
        if t.streams > 0 {
            muted(
                ui,
                format!("Spotify  ·  {}  ·  {}", t.streams, t.streams_date),
            )
        }
        muted(
            ui,
            format!(
                "{} {}   ·   {} {}",
                stats.plays,
                self.tr("reproducciones", "plays"),
                stats.searches,
                self.tr("búsquedas", "searches")
            ),
        );
        if !t.sources.is_empty() {
            section(ui, self.tr("Fuentes", "Sources"));
            for source in &t.sources {
                if let Ok(u) = url::Url::parse(source) {
                    if u.scheme() == "https" {
                        ui.hyperlink_to(u.host_str().unwrap_or("HTTPS"), source);
                    }
                }
            }
        }
    }

    fn shelf(&mut self, ui: &mut Ui) {
        let en = self.en;
        ui.horizontal_wrapped(|ui| {
            for (k, label) in if en {
                ["Saved songs", "Albums", "Playlists", "Galaxies", "History"]
            } else {
                ["Canciones", "Álbumes", "Listas", "Galaxias", "Historial"]
            }
            .iter()
            .enumerate()
            {
                ui.selectable_value(&mut self.library_tab, k, *label);
            }
        });
        ui.separator();
        match self.library_tab {
            0 => {
                let v: Vec<_> = self
                    .db
                    .orbit()
                    .into_iter()
                    .filter(|&i| self.db.stat(i).saved || self.db.stat(i).liked)
                    .collect();
                if v.is_empty() {
                    muted(
                        ui,
                        self.tr(
                            "Tus canciones favoritas y guardadas aparecerán aquí.",
                            "Liked and bookmarked songs will appear here.",
                        ),
                    )
                } else if action(ui, ic::PLAY, self.tr("Reproducir todas", "Play all"), true) {
                    self.ordered(v.clone())
                }
                for i in v {
                    if self.row(ui, Song(i), 0, true) {
                        self.go(Song(i));
                        break;
                    }
                }
            }
            1 => {
                let v = self.db.ids_for(&self.db.p.albums);
                if v.is_empty() {
                    muted(
                        ui,
                        self.tr(
                            "Abre un álbum y pulsa Guardar álbum.",
                            "Open a release and choose Save album.",
                        ),
                    )
                }
                for i in v {
                    if self.row(ui, Album(i), 0, false) {
                        self.show_group(Album(i));
                        break;
                    }
                }
            }
            2 => {
                ui.horizontal_wrapped(|ui| {
                    if action(
                        ui,
                        ic::SPARKLE,
                        self.tr("Lista similar", "Similar playlist"),
                        true,
                    ) {
                        let i = self.center();
                        self.make_list(format!("{} · Mix", self.db.t[i].title), self.db.mix(i))
                    }
                    if action(ui, ic::YOUTUBE_LOGO, self.tr("Importar", "Import"), false) {
                        self.open(Import)
                    }
                    if action(ui, ic::PLANET, self.tr("Mi órbita", "My Orbit"), false) {
                        self.show_group(Orbit)
                    }
                });
                let mut remove = None;
                for k in (0..self.db.p.lists.len()).rev() {
                    ui.horizontal(|ui| {
                        if glyph(ui, ic::LIST, self.tr("Editar", "Edit"), false) {
                            self.show_group(Playlist(k))
                        }
                        let list = &self.db.p.lists[k];
                        let name = list.name.clone();
                        if ui
                            .selectable_label(
                                false,
                                format!("{}    ·    {}", short(&list.name, 44), list.ids.len()),
                            )
                            .clicked()
                        {
                            self.go(Playlist(k))
                        }
                        let label = format!("{}{name}", self.tr("Quitar ", "Remove "));
                        if glyph(ui, ic::X, &label, false) {
                            remove = Some(k);
                        }
                    });
                }
                if let Some(k) = remove {
                    self.remove_list(k);
                }
            }
            3 => {
                if action(
                    ui,
                    ic::DOWNLOAD_SIMPLE,
                    self.tr("Importar galaxia", "Import galaxy"),
                    false,
                ) {
                    self.open(Import)
                }
                let mut remove = None;
                for k in (0..self.db.p.maps.len()).rev() {
                    ui.horizontal(|ui| {
                        let map = &mut self.db.p.maps[k];
                        self.dirty |= ui
                            .add(
                                egui::TextEdit::singleline(&mut map.name)
                                    .desired_width(310.)
                                    .char_limit(90),
                            )
                            .changed();
                        let label = format!(
                            "{}{}",
                            self.tr("Quitar ", "Remove "),
                            self.db.p.maps[k].name
                        );
                        if action(ui, ic::PLANET, self.tr("Abrir", "Open"), false) {
                            self.open_map(k)
                        }
                        if glyph(ui, ic::X, &label, false) {
                            remove = Some(k);
                        }
                    });
                }
                if let Some(k) = remove {
                    self.remove_map(k);
                }
            }
            _ => {
                let rows = self.db.ids_for(&self.db.p.history);
                if rows.is_empty() {
                    muted(
                        ui,
                        self.tr(
                            "Reproduce una canción para comenzar.",
                            "Play a song to get started.",
                        ),
                    )
                } else {
                    // Same form as the web library: a title, the number of
                    // recent songs and how many distinct songs are available.
                    section(
                        ui,
                        self.tr(
                            "Crear con mis últimas escuchas",
                            "Create from recently played",
                        ),
                    );
                    if self.journey.0.trim().is_empty() {
                        self.journey.0 = format!(
                            "{} {}",
                            self.tr("Mi recorrido", "My journey"),
                            self.db.p.lists.len() + 1
                        );
                    }
                    ui.add(
                        egui::TextEdit::singleline(&mut self.journey.0)
                            .desired_width(310.)
                            .char_limit(80),
                    );
                    let available = self.db.unique(rows.clone()).len();
                    ui.horizontal(|ui| {
                        egui::ComboBox::from_id_salt("recent_count")
                            .selected_text(format!(
                                "{}{}",
                                self.tr("Últimas ", "Last "),
                                self.journey.1
                            ))
                            .show_ui(ui, |ui| {
                                for n in [5, 10, 20, 50] {
                                    let label = format!("{}{n}", self.tr("Últimas ", "Last "));
                                    ui.selectable_value(&mut self.journey.1, n, label);
                                }
                            });
                        muted(
                            ui,
                            format!(
                                "{} · {available}",
                                self.tr("Canciones disponibles", "Songs available")
                            ),
                        );
                    });
                    let ready = available > 0;
                    if ui
                        .add_enabled(
                            ready,
                            egui::Button::new(format!(
                                "{}  {}",
                                ic::PLAYLIST,
                                self.tr("Crear playlist", "Create playlist")
                            )),
                        )
                        .clicked()
                    {
                        let mut picked = self.db.unique(rows.clone());
                        picked.truncate(self.journey.1);
                        picked.reverse();
                        let title = self.journey.0.trim().to_owned();
                        self.journey.0.clear();
                        self.make_list(title, picked);
                    }
                    for j in rows {
                        if self.row(ui, Song(j), 0, true) {
                            self.go(Song(j));
                            break;
                        }
                    }
                }
            }
        }
    }
    fn next_panel(&mut self, ui: &mut Ui) {
        ui.horizontal(|ui| {
            if action(
                ui,
                ic::INFINITY,
                if self.auto {
                    self.tr("Desactivar Loop", "Disable Loop")
                } else {
                    "Affinity Loop"
                },
                self.auto,
            ) {
                self.toggle_auto()
            }
            if action(
                ui,
                ic::SLIDERS_HORIZONTAL,
                self.tr("Ajustar afinidad", "Adjust affinity"),
                false,
            ) {
                self.open(Affinity)
            }
            if !self.queue.is_empty()
                && action(ui, ic::TRASH, self.tr("Vaciar cola", "Clear queue"), false)
            {
                self.queue.clear();
                self.plan()
            }
        });
        let mut remove = None;
        if self.queue.is_empty() {
            if let Some(i) = self.successor {
                self.row(ui, Song(i), 1, false);
            } else {
                muted(
                    ui,
                    self.tr(
                        "Usa Mayús + Intro en el mapa para elegir la siguiente.",
                        "Use Shift + Enter on the map to choose the next track.",
                    ),
                )
            }
        } else {
            for (k, i) in self.queue.clone().into_iter().enumerate() {
                ui.horizontal(|ui| {
                    if glyph(ui, ic::X, self.tr("Retirar", "Remove"), false) {
                        remove = Some(k)
                    }
                    if self.row(ui, Song(i), k + 1, false) {
                        self.go(Song(i))
                    }
                });
            }
        }
        if let Some(k) = remove {
            self.queue.remove(k);
            self.plan()
        }
        section(ui, self.tr("Alternativas", "Alternatives"));
        let seed = self.current();
        let alternatives: Vec<_> = self
            .db
            .ranked(seed, 64)
            .into_iter()
            .filter(|(i, m)| {
                m.linked
                    && !self.queue.contains(i)
                    && Some(*i) != self.successor
                    && !self
                        .visited
                        .contains(&affinity::recording_key(&self.db.t[*i]))
                    && affinity::allows(
                        &self.db.t[seed],
                        &self.db.t[*i],
                        self.db.p.lang,
                        self.db.p.different,
                    )
            })
            .take(5)
            .collect();
        for (i, m) in alternatives {
            ui.horizontal(|ui| {
                if glyph(ui, ic::LIST_PLUS, self.tr("Siguiente", "Next"), false) {
                    self.enqueue(i)
                }
                ui.colored_label(LILAC, m.label(self.en));
                if self.row(ui, Song(i), 0, false) {
                    self.go(Song(i))
                }
            });
        }
    }
    fn collection_panel(&mut self, ui: &mut Ui) {
        let v = self.collection;
        if v == Orbit && self.view == Orbit && self.orbit_mode != 0 {
            let groups = self.db.personal_groups(self.orbit_mode);
            let hint = self.tr("Filtrar la lista…", "Filter list…");
            ui.add(
                egui::TextEdit::singleline(&mut self.filter)
                    .desired_width(f32::INFINITY)
                    .hint_text(hint),
            );
            let f = fold(&self.filter);
            for node in groups {
                let (label, detail) = node.text(&self.db, self.en);
                if !f.is_empty() && !fold(&format!("{label} {detail}")).contains(&f) {
                    continue;
                }
                let clicked = ui
                    .horizontal(|ui| {
                        if let Some(i) = node.track {
                            self.draw_track(ui, i, 38.);
                        }
                        ui.add_sized(
                            [ui.available_width(), 42.],
                            egui::Button::new(label).frame(false),
                        )
                        .clicked()
                    })
                    .inner;
                if clicked {
                    self.go(node.view);
                    break;
                }
            }
            return;
        }
        let rows = self.db.group(v);
        let (name, sub) = Vertex::new(&self.db, v).text(&self.db, self.en);
        if let Playlist(k) = v {
            self.dirty |= ui
                .add(
                    egui::TextEdit::singleline(&mut self.db.p.lists[k].name)
                        .desired_width(f32::INFINITY)
                        .char_limit(120),
                )
                .changed();
        } else {
            ui.heading(&name);
            muted(ui, sub)
        }
        ui.horizontal_wrapped(|ui| {
            if action(ui, ic::PLAY, self.tr("En orden", "In order"), true) {
                self.ordered(rows.clone())
            }
            if matches!(v, Orbit | DemoOrbit | Playlist(_))
                && action(
                    ui,
                    ic::SHUFFLE,
                    self.tr("Por afinidad", "By affinity"),
                    false,
                )
            {
                let order = self.db.path(&rows, false, &mut self.rng);
                self.ordered(order)
            }
            if action(
                ui,
                ic::GIT_BRANCH,
                self.tr("Ruta de afinidad", "Affinity path"),
                false,
            ) {
                let order = self.db.path(&rows, true, &mut self.rng);
                self.ordered(order)
            }
            if matches!(v, Album(_) | Tracks(_)) {
                let i = match v {
                    Album(i) | Tracks(i) => i,
                    _ => unreachable!(),
                };
                let album = album_key(&self.db.t[i]);
                let saved = self
                    .db
                    .ids_for(&self.db.p.albums)
                    .iter()
                    .find(|&&j| album_key(&self.db.t[j]) == album)
                    .copied();
                if action(
                    ui,
                    ic::BOOKMARK_SIMPLE,
                    if saved.is_some() {
                        self.tr("Quitar álbum", "Remove album")
                    } else {
                        self.tr("Guardar álbum", "Save album")
                    },
                    false,
                ) {
                    if let Some(j) = saved {
                        self.db.p.albums.retain(|id| id != &self.db.t[j].id)
                    } else {
                        self.db.p.albums.push(self.db.t[i].id.clone())
                    }
                    self.dirty = true;
                }
            }
            if action(ui, ic::PLANET, self.tr("Ver mapa", "View map"), false) {
                self.go(match v {
                    Album(i) => Tracks(i),
                    _ => v,
                })
            }
        });
        if self.busy.contains(&v) {
            ui.horizontal(|ui| {
                ui.spinner();
                muted(
                    ui,
                    self.tr("Consultando el catálogo…", "Checking the catalog…"),
                )
            });
        } else if !self.db.p.offline
            && matches!(v, Genre(_) | Tracks(_) | Album(_))
            && action(
                ui,
                ic::GLOBE,
                self.tr("Actualizar repertorio en línea", "Refresh catalog online"),
                false,
            )
        {
            self.expanded.remove(&v);
            match v {
                Genre(g) => self.expand(v, g, false),
                Tracks(i) | Album(i) => self.expand(v, i, true),
                _ => {}
            }
        }
        if rows.is_empty() {
            muted(
                ui,
                self.tr(
                    "No hay canciones para esta selección.",
                    "No songs for this selection.",
                ),
            );
            return;
        }
        ui.collapsing(
            self.tr("Exportar o transferir", "Export or transfer"),
            |ui| {
                let text = rows
                    .iter()
                    .map(|&i| format!("{} - {}", self.db.t[i].artist, self.db.t[i].title))
                    .collect::<Vec<_>>()
                    .join("\n");
                ui.horizontal_wrapped(|ui| {
                    if action(ui, ic::COPY, self.tr("Copiar", "Copy"), false) {
                        ui.ctx().copy_text(text.clone());
                        self.note(self.tr("Lista copiada", "Playlist copied"))
                    }
                    if action(ui, ic::DOWNLOAD_SIMPLE, "TXT", false) {
                        if let Some(path) = rfd::FileDialog::new()
                            .set_file_name("Sonexo.txt")
                            .save_file()
                        {
                            if let Err(e) = std::fs::write(path, text) {
                                self.note(e.to_string())
                            }
                        }
                    }
                    if !self.db.p.offline
                        && action(
                            ui,
                            ic::YOUTUBE_LOGO,
                            self.tr("Abrir en YouTube", "Open in YouTube"),
                            false,
                        )
                    {
                        let items = rows
                            .iter()
                            .map(|&i| self.db.t[i].clone())
                            .collect::<Vec<_>>();
                        self.job(move || {
                            Reply::Export(services::transfer("queue", "Sonexo", &items).and_then(
                                |(url, n)| {
                                    open::that(url)
                                        .map(|_| format!("YouTube · {n}"))
                                        .map_err(|e| e.to_string())
                                },
                            ))
                        })
                    }
                });
                if !self.db.p.offline {
                    muted(
                        ui,
                        self.tr(
                            "Crear una lista privada en tu cuenta. Requiere autorización.",
                            "Create a private playlist in your account. Authorization required.",
                        ),
                    );
                    ui.add_enabled_ui(!self.exporting, |ui| {
                        ui.horizontal_wrapped(|ui| {
                            for (key, label) in [
                                ("spotify", "Spotify"),
                                ("apple", "Apple Music"),
                                ("youtube", "YouTube"),
                            ] {
                                if ui.button(label).clicked() {
                                    let name = name.clone();
                                    let items = rows
                                        .iter()
                                        .map(|&i| self.db.t[i].clone())
                                        .collect::<Vec<_>>();
                                    self.exporting = true;
                                    self.progress.store(usize::MAX - 1, Ordering::Release);
                                    self.job(move || {
                                        Reply::Export(services::transfer(key, &name, &items).map(
                                            |(url, n)| {
                                                format!("{label} · {n}/{}  {url}", items.len())
                                            },
                                        ))
                                    })
                                }
                            }
                        })
                    });
                }
            },
        );
        let hint = self.tr("Filtrar la lista…", "Filter list…");
        ui.add(
            egui::TextEdit::singleline(&mut self.filter)
                .desired_width(f32::INFINITY)
                .hint_text(hint),
        );
        let f = fold(&self.filter);
        let mut remove = None;
        for (k, &i) in rows.iter().enumerate() {
            let t = &self.db.t[i];
            if !f.is_empty() && !fold(&format!("{} {} {}", t.artist, t.title, t.album)).contains(&f)
            {
                continue;
            }
            ui.horizontal(|ui| {
                if matches!(v, Playlist(_)) && glyph(ui, ic::X, self.tr("Retirar", "Remove"), false)
                {
                    remove = Some(k)
                }
                if glyph(ui, ic::LIST_PLUS, self.tr("Poner en cola", "Queue"), false) {
                    self.enqueue(i)
                }
                if self.row(ui, Song(i), k + 1, true) {
                    if v == self.view && self.visiting_map().is_some() {
                        self.close();
                        self.inspect = true;
                        self.target_visit(i);
                    } else {
                        self.go(Song(i))
                    }
                }
            });
        }
        if let (Some(k), Playlist(j)) = (remove, v) {
            self.db.p.lists[j].ids.remove(k);
            self.dirty = true;
            if self.view == v {
                self.page = 0;
                self.rebuild()
            }
        }
    }
}

#[cfg(test)]
mod dialog_tests {
    use super::*;
    use egui::{vec2, Event, Id, Pos2, RawInput, Rect, Vec2};

    #[test]
    fn removing_a_playlist_or_galaxy_keeps_navigation_valid() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        for name in ["a", "b", "c"] {
            app.db.p.lists.push(List {
                name: name.into(),
                ids: app.db.ids_of(&[0, 1]),
            });
        }
        app.go(Playlist(0));
        app.go(Playlist(2));
        app.go(Playlist(1));
        app.remove_list(1);
        assert_eq!(app.db.p.lists.len(), 2);
        assert!(matches!(app.view, Song(_)));
        assert!(
            app.prev.ends_with(&[Playlist(0), Playlist(1)]),
            "{:?}",
            app.prev
        );
        assert_eq!(app.db.p.lists[1].name, "c");
        app.go(Playlist(1));
        app.remove_list(0);
        assert_eq!(app.view, Playlist(0));
        // Synchronization may replace every collection at once.
        app.db.p.lists.clear();
        app.collections_changed(None);
        assert!(matches!(app.view, Song(_)));
        assert!(!app.prev.iter().any(|v| matches!(v, Playlist(_))));
        app.db.p.maps.push(share::Map {
            evidence: Vec::new(),
            name: "g".into(),
            orbit: false,
            tracks: vec![app.db.t[0].clone()],
            scores: vec![100.],
            weights: [10; 8],
        });
        app.remove_map(0);
        assert!(app.db.p.maps.is_empty() && app.dirty);
    }

    fn frame(ctx: &egui::Context, app: &mut Sonexo, size: Vec2, events: Vec<Event>) -> Vec<String> {
        let mut input = RawInput {
            screen_rect: Some(Rect::from_min_size(Pos2::ZERO, size)),
            events,
            focused: true,
            ..Default::default()
        };
        input
            .viewports
            .get_mut(&egui::ViewportId::ROOT)
            .unwrap()
            .native_pixels_per_point = Some(1.5);
        let output = ctx.run(input, |ctx| app.dialog(ctx));
        output
            .shapes
            .into_iter()
            .filter_map(|shape| match shape.shape {
                egui::Shape::Text(t) if shape.clip_rect.contains(t.pos + t.galley.size() * 0.5) => {
                    Some(t.galley.text().to_owned())
                }
                _ => None,
            })
            .collect()
    }

    #[test]
    fn connections_drawer_keeps_the_map_visible_and_rolls_back_the_draft() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        for (size, en) in [(vec2(853., 480.), false), (vec2(1364., 960.), true)] {
            app.en = en;
            app.open(Affinity);
            for _ in 0..3 {
                frame(&ctx, &mut app, size, vec![]);
            }
            let labels = frame(&ctx, &mut app, size, vec![]);
            let rect = ctx
                .memory(|m| m.area_rect(Id::new(("pane", Affinity as u8))))
                .unwrap();
            assert!(
                (rect.width() - 440.).abs() < 2. && (rect.right() - size.x).abs() < 2.,
                "{rect:?}"
            );
            assert!((rect.height() - size.y).abs() < 2., "{rect:?}");
            let expected = if en {
                ["Connections", "Theme", "Covers", "Different artist"]
            } else {
                ["Conexiones", "Tema", "Portadas", "Otro artista"]
            };
            for label in expected {
                assert!(
                    labels.iter().any(|s| s == label),
                    "{label} missing from {labels:?}"
                );
            }
            app.weights = affinity::PRESETS[1];
            app.lang = 3;
            app.close();
            frame(&ctx, &mut app, size, vec![]);
            app.open(Affinity);
            assert_eq!(app.weights, affinity::PRESETS[0]);
            assert_eq!(app.lang, 0);
            app.close();
            frame(&ctx, &mut app, size, vec![]);
        }
    }

    fn click_connection(ctx: &egui::Context, app: &mut Sonexo, name: &str) {
        let size = vec2(1440., 1150.);
        for _ in 0..3 {
            frame(ctx, app, size, vec![]);
        }
        let screen = RawInput {
            screen_rect: Some(Rect::from_min_size(Pos2::ZERO, size)),
            focused: true,
            ..Default::default()
        };
        let out = ctx.run(screen, |ctx| app.dialog(ctx));
        let pos = out
            .shapes
            .into_iter()
            .find_map(|s| match s.shape {
                egui::Shape::Text(t) if t.galley.text().trim() == name => {
                    Some(t.pos + t.galley.size() * 0.5)
                }
                _ => None,
            })
            .unwrap_or_else(|| panic!("Missing {name}"));
        frame(ctx, app, size, vec![Event::PointerMoved(pos)]);
        for pressed in [true, false] {
            frame(
                ctx,
                app,
                size,
                vec![Event::PointerButton {
                    pos,
                    button: egui::PointerButton::Primary,
                    pressed,
                    modifiers: egui::Modifiers::NONE,
                }],
            );
        }
    }

    #[test]
    fn connections_applies_presets_only_on_confirmation() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        app.open(Affinity);
        let click = |app: &mut Sonexo, name: &str| click_connection(&ctx, app, name);
        click(&mut app, "Neón");
        click(&mut app, "Cuadradas");
        assert!(app.db.p.neon && !app.db.p.round_covers);
        click(&mut app, "Ritmo");
        click(&mut app, "Otro artista");
        assert!(app.db.p.different);
        assert_eq!(app.weights, affinity::PRESETS[1]);
        assert_eq!(app.db.p.weights, affinity::PRESETS[0]);
        click(&mut app, "Manual");
        assert_eq!(app.weights, affinity::PRESETS[1]);
        click(&mut app, "Restablecer");
        assert_eq!(app.weights, affinity::PRESETS[0]);
        assert!(!app.db.p.different);
        click(&mut app, "Armonía");
        // A sync can arrive while the user is still editing the weights.
        app.db.p.different = true;
        click(&mut app, "Aplicar al mapa");
        assert!(app.panel.is_none());
        assert!(app.db.p.different);
        assert_eq!(app.db.p.weights, affinity::PRESETS[2]);
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn different_artist_click_replans_the_active_loop_without_interrupting_music() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        app.db.p.offline = false;
        app.db.p.saver = true;
        let weights = [0, 90, 60, 0, 0, 0, 0, 0];
        app.db.p.weights = weights;
        let [seed, same, other] = [
            ("Dawn", "Polar", 120.),
            ("Dusk", "Polar", 121.),
            ("Noon", "Solar", 128.),
        ]
        .map(|(title, artist, bpm)| {
            app.db.insert(Track {
                id: format!("toggle-{title}"),
                title: title.into(),
                artist: artist.into(),
                album_id: format!("toggle-{title}"),
                genres: vec!["Toggle test genre".into()],
                bpm,
                ..Track::default()
            })
        });
        app.view = Song(seed);
        app.override_rows = vec![same, other];
        app.rebuild();
        app.picked = 2;
        app.now = Some(seed);
        app.choose_video(youtube::Source::Music);
        let _player = app.audio.test_player(seed, youtube::Source::Music);
        app.audio.elapsed = 42.;
        app.toggle_auto();
        assert_eq!(app.successor, Some(same));
        let visited = app.visited.clone();

        app.open(Affinity);
        app.weights = affinity::PRESETS[2];
        app.lang = 2;
        app.dirty = false;
        click_connection(&ctx, &mut app, "Otro artista");
        assert!(app.dirty && app.db.p.different && app.auto);
        assert_eq!(app.panel, Some(Affinity));
        assert_eq!(app.successor, Some(other));
        assert_eq!(app.selected(), other);
        assert!(app.override_rows.is_empty());
        assert_eq!(app.visited, visited);
        assert_eq!((app.db.p.weights, app.db.p.lang), (weights, 0));
        assert_eq!((app.weights, app.lang), (affinity::PRESETS[2], 2));
        assert_eq!(app.audio.current, Some(seed));
        assert!(!app.audio.paused && app.audio.elapsed == 42.);

        app.close();
        app.open(Affinity);
        assert!(app.db.p.different);
        app.dirty = false;
        click_connection(&ctx, &mut app, "Restablecer");
        assert!(app.dirty && !app.db.p.different && app.auto);
        assert_eq!(app.panel, Some(Affinity));
        assert_eq!(app.successor, Some(same));
        assert_eq!(app.db.p.weights, weights);
        assert_eq!(app.weights, affinity::PRESETS[0]);
        assert_eq!(app.audio.current, Some(seed));
        assert!(!app.audio.paused && app.audio.elapsed == 42.);
    }

    #[test]
    fn dialogs_grow_after_short_viewport_and_stay_centered() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        for panel in [Settings, BringOrbit, Queue, Chart, Updates] {
            app.open(panel);
            for size in [vec2(853., 480.), vec2(1364., 936.), vec2(950., 640.)] {
                for _ in 0..3 {
                    frame(&ctx, &mut app, size, vec![]);
                }
                let bounds = ctx
                    .memory(|m| m.area_rect(Id::new(("pane", panel as u8))))
                    .unwrap();
                let screen = Rect::from_min_size(Pos2::ZERO, size);
                assert!(
                    screen.contains_rect(bounds),
                    "{panel:?} {bounds:?} {size:?}"
                );
                assert!(bounds.center().distance(screen.center()) < 2.);
                assert!(
                    bounds.height() >= (size.y * 0.78).min(565.),
                    "{panel:?} {bounds:?}"
                );
                assert!(bounds.width() >= 600.);
            }
            app.close();
        }
    }

    #[test]
    fn profile_is_separate_from_import_and_client_configuration() {
        for size in [vec2(853., 480.), vec2(1364., 768.)] {
            for (en, library, import, copy, choose) in [
                (
                    false,
                    "Mis guardados en este dispositivo",
                    "Traer mi órbita",
                    "Copiar enlace",
                    "Usar cliente de escritorio local",
                ),
                (
                    true,
                    "Saved on this device",
                    "Import my orbit",
                    "Copy link",
                    "Use local desktop client",
                ),
            ] {
                let ctx = egui::Context::default();
                let mut app = Sonexo::new(&ctx);
                app.en = en;
                app.db.p.offline = false;
                let inspect = |app: &mut Sonexo, panel| {
                    app.open(panel);
                    for _ in 0..4 {
                        frame(&ctx, app, size, vec![]);
                    }
                    let labels = frame(&ctx, app, size, vec![]);
                    app.close();
                    labels
                };
                let labels = inspect(&mut app, WebProfile);
                assert!(labels.iter().any(|s| s.ends_with(library)), "{labels:?}");
                for technical in [
                    import,
                    copy,
                    choose,
                    "Google Cloud",
                    "JSON",
                    "Elegir reproductor",
                    "Choose player",
                    "Conectar órbita de sonexo.app",
                    "Connect sonexo.app orbit",
                ] {
                    assert!(!labels.iter().any(|s| s.contains(technical)), "{labels:?}");
                }
                let github = if en {
                    "GitHub library"
                } else {
                    "Biblioteca en GitHub"
                };
                assert!(labels.iter().any(|s| s.ends_with(github)), "{labels:?}");
                let gh = inspect(&mut app, GitHub);
                assert!(gh.iter().any(|s| s.contains("GitHub")), "{gh:?}");
                let labels = inspect(&mut app, GoogleSetup);
                assert!(labels.iter().any(|s| s.ends_with(choose)), "{labels:?}");
                assert!(!labels.iter().any(|s| s.ends_with(import)));
                let labels = inspect(&mut app, OrbitLink);
                assert!(labels.iter().any(|s| s.ends_with(import)), "{labels:?}");
                assert!(labels.iter().any(|s| s.ends_with(copy)), "{labels:?}");
                assert!(!labels.iter().any(|s| s.ends_with(choose)));
            }
        }
    }

    #[test]
    fn settings_scroll_to_bottom_and_reopen_on_google_controls() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        let size = vec2(1280. / 1.5, 720. / 1.5);
        app.open(Settings);
        for _ in 0..4 {
            frame(&ctx, &mut app, size, vec![]);
        }
        let first = frame(&ctx, &mut app, size, vec![]);
        assert!(first.iter().any(|s| s.contains("Cuenta de Google")));
        assert!(first.iter().any(|s| s.contains("Actualizaciones")));
        let pointer = Event::PointerMoved((size * 0.5).to_pos2());
        frame(&ctx, &mut app, size, vec![pointer]);
        for _ in 0..10 {
            frame(
                &ctx,
                &mut app,
                size,
                vec![Event::MouseWheel {
                    unit: egui::MouseWheelUnit::Point,
                    delta: vec2(0., -200.),
                    modifiers: egui::Modifiers::NONE,
                }],
            );
        }
        for _ in 0..50 {
            frame(&ctx, &mut app, size, vec![]);
        }
        let last = frame(&ctx, &mut app, size, vec![]);
        assert!(
            last.iter().any(|s| s.contains("Datos y créditos")),
            "{last:?}"
        );
        app.close();
        frame(&ctx, &mut app, size, vec![Event::PointerGone]);
        app.open(Settings);
        for _ in 0..3 {
            frame(&ctx, &mut app, size, vec![]);
        }
        let again = frame(&ctx, &mut app, size, vec![]);
        assert!(
            again.iter().any(|s| s.contains("Cuenta de Google")),
            "{again:?}"
        );
    }
}
