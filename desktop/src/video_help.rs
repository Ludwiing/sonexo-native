//! Explicit playback diagnostics. Never launch a browser or install software on a playback error.
use super::Sonexo;
use eframe::egui;

impl Sonexo {
    pub(crate) fn video_diagnostics(&mut self, ui: &mut egui::Ui) {
        #[cfg(target_os = "linux")]
        {
            let old = self.db.p.video_renderer;
            linux::panel(ui, self.en, &mut self.db.p.video_renderer);
            self.dirty |= old != self.db.p.video_renderer;
        }
        #[cfg(target_os = "windows")]
        ui.collapsing(self.tr("Ayuda con el reproductor", "Player help"), |ui| {
            ui.label(self.tr(
                "Si falta WebView2 Runtime, instala la versión Evergreen de Microsoft y reinicia Sonexo. Si YouTube restringe un video, elige otra versión en Video de YouTube.",
                "If WebView2 Runtime is missing, install Microsoft's Evergreen runtime and restart Sonexo. For restricted videos, choose another recording under YouTube video.",
            ));
            ui.hyperlink_to(
                self.tr("WebView2 en Microsoft (navegador)", "WebView2 at Microsoft (browser)"),
                "https://developer.microsoft.com/microsoft-edge/webview2/#download",
            );
        });
        #[cfg(not(any(target_os = "linux", target_os = "windows")))]
        let _ = ui;
    }
}

#[cfg(target_os = "linux")]
pub(crate) fn probe() {
    // Entry point of a standalone process before threads, GTK or eframe start.
    // A terminal in a Wayland session can export GDK_BACKEND=wayland even
    // though XWayland is available. Probe the backend used by the player.
    std::env::set_var("GDK_BACKEND", "x11");
    std::env::remove_var("WAYLAND_DISPLAY");
    std::env::remove_var("WAYLAND_SOCKET");
    linux::report();
}

#[cfg(target_os = "linux")]
mod linux {
    use super::egui;
    use std::{
        env, fs,
        process::{Command, Stdio},
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    };

    #[derive(Copy, Clone, Debug, PartialEq, Eq)]
    enum Status {
        Ready,
        NoDisplay,
        Library,
        Incompatible,
        Native,
        Failed,
        Checking,
    }

    pub(super) fn report() {
        let code = if env::var_os("SONEXO_NATIVE_WAYLAND").is_some() {
            -47
        } else {
            crate::youtube::gtk::probe()
        };
        let label = match code {
            0 => "WebKitGTK and X11 ready",
            -41 => "WebKitGTK missing",
            -42 => "X11 display unavailable",
            -43 => "WebKitGTK or dependencies incompatible",
            -47 => "native Wayland forced",
            _ => "WebKitGTK check failed",
        };
        println!("Sonexo {code} {label}");
    }

    fn parse(line: &str) -> Status {
        use Status::*;
        let mut fields = line.split_whitespace();
        if fields.next() != Some("Sonexo") {
            return Failed;
        }
        match fields.next() {
            Some("0") => Ready,
            Some("-41") => Library,
            Some("-42") => NoDisplay,
            Some("-43") => Incompatible,
            Some("-47") => Native,
            _ => Failed,
        }
    }

