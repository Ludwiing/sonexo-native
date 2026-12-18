//! macOS bundle checks. The Windows and Linux manifest cannot authorize
//! replacing the app bundle; from 0.5.6 a separate signed Mac manifest can.
use super::{egui, fetch, fetch::DEFAULT_REPO, protocol};
use reqwest::{blocking::Client, redirect::Policy, StatusCode};
use serde::Deserialize;
use std::{
    io::Read,
    sync::mpsc,
    time::{Duration, Instant},
};

const MAX_METADATA: u64 = 512 * 1024;
#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    state: String,
    size: u64,
}
#[derive(Debug, PartialEq)]
pub(super) struct Zip {
    pub version: String,
    pub size: u64,
    pub url: String,
    /// The signed size and SHA-256 of this ZIP, from 0.5.6. Without it the
    /// panel only offers the browser download.
    pub signed: Option<protocol::Asset>,
}
#[derive(Debug, PartialEq)]
pub(super) enum Error {
    Network,
    Limited(u64),
    Missing,
    Invalid,
}
type Result = std::result::Result<Option<Zip>, Error>;

fn inspect(bytes: &[u8], current: &str) -> Result {
    let release: Release = serde_json::from_slice(bytes).map_err(|_| Error::Invalid)?;
    let tag = &release.tag_name;
    let version = tag.strip_prefix('v').ok_or(Error::Invalid)?;
    let newer = protocol::version(version).map_err(|_| Error::Invalid)?
        > protocol::version(current).map_err(|_| Error::Invalid)?;
    let base = format!("https://github.com/{DEFAULT_REPO}/releases");
    if release.draft || release.prerelease || release.html_url != format!("{base}/tag/{tag}") {
        return Err(Error::Invalid);
    }
    if !newer {
        return Ok(None);
    }
    // From 0.5.0 the macOS build targets Apple silicon only. Earlier
    // releases published a Universal ZIP.
    let name = ["AppleSilicon", "Universal"]
        .iter()
        .map(|kind| format!("Sonexo-Native-{version}-macOS-{kind}.zip"))
        .find(|name| release.assets.iter().any(|a| &a.name == name))
        .ok_or(Error::Missing)?;
    let url = format!("{base}/download/{tag}/{name}");
    let mut matching = release.assets.iter().filter(|a| a.name == name);
    let asset = matching.next().ok_or(Error::Missing)?;
    if matching.next().is_some()
        || asset.state != "uploaded"
        || !(1..=256 * 1024 * 1024).contains(&asset.size)
        || asset.browser_download_url != url
    {
        return Err(Error::Invalid);
    }
    // Open only our reconstructed canonical GitHub URL, never a response URL.
    Ok(Some(Zip {
        version: version.into(),
        size: asset.size,
        url,
        signed: None,
    }))
}

fn latest() -> Result {
    let response = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("Sonexo-Native/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| Error::Network)?
        .get(format!(
            "https://api.github.com/repos/{DEFAULT_REPO}/releases/latest"
        ))
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .map_err(|_| Error::Network)?;
    match response.status() {
        StatusCode::OK => {}
        StatusCode::NOT_FOUND => return Err(Error::Missing),
        StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
            let wait = response
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|s| s.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(60)
                .clamp(1, 3600);
            return Err(Error::Limited(wait));
        }
        _ => return Err(Error::Network),
    }
    let mut bytes = Vec::new();
    response
        .take(MAX_METADATA + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Error::Network)?;
    if bytes.len() as u64 > MAX_METADATA {
        return Err(Error::Invalid);
    }
    let mut zip = inspect(&bytes, protocol::CURRENT)?;
    if let Some(zip) = zip.as_mut() {
        zip.signed = signed(&zip.version)?;
    }
    Ok(zip)
}

/// The signed ZIP of `version`, checked with the key built into this app.
/// A release without a Mac manifest, or a build without a key, falls back to
/// the browser download. A manifest that fails its signature stops here.
fn signed(version: &str) -> std::result::Result<Option<protocol::Asset>, Error> {
    let Ok(Some(channel)) = protocol::Channel::embedded() else {
        return Ok(None);
    };
    if channel.repository != DEFAULT_REPO {
        return Ok(None);
    }
    match fetch::mac_manifest(version) {
        Ok(Some(bytes)) => signed_asset(&channel, &bytes, version).map(Some),
        Ok(None) => Ok(None),
        Err(_) => Err(Error::Network),
    }
}

fn signed_asset(
    channel: &protocol::Channel,
    bytes: &[u8],
    version: &str,
) -> std::result::Result<protocol::Asset, Error> {
    channel
        .check_mac(bytes, version)
        .map(|release| release.macos_aarch64)
        .map_err(|_| Error::Invalid)
}

#[derive(Default)]
pub(super) struct Check {
    pending: Option<mpsc::Receiver<Result>>,
    retry: Option<Instant>,
    pub result: Option<Result>,
    pub open_failed: bool,
}

