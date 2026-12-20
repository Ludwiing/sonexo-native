//! Read-only imports use a short access grant. On devices the user opted in,
//! restart and refresh run independently of the profile panel.
use super::*;

const EVERY: Duration = Duration::from_secs(60);
type Check = Result<bool, Error>;

#[derive(Default)]
pub(super) struct Discovery {
    cached: Option<(Check, Instant)>,
    pending: Option<mpsc::Receiver<Check>>,
}

impl Discovery {
    pub(super) fn cache(&mut self, result: Check) {
        self.pending = None;
        let ttl = match result {
            Err(Error::Limited(secs)) => secs.max(60),
            Ok(_) | Err(Error::Unsupported) => 300,
            _ => 60,
        };
        self.cached = Some((result, Instant::now() + Duration::from_secs(ttl)));
    }

    fn result(&self) -> Option<Check> {
        self.cached
            .filter(|(_, until)| *until > Instant::now())
            .map(|c| c.0)
    }

    pub(super) fn available(&self) -> bool {
        matches!(self.result(), Some(Ok(_)))
    }
    pub(super) fn supports_rotation(&self) -> bool {
        self.result() == Some(Ok(true))
    }
    pub(super) fn throttled(&self) -> bool {
        matches!(self.result(), Some(Err(Error::Limited(_))))
    }

    fn check(&mut self, ctx: &egui::Context) -> Option<Check> {
        if let Some(result) = self.result() {
            return Some(result);
        }
        if let Some(rx) = &self.pending {
            match rx.try_recv() {
                Err(mpsc::TryRecvError::Empty) => {}
                Ok(result) => self.cache(result),
                Err(_) => self.cache(Err(Error::Network)),
            }
        } else if !cfg!(test) {
            let (tx, rx) = mpsc::channel();
            self.pending = Some(rx);
            thread::spawn(move || {
                let _ = tx.send(Official::new().and_then(|http| capabilities(&http)));
            });
        }
        if self.pending.is_some() {
            ctx.request_repaint_after(Duration::from_millis(150));
        }
        self.result()
    }
}

pub(super) struct Live {
    baseline: sync_model::Baseline,
    due: Instant,
    rx: Option<ReadJob>,
    pub(super) device: Option<Device>,
    paused: bool,
    skipped: usize,
    failures: u32,
    last_error: Option<Error>,
}

type Reading = Result<(Arc<Grant>, Snapshot), Error>;
struct ReadJob {
    rx: mpsc::Receiver<Reading>,
    stop: Arc<AtomicBool>,
}
impl Drop for ReadJob {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}
impl Live {
    fn new() -> Self {
        Self {
            baseline: Default::default(),
            due: Instant::now() + EVERY,
            rx: None,
            device: None,
            paused: false,
            skipped: 0,
            failures: 0,
            last_error: None,
        }
    }

    fn resume(device: Device) -> Self {
        Self {
            device: Some(device),
            due: Instant::now(),
            ..Self::new()
        }
    }

    fn received(&mut self, db: &mut crate::Library, data: sync_model::Preview) -> bool {
        self.due = Instant::now() + EVERY;
        self.failures = 0;
        self.last_error = None;
        self.skipped = data.skipped;
        if self.device.is_some() {
            data.apply_remembered(db)
        } else {
            data.apply_sync(db, &mut self.baseline)
        }
    }

    fn delay(&mut self, error: Error) {
        self.failures = (self.failures + 1).min(4);
        let backoff = 60 << (self.failures - 1);
        let secs = match error {
            Error::Limited(n) => n.max(backoff),
            _ => backoff,
        };
        self.last_error = Some(error);
        self.due = Instant::now() + Duration::from_secs(secs);
    }

