use super::*;
use crate::{
    browser,
    ui::{action, muted, section, FG, GOLD},
    Sonexo,
};
use eframe::egui::{self, Ui};
use egui_phosphor::regular as ic;

const CREATE: &str = "https://github.com/new";
const MANAGE: &str = "https://github.com/settings/installations";

impl Notice {
    fn show(&self, ui: &mut Ui, en: bool) {
        let tr = |es, eng| if en { eng } else { es };
        let text = match self {
            Self::Api(error) => error.message(en),
            Self::Invalid(message) => message
                .split_once(" / ")
                .map(|(es, eng)| tr(es, eng))
                .unwrap_or(message),
            Self::Empty => tr(
                "Todavía no hay música para guardar.",
                "There is no music to back up yet.",
            ),
            Self::Missing => tr(
                "No hay una copia en este repositorio.",
                "No backup was found in this repository.",
            ),
            Self::Interrupted => tr(
                "La operación se interrumpió. Vuelve a consultar la copia.",
                "The operation stopped. Check the backup again.",
            ),
            Self::UnconfirmedWrite => tr(
                "El envío pudo completarse. Comprueba la copia antes de volver a guardar.",
                "The upload may have completed. Check the backup before saving again.",
            ),
            Self::Saved => tr(
                "GitHub confirmó que se guardó la copia.",
                "GitHub confirmed that your backup was saved.",
            ),
            Self::Merged => tr(
                "Se combinó y guardó la biblioteca en este equipo.",
                "Your library was merged and saved on this device.",
            ),
            Self::Unsaved => tr(
                "Se combinó la música, pero no se pudo guardar en este equipo.",
                "Your music was merged, but could not be saved on this device.",
            ),
            Self::Unchanged => tr(
                "Tu biblioteca ya contiene estos datos.",
                "This library already contains that music.",
            ),
            Self::Browser(_) => tr(
                "No se pudo abrir el navegador. Abre el enlace manualmente.",
                "Could not open your browser. Open the link manually.",
            ),
            Self::Keychain(problem) => problem.message(en),
            Self::SignedOut => tr(
                "Sesión de GitHub cerrada en este equipo. Tu música sigue aquí y en tu repositorio.",
                "Signed out of GitHub on this device. Your music stays here and in your repository.",
            ),
            Self::Deleted => tr(
                "Se borraron los datos de Sonexo de tu repositorio y se cerró la sesión. Tu música sigue en este equipo.",
                "Sonexo's data was deleted from your repository and you were signed out. Your music stays on this device.",
            ),
        };
        let ok = matches!(
            self,
            Self::Saved | Self::Merged | Self::Unchanged | Self::SignedOut | Self::Deleted
        );
        ui.colored_label(if ok { FG } else { GOLD }, text);
        if let Self::Browser(address) = self {
            ui.monospace(address);
        }
        ui.add_space(5.);
    }
}

fn summary(ui: &mut Ui, en: bool, (songs, albums, lists, maps): Counts) {
    muted(
        ui,
        if en {
            format!("{songs} orbit songs · {albums} albums · {lists} playlists · {maps} galaxies")
        } else {
            format!("{songs} canciones en órbita · {albums} álbumes · {lists} playlists · {maps} galaxias")
        },
    );
}

impl Link {
    fn open_page(&mut self, ui: &mut Ui, address: &str, label: &str, primary: bool) {
        if action(ui, ic::ARROW_SQUARE_OUT, label, primary) {
            self.notice = browser::open_account(address)
                .err()
                .map(|_| Notice::Browser(address.to_owned()));
        }
    }

