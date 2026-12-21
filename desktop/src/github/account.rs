//! The GitHub account plays the role Google plays on sonexo.app: My profile
//! shows who is signed in, the session is remembered in the system keychain
//! and the library follows the account through a private repository.
//! Synchronization is three-way against the last snapshot, so removals and
//! Clear counts on any device are kept instead of being merged back.
use super::*;
use crate::library::Library;
use serde::{Deserialize, Serialize};
use std::time::SystemTime;

/// Remembered account. Stored in the library profile, never a credential:
/// the token lives in the system keychain under `slot`.
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub(crate) struct Remembered {
    pub(crate) slot: String,
    pub(crate) id: u64,
    pub(crate) login: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) repo: Option<Repo>,
    /// Library file last confirmed on GitHub, the common ancestor for the
    /// next three-way synchronization.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) settings: Option<String>,
    /// Unix seconds of the last completed synchronization.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) synced: Option<u64>,
    pub(crate) automatic: bool,
}

impl Default for Remembered {
    fn default() -> Self {
        Self {
            slot: String::new(),
            id: 0,
            login: String::new(),
            name: None,
            repo: None,
            base: None,
            settings: None,
            synced: None,
            automatic: true,
        }
    }
}

pub(super) struct Pulled {
    repo: Repo,
    library: Option<client::Remote>,
    settings: Option<client::Remote>,
}

/// How often to look for changes made on other devices.
const PULL_EVERY: Duration = Duration::from_secs(5 * 60);
/// How often to compare the local library with the last snapshot.
const LOOK_EVERY: Duration = Duration::from_secs(20);
const RETRY_AFTER: Duration = Duration::from_secs(90);
/// Repositories checked for an existing library before asking the user.
const MAX_SEARCH: usize = 30;

fn only<T>(mut found: Vec<T>) -> Option<T> {
    (found.len() == 1).then(|| found.remove(0))
}

/// Choose without asking: the only repository, or the secret gist when
/// there is no repository. With several, look for the library first.
fn automatic(repos: &[Repo]) -> Option<Repo> {
    let real: Vec<&Repo> = repos.iter().filter(|r| !r.is_gist()).collect();
    match real.as_slice() {
        [only] => Some((*only).clone()),
        [] => repos.iter().find(|r| r.is_gist()).cloned(),
        _ => None,
    }
}

#[derive(Default)]
pub(super) struct State {
    resumed: bool,
    /// One explicit request for the current account and repository only.
    manual_once: bool,
    due: Option<Instant>,
    pulled: Option<Instant>,
    looked: Option<Instant>,
    retries: u8,
    /// Stops automatic writes after an unreadable or foreign remote file.
    stopped: bool,
    pub(super) keychain: Option<keychain::Problem>,
    /// Signed in on GitHub, but the remembered session expired or failed.
    pub(super) expired: bool,
    avatar: Option<eframe::egui::TextureHandle>,
    avatar_job: Option<mpsc::Receiver<Option<Vec<u8>>>>,
    avatar_tried: bool,
    pending: Option<(Vec<u8>, Vec<u8>)>,
    /// The secret gist is sealed with a key this computer lacks.
    locked: bool,
    /// A typed link code is being tried.
    linking: bool,
    wrong_code: bool,
    /// The search for the repository holding the library finished.
    searched: bool,
    search_after: Option<Instant>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

impl Link {
    pub(crate) fn avatar(&self) -> Option<&eframe::egui::TextureHandle> {
        self.sync.avatar.as_ref()
    }

    /// This computer needs the link code to open the sealed library.
    pub(crate) fn locked(&self) -> bool {
        self.sync.locked
    }

    pub(crate) fn wrong_code(&self) -> bool {
        self.sync.wrong_code
    }

    /// The code to type on another computer, once the gist is in use.
    pub(crate) fn link_code(&self) -> Option<String> {
        if !self.selected.as_ref().is_some_and(|r| r.is_gist()) {
            return None;
        }
        self.session.as_ref()?.key.as_ref().map(|k| k.code())
    }