    fn poll(&mut self, grant: Option<Arc<Grant>>, ctx: &egui::Context) -> Option<Reading> {
        if self.paused {
            return None;
        }
        let now = Instant::now();
        if self.rx.is_none() && now >= self.due {
            let grant = grant.clone();
            let device = self.device.clone();
            let (tx, rx) = mpsc::channel();
            let stop = Arc::new(AtomicBool::new(false));
            self.rx = Some(ReadJob {
                rx,
                stop: stop.clone(),
            });
            thread::spawn(move || {
                let result = Official::new().and_then(|http| {
                    guard(&stop)?;
                    if let Some(device) = device {
                        return device.read(&http, grant, &stop);
                    }
                    let g = grant.ok_or(Error::Rejected)?;
                    fetch(&http, &g).map(|snapshot| (g, snapshot))
                });
                let _ = tx.send(result);
            });
        }
        if let Some(job) = &self.rx {
            let result = match job.rx.try_recv() {
                Err(mpsc::TryRecvError::Empty) => {
                    ctx.request_repaint_after(Duration::from_millis(150));
                    return None;
                }
                Err(_) => Err(Error::Network),
                Ok(result) => result,
            };
            self.rx = None;
            return Some(result);
        }
        let wake = if self.device.is_some() {
            self.due
        } else {
            grant.map_or(self.due, |g| self.due.min(g.expiry))
        };
        ctx.request_repaint_after(wake.saturating_duration_since(now));
        None
    }
}

impl Link {
    fn stop_sync(&mut self, error: Error) {
        self.live = None;
        self.cancel();
        if let Some((grant, _)) = self.session.take() {
            if error != Error::Rejected {
                discard(grant);
            }
        }
        self.error = Some(error);
    }

    fn refresh(&mut self, db: &mut crate::Library, ctx: &egui::Context) -> Result<bool, Error> {
        let Some(live) = &mut self.live else {
            return Ok(false);
        };
        let owner = db.p.orbit_owner.as_ref().ok_or(Error::OtherAccount)?;
        if live.device.as_ref().is_some_and(|d| !d.matches(&db.p))
            || self.session.as_ref().is_some_and(|(_, id)| id != owner)
            || (live.device.is_none() && self.session.is_none())
        {
            return Err(Error::OtherAccount);
        }
        let Some(result) = live.poll(self.session.as_ref().map(|(g, _)| g.clone()), ctx) else {
            return Ok(false);
        };
        let (grant, snapshot) = match result {
            Ok(pair) => pair,
            Err(error @ (Error::Network | Error::Limited(_))) => {
                if matches!(error, Error::Limited(_)) {
                    self.discovery.cache(Err(error))
                }
                live.delay(error);
                ctx.request_repaint_after(live.due.saturating_duration_since(Instant::now()));
                return Ok(false);
            }
            Err(error) => return Err(error),
        };
        // Validate again on arrival, before any mutation, even if the worker
        // started while the session was still valid.
        let stale = |session: &mut Option<(Arc<Grant>, String)>, live: &mut Live| {
            if live.device.is_none() {
                return Err(Error::Rejected);
            }
            // A late result after sleep is not a device revocation.
            *session = None;
            live.due = Instant::now();
            ctx.request_repaint();
            Ok(false)
        };
        if grant.expiry <= Instant::now() {
            return stale(&mut self.session, live);
        }
        if &challenge(&snapshot.account) != owner {
            return Err(Error::OtherAccount);
        }
        let data = sync_model::parse(&snapshot.music, db).map_err(|_| Error::Invalid)?;
        if grant.expiry <= Instant::now() {
            return stale(&mut self.session, live);
        }
        self.session = Some((grant, owner.clone()));
        let changed = live.received(db, data);
        ctx.request_repaint_after(EVERY);
        Ok(changed)
    }
}

impl Sonexo {
    pub(super) fn disconnect_web(&mut self) {
        if self.protect {
            return;
        }
        if self.db.p.web_slot.is_none() {
            self.web_link.run(true, false, &self.db.p);
            return;
        }
        // Persist the sign-out *before* starting I/O. On a locked
        // keychain or interrupted shutdown we can only retry deletion.
        self.web_link = Link::default();
        self.db.p.web_forget = self.db.p.web_slot.take();
        self.db.p.web_baseline = None;
        self.dirty = true;
        self.save();
        self.retry_disconnect();
    }

