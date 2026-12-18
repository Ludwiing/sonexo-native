//! Signed updates are separate from the music library and portable profiles.
//! Only the user's explicit Update action can start a binary download.
#[cfg(any(test, target_os = "macos"))]
mod bundle;
mod fetch;
pub(crate) mod install;
#[cfg(any(test, target_os = "macos"))]
mod mac;
mod panel;
mod protocol;

use crate::{egui, Profile, Sonexo, Updates};
use protocol::{Channel, Release};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};

const INTERVAL: Duration = Duration::from_secs(6 * 3600);

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
struct Settings {
    // Missing fields (e.g. a truncated or edited settings file) must
    // never trigger rediscovery. A new install explicitly stores null.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    channel: Option<Channel>,
    automatic: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            channel: None,
            automatic: true,
        }
    }
}
fn path() -> PathBuf {
    Profile::file().with_file_name("updates.json")
}
fn read_small(file: &Path) -> io::Result<Vec<u8>> {
    let f = fs::File::open(file)?;
    let mut buf = vec![];
    if !f.metadata()?.is_file() || f.take(4097).read_to_end(&mut buf)? > 4096 {
        return Err(io::Error::other("Archivo de canal no válido."));
    }
    Ok(buf)
}
fn read_settings(file: &Path, pinned: Option<Channel>) -> Result<Settings, String> {
    let mut s: Settings = match read_small(file) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).map_err(|_| "Revisa el archivo local updates.json.")?
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Settings::default(),
        Err(e) => return Err(format!("No se pudo abrir updates.json. {e}")),
    };
    // A channel compiled into the official publisher's build always wins.
    s.channel = pinned.or(s.channel).map(Channel::validated).transpose()?;
    Ok(s)
}
fn write_settings(file: &Path, settings: &Settings) -> io::Result<()> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?
    }
    let tmp = file.with_extension(format!("{}.tmp", std::process::id()));
    let mut f = fs::File::create_new(&tmp)?;
    let result = (|| {
        f.write_all(&serde_json::to_vec_pretty(settings)?)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, file)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

// Multiple native instances can race on first use. A stale worker must
// never overwrite a trusted key another instance just committed.
fn persist(
    file: &Path,
    expected: Option<&Channel>,
    settings: &Settings,
    embedded: Option<Channel>,
) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(file.with_extension("lock"))
        .map_err(|e| e.to_string())?;
    lock.try_lock()
        .map_err(|_| "Otra instancia está guardando las preferencias.")?;
    let disk = read_settings(file, embedded)?;
    if disk.channel.as_ref() != expected {
        return Err("Cambió el editor de las actualizaciones. Reinicia Sonexo.".into());
    }
    write_settings(file, settings).map_err(|e| e.to_string())
}

struct Package {
    version: String,
    bytes: Vec<u8>,
}
enum Event {
    Checked(Channel, Box<Option<Release>>),
    Unpublished,
    Ready(Package),
}
type Answer = Result<Event, String>;

// Only first contact can obtain a key, over HTTPS from the verified GitHub
// account. An existing key is authoritative even if a new signature fails.
fn inspect(
    pinned: Option<Channel>,
    discover: impl FnOnce() -> Result<Option<Channel>, String>,
    manifest: impl FnOnce(&str) -> Result<Option<Vec<u8>>, String>,
) -> Answer {
    let channel = match pinned {
        Some(channel) => channel,
        None => match discover()? {
            Some(channel) if channel.repository == fetch::DEFAULT_REPO => channel,
            Some(_) => return Err("Identidad del editor no válida.".into()),
            None => return Ok(Event::Unpublished),
        },
    };
    let Some(bytes) = manifest(&channel.repository)? else {
        return Ok(Event::Unpublished);
    };
    let next = channel.check(&bytes)?;
    Ok(Event::Checked(channel, Box::new(next)))
}