    pub(crate) fn setup(&mut self, ui: &mut Ui, en: bool) {
        let tr = |es, eng| if en { eng } else { es };
        section(
            ui,
            tr(
                "Configuración inicial de tu cuenta",
                "One-time account setup",
            ),
        );
        muted(ui, tr(
            "Crea un repositorio privado con README y sin colaboradores. Al instalar Sonexo Native Library en tu cuenta personal, selecciona «Only select repositories» y elige solo ese repositorio. Vuelve a iniciar sesión si cambias el acceso.",
            "Create a private repository with a README and no collaborators. When installing Sonexo Native Library on your personal account, choose “Only select repositories” and select only that repository. Sign in again if you change access.",
        ));
        ui.horizontal_wrapped(|ui| {
            self.open_page(
                ui,
                CREATE,
                tr("Crear repositorio", "Create repository"),
                false,
            );
            if let Some(url) = installation_url() {
                self.open_page(
                    ui,
                    &url,
                    tr("Instalar en GitHub", "Install on GitHub"),
                    false,
                );
            }
            self.open_page(ui, MANAGE, tr("Administrar acceso", "Manage access"), false);
        });
        muted(ui,tr("GitHub pide permiso para leer y escribir en el repositorio elegido. La copia queda en su historial.", "GitHub requests read and write access to the selected repository. Your backup stays in its history."));
    }

    fn sign_in(&mut self, ui: &mut Ui, en: bool) {
        let tr = |es, eng| if en { eng } else { es };
        ui.strong(tr("Iniciar sesión", "Sign in"));
        ui.label(tr(
            "Entra con GitHub para guardar tus galaxias, playlists, Me gusta, guardados, recuentos de Mi Órbita y preferencias de reproducción en un repositorio privado, y tenerlos en cualquier equipo.",
            "Sign in with GitHub to keep your galaxies, playlists, likes, saved songs, My Orbit counts and playback preferences in a private repository and use them on any computer.",
        ));
        muted(ui, tr(
            "Sonexo recuerda la sesión en el llavero del sistema y sincroniza sola. Es independiente de sonexo.app.",
            "Sonexo remembers the session in the system keychain and syncs on its own. It is independent of sonexo.app.",
        ));
        ui.add_space(8.);
        let Some(id) = client_id() else {
            ui.colored_label(GOLD, tr(
                "Esta instalación aún no tiene una GitHub App configurada. Tu biblioteca sigue en este equipo.",
                "This installation has no GitHub App configured yet. Your library stays on this device.",
            ));
            muted(ui, tr(
                "El distribuidor debe definir SONEXO_GITHUB_CLIENT_ID con el ID público de una GitHub App que admita el flujo de dispositivo. No compartas claves ni tokens.",
                "The publisher must set SONEXO_GITHUB_CLIENT_ID to the public client ID of a GitHub App with device flow enabled. Keep keys and tokens private.",
            ));
            return;
        };
        if action(
            ui,
            ic::GITHUB_LOGO,
            tr("Continuar con GitHub", "Continue with GitHub"),
            true,
        ) {
            self.login(id);
        }
        self.setup(ui, en);
    }

    fn progress(&mut self, ui: &mut Ui, en: bool, task: Task) {
        let tr = |es, eng| if en { eng } else { es };
        ui.ctx().request_repaint_after(Duration::from_millis(150));
        ui.horizontal(|ui| {
            ui.spinner();
            ui.label(match task {
                Task::Login if self.code.is_none() => {
                    tr("Solicitando código…", "Requesting a code…")
                }
                Task::Login => tr(
                    "Esperando autorización de GitHub…",
                    "Waiting for GitHub authorization…",
                ),
                Task::Check => tr("Comprobando la copia…", "Checking the backup…"),
                Task::Save => tr("Guardando en GitHub…", "Saving to GitHub…"),
                Task::Resume => tr("Conectando con GitHub…", "Connecting to GitHub…"),
                Task::Pull | Task::Push => tr("Sincronizando…", "Syncing…"),
                Task::Find => tr(
                    "Buscando tu biblioteca en tus repositorios…",
                    "Looking for your library in your repositories…",
                ),
                Task::Delete => tr(
                    "Borrando los datos de Sonexo en GitHub…",
                    "Deleting Sonexo's data on GitHub…",
                ),
            });
        });
        if let Some(code) = &self.code {
            let seconds = code
                .expires
                .saturating_duration_since(Instant::now())
                .as_secs();
            if seconds > 0 {
                ui.label(tr(
                    "Usa este código solo en github.com/login/device. No lo compartas.",
                    "Use this code only at github.com/login/device. Keep it private.",
                ));
                ui.label(egui::RichText::new(&code.value).monospace().size(24.));
                muted(
                    ui,
                    format!(
                        "{} {}:{:02}",
                        tr("Caduca en", "Expires in"),
                        seconds / 60,
                        seconds % 60
                    ),
                );
                let value = code.value.clone();
                ui.horizontal_wrapped(|ui| {
                    if action(ui, ic::COPY, tr("Copiar código", "Copy code"), false) {
                        ui.ctx().copy_text(value);
                    }
                    self.open_page(
                        ui,
                        client::VERIFY_URL,
                        tr("Abrir GitHub", "Open GitHub"),
                        true,
                    );
                });
            }
        }
        if task == Task::Delete {
            return;
        }
        if task == Task::Save {
            muted(
                ui,
                tr(
                    "Si el envío ya empezó, cancelar no deshace los cambios en GitHub.",
                    "Cancelling cannot undo changes already sent to GitHub.",
                ),
            );
        }
        ui.add_space(6.);
        if action(ui, ic::X, tr("Cancelar", "Cancel"), false) {
            self.cancel();
        }
    }