    /// Try a link code typed by the user. A wrong but well-formed code is
    /// caught by the next read, which cannot open the library with it.
    pub(crate) fn link(&mut self, code: &str) -> bool {
        let Some(key) = sealed::Key::parse(code) else {
            self.sync.wrong_code = true;
            return false;
        };
        let Some(session) = self.session.as_mut() else {
            return false;
        };
        self.sync.keychain = keychain::save_key(session.id, &key).err();
        session.key = Some(key);
        self.sync.locked = false;
        self.sync.wrong_code = false;
        self.sync.linking = true;
        self.sync_now();
        true
    }

    /// Ask GitHub again for the repositories Sonexo may use, for example
    /// after installing the app or granting it a repository.
    pub(crate) fn refresh(&mut self) {
        if self.job.is_some() {
            return;
        }
        self.session = None;
        self.sync.resumed = false;
        self.sync.manual_once = false;
        self.sync.due = None;
        self.sync.searched = false;
        self.sync.search_after = None;
    }

    /// Looking for the repository that already holds the library.
    pub(crate) fn searching(&self) -> bool {
        self.job
            .as_ref()
            .is_some_and(|j| matches!(j.task, Task::Find))
    }

    pub(crate) fn syncing(&self) -> bool {
        self.job
            .as_ref()
            .is_some_and(|j| matches!(j.task, Task::Pull | Task::Push | Task::Resume))
    }

    /// A remembered account whose session must be renewed.
    pub(crate) fn expired(&self) -> bool {
        self.sync.expired
    }

    pub(crate) fn signed_in(&self) -> bool {
        self.session.is_some()
    }

    /// Schedule background work, still subject to the automatic preference.
    pub(crate) fn sync_now(&mut self) {
        if self.sync.stopped {
            self.notice = None;
        }
        self.sync.stopped = false;
        self.sync.retries = 0;
        self.sync.due = Some(Instant::now());
    }

    /// Only the explicit Sync buttons may override automatic sync for one pull.
    pub(crate) fn sync_manually(&mut self) {
        if self.selected.is_some() {
            self.sync_now();
            self.sync.manual_once = true;
        }
    }

    fn sync_requested(&mut self, automatic: bool) -> bool {
        if self.sync.stopped {
            self.sync.manual_once = false;
            return false;
        }
        if std::mem::take(&mut self.sync.manual_once) {
            self.sync.due = Some(Instant::now());
            return true;
        }
        automatic
    }

    fn account_for_session(db: &mut Library, id: u64, slot: Option<&str>) -> Remembered {
        let previous = db.p.github.take();
        if let Some(old) = previous {
            if old.id == id {
                return old;
            }
            if keychain::valid_slot(&old.slot) && slot != Some(old.slot.as_str()) {
                let _ = keychain::forget(&old.slot);
            }
        }
        // Reading a private Sonexo orbit never grants a new GitHub account
        // automatic access to its contents.
        Remembered {
            id,
            automatic: db.p.orbit_owner.is_none(),
            ..Default::default()
        }
    }

    fn adopt(&mut self, db: &mut Library, session: Session, slot: Option<String>) {
        let mut account = Self::account_for_session(db, session.id, slot.as_deref());
        if let Some(slot) = slot {
            account.slot = slot;
        }
        account.login = session.login.clone();
        account.name = session.name.clone();
        // Keep a remembered repository only while the session can still
        // reach it. With a single eligible repository, choose it.
        account.repo = account
            .repo
            .filter(|r| session.repos.contains(r))
            .or_else(|| automatic(&session.repos));
        if account.repo.is_none() {
            account.base = None;
            account.settings = None;
        }
        self.selected = account.repo.clone();
        self.sync.manual_once = false;
        self.sync.due = account.automatic.then(Instant::now);
        db.p.github = Some(account);
        self.session = Some(session);
        self.sync.expired = false;
        self.sync.stopped = false;
        self.sync.retries = 0;
        self.sync.avatar_tried = false;
        self.sync.searched = false;
        self.sync.search_after = None;
    }

