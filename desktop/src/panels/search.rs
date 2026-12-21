//! Floating search preserves the map underneath and the caller's comparison slot.
use super::*;
use egui::{
    pos2, vec2, Align2, Color32 as C, FontId, Id, Key, Rect, Sense, Stroke, StrokeKind, UiBuilder,
    Vec2,
};

const ROW: f32 = 64.;
const PINK: C = C::from_rgb(255, 67, 94);
const INK: C = C::from_rgb(246, 246, 249);
const FAINT: C = C::from_rgb(172, 173, 182);
const BORDER: C = C::from_rgb(57, 58, 63);

fn label(ui: &Ui, r: Rect, text: String, font: FontId, color: C) {
    let mut job = egui::text::LayoutJob::simple_singleline(text, font, color);
    job.wrap = egui::text::TextWrapping::truncate_at_width(r.width().max(1.));
    let galley = ui.painter().layout_job(job);
    ui.painter().galley(
        r.left_center() - vec2(0., galley.size().y / 2.),
        galley,
        color,
    );
}

fn icon(ui: &Ui, r: Rect, icon: &str, tip: &str, active: bool) -> bool {
    let response = ui.interact(
        r,
        ui.id().with((r.center().x.to_bits(), tip)),
        Sense::click(),
    );
    let over = response.hovered() || response.has_focus();
    if over || active {
        ui.painter().circle_filled(
            r.center(),
            r.width().min(r.height()) * 0.46,
            if active {
                C::from_rgba_unmultiplied(255, 67, 94, 28)
            } else {
                C::from_white_alpha(16)
            },
        );
    }
    ui.painter().text(
        r.center(),
        Align2::CENTER_CENTER,
        icon,
        FontId::proportional(19.),
        if active {
            PINK
        } else if over {
            INK
        } else {
            FAINT
        },
    );
    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .on_hover_text(tip)
        .clicked()
}

impl Sonexo {
    pub(super) fn search_dialog(&mut self, ctx: &egui::Context) {
        let width = (ctx.screen_rect().width() - 24.).clamp(260., 620.);
        let id = Id::new("floating-search");
        let area = egui::Modal::default_area(id)
            .anchor(Align2::CENTER_TOP, vec2(0., 9.))
            .default_size(vec2(width, 300.))
            .fade_in(!self.db.p.reduced);
        let response = egui::Modal::new(id)
            .area(area)
            .frame(egui::Frame::NONE)
            .backdrop_color(C::from_rgba_unmultiplied(6, 7, 10, 77))
            .show(ctx, |ui| {
                ui.set_width(width);
                ui.spacing_mut().item_spacing = Vec2::ZERO;
                ui.visuals_mut().selection.stroke.color = PINK;
                let (bar, _) = ui.allocate_exact_size(vec2(width, 40.), Sense::hover());
                let mut controls = ui.new_child(UiBuilder::new().max_rect(bar));
                let (rows, moved) = self.query_input(&mut controls, bar);
                if self.panel != Some(Search) {
                    return;
                }
                ui.add_space(10.);
                self.results_list(ui, width, moved, &rows);
            });
        if self.panel == Some(Search) && response.backdrop_response.clicked() {
            self.back()
        }
    }

    // A typed general query includes artist and album matches. A comparison
    // always returns exactly the type requested by its original panel.
    fn search_rows(&self, ui: &Ui) -> Vec<View> {
        if self.link_query() {
            return Vec::new();
        }
        let kind = match self.search_mode {
            1 => Album,
            2 => Artist,
            3 => Genre,
            _ => Song,
        };
        if self.search_mode != 0 || self.query.trim().is_empty() || self.compare_slot.is_some() {
            return self.results.iter().copied().map(kind).collect();
        }
        // Cache one merged list, invalidating it when online results arrive.
        let cache = Id::new("merged-search");
        let key = Id::new((self.request, &self.results, self.db.t.len(), &self.query));
        if let Some((old, rows)) = ui.data(|d| d.get_temp::<(Id, Vec<View>)>(cache)) {
            if key == old {
                return rows;
            }
        }
        let mut rows = Vec::new();
        let q = fold(&self.query);
        let songs = &self.db.t;
        if !matches!(q.as_str(), "" | "various artists" | "varios artistas") {
            let best = self
                .results
                .iter()
                .copied()
                .filter(|&i| fold(artist(&songs[i])) == q)
                .min_by_key(|&i| songs[i].cover.is_empty());
            if let Some(i) = best {
                let title_wins = self
                    .results
                    .first()
                    .is_some_and(|&j| fold(&songs[j].title) == q && fold(artist(&songs[j])) != q);
                if !title_wins {
                    rows.push(Artist(i))
                }
            }
        }
        let albums = catalog::search(songs, &self.query, true);
        let (exact, other) = albums
            .into_iter()
            .partition::<Vec<_>, _>(|&i| fold(&songs[i].album) == q);
        let split = self
            .results
            .iter()
            .take_while(|&&i| fold(&songs[i].title) == q)
            .count();
        rows.extend(self.results[..split].iter().copied().map(Song));
        rows.extend(exact.into_iter().map(Album));
        rows.extend(self.results[split..].iter().copied().map(Song));
        rows.extend(other.into_iter().map(Album));
        ui.data_mut(|d| d.insert_temp(cache, (key, rows.clone())));
        rows
    }