    /// Account header with avatar, as My profile shows it.
    pub(crate) fn header(&self, ui: &mut Ui, db: &crate::library::Library, en: bool) {
        let Some(account) = &db.p.github else { return };
        ui.horizontal(|ui| {
            if let Some(texture) = self.avatar() {
                ui.add(
                    egui::Image::new(texture)
                        .fit_to_exact_size(egui::vec2(40., 40.))
                        .corner_radius(20.),
                );
            } else {
                ui.label(egui::RichText::new(ic::GITHUB_LOGO).size(34.));
            }
            ui.vertical(|ui| {
                ui.strong(account.name.as_deref().unwrap_or(&account.login));
                muted(ui, format!("@{} · GitHub", account.login));
            });
        });
        if let Some(status) = self.status(db, en) {
            muted(ui, status);
        }
    }

    /// Choose the private repository. Returns true when one was picked.
    pub(crate) fn repository_picker(
        &mut self,
        ui: &mut Ui,
        en: bool,
        db: &mut crate::library::Library,
    ) -> bool {
        let Some(session) = self.session.clone() else {
            return false;
        };
        let mut picked = None;
        egui::ComboBox::from_id_salt("github_repository")
            .width(ui.available_width().min(420.))
            .height(160.)
            .selected_text(
                self.selected
                    .as_ref()
                    .map(|repo| repo.full_name.as_str())
                    .unwrap_or(if en {
                        "Choose a repository…"
                    } else {
                        "Elegir repositorio…"
                    }),
            )
            .show_ui(ui, |ui| {
                for repo in &session.repos {
                    if ui
                        .selectable_label(self.selected.as_ref() == Some(repo), &repo.full_name)
                        .clicked()
                    {
                        picked = Some(repo.clone());
                    }
                }
            });
        let Some(repo) = picked else { return false };
        self.choose(db, repo);
        true
    }

    /// Eligible repositories, once signed in.
    pub(crate) fn repositories(&self) -> usize {
        self.session.as_ref().map_or(0, |s| s.repos.len())
    }

    /// The library has a repository to sync with.
    pub(crate) fn has_repository(&self) -> bool {
        self.selected.is_some()
    }

