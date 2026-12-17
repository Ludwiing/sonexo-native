//! Media settings belong to the chosen recording even if transport advances.
use super::*;
use egui_phosphor::regular as ic;

impl Sonexo {
    pub(crate) fn open_media(&mut self, i: usize) {
        self.edit_track = i;
        self.open(Media);
        self.video_input = self.db.t[i].youtube.clone();
    }

    pub(crate) fn google_youtube(&mut self) {
        if self.db.p.offline {
            self.note(self.tr("Desactiva el modo sin conexión.", "Turn off offline mode."));
            return;
        }
        if !cfg!(test) {
            self.job(|| Reply::YouTubeAccount(browser::open_account(youtube::ACCOUNT).is_ok()));
        }
        self.note(self.tr(
            "Elige tu cuenta de YouTube en el navegador.",
            "Choose your YouTube account in the browser.",
        ));
    }

    pub(crate) fn listen_video(&mut self, i: usize, source: youtube::Source) {
        if self.db.p.offline {
            return;
        }
        self.choose_video(source);
        self.failures = 0;
        self.close();
        self.play(i);
    }

    fn media_heading(&mut self, ui: &mut egui::Ui, i: usize) {
        ui.horizontal(|ui| {
            self.draw_track(ui, i, 58.);
            ui.add_space(5.);
            let t = &self.db.t[i];
            ui.vertical(|ui| {
                ui.spacing_mut().item_spacing.y = 3.;
                ui.label(egui::RichText::new(ui::short(&t.title, 40)).heading());
                let album = if t.album.is_empty() {
                    t.artist.clone()
                } else {
                    format!("{}   /   {}", t.artist, t.album)
                };
                ui::muted(ui, ui::short(&album, 54));
            });
        });
    }