    fn link_query(&self) -> bool {
        let s = self.query.trim();
        (s.contains("://") || s.starts_with("#g=")) && services::spotify_track(s).is_none()
    }

    fn query_input(&mut self, ui: &mut Ui, bar: Rect) -> (Vec<View>, bool) {
        let id = Id::new("search-query");
        let input = Rect::from_min_max(bar.min, bar.max - vec2(48., 0.));
        let close = Rect::from_center_size(bar.right_center() - vec2(20., 0.), Vec2::splat(40.));
        let close_res = ui
            .interact(close, id.with("close"), Sense::click())
            .on_hover_cursor(egui::CursorIcon::PointingHand)
            .on_hover_text(if self.back_panel.is_empty() {
                self.tr("Cerrar", "Close")
            } else {
                self.tr("Volver", "Back")
            });
        ui.painter().circle_filled(
            close.center(),
            20.,
            if close_res.hovered() {
                C::from_rgb(53, 53, 59)
            } else {
                C::from_rgb(31, 31, 35)
            },
        );
        ui.painter()
            .circle_stroke(close.center(), 19.5, Stroke::new(1.0_f32, BORDER));
        ui.painter().text(
            close.center(),
            Align2::CENTER_CENTER,
            ic::X,
            FontId::proportional(19.),
            INK,
        );
        if close_res.clicked() {
            self.back();
            return (Vec::new(), false);
        }
        ui.painter().rect(
            input,
            20,
            C::from_rgb(32, 33, 37),
            Stroke::new(1.0_f32, PINK),
            StrokeKind::Inside,
        );
        ui.painter().text(
            input.left_center() + vec2(23., 0.),
            Align2::CENTER_CENTER,
            ic::MAGNIFYING_GLASS,
            FontId::proportional(20.),
            FAINT,
        );
        let hint = match self.search_mode {
            1 => self.tr("Busca un álbum o artista", "Search for an album or artist"),
            2 => self.tr("Busca un artista", "Search for an artist"),
            3 => self.tr("Busca un género", "Search for a genre"),
            _ if self.compare_slot.is_some() => {
                self.tr("Buscar canción o artista", "Search for a song or artist")
            }
            _ => self.tr(
                "Buscar canción, artista o álbum",
                "Search for a song, artist or album",
            ),
        };
        let focused = ui.memory(|m| m.has_focus(id));
        let accept = focused && ui.input_mut(|i| i.consume_key(egui::Modifiers::NONE, Key::Enter));
        let change = ui.input_mut(|i| {
            if i.consume_key(egui::Modifiers::NONE, Key::ArrowDown) {
                1
            } else if i.consume_key(egui::Modifiers::NONE, Key::ArrowUp) {
                -1
            } else {
                0
            }
        });
        let edit_rect = Rect::from_min_max(input.min + vec2(41., 3.), input.max - vec2(42., 3.));
        let r = ui.put(
            edit_rect,
            egui::TextEdit::singleline(&mut self.query)
                .id(id)
                .font(FontId::proportional(16.))
                .margin(0)
                .frame(false)
                .vertical_align(egui::Align::Center)
                .text_color(INK)
                .desired_width(edit_rect.width())
                .hint_text(R::new(hint).size(16.).color(FAINT))
                .char_limit(1500),
        );
        if self.focus {
            r.request_focus();
            self.focus = false
        }
        if r.changed() {
            self.lookup();
            if self.link_query() {
                self.remote_after = None
            }
        }
        let end = input.right_center() - vec2(22., 0.);
        if self.query.is_empty() {
            ui.painter().rect(
                Rect::from_center_size(end, Vec2::splat(23.)),
                6,
                C::from_white_alpha(6),
                Stroke::new(1.0_f32, C::from_rgb(67, 68, 76)),
                StrokeKind::Inside,
            );
            ui.painter().text(
                end,
                Align2::CENTER_CENTER,
                "/",
                FontId::proportional(13.),
                FAINT,
            );
        } else if icon(
            ui,
            Rect::from_center_size(end, Vec2::splat(29.)),
            ic::X_CIRCLE,
            self.tr("Borrar texto", "Clear text"),
            false,
        ) {
            self.query.clear();
            self.lookup();
            r.request_focus();
        }
        let rows = self.search_rows(ui);
        let selection = Id::new(("search-highlight", self.request));
        let moved = !rows.is_empty() && change != 0;
        if moved {
            ui.data_mut(|d| {
                let prev = d
                    .get_temp::<usize>(selection)
                    .map(|v| v as isize)
                    .unwrap_or(if change > 0 { -1 } else { 0 });
                d.insert_temp(
                    selection,
                    (prev + change).rem_euclid(rows.len() as isize) as usize,
                )
            });
            if !focused {
                r.request_focus();
            }
        }
        // A pending Enter belongs only to this query. Typing, navigating,
        // selecting a row or marking a heart cancels the automatic choice.
        let pending = selection.with("enter");
        let waiting = ui.data(|d| d.get_temp::<bool>(pending)).unwrap_or(false);
        let loading = self.searching || self.remote_after.is_some();
        if moved || ui.input(|i| i.pointer.any_pressed()) {
            ui.data_mut(|d| d.remove::<bool>(pending));
        } else if accept || (waiting && !loading) {
            ui.data_mut(|d| d.remove::<bool>(pending));
            if self.link_query() {
                self.import_url(self.query.clone());
            } else {
                let selected = ui.data(|d| d.get_temp::<usize>(selection));
                let target = rows.get(selected.unwrap_or(0)).copied();
                let score = match target {
                    Some(Song(i) | Album(i))
                        if selected.is_none()
                            && !self.query.trim().is_empty()
                            && services::spotify_track(&self.query).is_none() =>
                    {
                        catalog::search_score(
                            &self.db.t[i],
                            &self.query,
                            matches!(target, Some(Album(_))),
                        )
                    }
                    None => 0.,
                    _ => 650.,
                };
                if loading && score < 550. {
                    ui.data_mut(|d| d.insert_temp(pending, true));
                    r.request_focus();
                } else if let Some(v) = target.filter(|_| score > 0.) {
                    self.choose(v)
                } else {
                    r.request_focus()
                }
            }
        }
        (rows, moved)
    }

