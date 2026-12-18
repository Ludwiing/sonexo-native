//! Public release transport. The channel and signed manifest supply identifiers,
//! never a download URL. Keep signed CDN query strings out of diagnostics.
use super::protocol::{self, Channel};
use reqwest::{blocking::Client, redirect::Policy, StatusCode};
use std::{
    io::Read,
    time::{Duration, Instant},
};
use url::Url;

// An unconfigured build may bootstrap from this one GitHub identity, once.
// A renamed or transferred account cannot inherit the publisher by name.
pub(super) const DEFAULT_REPO: &str = "Ludwiing/sonexo-native";
const OWNER_ID: u64 = 71_352_849;
const CHANNEL: &str = "Sonexo-channel.json";
const MANIFEST: &str = "sonexo-update.json";
#[cfg(any(test, target_os = "macos"))]
const MAC_MANIFEST: &str = "sonexo-update-macos.json";
const CANCELLED: &str = "Descarga cancelada.";
const MANIFEST_LIMIT: u64 = 16 * 1024;
const BINARY_LIMIT: u64 = 128 * 1024 * 1024;
#[cfg(target_os = "windows")]
const PROGRAM: &str = "Sonexo.exe";
#[cfg(not(target_os = "windows"))]
const PROGRAM: &str = "sonexo-native";

fn verify_owner(bytes: &[u8]) -> Result<(), String> {
    let repo: serde_json::Value =
        serde_json::from_slice(bytes).map_err(|_| "La respuesta de GitHub no es válida.")?;
    if repo["full_name"] != DEFAULT_REPO
        || repo["private"] != false
        || repo["owner"]["id"].as_u64() != Some(OWNER_ID)
        || repo["owner"]["login"] != "Ludwiing"
    {
        return Err("GitHub no confirmó la identidad del editor. Se canceló la búsqueda.".into());
    }
    Ok(())
}

fn parse_channel(bytes: &[u8]) -> Result<Channel, String> {
    let channel: Channel =
        serde_json::from_slice(bytes).map_err(|_| "El archivo del editor no es válido.")?;
    if bytes.len() > 4096 || channel.repository != DEFAULT_REPO {
        return Err("El repositorio del editor no coincide.".into());
    }
    channel.validated()
}