    fn inspect() -> Option<Status> {
        let mut child = Command::new(env::current_exe().ok()?)
            .arg("--sonexo-player-check")
            .env("GDK_BACKEND", "x11")
            .env("GDK_SCALE", "1")
            .env("GDK_DPI_SCALE", "1")
            .env_remove("WAYLAND_DISPLAY")
            .env_remove("WAYLAND_SOCKET")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let start = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(exit)) if exit.success() => {
                    let result = child.wait_with_output().ok()?;
                    return Some(parse(std::str::from_utf8(&result.stdout).ok()?));
                }
                Ok(Some(_)) => return None,
                Ok(None) if start.elapsed() < Duration::from_secs(8) => {
                    std::thread::sleep(Duration::from_millis(70));
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
            }
        }
    }

    #[derive(Clone, Debug)]
    struct Check {
        status: Status,
        arch: bool,
        niri: bool,
        display: bool,
    }

    fn arch_family(release: &str) -> bool {
        release
            .lines()
            .filter_map(|line| line.split_once('='))
            .any(|(key, value)| {
                matches!(key, "ID" | "ID_LIKE")
                    && value
                        .trim_matches(['"', '\''])
                        .split_ascii_whitespace()
                        .any(|word| matches!(word, "arch" | "cachyos" | "endeavouros" | "manjaro"))
            })
    }

    impl Check {
        fn new() -> Self {
            Self {
                arch: fs::read_to_string("/etc/os-release").is_ok_and(|text| arch_family(&text)),
                niri: env::var_os("NIRI_SOCKET").is_some()
                    || env::var("XDG_CURRENT_DESKTOP")
                        .is_ok_and(|v| v.split(':').any(|s| s.eq_ignore_ascii_case("niri"))),
                display: env::var_os("DISPLAY").is_some_and(|s| !s.is_empty()),
                status: Status::Checking,
            }
        }

        fn packages(&self) -> Option<String> {
            use Status::*;
            if !self.arch || matches!(self.status, Checking | Native | Failed) {
                return None;
            }
            let mut packages = Vec::new();
            if matches!(self.status, Library | Incompatible) {
                packages.push("webkit2gtk-4.1");
            }
            if self.niri && (!self.display || self.status == NoDisplay) {
                packages.push("xwayland-satellite");
            }
            if self.status != NoDisplay {
                packages.extend(["gst-plugins-good", "gst-plugins-bad", "gst-libav"]);
            }
            (!packages.is_empty())
                .then(|| format!("sudo pacman -S --needed {}", packages.join(" ")))
        }
    }

    fn start(ctx: &egui::Context) -> Arc<Mutex<Check>> {
        let result = Arc::new(Mutex::new(Check::new()));
        let dest = result.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let status = inspect().unwrap_or(Status::Failed);
            dest.lock().unwrap().status = status;
            ctx.request_repaint();
        });
        result
    }

    pub(super) fn panel(
        ui: &mut egui::Ui,
        en: bool,
        renderer: &mut crate::youtube::embedded::Renderer,
    ) {
        use crate::youtube::embedded::Renderer;
        use Status::*;
        let tr = |es, eng| if en { eng } else { es };
        ui.collapsing(tr("Comprobar el reproductor en Linux", "Check the Linux player"), |ui| {
            ui.strong(tr("Imagen del video", "Video rendering"));
            ui.horizontal_wrapped(|ui| {
                ui.selectable_value(renderer, Renderer::Shared, tr("Compatible", "Compatible"));
                ui.selectable_value(renderer, Renderer::Software, tr("Por software", "Software"));
                ui.selectable_value(renderer, Renderer::System, tr("Del sistema", "System"));
            });
            ui.label(tr(
                "Si se oye la música y el video queda en blanco, elige «Por software» y vuelve a pulsar YouTube o YouTube Music arriba. La canción empezará de nuevo.",
                "If you hear audio but see a blank player, choose Software and click YouTube or YouTube Music above again. The track will restart.",
            ));
            ui.separator();
            let id = egui::Id::new("video system probe");
            let job = ui.ctx().data_mut(|d| d.get_temp::<Arc<Mutex<Check>>>(id)).unwrap_or_else(|| {
                let job = start(ui.ctx());
                ui.ctx().data_mut(|d| d.insert_temp(id,job.clone()));
                job
            });
            let check = job.lock().unwrap().clone();
            let (es,eng) = match check.status {
                Checking => ("Comprobando WebKitGTK y la pantalla…","Checking WebKitGTK and display…"),
                Ready => ("WebKitGTK y X11 disponibles. Esta prueba local no comprueba YouTube ni los códecs.","WebKitGTK and X11 are available. This local check does not test YouTube or codecs."),
                NoDisplay => ("No hay conexión con X11. En Wayland necesitas XWayland.","X11 is unreachable. Wayland requires XWayland."),
                Native => ("Cierra Sonexo y vuelve a abrirlo sin la variable SONEXO_NATIVE_WAYLAND para usar el video.","Restart Sonexo without SONEXO_NATIVE_WAYLAND to use video."),
                Library => ("Falta WebKitGTK. Instala WebKitGTK 4.1 y los códecs de GStreamer.","WebKitGTK is missing. Install WebKitGTK 4.1 and GStreamer codecs."),
                Incompatible => ("La biblioteca WebKitGTK está incompleta o es incompatible. Revisa sus dependencias.","WebKitGTK is incomplete or incompatible. Check its dependencies."),
                Failed => ("No se pudo comprobar el componente de video.","The video component could not be checked."),
            };
            ui.label(tr(es,eng));
            if check.status == Checking {
                ui.spinner();
                return;
            }
            if check.niri && (!check.display || check.status == NoDisplay) {
                ui.label(tr("En Niri 25.08 o posterior, instala xwayland-satellite y vuelve a iniciar tu sesión de escritorio.","On Niri 25.08 or later, install xwayland-satellite and sign out of the desktop and back in."));
            }
            if let Some(cmd) = check.packages() {
                ui.label(if check.status == Ready {
                    tr("Si falta audio o video, revisa los códecs en Arch o CachyOS.","If audio or video is missing, check these codecs on Arch or CachyOS.")
                } else {
                    tr("Paquetes sugeridos para Arch o CachyOS. El comando se ejecuta en la terminal.","Suggested packages for Arch or CachyOS. Run this command in a terminal.")
                });
                ui.add(egui::Label::new(egui::RichText::new(&cmd).monospace()).wrap());
                if ui.button(tr("Copiar comando", "Copy command")).clicked() {
                    ui.ctx().copy_text(cmd);
                }
            }
            if ui.button(tr("Volver a comprobar", "Check again")).clicked() {
                ui.ctx().data_mut(|d|d.remove::<Arc<Mutex<Check>>>(id));
                ui.ctx().request_repaint();
            }
        });
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn check_does_not_guess_success_or_expose_process_messages() {
            assert_eq!(parse("Sonexo 0 OK"), Status::Ready);
            assert_eq!(parse("Sonexo -41 WebKitGTK missing"), Status::Library);
            assert_eq!(parse("Sonexo -42"), Status::NoDisplay);
            assert_eq!(parse("another 0"), Status::Failed);
            assert_eq!(parse("Sonexo 01"), Status::Failed);
        }
        #[test]
        fn old_linux_profiles_use_shared_frames_and_remember_software_choice() {
            use crate::{library::Profile, youtube::embedded::Renderer};
            let mut profile: Profile =
                serde_json::from_str(r#"{"youtube_continue":false}"#).unwrap();
            assert_eq!(profile.video_renderer, Renderer::Shared);
            profile.video_renderer = Renderer::Software;
            let loaded: Profile =
                serde_json::from_value(serde_json::to_value(profile).unwrap()).unwrap();
            assert_eq!(loaded.video_renderer, Renderer::Software);
            assert!(!loaded.youtube_continue);
        }
        #[test]
        fn suggest_only_matching_packages_and_never_interpolate_system_text() {
            assert!(arch_family("ID_LIKE=\"arch linux\""));
            assert!(arch_family("ID=cachyos"));
            assert!(!arch_family("ID=debian\nNAME=arch"));
            let mut c = Check {
                arch: true,
                niri: true,
                display: false,
                status: Status::Library,
            };
            assert_eq!(c.packages().as_deref(),Some("sudo pacman -S --needed webkit2gtk-4.1 xwayland-satellite gst-plugins-good gst-plugins-bad gst-libav"));
            c.display = true;
            assert!(!c.packages().unwrap().contains("xwayland"));
            c.arch = false;
            assert!(c.packages().is_none());
        }
    }
}