impl Check {
    pub fn start(&mut self, ctx: &egui::Context) {
        if self.pending.is_some() || self.wait() > 0 {
            return;
        }
        self.result = None;
        self.open_failed = false;
        self.retry = Some(Instant::now() + Duration::from_secs(5));
        let (tx, rx) = mpsc::channel();
        self.pending = Some(rx);
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let _ = tx.send(latest());
            ctx.request_repaint();
        });
    }
    pub fn wait(&self) -> u64 {
        self.retry.map_or(0, |at| {
            at.saturating_duration_since(Instant::now())
                .as_secs_f64()
                .ceil() as u64
        })
    }
    pub fn poll(&mut self) -> bool {
        let Some(rx) = &self.pending else {
            return false;
        };
        let result = match rx.try_recv() {
            Ok(result) => result,
            Err(mpsc::TryRecvError::Empty) => return true,
            Err(mpsc::TryRecvError::Disconnected) => Err(Error::Network),
        };
        self.pending = None;
        if let Err(Error::Limited(seconds)) = result {
            self.retry = Some(Instant::now() + Duration::from_secs(seconds));
        }
        self.result = Some(result);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    fn fixture() -> Value {
        json!({
            "tag_name":"v0.4.10","draft":false,"prerelease":false,
            "html_url":"https://github.com/Ludwiing/sonexo-native/releases/tag/v0.4.10",
            "assets":[{"name":"Sonexo-Native-0.4.10-macOS-Universal.zip",
                "browser_download_url":"https://github.com/Ludwiing/sonexo-native/releases/download/v0.4.10/Sonexo-Native-0.4.10-macOS-Universal.zip",
                "state":"uploaded","size":13918934}]
        })
    }
    #[test]
    fn apple_silicon_archives_are_preferred_from_0_5_0() {
        let mut release = fixture();
        release["tag_name"] = json!("v0.5.0");
        release["html_url"] =
            json!("https://github.com/Ludwiing/sonexo-native/releases/tag/v0.5.0");
        let name = "Sonexo-Native-0.5.0-macOS-AppleSilicon.zip";
        release["assets"][0]["name"] = json!(name);
        release["assets"][0]["browser_download_url"] = json!(format!(
            "https://github.com/Ludwiing/sonexo-native/releases/download/v0.5.0/{name}"
        ));
        let zip = inspect(&serde_json::to_vec(&release).unwrap(), "0.4.12")
            .unwrap()
            .unwrap();
        assert!(zip.url.ends_with(name));
        release["assets"][0]["name"] = json!("Sonexo-Native-0.5.0-macOS-Intel.zip");
        assert_eq!(
            inspect(&serde_json::to_vec(&release).unwrap(), "0.4.12"),
            Err(Error::Missing)
        );
    }

    #[test]
    fn only_newer_stable_universal_archives_are_offered() {
        let bytes = serde_json::to_vec(&fixture()).unwrap();
        let zip = inspect(&bytes, "0.4.9").unwrap().unwrap();
        assert_eq!(zip.version, "0.4.10");
        assert!(zip
            .url
            .ends_with("/Sonexo-Native-0.4.10-macOS-Universal.zip"));
        assert_eq!(inspect(&bytes, "0.4.10"), Ok(None));
        assert_eq!(inspect(&bytes, "0.5.0"), Ok(None));
        for (path, bad) in [
            ("/draft", json!(true)),
            ("/prerelease", json!(true)),
            ("/tag_name", json!("v0.4.10-beta")),
            ("/tag_name", json!("v0.4.10/..")),
            (
                "/html_url",
                json!("https://github.com/other/sonexo-native/releases/tag/v0.4.10"),
            ),
            (
                "/assets/0/name",
                json!("Sonexo-Native-0.4.9-macOS-Universal.zip"),
            ),
            ("/assets/0/state", json!("new")),
            ("/assets/0/size", json!(0)),
            (
                "/assets/0/browser_download_url",
                json!("https://github.com.example.com/download"),
            ),
            (
                "/assets/0/browser_download_url",
                json!(format!("{}?override=1", zip.url)),
            ),
            ("/assets", json!([])),
            (
                "/assets",
                json!([fixture()["assets"][0], fixture()["assets"][0]]),
            ),
        ] {
            let mut v = fixture();
            *v.pointer_mut(path).unwrap() = bad;
            assert!(
                inspect(&serde_json::to_vec(&v).unwrap(), "0.4.9").is_err(),
                "{path}"
            );
        }
    }
    #[test]
    fn limited_checks_observe_retry_interval_without_starting_a_download() {
        let (tx, rx) = mpsc::channel();
        let mut check = Check {
            pending: Some(rx),
            ..Default::default()
        };
        assert!(check.poll());
        tx.send(Err(Error::Limited(80))).unwrap();
        assert!(!check.poll());
        assert!((79..=80).contains(&check.wait()));
        check.start(&egui::Context::default());
        assert!(check.pending.is_none());
    }
}
