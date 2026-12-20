//! Manual imports have a preview. Automatic reads require the user's explicit
//! choice and browser consent for this profile. Only rotating refresh tokens enter the system keychain.
mod automatic;
mod device;
mod store;
use super::*;
use crate::{
    browser,
    migration::SONEXO_SITE,
    sync_model,
    ui::{self, action, muted},
    Panel::*,
    Sonexo,
    View::Orbit,
};
use device::Device;
use eframe::egui::{self, Ui};
use egui_phosphor::regular as ic;
use std::sync::{mpsc, Arc};

enum Event {
    Browser(String),
    Reading,
    Music(Arc<Grant>, Snapshot),
    Paired(Arc<Grant>, Snapshot, device::Pending),
    Failed(Error),
    Disconnected,
}

struct Job {
    pairing: Option<String>,
    rx: mpsc::Receiver<Event>,
    stop: Arc<AtomicBool>,
    status: (&'static str, &'static str),
}
impl Drop for Job {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

#[derive(Default)]
pub(crate) struct Link {
    job: Option<Job>,
    session: Option<(Arc<Grant>, String)>,
    preview: Option<sync_model::Preview>,
    error: Option<Error>,
    discovery: automatic::Discovery,
    joining: bool,
    remember: bool,
    pending_device: Option<device::Pending>,
    cleanup: Option<mpsc::Receiver<Result<(), Error>>>,
    cleanup_error: Option<Error>,
    live: Option<automatic::Live>,
}

// Match the ten characters shown by Sonexo's approval page. The verifier,
// the complete URL and the eventual authorization code stay out of the UI.
pub(super) fn pairing_code(address: &str) -> Option<String> {
    let url = Url::parse(address).ok()?;
    let mut challenges = url.query_pairs().filter(|(key, _)| key == "code_challenge");
    let (_, value) = challenges.next()?;
    if challenges.next().is_some() || !opaque(&value) {
        return None;
    }
    Some(value.get(..10)?.to_owned())
}

impl Job {
    fn render(&self, ui: &mut Ui, en: bool, cancel: bool) -> bool {
        let tr = |es, eng| if en { eng } else { es };
        ui.horizontal_wrapped(|ui| {
            ui.spinner();
            ui.label(tr(self.status.0, self.status.1));
        });
        if let Some(code) = &self.pairing {
            let accent = ui.visuals().widgets.active.bg_fill;
            egui::Frame::new()
                .fill(accent.gamma_multiply(0.10))
                .stroke(egui::Stroke::new(1., accent.gamma_multiply(0.55)))
                .inner_margin(12)
                .corner_radius(12)
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.vertical_centered(|ui| {
                        muted(ui, tr("Código de sonexo.app", "Sonexo.app code"));
                        ui.label(
                            egui::RichText::new(code)
                                .size(25.)
                                .monospace()
                                .extra_letter_spacing(2.)
                                .color(ui::FG),
                        );
                    });
                });
            muted(ui, tr(
                "Si la web te pide entrar con Google, inicia sesión y vuelve a cargar la pestaña de autorización. Tienes 3 minutos desde el inicio.",
                "If the website asks you to sign in with Google, sign in and reload the approval tab. You have 3 minutes from the start.",
            ));
            muted(ui,tr(
                "Si los códigos coinciden, pulsa «Permitir lectura» en sonexo.app. Si son diferentes, cancela.",
                "If the codes match, choose “Permitir lectura” on sonexo.app. Otherwise, cancel.",
            ));
        }
        ui.ctx().request_repaint_after(Duration::from_millis(80));
        cancel && action(ui, ic::X, tr("Cancelar", "Cancel"), false)
    }
}

fn download(
    http: &impl Transport,
    existing: Option<Arc<Grant>>,
    stop: &AtomicBool,
    tx: &mpsc::Sender<Event>,
    discovered: bool,
    remember: bool,
    expected: Option<&str>,
) -> Result<Event, Error> {
    if let Some(g) = existing {
        guard(stop)?;
        let _ = tx.send(Event::Reading);
        return fetch(http, &g).map(|data| Event::Music(g, data));
    }
    guard(stop)?;
    let persist = if discovered {
        remember
    } else {
        capabilities(http)? && remember
    };
    let browser = |url: &str| {
        let pairing = pairing_code(url).ok_or("Missing or invalid challenge")?;
        tx.send(Event::Browser(pairing)).map_err(|_| "Cancelled")?;
        browser::open_account(url)
    };
    let (g, refresh) = authorize_device(http, browser, stop, persist)?;
    let _ = tx.send(Event::Reading);
    finish_pairing(http, Arc::new(g), refresh, expected, stop)
}