    pub(super) fn media_panel(&mut self, ui: &mut egui::Ui) {
        let i = self.edit_track;
        let id = self.db.t[i].id.clone();
        let online = !self.db.p.offline;
        self.media_heading(ui, i);
        let attached = self.db.p.files.get(&id).cloned();
        let inside = cfg!(any(target_os = "linux", target_os = "macos"));
        ui::section(
            ui,
            if inside {
                self.tr("Reproducir en Sonexo", "Play in Sonexo")
            } else {
                self.tr("Canción completa en el navegador", "Full song in browser")
            },
        );
        ui.add_enabled_ui(online, |ui| {
            ui.horizontal_wrapped(|ui| {
                for source in [youtube::Source::YouTube, youtube::Source::Music] {
                    if inside && source == youtube::Source::Music {
                        continue;
                    }
                    if ui::action(
                        ui,
                        ic::YOUTUBE_LOGO,
                        source.label(),
                        self.video_service().is_some_and(|s| inside || s == source),
                    ) {
                        self.listen_video(i, source);
                    }
                }
                if ui::action(
                    ui,
                    ic::GOOGLE_LOGO,
                    self.tr("Cuenta de Google", "Google account"),
                    false,
                ) {
                    self.open(WebProfile);
                }
            });
        });
        if self.panel != Some(Media) {
            return;
        }
        if inside {
            ui::muted(ui,self.tr("YouTube se reproduce aquí y se guarda como fuente. Puedes pegar un enlace de YouTube Music en Video de YouTube. La sesión del navegador se mantiene aparte.","YouTube plays here and stays selected. Paste a YouTube Music link under YouTube video. The browser session stays separate."));
        } else {
            ui::muted(
                ui,
                self.tr(
                    "Elige un servicio para abrir la canción y usarlo en las siguientes.",
                    "Select a service to open this song and use it for the next ones.",
                ),
            );
        }
        ui::section(ui, self.tr("Fuente de reproducción", "Playback source"));
        ui.horizontal_wrapped(|ui| {
            let source = if attached.is_some() {
                self.tr("Archivo local", "Local file")
            } else {
                self.tr("Muestra de Apple", "Apple preview")
            };
            let icon = if attached.is_some() {
                ic::FILE_AUDIO
            } else {
                ic::APPLE_LOGO
            };
            if ui
                .selectable_label(
                    !self.spotify && self.video_service().is_none(),
                    format!("{icon}  {source}"),
                )
                .clicked()
            {
                self.spotify = false;
                self.db.p.youtube_player = None;
                self.dirty = true;
            }
            ui.add_enabled_ui(online && connect::available(), |ui| {
                if ui
                    .selectable_label(
                        self.spotify,
                        format!("{}  Spotify Connect", ic::SPOTIFY_LOGO),
                    )
                    .clicked()
                {
                    self.spotify = true;
                    self.db.p.youtube_player = None;
                    self.dirty = true;
                }
            });
            let enabled = online || attached.is_some();
            ui.add_enabled_ui(enabled, |ui| {
                if ui::action(ui, ic::PLAY, self.tr("Reproducir ahora", "Play now"), true) {
                    self.failures = 0;
                    if self.video_service().is_some() {
                        self.close();
                    }
                    self.play(i)
                }
            });
        });
        if !online {
            ui::muted(
                ui,
                self.tr(
                    "Sin conexión. Puedes escuchar los archivos vinculados.",
                    "Offline. Linked files are available.",
                ),
            )
        } else if let Some(service) = self.video_service() {
            ui::muted(
                ui,
                format!(
                    "{} · {}",
                    if inside { "YouTube" } else { service.label() },
                    if inside {
                        self.tr("En Sonexo", "In Sonexo")
                    } else {
                        self.tr("En el navegador", "In browser")
                    }
                ),
            );
        } else if self.spotify {
            ui::muted(ui,self.tr("Usa tu dispositivo activo de Spotify Premium. Selecciona Reproducir ahora para iniciar esta pista.","Uses your active Spotify Premium device. Choose Play now to start this track."))
        } else if attached.is_none() {
            ui::muted(ui,self.tr("Las muestras dependen de la edición y del país. Vincula la canción completa para escucharla sin conexión.","Previews depend on the edition and region. Link your full track for offline listening."))
        }
        ui.horizontal_wrapped(|ui| {
            if ui::action(
                ui,
                ic::FOLDER_OPEN,
                if attached.is_none() {
                    self.tr("Vincular archivo", "Link audio file")
                } else {
                    self.tr("Cambiar archivo", "Change file")
                },
                false,
            ) {
                let file = rfd::FileDialog::new()
                    .add_filter(
                        "Audio",
                        &[
                            "mp3", "m4a", "aac", "flac", "wav", "ogg", "oga", "aiff", "aif", "alac",
                        ],
                    )
                    .pick_file();
                if let Some(path) = file {
                    if let Some(path) = path.to_str() {
                        self.db.p.files.insert(id.clone(), path.into());
                        self.spotify = false;
                        self.db.p.youtube_player = None;
                        self.dirty = true;
                        self.plan();
                        self.note(
                            self.tr("Archivo vinculado a la canción", "File linked to this song"),
                        );
                    } else {
                        self.note(
                            self.tr("El nombre del archivo no es válido", "Invalid file name"),
                        )
                    }
                }
            }
            if let Some(file) = attached.as_ref() {
                let name = std::path::Path::new(file)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(file);
                if ui::glyph(
                    ui,
                    ic::LINK_BREAK,
                    self.tr(
                        "Desvincular sin borrar el archivo",
                        "Unlink without deleting the file",
                    ),
                    false,
                ) {
                    self.db.p.files.remove(&id);
                    self.dirty = true;
                    self.plan();
                }
                ui.label(egui::RichText::new(ui::short(name, 28)).color(ui::AQUA))
                    .on_hover_text(file);
            } else if ui::action(ui, ic::MICROPHONE_STAGE, self.tr("Letra", "Lyrics"), false) {
                self.open(Lyrics)
            }
        });

        ui::section(ui, "Spotify Connect");
        let available = connect::available();
        if available {
            ui::muted(
                ui,
                self.tr(
                    "Sesión disponible en este dispositivo.",
                    "Session available on this device.",
                ),
            );
        } else if !connect::configured() {
            ui::muted(ui,self.tr("Para conectar Spotify, configura SONEXO_SPOTIFY_CLIENT_ID. Puedes abrir canciones en la app externa sin iniciar sesión aquí.","Set SONEXO_SPOTIFY_CLIENT_ID to connect Spotify. External links work without signing in here."));
        }
        ui.horizontal_wrapped(|ui| {
            if online && connect::configured() {
                ui.add_enabled_ui(!self.exporting, |ui| {
                    if ui::action(ui, ic::SIGN_IN, self.tr("Iniciar sesión", "Sign in"), false) {
                        self.start_login(false)
                    }
                    if ui::action(
                        ui,
                        ic::PLAYLIST,
                        self.tr("Autorizar listas privadas", "Allow private playlists"),
                        false,
                    ) {
                        self.start_login(true)
                    }
                });
            }
            if available
                && ui::action(
                    ui,
                    ic::SIGN_OUT,
                    self.tr("Desconectar", "Disconnect"),
                    false,
                )
            {
                if self.audio.is_spotify() {
                    self.audio.stop();
                    self.candidate = None
                }
                self.spotify = false;
                connect::logout();
            }
        });

        ui::section(ui, self.tr("Video de YouTube", "YouTube video"));
        let placeholder = self.tr("Enlace o ID del video", "Video URL or ID");
        ui.add(
            egui::TextEdit::singleline(&mut self.video_input)
                .hint_text(placeholder)
                .char_limit(2048)
                .desired_width(f32::INFINITY),
        );
        ui.horizontal_wrapped(|ui| {
            if ui::action(ui, ic::CHECK, self.tr("Usar video", "Use video"), false) {
                if let Some(video) = services::video_id(&self.video_input) {
                    self.video_input = video.clone();
                    self.db.t[i].youtube = video.clone();
                    self.db.p.videos.insert(id.clone(), video);
                    self.dirty = true;
                    self.note(self.tr("Video guardado", "Video saved"))
                } else {
                    self.note(self.tr(
                        "Usa una URL o un ID de YouTube válido",
                        "Enter a valid YouTube URL or video ID",
                    ))
                }
            }
            if online
                && ui::action(
                    ui,
                    ic::MAGNIFYING_GLASS,
                    self.tr("Buscar video", "Find video"),
                    false,
                )
            {
                let mut track = self.db.t[i].clone();
                track.youtube.clear();
                self.job(move || Reply::Video(i, services::youtube(&track)));
                self.note(self.tr("Buscando en YouTube…", "Searching YouTube…"));
            }
            if self.db.p.videos.contains_key(&id)
                && ui::action(
                    ui,
                    ic::ARROW_CLOCKWISE,
                    self.tr("Restaurar", "Restore"),
                    false,
                )
            {
                self.db.p.videos.remove(&id);
                self.video_input = catalog::load()
                    .into_iter()
                    .find(|song| song.id == id)
                    .map(|t| t.youtube)
                    .unwrap_or_default();
                self.db.t[i].youtube = self.video_input.clone();
                self.dirty = true;
            }
        });
        ui::section(
            ui,
            self.tr("Abrir en otra aplicación", "Open in another app"),
        );
        ui.add_enabled_ui(online, |ui| {
            ui.horizontal_wrapped(|ui| {
                if inside {
                    for source in [youtube::Source::YouTube, youtube::Source::Music] {
                        if ui::action(ui, ic::ARROW_SQUARE_OUT, source.label(), false) {
                            self.close();
                            self.player_closed = false;
                            self.clear_preview_hold();
                            self.candidate = Some(i);
                            self.audio.play_browser(i, &self.db.t[i], source, self.en);
                            return;
                        }
                    }
                }
                if ui::action(
                    ui,
                    ic::GOOGLE_LOGO,
                    self.tr("Cuenta del navegador", "Browser account"),
                    false,
                ) {
                    self.google_youtube();
                }
                for (icon, label, provider) in [
                    (ic::SPOTIFY_LOGO, "Spotify", "spotify"),
                    (ic::APPLE_LOGO, "Apple Music", "apple"),
                    (ic::SOUNDCLOUD_LOGO, "SoundCloud", "soundcloud"),
                ] {
                    if ui::action(ui, icon, label, false) {
                        let url = services::link(&self.db.t[i], provider);
                        if open::that_detached(url).is_err() {
                            self.note(self.tr("No se pudo abrir el enlace", "Could not open link"))
                        }
                    }
                }
            });
        });
    }