    fn results_list(&mut self, ui: &mut Ui, width: f32, moved: bool, rows: &[View]) {
        let empty = self.query.trim().is_empty();
        let recent = empty && self.search_mode <= 1 && !self.db.p.searches.is_empty();
        let link = self.link_query();
        let n = rows.len();
        let footer = (!self.remote_error.is_empty() || empty && self.search_mode <= 1) && !link;
        let foot = if footer { 43. } else { 7. };
        let h = (ui.ctx().screen_rect().height() * 0.64).clamp(166., 560.);
        let list_h = (n.max(1) as f32 * ROW).min(h - 44. - foot);
        let (box_rect, _) =
            ui.allocate_exact_size(vec2(width, 44. + list_h + foot), Sense::hover());
        let shadow = egui::epaint::Shadow {
            offset: [0, 20],
            blur: 56,
            spread: 0,
            color: C::from_black_alpha(140),
        };
        ui.painter().add(shadow.as_shape(box_rect, 20));
        ui.painter().rect(
            box_rect,
            20,
            C::from_rgb(29, 29, 32),
            Stroke::new(1.0_f32, BORDER),
            StrokeKind::Inside,
        );
        let origin = box_rect.min;
        let text = if link {
            self.tr("Importar", "Import").to_owned()
        } else if !empty {
            self.tr("Resultados", "Results").to_owned()
        } else if self.search_mode == 3 {
            self.tr("Familias musicales", "Genre families").to_owned()
        } else if self.search_mode == 2 {
            format!("Billboard   ·   {}", catalog::ARTISTS_DATE)
        } else if recent {
            self.tr("Búsquedas recientes", "Recent searches").to_owned()
        } else {
            format!(
                "{}   ·   {}",
                self.tr("Top 50 global de Spotify", "Spotify Global Top 50"),
                self.db.p.chart_date
            )
        };
        let title = Rect::from_min_size(origin + vec2(17., 13.), vec2(width - 195., 26.));
        label(ui, title, text, ui::bold(13.), C::from_rgb(187, 189, 198));
        let mut right = origin + vec2(width - 27., 25.);
        if self.compare_slot.is_none() {
            let names = if self.en {
                ["Songs", "Albums", "Artists", "Genres"]
            } else {
                ["Canciones", "Álbumes", "Artistas", "Géneros"]
            };
            let icons = [ic::MUSIC_NOTE, ic::VINYL_RECORD, ic::USER, ic::GRAPH];
            for k in (0..4).rev() {
                if icon(
                    ui,
                    Rect::from_center_size(right, Vec2::splat(28.)),
                    icons[k],
                    names[k],
                    self.search_mode == k,
                ) {
                    self.search_mode = k;
                    self.lookup();
                    self.focus = true;
                    if link {
                        self.remote_after = None
                    }
                    return;
                }
                right.x -= 30.;
            }
        }
        let action_box = Rect::from_center_size(right, Vec2::splat(28.));
        if self.searching {
            ui.new_child(UiBuilder::new().max_rect(action_box))
                .put(action_box, egui::Spinner::new().size(16.).color(PINK));
        } else if !self.db.p.offline
            && !link
            && self.query.trim().chars().count() >= 2
            && self.search_mode != 3
            && icon(
                ui,
                action_box,
                ic::GLOBE,
                self.tr("Consultar en línea", "Search online"),
                false,
            )
        {
            self.online_search();
            self.focus = true;
        }
        let body = Rect::from_min_size(origin + vec2(8., 44.), vec2(width - 16., list_h));
        if n == 0 {
            let mut message = ui.new_child(UiBuilder::new().max_rect(body));
            if link {
                let disabled = self.db.p.offline && !self.query.trim().starts_with("#g=");
                if disabled {
                    message.disable()
                }
                if message
                    .put(
                        body.shrink2(vec2(10., 8.)),
                        egui::Button::new(if disabled {
                            self.tr("Sin conexión", "Offline")
                        } else {
                            self.tr("Importar lista o galaxia", "Import playlist or galaxy")
                        })
                        .corner_radius(12),
                    )
                    .clicked()
                {
                    self.import_url(self.query.clone());
                }
            } else {
                let msg = if self.searching || self.remote_after.is_some() {
                    self.tr("Buscando…", "Searching…")
                } else {
                    self.tr(
                        "Prueba con otro título o artista.",
                        "Try another title or artist.",
                    )
                };
                label(
                    ui,
                    body.shrink(9.),
                    msg.into(),
                    FontId::proportional(15.),
                    FAINT,
                )
            }
        } else {
            let selection = Id::new(("search-highlight", self.request));
            let selected = ui.data(|d| d.get_temp::<usize>(selection));
            let mut child = ui.new_child(UiBuilder::new().max_rect(body));
            child.set_clip_rect(body);
            child.spacing_mut().scroll.bar_width = 5.;
            let mut scroll = egui::ScrollArea::vertical()
                .id_salt(("search-results", self.request))
                .auto_shrink([false, false])
                .max_height(list_h);
            if let (true, Some(i)) = (moved, selected) {
                let prev = ui
                    .data(|d| d.get_temp::<f32>(selection.with("offset")))
                    .unwrap_or(0.);
                scroll = scroll.vertical_scroll_offset(
                    prev.clamp((i + 1) as f32 * ROW - list_h, i as f32 * ROW)
                        .max(0.),
                )
            }
            let response = scroll.show_rows(&mut child, ROW, n, |ui, range| {
                for pos in range {
                    let view = rows[pos];
                    if self.search_row(ui, view, pos, Some(pos) == selected) {
                        self.choose(view);
                        break;
                    }
                }
            });
            ui.data_mut(|d| d.insert_temp(selection.with("offset"), response.state.offset.y));
        }
        if footer {
            ui.painter().hline(
                box_rect.x_range(),
                body.bottom() + 3.,
                Stroke::new(1.0_f32, BORDER),
            );
            let end = box_rect.right_bottom() - vec2(26., 19.);
            if recent
                && icon(
                    ui,
                    Rect::from_center_size(end, Vec2::splat(28.)),
                    ic::TRASH,
                    self.tr("Borrar búsquedas recientes", "Clear recent searches"),
                    false,
                )
            {
                self.db.p.searches.clear();
                self.lookup();
                self.dirty = true;
                self.focus = true;
            }
            let hint = if self.remote_error.is_empty() {
                self.tr(
                    "Pega un enlace de playlist de YouTube",
                    "Paste a YouTube playlist link",
                )
            } else {
                &self.remote_error
            };
            label(
                ui,
                Rect::from_min_size(
                    box_rect.left_bottom() + vec2(18., -33.),
                    vec2(width - 75., 26.),
                ),
                hint.into(),
                FontId::proportional(13.),
                FAINT,
            );
        }
    }