#[derive(Default)]
pub(crate) struct Updater {
    #[cfg(any(test, target_os = "macos"))]
    mac: mac::Check,
    settings: Settings,
    blocked: bool,
    unpublished: bool,
    available: Option<Release>,
    busy: Option<mpsc::Receiver<Answer>>,
    progress: Option<Arc<AtomicUsize>>,
    last_check: Option<Instant>,
    current: bool,
    dismissed: bool,
    error: Option<String>,
    closing: bool,
}
static INSTALL: Mutex<Option<Package>> = Mutex::new(None);
pub(crate) fn finish() {
    let Some(pkg) = INSTALL.lock().unwrap().take() else {
        return;
    };
    if let Err(error) = install::install(&pkg.bytes, &pkg.version) {
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Error)
            .set_title("Sonexo · Actualización interrumpida")
            .set_description(error)
            .show();
    }
}
// The UI and the worker each own exactly one strong reference. Closing
// the panel drops the UI's handle and stops the worker at the next chunk.
fn report_progress(handle: &Arc<AtomicUsize>, downloaded: u64) -> bool {
    if Arc::strong_count(handle) == 1 {
        return false;
    }
    handle.store(downloaded as usize, Ordering::Relaxed);
    true
}

fn verified(release: &Release, bytes: Vec<u8>) -> Answer {
    release.asset().verify(&bytes)?;
    Ok(Event::Ready(Package {
        version: release.version.clone(),
        bytes,
    }))
}