fn finish_pairing(
    http: &impl Transport,
    grant: Arc<Grant>,
    refresh: Option<String>,
    expected: Option<&str>,
    stop: &AtomicBool,
) -> Result<Event, Error> {
    let result = (|| {
        guard(stop)?;
        let data = fetch(http, &grant)?;
        guard(stop)?;
        let owner = challenge(&data.account);
        if expected.is_some_and(|id| id != owner) {
            return Err(Error::OtherAccount);
        }
        match refresh.as_deref() {
            Some(token) => {
                let pending = device::Pending::prepare(owner, token)?;
                Ok(Event::Paired(grant.clone(), data, pending))
            }
            None => Ok(Event::Music(grant.clone(), data)),
        }
    })();
    if result.is_err() {
        let _ = match refresh.as_deref() {
            Some(token) => revoke_device(http, token),
            None => revoke(http, &grant),
        };
    }
    result
}

fn discard(grant: Arc<Grant>) {
    if cfg!(test) {
        return;
    }
    thread::spawn(move || {
        if let Ok(http) = Official::new() {
            let _ = revoke(&http, &grant);
        }
    });
}

impl Link {
    pub(crate) fn pending(&self) -> bool {
        self.job.is_some()
    }

    pub(crate) fn linked(&self) -> bool {
        self.session
            .as_ref()
            .is_some_and(|(grant, _)| grant.expiry > Instant::now())
    }