    fn search_row(&mut self, ui: &mut Ui, view: View, pos: usize, selected: bool) -> bool {
        let (row, _) = ui.allocate_exact_size(vec2(ui.available_width(), ROW), Sense::hover());
        let id = ui.id().with(("hit", pos, self.request));
        let mut child = ui.new_child(UiBuilder::new().max_rect(row).id_salt(id));
        let ui = &mut child;
        let hot = ui.rect_contains_pointer(row) || selected;
        if hot {
            ui.painter().rect_filled(row, 10, C::from_white_alpha(12));
        }
        if selected {
            ui.painter().rect_filled(
                Rect::from_min_size(row.min + vec2(1., 7.), vec2(3., 50.)),
                2,
                PINK,
            );
        }
        let art = Rect::from_center_size(row.left_center() + vec2(31.5, 0.), Vec2::splat(45.));
        let vertex = Vertex::new(&self.db, view);
        let (title, credit) = vertex.text(&self.db, self.en);
        let (symbol, kind) = match view {
            Song(_) => (ic::MUSIC_NOTE, self.tr("Canción", "Song")),
            Album(_) => (ic::VINYL_RECORD, self.tr("Álbum", "Album")),
            Artist(_) => (ic::USER, self.tr("Artista", "Artist")),
            _ => (ic::GRAPH, self.tr("Género", "Genre")),
        };
        let mut subtitle = if matches!(view, Song(_) | Album(_)) {
            format!("{credit}  ·  {kind}")
        } else if credit.is_empty() {
            kind.into()
        } else {
            format!("{kind}  ·  {credit}")
        };
        let end = row.right_center() - vec2(22., 0.);
        let mut remaining = row.right() - 46.;
        let mut click_left = row.left();
        let mut symbol_visible = true;
        if let Some(i) = vertex.track.filter(|_| !matches!(view, Genre(_))) {
            let t = &self.db.t[i];
            if t.year > 0 && matches!(view, Song(_) | Album(_)) {
                subtitle.push_str(&format!("  ·  {}", t.year))
            }
            ui::round_art(ui.painter(), art, self.art(i));
            let play = ui
                .interact(art, id.with("play"), Sense::click())
                .on_hover_cursor(egui::CursorIcon::PointingHand)
                .on_hover_text(self.tr("Escuchar o pausar", "Play or pause"));
            click_left = art.right();
            if play.hovered() || play.has_focus() {
                ui.painter()
                    .circle_filled(art.center(), 22.5, C::from_black_alpha(155));
                let status = if self.audio.current == Some(i) && !self.audio.paused {
                    ic::PAUSE
                } else {
                    ic::PLAY
                };
                ui.painter().text(
                    art.center(),
                    Align2::CENTER_CENTER,
                    status,
                    FontId::proportional(20.),
                    INK,
                );
            }
            if play.clicked() {
                let pause = self.audio.current == Some(i) && !self.audio.paused;
                if matches!(view, Song(_))
                    && self.compare_slot.is_none()
                    && !pause
                    && !self.preview_blocked(i)
                    && (!self.db.p.offline || self.db.p.files.contains_key(&self.db.t[i].id))
                {
                    self.choose(view);
                }
                self.manual(i);
                return false;
            }
            let stat = self.db.stat(i);
            if matches!(view, Song(_)) && (hot || stat.liked || stat.saved) {
                symbol_visible = false;
                if icon(
                    ui,
                    Rect::from_center_size(end, Vec2::splat(39.)),
                    ic::HEART,
                    self.tr("Me gusta", "Like"),
                    stat.liked,
                ) {
                    self.toggle_mark(i, true);
                    self.focus = true;
                }
                if hot || stat.saved {
                    remaining -= 37.;
                    if icon(
                        ui,
                        Rect::from_center_size(end - vec2(38., 0.), Vec2::splat(36.)),
                        ic::BOOKMARK_SIMPLE,
                        self.tr("Guardar canción", "Bookmark"),
                        stat.saved,
                    ) {
                        self.toggle_mark(i, false);
                        self.focus = true;
                    }
                }
            }
        } else {
            ui.painter()
                .circle_filled(art.center(), 22.5, C::from_white_alpha(12));
            ui.painter().text(
                art.center(),
                Align2::CENTER_CENTER,
                symbol,
                FontId::proportional(22.),
                PINK,
            );
        }
        if symbol_visible {
            ui.painter().text(
                end,
                Align2::CENTER_CENTER,
                symbol,
                FontId::proportional(18.),
                FAINT,
            );
        }
        let text_width = remaining - row.left() - 72.;
        let start = row.left_center() + vec2(67., 0.);
        label(
            ui,
            Rect::from_min_size(start - vec2(0., 22.), vec2(text_width, 22.)),
            title,
            ui::bold(15.),
            INK,
        );
        label(
            ui,
            Rect::from_min_size(start, vec2(text_width, 22.)),
            subtitle,
            FontId::proportional(13.),
            FAINT,
        );
        let target = Rect::from_min_max(
            pos2(click_left, row.top()),
            pos2(
                if symbol_visible {
                    row.right()
                } else {
                    remaining
                },
                row.bottom(),
            ),
        );
        ui.interact(target, id, Sense::click())
            .on_hover_cursor(egui::CursorIcon::PointingHand)
            .clicked()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use egui::{Event, Modifiers, PointerButton};

    fn frame(ctx: &egui::Context, app: &mut Sonexo, events: Vec<Event>) {
        let _ = ctx.run(
            egui::RawInput {
                screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(1363., 768.))),
                focused: true,
                events,
                ..Default::default()
            },
            |ctx| app.dialog(ctx),
        );
    }

    #[test]
    fn exact_artist_and_album_are_selectable_from_general_search() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.new_search(0, None);
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                app.query = "Coldplay".to_owned();
                app.lookup();
                assert!(matches!(app.search_rows(ui).first(), Some(Artist(_))));
                app.query = "Parachutes".to_owned();
                app.lookup();
                assert!(app.search_rows(ui).iter().any(|v| matches!(v, Album(_))));
            });
        });
    }
    #[test]
    fn a_pasted_spotify_song_link_finds_that_song() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.new_search(0, None);
        let i = (0..app.db.t.len())
            .find(|&i| app.db.t[i].spotify.len() == 22)
            .unwrap();
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                app.query = format!(
                    "https://open.spotify.com/track/{}?si=x",
                    app.db.t[i].spotify
                );
                app.lookup();
                assert!(!app.link_query());
                assert!(app.remote_after.is_none());
                assert_eq!(app.search_rows(ui).first(), Some(&Song(i)));
                app.query = "spotify:track:0000000000000000000000".to_owned();
                app.lookup();
                assert!(app.results.is_empty() && !app.remote_error.is_empty());
            });
        });
    }
    #[test]
    fn enter_waits_for_the_exact_song_and_never_chooses_an_unrelated_response() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        let press = || Event::Key {
            key: Key::Enter,
            physical_key: None,
            pressed: true,
            repeat: false,
            modifiers: Modifiers::NONE,
        };
        for (query, response, accepted) in
            [("Arkan", "Arkan", true), ("Eco de Siroco", "Eco", false)]
        {
            app.new_search(0, None);
            frame(&ctx, &mut app, vec![]);
            frame(&ctx, &mut app, vec![Event::Text(query.into())]);
            if accepted {
                assert_eq!(app.db.t[app.results[0]].title, "Arkangel");
            }
            app.searching = true;
            frame(&ctx, &mut app, vec![press()]);
            assert!(app.panel == Some(Search));
            let row = Track {
                id: format!("online-{response}"),
                artist: "Otra banda".into(),
                title: response.into(),
                external: true,
                ..Default::default()
            };
            app.tx
                .send(Reply::Search(app.request, Ok(vec![row])))
                .unwrap();
            app.tick(&ctx);
            assert_eq!(app.db.t[app.results[0]].title, response);
            frame(&ctx, &mut app, vec![]);
            if accepted {
                assert!(app.panel.is_none());
                assert_eq!(app.db.t[app.center()].title, "Arkan");
            } else {
                assert!(app.panel == Some(Search));
                frame(&ctx, &mut app, vec![press()]);
                assert!(app.panel == Some(Search));
            }
        }
    }

    #[test]
    fn keyboard_respects_compare_slot() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.open(Compare);
        app.new_search(0, Some(1));
        frame(&ctx, &mut app, vec![]);
        frame(&ctx, &mut app, vec![Event::Text("Coldplay".into())]);
        let expected = app.results[1];
        for key in [Key::ArrowDown, Key::ArrowDown, Key::Enter] {
            frame(
                &ctx,
                &mut app,
                vec![Event::Key {
                    key,
                    physical_key: None,
                    pressed: true,
                    repeat: false,
                    modifiers: Modifiers::NONE,
                }],
            );
        }
        assert!(app.panel == Some(Compare));
        assert_eq!(app.pair[1], expected);
        assert_eq!(app.compare_slot, None);
    }

    fn click(ctx: &egui::Context, app: &mut Sonexo, pos: egui::Pos2) {
        frame(ctx, app, vec![Event::PointerMoved(pos)]);
        for pressed in [true, false] {
            frame(
                ctx,
                app,
                vec![Event::PointerButton {
                    pos,
                    button: PointerButton::Primary,
                    pressed,
                    modifiers: Modifiers::NONE,
                }],
            );
        }
    }

    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn search_over_orbit(ctx: &egui::Context) -> (Sonexo, usize, usize, usize) {
        let mut app = Sonexo::new(ctx);
        app.db.p.offline = false;
        app.db.p.saver = true;
        app.choose_video(youtube::Source::Music);
        let target = app.center();
        let mut outside =
            (0..app.db.t.len()).filter(|&i| !app.graph.iter().any(|v| v.track == Some(i)));
        let old = outside.next().unwrap();
        let stale = outside.next().unwrap();
        for t in &mut app.db.t {
            t.cover.clear();
            t.youtube = "Abc-123_456".into();
        }
        app.db.stat_mut(old).saved = true;
        app.db.stat_mut(stale).saved = true;
        app.go(Orbit);
        app.now = Some(old);
        app.auto = true;
        app.plan();
        app.new_search(0, None);
        frame(ctx, &mut app, vec![]);
        frame(ctx, &mut app, vec![Event::Text("The Scientist".into())]);
        assert_eq!(app.results[0], target);
        (app, target, old, stale)
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn search_cover_play_moves_to_the_new_map_and_follows_its_next_song() {
        let ctx = egui::Context::default();
        let (mut app, target, old, stale) = search_over_orbit(&ctx);
        let request = app.request;
        click(&ctx, &mut app, pos2(411., 135.));
        assert_eq!(app.candidate, Some(target));
        assert_eq!(app.view, Song(target));
        assert_eq!(app.panel, None);
        assert_eq!(app.now, Some(old));
        assert_eq!(app.db.stat(target).searches, 1);
        assert_eq!(app.db.stat(target).plays, 0);
        let next = app.successor.unwrap();
        assert!(![old, stale, target].contains(&next));
        assert!(app.graph.iter().any(|node| node.track == Some(next)));
        let tx = app.audio.test_player(target, youtube::Source::Music);
        app.tx.send(Reply::Search(request, Ok(vec![]))).unwrap();
        tx.send((audio::Event::Started(target), 200.)).unwrap();
        app.tick(&ctx);
        assert_eq!(app.successor, Some(next));
        assert_eq!(app.db.stat(target).plays, 1);
        tx.send((audio::Event::Ended(target), 0.)).unwrap();
        app.tick(&ctx);
        assert_eq!(app.candidate, Some(next));
        assert_eq!(app.view, Song(target));
        tx.send((audio::Event::Started(next), 205.)).unwrap();
        app.tick(&ctx);
        assert_eq!(app.now, Some(next));
        assert_eq!(app.view, Song(next));
        assert_eq!(app.prev.last(), Some(&Song(target)));
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn search_then_center_play_replaces_the_list_only_when_play_is_pressed() {
        let ctx = egui::Context::default();
        let (mut app, target, old, stale) = search_over_orbit(&ctx);
        app.ordered(vec![old, stale]);
        click(&ctx, &mut app, pos2(500., 135.));
        assert_eq!(app.view, Song(target));
        assert_eq!(app.current(), old);
        assert_eq!(app.successor, Some(stale));
        app.manual(target);
        assert!(app.queue.is_empty());
        assert!(app.auto);
        assert_ne!(app.successor.unwrap(), stale);
        assert_eq!(app.db.stat(target).searches, 1);
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn search_play_preserves_explicit_queue_choices_and_disabled_loop() {
        let ctx = egui::Context::default();
        let (mut app, target, old, stale) = search_over_orbit(&ctx);
        let picked = (0..app.db.t.len())
            .find(|j| ![target, old, stale].contains(j))
            .unwrap();
        app.ordered(vec![old, stale, picked]);
        app.enqueue(picked);
        app.db.p.youtube_continue = false;
        click(&ctx, &mut app, pos2(411., 135.));
        assert_eq!(app.view, Song(target));
        assert_eq!(app.queue, [picked]);
        assert_eq!(app.successor, Some(picked));
        assert!(!app.auto);
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn search_pause_does_not_navigate_and_resume_does_not_restart_the_track() {
        let ctx = egui::Context::default();
        let (mut app, target, _, stale) = search_over_orbit(&ctx);
        let tx = app.audio.test_player(target, youtube::Source::Music);
        tx.send((audio::Event::Started(target), 200.)).unwrap();
        app.tick(&ctx);
        app.enqueue(stale);
        click(&ctx, &mut app, pos2(411., 135.));
        assert!(app.audio.paused);
        assert_eq!(app.view, Orbit);
        assert_eq!(app.panel, Some(Search));
        assert_eq!(app.db.stat(target).searches, 0);
        click(&ctx, &mut app, pos2(411., 135.));
        assert!(!app.audio.paused);
        assert_eq!(app.view, Song(target));
        assert_eq!(app.successor, Some(stale));
        assert_eq!(app.db.stat(target).plays, 1);
        assert_eq!(app.candidate, None);
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn comparison_and_unavailable_search_results_leave_the_previous_route_intact() {
        let ctx = egui::Context::default();
        let (mut app, target, old, stale) = search_over_orbit(&ctx);
        app.ordered(vec![old, stale]);
        app.db.p.offline = true;
        click(&ctx, &mut app, pos2(411., 135.));
        assert_eq!(app.view, Orbit);
        assert_eq!(app.panel, Some(Search));
        assert_eq!(app.current(), old);
        assert_eq!(app.queue, [stale]);
        app.db.p.offline = false;
        let pair = app.pair;
        app.compare_slot = Some(1);
        click(&ctx, &mut app, pos2(411., 135.));
        assert_eq!(app.current(), target);
        assert_eq!(app.view, Orbit);
        assert_eq!(app.queue, [stale]);
        assert_eq!(app.pair, pair);
        assert_eq!(app.compare_slot, Some(1));
        assert_eq!(app.panel, Some(Search));
    }

    #[test]
    fn like_on_hover_keeps_search_open_then_row_navigates() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.new_search(0, None);
        let i = app.results[0];
        let liked = app.db.stat(i).liked;
        frame(&ctx, &mut app, vec![]);
        click(&ctx, &mut app, pos2(961., 135.));
        assert!(app.panel == Some(Search));
        assert_ne!(app.db.stat(i).liked, liked);
        click(&ctx, &mut app, pos2(480., 135.));
        assert!(app.panel.is_none());
        assert!(app.view == Song(i));
    }
}
