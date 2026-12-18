//! Install a verified release only after the UI has closed and saved.
//! There is no elevated helper, shell, or command-line destination path.
#![cfg_attr(target_os = "macos", allow(dead_code))]
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::OnceLock,
    thread,
    time::{Duration, Instant, SystemTime},
};

type Result<T> = std::result::Result<T, String>;

#[derive(PartialEq)]
struct Identity {
    path: PathBuf,
    size: u64,
    modified: SystemTime,
    #[cfg(unix)]
    inode: (u64, u64),
}

fn identify(path: &Path) -> io::Result<Identity> {
    let info = fs::symlink_metadata(path)?;
    if !info.is_file() {
        return Err(io::Error::other(
            "Se necesita un archivo ejecutable normal.",
        ));
    }
    Ok(Identity {
        path: path.into(),
        size: info.len(),
        modified: info.modified()?,
        #[cfg(unix)]
        inode: {
            use std::os::unix::fs::MetadataExt;
            (info.dev(), info.ino())
        },
    })
}

static INITIAL: OnceLock<Option<Identity>> = OnceLock::new();

pub(crate) fn remember() {
    INITIAL.get_or_init(|| std::env::current_exe().and_then(|p| identify(&p)).ok());
}

pub(crate) fn install(bytes: &[u8], version: &str) -> Result<()> {
    // A Mac app is a whole bundle: replace Sonexo.app, not one executable.
    #[cfg(target_os = "macos")]
    return super::bundle::install(bytes, version);
    #[cfg(not(target_os = "macos"))]
    {
        let initial = INITIAL.get().and_then(Option::as_ref).ok_or(
            "No se pudo identificar el ejecutable de Sonexo. Instala el paquete manualmente.",
        )?;
        replace(
            initial,
            bytes,
            |p| probe(p, version),
            |p| command(p).spawn().map(drop),
        )
    }
}

fn command(path: &Path) -> Command {
    let mut cmd = Command::new(path);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}

pub(super) fn probe(path: &Path, version: &str) -> Result<()> {
    let mut child = command(path)
        .arg("--self-test")
        .arg(format!("--expect-version={version}"))
        .spawn()
        .map_err(|e| format!("No se pudo comprobar la nueva versión. {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(_)) => {
                return Err(
                    "La actualización falló la prueba de inicio. Se conserva la versión actual."
                        .into(),
                )
            }
            Ok(None) if start.elapsed() < Duration::from_secs(20) => {
                thread::sleep(Duration::from_millis(60))
            }
            _ => {
                if child.kill().is_ok() {
                    let _ = child.wait();
                }
                return Err("No se completó la prueba de inicio en 20 segundos. Se conserva la versión actual.".into());
            }
        }
    }
}

// Only remove a path after our exclusive creation succeeded.
struct Staging {
    path: PathBuf,
    committed: bool,
}
impl Staging {
    // Compare against the already authenticated bytes. Stream the staged
    // file to keep memory bounded even if a local process changes its size.
    fn verify(&self, bytes: &[u8]) -> Result<()> {
        let valid = || -> io::Result<bool> {
            let id = identify(&self.path)?;
            if id.size != bytes.len() as u64 {
                return Ok(false);
            }
            let mut f = File::open(&self.path)?;
            let mut buf = [0; 16384];
            for slice in bytes.chunks(buf.len()) {
                let chunk = &mut buf[..slice.len()];
                f.read_exact(chunk)?;
                if slice != chunk {
                    return Ok(false);
                }
            }
            Ok(f.read(&mut buf[..1])? == 0 && id == identify(&self.path)?)
        };
        if valid().unwrap_or(false) {
            Ok(())
        } else {
            Err("La copia de la actualización cambió. Se canceló la instalación.".into())
        }
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        if !self.committed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn sibling(path: &Path, label: &str) -> PathBuf {
    let mut name = path.file_stem().unwrap_or_default().to_os_string();
    name.push(".");
    name.push(label);
    if let Some(ext) = path.extension() {
        name.push(".");
        name.push(ext);
    }
    path.with_file_name(name)
}

// The backup name is tied to the old version, never to untrusted data.
// Numbering lets a manually restored copy update again without overwriting files.
fn preserve(path: &Path) -> io::Result<PathBuf> {
    let label = concat!("previous-", env!("CARGO_PKG_VERSION"));
    for n in 0..100 {
        let backup = if n == 0 {
            sibling(path, label)
        } else {
            sibling(path, &format!("{label}-{n}"))
        };
        #[cfg(windows)]
        let result = move_new(path, &backup);
        #[cfg(not(windows))]
        let result = fs::hard_link(path, &backup).or_else(|e| {
            if e.kind() == io::ErrorKind::AlreadyExists {
                return Err(e);
            }
            // Removable file systems may lack hard links.
            let mut source = File::open(path)?;
            let mut dest = File::create_new(&backup)?;
            let copy = io::copy(&mut source, &mut dest)
                .and_then(|_| dest.set_permissions(source.metadata()?.permissions()))
                .and_then(|_| dest.sync_all());
            if copy.is_err() {
                drop(dest);
                let _ = fs::remove_file(&backup);
            }
            copy
        });
        match result {
            Ok(()) => return Ok(backup),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::other(
        "Hay demasiadas copias anteriores en esta carpeta.",
    ))
}

#[cfg(windows)]
fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn MoveFileW(old: *const u16, new: *const u16) -> i32;
    }
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(from), wide(to));
    // SAFETY: Both paths originate from current_exe, are NUL-terminated UTF-16,
    // and remain allocated through the call. MoveFileW refuses to clobber a file.
    for n in 0..=8 {
        if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } != 0 {
            return Ok(());
        }
        let e = io::Error::last_os_error();
        if n == 8 || !matches!(e.raw_os_error(), Some(5 | 32)) {
            return Err(e);
        }
        thread::sleep(Duration::from_millis(80));
    }
    unreachable!()
}