    /// Choose the private repository that holds this account's library.
    pub(super) fn choose(&mut self, db: &mut Library, repo: Repo) {
        if let Some(account) = db.p.github.as_mut() {
            if account.repo.as_ref() != Some(&repo) {
                account.base = None;
                account.settings = None;
            }
            account.repo = Some(repo.clone());
        }
        self.selected = Some(repo);
        self.notice = None;
        self.sync.manual_once = false;
        self.sync_now();
    }

    /// Forget the session on this device. The library stays here and on
    /// GitHub. Revoking the app's access is done in GitHub's settings.
    pub(crate) fn sign_out(&mut self, db: &mut Library) {
        if let Some(account) = db.p.github.take() {
            if keychain::valid_slot(&account.slot) {
                let _ = keychain::forget(&account.slot);
            }
        }
        *self = Self {
            notice: Some(Notice::SignedOut),
            sync: State {
                resumed: true,
                ..Default::default()
            },
            ..Default::default()
        };
    }

    /// Delete Sonexo's files from the repository, then sign out. The
    /// repository and its Git history stay under the user's control.
    pub(super) fn delete(&mut self) {
        let (Some(session), Some(repo)) = (self.session.clone(), self.selected.clone()) else {
            return;
        };
        self.start(Task::Delete, move |stop, _| {
            for name in [client::FILE, client::SETTINGS] {
                if let Some(remote) = session.load_file(&repo, name)? {
                    session.delete_file(&repo, name, &remote.sha, stop)?;
                }
            }
            Ok(Event::Deleted)
        });
    }

    fn resume(&mut self, account: &Remembered) {
        let Some(id) = client_id() else { return };
        let slot = account.slot.clone();
        self.start(Task::Resume, move |stop, _| {
            let credentials = match keychain::load(&slot) {
                Ok(Some(c)) => c,
                Ok(None) => return Err(Notice::SignedOut),
                Err(problem) => return Err(Notice::Keychain(problem)),
            };
            let mut session = client::resume(&id, credentials, slot, stop)?;
            session.key = keychain::load_key(session.id).ok().flatten();
            Ok(Event::Resumed(session))
        });
    }

    /// With several eligible repositories, another computer may already have
    /// chosen one. Pick the only repository that holds a Sonexo library.
    fn find(&mut self) {
        let Some(session) = self.session.clone() else {
            return;
        };
        self.sync.search_after = Some(Instant::now() + RETRY_AFTER);
        self.start(Task::Find, move |stop, _| {
            let mut found = Vec::new();
            for repo in session.repos.iter().take(MAX_SEARCH) {
                if stop.load(Ordering::Acquire) {
                    return Err(Error::Cancelled.into());
                }
                match session.load_file(repo, client::FILE) {
                    Ok(Some(_)) => found.push(repo.clone()),
                    Ok(None) => {}
                    Err(e @ (Error::Network | Error::Limited | Error::Auth | Error::Expired)) => {
                        return Err(e.into())
                    }
                    // A sealed gist holds a library even before it is linked.
                    Err(Error::Locked) => found.push(repo.clone()),
                    // An unreadable repository is simply not the library.
                    Err(_) => {}
                }
            }
            // No library anywhere yet: start one in the secret gist.
            let gist = session.repos.iter().find(|r| r.is_gist()).cloned();
            Ok(Event::Found(if found.is_empty() {
                gist
            } else {
                only(found)
            }))
        });
    }

    fn pull(&mut self) {
        let (Some(session), Some(repo)) = (self.session.clone(), self.selected.clone()) else {
            return;
        };
        self.sync.pulled = Some(Instant::now());
        self.start(Task::Pull, move |stop, _| {
            let library = session.load_file(&repo, client::FILE)?;
            if stop.load(Ordering::Acquire) {
                return Err(Error::Cancelled.into());
            }
            let settings = session.load_file(&repo, client::SETTINGS)?;
            Ok(Event::Pulled(Pulled {
                repo,
                library,
                settings,
            }))
        });
    }

