//! The editor owns drafts. Applying weights changes the map and next track,
//! while manual lyric comparisons never change a recommendation.
use super::*;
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
        let total = if report.mass == 0 {
            "—".to_owned()
        } else {
            format!("{}%", report.score.round() as u32)
        };
        ui.horizontal(|ui| {
            ui.label(
                egui::RichText::new(total)
                    .strong()
                    .size(34.)
                    .color(ui::AQUA),
            );
            ui.vertical(|ui| {
                ui.strong(self.tr("Afinidad estimada", "Estimated affinity"));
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

    pub(super) fn affinity_panel(&mut self, ui: &mut egui::Ui) {
        let presets = preset_names(self.en);
        ui::section(ui, self.tr("Perfil musical", "Music profile"));
        ui.horizontal_wrapped(|ui| {
            for (i, weights) in affinity::PRESETS.iter().enumerate() {
                if ui
                    .selectable_label(self.weights == *weights, presets[i])
                    .clicked()
                {
                    self.weights = *weights
                }
            }
        });
        ui.add_space(8.);
        let manual = !affinity::PRESETS.contains(&self.weights);
        ui::section(
            ui,
            if manual {
                self.tr("Pesos · Manual", "Weights · Manual")
            } else {
                self.tr("Pesos", "Weights")
            },
        );
        for (k, name) in labels(self.en).into_iter().enumerate() {
            ui.push_id(k, |ui| {
                ui.horizontal(|ui| {
                    let size = ui.available_width();
                    let width = (size * 0.42).min(185.);
                    ui.add_sized(
                        [width, 22.],
                        egui::Label::new(egui::RichText::new(name).size(13.))
                            .truncate()
                            .halign(egui::Align::LEFT),
                    );
                    ui.spacing_mut().slider_width = (size - width - 68.).max(80.);
                    ui.add(egui::Slider::new(&mut self.weights[k], 0..=100).trailing_fill(true))
                        .on_hover_text(name);
                });
            });
        }
        ui::muted(
            ui,
            self.tr(
                "Un peso de cero desactiva el criterio. Los demás pesos se comparan entre sí.",
                "Set a weight to zero to disable it. All other weights are relative.",
            ),
        );
        ui.add_space(10.);
        ui::section(ui, self.tr("Idioma de las canciones", "Song language"));
        let options = if self.en {
            ["Any", "Same", "Spanish", "English", "ES or EN"]
        } else {
            ["Todos", "Mismo", "Español", "Inglés", "ES o EN"]
        };
        ui.horizontal_wrapped(|ui| {
            for (i, name) in options.into_iter().enumerate() {
                ui.selectable_value(&mut self.lang, i as u8, name);
            }
        });
        if self.lang != 0 {
            ui::muted(
                ui,
                self.tr(
                    "Se excluyen temas instrumentales y de idioma desconocido.",
                    "Instrumental and unidentified languages are excluded.",
                ),
            );
        }
        ui.add_space(8.);
        let label = self.tr("Artista diferente", "Different artist");
        ui.checkbox(&mut self.different, label);
        ui::muted(
            ui,
            self.tr(
                "El bucle evita al intérprete actual. La cola manual tiene prioridad.",
                "The loop skips the current artist. The manual queue has priority.",
            ),
        );
        ui.add_space(12.);
        let valid = self.weights.iter().any(|&n| n > 0);
        if !valid {
            ui.colored_label(
                ui::GOLD,
                self.tr(
                    "Activa al menos un criterio.",
                    "Enable at least one criterion.",
                ),
            );
        }
        ui.horizontal_wrapped(|ui| {
            if ui
                .add_enabled_ui(valid, |ui| {
                    ui::action(ui, ic::CHECK, self.tr("Aplicar", "Apply"), true)
                })
                .inner
            {
                self.db.p.weights = self.weights;
                self.db.p.lang = self.lang;
                self.db.p.different = self.different;
                self.commit_scoring();
            }
            if ui::action(
                ui,
                ic::ARROW_COUNTER_CLOCKWISE,
                self.tr("Restablecer", "Reset"),
                false,
            ) {
                self.weights = affinity::PRESETS[0];
                self.lang = 0;
                self.different = false;
            }
        });
    }

    fn commit_scoring(&mut self) {
        self.seen.clear();
        self.override_rows.clear();
        self.dirty = true;
        self.rebuild();
        self.plan();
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
                        Affinity => app.affinity_panel(ui),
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
