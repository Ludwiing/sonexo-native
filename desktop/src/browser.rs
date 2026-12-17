//! Launch account pages in a browser, even if Linux routes HTTPS to a web app.
use url::Url;

pub(crate) fn open_account(address: &str) -> Result<(), String> {
    let url = Url::parse(address).map_err(|_| "Dirección de cuenta no válida")?;
    let github = matches!(
        address,
        "https://github.com/login/device"
            | "https://github.com/settings/installations"
            | "https://github.com/new"
    ) || crate::github::installation_url().as_deref() == Some(address);
    if url.scheme() != "https"
        || !github
            && !matches!(
                url.host_str(),
                Some("www.sonexo.app" | "accounts.google.com")
            )
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err("Dirección de cuenta no permitida".into());
    }
    #[cfg(target_os = "linux")]
    return linux::open(url.as_str());
    #[cfg(not(target_os = "linux"))]
    open::that(url.as_str()).map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
mod linux {
    use std::process::{Command, Stdio};

    // Desktop IDs are hints only. Never execute the registered handler or
    // read its Exec line. In particular, chrome-<app>-Default is a PWA.
    const BROWSERS: &[(&[&str], &str)] = &[
        (&["firefox", "firefox-esr"], "org.mozilla.firefox"),
        (&["chromium", "chromium-browser"], "org.chromium.Chromium"),
        (
            &["brave-browser", "brave-browser-stable", "brave"],
            "com.brave.Browser",
        ),
        (
            &["google-chrome", "google-chrome-stable"],
            "com.google.Chrome",
        ),
        (
            &["microsoft-edge", "microsoft-edge-stable"],
            "com.microsoft.Edge",
        ),
        (&["vivaldi", "vivaldi-stable"], "com.vivaldi.Vivaldi"),
        (&["librewolf"], "io.gitlab.librewolf-community"),
    ];

    fn query(program: &str, args: &[&str]) -> String {
        Command::new(program)
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
            .unwrap_or_default()
    }

    fn candidates(desktop: &str, installed: &str) -> Vec<&'static str> {
        let id = desktop.strip_suffix(".desktop").unwrap_or("");
        let id = match id {
            "firefox_firefox" => "firefox",
            "chromium_chromium" => "chromium",
            "brave_brave" => "brave",
            other => other,
        };
        let mut choices = Vec::new();
        for &(native, flatpak) in BROWSERS {
            choices.extend_from_slice(native);
            if installed.lines().any(|name| name.trim() == flatpak) {
                choices.push(flatpak);
            }
        }
        // Keep the whole preferred browser family ahead of the fallback.
        if let Some(&(native, flatpak)) = BROWSERS
            .iter()
            .find(|(native, flatpak)| native.contains(&id) || *flatpak == id)
        {
            choices.sort_by_key(|&name| (name != id, !native.contains(&name) && name != flatpak));
        }
        choices
    }

    pub(super) fn open(url: &str) -> Result<(), String> {
        let desktop = query("xdg-settings", &["get", "default-web-browser"]);
        let installed = query("flatpak", &["list", "--app", "--columns=application"]);
        for name in candidates(&desktop, &installed) {
            let mut command = if name.contains('.') {
                let mut cmd = Command::new("flatpak");
                cmd.args(["run", name]);
                cmd
            } else {
                Command::new(name)
            };
            if let Ok(mut child) = command
                .args(["--new-window", url])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
            {
                std::thread::spawn(move || child.wait());
                return Ok(());
            }
        }
        Err("No se encontró un navegador compatible".into())
    }

    #[test]
    fn ignores_web_apps_and_untrusted_desktop_names() {
        for id in [
            "ChatGPT.desktop",
            "chrome-chatgpt-Default.desktop",
            "/tmp/firefox.desktop",
            "",
        ] {
            let choices = candidates(id, "com.openai.ChatGPT");
            assert_eq!(choices[0], "firefox");
            assert!(!choices.contains(&"com.openai.ChatGPT"));
        }
    }

    #[test]
    fn prioritizes_registered_browsers_and_installed_flatpaks() {
        assert_eq!(candidates("firefox_firefox.desktop", "")[0], "firefox");
        assert_eq!(candidates("firefox-esr.desktop", "")[0], "firefox-esr");
        assert_eq!(candidates("google-chrome.desktop", "")[0], "google-chrome");
        let brave = "com.brave.Browser.desktop";
        assert_eq!(
            candidates(brave, "org.mozilla.firefox\ncom.brave.Browser")[0],
            "com.brave.Browser"
        );
        assert_eq!(candidates(brave, "")[0], "brave-browser");
    }
}

#[test]
fn rejects_invalid_account_urls_before_launch() {
    for url in [
        "https://github.com/login/device?code=abc",
        "https://github.com/login/device#bad",
        "https://github.com/settings/apps",
        "https://github.com/apps/unknown/installations/new",
        "https://github.com.bad.example/login/device",
        "file:///tmp/credential",
        "http://www.sonexo.app/",
        "https://accounts.google.com.evil.example/",
        "https://name@accounts.google.com/",
        "https://www.sonexo.app:7443/",
        "--app=https://www.sonexo.app/",
    ] {
        assert!(open_account(url).is_err());
    }
}

/// Restrict external playback to the two official players, independent of
/// the smaller allowlist used for account authorization.
pub(crate) fn open_video(address: &str) -> Result<(), String> {
    let url = Url::parse(address).map_err(|_| "Invalid video URL")?;
    if url.scheme() != "https"
        || !matches!(
            url.host_str(),
            Some("www.youtube.com" | "music.youtube.com")
        )
        || !matches!(url.path(), "/watch" | "/results" | "/search" | "/")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Invalid YouTube address".into());
    }
    #[cfg(target_os = "linux")]
    return linux::open(url.as_str());
    #[cfg(not(target_os = "linux"))]
    open::that(url.as_str()).map_err(|e| e.to_string())
}

#[test]
fn rejects_non_player_hosts() {
    for url in [
        "file:///watch",
        "http://www.youtube.com/watch",
        "https://music.youtube.com.evil.example/",
        "https://www.youtube.com/redirect",
        "https://user@music.youtube.com/",
    ] {
        assert!(open_video(url).is_err());
    }
}
