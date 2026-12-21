//! Weights and language are drafts. The artist switch updates the active
//! recommendations immediately, without committing those drafts.
use super::*;
use egui::{vec2, Color32 as C, Frame, Stroke};
use egui_phosphor::regular as ic;

#[derive(Clone, Default)]
struct TextPair {
    pair: [usize; 2],
    pass: u64,
    words: [String; 2],
    score: Option<f64>,
}

fn labels(en: bool) -> [&'static str; 8] {
    if en {
        affinity::LABELS_EN
    } else {
        affinity::LABELS_ES
    }
}

fn preset_names(en: bool) -> [&'static str; 5] {
    if en {
        affinity::PRESET_NAMES_EN
    } else {
        affinity::PRESET_NAMES_ES
    }
}

fn accent(side: usize) -> egui::Color32 {
    if side == 0 {
        ui::AQUA
    } else {
        ui::LILAC
    }
}

// Match the soft outlines of the native menu on both dark themes.
const OUTLINE: C = C::from_rgba_premultiplied(26, 26, 30, 30);
const TILE: C = C::from_rgba_premultiplied(6, 6, 8, 8);

fn left_label(ui: &mut Ui, width: f32, height: f32, text: R) -> egui::Response {
    ui.allocate_ui_with_layout(
        vec2(width, height),
        egui::Layout::left_to_right(egui::Align::Center),
        |ui| {
            ui.set_min_width(width);
            ui.add(egui::Label::new(text).truncate())
        },
    )
    .inner
}

// The two appearance choices update the map immediately.
fn appearance(ui: &mut Ui, name: &str, choices: [&str; 2], value: &mut bool, theme: bool) -> bool {
    let before = *value;
    ui.horizontal(|ui| {
        let width = ui.available_width();
        left_label(ui, width * 0.27, 38., R::new(name).font(ui::bold(14.)));
        Frame::new()
            .inner_margin(3)
            .corner_radius(12)
            .fill(C::from_black_alpha(65))
            .show(ui, |ui| {
                ui.spacing_mut().item_spacing.x = 3.;
                let w = (ui.available_width() - 3.) / 2.;
                for (i, label) in choices.into_iter().enumerate() {
                    let on = *value == (i == 1);
                    let b =
                        egui::Button::new(R::new(format!("     {label}")).size(13.).color(if on {
                            ui::FG
                        } else {
                            SOFT
                        }))
                        .fill(if on {
                            C::from_rgba_premultiplied(18, 18, 22, 22)
                        } else {
                            C::TRANSPARENT
                        })
                        .stroke(Stroke::new(1., if on { OUTLINE } else { C::TRANSPARENT }))
                        .corner_radius(10);
                    let r = ui.add_sized([w, 34.], b);
                    let marker = r.rect.left_center() + vec2(14., 0.);
                    if theme {
                        ui.painter().circle_filled(
                            marker,
                            5.5,
                            if i == 0 {
                                AQUA
                            } else {
                                C::from_rgb(91, 220, 228)
                            },
                        );
                    } else if i == 0 {
                        ui.painter()
                            .circle_stroke(marker, 5., Stroke::new(1.2, SOFT));
                    } else {
                        ui.painter().rect_stroke(
                            egui::Rect::from_center_size(marker, vec2(10., 10.)),
                            2,
                            Stroke::new(1.2, SOFT),
                            egui::StrokeKind::Inside,
                        );
                    }
                    if r.clicked() {
                        *value = i == 1;
                    }
                }
            });
    });
    before != *value
}

fn artist_toggle(ui: &mut Ui, label: &str, hint: &str, state: &mut bool, accent: C) {
    Frame::new()
        .inner_margin(12)
        .corner_radius(14)
        .stroke(Stroke::new(1., OUTLINE))
        .fill(TILE)
        .show(ui, |ui| {
            let (r, mut hit) =
                ui.allocate_exact_size(vec2(ui.available_width(), 26.), egui::Sense::click());
            if hit.clicked() {
                *state = !*state;
                hit.mark_changed();
            }
            hit.widget_info(|| {
                egui::WidgetInfo::selected(egui::WidgetType::Checkbox, true, *state, label)
            });
            let switch =
                egui::Rect::from_center_size(r.right_center() - vec2(21., 0.), vec2(42., 24.));
            let p = ui.painter();
            p.text(
                r.left_center(),
                egui::Align2::LEFT_CENTER,
                label,
                ui::bold(15.),
                ui::FG,
            );
            p.rect_filled(
                switch,
                12,
                if *state {
                    accent
                } else {
                    C::from_white_alpha(44)
                },
            );
            p.circle_filled(
                switch.center() + vec2(if *state { 9. } else { -9. }, 0.),
                9.,
                ui::FG,
            );
            if hit.hovered() || hit.has_focus() {
                p.rect_stroke(
                    switch,
                    12,
                    Stroke::new(1., ui::FG),
                    egui::StrokeKind::Inside,
                );
            }
            hit.on_hover_cursor(egui::CursorIcon::PointingHand);
            muted(ui, hint);
        });
}