    fn account(&mut self, ui: &mut Ui, en: bool, db: &mut crate::library::Library) -> bool {
        let tr = |es, eng| if en { eng } else { es };
        let Some(session) = self.session.clone() else {
            return false;
        };
        self.header(ui, db, en);
        if let Some(problem) = self.sync.keychain {
            ui.colored_label(GOLD, problem.message(en));
        }
        ui.add_space(6.);
        let mut changed = false;
        if session.repos.is_empty() {
            ui.label(tr(
                "GitHub no devolvió repositorios privados personales disponibles. Usa uno propio y original, con una rama inicial.",
                "GitHub returned no eligible private repositories. Use your own non-fork repository with an initial branch.",
            ));
        } else {
            section(ui, tr("Repositorio privado", "Private repository"));
            changed = self.repository_picker(ui, en, db);
        }
        if self.selected.is_some() {
            if let Some(account) = db.p.github.as_mut() {
                if ui
                    .checkbox(
                        &mut account.automatic,
                        tr("Sincronizar automáticamente", "Sync automatically"),
                    )
                    .changed()
                {
                    changed = true;
                }
            }
            muted(ui, tr(
                "Se sincronizan galaxias, playlists, álbumes y canciones guardadas, Me gusta, recuentos de Mi Órbita y tus preferencias de reproducción. Lo que borres en un equipo se borra en los demás.",
                "Galaxies, playlists, saved albums and songs, likes, My Orbit counts and playback preferences sync. Anything you remove on one computer is removed on the others.",
            ));
            ui.horizontal_wrapped(|ui| {
                if action(
                    ui,
                    ic::ARROWS_CLOCKWISE,
                    tr("Sincronizar ahora", "Sync now"),
                    true,
                ) {
                    self.sync_manually();
                }
            });
            ui.add_space(4.);
            ui.collapsing(tr("Copia manual", "Manual backup"), |ui| {
                muted(ui, client::FILE);
                ui.horizontal_wrapped(|ui| {
                    if action(
                        ui,
                        ic::CLOUD_ARROW_UP,
                        tr("Guardar copia", "Save backup"),
                        false,
                    ) {
                        self.check(Some(db));
                    }
                    if action(
                        ui,
                        ic::CLOUD_ARROW_DOWN,
                        tr("Restaurar copia", "Restore backup"),
                        false,
                    ) {
                        self.check(None);
                    }
                });
                muted(
                    ui,
                    tr(
                        "Podrás revisar la copia antes de confirmar.",
                        "Review the backup before confirming.",
                    ),
                );
            });
        }
        ui.add_space(6.);
        if action(ui, ic::SIGN_OUT, tr("Cerrar sesión", "Sign out"), false) {
            self.sign_out(db);
            return true;
        }
        if self.selected.is_some() {
            ui.collapsing(tr("Eliminar mis datos de GitHub", "Delete my GitHub data"), |ui| {
                ui.label(tr(
                    "Se borrarán la biblioteca y las preferencias de Sonexo de tu repositorio y se cerrará la sesión. La música de este equipo se conserva. Las versiones anteriores siguen en el historial de Git hasta que borres el repositorio.",
                    "This deletes Sonexo's library and preferences from your repository and signs you out. Music on this computer is kept. Earlier versions remain in the Git history until you delete the repository.",
                ));
                if action(
                    ui,
                    ic::TRASH,
                    tr("Eliminar mis datos y cerrar sesión", "Delete my data and sign out"),
                    false,
                ) {
                    self.delete();
                }
            });
        }
        ui.collapsing(tr("Configuración de GitHub", "GitHub setup"), |ui| {
            self.setup(ui, en);
        });
        changed
    }

    fn remembered(&mut self, ui: &mut Ui, en: bool, db: &mut crate::library::Library) -> bool {
        let tr = |es, eng| if en { eng } else { es };
        self.header(ui, db, en);
        if let Some(problem) = self.sync.keychain {
            ui.colored_label(GOLD, problem.message(en));
        }
        ui.add_space(6.);
        if self.sync.expired {
            if let Some(id) = client_id() {
                if action(
                    ui,
                    ic::GITHUB_LOGO,
                    tr("Continuar con GitHub", "Continue with GitHub"),
                    true,
                ) {
                    self.login(id);
                }
            }
        }
        if action(
            ui,
            ic::SIGN_OUT,
            tr("Olvidar esta cuenta", "Forget this account"),
            false,
        ) {
            self.sign_out(db);
            return true;
        }
        false
    }

