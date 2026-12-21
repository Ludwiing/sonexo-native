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
        self.play_media_selection(i);
    }

    fn play_media_selection(&mut self, i: usize) {
        if self.audio.current != Some(i) && self.graph[self.picked].view == Song(i) {
            self.start_planet(i);
        } else {
            self.play(i);
        }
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
        ui::section(ui, self.tr("Reproducir en Sonexo", "Play in Sonexo"));
        ui.add_enabled_ui(online, |ui| {
            ui.horizontal_wrapped(|ui| {
                for (source, label) in [
                    (youtube::Source::YouTube, "YouTube · Video"),
                    (
                        youtube::Source::Music,
                        self.tr("YouTube Music · Carátula", "YouTube Music · Cover art"),
                    ),
                ] {
                    if ui::action(
                        ui,
                        ic::YOUTUBE_LOGO,
                        label,
                        self.video_service() == Some(source),
                    ) {
                        self.listen_video(i, source);
                    }
                }
            });
        });
        if self.panel != Some(Media) {
            return;
        }
        if self.audio.current == Some(i) && self.audio.video_fallback() {
            ui.label(
                egui::RichText::new(self.tr(
                    "YouTube Music está usando el video de respaldo. La portada del álbum aparece junto al título.",
                    "YouTube Music is using the fallback video. Album artwork appears next to the title.",
                ))
                .color(ui::GOLD),
            );
        } else {
            ui::muted(ui, self.tr(
                "YouTube Music prefiere una grabación con carátula. Si ningún video está disponible, ambos modos prueban tu archivo vinculado y luego una muestra de Apple.",
                "YouTube Music prefers a recording with cover art. If no video is available, both modes try your linked file and then an Apple preview.",
            ));
        }
        ui::muted(
            ui,
            self.tr(
                "Se guarda tu elección. La sesión del navegador se mantiene aparte.",
                "Your choice is saved. Your browser session stays separate.",
            ),
        );
        if let Some((_, message)) = self.video_issue.as_ref().filter(|(track, _)| *track == i) {
            ui.label(egui::RichText::new(message).color(ui::GOLD));
        }
        self.video_diagnostics(ui);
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
                    self.play_media_selection(i)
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
                    service.label(),
                    self.tr("En Sonexo", "In Sonexo")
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
                // This is the only handoff to the desktop video player.
                // Opening one link does not change the saved source.
                for source in [youtube::Source::YouTube, youtube::Source::Music] {
                    if ui::action(ui, ic::ARROW_SQUARE_OUT, source.label(), false) {
                        self.close();
                        self.player_closed = false;
                        self.clear_preview_hold();
                        self.video_issue = None;
                        self.candidate = Some(i);
                        self.music_backup = None;
                        self.audio.play_browser(i, &self.db.t[i], source, self.en);
                        return;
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
            Some(Ok(found)) => {
                let found = found.clone();
                match found.source.as_deref() {
                    Some(source)
                        if source.starts_with("https://lrclib.net/") && !self.db.p.offline =>
                    {
                        ui.hyperlink_to(format!("{}  LRCLIB", ic::ARROW_SQUARE_OUT), source);
                    }
                    _ => {}
                }
                if found.instrumental {
                    ui::muted(ui, self.tr("Instrumental", "Instrumental"));
                } else if found.lines.is_empty() {
                    ui.label(egui::RichText::new(&found.text).size(17.).color(ui::FG));
                } else {
                    // Sung along like Apple Music while this song plays.
                    let playing = self.now == Some(i) && self.audio.current == Some(i);
                    let time = playing.then(|| self.audio.visual_position());
                    if let Some(at) = self.karaoke(ui, &found.lines, time) {
                        if playing {
                            self.audio.seek(at);
                        }
                    }
                }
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