    pub(crate) fn cancel(&mut self) {
        self.joining = false;
        self.remember = false;
        self.pending_device = None;
        self.job = None;
        self.preview = None;
        self.error = None;
    }
    pub(crate) fn expire(&mut self) {
        if self.live.as_ref().is_some_and(|live| live.device.is_some()) {
            return;
        }
        if self
            .session
            .as_ref()
            .is_some_and(|(g, _)| g.expiry <= Instant::now())
        {
            self.live = None;
            self.session = None;
            self.cancel();
            self.error = Some(Error::Rejected);
        }
    }
    fn run(&mut self, disconnect: bool, automatic: bool, profile: &crate::Profile) {
        if self.job.is_some()
            || self.cleanup.is_some()
            || profile.web_slot.is_some()
            || profile.web_forget.is_some()
        {
            return;
        }
        if !disconnect && (self.live.is_some() || self.discovery.throttled()) {
            return;
        }
        let discovered = self.discovery.available();
        let remember = automatic && self.remember && self.discovery.supports_rotation();
        self.cleanup_error = None;
        self.cancel();
        let expected = profile.orbit_owner.clone();
        let current = if disconnect {
            self.live = None;
            self.session.take().map(|(g, _)| g)
        } else {
            self.session.as_ref().map(|(g, _)| g.clone())
        };
        let (tx, rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        self.job = Some(Job {
            pairing: None,
            rx,
            stop: stop.clone(),
            status: if disconnect {
                ("Desconectando…", "Disconnecting…")
            } else {
                ("Consultando a sonexo.app…", "Checking sonexo.app…")
            },
        });
        thread::spawn(move || {
            let result = if disconnect {
                Official::new()
                    .and_then(|http| {
                        if let Some(g) = current {
                            revoke(&http, &g)?;
                        }
                        Ok(Event::Disconnected)
                    })
                    .map_err(|_| Error::Revocation)
            } else {
                Official::new().and_then(|http| {
                    download(
                        &http,
                        current,
                        &stop,
                        &tx,
                        discovered,
                        remember,
                        expected.as_deref(),
                    )
                })
            };
            if let Err(mpsc::SendError(Event::Music(grant, _))) =
                tx.send(result.unwrap_or_else(Event::Failed))
            {
                // An abandoned new consent should not live until its timeout.
                if Arc::strong_count(&grant) == 1 {
                    discard(grant);
                }
            }
        });
    }
    fn accept(
        &mut self,
        grant: Arc<Grant>,
        data: Snapshot,
        db: &crate::Library,
    ) -> Result<(), Error> {
        if grant.expiry <= Instant::now() {
            return Err(Error::Rejected);
        }
        // The host sends a stable pairwise pseudonym. Keep only its digest.
        let owner = challenge(&data.account);
        if db.p.orbit_owner.as_ref().is_some_and(|id| *id != owner)
            || self.session.as_ref().is_some_and(|(_, id)| *id != owner)
        {
            return Err(Error::OtherAccount);
        }
        let preview = sync_model::parse(&data.music, db).map_err(|_| Error::Invalid)?;
        self.session = Some((grant, owner));
        self.preview = Some(preview);
        Ok(())
    }
    fn poll(&mut self, db: &crate::Library) {
        let Some(job) = &mut self.job else { return };
        match job.rx.try_recv() {
            Err(mpsc::TryRecvError::Empty) => return,
            Ok(Event::Browser(pairing)) => {
                job.pairing = Some(pairing);
                job.status = (
                    "Compara el código con el de tu navegador.",
                    "Compare the code with the one in your browser.",
                );
                return;
            }
            Ok(Event::Reading) => {
                job.pairing = None;
                job.status = ("Leyendo tu música…", "Reading your music…");
                return;
            }
            Ok(Event::Paired(grant, data, pending)) => {
                if !self.joining || db.p.web_slot.is_some() {
                    self.error = Some(Error::Cancelled);
                } else if let Err(e) = self.accept(grant, data, db) {
                    self.error = Some(e)
                } else {
                    self.pending_device = Some(pending);
                }
            }
            Ok(Event::Music(grant, data)) => {
                if let Err(e) = self.accept(grant.clone(), data, db) {
                    self.session = None;
                    self.error = Some(e);
                    discard(grant)
                }
            }
            Ok(Event::Disconnected) => {}
            Ok(Event::Failed(e)) => {
                if matches!(e, Error::Limited(_) | Error::Unsupported) {
                    self.discovery.cache(Err(e));
                }
                if e == Error::Rejected {
                    self.session = None;
                }
                self.error = Some(e);
            }
            Err(_) => self.error = Some(Error::Network),
        }
        self.job = None;
    }
}

impl Error {
    fn label(self, en: bool) -> &'static str {
        let (es,eng)=match self {
            Self::Unsupported=>("Sonexo.app aún no ha habilitado la vinculación de escritorio compatible. Puedes importar tu órbita manualmente.","Sonexo.app has not enabled compatible desktop linking yet. You can import your orbit manually."),
            Self::Limited(_)=>("Sonexo.app limitó las solicitudes temporalmente. Vuelve a intentarlo más tarde.","Sonexo.app is temporarily limiting requests. Try again later."),
            Self::Network=>("No se pudo contactar con sonexo.app. Comprueba tu conexión o prueba más tarde.","Could not reach sonexo.app. Check your connection or try later."),
            Self::Invalid=>("Respuesta de Sonexo no compatible. Tu biblioteca sigue intacta.","Unsupported Sonexo response. Your library is unchanged."),
            Self::LibraryExport=>("Sonexo no pudo preparar tu biblioteca por su tamaño o formato. Se conservó la copia local.","Sonexo could not export your library because of its size or format. The local copy is unchanged."),
            Self::Rejected=>("El permiso caducó o fue rechazado. Vuelve a vincular tu cuenta.","Access expired or was refused. Link your account again."),
            Self::Browser=>("No se pudo abrir el navegador. Comprueba tu navegador predeterminado.","Could not open your browser. Check your default browser."),
            Self::Timeout=>("Se agotó el tiempo de autorización. Vuelve a empezar.","Authorization timed out. Please start again."),
            Self::Cancelled=>("Autorización cancelada. Tu biblioteca sigue intacta.","Authorization cancelled. Your library is unchanged."),
            Self::Local=>("No se pudo iniciar el retorno local al escritorio.","Could not start the local desktop callback."),
            Self::OtherAccount=>("Esta cuenta no coincide con la de este perfil. Abre otro perfil local o usa la cuenta anterior.","This profile belongs to another account. Open a different local profile or use your previous account."),
            Self::MissingDevice=>("Este equipo no tiene el permiso de este perfil. Usa el equipo donde lo vinculaste o desconecta el perfil antes de volver a vincularlo.", "This device has no saved permission for this profile. Use the original device or disconnect the profile before linking again."),
            Self::Storage=>("No se pudo acceder al llavero del sistema. Desbloquéalo y vuelve a intentarlo.", "Could not access the system keychain. Unlock it and try again."),
            Self::Revocation=>("Se cerró la sesión local. Comprueba en sonexo.app si debes revocar el acceso de este equipo.", "Signed out locally. Check sonexo.app to see if you need to revoke this device."),
        };
        if en {
            eng
        } else {
            es
        }
    }
}