    fn retry_disconnect(&mut self) {
        if self.protect || self.web_link.cleanup.is_some() {
            return;
        }
        let Some(slot) = self.db.p.web_forget.as_deref() else {
            return;
        };
        let device = Device::bound(&self.db.p, slot);
        self.web_link.cleanup_error = None;
        let online = !self.db.p.offline;
        let (tx, rx) = mpsc::channel();
        self.web_link.cleanup = Some(rx);
        thread::spawn(move || {
            let result = device.and_then(|d| {
                let http = online.then(Official::new).and_then(Result::ok);
                d.remove(http.as_ref())
            });
            let _ = tx.send(result);
        });
    }

    pub(crate) fn tick_web_music(&mut self, ctx: &egui::Context) {
        let link = &mut self.web_link;
        if self.db.p.web_forget.is_some() && link.cleanup.is_none() {
            if link.cleanup_error.is_none() {
                self.retry_disconnect();
            }
            return;
        }
        if let Some(rx) = &link.cleanup {
            let result = match rx.try_recv() {
                Ok(done) => done,
                Err(mpsc::TryRecvError::Empty) => {
                    ctx.request_repaint_after(Duration::from_millis(100));
                    return;
                }
                Err(_) => Err(Error::Storage),
            };
            link.cleanup = None;
            link.cleanup_error = result.err();
            if matches!(result, Ok(()) | Err(Error::Revocation)) {
                self.db.p.web_forget = None;
                self.dirty = true;
                self.save();
            }
            if let Err(e) = result {
                self.note(e.label(self.en))
            }
            return;
        }
        if self.db.p.offline || self.protect {
            // Drop the short access grant and stop reads. The user can still sign out locally.
            link.discovery.pending = None;
            link.session = None;
            link.live = None;
            link.cancel();
            return;
        }
        if link.live.is_none() && self.db.p.web_slot.is_some() {
            match Device::from_profile(&self.db.p) {
                Ok(Some(device)) => {
                    link.live = Some(Live::resume(device));
                }
                Err(e) => {
                    link.error = Some(e);
                    return;
                }
                Ok(None) => return,
            }
        }
        let was_live = link.live.is_some();
        link.expire();
        if was_live && link.live.is_none() {
            self.note(self.tr(
                "Terminó el permiso de lectura. Vuelve a Mi perfil para continuar.",
                "Read access ended. Return to My profile to reconnect.",
            ));
            return;
        }
        if link.joining {
            if self.panel != Some(WebProfile) {
                link.cancel();
                return;
            }
            link.poll(&self.db);
            if link.job.is_some() {
                ctx.request_repaint_after(Duration::from_millis(80));
                return;
            }
            link.joining = false;
            link.expire();
            let (Some((_, owner)), Some(preview)) = (&link.session, link.preview.take()) else {
                return;
            };
            if self
                .db
                .p
                .orbit_owner
                .as_ref()
                .is_some_and(|expected| expected != owner)
            {
                link.stop_sync(Error::OtherAccount);
                return;
            }
            let mut live = Live::new();
            if let Some(pending) = link.pending_device.take() {
                let device = pending.claim();
                self.db.p.web_slot = Some(device.slot.clone());
                live.device = Some(device);
            }
            live.received(&mut self.db, preview);
            let skipped = live.skipped;
            self.db.p.orbit_owner = Some(owner.clone());
            link.live = Some(live);
            self.dirty = true;
            self.go(Orbit);
            self.save();
            ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(false));
            ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            if !self.dirty {
                if skipped == 0 {
                    self.note(self.tr(
                        "Tu órbita se actualizó. Sincronización activa.",
                        "Orbit updated. Sync is active.",
                    ));
                } else {
                    self.note(self.tr(
                        "Sincronización parcial. Revisa las canciones pendientes en Mi perfil.",
                        "Partial sync. Check unresolved songs in My profile.",
                    ));
                }
            }
            return;
        }
        match link.refresh(&mut self.db, ctx) {
            Ok(true) => {
                self.dirty = true;
                if matches!(self.view, Orbit | crate::View::Playlist(_)) {
                    let selected = self.graph.get(self.picked).map(|node| node.view);
                    self.rebuild();
                    if let Some(pos) = self
                        .graph
                        .iter()
                        .position(|node| Some(node.view) == selected)
                    {
                        self.picked = pos;
                    }
                }
                self.save();
            }
            Ok(false) => {}
            Err(error) => {
                if let Some(live) = link.live.as_mut().filter(|l| l.device.is_some()) {
                    link.session = None;
                    if matches!(error, Error::Rejected | Error::OtherAccount) {
                        link.stop_sync(error);
                        self.db.p.web_slot = None;
                        self.db.p.web_baseline = None;
                        self.dirty = true;
                        self.save();
                    } else {
                        // A locked keychain or a service downgrade needs an
                        // explicit retry. Do not open the browser on a timer.
                        live.paused = true;
                        live.last_error = Some(error);
                    }
                } else {
                    link.stop_sync(error);
                }
                self.note(error.label(self.en));
            }
        }
    }
}