    fn push(
        &mut self,
        repo: Repo,
        library: (Vec<u8>, Option<String>, bool),
        settings: (Vec<u8>, Option<String>, bool),
    ) {
        let Some(session) = self.session.clone() else {
            return;
        };
        self.sync.pending = Some((library.0.clone(), settings.0.clone()));
        self.start(Task::Push, move |stop, _| {
            if library.2 {
                session.save_file(&repo, client::FILE, &library.0, library.1.as_deref(), stop)?;
            }
            if settings.2 {
                session.save_file(
                    &repo,
                    client::SETTINGS,
                    &settings.0,
                    settings.1.as_deref(),
                    stop,
                )?;
            }
            Ok(Event::Pushed {
                library: library.0,
                settings: settings.0,
            })
        });
    }

    /// Reconcile a download on the UI thread, where the library lives, and
    /// upload the result when GitHub is behind. Returns true when the local
    /// library changed.
    fn pulled(&mut self, db: &mut Library, pulled: Pulled) -> bool {
        let Some(account) = db.p.github.clone() else {
            return false;
        };
        if account.repo.as_ref() != Some(&pulled.repo) {
            return false;
        }
        self.sync.linking = false;
        self.sync.wrong_code = false;
        if pulled.repo.is_gist() {
            // Nothing sealed is there yet: this computer creates the key.
            if let Some(session) = self.session.as_mut().filter(|s| s.key.is_none()) {
                let Some(key) = sealed::Key::generate() else {
                    self.sync.stopped = true;
                    return false;
                };
                self.sync.keychain = keychain::save_key(session.id, &key).err();
                session.key = Some(key);
            }
        }
        let owner = account.id;
        let remote = pulled.library.as_ref().map(|r| r.bytes.as_slice());
        let synced = match library::reconcile(
            db,
            remote,
            account.base.as_deref().map(str::as_bytes),
            owner,
        ) {
            Ok(s) => s,
            Err(message) => {
                // Never overwrite a file this version cannot read, and
                // never upload a partial library.
                self.sync.stopped = true;
                self.notice = Some(Notice::Invalid(message));
                return false;
            }
        };
        let local = settings::Settings::from_profile(&db.p, owner);
        let base = account
            .settings
            .as_deref()
            .and_then(|b| settings::Settings::decode(b.as_bytes(), owner).ok());
        let remote_settings = pulled
            .settings
            .as_ref()
            .and_then(|r| settings::Settings::decode(&r.bytes, owner).ok());
        let merged = match &remote_settings {
            Some(remote) => settings::Settings::reconcile(&local, remote, base.as_ref()),
            None => local.clone(),
        };
        let settings_changed = merged != local;
        if settings_changed {
            merged.apply(&mut db.p);
        }
        let settings_bytes = merged.encode();
        let library_up = pulled
            .library
            .as_ref()
            .is_none_or(|r| r.bytes != synced.bytes);
        let settings_up = pulled
            .settings
            .as_ref()
            .is_none_or(|r| remote_settings.as_ref() != Some(&merged) || r.bytes.is_empty());
        if library_up || settings_up {
            self.push(
                pulled.repo,
                (synced.bytes, pulled.library.map(|r| r.sha), library_up),
                (settings_bytes, pulled.settings.map(|r| r.sha), settings_up),
            );
        } else if let Some(account) = db.p.github.as_mut() {
            account.base = String::from_utf8(synced.bytes).ok();
            account.settings = String::from_utf8(settings_bytes).ok();
            account.synced = Some(now_secs());
            self.sync.retries = 0;
        }
        synced.changed || settings_changed
    }