pub(super) fn discover() -> Result<Option<Channel>, String> {
    // Never follow GitHub's repository transfer / rename redirects.
    let response = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("Sonexo-Native/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "No se pudo iniciar HTTPS.")?
        .get(format!("https://api.github.com/repos/{DEFAULT_REPO}"))
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .map_err(|_| "No se pudo consultar el repositorio de GitHub.")?;
    if !published(response.status())? {
        return Ok(None);
    }
    let mut bytes = Vec::new();
    response
        .take(65537)
        .read_to_end(&mut bytes)
        .map_err(|_| "Se interrumpió la consulta a GitHub.")?;
    if bytes.len() > 65536 {
        return Err("La respuesta de GitHub supera el tamaño permitido.".into());
    }
    verify_owner(&bytes)?;
    download(DEFAULT_REPO, CHANNEL, None, None, |_| true)?
        .as_deref()
        .map(parse_channel)
        .transpose()
}

pub(super) fn manifest(repository: &str) -> Result<Option<Vec<u8>>, String> {
    download(repository, MANIFEST, None, None, |_| true)
}

pub(super) fn binary(
    repository: &str,
    version: &str,
    size: u64,
    progress: impl FnMut(u64) -> bool,
) -> Result<Vec<u8>, String> {
    protocol::version(version)?;
    if !(1..=BINARY_LIMIT).contains(&size) {
        return Err("El tamaño de la actualización no es válido.".into());
    }
    download(repository, PROGRAM, Some(version), Some(size), progress)?
        .ok_or_else(|| "GitHub no encontró el instalador de esta versión.".into())
}

/// The signed Mac manifest of one release. None for releases before 0.5.6.
#[cfg(any(test, target_os = "macos"))]
pub(super) fn mac_manifest(version: &str) -> Result<Option<Vec<u8>>, String> {
    protocol::version(version)?;
    download(DEFAULT_REPO, MAC_MANIFEST, Some(version), None, |_| true)
}

#[cfg(any(test, target_os = "macos"))]
pub(super) fn mac_zip(
    version: &str,
    size: u64,
    progress: impl FnMut(u64) -> bool,
) -> Result<Vec<u8>, String> {
    protocol::version(version)?;
    if !(1..=BINARY_LIMIT).contains(&size) {
        return Err("El tamaño de la actualización no es válido.".into());
    }
    let name = mac_zip_name(version);
    download(DEFAULT_REPO, &name, Some(version), Some(size), progress)?
        .ok_or_else(|| "GitHub no encontró el paquete de esta versión.".into())
}

#[cfg(any(test, target_os = "macos"))]
pub(super) fn mac_zip_name(version: &str) -> String {
    format!("Sonexo-Native-{version}-macOS-AppleSilicon.zip")
}

// One repository, one asset. The only variable redirect is the signed CDN
// location emitted by GitHub. No onward redirect may originate at a CDN.
fn redirect_allowed(
    from: &Url,
    to: &Url,
    repository: &str,
    asset: &str,
    version: Option<&str>,
) -> bool {
    if from.host_str() != Some("github.com")
        || to.scheme() != "https"
        || to.port().is_some()
        || !to.username().is_empty()
        || to.password().is_some()
        || to.fragment().is_some()
    {
        return false;
    }
    match to.host_str() {
        Some("github.com") if to.query().is_none() => {
            let Some((repo, release)) = to
                .path()
                .trim_start_matches('/')
                .split_once("/releases/download/v")
            else {
                return false;
            };
            let Some((tag, file)) = release.split_once('/') else {
                return false;
            };
            repo.eq_ignore_ascii_case(repository)
                && file == asset
                && match version {
                    Some(expected) => tag == expected && file == asset,
                    None => protocol::version(tag).is_ok() && matches!(file, MANIFEST | CHANNEL),
                }
        }
        Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com") => {
            to.path().starts_with("/github-production-release-asset/")
        }
        _ => false,
    }
}

fn published(code: StatusCode) -> Result<bool, String> {
    match code {
        StatusCode::OK => Ok(true),
        StatusCode::NOT_FOUND => Ok(false),
        StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
            Err("GitHub limitó el acceso. Inténtalo más tarde.".into())
        }
        _ => Err(format!(
            "No se pudo consultar GitHub (HTTP {}).",
            code.as_u16()
        )),
    }
}