impl Sonexo {
    pub(super) fn live_status(&mut self, ui: &mut Ui) {
        let Some(live) = &self.web_link.live else {
            return;
        };
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        ui.strong(tr(
            "Google · Mi órbita de sonexo.app",
            "Google · My sonexo.app orbit",
        ));
        let now = Instant::now();
        let ttl = self.web_link.session.as_ref().map_or(0, |(g, _)| {
            g.expiry.saturating_duration_since(now).as_secs()
        });
        let device = live.device.is_some();
        let state = if live.rx.is_some() {
            tr("Actualizando…", "Updating…")
        } else if live.last_error.is_some() {
            tr("En pausa", "Paused")
        } else {
            tr("Sincronización activa", "Sync is active")
        };
        ui.colored_label(
            if live.last_error.is_none() {
                ui::AQUA
            } else {
                ui::GOLD
            },
            if device {
                format!("{state} · {}", tr("Solo lectura", "Read only"))
            } else {
                format!(
                    "{state} · {} · {}:{:02}",
                    tr("Solo lectura", "Read only"),
                    ttl / 60,
                    ttl % 60
                )
            },
        );
        if let Some(error) = live.last_error {
            if live.paused {
                let text = match error {
                    Error::Unsupported if device => tr(
                        "Sonexo.app no ofrece renovación en este momento. Tu sesión sigue guardada.",
                        "Sonexo.app is not offering renewal right now. Your session is still saved.",
                    ),
                    _ => error.label(en),
                };
                muted(ui, text);
            } else if !device && live.due.saturating_duration_since(now).as_secs() >= ttl {
                muted(ui,tr("Sonexo no respondió a tiempo. Vuelve a conectar cuando termine el permiso.",
                  "Sonexo did not respond in time. Reconnect when permission expires."));
            } else {
                let secs = live.due.saturating_duration_since(now).as_secs();
                muted(
                    ui,
                    &if en {
                        format!("Retrying in {secs} s.")
                    } else {
                        format!("Reintento en {secs} s.")
                    },
                );
            }
        } else if device {
            muted(
                ui,
                tr(
                    "Sesión guardada en este equipo. La app busca cambios al abrir y cada minuto.",
                    "Session saved on this device. The app checks at startup and every minute.",
                ),
            );
        } else {
            muted(ui, tr("Revisamos tu música cada minuto hasta que termine el permiso. No enviamos tus cambios a sonexo.app.",
                       "Music is checked every minute until permission expires. No changes are sent to sonexo.app."));
        }
        if live.skipped != 0 {
            let n = live.skipped;
            ui.colored_label(
                ui::GOLD,
                if en {
                    format!("Unrecognized references: {n}")
                } else {
                    format!("Referencias sin identificar: {n}")
                },
            );
        }
        let retry = live.paused;
        let busy = live.rx.is_some();
        let can_sync = live.last_error.is_none() || retry;
        ui.horizontal_wrapped(|ui| {
            if device
                && !busy
                && can_sync
                && action(
                    ui,
                    ic::ARROWS_CLOCKWISE,
                    if retry {
                        tr("Reintentar", "Retry")
                    } else {
                        tr("Sincronizar ahora", "Sync now")
                    },
                    false,
                )
            {
                if let Some(l) = self.web_link.live.as_mut() {
                    l.paused = false;
                    l.due = Instant::now();
                }
                ui.ctx().request_repaint();
            }
            if action(ui, ic::PLANET, tr("Ver mi órbita", "View my orbit"), true) {
                self.go(Orbit);
            }
            if action(ui, ic::X, tr("Desconectar", "Disconnect"), false) {
                self.disconnect_web();
            }
        });
        ui.ctx().request_repaint_after(Duration::from_secs(1));
    }