impl Updater {
    pub fn local() -> Self {
        match Channel::embedded().and_then(|p| read_settings(&path(), p)) {
            Ok(settings) => Self {
                settings,
                ..Self::default()
            },
            Err(e) => Self {
                blocked: true,
                error: Some(e),
                ..Self::default()
            },
        }
    }
    fn save(&mut self, settings: Settings) -> bool {
        if self.blocked {
            return false;
        }
        match Channel::embedded()
            .and_then(|pinned| persist(&path(), self.settings.channel.as_ref(), &settings, pinned))
        {
            Ok(()) => {
                self.settings = settings;
                self.error = None;
                true
            }
            Err(e) => {
                self.error = Some(format!("No se pudo guardar la configuración. {e}"));
                false
            }
        }
    }
    fn begin(&mut self, cx: &egui::Context, job: impl FnOnce() -> Answer + Send + 'static) {
        self.error = None;
        let (tx, rx) = mpsc::channel();
        self.busy = Some(rx);
        let ctx = cx.clone();
        std::thread::spawn(move || {
            let _ = tx.send(job());
            ctx.request_repaint();
        });
    }
    fn due(&self, offline: bool, saver: bool) -> bool {
        !offline
            && !saver
            && self.settings.automatic
            && !self.blocked
            && self.busy.is_none()
            && !self.closing
            && self.last_check.is_none_or(|t| t.elapsed() >= INTERVAL)
    }
    fn check(&mut self, cx: &egui::Context, manual: bool) {
        if self.busy.is_some() || self.blocked {
            return;
        }
        let channel = self.settings.channel.clone();
        self.last_check = Some(Instant::now());
        self.current = false;
        self.unpublished = false;
        if manual {
            self.dismissed = false;
        }
        self.begin(cx, move || {
            inspect(channel, fetch::discover, fetch::manifest)
        });
    }
    fn cancel(&mut self) {
        // Dropping the receiver invalidates even an in-flight response.
        self.busy = None;
        self.progress = None;
    }
    fn poll(&mut self) -> Option<Package> {
        let result = match self.busy.as_ref()?.try_recv() {
            Ok(v) => v,
            Err(mpsc::TryRecvError::Empty) => return None,
            Err(mpsc::TryRecvError::Disconnected) => Err("La operación se interrumpió.".into()),
        };
        let checking = self.progress.is_none();
        self.cancel();
        match result {
            Ok(Event::Unpublished) => {
                self.current = false;
                self.unpublished = true;
                self.available = None;
            }
            Ok(Event::Checked(channel, next)) => {
                let next = *next;
                if self.settings.channel.is_none()
                    && !self.save(Settings {
                        channel: Some(channel.clone()),
                        automatic: self.settings.automatic,
                    })
                {
                    self.available = None;
                    return None;
                }
                if self.settings.channel.as_ref() != Some(&channel) {
                    self.available = None;
                    self.error =
                        Some("Cambió la clave del editor. Actualización cancelada.".into());
                    return None;
                }
                self.unpublished = false;
                if next.as_ref().map(|n| &n.version) != self.available.as_ref().map(|n| &n.version)
                {
                    self.dismissed = false
                }
                self.available = next;
                self.current = self.available.is_none();
            }
            Ok(Event::Ready(pkg)) => return Some(pkg),
            Err(e) => {
                if checking {
                    self.available = None;
                }
                self.error = Some(e);
                self.dismissed = true;
            }
        }
        None
    }
}
impl Sonexo {
    fn request_update(&mut self, cx: &egui::Context) {
        if self.updater.busy.is_some() || self.db.p.offline {
            return;
        }
        let Some(release) = self.updater.available.clone() else {
            return;
        };
        if self
            .updater
            .settings
            .channel
            .as_ref()
            .is_none_or(|s| s.repository != release.repository)
        {
            return;
        }
        if self.panel != Some(Updates) {
            self.open(Updates)
        }
        if self.exporting || self.protect {
            self.updater.error=Some(self.tr("Termina la exportación y abre un perfil con permiso de escritura antes de actualizar.","Finish exporting and open a writable profile before updating.").into());
            return;
        }
        let progress = Arc::new(AtomicUsize::new(0));
        self.updater.progress = Some(progress.clone());
        self.updater.begin(cx, move || {
            let bytes = fetch::binary(
                &release.repository,
                &release.version,
                release.asset().size,
                |n| report_progress(&progress, n),
            )?;
            verified(&release, bytes)
        });
    }
    /// Download the Mac ZIP named by the signed Mac manifest. It is installed
    /// after the window closes, like the Windows and Linux executable.
    #[cfg(any(test, target_os = "macos"))]
    fn request_mac_update(&mut self, cx: &egui::Context) {
        if self.updater.busy.is_some() || self.db.p.offline {
            return;
        }
        let Some(Ok(Some(mac::Zip {
            version,
            signed: Some(asset),
            ..
        }))) = &self.updater.mac.result
        else {
            return;
        };
        let (version, asset) = (version.clone(), asset.clone());
        if self.exporting || self.protect {
            self.updater.error=Some(self.tr("Termina la exportación y abre un perfil con permiso de escritura antes de actualizar.","Finish exporting and open a writable profile before updating.").into());
            return;
        }
        let progress = Arc::new(AtomicUsize::new(0));
        self.updater.progress = Some(progress.clone());
        self.updater.begin(cx, move || {
            let bytes = fetch::mac_zip(&version, asset.size, |n| report_progress(&progress, n))?;
            asset.verify(&bytes)?;
            Ok(Event::Ready(Package { version, bytes }))
        });
    }
    pub(super) fn update_tick(&mut self, cx: &egui::Context) -> bool {
        if self.updater.closing {
            return true;
        }
        if self.db.p.offline || (self.updater.progress.is_some() && self.panel != Some(Updates)) {
            self.updater.cancel();
            return false;
        }
        if let Some(pkg) = self.updater.poll() {
            self.save();
            if self.protect || self.dirty || self.exporting {
                self.updater.error=Some(self.tr("Se canceló la actualización. Comprueba que puedes guardar tu perfil y que no hay una exportación activa.","Update cancelled. Check profile storage and finish any export.").into());
                return false;
            }
            *INSTALL.lock().unwrap() = Some(pkg);
            self.updater.closing = true;
            cx.send_viewport_cmd(egui::ViewportCommand::Close);
            return true;
        }
        if !cfg!(any(test, target_os = "macos"))
            && self.updater.due(self.db.p.offline, self.db.p.saver)
        {
            self.updater.check(cx, false);
        }
        if self.updater.progress.is_some() {
            cx.request_repaint_after(Duration::from_millis(90));
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use protocol::tests::signed;
    #[test]
    fn channel_is_separate_and_builtin_key_cannot_be_overridden() {
        let path = std::env::temp_dir().join(format!(
            "sonexo-channel-test-{}-{}.json",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let (local, _) = signed("99.1.0", "example/sonexo", b"app");
        let (builtin, _) = signed("99.1.0", "example/sonexo", b"app");
        assert!(read_settings(&path, None).unwrap().channel.is_none());
        write_settings(
            &path,
            &Settings {
                channel: Some(local.clone()),
                automatic: false,
            },
        )
        .unwrap();
        let settings = read_settings(&path, None).unwrap();
        assert_eq!(settings.channel, Some(local));
        assert!(!settings.automatic);
        let result = read_settings(&path, Some(builtin.clone())).unwrap();
        assert_eq!(result.channel, Some(builtin));
        assert!(!result.automatic);
        fs::remove_file(path).unwrap();
    }
    #[test]
    fn discovery_requires_a_valid_signed_release_and_never_replaces_a_pin() {
        let repo = fetch::DEFAULT_REPO;
        let (mut key, manifest) = signed("99.0.0", repo, b"bin");
        key.repository = repo.to_owned();
        let (mut stranger, other) = signed("99.2.0", repo, b"other");
        stranger.repository = repo.to_owned();
        let discover = || Ok(Some(key.clone()));
        assert!(matches!(
            inspect(None, || Ok(None), |_| panic!()),
            Ok(Event::Unpublished)
        ));
        assert!(matches!(
            inspect(None, discover, |_| Ok(None)),
            Ok(Event::Unpublished)
        ));
        assert!(inspect(None, discover, |_| Ok(Some(other.clone()))).is_err());
        assert!(inspect(Some(key.clone()), || panic!(), |_| Ok(Some(other))).is_err());
        let Ok(Event::Checked(verified, next)) = inspect(None, discover, |r| {
            assert_eq!(r, repo);
            Ok(Some(manifest))
        }) else {
            panic!("signed release missing")
        };
        assert_eq!(verified, key);
        assert_eq!(next.unwrap().version, "99.0.0");

        let dir = std::env::temp_dir().join(format!(
            "sonexo-bootstrap-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = dir.join("updates.json");
        let mut settings = Settings {
            channel: Some(verified),
            automatic: true,
        };
        persist(&path, None, &settings, None).unwrap();
        settings.channel = Some(stranger);
        assert!(persist(&path, None, &settings, None).is_err());
        assert_eq!(read_settings(&path, None).unwrap().channel, Some(key));
        fs::write(&path, br#"{"automatic":true}"#).unwrap();
        assert!(read_settings(&path, None).is_err());
        assert!(persist(&path, None, &settings, None).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn unpublished_release_is_not_reported_as_up_to_date() {
        let mut u = Updater::default();
        let (sender, receiver) = mpsc::channel();
        sender.send(Ok(Event::Unpublished)).unwrap();
        u.busy = Some(receiver);
        assert!(u.poll().is_none());
        assert!(u.unpublished && !u.current && u.available.is_none());
        assert!(u.settings.channel.is_none());
    }
    #[test]
    fn checks_respect_preferences_and_never_install_by_themselves() {
        let mut u = Updater::default();
        assert!(u.due(false, false));
        u.blocked = true;
        assert!(!u.due(false, false));
        u.blocked = false;
        let (channel, manifest) = signed("99.1.0", "example/sonexo", b"app");
        let release = channel.check(&manifest).unwrap().unwrap();
        u.settings.channel = Some(channel.clone());
        assert!(!u.due(true, false));
        assert!(!u.due(false, true));
        assert!(u.due(false, false));
        u.settings.automatic = false;
        assert!(!u.due(false, false));
        u.settings.automatic = true;
        u.last_check = Some(Instant::now());
        assert!(!u.due(false, false));
        let (tx, rx) = mpsc::channel();
        u.busy = Some(rx);
        tx.send(Ok(Event::Checked(channel, Box::new(Some(release.clone())))))
            .unwrap();
        assert!(u.poll().is_none());
        assert!(u.progress.is_none() && u.busy.is_none() && u.available.is_some() && !u.closing);
        assert!(verified(&release, b"bad".to_vec()).is_err());
        let (tx, rx) = mpsc::channel();
        u.busy = Some(rx);
        tx.send(verified(&release, b"app".to_vec())).unwrap();
        u.cancel();
        assert!(u.poll().is_none());
    }
    #[test]
    fn cancel_drops_the_worker_progress_handle() {
        let worker = Arc::new(AtomicUsize::new(0));
        let mut updater = Updater {
            progress: Some(Arc::clone(&worker)),
            ..Default::default()
        };
        assert!(report_progress(&worker, 65_536));
        updater.cancel();
        assert!(!report_progress(&worker, 131_072));
        assert_eq!(worker.load(Ordering::Relaxed), 65_536);
    }

    #[test]
    fn unsaved_work_prevents_restart_and_install() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = false;
        app.dirty = true;
        app.open(Updates);
        let (tx, rx) = mpsc::channel();
        app.updater.busy = Some(rx);
        app.updater.progress = Some(Arc::new(AtomicUsize::new(3)));
        tx.send(Ok(Event::Ready(Package {
            bytes: vec![0; 3],
            version: "99.1.0".into(),
        })))
        .unwrap();
        assert!(!app.update_tick(&ctx));
        assert!(app.updater.error.is_some());
        assert!(!app.updater.closing);
        assert!(INSTALL.lock().unwrap().is_none());
    }
}