fn weight_slider(ui: &mut Ui, label: &str, value: &mut u8, accent: C) -> bool {
    let old = *value;
    ui.spacing_mut().item_spacing.y = 1.;
    ui.spacing_mut().interact_size.y = 22.;
    ui.spacing_mut().button_padding = vec2(4., 1.);
    ui.horizontal(|ui| {
        left_label(
            ui,
            (ui.available_width() - 44.).max(60.),
            22.,
            R::new(label).size(13.),
        )
        .on_hover_text(label);
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.visuals_mut().override_text_color = Some(accent);
            ui.add(egui::DragValue::new(value).range(0..=100).speed(1.))
                .on_hover_text(label);
        });
    });
    ui.spacing_mut().slider_width = ui.available_width();
    ui.spacing_mut().slider_rail_height = 5.;
    ui.visuals_mut().selection.bg_fill = accent;
    ui.visuals_mut().widgets.inactive.bg_fill = C::from_rgb(86, 89, 108);
    let slider = ui.add(
        egui::Slider::new(value, 0..=100)
            .step_by(1.)
            .show_value(false)
            .trailing_fill(true),
    );
    slider.widget_info(|| egui::WidgetInfo::slider(true, *value as f64, label));
    slider.on_hover_text(label);
    *value != old
}

impl Sonexo {
    fn score_selection(&mut self, ui: &mut egui::Ui, side: usize) {
        let i = self.pair[side];
        let mode = self.compare_mode;
        let cover = self.art(i);
        let t = &self.db.t[i];
        let (name, credit) = match mode {
            1 => (&t.album, artist(t)),
            2 => (
                if t.album_artist.is_empty() {
                    &t.artist
                } else {
                    &t.album_artist
                },
                t.album.as_str(),
            ),
            _ => (&t.title, t.artist.as_str()),
        };
        let (name, credit) = (name.clone(), credit.to_owned());
        egui::Frame::new()
            .fill(accent(side).gamma_multiply(0.07))
            .corner_radius(12)
            .inner_margin(10)
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    let size = egui::Vec2::splat(40.);
                    if let Some(id) = cover {
                        ui.add(egui::Image::new((id, size)).corner_radius(7));
                    } else {
                        let (rect, _) = ui.allocate_exact_size(size, egui::Sense::hover());
                        ui.painter()
                            .rect_filled(rect, 7, accent(side).gamma_multiply(0.15));
                        ui.painter().text(
                            rect.center(),
                            egui::Align2::CENTER_CENTER,
                            if side == 0 { "A" } else { "B" },
                            egui::FontId::proportional(18.),
                            accent(side),
                        );
                    }
                    ui.vertical(|ui| {
                        ui.add(egui::Label::new(egui::RichText::new(&name).strong()).truncate())
                            .on_hover_text(&name);
                        ui.add(
                            egui::Label::new(egui::RichText::new(&credit).size(12.).weak())
                                .truncate(),
                        )
                        .on_hover_text(&credit);
                    });
                });
                ui.add_space(4.);
                ui.horizontal_wrapped(|ui| {
                    if ui::action(
                        ui,
                        ic::MAGNIFYING_GLASS,
                        self.tr("Cambiar", "Change"),
                        false,
                    ) {
                        self.new_search(mode, Some(side));
                    }
                    if mode == 0 {
                        let active = self.audio.current == Some(i) && !self.audio.paused;
                        if ui
                            .small_button(if active { ic::PAUSE } else { ic::PLAY })
                            .on_hover_text(self.tr("Escuchar o pausar", "Play or pause"))
                            .clicked()
                        {
                            self.manual(i)
                        }
                        if ui
                            .small_button(ic::NOTE_PENCIL)
                            .on_hover_text(self.tr("Acordes y estructura", "Chords and structure"))
                            .clicked()
                        {
                            self.start_edit(i);
                        }
                    }
                });
            });
    }

    pub(crate) fn start_edit(&mut self, i: usize) {
        self.edit_track = i;
        self.edit = [self.db.t[i].chords.clone(), self.db.t[i].structure.clone()];
        self.open(Edit);
    }

    pub(super) fn compare_panel(&mut self, ui: &mut egui::Ui) {
        let kinds = if self.en {
            ["Songs", "Albums", "Artists"]
        } else {
            ["Canciones", "Álbumes", "Artistas"]
        };
        ui.horizontal(|ui| {
            for (i, name) in kinds.iter().enumerate() {
                ui.selectable_value(&mut self.compare_mode, i, *name);
            }
        });
        ui.add_space(6.);
        ui.columns(2, |cols| {
            self.score_selection(&mut cols[0], 0);
            self.score_selection(&mut cols[1], 1);
        });
        let [i, j] = self.pair;
        let songs = self.compare_mode == 0;
        let same = match self.compare_mode {
            1 => album_key(&self.db.t[i]) == album_key(&self.db.t[j]),
            2 => artist(&self.db.t[i]) == artist(&self.db.t[j]),
            _ => i == j,
        };
        ui.add_space(8.);
        if same {
            ui::muted(
                ui,
                self.tr(
                    "Pulsa Cambiar y elige dos elementos distintos.",
                    "Use Change to choose two different items.",
                ),
            );
            return;
        }
        if songs && !self.db.p.saver && self.db.p.weights[3] != 0 {
            self.get_lyrics(i);
            self.get_lyrics(j);
        }
        let manual_id = egui::Id::new("sonexo-private-comparison");
        let pass = ui.ctx().cumulative_pass_nr();
        let mut manual = ui
            .ctx()
            .data_mut(|d| d.remove_temp::<TextPair>(manual_id))
            .unwrap_or_default();
        if manual.pair != self.pair || manual.pass + 1 < pass || !songs {
            manual = TextPair {
                pair: self.pair,
                ..Default::default()
            };
        }
        manual.pass = pass;
        let mode = match self.compare_mode {
            1 => Album(i),
            2 => Artist(i),
            _ => Song(i),
        };
        let w = self.db.p.weights;
        let report = if let Some(score) = manual.score {
            affinity::compare_with_words(&self.db.t[i], &self.db.t[j], &w, score)
        } else {
            self.db.measure(mode, i, j)
        };
        let compared = report
            .values
            .iter()
            .zip(w)
            .filter(|(v, weight)| v.is_some() && *weight > 0)
            .count();
        let total = if report.limited {
            "—".to_owned()
        } else {
            report.label(self.en)
        };
        ui.horizontal(|ui| {
            ui.label(
                egui::RichText::new(total)
                    .strong()
                    .size(34.)
                    .color(ui::AQUA),
            );
            ui.vertical(|ui| {
                ui.strong(if report.limited {
                    self.tr("Datos limitados", "Limited data")
                } else {
                    self.tr("Afinidad estimada", "Estimated affinity")
                });
                ui::muted(
                    ui,
                    format!(
                        "{compared} / 8  {}",
                        self.tr("criterios activos con datos", "active criteria with data")
                    ),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui::action(
                    ui,
                    ic::SLIDERS_HORIZONTAL,
                    self.tr("Ajustar", "Adjust"),
                    false,
                ) {
                    self.open(Affinity)
                }
            });
        });
        if report.limited {
            ui::muted(ui, self.tr(
                "Faltan datos independientes de la grabación. El estilo deducido del género y la época no bastan para otorgar una estrella.",
                "There is too little independent recording data. Style inferred from genre and release dates cannot earn a star on their own."
            ));
            ui.collapsing(
                self.tr("Ver cálculo del catálogo", "Show catalog calculation"),
                |ui| {
                    ui.label(format!(
                        "{:.2}% · {}",
                        report.score,
                        self.tr(
                            "Promedio de los campos disponibles",
                            "Average over available fields"
                        )
                    ));
                },
            );
        } else if songs && report.mass > 0 && !report.star {
            ui::muted(
                ui,
                if report.linked {
                    self.tr(
                        "Coincidencia parcial. Faltan señales musicales para la estrella.",
                        "Relative match. More musical evidence is needed for a star.",
                    )
                } else {
                    self.tr("Los datos coinciden en parte, pero los filtros actuales excluyen esta conexión.", "The current filters exclude this connection even if some individual features match.")
                },
            );
        }
        if self.compare_mode == 2 {
            ui::muted(ui,self.tr("El total promedia los mejores vínculos en ambos sentidos. El desglose muestra la pareja más afín.","The overall score averages the best links in both directions. Details show the strongest pair."));
        }
        if !report.shared.is_empty() {
            let tags = report
                .shared
                .iter()
                .filter(|s| !s.ends_with(" BPM"))
                .map(|s| catalog::term(s, self.en))
                .take(7)
                .collect::<Vec<_>>();
            if !tags.is_empty() {
                ui::muted(ui, tags.join("  ·  "));
            }
        }
        ui.add_space(8.);
        let (a, b) = (&self.db.t[i], &self.db.t[j]);
        for (k, label) in labels(self.en).into_iter().enumerate() {
            let value = report.values[k];
            let enabled = w[k] != 0 && value.is_some();
            let caption = if w[k] == 0 {
                self.tr("Desactivado", "Off").into()
            } else if let Some(n) = value {
                format!("{}%", (100. * n).round() as i32)
            } else {
                self.tr("Sin datos", "No data").into()
            };
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(label).size(13.).strong());
                if songs && value.is_some() {
                    match k {
                        2 => ui::muted(ui, format!("{} / {} BPM", a.bpm, b.bpm)),
                        3 if manual.score.is_some() => {
                            ui::muted(ui, self.tr("Texto privado", "Private text"))
                        }
                        4 => ui::muted(ui, format!("{} / {}", a.year, b.year)),
                        _ => {}
                    }
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(egui::RichText::new(caption).size(13.).color(if enabled {
                        ui::AQUA
                    } else {
                        ui.visuals().weak_text_color()
                    }));
                });
            });
            if enabled {
                let fraction = value.unwrap_or_default() as f32;
                ui.add(
                    egui::ProgressBar::new(fraction)
                        .fill(if report.criteria[k] {
                            ui::AQUA
                        } else {
                            ui::LILAC
                        })
                        .desired_height(4.)
                        .corner_radius(2),
                )
                .on_hover_text(format!(
                    "{} {} / 100",
                    self.tr("Peso", "Weight"),
                    w[k]
                ));
            }
            ui.add_space(3.);
        }
        ui::muted(
            ui,
            self.tr(
                "El promedio ponderado excluye los criterios sin datos.",
                "The weighted average excludes missing criteria.",
            ),
        );
        if !songs {
            return;
        }
        if self.lyric_wait.contains(&i) || self.lyric_wait.contains(&j) {
            ui::muted(
                ui,
                self.tr("Buscando letras en LRCLIB…", "Checking LRCLIB for lyrics…"),
            );
        }
        ui.add_space(6.);
        ui.horizontal_wrapped(|ui| {
            for (side, id) in self.pair.into_iter().enumerate() {
                let name = if side == 0 {
                    self.tr("Acordes de A", "Chords for A")
                } else {
                    self.tr("Acordes de B", "Chords for B")
                };
                if ui::action(ui, ic::GUITAR, name, false) {
                    self.start_edit(id)
                }
            }
        });
        ui.add_space(5.);
        ui.collapsing(self.tr("Comparar letras manualmente","Compare lyrics manually"),|ui|{
            ui::muted(ui,self.tr("Introduce ambos textos para comparar las frecuencias de palabras. Se procesan en este dispositivo y no se guardan.","Enter both texts to compare word frequencies. Processing stays on this device and the words are never saved."));
            let mut changed=false;
            ui.columns(2,|cols|{
                for (side,col) in cols.iter_mut().enumerate() {
                    col.add(egui::Label::new(egui::RichText::new(&self.db.t[self.pair[side]].title).color(accent(side))).truncate());
                    egui::ScrollArea::vertical().max_height(105.).id_salt(("words",side)).show(col,|ui|{
                        changed|=ui.add(egui::TextEdit::multiline(&mut manual.words[side]).id_salt(("private",self.pair,side)).desired_width(f32::INFINITY).desired_rows(4).char_limit(40000)).changed();
                    });
                }
            });
            if ui::action(ui,ic::ERASER,self.tr("Borrar textos","Clear texts"),false){manual.words=Default::default();changed=true}
            if changed {manual.score=affinity::word_affinity(&manual.words[0],&manual.words[1]);ui.ctx().request_repaint()}
            if let Some(score)=manual.score{
                ui.label(format!("{}  {:.1}%",self.tr("Vocabulario","Vocabulary"),score*100.));
            }
        });
        ui.ctx().data_mut(|d| d.insert_temp(manual_id, manual));
    }

    pub(super) fn affinity_panel(&mut self, ui: &mut Ui, entering: bool) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        let orbit = self.is_orbit();
        let accent = self.accent();
        ui.add_space(8.);
        self.dirty |= appearance(
            ui,
            tr("Tema", "Theme"),
            [tr("Clásico", "Classic"), tr("Neón", "Neon")],
            &mut self.db.p.neon,
            true,
        );
        // The first position means round, whereas the theme starts at Classic.
        let mut square = !self.db.p.round_covers;
        if appearance(
            ui,
            tr("Portadas", "Covers"),
            [tr("Circulares", "Round"), tr("Cuadradas", "Square")],
            &mut square,
            false,
        ) {
            self.db.p.round_covers = !square;
            self.dirty = true;
        }
        ui.add_space(4.);
        ui.separator();
        ui.add_space(6.);
        ui.label(R::new(tr("Afinidad musical", "Musical affinity")).font(ui::bold(18.)));
        muted(
            ui,
            if orbit {
                tr(
                    "El bucle usará estos ajustes en el próximo salto de tu órbita.",
                    "The loop uses these settings for the next song in your orbit.",
                )
            } else {
                tr(
                    "Elige qué pesa más al ordenar las canciones.",
                    "Choose what matters most when ranking songs.",
                )
            },
        );
        ui.add_space(4.);
        let mut different = self.db.p.different;
        artist_toggle(
            ui,
            tr("Otro artista", "Different artist"),
            tr(
                "Se aplica de inmediato al próximo salto del bucle.",
                "Applies immediately to the next song in the loop.",
            ),
            &mut different,
            accent,
        );
        self.set_different_artist(different);
        ui.add_space(4.);

        // Manual can also start from an unmodified preset. Remember this
        // choice through repaints and discard it with the draft on close.
        let manual_id = ui.make_persistent_id("manual_weights");
        let mut manual = !entering && ui.data(|d| d.get_temp::<bool>(manual_id).unwrap_or(false));
        let active = affinity::PRESETS.iter().position(|w| *w == self.weights);
        let names = preset_names(en);
        let mut selected = if manual { 5 } else { active.unwrap_or(5) };
        for row in 0..2 {
            ui.horizontal(|ui| {
                let width = (ui.available_width() - 2. * ui.spacing().item_spacing.x) / 3.;
                for k in row * 3..row * 3 + 3 {
                    let label = names.get(k).copied().unwrap_or("Manual");
                    let on = selected == k;
                    let choice =
                        egui::Button::new(R::new(label).font(ui::bold(14.)).color(if on {
                            accent
                        } else {
                            ui::FG
                        }))
                        .corner_radius(12)
                        .stroke(Stroke::new(1., if on { accent } else { OUTLINE }))
                        .fill(if on {
                            accent.gamma_multiply(0.1)
                        } else {
                            TILE
                        });
                    if ui.add_sized([width, 42.], choice).clicked() {
                        manual = k == 5;
                        selected = k;
                        if let Some(weights) = affinity::PRESETS.get(k) {
                            self.weights = *weights;
                        }
                    }
                }
            });
        }
        let hint = match selected {
            0 => tr(
                "Combina estilo, género, ritmo y progresión armónica.",
                "Balances style, genre, rhythm and chord progression.",
            ),
            1 => tr(
                "Prioriza canciones con un tempo parecido.",
                "Favors songs with a similar tempo.",
            ),
            2 => tr(
                "Prioriza progresiones, acordes y estructura.",
                "Favors chord progressions, chords and structure.",
            ),
            3 => tr(
                "Compara las letras disponibles y los temas del catálogo.",
                "Compares available lyrics and catalog themes.",
            ),
            4 => tr(
                "Destaca los instrumentos, el estilo y el género.",
                "Highlights instruments, style and genre.",
            ),
            _ => tr(
                "Ajusta cada criterio de 0 a 100. El 0 lo desactiva.",
                "Set each weight from 0 to 100. Zero turns it off.",
            ),
        };
        muted(ui, hint);
        ui.add_space(14.);
        ui.label(
            R::new(tr(
                "Idioma de las canciones afines",
                "Language of similar songs",
            ))
            .font(ui::bold(14.)),
        );
        let languages = if en {
            [
                "General · any language",
                "Same language as the song",
                "Spanish",
                "English",
                "Spanish or English",
            ]
        } else {
            [
                "General · cualquier idioma",
                "Mismo idioma que la canción",
                "Español",
                "Inglés",
                "Español o inglés",
            ]
        };
        ui.scope(|ui| {
            ui.spacing_mut().interact_size.y = 40.;
            egui::ComboBox::from_id_salt("affinity_language")
                .width(ui.available_width())
                .selected_text(R::new(languages[self.lang as usize]).font(ui::bold(14.)))
                .show_ui(ui, |ui| {
                    for (k, label) in languages.into_iter().enumerate() {
                        ui.selectable_value(&mut self.lang, k as u8, label);
                    }
                });
        });
        if self.lang != 0 {
            muted(
                ui,
                tr(
                    "Se excluyen temas instrumentales y de idioma desconocido.",
                    "Instrumental and unidentified languages are excluded.",
                ),
            );
        }

        let titles = labels(en);
        // The web puts Lyrics before Rhythm. The saved array uses the
        // opposite order, so order only the presentation.
        for pair in [[0, 1], [3, 2], [4, 5], [6, 7]] {
            ui.columns(2, |columns| {
                for (column, k) in columns.iter_mut().zip(pair) {
                    if weight_slider(column, titles[k], &mut self.weights[k], accent) {
                        manual = true;
                    }
                }
            });
        }
        ui.add_space(7.);
        let valid = self.weights.iter().any(|&n| n > 0);
        if !valid {
            ui.colored_label(
                ui::GOLD,
                tr(
                    "Activa al menos un criterio.",
                    "Enable at least one criterion.",
                ),
            );
        }
        ui.horizontal_wrapped(|ui| {
            let apply = if orbit {
                tr("Aplicar", "Apply")
            } else {
                tr("Aplicar al mapa", "Apply to map")
            };
            if ui
                .add_enabled_ui(valid, |ui| action(ui, "", apply, true))
                .inner
            {
                self.db.p.weights = self.weights;
                self.db.p.lang = self.lang;
                self.commit_scoring();
            }
            if ui
                .add(egui::Button::new(tr("Restablecer", "Reset")).frame(false))
                .clicked()
            {
                self.weights = affinity::PRESETS[0];
                self.lang = 0;
                self.set_different_artist(false);
                manual = false;
            }
        });
        ui.data_mut(|d| d.insert_temp(manual_id, manual));
        ui.add_space(6.);
        let mut motion = !self.db.p.reduced;
        if ui
            .checkbox(
                &mut motion,
                tr(
                    "Animar el fondo y las conexiones",
                    "Animate the background and connections",
                ),
            )
            .changed()
        {
            self.db.p.reduced = !motion;
            self.dirty = true;
        }
        if !orbit {
            ui.add_space(5.);
            muted(ui,tr("La estrella llena requiere un mínimo del 50 % y al menos dos criterios musicales. La época solo ayuda a ordenar.","A solid star requires at least 50% affinity and two musical criteria. Era only affects the ranking."));
        }
    }

    fn set_different_artist(&mut self, different: bool) {
        if self.db.p.different == different {
            return;
        }
        self.db.p.different = different;
        self.dirty = true;
        self.refresh_affinity();
    }

    pub(crate) fn refresh_affinity(&mut self) {
        let selected = self.graph.get(self.picked).map(|node| node.view);
        self.override_rows.clear();
        self.rebuild();
        if let Some(pos) = self
            .graph
            .iter()
            .position(|node| Some(node.view) == selected)
        {
            self.picked = pos;
        }
        self.plan();
    }

    fn commit_scoring(&mut self) {
        self.seen.clear();
        self.dirty = true;
        self.refresh_affinity();
        self.back();
    }

    pub(super) fn edit_panel(&mut self, ui: &mut egui::Ui) {
        let t = &self.db.t[self.edit_track];
        ui.label(egui::RichText::new(&t.title).strong().size(21.));
        ui::muted(ui, format!("{}  ·  {}", t.artist, t.album));
        ui.add_space(10.);
        ui::section(ui, self.tr("Secuencia de acordes", "Chord sequence"));
        ui.add(
            egui::TextEdit::singleline(&mut self.edit[0])
                .desired_width(f32::INFINITY)
                .hint_text("G#m  E  B  F#")
                .char_limit(640),
        );
        ui::muted(
            ui,
            self.tr(
                "Se admiten extensiones e inversiones como Emaj7 y G/B.",
                "Extensions and inversions such as Emaj7 and G/B are supported.",
            ),
        );
        ui.add_space(10.);
        ui::section(ui, self.tr("Estructura", "Structure"));
        ui.add(
            egui::TextEdit::singleline(&mut self.edit[1])
                .desired_width(f32::INFINITY)
                .hint_text("I V P C V P C B C O")
                .char_limit(180),
        );
        ui::muted(ui,self.tr("I intro · V verso · P preestribillo · C estribillo · B puente · S instrumental · R refrán · D drop · O cierre","I intro · V verse · P pre-chorus · C chorus · B bridge · S instrumental · R refrain · D drop · O outro"));
        ui.add_space(10.);
        let valid = affinity::validate_composition(&self.edit[0], &self.edit[1]);
        if !valid {
            ui.colored_label(ui::GOLD,self.tr("Revisa la notación. Cada campo admite entre 2 y 48 elementos o puede quedar vacío.","Check the notation. Use 2 to 48 items per field or leave it empty."));
        } else {
            ui::muted(
                ui,
                self.tr(
                    "Deja ambos campos vacíos para restaurar la ficha original.",
                    "Leave both fields empty to restore the original transcription.",
                ),
            );
        }
        ui.add_space(12.);
        ui.horizontal_wrapped(|ui| {
            if ui
                .add_enabled_ui(valid, |ui| {
                    ui::action(ui, ic::CHECK, self.tr("Guardar", "Save"), true)
                })
                .inner
            {
                let t = &mut self.db.t[self.edit_track];
                let chords = self.edit[0].trim().to_owned();
                let form = self.edit[1].trim().to_owned();
                if chords.is_empty() && form.is_empty() {
                    self.db.p.composition.remove(&t.id);
                    (t.chords, t.structure) = catalog::load()
                        .into_iter()
                        .find(|orig| orig.id == t.id)
                        .map(|orig| (orig.chords, orig.structure))
                        .unwrap_or_default();
                } else {
                    self.db
                        .p
                        .composition
                        .insert(t.id.clone(), (chords.clone(), form.clone()));
                    t.chords = chords;
                    t.structure = form;
                }
                self.commit_scoring();
            }
            if ui::action(ui, ic::ERASER, self.tr("Vaciar", "Clear"), false) {
                self.edit = Default::default();
            }
        });
        let t = &self.db.t[self.edit_track];
        if !t.sources.is_empty() {
            ui.add_space(14.);
            ui::section(ui, self.tr("Fuentes de la edición", "Edition sources"));
            for source in &t.sources {
                if let Ok(url) = url::Url::parse(source) {
                    if url.scheme() == "https" {
                        ui.hyperlink_to(url.host_str().unwrap_or(source), source);
                    }
                }
            }
        }
    }
}
#[test]
fn scoring_panels_fit_english_and_spanish() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    let a = app.db.search("The Scientist Coldplay")[0];
    let b = app.db.search("Trouble Coldplay")[0];
    app.compare(a, b);
    app.start_edit(a);
    app.back();
    for english in [false, true] {
        app.en = english;
        for which in [Compare, Affinity, Edit] {
            let input = egui::RawInput {
                screen_rect: Some(egui::Rect::from_min_size(
                    egui::Pos2::ZERO,
                    egui::vec2(512., 1000.),
                )),
                ..Default::default()
            };
            let output = ctx.run(input, |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    let width = ui.available_width();
                    match which {
                        Compare => app.compare_panel(ui),
                        Affinity => app.affinity_panel(ui, true),
                        Edit => app.edit_panel(ui),
                        _ => {}
                    }
                    assert!(ui.min_rect().width() <= width + 1.);
                });
            });
            assert!(output.shapes.len() > 8);
        }
    }
}