    pub(crate) fn private_profile(&mut self, ui: &mut Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        if self.web_link.live.is_some() {
            self.live_status(ui);
            return;
        }
        if self.web_link.cleanup.is_some() {
            ui.label(tr("Desconectando…", "Disconnecting…"));
            return;
        }
        if let Some(error) = self.web_link.cleanup_error {
            ui.colored_label(ui::GOLD, error.label(en));
        }
        if self.db.p.web_forget.is_some() {
            muted(
                ui,
                tr(
                    "Sesión cerrada. Falta eliminar el permiso guardado en este equipo.",
                    "Signed out. The device still needs to clear its saved permission.",
                ),
            );
            if !self.protect
                && action(
                    ui,
                    ic::X,
                    tr("Reintentar desconexión", "Retry disconnect"),
                    false,
                )
            {
                self.retry_disconnect();
            }
            return;
        }
        if self.db.p.web_slot.is_some() {
            ui.strong(tr("Mi órbita de sonexo.app", "My sonexo.app orbit"));
            if let Some(error) = self.web_link.error {
                ui.colored_label(ui::GOLD, error.label(en));
            } else {
                muted(
                    ui,
                    if self.db.p.offline {
                        tr(
                            "Sin conexión. La sincronización está en pausa.",
                            "Offline. Sync is paused.",
                        )
                    } else {
                        tr("Restaurando sesión…", "Restoring session…")
                    },
                );
            }
            if !self.protect && action(ui, ic::X, tr("Desconectar", "Disconnect"), false) {
                self.disconnect_web();
            }
            return;
        }
        if !self.web_link.joining {
            self.web_link.poll(&self.db);
        }
        if let Some(job) = &self.web_link.job {
            if job.render(ui, en, self.web_link.joining) {
                self.web_link.cancel();
            }
            return;
        }
        if let Some(error) = self.web_link.error {
            ui.colored_label(ui::GOLD, error.label(en));
        }
        if self.db.p.offline {
            muted(ui, tr("Estás sin conexión.", "You're offline."));
            return;
        }
        let connected = self.web_link.session.is_some();
        let available = if self.protect {
            Some(Err(Error::Local))
        } else if connected && !self.web_link.discovery.throttled() {
            Some(Ok(false))
        } else {
            self.web_link.discovery.check(ui.ctx())
        };
        match available {
            Some(Ok(renewable)) => {
                ui.strong(tr("Mi órbita de sonexo.app", "My sonexo.app orbit"));
                ui.label(tr("Al autorizar en sonexo.app, se añadirán a este perfil tus canciones, favoritos, álbumes y listas.",
                         "Approval on sonexo.app adds your songs, favorites, albums and playlists to this profile."));
                if renewable && !connected {
                    ui.checkbox(
                        &mut self.web_link.remember,
                        tr(
                            "Mantener la sesión en este equipo",
                            "Stay signed in on this device",
                        ),
                    );
                    muted(
                        ui,
                        if self.web_link.remember {
                            tr("Se guardará el permiso en el llavero del sistema. Lectura automática al abrir y cada minuto.", "Permission will be saved in the system keychain. Read-only sync at launch and every minute.")
                        } else {
                            tr(
                                "Sesión temporal de solo lectura, hasta 15 minutos.",
                                "Temporary read-only session, up to 15 minutes.",
                            )
                        },
                    );
                } else {
                    muted(ui,tr("Solo lectura cada minuto durante un máximo de 15 minutos. Tu música queda guardada en este equipo.",
                         "Read-only sync every minute for up to 15 minutes. Imported music stays on this device."));
                }
                if self.db.p.github.is_some() {
                    muted(ui,tr("Mi órbita reúne las canciones de ambas cuentas. GitHub también puede sincronizar la música importada y tus galaxias nativas.",
                                "My Orbit combines songs from both accounts. GitHub can also sync imported music and your native galaxies."));
                }
                ui.add_space(5.);
                let (icon, text) = if connected {
                    (
                        ic::ARROWS_CLOCKWISE,
                        tr("Activar sincronización", "Enable sync"),
                    )
                } else {
                    (
                        ic::GOOGLE_LOGO,
                        tr("Continuar con Google", "Continue with Google"),
                    )
                };
                if action(ui, icon, text, true) && !cfg!(test) {
                    self.web_link.run(false, true, &self.db.p);
                    self.web_link.joining = self.web_link.job.is_some();
                }
            }
            None => {
                ui.horizontal_wrapped(|ui| {
                    ui.spinner();
                    ui.label(tr(
                        "Comprobando acceso a tu órbita…",
                        "Checking orbit access…",
                    ));
                });
            }
            Some(Err(error)) => {
                ui.strong(tr("Iniciar sesión en sonexo.app", "Sign in on sonexo.app"));
                ui.label(tr("En el menú de tres puntos de la web, elige «Mi perfil» para entrar con Google.",
                            "Choose “My profile” from the website’s three-dot menu to sign in with Google."));
                let msg = if self.protect {
                    tr(
                        "Este perfil es de solo lectura.",
                        "This profile is read-only.",
                    )
                } else if matches!(error, Error::Unsupported) {
                    tr(
                        "Sonexo.app aún no permite sincronizar la órbita privada con esta app.",
                        "Desktop orbit sync is not enabled on sonexo.app yet.",
                    )
                } else {
                    tr("No se pudo confirmar la sincronización privada. La sesión web se queda en el navegador.", "Private sync could not be confirmed. Web sign-in stays in your browser.")
                };
                muted(ui, msg);
                ui.add_space(6.);
                if action(
                    ui,
                    ic::ARROW_SQUARE_OUT,
                    tr("Abrir sonexo.app", "Open sonexo.app"),
                    true,
                ) {
                    self.open_account_page();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::web_link::roundtrip::Site;
    use sonexo_desktop_link::Broker;
    use std::sync::Mutex;

    pub(super) fn fixture() -> (egui::Context, Sonexo) {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = false;
        app.db.p.saver = true;
        app.open(WebProfile);
        (ctx, app)
    }

    fn receive_initial(app: &mut Sonexo, grant: Arc<Grant>, data: Snapshot) {
        let (tx, rx) = mpsc::channel();
        app.web_link.joining = true;
        app.web_link.job = Some(Job {
            pairing: None,
            rx,
            stop: Arc::new(AtomicBool::new(false)),
            status: ("", ""),
        });
        assert!(tx.send(Event::Music(grant, data)).is_ok());
    }

    fn deliver(app: &mut Sonexo, result: Result<Snapshot, Error>) {
        let (tx, rx) = mpsc::channel();
        app.web_link.live.as_mut().unwrap().rx = Some(ReadJob {
            rx,
            stop: Arc::new(AtomicBool::new(false)),
        });
        let grant = app.web_link.session.as_ref().unwrap().0.clone();
        assert!(tx.send(result.map(|snap| (grant, snap))).is_ok());
    }

    fn active() -> (egui::Context, Sonexo) {
        let (ctx, mut app) = fixture();
        receive_initial(
            &mut app,
            super::super::tests::grant(),
            super::super::tests::music("account"),
        );
        app.tick_web_music(&ctx);
        assert!(app.web_link.live.is_some());
        (ctx, app)
    }

    #[test]
    fn browser_consent_opens_orbit_then_revocation_ends_sync() {
        let site = Site(Mutex::new(Broker::new()));
        let grant = Arc::new(site.link("allow").unwrap());
        let first = fetch(&site, &grant).unwrap();
        let (ctx, mut app) = fixture();
        receive_initial(&mut app, grant.clone(), first);
        assert!(app.db.orbit().is_empty());
        app.tick_web_music(&ctx);
        assert!(app.web_link.linked());
        assert_eq!(app.view, Orbit);
        assert!(app.panel.is_none());
        assert!(app.web_link.preview.is_none());
        assert_eq!(app.db.orbit().len(), 2);
        assert_eq!(app.db.p.lists[0].ids.len(), 2);
        let stored = serde_json::to_string(&app.db.snapshot()).unwrap();
        assert!(!stored.contains(&grant.token) && !stored.contains("private-"));
        assert!(!stored.contains(&fetch(&site, &grant).unwrap().account));
        let i = app.db.search("The Scientist Coldplay")[0];
        app.go(crate::View::Song(i));
        app.now = Some(i);
        app.queue.push_back(i);
        app.db.stat_mut(i).liked = false;
        let mut next = fetch(&site, &grant).unwrap();
        let mut music: serde_json::Value = serde_json::from_slice(&next.music).unwrap();
        music["orbit"][0]["plays"] = 30.into();
        next.music = serde_json::to_vec(&music).unwrap();
        deliver(&mut app, Ok(next));
        app.tick_web_music(&ctx);
        assert_eq!(app.db.stat(i).plays, 30);
        assert!(!app.db.stat(i).liked);
        assert_eq!(app.view, crate::View::Song(i));
        assert_eq!(app.now, Some(i));
        assert_eq!(app.queue.front(), Some(&i));
        assert_eq!(app.db.p.lists.len(), 1);
        assert_eq!(app.db.p.lists[0].ids.len(), 2);
        revoke(&site, &grant).unwrap();
        deliver(&mut app, fetch(&site, &grant));
        app.tick_web_music(&ctx);
        assert!(!app.web_link.linked());
        assert!(app.web_link.live.is_none() && app.web_link.session.is_none());
        assert_eq!(app.web_link.error, Some(Error::Rejected));
        assert_eq!(app.db.stat(i).plays, 30);
    }

    #[test]
    fn closed_or_cancelled_sign_in_never_auto_imports() {
        let (ctx, mut app) = fixture();
        receive_initial(
            &mut app,
            super::super::tests::grant(),
            super::super::tests::music("account"),
        );
        app.close();
        app.tick_web_music(&ctx);
        assert!(app.db.orbit().is_empty() && app.db.p.orbit_owner.is_none());
        assert!(app.web_link.live.is_none());
    }

    #[test]
    fn limits_do_not_prompt_for_google_again_or_poll_in_a_loop() {
        let (ctx, mut app) = active();
        let before = Instant::now();
        assert!(app.web_link.live.as_ref().unwrap().due > before + Duration::from_secs(55));
        deliver(&mut app, Err(Error::Limited(183)));
        app.tick_web_music(&ctx);
        let deadline = app.web_link.live.as_ref().unwrap().due;
        assert!(deadline >= before + Duration::from_secs(183));
        for _ in 0..30 {
            app.tick_web_music(&ctx);
        }
        let live = app.web_link.live.as_ref().unwrap();
        assert!(live.rx.is_none() && app.web_link.job.is_none());
        assert_eq!(live.due, deadline);
        assert!(app.web_link.discovery.throttled());
        assert!(app.panel.is_none());
    }

    #[test]
    fn queued_music_is_dropped_after_account_or_permission_changes() {
        for scenario in [
            "owner",
            "different",
            "expiry",
            "offline",
            "protected",
            "invalid",
        ] {
            let (ctx, mut app) = active();
            let mut data = super::super::tests::music(if scenario == "different" {
                "second"
            } else {
                "account"
            });
            data.music = if scenario == "invalid" {
                br#"{"invalid":1}"#.to_vec()
            } else {
                br#"{"version":1,"orbit":[],"saved":[["1440838039","Let It Happen"]],"albums":[],"playlists":[]}"#.to_vec()
            };
            deliver(&mut app, Ok(data));
            match scenario {
                "owner" => app.db.p.orbit_owner = Some("other".into()),
                "expiry" => {
                    app.web_link.session.as_mut().unwrap().0 = Arc::new(Grant {
                        token: "expired".into(),
                        expiry: Instant::now(),
                    })
                }
                "offline" => app.db.p.offline = true,
                "protected" => app.protect = true,
                _ => {}
            }
            let before = serde_json::to_value(app.db.snapshot()).unwrap();
            app.tick_web_music(&ctx);
            assert!(
                app.web_link.live.is_none() && app.web_link.session.is_none(),
                "{scenario}"
            );
            assert_eq!(
                before,
                serde_json::to_value(app.db.snapshot()).unwrap(),
                "{scenario}"
            );
        }
    }

    #[test]
    fn profile_keeps_web_consent_above_github_library_cards() {
        let (ctx, mut app) = fixture();
        app.en = false;
        app.db.p.github = Some(crate::github::Remembered {
            id: 7,
            login: "demo".into(),
            ..Default::default()
        });
        app.web_link.discovery.cache(Ok(false));
        let labels = profile_text(&ctx, &mut app);
        let y = |label: &str| {
            labels
                .iter()
                .find(|(_, s)| s.ends_with(label))
                .unwrap_or_else(|| panic!("Missing {label} in {labels:?}"))
                .0
        };
        assert!(y("@demo · GitHub") < y("Continuar con Google"));
        assert!(y("Continuar con Google") < y("Canciones guardadas"));
    }

    pub(super) fn profile_text(ctx: &egui::Context, app: &mut Sonexo) -> Vec<(f32, String)> {
        ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                ui.set_width(640.);
                app.web_profile(ui);
            });
        })
        .shapes
        .into_iter()
        .filter_map(|shape| match shape.shape {
            egui::Shape::Text(t) => Some((t.pos.y, t.galley.text().to_owned())),
            _ => None,
        })
        .collect()
    }