fn replace(
    initial: &Identity,
    bytes: &[u8],
    check: impl FnOnce(&Path) -> Result<()>,
    launch: impl FnOnce(&Path) -> io::Result<()>,
) -> Result<()> {
    let current = &initial.path;
    let file = File::open(current)
        .map_err(|e| format!("No se puede abrir el ejecutable de Sonexo. {e}"))?;
    file.try_lock().map_err(|_| {
        "Otro proceso bloquea la actualización. Cierra las demás instancias y vuelve a intentarlo."
    })?;
    let unchanged = || {
        if identify(current).ok().as_ref() == Some(initial) {
            Ok(())
        } else {
            Err("El ejecutable de Sonexo cambió. Abre la versión instalada antes de actualizar.")
        }
    };
    unchanged()?;
    if bytes.is_empty() {
        return Err("El paquete está vacío.".into());
    }
    let temp = sibling(current, &format!("incoming-{}", std::process::id()));
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o700);
    }
    let mut dest = opts.open(&temp).map_err(|e|format!("No se pudo crear el archivo de actualización. Usa una carpeta personal con permiso de escritura. {e}"))?;
    let mut staged = Staging {
        path: temp,
        committed: false,
    };
    dest.write_all(bytes)
        .and_then(|_| dest.sync_all())
        .map_err(|e| {
            format!("No se pudo guardar la actualización. Comprueba el espacio disponible. {e}")
        })?;
    drop(dest);
    // Keep the installed file's read and execute bits so a shared Linux
    // installation stays usable by every account that could open it.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(current)
            .map(|m| m.permissions().mode() & 0o755 | 0o700)
            .unwrap_or(0o700);
        fs::set_permissions(&staged.path, fs::Permissions::from_mode(mode)).map_err(|e| {
            format!("No se pudieron preparar los permisos de la actualización. {e}")
        })?;
    }
    staged.verify(bytes)?;
    check(&staged.path)?;
    staged.verify(bytes)?;
    unchanged()?;
    let previous = preserve(current)
        .map_err(|e| format!("No se pudo conservar el ejecutable anterior. {e}"))?;
    let failure = |e: io::Error| {
        format!(
            "No se pudo restaurar la versión anterior. Su copia está en {}. {e}",
            previous.display()
        )
    };
    #[cfg(windows)]
    if let Err(e) = move_new(&staged.path, current) {
        move_new(&previous, current).map_err(failure)?;
        return Err(format!(
            "No se pudo instalar la actualización. Se restauró la versión anterior. {e}"
        ));
    }
    #[cfg(not(windows))]
    {
        fs::rename(&staged.path, current).map_err(|e| {
            format!("No se pudo instalar la actualización. Se conserva la versión anterior. {e}")
        })?;
        if let Some(dir) = current.parent().and_then(|p| File::open(p).ok()) {
            let _ = dir.sync_all();
        }
    }
    staged.committed = true;
    if let Err(e) = launch(current) {
        #[cfg(windows)]
        {
            move_new(current, &staged.path).map_err(failure)?;
            staged.committed = false;
            move_new(&previous, current).map_err(failure)?;
        }
        #[cfg(not(windows))]
        fs::rename(&previous, current).map_err(failure)?;
        return Err(format!(
            "No se pudo iniciar la actualización. Se restauró la versión anterior. {e}"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    struct Sandbox(PathBuf);
    impl Sandbox {
        fn new() -> Self {
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let folder = std::env::temp_dir().join(format!(
                "sonexo-install-{}-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(SystemTime::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos(),
                COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&folder).unwrap();
            let path = folder.join("Sonexo portátil.exe");
            fs::write(&path, b"old").unwrap();
            Self(path)
        }
        fn old(&self) -> Identity {
            identify(&self.0).unwrap()
        }
        fn backup(&self) -> PathBuf {
            sibling(&self.0, concat!("previous-", env!("CARGO_PKG_VERSION")))
        }
    }
    impl Drop for Sandbox {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(self.0.parent().unwrap());
        }
    }

    #[cfg(unix)]
    #[test]
    fn replacement_keeps_shared_execute_permissions_without_write_access() {
        use std::os::unix::fs::PermissionsExt;
        let s = Sandbox::new();
        fs::set_permissions(&s.0, fs::Permissions::from_mode(0o4777)).unwrap();
        let old = s.old();
        replace(&old, b"new release", |_| Ok(()), |_| Ok(())).unwrap();
        let mode = fs::metadata(&s.0).unwrap().permissions().mode() & 0o7777;
        assert_eq!(mode, 0o755);
    }

    #[test]
    fn replacement_preserves_backups_and_profile() {
        let s = Sandbox::new();
        let profile = s.0.with_file_name("library.json");
        fs::write(&profile, b"untouched").unwrap();
        fs::write(s.backup(), b"already here").unwrap();
        let old = s.old();
        let mut launched = 0;
        replace(
            &old,
            b"new release",
            |p| {
                assert_ne!(p, s.0);
                assert_eq!(fs::read(p).unwrap(), b"new release");
                Ok(())
            },
            |p| {
                assert_eq!(p, s.0);
                assert_eq!(fs::read(p).unwrap(), b"new release");
                launched += 1;
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(launched, 1);
        assert_eq!(fs::read(profile).unwrap(), b"untouched");
        assert_eq!(fs::read(s.backup()).unwrap(), b"already here");
        assert_eq!(
            fs::read(sibling(
                &s.0,
                concat!("previous-", env!("CARGO_PKG_VERSION"), "-1")
            ))
            .unwrap(),
            b"old"
        );
        // A second instance started before the change cannot install again.
        assert!(replace(&old, b"replacement", |_| panic!(), |_| panic!()).is_err());
    }

    #[test]
    fn failed_probe_or_changed_bytes_do_not_replace() {
        let s = Sandbox::new();
        assert!(replace(
            &s.old(),
            b"v2",
            |_| Err("probe failed".into()),
            |_| panic!()
        )
        .is_err());
        assert!(replace(
            &s.old(),
            b"v2",
            |p| {
                fs::write(p, b"v3").unwrap();
                Ok(())
            },
            |_| panic!()
        )
        .is_err());
        assert_eq!(fs::read(&s.0).unwrap(), b"old");
        assert_eq!(fs::read_dir(s.0.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn failed_launch_restores_previous_executable() {
        let s = Sandbox::new();
        assert!(replace(
            &s.old(),
            b"v2",
            |_| Ok(()),
            |_| Err(io::Error::other("spawn failed"))
        )
        .is_err());
        assert_eq!(fs::read(&s.0).unwrap(), b"old");
        assert_eq!(fs::read_dir(s.0.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn concurrent_lock_and_foreign_staging_file_are_respected() {
        let s = Sandbox::new();
        let old = s.old();
        let busy = File::open(&s.0).unwrap();
        busy.try_lock().unwrap();
        assert!(replace(&old, b"v2", |_| panic!(), |_| panic!()).is_err());
        drop(busy);
        let stage = sibling(&s.0, &format!("incoming-{}", std::process::id()));
        fs::write(&stage, b"already here").unwrap();
        assert!(replace(&old, b"v2", |_| panic!(), |_| panic!()).is_err());
        assert_eq!(fs::read(&s.0).unwrap(), b"old");
        assert_eq!(fs::read(stage).unwrap(), b"already here");
    }
}