    fn start_login(&mut self, export: bool) {
        self.exporting = true;
        self.progress
            .store(101, std::sync::atomic::Ordering::Release);
        self.note(self.tr(
            "Continúa en Spotify para autorizar el acceso.",
            "Continue in Spotify to authorize access.",
        ));
        self.job(move || Reply::Export(connect::login(export)));
    }

    pub(super) fn lyrics_panel(&mut self, ui: &mut egui::Ui) {
        let i = self.edit_track;
        self.media_heading(ui, i);
        ui.add_space(5.);
        if self.lyric_wait.contains(&i) {
            ui.horizontal(|ui| {
                ui.spinner();
                ui::muted(ui, self.tr("Buscando letra…", "Looking up lyrics…"));
            });
            return;
        }
        match self.lyrics.get(&i) {
            Some(Ok(text)) => {
                let (lyrics, source) = text
                    .rsplit_once("\n\nLRCLIB · ")
                    .unwrap_or((text.as_str(), ""));
                if !source.is_empty()
                    && source.starts_with("https://lrclib.net/")
                    && !self.db.p.offline
                {
                    ui.hyperlink_to(format!("{}  LRCLIB", ic::ARROW_SQUARE_OUT), source);
                }
                ui.label(egui::RichText::new(lyrics).size(17.).color(ui::FG));
            }
            _ if self.db.p.offline => ui::muted(
                ui,
                self.tr(
                    "Activa la conexión para buscar la letra.",
                    "Go online to look up lyrics.",
                ),
            ),
            _ => {
                ui::muted(
                    ui,
                    self.tr(
                        "No se pudo obtener la letra de esta edición.",
                        "Lyrics could not be loaded for this edition.",
                    ),
                );
                if ui::action(
                    ui,
                    ic::ARROW_CLOCKWISE,
                    self.tr("Reintentar", "Retry"),
                    false,
                ) {
                    self.lyrics.remove(&i);
                    self.get_lyrics(i)
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editing_a_different_recording_never_changes_the_playing_track() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = true;
        app.now = Some(0);
        app.open_media(1);
        assert_eq!(app.video_input, app.db.t[1].youtube);
        for en in [false, true] {
            app.en = en;
            let _ = ctx.run(egui::RawInput::default(), |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    ui.set_max_width(540.);
                    app.media_panel(ui);
                });
            });
        }
        app.open(Lyrics);
        let _ = ctx.run(egui::RawInput::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| app.lyrics_panel(ui));
        });
        assert_eq!(app.now, Some(0));
        assert_eq!(app.edit_track, 1);
        assert!(app.lyric_wait.is_empty());
    }
}