fn download(
    repository: &str,
    asset: &str,
    version: Option<&str>,
    size: Option<u64>,
    mut progress: impl FnMut(u64) -> bool,
) -> Result<Option<Vec<u8>>, String> {
    if !protocol::valid_repo(repository) {
        return Err("El repositorio del canal de actualizaciones no es válido.".into());
    }
    if !progress(0) {
        return Err(CANCELLED.into());
    }
    let path = match version {
        Some(v) => format!("download/v{v}/{asset}"),
        None => format!("latest/download/{asset}"),
    };
    let url = format!("https://github.com/{repository}/releases/{path}");
    let repository = repository.to_owned();
    let asset = asset.to_owned();
    let version = version.map(str::to_owned);
    let timeout = Duration::from_secs(if size.is_some() { 180 } else { 15 });
    let client = Client::builder()
        .https_only(true)
        .referer(false)
        .redirect(Policy::custom(move |attempt| {
            let hops = attempt.previous();
            if hops.len() <= 3
                && hops.last().is_some_and(|from| {
                    redirect_allowed(from, attempt.url(), &repository, &asset, version.as_deref())
                })
            {
                attempt.follow()
            } else {
                attempt.error("Redirección de actualización no permitida")
            }
        }))
        .connect_timeout(Duration::from_secs(10))
        .timeout(timeout)
        .user_agent(concat!("Sonexo-Native/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "No se pudo iniciar la conexión HTTPS.")?;
    let deadline = Instant::now() + timeout;
    let response = client
        .get(url)
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .send()
        .map_err(|e| {
            if e.is_redirect() {
                "Se rechazó una redirección de la descarga."
            } else if e.is_timeout() {
                "Se agotó el tiempo de conexión con GitHub."
            } else {
                "No se pudo conectar con GitHub. Comprueba tu conexión."
            }
        })?;
    if !published(response.status())? {
        return Ok(None);
    }
    let declared = response.content_length();
    read_body(response, declared, size, deadline, progress).map(Some)
}

fn read_body(
    body: impl Read,
    declared: Option<u64>,
    expected: Option<u64>,
    deadline: Instant,
    mut progress: impl FnMut(u64) -> bool,
) -> Result<Vec<u8>, String> {
    let limit = expected.unwrap_or(MANIFEST_LIMIT);
    if declared.is_some_and(|length| length > limit || expected.is_some_and(|n| n != length)) {
        return Err("El tamaño anunciado por el servidor es incorrecto.".into());
    }
    let mut bytes = Vec::new();
    bytes
        .try_reserve_exact(limit as usize)
        .map_err(|_| "No hay memoria suficiente para actualizar.")?;
    let mut body = body.take(limit + 1);
    let mut buf = [0; 32 * 1024];
    let mut reported = 0;
    loop {
        if Instant::now() >= deadline {
            return Err("La descarga superó el tiempo de espera.".into());
        }
        let n = body
            .read(&mut buf)
            .map_err(|_| "Se interrumpió la descarga. Vuelve a intentarlo.")?;
        if n == 0 {
            break;
        }
        let downloaded = (bytes.len() + n) as u64;
        if downloaded > limit {
            return Err("La descarga supera el tamaño permitido.".into());
        }
        bytes.extend_from_slice(&buf[..n]);
        if downloaded - reported >= 64 * 1024 {
            if !progress(downloaded) {
                return Err(CANCELLED.into());
            }
            reported = downloaded;
        }
    }
    let total = bytes.len() as u64;
    if total == 0
        || expected.is_some_and(|size| total != size)
        || declared.is_some_and(|size| total != size)
    {
        return Err("La descarga quedó incompleta. Vuelve a intentarlo.".into());
    }
    if total != reported && !progress(total) {
        return Err(CANCELLED.into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_contact_requires_exact_public_owner_repository_and_key() {
        let repo = serde_json::json!({"full_name": DEFAULT_REPO,"private":false,
            "owner":{"id":71352849,"login":"Ludwiing"}});
        assert!(verify_owner(&serde_json::to_vec(&repo).unwrap()).is_ok());
        for (path, bad) in [
            ("/owner/id", serde_json::json!(71352848)),
            ("/owner/login", serde_json::json!("somebody")),
            ("/private", serde_json::json!(true)),
            ("/full_name", serde_json::json!("Ludwiing/other")),
        ] {
            let mut changed = repo.clone();
            *changed.pointer_mut(path).unwrap() = bad;
            assert!(verify_owner(&serde_json::to_vec(&changed).unwrap()).is_err());
        }
        let (mut c, _) = protocol::tests::signed("99.1.0", DEFAULT_REPO, b"app");
        assert!(parse_channel(&serde_json::to_vec(&c).unwrap()).is_err());
        c.repository = DEFAULT_REPO.to_owned();
        assert_eq!(parse_channel(&serde_json::to_vec(&c).unwrap()).unwrap(), c);
        c.public_key = "invalid".to_owned();
        assert!(parse_channel(&serde_json::to_vec(&c).unwrap()).is_err());
        assert!(!published(StatusCode::NOT_FOUND).unwrap());
        for code in [
            StatusCode::FOUND,
            StatusCode::FORBIDDEN,
            StatusCode::TOO_MANY_REQUESTS,
        ] {
            assert!(published(code).is_err());
        }
    }

    #[test]
    fn only_matching_stable_releases_can_redirect_to_github_assets() {
        let start =
            Url::parse("https://github.com/user/music/releases/latest/download/sonexo-update.json")
                .unwrap();
        let target =
            Url::parse("https://github.com/User/Music/releases/download/v1.2.3/sonexo-update.json")
                .unwrap();
        let cdn=Url::parse("https://release-assets.githubusercontent.com/github-production-release-asset/42/file?token=temporary").unwrap();
        let allow = |from: &Url, to: &Url| redirect_allowed(from, to, "user/music", MANIFEST, None);
        assert!(allow(&start, &target));
        let channel_url = target.join(CHANNEL).unwrap();
        assert!(!allow(&start, &channel_url));
        assert!(redirect_allowed(
            &start.join(CHANNEL).unwrap(),
            &channel_url,
            "user/music",
            CHANNEL,
            None
        ));
        assert!(!redirect_allowed(
            &start.join(CHANNEL).unwrap(),
            &target,
            "user/music",
            CHANNEL,
            None
        ));
        assert!(allow(&target, &cdn));
        assert!(!allow(&cdn, &target));
        assert!(!allow(&cdn, &cdn));
        let binary = target.join(PROGRAM).unwrap();
        assert!(redirect_allowed(
            &binary,
            &binary,
            "user/music",
            PROGRAM,
            Some("1.2.3")
        ));
        assert!(!redirect_allowed(
            &binary,
            &binary,
            "user/music",
            PROGRAM,
            Some("1.2.4")
        ));
        assert!(!allow(&start, &binary));
        for url in [
            "http://github.com/user/music/releases/download/v1.2.3/sonexo-update.json",
            "https://github.com:444/user/music/releases/download/v1.2.3/sonexo-update.json",
            "https://github.com/user/other/releases/download/v1.2.3/sonexo-update.json",
            "https://github.com/user/music/releases/download/v1.2.3-rc/sonexo-update.json",
            "https://github.com/user/music/releases/download/v1.2.3/sonexo-update.json?url=x",
            "https://secret@github.com/user/music/releases/download/v1.2.3/sonexo-update.json",
            "https://github.com/user/music/releases/download/v1.2.3/other.json",
            "https://release-assets.githubusercontent.com.example.org/github-production-release-asset/42/asset",
            "https://objects.githubusercontent.com/other/42/file",
        ]{
            assert!(!allow(&start,&Url::parse(url).unwrap()),"{url}");
        }
    }

    #[test]
    fn cancellation_stops_reading_before_eof_and_discards_partial_downloads() {
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut input = std::io::Cursor::new(vec![42; 150_000]);
        let result = read_body(&mut input, None, Some(150_000), deadline, |n| n < 65_536);
        assert_eq!(result.unwrap_err(), CANCELLED);
        assert_eq!(input.position(), 65_536);
        let tail = read_body(&b"app"[..], None, Some(3), deadline, |_| false);
        assert_eq!(tail.unwrap_err(), CANCELLED);
        let before_start = binary("user/music", "1.2.3", 3, |_| false);
        assert_eq!(before_start.unwrap_err(), CANCELLED);
    }

    #[test]
    fn download_caps_cover_declared_and_streamed_lengths() {
        let deadline = Instant::now() + Duration::from_secs(10);
        let read = |size: usize, declared, expected| {
            read_body(
                vec![0; size].as_slice(),
                declared,
                expected,
                deadline,
                |_| true,
            )
        };
        assert!(read(MANIFEST_LIMIT as usize, None, None).is_ok());
        assert!(read(MANIFEST_LIMIT as usize + 1, None, None).is_err());
        assert!(read(0, None, None).is_err());
        assert!(read(10, Some(11), None).is_err());
        assert!(read(10, Some(11), Some(10)).is_err());
        assert!(read(9, None, Some(10)).is_err());
        assert!(read(11, None, Some(10)).is_err());
        assert!(read_body(&b"data"[..], None, None, Instant::now(), |_| true).is_err());
        assert!(binary("user/music", "1.2.3", BINARY_LIMIT + 1, |_| true).is_err());
        assert!(binary("user/music", "1.2.3", 0, |_| true).is_err());
        let mut steps = Vec::new();
        let track = vec![42; 150_000];
        assert_eq!(
            read_body(track.as_slice(), None, Some(150_000), deadline, |n| {
                steps.push(n);
                true
            })
            .unwrap(),
            track
        );
        assert_eq!(steps, [65_536, 131_072, 150_000]);
    }
}
