use super::*;
use crate::ui::{action, muted, FG, LILAC, SHEET};
use egui::{RichText as R, Ui};
use egui_phosphor::regular as ic;

impl Sonexo {
    pub(crate) fn update_panel(&mut self, ui: &mut Ui) {
        let ctx = ui.ctx().clone();
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        ui.label(
            R::new(format!("Sonexo Native  ·  v{}", protocol::CURRENT))
                .strong()
                .size(17.),
        );
        let offline = self.db.p.offline;
        // An executable-only update would break the signature on a Mac app bundle.
        #[cfg(any(test, target_os = "macos"))]
        if cfg!(target_os = "macos") {
            self.mac_update_panel(ui);
            return;
        }
        if offline {
            muted(
                ui,
                tr(
                    "Sin conexión. Desactiva este modo en Ajustes para buscar versiones.",
                    "Offline. Go online in Settings to check for updates.",
                ),
            );
        }
        if let Some(e) = &self.updater.error {
            ui.colored_label(LILAC, e);
        }
        if self.updater.blocked {
            return;
        }
        let channel = self.updater.settings.channel.clone();
        let repo = channel
            .as_ref()
            .map_or(fetch::DEFAULT_REPO, |c| c.repository.as_str());
        muted(ui, format!("GitHub Releases  ·  {repo}"));
        ui.add_space(8.);
        if let Some(new) = self.updater.available.clone() {
            ui.separator();
            ui.label(
                R::new(format!(
                    "{}  v{}",
                    tr("Disponible", "Available"),
                    new.version
                ))
                .strong()
                .size(19.),
            );
            let size = new.asset().size;
            muted(
                ui,
                format!(
                    "{}  ·  {:.1} MiB  ·  {}",
                    if cfg!(windows) {
                        "Windows x64"
                    } else {
                        "Linux x64"
                    },
                    size as f64 / 1048576.,
                    tr("Versión firmada", "Signed release")
                ),
            );
            ui.label(tr("Al actualizar se guardará tu biblioteca y se reiniciará la app. Se conservará una copia del programa anterior.","Updating saves your library and restarts the app. A backup of the previous program is kept."));
            if self.vault.is_some() {
                muted(
                    ui,
                    tr(
                        "Vuelve a abrir tu perfil protegido después del reinicio.",
                        "Reopen your protected profile after the restart.",
                    ),
                );
            }
            if let Some(p) = &self.updater.progress {
                let value = p.load(Ordering::Relaxed) as f32 / size as f32;
                ui.add(
                    egui::ProgressBar::new(value)
                        .show_percentage()
                        .animate(true),
                );
                if action(
                    ui,
                    ic::X,
                    tr("Cancelar actualización", "Cancel update"),
                    false,
                ) {
                    self.updater.cancel();
                    self.updater.dismissed = true;
                }
                return;
            }
            if !offline
                && self.updater.busy.is_none()
                && action(ui, ic::DOWNLOAD_SIMPLE, tr("Actualizar", "Update"), true)
            {
                self.request_update(&ctx)
            }
            if !new.notes.is_empty() {
                ui.label(&new.notes);
            }
        } else if self.updater.current {
            ui.label(tr(
                "Tienes la última versión estable.",
                "You have the latest stable version.",
            ));
        } else if self.updater.unpublished {
            ui.label(tr(
                "GitHub no devolvió el canal o el manifiesto firmado. Vuelve a buscar más tarde.",
                "GitHub did not return the channel or the signed manifest. Check again later.",
            ));
        } else if !offline && self.updater.error.is_none() && self.updater.busy.is_none() {
            ui.label(tr(
                "Busca una versión nueva. Podrás descargarla e instalarla desde aquí.",
                "Check for a new version. You can download and install it here.",
            ));
        }
        if self.updater.busy.is_some() {
            ui.horizontal(|ui| {
                ui.spinner();
                ui.label(tr("Consultando la publicación…", "Checking release…"));
            });
            return;
        }
        if !offline
            && action(
                ui,
                ic::ARROWS_CLOCKWISE,
                tr("Buscar actualizaciones", "Check for updates"),
                self.updater.available.is_none(),
            )
        {
            self.updater.check(&ctx, true)
        }
        ui.add_space(8.);
        ui.separator();
        let mut settings = self.updater.settings.clone();
        if ui
            .checkbox(
                &mut settings.automatic,
                tr(
                    "Buscar al abrir y cada 6 horas",
                    "Check at launch and every 6 hours",
                ),
            )
            .changed()
        {
            self.updater.save(settings);
        }
        if self.db.p.saver {
            muted(
                ui,
                tr(
                    "El ahorro de datos pausa las búsquedas automáticas.",
                    "Data saver pauses automatic checks.",
                ),
            );
        }
        if let Some(channel) = channel {
            ui.collapsing(tr("Firma del editor", "Publisher signature"), |ui| {
                muted(ui, "SHA-256");
                ui.monospace(channel.fingerprint());
                if channel.repository != fetch::DEFAULT_REPO
                    && matches!(Channel::embedded(), Ok(None))
                    && action(
                        ui,
                        ic::ARROWS_CLOCKWISE,
                        tr("Restaurar fuente predeterminada", "Restore default source"),
                        false,
                    )
                    && self.updater.save(Settings {
                        channel: None,
                        automatic: self.updater.settings.automatic,
                    })
                {
                    self.updater.available = None;
                    self.updater.current = false;
                    self.updater.unpublished = false;
                    self.updater.last_check = None;
                }
            });
        }
    }
    #[cfg(any(test, target_os = "macos"))]
    fn mac_update_panel(&mut self, ui: &mut Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        muted(
            ui,
            format!(
                "macOS Apple silicon  ·  GitHub Releases  ·  {}",
                fetch::DEFAULT_REPO
            ),
        );
        ui.label(tr(
            "Descarga el ZIP y descomprímelo. Cierra Sonexo y reemplaza Sonexo.app completa en Aplicaciones. Tu biblioteca se guarda por separado.",
            "Download and unzip the archive. Quit Sonexo and replace the entire Sonexo.app in Applications. Your library is stored separately.",
        ));
        muted(ui, tr(
            "Esta versión de prueba para Mac con Apple silicon no está notarizada por Apple. macOS puede impedir que se abra. Los Mac con Intel no son compatibles.",
            "This preview for Macs with Apple silicon is not notarized by Apple. macOS may prevent it from opening. Intel Macs are not supported.",
        ));
        if self.db.p.offline {
            muted(ui, tr("Sin conexión.", "Offline."));
            return;
        }
        ui.separator();
        if let Some(e) = &self.updater.error {
            ui.colored_label(LILAC, e);
        }
        let mut install = false;
        let check = &mut self.updater.mac;
        if check.poll() {
            ui.horizontal(|ui| {
                ui.spinner();
                ui.label(tr("Consultando la publicación…", "Checking release…"));
            });
            return;
        }
        match &check.result {
            Some(Ok(Some(zip))) => {
                ui.label(
                    R::new(format!(
                        "{}  v{}  ·  {:.1} MiB",
                        tr("Disponible", "Available"),
                        zip.version,
                        zip.size as f64 / 1048576.
                    ))
                    .strong()
                    .size(19.),
                );
                if zip.signed.is_some() {
                    muted(ui, tr(
                        "Sonexo descarga la versión firmada, comprueba el paquete, reemplaza Sonexo.app y se reinicia. Al instalarla así, macOS no vuelve a bloquearla.",
                        "Sonexo downloads the signed version, checks the package, replaces Sonexo.app and restarts. Installed this way, macOS does not block it again.",
                    ));
                    if let Some(p) = &self.updater.progress {
                        let value = p.load(Ordering::Relaxed) as f32 / zip.size.max(1) as f32;
                        ui.add(
                            egui::ProgressBar::new(value)
                                .show_percentage()
                                .animate(true),
                        );
                        if action(
                            ui,
                            ic::X,
                            tr("Cancelar actualización", "Cancel update"),
                            false,
                        ) {
                            // Dropping the receiver stops the download.
                            self.updater.busy = None;
                            self.updater.progress = None;
                        }
                        ui.ctx().request_repaint_after(Duration::from_millis(90));
                        return;
                    }
                    if self.updater.busy.is_none()
                        && action(
                            ui,
                            ic::DOWNLOAD_SIMPLE,
                            tr("Actualizar y reiniciar", "Update and restart"),
                            true,
                        )
                    {
                        install = true;
                    }
                } else if action(
                    ui,
                    ic::DOWNLOAD_SIMPLE,
                    tr("Descargar ZIP en el navegador", "Download ZIP in browser"),
                    true,
                ) {
                    check.open_failed = open::that(&zip.url).is_err();
                }
                if check.open_failed {
                    ui.colored_label(
                        LILAC,
                        tr(
                            "No se pudo abrir el navegador.",
                            "Could not open the browser.",
                        ),
                    );
                    ui.hyperlink_to(
                        tr("Descargar desde GitHub", "Download from GitHub"),
                        &zip.url,
                    );
                }
            }
            Some(Ok(None)) => {
                ui.label(tr(
                    "No hay una versión estable más reciente.",
                    "No newer stable version is available.",
                ));
            }
            Some(Err(e)) => {
                let message = match e {
                    mac::Error::Limited(_) => tr(
                        "GitHub limitó las consultas. Inténtalo más tarde.",
                        "GitHub limited requests. Try again later.",
                    ),
                    mac::Error::Missing => tr(
                        "No se encontró un ZIP para Mac con Apple silicon en la última versión estable.",
                        "No Apple silicon ZIP found for the latest stable release.",
                    ),
                    mac::Error::Invalid => tr(
                        "La publicación no coincide con el paquete esperado.",
                        "The release did not match the expected package.",
                    ),
                    mac::Error::Network => {
                        tr("No se pudo consultar GitHub.", "Could not reach GitHub.")
                    }
                };
                ui.colored_label(LILAC, message);
            }
            None => {}
        }
        let wait = check.wait();
        if wait > 0 {
            muted(
                ui,
                format!("{} {wait} s", tr("Volver a buscar en", "Check again in")),
            );
            ui.ctx().request_repaint_after(Duration::from_secs(1));
        } else if action(
            ui,
            ic::ARROWS_CLOCKWISE,
            tr("Buscar actualizaciones", "Check for updates"),
            !matches!(&check.result, Some(Ok(Some(_)))),
        ) {
            check.start(ui.ctx());
        }
        if install {
            self.request_mac_update(ui.ctx());
        }
    }
    pub(crate) fn update_banner(&mut self, ctx: &egui::Context) {
        if self.panel.is_some()
            || self.inspect
            || self.db.p.offline
            || self.updater.busy.is_some()
            || self.updater.dismissed
            || self.updater.closing
        {
            return;
        }
        let Some(release) = &self.updater.available else {
            return;
        };
        let version = release.version.clone();
        let mib = release.asset().size as f32 / 1048576.;
        egui::Area::new("update-notice".into())
            .order(egui::Order::Foreground)
            .movable(false)
            .anchor(egui::Align2::RIGHT_TOP, egui::vec2(-18., 66.))
            .show(ctx, |ui| {
                egui::Frame::new()
                    .fill(SHEET)
                    .corner_radius(18)
                    .inner_margin(17)
                    .stroke(egui::Stroke::new(1.0_f32, egui::Color32::from_gray(60)))
                    .show(ui, |ui| {
                        ui.set_width(270.);
                        ui.horizontal(|ui| {
                            ui.label(R::new(ic::DOWNLOAD_SIMPLE).color(LILAC).size(20.));
                            ui.label(
                                R::new(self.tr("Actualización disponible", "Update available"))
                                    .strong()
                                    .color(FG),
                            );
                            ui.with_layout(
                                egui::Layout::right_to_left(egui::Align::Center),
                                |ui| {
                                    if ui
                                        .button(ic::X)
                                        .on_hover_text(self.tr("Más tarde", "Later"))
                                        .clicked()
                                    {
                                        self.updater.dismissed = true;
                                    }
                                },
                            );
                        });
                        muted(ui, format!("Sonexo Native  {version}   ·   {mib:.1} MiB"));
                        ui.horizontal(|ui| {
                            if action(
                                ui,
                                ic::DOWNLOAD_SIMPLE,
                                self.tr("Actualizar", "Update"),
                                true,
                            ) {
                                self.request_update(ctx)
                            }
                            if action(ui, "", self.tr("Ver cambios", "What's new"), false) {
                                self.open(Updates)
                            }
                        });
                        muted(
                            ui,
                            self.tr(
                                "La app se reiniciará al terminar.",
                                "The app will restart when finished.",
                            ),
                        );
                    });
            });
    }
}