    fn review(&mut self, ui: &mut Ui, en: bool) -> Option<library::Backup> {
        let tr = |es, eng| if en { eng } else { es };
        let review = self.review.as_ref()?;
        ui.strong(format!("{}  {}", ic::LOCK, review.repo.full_name));
        muted(ui, client::FILE);
        let label = match &review.change {
            Change::Upload {
                local, previous, ..
            } => {
                section(
                    ui,
                    tr("Biblioteca de este equipo", "Library on this device"),
                );
                summary(ui, en, *local);
                ui.label(tr(
                    "Se guardarán títulos, artistas, álbumes, Me gusta, guardados, recuentos de escucha, listas y galaxias con sus nombres, orden y afinidades, junto con tu ID de GitHub.",
                    "This saves titles, artists, albums, likes, bookmarks, play counts, playlists and galaxies with their names, order and affinities, plus your GitHub ID.",
                ));
                muted(ui, tr(
                    "Se excluyen audio, credenciales, historial y búsquedas. El JSON no lleva contraseña. Quien tenga acceso al repositorio podrá leerlo y ver sus versiones anteriores.",
                    "Audio, credentials, history and searches are excluded. The JSON has no password. Anyone with repository access can read it and its previous versions.",
                ));
                if let Some((counts, _)) = previous {
                    section(ui, tr("Copia actual en GitHub", "Current backup on GitHub"));
                    summary(ui, en, *counts);
                    ui.colored_label(GOLD, tr(
                        "Se reemplazará esta copia. El contenido que solo esté en GitHub quedará fuera de la nueva versión.",
                        "This will replace the backup. Items only on GitHub will be missing from the new version.",
                    ));
                    tr("Reemplazar copia", "Replace backup")
                } else {
                    tr("Crear copia", "Create backup")
                }
            }
            Change::Restore(backup) => {
                section(ui, tr("Copia en GitHub", "Backup on GitHub"));
                summary(ui, en, backup.counts());
                ui.label(tr(
                    "Se añadirán las canciones, álbumes, Me gusta, guardados, playlists y galaxias que falten en la biblioteca abierta. Se conservará el mayor número de escuchas por canción.",
                    "Missing songs, albums, likes, bookmarks, playlists and galaxies will be added to the open library. The higher play count for each song is kept.",
                ));
                muted(ui, tr(
                    "Las playlists del mismo nombre reciben las canciones que falten al final. Se conserva todo lo local y la copia en GitHub queda intacta.",
                    "Missing songs are appended to playlists with the same name. Local items are kept and the GitHub backup stays unchanged.",
                ));
                tr("Combinar con mi biblioteca", "Merge into my library")
            }
        };
        ui.add_space(8.);
        ui.horizontal_wrapped(|ui| {
            if action(ui, ic::CHECK, label, true) {
                return self.confirm();
            }
            if action(ui, ic::X, tr("Cancelar", "Cancel"), false) {
                self.cancel();
            }
            None
        })
        .inner
    }
}

impl Sonexo {
    pub(crate) fn github_panel(&mut self, ui: &mut Ui) {
        crate::ui::themed(ui, self.accent());
        if self.db.p.offline || self.protect {
            if self
                .github
                .job
                .as_ref()
                .is_some_and(|j| !j.task.background())
            {
                self.github.cancel();
            }
            self.github.header(ui, &self.db, self.en);
            ui.label(self.tr(
                "GitHub requiere conexión y una biblioteca que se pueda guardar.",
                "GitHub requires an internet connection and a writable library.",
            ));
            return;
        }
        ui.add_space(6.);
        if let Some(notice) = &self.github.notice {
            notice.show(ui, self.en);
        }
        let foreground = self
            .github
            .job
            .as_ref()
            .map(|job| job.task)
            .filter(|task| !task.background() || *task == Task::Delete);
        if let Some(task) = foreground {
            self.github.progress(ui, self.en, task);
        } else if self.github.review.is_some() {
            if let Some(backup) = self.github.review(ui, self.en) {
                self.github.notice = Some(if library::merge(&mut self.db, backup) {
                    self.dirty = true;
                    self.rebuild();
                    self.save();
                    if self.dirty {
                        Notice::Unsaved
                    } else {
                        Notice::Merged
                    }
                } else {
                    Notice::Unchanged
                });
            }
        } else if self.github.session.is_some() {
            if self.github.account(ui, self.en, &mut self.db) {
                self.dirty = true;
            }
        } else if self.db.p.github.is_some() {
            if self.github.remembered(ui, self.en, &mut self.db) {
                self.dirty = true;
            }
        } else {
            self.github.sign_in(ui, self.en);
        }
    }
}