impl Sonexo {
    pub(crate) fn google_web(&mut self) {
        if self.panel != Some(OrbitLink) {
            self.open(OrbitLink);
        }
        self.web_link.expire();
        if !self.db.p.offline && !self.protect && self.web_link.preview.is_none() {
            self.web_link.run(false, false, &self.db.p);
        }
    }
    fn apply_web_music(&mut self) {
        self.web_link.expire();
        if self.protect || self.db.p.offline {
            return;
        }
        let Some((_, owner)) = &self.web_link.session else {
            return;
        };
        if self.db.p.orbit_owner.as_ref().is_some_and(|id| id != owner) {
            return;
        }
        let Some(data) = self.web_link.preview.take() else {
            return;
        };
        data.apply(&mut self.db);
        self.db.p.orbit_owner = Some(owner.clone());
        self.dirty = true;
        self.go(Orbit);
        self.save();
        if !self.dirty {
            self.note(self.tr(
                "Tu música se guardó en este equipo.",
                "Your music was saved on this device.",
            ));
        }
    }
    pub(crate) fn orbit_link_panel(&mut self, ui: &mut Ui) {
        if self.db.p.web_slot.is_some() || self.db.p.web_forget.is_some() {
            self.private_profile(ui);
            return;
        }
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        let allowed = !self.db.p.offline && !self.protect;
        if allowed {
            if self.web_link.live.is_some() {
                self.live_status(ui);
                return;
            }
            self.web_link.poll(&self.db);
        } else {
            self.web_link.cancel();
        }
        self.web_link.expire();
        let linked = self.web_link.session.is_some();
        ui.add_space(4.);
        ui.horizontal(|ui| {
            ui.label(
                egui::RichText::new(ic::USER_CIRCLE)
                    .size(36.)
                    .color(ui::AQUA),
            );
            ui.vertical(|ui| {
                ui.strong(tr("Cuenta de Sonexo", "Sonexo account"));
                muted(
                    ui,
                    if linked {
                        tr(
                            "www.sonexo.app · Conectado · Solo lectura",
                            "www.sonexo.app · Connected · Read only",
                        )
                    } else {
                        "www.sonexo.app"
                    },
                );
            });
        });
        ui.add_space(6.);
        if let Some(job) = &self.web_link.job {
            if job.render(ui, en, true) {
                self.web_link.cancel();
            }
            return;
        }
        if let Some(e) = self.web_link.error {
            ui.colored_label(egui::Color32::from_rgb(255, 208, 110), e.label(en));
        } else if self.protect {
            ui.label(tr(
                "Abre un perfil que permita guardar.",
                "Open a writable profile.",
            ));
        } else if self.db.p.offline {
            ui.label(tr(
                "Desactiva el modo sin conexión para vincular tu cuenta.",
                "Turn off offline mode to link your account.",
            ));
        } else if !linked {
            ui.label(tr("Comprueba si Sonexo permite vincular tu órbita y autoriza la lectura en el navegador.","Check if Sonexo supports linking your orbit and approve read-only access in your browser."));
        }
        if let Some(p) = self.web_link.preview.as_ref() {
            ui.strong(tr("Revisa tu música", "Review your music"));
            ui.label(if en{format!("{} tracks · {} in orbit · {} liked · {} saved\n{} albums · {} playlists · {} unresolved references",p.total,p.songs,p.likes,p.saved,p.albums,p.playlists,p.skipped)}
            else{format!("{} canciones · {} en órbita · {} favoritas · {} guardadas\n{} álbumes · {} listas · {} referencias sin identificar",p.total,p.songs,p.likes,p.saved,p.albums,p.playlists,p.skipped)});
            muted(ui,tr("Se conservarán tus canciones y los mayores contadores de escuchas y búsquedas. Este perfil quedará asociado a esta cuenta para próximas sincronizaciones.","Keeps local music and the higher play and search counts. Future syncs in this profile will require the same account."));
            if self.db.p.github.is_some() {
                muted(
                    ui,
                    tr(
                        "La sincronización con GitHub también puede incluir la música importada.",
                        "GitHub sync may also include imported music.",
                    ),
                );
            }
            let useful = p.total + p.albums + p.playlists > 0;
            ui.horizontal_wrapped(|ui| {
                if useful
                    && action(
                        ui,
                        ic::CLOUD_ARROW_DOWN,
                        tr("Aplicar cambios", "Apply changes"),
                        true,
                    )
                {
                    self.apply_web_music();
                }
                if action(ui, ic::X, tr("Descartar", "Discard"), false) {
                    self.web_link.preview = None;
                }
            });
        } else {
            ui.add_space(5.);
            let waiting = self.web_link.discovery.throttled();
            if waiting && self.web_link.error.is_none() {
                muted(ui, Error::Limited(60).label(en));
            }
            ui.add_enabled_ui(allowed && !waiting, |ui| {
                let label = if linked {
                    tr("Sincronizar", "Sync again")
                } else {
                    tr("Conectar órbita de sonexo.app", "Connect sonexo.app orbit")
                };
                if action(
                    ui,
                    if linked {
                        ic::ARROWS_CLOCKWISE
                    } else {
                        ic::PLANET
                    },
                    label,
                    true,
                ) {
                    self.google_web();
                }
            });
        }
        if self.panel != Some(OrbitLink) {
            return;
        }
        if linked {
            muted(
                ui,
                tr(
                    "Acceso por 15 minutos como máximo. Solo se actualiza este equipo.",
                    "Access lasts up to 15 minutes. Only this device is updated.",
                ),
            );
            if action(ui, ic::X, tr("Desconectar", "Disconnect"), false) {
                if allowed {
                    self.disconnect_web();
                } else {
                    self.web_link = Default::default();
                    self.web_link.error = Some(Error::Revocation);
                }
            }
            ui.ctx().request_repaint_after(Duration::from_secs(1));
            return;
        }
        ui.add_space(8.);
        ui.separator();
        ui.add_space(6.);
        ui.strong(tr("Importación manual", "Manual import"));
        muted(
            ui,
            tr(
                "Si ya iniciaste sesión en la web, abre Mi órbita y guarda la lista de canciones.",
                "Already signed in on the web? Open My Orbit and save the song list.",
            ),
        );
        ui.horizontal_wrapped(|ui| {
            if action(
                ui,
                ic::PLANET,
                tr("Traer mi órbita", "Import my orbit"),
                false,
            ) {
                self.open(BringOrbit);
            }
            if action(
                ui,
                ic::ARROW_SQUARE_OUT,
                tr("Abrir sonexo.app", "Open sonexo.app"),
                false,
            ) {
                self.open_account_page();
            }
            if action(ui, ic::COPY, tr("Copiar enlace", "Copy link"), false) {
                ui.ctx().copy_text(SONEXO_SITE.into());
                self.note(tr("Enlace de Sonexo copiado", "Sonexo link copied"));
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn grant() -> Arc<Grant> {
        Arc::new(Grant {
            token: "private-grant".into(),
            expiry: Instant::now() + Duration::from_secs(300),
        })
    }
    pub(super) fn music(account: &str) -> Snapshot {
        Snapshot{account:account.into(),music:br#"{"version":1,"orbit":[{"track":["1122775993","The Scientist"],"liked":true,"plays":24,"searches":3}],"saved":[],"albums":[],"playlists":[]}"#.to_vec()}
    }
    #[test]
    fn pairing_is_the_case_sensitive_prefix_of_one_valid_challenge() {
        let challenge = challenge("demonstration");
        let url = format!("{ROOT}/authorize?state=other&code_challenge={challenge}");
        assert_eq!(pairing_code(&url).as_deref(), Some(&challenge[..10]));
        assert_eq!(
            pairing_code(&format!("{url}&code_challenge={challenge}")),
            None
        );
        for value in ["", "tooShort", "onlyTen123", "invalid+plus", "😄"] {
            assert_eq!(
                pairing_code(&format!("{ROOT}/authorize?code_challenge={value}")),
                None
            );
        }
        assert_eq!(pairing_code("https://www.sonexo.app/"), None);
    }

    #[test]
    fn code_disappears_on_read_cancel_or_refusal() {
        let mut app = Sonexo::new(&egui::Context::default());
        for event in [
            Some(Event::Reading),
            Some(Event::Failed(Error::Cancelled)),
            None,
        ] {
            let (tx, rx) = mpsc::channel();
            app.web_link.job = Some(Job {
                pairing: None,
                rx,
                stop: Arc::new(AtomicBool::new(false)),
                status: ("", ""),
            });
            assert!(tx.send(Event::Browser("Ab-7x_Y9Qa".into())).is_ok());
            app.web_link.poll(&app.db);
            let code = |link: &Link| link.job.as_ref().and_then(|j| j.pairing.clone());
            assert_eq!(code(&app.web_link).as_deref(), Some("Ab-7x_Y9Qa"));
            if let Some(event) = event {
                assert!(tx.send(event).is_ok());
                app.web_link.poll(&app.db);
            } else {
                app.web_link.cancel();
            }
            assert_eq!(code(&app.web_link), None);
            assert!(!serde_json::to_string(&app.db.snapshot())
                .unwrap()
                .contains("Ab-7x_Y9Qa"));
        }
    }

    #[test]
    fn only_confirmed_import_binds_a_profile_and_a_second_account_cannot_merge() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.db.p.offline = false;
        app.open(OrbitLink);
        let before = app.db.orbit();
        app.web_link
            .accept(grant(), music("first-pseudonym"), &app.db)
            .unwrap();
        assert_eq!(app.db.orbit(), before);
        assert!(app.db.p.orbit_owner.is_none());
        app.back();
        assert!(app.web_link.preview.is_none());
        app.apply_web_music();
        assert_eq!(app.db.orbit(), before);
        app.open(OrbitLink);
        app.web_link
            .accept(grant(), music("first-pseudonym"), &app.db)
            .unwrap();
        app.apply_web_music();
        assert_eq!(app.view, Orbit);
        assert_eq!(app.db.orbit().len(), 1);
        assert_eq!(app.db.p.orbit_owner, Some(challenge("first-pseudonym")));
        let disk = serde_json::to_string(&app.db.snapshot()).unwrap();
        assert!(!disk.contains("first-pseudonym") && !disk.contains("private-grant"));
        app.web_link = Link::default();
        assert_eq!(
            app.web_link
                .accept(grant(), music("second-pseudonym"), &app.db),
            Err(Error::OtherAccount)
        );
        assert!(app.web_link.preview.is_none());
        assert!(app.web_link.session.is_none());
    }

    #[test]
    fn closing_profile_cancels_inflight_and_drops_queued_result() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.db.p.offline = true;
        app.google_web();
        assert!(app.web_link.job.is_none());
        let stop = Arc::new(AtomicBool::new(false));
        let (tx, rx) = mpsc::channel();
        app.web_link.job = Some(Job {
            pairing: None,
            rx,
            stop: stop.clone(),
            status: ("", ""),
        });
        app.open(BringOrbit);
        assert!(stop.load(Ordering::Acquire));
        assert!(tx.send(Event::Music(grant(), music("id"))).is_err());
        assert!(app.web_link.preview.is_none());
    }

    #[test]
    fn expired_grants_discard_unconfirmed_music() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.web_link.accept(grant(), music("id"), &app.db).unwrap();
        app.web_link.session.as_mut().unwrap().0 = Arc::new(Grant {
            token: "".into(),
            expiry: Instant::now(),
        });
        app.web_link.expire();
        assert!(app.web_link.preview.is_none());
        assert!(app.web_link.session.is_none());
        assert_eq!(app.web_link.error, Some(Error::Rejected));
        assert!(app.db.p.orbit_owner.is_none());
    }
}