    #[test]
    fn web_consent_keeps_github_login_and_library_available() {
        let (ctx, mut app) = active();
        app.open(WebProfile);
        app.en = false;
        let labels = profile_text(&ctx, &mut app);
        let has = |name: &str| labels.iter().any(|(_, text)| text.ends_with(name));
        for text in [
            "Desconectar",
            "Servicios de música",
            "Canciones guardadas",
            "Mis galaxias",
        ] {
            assert!(has(text), "{labels:?}");
        }
        assert!(!has("Continuar con Google") && has("Continuar con GitHub"));
        assert!(has("Biblioteca en GitHub"));
    }

    #[test]
    fn profile_only_offers_google_when_the_official_service_is_ready() {
        let (ctx, mut app) = fixture();
        for result in [
            Err(Error::Unsupported),
            Err(Error::Limited(65)),
            Ok(false),
            Ok(true),
        ] {
            app.web_link.discovery.cache(result);
            for en in [false, true] {
                app.en = en;
                let output = ctx.run(Default::default(), |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| app.web_profile(ui));
                });
                let mut labels = Vec::new();
                for shape in output.shapes {
                    if let egui::Shape::Text(t) = shape.shape {
                        labels.push(t.galley.text().to_owned())
                    }
                }
                let has = |label: &str| labels.iter().any(|s| s.ends_with(label));
                assert_eq!(
                    has(if en {
                        "Continue with Google"
                    } else {
                        "Continuar con Google"
                    }),
                    result.is_ok(),
                    "{labels:?}"
                );
                assert_eq!(
                    has(if en {
                        "Open sonexo.app"
                    } else {
                        "Abrir sonexo.app"
                    }),
                    result.is_err(),
                    "{labels:?}"
                );
                assert_eq!(
                    has(if en {
                        "Stay signed in on this device"
                    } else {
                        "Mantener la sesión en este equipo"
                    }),
                    result == Ok(true),
                    "{labels:?}"
                );
                assert!(has(if en {
                    "Continue with GitHub"
                } else {
                    "Continuar con GitHub"
                }));
                assert!(!labels.iter().any(|l| l.contains("JSON")));
            }
        }
    }
}

#[cfg(test)]
mod remembered;