    /// Handle finished work. Returns true when the library changed.
    pub(crate) fn poll(&mut self, db: &mut Library) -> bool {
        let Some(job) = &self.job else { return false };
        let task = job.task;
        let event = match job.rx.try_recv() {
            Ok(Event::Code(code)) => {
                self.code = Some(code);
                return false;
            }
            Ok(event) => event,
            Err(mpsc::TryRecvError::Empty) => return false,
            Err(mpsc::TryRecvError::Disconnected) => Event::Failed(Notice::Interrupted),
        };
        self.job = None;
        self.code = None;
        if !task.background() {
            self.notice = None;
        }
        let Some(event) = self.poll_manual(event) else {
            return false;
        };
        match event {
            Event::SignedIn {
                session,
                slot,
                stored,
            } => {
                self.sync.keychain = stored.err();
                self.adopt(db, session, Some(slot));
                true
            }
            Event::Resumed(session) => {
                self.sync.keychain = None;
                self.adopt(db, session, None);
                true
            }
            Event::Pulled(pulled) => self.pulled(db, pulled),
            Event::Pushed { library, settings } => {
                self.sync.pending = None;
                if let Some(account) = db.p.github.as_mut() {
                    account.base = String::from_utf8(library).ok();
                    account.settings = String::from_utf8(settings).ok();
                    account.synced = Some(now_secs());
                }
                self.sync.retries = 0;
                true
            }
            Event::Found(repo) => {
                self.sync.searched = true;
                match repo {
                    Some(repo) if db.p.github.as_ref().is_some_and(|a| a.repo.is_none()) => {
                        self.choose(db, repo);
                        true
                    }
                    _ => false,
                }
            }
            Event::Deleted => {
                if let Some(account) = &db.p.github {
                    let _ = keychain::forget_key(account.id);
                }
                self.sign_out(db);
                self.notice = Some(Notice::Deleted);
                true
            }
            Event::Failed(notice) => self.failed(db, task, notice),
            _ => false,
        }
    }

    fn failed(&mut self, db: &mut Library, task: Task, notice: Notice) -> bool {
        self.sync.pending = None;
        if matches!(notice, Notice::Api(Error::Locked)) {
            // Wait for the link code; never upload over the sealed library.
            self.sync.wrong_code = self.sync.linking;
            self.sync.linking = false;
            self.sync.locked = true;
            self.sync.stopped = true;
            return false;
        }
        match (&notice, task) {
            // Another device wrote first. Download again and reconcile.
            (Notice::Api(Error::Conflict), Task::Push) if self.sync.retries < 2 => {
                self.sync.retries += 1;
                self.sync.due = Some(Instant::now());
                return false;
            }
            (Notice::Api(Error::Auth | Error::Expired), _) | (Notice::SignedOut, _) => {
                // The keychain no longer holds a usable session. Keep the
                // account visible and ask to continue with GitHub again.
                if let Some(account) = &db.p.github {
                    let _ = keychain::forget(&account.slot);
                }
                self.session = None;
                self.sync.expired = db.p.github.is_some();
            }
            (Notice::Keychain(problem), _) => {
                self.sync.keychain = Some(*problem);
                self.sync.expired = true;
            }
            (Notice::Api(Error::Network | Error::Limited | Error::Cancelled), _)
                if task.background() =>
            {
                self.sync.due = Some(Instant::now() + RETRY_AFTER);
                if task == Task::Resume {
                    self.sync.resumed = false;
                }
                return false;
            }
            (Notice::Api(Error::Conflict | Error::Repository | Error::Invalid), _)
                if task.background() =>
            {
                self.sync.stopped = true;
            }
            _ => {}
        }
        if matches!(notice, Notice::Api(Error::Auth | Error::Expired)) && !task.background() {
            // A failed manual sign-in keeps any remembered account.
            self.session = None;
        }
        self.notice = Some(notice);
        false
    }

