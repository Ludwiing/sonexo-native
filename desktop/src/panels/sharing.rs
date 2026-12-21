use super::*;
use egui_phosphor::regular as ic;

mod queue;

#[derive(Clone)]
struct Preview {
    key: egui::Id,
    result: Option<Result<egui::TextureHandle, String>>,
}

impl Sonexo {
    pub(crate) fn share_panel(&mut self, ui: &mut egui::Ui) {
        if self.exporting {
            let progress = self.progress.load(Ordering::Acquire);
            if progress <= 100 {
                ui.add(egui::ProgressBar::new(progress as f32 / 100.).show_percentage());
                if ui::action(ui, ic::X, self.tr("Cancelar video", "Cancel video"), false) {
                    self.progress.store(usize::MAX, Ordering::Release);
                }
            } else {
                ui.horizontal(|ui| {
                    ui.spinner();
                    ui::muted(ui, self.tr("Procesando…", "Working…"));
                });
            }
            return;
        }
        let mut map = self.snapshot();
        if self.view == Orbit
            && (!map.tracks.is_empty()
                || !self.db.p.albums.is_empty()
                || self.orbit_share.preview.is_some())
        {
            self.public_orbit_panel(ui, &map.tracks);
            ui.separator();
            if map.tracks.is_empty() {
                return;
            }
        }
        if map.tracks.is_empty() {
            ui::muted(
                ui,
                self.tr(
                    "Añade canciones para compartir este mapa.",
                    "Add songs to share this map.",
                ),
            );
            return;
        }
        if matches!(
            self.view,
            Genre(_) | Album(_) | Artist(_) | Tracks(_) | Top(_)
        ) {
            ui::muted(
                ui,
                self.tr(
                    "Se compartirán las canciones que representan cada nodo.",
                    "The songs representing each node will be shared.",
                ),
            );
        }
        ui::section(
            ui,
            if self.view == Orbit {
                self.tr("Nombre privado para la biblioteca", "Private library name")
            } else {
                self.tr("Nombre de la galaxia", "Galaxy name")
            },
        );
        ui.add(
            egui::TextEdit::singleline(&mut self.list_title)
                .desired_width(f32::INFINITY)
                .char_limit(80),
        );
        map.name = self.list_title.trim().to_owned();
        if map.name.is_empty() {
            map.name = map.tracks[0].title.chars().take(80).collect();
        }
        if let Err(err) = share::validate(&map) {
            ui::muted(ui, err);
            return;
        }
        ui.horizontal_wrapped(|ui| {
            if ui::action(
                ui,
                ic::BOOKMARK,
                self.tr("Guardar en biblioteca", "Save to library"),
                true,
            ) {
                let same = |m: &&mut share::Map| {
                    m.orbit == map.orbit
                        && m.tracks
                            .iter()
                            .map(|t| &t.id)
                            .eq(map.tracks.iter().map(|t| &t.id))
                };
                if let Some(existing) = self.db.p.maps.iter_mut().find(same) {
                    *existing = map.clone();
                } else {
                    self.db.p.maps.push(map.clone());
                }
                self.dirty = true;
                self.note(self.tr("Galaxia guardada", "Galaxy saved"));
            }
            if ui::action(
                ui,
                ic::FILE_ARROW_DOWN,
                self.tr("Archivo local", "Local file"),
                false,
            ) {
                if let Some(path) = rfd::FileDialog::new()
                    .add_filter("Sonexo", &["sonexo"])
                    .set_file_name("galaxy.sonexo")
                    .save_file()
                {
                    match share::save(&path, &map) {
                        Ok(()) => self.note(self.tr("Archivo guardado", "File saved")),
                        Err(e) => self.note(e),
                    }
                }
            }
        });
        self.share_queue_panel(ui, &map);
        if !map.orbit {
            ui::section(ui, self.tr("Enlace público", "Public link"));
            ui::muted(ui,self.tr("Se publicarán la canción y hasta ocho conexiones en Sonexo. Cualquiera con el enlace podrá abrirlas. El nombre privado queda fuera.","The song and up to eight connections will be published on Sonexo. Anyone with the link can open them. Your private title stays local."));
            if !self.link.is_empty() {
                ui.horizontal_wrapped(|ui| {
                    // A self-contained link can be long. Show its start only.
                    ui.label(ui::short(&self.link, 64)).on_hover_text(self.tr(
                        "Cualquiera puede abrir este enlace en sonexo.app y escuchar la órbita.",
                        "Anyone can open this link on sonexo.app and listen to the orbit.",
                    ));
                    if ui::action(ui, ic::COPY, self.tr("Copiar", "Copy"), false) {
                        ui.ctx().copy_text(self.link.clone());
                        self.note(self.tr("Enlace copiado", "Link copied"));
                    }
                });
            } else if self.db.p.offline {
                // The map travels inside the link, so no connection is needed.
                if ui::action(ui, ic::LINK, self.tr("Copiar enlace", "Copy link"), true) {
                    match share::fragment_link(&map) {
                        Ok(link) => {
                            ui.ctx().copy_text(link.clone());
                            self.link = link;
                            self.note(self.tr("Enlace copiado", "Link copied"));
                        }
                        Err(e) => self.note(e),
                    }
                }
            } else if ui::action(
                ui,
                ic::LINK,
                self.tr("Publicar y copiar enlace", "Publish and copy link"),
                true,
            ) {
                self.exporting = true;
                self.progress = Arc::new(AtomicUsize::new(usize::MAX - 1));
                self.job(move || Reply::Link(share::share_link(&map)));
                return;
            }
        }
        ui::section(
            ui,
            self.tr(
                "Historia vertical  ·  1080 × 1920",
                "Portrait story  ·  1080 × 1920",
            ),
        );
        // A segmented pill like the web's story format control.
        egui::Frame::new()
            .fill(ui::CHIP)
            .stroke(egui::Stroke::new(1.0_f32, ui::CHIP_LINE))
            .corner_radius(24)
            .inner_margin(4)
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 3.;
                    let fill = ui.visuals().widgets.active.bg_fill;
                    for (i, (name, color)) in [
                        ("Solar", [255, 129, 157]),
                        ("Aurora", [110, 246, 247]),
                        ("Coral", [255, 200, 110]),
                    ]
                    .into_iter()
                    .enumerate()
                    {
                        let dot = egui::Color32::from_rgb(color[0], color[1], color[2]);
                        let on = self.palette == i;
                        let text = egui::RichText::new(format!("     {name}"))
                            .size(14.)
                            .color(if on { egui::Color32::WHITE } else { dot });
                        let button = egui::Button::new(if on { text.strong() } else { text })
                            .corner_radius(20)
                            .min_size(egui::vec2(0., 32.))
                            .fill(if on { fill } else { egui::Color32::TRANSPARENT })
                            .stroke(egui::Stroke::NONE);
                        let response = ui.add(button);
                        // Paint the color dot: the UI font has no filled circle.
                        ui.painter().circle_filled(
                            response.rect.left_center() + egui::vec2(17., 0.),
                            4.5,
                            if on { egui::Color32::WHITE } else { dot },
                        );
                        if response.clicked() {
                            self.palette = i;
                        }
                    }
                });
            });
        self.story_preview(ui, &map);
        ui.horizontal_wrapped(|ui| {
            if ui::action(ui, ic::IMAGE, self.tr("Guardar JPG", "Save JPG"), false) {
                self.export_story(map.clone(), false);
            }
            if ui::action(
                ui,
                ic::FILM_STRIP,
                self.tr("Guardar MP4 · 15 s", "Save MP4 · 15 s"),
                true,
            ) {
                self.export_story(map.clone(), true);
            }
        });
        ui::muted(ui,self.tr("MP4 requiere FFmpeg con libx264. El video sale sin audio salvo que elijas un archivo autorizado.","MP4 needs FFmpeg with libx264. Videos are silent unless you choose an authorized audio file."));
        if let Some(clip) = &self.clip {
            let file = clip
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            ui.horizontal_wrapped(|ui| {
                ui.label(file);
                let prefix = self.tr("Inicio  ", "Start  ");
                ui.add(
                    egui::DragValue::new(&mut self.offset)
                        .speed(0.1)
                        .range(0.0..=86_400.0)
                        .prefix(prefix)
                        .suffix(" s"),
                );
                if ui::action(ui, ic::X, self.tr("Quitar", "Remove"), false) {
                    self.clip = None;
                    self.offset = 0.;
                }
            });
        } else if ui::action(
            ui,
            ic::MUSIC_NOTE,
            self.tr("Elegir audio autorizado", "Choose authorized audio"),
            false,
        ) {
            self.clip = rfd::FileDialog::new()
                .add_filter(
                    "Audio",
                    &["wav", "mp3", "flac", "ogg", "aac", "m4a", "aiff"],
                )
                .pick_file();
            self.offset = 0.;
        }
    }

    fn public_orbit_panel(&mut self, ui: &mut Ui, songs: &[Track]) {
        let en = self.en;
        let tr = |es: &'static str, en_text: &'static str| if en { en_text } else { es };
        section(ui, tr("Compartir Mi Órbita", "Share My Orbit"));
        let state = &mut self.orbit_share;
        if let Some(result) = &state.result {
            match result.get() {
                None => {
                    ui.spinner();
                    muted(
                        ui,
                        tr("Publicando en sonexo.app…", "Publishing on sonexo.app…"),
                    );
                    return;
                }
                Some(Ok(url)) => {
                    ui.label(url);
                    if action(ui, ic::COPY, tr("Copiar enlace", "Copy link"), true) {
                        ui.ctx().copy_text(url.clone());
                        self.note(tr("Enlace copiado", "Link copied"));
                    }
                    return;
                }
                Some(Err(_)) => {
                    muted(
                        ui,
                        tr(
                            "Sonexo no confirmó la publicación. Puedes reintentarlo.",
                            "Publication was not confirmed by Sonexo. You can try again.",
                        ),
                    );
                }
            }
        }
        if self.db.p.offline {
            muted(
                ui,
                tr(
                    "Desactiva el modo sin conexión para publicar.",
                    "Turn off offline mode to publish.",
                ),
            );
            return;
        }
        muted(ui, tr(
            "Cualquiera con el enlace podrá ver y guardar tus canciones y álbumes, incluidas las más escuchadas. El alias, el orden y las portadas serán públicos. El enlace es permanente. Tu cuenta y los contadores quedan privados.",
            "Anyone with the link can explore and save your songs and albums, including frequently played music. The alias, order and covers will be public. The link is permanent. Your account and counts stay private."
        ));
        if let Some(draft) = state.preview.clone() {
            ui.strong(format!(
                "{} · {} {} · {} {}",
                draft.alias,
                draft.songs.len(),
                tr("canciones", "songs"),
                draft.albums.len(),
                tr("álbumes", "albums")
            ));
            egui::ScrollArea::vertical()
                .id_salt("public-orbit-review")
                .max_height(128.)
                .show(ui, |ui| {
                    for title in &draft.songs {
                        ui.label(title);
                    }
                    for title in &draft.albums {
                        ui.label(format!("{} · {title}", tr("Álbum", "Album")));
                    }
                });
            ui.horizontal_wrapped(|ui| {
                if action(ui, ic::X, tr("Volver", "Back"), false) {
                    state.preview = None;
                    state.result = None;
                } else if action(
                    ui,
                    ic::SHARE,
                    tr(
                        "Confirmar y publicar en Sonexo",
                        "Confirm and publish on Sonexo",
                    ),
                    true,
                ) {
                    let result = Arc::new(std::sync::OnceLock::new());
                    state.result = Some(result.clone());
                    let ctx = ui.ctx().clone();
                    std::thread::spawn(move || {
                        let _ = result.set(draft.publish());
                        ctx.request_repaint();
                    });
                }
            });
            return;
        }
        ui.label(tr("Alias público opcional", "Optional public name"));
        if ui
            .add(
                egui::TextEdit::singleline(&mut state.alias)
                    .hint_text("Guest")
                    .char_limit(32),
            )
            .changed()
        {
            state.error = None;
        }
        if action(
            ui,
            ic::EYE,
            tr("Revisar antes de publicar", "Review before publishing"),
            false,
        ) {
            let mut seen = HashSet::new();
            let albums = self
                .db
                .ids_for(&self.db.p.albums)
                .into_iter()
                .map(|i| &self.db.t[i])
                .filter(|t| seen.insert(album_key(t)))
                .collect::<Vec<_>>();
            match share::OrbitPreview::prepare(songs, &albums, self.orbit_mode, &state.alias) {
                Ok(preview) => {
                    state.error = None;
                    state.preview = Some(Arc::new(preview));
                }
                Err(e) => state.error = Some(e),
            }
        }
        if let Some(error) = state.error.as_ref() {
            muted(ui, error);
        }
    }

    fn share_art(&self, map: &share::Map) -> HashMap<String, image::RgbaImage> {
        let mut out = HashMap::new();
        let rows = map.tracks.iter().take(9).chain(
            self.graph
                .iter()
                .filter_map(|n| n.track.map(|i| &self.db.t[i])),
        );
        for t in rows {
            if out.len() >= 48 {
                break;
            }
            if let Some(art) = self.pixels.get(&t.cover) {
                out.entry(t.cover.clone()).or_insert_with(|| art.clone());
            }
        }
        out
    }

    fn story_preview(&self, ui: &mut egui::Ui, map: &share::Map) {
        let id = egui::Id::new("sonexo-story-preview");
        let key = egui::Id::new((
            self.en,
            self.palette,
            map.weights,
            map.orbit,
            map.tracks.len(),
            map.tracks
                .iter()
                .zip(&map.scores)
                .take(9)
                .map(|(t, s)| (&t.id, s.to_bits(), self.pixels.contains_key(&t.cover)))
                .collect::<Vec<_>>(),
        ));
        let preview = ui
            .data(|d| d.get_temp::<Preview>(id))
            .filter(|v| v.key == key);
        match preview {
            Some(Preview { result: None, .. }) => {
                ui.spinner();
            }
            Some(Preview {
                result: Some(result),
                ..
            }) => {
                if ui::action(
                    ui,
                    ic::X,
                    self.tr("Ocultar vista previa", "Hide preview"),
                    false,
                ) {
                    ui.data_mut(|d| d.remove::<Preview>(id));
                }
                match result {
                    Ok(tex) => {
                        ui.vertical_centered(|ui| ui.image((tex.id(), egui::vec2(216., 384.))));
                    }
                    Err(e) => ui::muted(ui, e),
                }
            }
            None => {
                if ui::action(ui, ic::EYE, self.tr("Vista previa", "Preview"), false) {
                    ui.data_mut(|d| d.insert_temp(id, Preview { key, result: None }));
                    let (ctx, en, palette, map, art) = (
                        ui.ctx().clone(),
                        self.en,
                        self.palette,
                        map.clone(),
                        self.share_art(map),
                    );
                    std::thread::spawn(move || {
                        share::set_english(en);
                        let result = share::preview_with(&map, palette, &art).map(|img| {
                            let frame = egui::ColorImage::from_rgb(
                                [img.width() as usize, img.height() as usize],
                                img.as_raw(),
                            );
                            ctx.load_texture("story", frame, egui::TextureOptions::LINEAR)
                        });
                        ctx.data_mut(|d| {
                            if d.get_temp::<Preview>(id).is_some_and(|v| v.key == key) {
                                d.insert_temp(
                                    id,
                                    Preview {
                                        key,
                                        result: Some(result),
                                    },
                                );
                            }
                        });
                        ctx.request_repaint();
                    });
                }
            }
        }
    }

    fn export_story(&mut self, map: share::Map, video: bool) {
        if self.exporting {
            return;
        }
        let ext = if video { "mp4" } else { "jpg" };
        let Some(path) = rfd::FileDialog::new()
            .add_filter(if video { "MP4" } else { "JPEG" }, &[ext])
            .set_file_name(format!("sonexo.{ext}"))
            .save_file()
        else {
            return;
        };
        let pixels = self.share_art(&map);
        let en = self.en;
        let palette = self.palette;
        let offset = self.offset;
        let clip = if video { self.clip.take() } else { None };
        let progress = Arc::new(AtomicUsize::new(if video { 0 } else { usize::MAX - 1 }));
        self.progress = progress.clone();
        self.exporting = true;
        self.job(move || {
            share::set_english(en);
            let r = if video {
                share::video_with(
                    &path,
                    &map,
                    palette,
                    clip.as_deref().map(|p| (p, offset)),
                    &progress,
                    &pixels,
                )
            } else {
                share::image_with(&path, &map, palette, &pixels)
            };
            Reply::Export(r.map(|()| {
                format!(
                    "{} · {}",
                    if en { "Saved" } else { "Guardado" },
                    path.display()
                )
            }))
        });
    }

    pub(crate) fn import_panel(&mut self, ui: &mut egui::Ui) {
        ui::section(
            ui,
            self.tr(
                "Órbita, galaxia o lista de YouTube",
                "Orbit, galaxy or YouTube playlist",
            ),
        );
        ui::muted(ui,self.tr("Pega un enlace de Sonexo o una lista pública o no listada de YouTube o YouTube Music. Se importan hasta 100 videos, respetando el primer orden de aparición.","Paste a Sonexo link or a public or unlisted YouTube or YouTube Music playlist. Import up to 100 videos in first-seen order."));
        let response = ui.add(
            egui::TextEdit::singleline(&mut self.input)
                .desired_width(f32::INFINITY)
                .hint_text("https://…"),
        );
        let enter = response.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
        let link = self.input.trim().to_string();
        let fragment = link.starts_with("#g=")
            || link.starts_with("https://www.sonexo.app/#g=")
            || link.starts_with("https://sonexo.app/#g=");
        let enabled = !link.is_empty() && (fragment || !self.db.p.offline);
        let clicked = ui
            .add_enabled_ui(enabled, |ui| {
                ui::action(
                    ui,
                    ic::LINK,
                    self.tr("Importar enlace", "Import link"),
                    true,
                )
            })
            .inner;
        if enabled && (clicked || enter) {
            self.input.clear();
            if fragment {
                let t = self.db.t.clone();
                self.job(move || Reply::Map(share::fetch(&link, &t)));
                self.close()
            } else {
                self.import_url(link)
            }
            return;
        }
        if self.db.p.offline {
            ui::muted(
                ui,
                self.tr(
                    "Sin conexión. Puedes abrir un archivo o un enlace con #g=.",
                    "Offline. Open a file or a link with #g=.",
                ),
            );
        }
        ui::section(ui, self.tr("Archivo de galaxia", "Galaxy file"));
        if ui::action(
            ui,
            ic::FOLDER_OPEN,
            self.tr("Abrir archivo .sonexo", "Open .sonexo file"),
            false,
        ) {
            if let Some(path) = rfd::FileDialog::new()
                .add_filter("Sonexo", &["sonexo", "json"])
                .pick_file()
            {
                self.job(move || Reply::Map(share::load(&path)));
                self.close();
            }
        }
    }

    pub(crate) fn cast_panel(&mut self, ui: &mut egui::Ui) {
        ui::section(ui, self.tr("Segunda pantalla", "Second display"));
        ui::muted(
            ui,
            self.tr(
                "Mueve la ventana del mapa a otro monitor. El audio sigue en este equipo.",
                "Move the map window to another monitor. Audio stays on this computer.",
            ),
        );
        if ui::action(
            ui,
            ic::MONITOR,
            if self.mirror {
                self.tr("Cerrar ventana", "Close window")
            } else {
                self.tr("Abrir ventana del mapa", "Open map window")
            },
            false,
        ) {
            self.mirror = !self.mirror;
            if self.mirror {
                self.close();
                return;
            }
        }
        ui::section(ui, "Sonexo TV");
        ui::muted(ui,self.tr("Con ambos dispositivos en la misma red, abre sonexo.app/tv en el televisor. La TV recibirá el mapa de canciones o álbumes y el progreso de reproducción, sin audio.","On the same network, open sonexo.app/tv on your TV. Song or album maps and playback progress are sent without audio."));
        if self.tv.active() {
            ui.label(self.tv.status(self.en));
            if ui::action(ui, ic::X, self.tr("Desconectar", "Disconnect"), false) {
                self.tv.disconnect();
                self.pin.clear();
            }
        } else if self.db.p.offline {
            ui::muted(
                ui,
                self.tr(
                    "Desactiva el modo sin conexión para vincular una TV.",
                    "Turn off offline mode to pair a TV.",
                ),
            );
        } else {
            let response = ui.add(
                egui::TextEdit::singleline(&mut self.pin)
                    .hint_text("00000 00000")
                    .char_limit(20),
            );
            let enter = response.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
            if ui::action(ui, ic::BROADCAST, self.tr("Vincular TV", "Pair TV"), true) || enter {
                self.tv.connect(self.pin.trim());
                if self.tv.active() {
                    self.pin.clear()
                }
            }
            ui::muted(ui, self.tv.status(self.en));
        }
    }
}

#[cfg(test)]
mod orbit_tests {
    use super::*;

    #[test]
    fn public_name_is_opt_in_and_draft_is_scoped_to_the_dialog() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.db.p.name = "private-login".into();
        app.db.stat_mut(0).saved = true;
        app.go(Orbit);
        app.open(Share);
        assert!(app.orbit_share.alias.is_empty());
        assert!(app.orbit_share.preview.is_none() && app.orbit_share.result.is_none());
        let draft =
            share::OrbitPreview::prepare(&app.snapshot().tracks, &[], 0, &app.orbit_share.alias)
                .unwrap();
        assert_eq!(draft.alias, "Guest");
        app.orbit_share.preview = Some(Arc::new(draft));
        app.orbit_share.alias = "Public".into();
        app.close();
        assert!(app.orbit_share.alias.is_empty() && app.orbit_share.preview.is_none());
    }
}
