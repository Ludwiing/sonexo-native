//! Replace the whole Sonexo.app with a ZIP that matches the signed Mac
//! manifest. The app downloads the ZIP itself, so macOS never marks it as
//! quarantined and Gatekeeper does not stop the new version from opening.
//! Runs after the window has closed and the library has been saved.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]
use std::{
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

type Result<T> = std::result::Result<T, String>;

/// `…/Sonexo.app` for `…/Sonexo.app/Contents/MacOS/sonexo-native`.
pub(super) fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let app = contents.parent()?;
    (macos.file_name()? == "MacOS"
        && contents.file_name()? == "Contents"
        && app.extension()? == "app")
        .then(|| app.to_path_buf())
}

/// The staging folder sits next to Sonexo.app, on the same volume, so the
/// final swap is two renames. It is removed with the old bundle at the end.
struct Stage(PathBuf);
impl Drop for Stage {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn run<I, S>(program: &str, args: I) -> Result<()>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let status = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("No se pudo ejecutar {program}. {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{program} rechazó la actualización."))
    }
}

fn bundle_version(app: &Path) -> Result<String> {
    let output = Command::new("/usr/bin/plutil")
        .args(["-extract", "CFBundleShortVersionString", "raw", "-o", "-"])
        .arg(app.join("Contents/Info.plist"))
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .map_err(|e| format!("No se pudo leer la versión de la actualización. {e}"))?;
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

/// The archive holds exactly one real folder, Sonexo.app.
fn only_app(folder: &Path) -> Result<PathBuf> {
    let invalid = || "El paquete de la actualización no tiene la forma esperada.".to_owned();
    let mut entries = fs::read_dir(folder).map_err(|_| invalid())?;
    let entry = entries.next().ok_or_else(invalid)?.map_err(|_| invalid())?;
    if entries.next().is_some() || entry.file_name() != "Sonexo.app" {
        return Err(invalid());
    }
    let info = fs::symlink_metadata(entry.path()).map_err(|_| invalid())?;
    if !info.is_dir() {
        return Err(invalid());
    }
    Ok(entry.path())
}

pub(super) fn install(zip: &[u8], version: &str) -> Result<()> {
    let exe = std::env::current_exe()
        .and_then(fs::canonicalize)
        .map_err(|e| format!("No se pudo identificar Sonexo.app. {e}"))?;
    let app = bundle_of(&exe).ok_or(
        "Abre Sonexo desde Sonexo.app para actualizarla. Descarga el ZIP desde GitHub para instalarla a mano.",
    )?;
    let program = exe
        .file_name()
        .ok_or("No se pudo identificar Sonexo.app.")?;
    let dir = app
        .parent()
        .ok_or("No se pudo identificar la carpeta de Sonexo.app.")?;
    let stage = Stage(dir.join(format!(".Sonexo-update-{}", std::process::id())));
    fs::create_dir(&stage.0).map_err(|e| {
        format!(
            "No se puede escribir en {}. Mueve Sonexo.app a Aplicaciones o usa el instalador de la Terminal. {e}",
            dir.display()
        )
    })?;
    let archive = stage.0.join("update.zip");
    fs::write(&archive, zip).map_err(|e| format!("No se pudo guardar la actualización. {e}"))?;
    if fs::read(&archive).ok().as_deref() != Some(zip) {
        return Err("La copia de la actualización cambió. Se canceló la instalación.".into());
    }
    let unpacked = stage.0.join("new");
    // --noqtn: never copy a quarantine mark into the new bundle.
    run(
        "/usr/bin/ditto",
        [
            OsStr::new("-x"),
            OsStr::new("-k"),
            OsStr::new("--noqtn"),
            archive.as_os_str(),
            unpacked.as_os_str(),
        ],
    )?;
    let new = only_app(&unpacked)?;
    run(
        "/usr/bin/codesign",
        [
            OsStr::new("--verify"),
            OsStr::new("--strict"),
            new.as_os_str(),
        ],
    )?;
    if bundle_version(&new)? != version {
        return Err("La versión del paquete no coincide con la versión firmada.".into());
    }
    super::install::probe(&new.join("Contents/MacOS").join(program), version)?;
    let old = stage.0.join("old.app");
    fs::rename(&app, &old).map_err(|e| {
        format!("No se pudo reemplazar Sonexo.app. Se conserva la versión actual. {e}")
    })?;
    if let Err(e) = fs::rename(&new, &app) {
        let _ = fs::rename(&old, &app);
        return Err(format!(
            "No se pudo instalar la nueva Sonexo.app. Se conserva la versión actual. {e}"
        ));
    }
    Command::new("/usr/bin/open")
        .arg("-n")
        .arg(&app)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|_| {
            format!("Sonexo {version} está instalada. Ábrela de nuevo desde Aplicaciones.")
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_executable_inside_an_app_bundle_can_update_it() {
        assert_eq!(
            bundle_of(Path::new(
                "/Applications/Sonexo.app/Contents/MacOS/sonexo-native"
            )),
            Some(PathBuf::from("/Applications/Sonexo.app"))
        );
        for path in [
            "/usr/local/bin/sonexo-native",
            "/Applications/Sonexo/Contents/MacOS/sonexo-native",
            "/Applications/Sonexo.app/Contents/Resources/sonexo-native",
            "sonexo-native",
        ] {
            assert_eq!(bundle_of(Path::new(path)), None, "{path}");
        }
    }

    #[test]
    fn the_archive_must_hold_only_sonexo_app() {
        let root = std::env::temp_dir().join(format!("sonexo-bundle-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("Sonexo.app/Contents")).unwrap();
        assert_eq!(only_app(&root).unwrap(), root.join("Sonexo.app"));
        fs::create_dir(root.join("Other.app")).unwrap();
        assert!(only_app(&root).is_err());
        fs::remove_dir_all(root.join("Other.app")).unwrap();
        fs::remove_dir_all(root.join("Sonexo.app")).unwrap();
        fs::write(root.join("Sonexo.app"), b"file").unwrap();
        assert!(only_app(&root).is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