    /// Start background work when it is due. Call once per frame.
    pub(crate) fn drive(&mut self, db: &Library) {
        if self.job.is_some() || self.review.is_some() {
            return;
        }
        let Some(account) = &db.p.github else { return };
        if self.session.is_none() {
            if !self.sync.resumed && !self.sync.expired {
                self.sync.resumed = true;
                if self.sync.due.is_none_or(|d| Instant::now() >= d) {
                    self.resume(&account.clone());
                } else {
                    self.sync.resumed = false;
                }
            }
            return;
        }
        if account.repo.is_none() {
            let many = self.session.as_ref().is_some_and(|s| s.repos.len() > 1);
            if many
                && !self.sync.searched
                && self.sync.search_after.is_none_or(|t| Instant::now() >= t)
            {
                self.find();
            }
            return;
        }
        if !self.sync_requested(account.automatic) {
            return;
        }
        let now = Instant::now();
        if self
            .sync
            .pulled
            .is_none_or(|p| now.duration_since(p) >= PULL_EVERY)
        {
            self.sync.due.get_or_insert(now);
        }
        if self.sync.due.is_none()
            && self
                .sync
                .looked
                .is_none_or(|l| now.duration_since(l) >= LOOK_EVERY)
        {
            self.sync.looked = Some(now);
            let local = library::encode(db, account.id).ok();
            let prefs = settings::Settings::from_profile(&db.p, account.id).encode();
            if local.as_deref() != account.base.as_deref().map(str::as_bytes)
                || Some(prefs.as_slice()) != account.settings.as_deref().map(str::as_bytes)
            {
                self.sync.due = Some(now);
            }
        }
        if self.sync.due.is_some_and(|d| now >= d) {
            self.sync.due = None;
            self.pull();
        }
    }

    /// Load the avatar once per session in the background.
    pub(crate) fn avatar_tick(&mut self, ctx: &eframe::egui::Context) {
        if let Some(rx) = &self.sync.avatar_job {
            match rx.try_recv() {
                Ok(bytes) => {
                    self.sync.avatar_job = None;
                    self.sync.avatar =
                        bytes
                            .and_then(|b| image::load_from_memory(&b).ok())
                            .map(|img| {
                                let img = img.thumbnail(96, 96).to_rgba8();
                                let pixels = eframe::egui::ColorImage::from_rgba_unmultiplied(
                                    [img.width() as usize, img.height() as usize],
                                    img.as_raw(),
                                );
                                ctx.load_texture(
                                    "github-avatar",
                                    pixels,
                                    eframe::egui::TextureOptions::LINEAR,
                                )
                            });
                }
                Err(mpsc::TryRecvError::Empty) => {}
                Err(mpsc::TryRecvError::Disconnected) => self.sync.avatar_job = None,
            }
            return;
        }
        if self.sync.avatar_tried {
            return;
        }
        let Some(session) = self.session.clone() else {
            return;
        };
        self.sync.avatar_tried = true;
        let (tx, rx) = mpsc::channel();
        self.sync.avatar_job = Some(rx);
        thread::spawn(move || {
            let _ = tx.send(session.avatar_bytes());
        });
    }

    /// One line for My profile and the GitHub panel.
    pub(crate) fn status(&self, db: &Library, en: bool) -> Option<String> {
        let tr = |es: &str, eng: &str| if en { eng.to_owned() } else { es.to_owned() };
        let account = db.p.github.as_ref()?;
        Some(if self.sync.expired {
            tr(
                "Sesión caducada. Continúa con GitHub para volver a sincronizar.",
                "Session expired. Continue with GitHub to sync again.",
            )
        } else if db.p.offline {
            tr("GitHub sin conexión", "GitHub offline")
        } else if self.session.is_none() {
            tr("Conectando con GitHub…", "Connecting to GitHub…")
        } else if account.repo.is_none()
            && self.session.as_ref().is_some_and(|s| s.repos.is_empty())
        {
            tr(
                "Sin sincronizar: falta un repositorio privado para tu biblioteca.",
                "Not synced: your library needs a private repository.",
            )
        } else if account.repo.is_none() && self.searching() {
            tr(
                "Buscando tu biblioteca en tus repositorios…",
                "Looking for your library in your repositories…",
            )
        } else if account.repo.is_none() {
            tr(
                "Elige el repositorio privado de tu biblioteca.",
                "Choose the private repository for your library.",
            )
        } else if self.sync.locked {
            tr(
                "Escribe el código de vinculación de tu otro equipo.",
                "Type the link code from your other computer.",
            )
        } else if self.sync.stopped {
            tr(
                "Sincronización en pausa. Revisa el aviso en Biblioteca en GitHub.",
                "Sync paused. Check the notice in GitHub library.",
            )
        } else if self.syncing() || self.sync.pending.is_some() {
            tr("Sincronizando…", "Syncing…")
        } else if !account.automatic && db.p.orbit_owner.is_some() {
            tr(
                "La sincronización automática está desactivada. Actívala en «Biblioteca en GitHub» o pulsa «Sincronizar» para incluir tu música de sonexo.app una sola vez.",
                "Automatic sync is off. Enable it in GitHub library or press Sync to include your sonexo.app music just once.",
            )
        } else if !account.automatic {
            tr(
                "Sincronización automática desactivada",
                "Automatic sync is off",
            )
        } else if let Some(at) = account.synced {
            let minutes = now_secs().saturating_sub(at) / 60;
            match (minutes, en) {
                (0, false) => "Sincronizado hace un momento".into(),
                (0, true) => "Synced just now".into(),
                (m, false) if m < 60 => format!("Sincronizado hace {m} min"),
                (m, true) if m < 60 => format!("Synced {m} min ago"),
                (m, false) => format!("Sincronizado hace {} h", m / 60),
                (m, true) => format!("Synced {} h ago", m / 60),
            }
        } else {
            tr(
                "Preparando la primera sincronización…",
                "Preparing the first sync…",
            )
        })
    }
}

impl crate::Sonexo {
    /// Runs every frame: finish GitHub work, resume a remembered session and
    /// keep the library in sync while online with a writable profile.
    pub(crate) fn github_tick(&mut self, ctx: &eframe::egui::Context) {
        let different = self.db.p.different;
        if self.github.poll(&mut self.db) {
            self.dirty = true;
            // Synchronization can remove the playlist or galaxy on screen.
            self.collections_changed(None);
            if self.db.p.different != different {
                self.refresh_affinity();
            } else {
                self.rebuild();
            }
        }
        if self.db.p.offline || self.protect {
            return;
        }
        self.github.drive(&self.db);
        self.github.avatar_tick(ctx);
        if self.github.job.is_some() || self.github.sync.avatar_job.is_some() {
            ctx.request_repaint_after(Duration::from_millis(250));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imported_orbit_needs_consent_for_each_new_github_account() {
        let mut db = Library::new(Default::default());
        assert!(Link::account_for_session(&mut db, 7, None).automatic);
        db.p.orbit_owner = Some("web-user".into());
        let new = Link::account_for_session(&mut db, 7, None);
        assert!(!new.automatic);
        db.p.github = Some(new);
        let mut resumed = Link::account_for_session(&mut db, 7, None);
        assert!(!resumed.automatic);
        resumed.automatic = true;
        resumed.base = Some("previous".into());
        db.p.github = Some(resumed);
        let opted_in = Link::account_for_session(&mut db, 7, None);
        assert!(opted_in.automatic);
        assert_eq!(opted_in.base.as_deref(), Some("previous"));
        db.p.github = Some(opted_in);
        let other = Link::account_for_session(&mut db, 8, None);
        assert!(!other.automatic && other.base.is_none());
    }

    #[test]
    fn explicit_sync_is_consumed_once_and_never_follows_repository_changes() {
        let mut db = Library::new(Default::default());
        let mut link = Link::default();
        let repo = |id| Repo {
            full_name: format!("me/music{id}"),
            id,
            gist: None,
        };
        link.choose(&mut db, repo(1));
        assert!(!link.sync_requested(false));
        link.sync_now(); // Local edits, e.g. clearing counts.
        assert!(!link.sync_requested(false));
        link.sync_manually();
        assert!(link.sync_requested(false));
        assert!(link.sync.due.is_some_and(|d| d <= Instant::now()));
        assert!(!link.sync_requested(false));
        link.sync_manually();
        link.choose(&mut db, repo(2));
        assert!(!link.sync_requested(false));
        assert!(link.sync_requested(true));
    }

    #[test]
    fn remembered_accounts_never_contain_credentials() {
        let account = Remembered {
            slot: keychain::new_slot().unwrap(),
            id: 7,
            login: "ana".into(),
            ..Default::default()
        };
        let text = serde_json::to_string(&account).unwrap();
        assert!(!text.contains("ghu_") && !text.contains("ghr_"));
        assert!(text.contains("\"automatic\":true"));
        let old: Remembered = serde_json::from_str(r#"{"slot":"x","id":1,"login":"a"}"#).unwrap();
        assert!(old.automatic && old.base.is_none());
    }

    #[test]
    fn conflicts_retry_then_pause_and_offline_errors_wait() {
        let mut db = Library::new(Default::default());
        db.p.github = Some(Remembered {
            slot: keychain::new_slot().unwrap(),
            id: 7,
            login: "ana".into(),
            ..Default::default()
        });
        let mut link = Link::default();
        for _ in 0..2 {
            link.failed(&mut db, Task::Push, Notice::Api(Error::Conflict));
            assert!(link.sync.due.is_some() && !link.sync.stopped);
        }
        link.failed(&mut db, Task::Push, Notice::Api(Error::Conflict));
        assert!(link.sync.stopped);
        link.sync_now();
        assert!(!link.sync.stopped);
        link.failed(&mut db, Task::Pull, Notice::Api(Error::Network));
        assert!(link.sync.due.unwrap() > Instant::now() + Duration::from_secs(60));
        assert!(link.notice.is_none());
        link.failed(&mut db, Task::Pull, Notice::Api(Error::Auth));
        assert!(link.sync.expired && db.p.github.is_some());
    }

    #[test]
    fn signing_out_keeps_the_library_and_forgets_the_account() {
        let mut db = Library::new(Default::default());
        db.stat_mut(0).liked = true;
        let slot = keychain::new_slot().unwrap();
        keychain::save(&slot, &keychain::sample("z")).unwrap();
        db.p.github = Some(Remembered {
            slot: slot.clone(),
            id: 7,
            login: "ana".into(),
            ..Default::default()
        });
        let mut link = Link::default();
        link.sign_out(&mut db);
        assert!(db.p.github.is_none() && db.stat(0).liked);
        assert!(matches!(keychain::load(&slot), Ok(None)));
        // Nothing resumes after signing out.
        link.drive(&db);
        assert!(link.job.is_none());
    }

    #[test]
    fn a_new_account_uses_the_secret_gist_unless_it_has_one_repository() {
        let repo = |name: &str| Repo {
            full_name: name.into(),
            id: 7,
            gist: None,
        };
        let gist = Repo {
            full_name: "Gist".into(),
            id: 0,
            gist: Some("aa5a315d61ae9438b18d".into()),
        };
        assert_eq!(automatic(std::slice::from_ref(&gist)), Some(gist.clone()));
        assert_eq!(
            automatic(&[gist.clone(), repo("me/music")]),
            Some(repo("me/music"))
        );
        // Several repositories: look for the library before choosing.
        assert_eq!(automatic(&[gist, repo("me/a"), repo("me/b")]), None);
        assert_eq!(automatic(&[]), None);
    }

    #[test]
    fn the_only_repository_holding_a_library_is_chosen_automatically() {
        assert_eq!(only(vec!["owner/music"]), Some("owner/music"));
        // None, or several libraries: the user chooses in My profile.
        assert_eq!(only(Vec::<&str>::new()), None);
        assert_eq!(only(vec!["a/one", "a/two"]), None);
    }
}
