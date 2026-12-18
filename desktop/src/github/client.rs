//! GitHub App device authorization and two fixed files. No OAuth app scopes,
//! client secret or URLs supplied by responses. Device-flow tokens renew
//! without a secret. Renewed credentials go only to the system keychain.
use super::keychain::{self, Credentials};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{
    blocking::{Client, RequestBuilder, Response},
    header::{HeaderValue, ACCEPT, AUTHORIZATION},
    redirect::Policy,
};
use serde::{de::DeserializeOwned, Deserialize};
use std::{
    io::Read,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

mod gist;

pub(crate) const VERIFY_URL: &str = "https://github.com/login/device";
pub(crate) const FILE: &str = "sonexo-library-v1.json";
/// Playback and music-service preferences. A separate file keeps older
/// releases able to read and replace the music backup.
pub(crate) const SETTINGS: &str = "sonexo-settings-v1.json";
const AVATARS: &str = "https://avatars.githubusercontent.com/";
pub(crate) const MAX_BYTES: usize = 1_000_000;
const API: &str = "https://api.github.com";
const DEVICE: &str = "https://github.com/login/device/code";
const TOKEN: &str = "https://github.com/login/oauth/access_token";
const PAGE_LIMIT: usize = 2_000_000;
const MAX_PAGES: u64 = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Error {
    Cancelled,
    Expired,
    Auth,
    Conflict,
    TooLarge,
    Configuration,
    Denied,
    Repository,
    Limited,
    Network,
    Invalid,
    TooMany,
    /// The secret gist is sealed with a key this computer does not have.
    Locked,
}
impl Error {
    pub(crate) fn message(self, en: bool) -> &'static str {
        let (es, eng) = match self {
            Self::Cancelled => ("Acceso cancelado.", "Sign-in cancelled."),
            Self::Expired => ("El código caducó. Inicia sesión otra vez.", "The code expired. Sign in again."),
            Self::Auth => ("La sesión de GitHub ya no es válida. Inicia sesión otra vez.", "Your GitHub session is no longer valid. Sign in again."),
            Self::Conflict => ("GitHub no aceptó el cambio. Vuelve a leer la copia antes de guardar y revisa las reglas de la rama.", "GitHub rejected the change. Read the backup again before saving and check the branch rules."),
            Self::TooLarge => ("La copia supera el tamaño permitido.", "The backup exceeds the size limit."),
            Self::Configuration => ("Revisa el ID de cliente de la GitHub App y habilita el flujo de dispositivo.", "Check the GitHub App client ID and enable device flow."),
            Self::Denied => ("No se autorizó el acceso en GitHub.", "GitHub access was not authorized."),
            Self::Repository => ("Revisa que el repositorio siga siendo tuyo, privado y sin bifurcar, y que la GitHub App tenga acceso de lectura y escritura a su contenido.", "Check that the repository is still yours, private, not a fork, and that the GitHub App has read and write access to its contents."),
            Self::Limited => ("GitHub limitó las solicitudes. Inténtalo más tarde.", "GitHub limited requests. Try again later."),
            Self::Network => ("No se pudo confirmar la operación con GitHub. Comprueba la conexión y vuelve a consultar la copia.", "Could not confirm the operation with GitHub. Check your connection and read the backup again."),
            Self::Invalid => ("No se pudo verificar la respuesta de GitHub.", "Could not verify the GitHub response."),
            Self::TooMany => ("Demasiados resultados. Limita la instalación al repositorio de la copia.", "Too many results. Limit the installation to your backup repository."),
            Self::Locked => ("Escribe el código de vinculación de tu otro equipo para abrir tu biblioteca.", "Type the link code from your other computer to open your library."),
        };
        if en {
            eng
        } else {
            es
        }
    }
}

pub(crate) fn valid_client_id(id: &str) -> bool {
    // Public GitHub App client IDs, including the older Iv1. format.
    id.len() == 20
        && (id.starts_with("Iv1.") || id.starts_with("Iv23"))
        && id.as_bytes()[4..].iter().all(u8::is_ascii_alphanumeric)
}

fn decode<T: DeserializeOwned>(reader: impl Read, limit: usize) -> Result<T, Error> {
    let mut bytes = Vec::new();
    reader
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Error::Network)?;
    if bytes.len() > limit {
        return Err(Error::TooLarge);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::Invalid)
}

fn send(request: RequestBuilder) -> Result<Response, Error> {
    let response = request.send().map_err(|_| Error::Network)?;
    let status = response.status();
    let headers = response.headers();
    if status.as_u16() == 429
        || (status.as_u16() == 403
            && (headers.contains_key("retry-after")
                || headers
                    .get("x-ratelimit-remaining")
                    .is_some_and(|v| v == "0")))
    {
        return Err(Error::Limited);
    }
    if status.is_redirection() {
        return Err(Error::Repository);
    }
    if status.is_server_error() {
        return Err(Error::Network);
    }
    Ok(response)
}

// None of the credential-bearing types implements Debug or Serialize.
pub(crate) struct Device {
    pub(crate) user_code: String,
    pub(crate) expires_in: u64,
    client: Client,
    client_id: String,
    code: String,
    interval: u64,
    deadline: Instant,
}

#[derive(Deserialize)]
struct Challenge {
    user_code: String,
    device_code: String,
    verification_uri: String,
    expires_in: u64,
    interval: u64,
}
impl Challenge {
    fn valid(&self) -> bool {
        self.verification_uri == VERIFY_URL
            && self.user_code.len() == 9
            && self.user_code.bytes().enumerate().all(|(i, c)| {
                if i == 4 {
                    c == b'-'
                } else {
                    c.is_ascii_uppercase() || c.is_ascii_digit()
                }
            })
            && self.device_code.len() == 40
            && self.device_code.bytes().all(|b| b.is_ascii_alphanumeric())
            && (1..=900).contains(&self.expires_in)
            && (1..=self.expires_in).contains(&self.interval)
    }
}

fn http() -> Result<Client, Error> {
    Client::builder()
        .user_agent(concat!("Sonexo-Native/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| Error::Network)
}

pub(crate) fn begin(client_id: &str) -> Result<Device, Error> {
    if !valid_client_id(client_id) {
        return Err(Error::Configuration);
    }
    let client = http()?;
    let started = Instant::now();
    let reply = send(
        client
            .post(DEVICE)
            .header(ACCEPT, "application/json")
            .form(&[("client_id", client_id)]),
    )?;
    if !reply.status().is_success() {
        return Err(Error::Configuration);
    }
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Reply {
        Failure { error: String },
        Code(Challenge),
    }
    let challenge = match decode(reply, 16384)? {
        Reply::Failure { error } => return Err(oauth_error(&error)),
        Reply::Code(value) if value.valid() => value,
        _ => return Err(Error::Invalid),
    };
    Ok(Device {
        client,
        client_id: client_id.to_owned(),
        code: challenge.device_code,
        user_code: challenge.user_code,
        expires_in: challenge.expires_in,
        interval: challenge.interval,
        deadline: started + Duration::from_secs(challenge.expires_in),
    })
}

fn oauth_error(name: &str) -> Error {
    match name {
        "access_denied" => Error::Denied,
        "expired_token" | "incorrect_device_code" => Error::Expired,
        "incorrect_client_credentials"
        | "unsupported_grant_type"
        | "device_flow_disabled"
        | "invalid_client" => Error::Configuration,
        _ => Error::Auth,
    }
}

#[derive(Deserialize)]
struct Grant {
    error: Option<String>,
    interval: Option<u64>,
    token_type: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    refresh_token_expires_in: Option<u64>,
}
impl Grant {
    fn credentials(self) -> Result<Credentials, Error> {
        if let Some(name) = self.error.as_deref() {
            return Err(oauth_error(name));
        }
        if !self
            .token_type
            .is_some_and(|kind| kind.eq_ignore_ascii_case("bearer"))
        {
            return Err(Error::Invalid);
        }
        let at = keychain::now();
        let credentials = Credentials {
            access: self.access_token.ok_or(Error::Invalid)?,
            refresh: self.refresh_token,
            expires: self.expires_in.map(|s| at.saturating_add(s)),
            refresh_expires: self.refresh_token_expires_in.map(|s| at.saturating_add(s)),
        };
        if !credentials.valid() {
            return Err(Error::Invalid);
        }
        Ok(credentials)
    }

    fn poll(self, interval: &mut u64) -> Result<Option<Credentials>, Error> {
        match self.error.as_deref() {
            Some("authorization_pending") => return Ok(None),
            Some("slow_down") => {
                *interval = self
                    .interval
                    .unwrap_or(0)
                    .max(interval.saturating_add(5))
                    .min(900);
                return Ok(None);
            }
            Some(name) => return Err(oauth_error(name)),
            None => (),
        }
        self.credentials().map(Some)
    }
}

fn bearer(credentials: &Credentials) -> Result<HeaderValue, Error> {
    let mut header = HeaderValue::from_str(&format!("Bearer {}", credentials.access))
        .map_err(|_| Error::Invalid)?;
    header.set_sensitive(true);
    Ok(header)
}
fn active(stop: &AtomicBool) -> Result<(), Error> {
    if stop.load(Ordering::Relaxed) {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}
impl Device {
    pub(crate) fn finish(mut self, stop: &AtomicBool) -> Result<Session, Error> {
        loop {
            let next = Instant::now() + Duration::from_secs(self.interval);
            loop {
                active(stop)?;
                if Instant::now() >= self.deadline {
                    return Err(Error::Expired);
                }
                let delay = next.saturating_duration_since(Instant::now());
                if delay.is_zero() {
                    break;
                }
                thread::sleep(delay.min(Duration::from_millis(150)));
            }
            let reply = send(
                self.client
                    .post(TOKEN)
                    .header(ACCEPT, "application/json")
                    .form(&[
                        ("client_id", self.client_id.as_str()),
                        ("device_code", self.code.as_str()),
                        ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                    ]),
            )?;
            active(stop)?;
            if !reply.status().is_success() {
                return Err(Error::Auth);
            }
            let grant: Grant = decode(reply, 16384)?;
            if let Some(credentials) = grant.poll(&mut self.interval)? {
                return Session::discover(
                    Api {
                        client: self.client,
                        client_id: self.client_id,
                        state: Arc::new(Mutex::new(Tokens {
                            credentials,
                            slot: None,
                        })),
                    },
                    stop,
                );
            }
        }
    }
}

struct Tokens {
    credentials: Credentials,
    /// Keychain slot that receives renewed credentials, once remembered.
    slot: Option<String>,
}

#[derive(Clone)]
struct Api {
    client: Client,
    client_id: String,
    state: Arc<Mutex<Tokens>>,
}
impl Api {
    /// Exchange the single-use refresh token. GitHub rotates both tokens, so
    /// the new pair must reach the keychain before the next request.
    fn renew(&self, tokens: &mut Tokens) -> Result<(), Error> {
        let at = keychain::now();
        let refresh = match &tokens.credentials.refresh {
            Some(r) if tokens.credentials.renewable(at) => r.clone(),
            _ => return Err(Error::Auth),
        };
        let reply = send(
            self.client
                .post(TOKEN)
                .header(ACCEPT, "application/json")
                .form(&[
                    ("client_id", self.client_id.as_str()),
                    ("grant_type", "refresh_token"),
                    ("refresh_token", refresh.as_str()),
                ]),
        )?;
        if !reply.status().is_success() {
            return Err(Error::Auth);
        }
        let grant: Grant = decode(reply, 16384)?;
        let credentials = grant.credentials().map_err(|e| match e {
            Error::Invalid => Error::Invalid,
            _ => Error::Auth,
        })?;
        if let Some(slot) = &tokens.slot {
            // Losing the rotated pair would sign the user out next time.
            // A keychain failure keeps the session for this run only.
            let _ = keychain::save(slot, &credentials);
        }
        tokens.credentials = credentials;
        Ok(())
    }

    fn header(&self, force: bool) -> Result<HeaderValue, Error> {
        let mut tokens = self.state.lock().map_err(|_| Error::Invalid)?;
        if force || tokens.credentials.stale(keychain::now()) {
            self.renew(&mut tokens)?;
        }
        bearer(&tokens.credentials)
    }

    fn request(&self, request: RequestBuilder) -> Result<Response, Error> {
        let retry = request.try_clone();
        let reply = self.attempt(request, false)?;
        // An access token can be revoked or expire early. Renew once.
        if reply.status().as_u16() == 401 {
            if let Some(again) = retry {
                return self.check(self.attempt(again, true)?);
            }
        }
        self.check(reply)
    }

    fn attempt(&self, request: RequestBuilder, force: bool) -> Result<Response, Error> {
        send(
            request
                .header(ACCEPT, "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2026-03-10")
                .header(AUTHORIZATION, self.header(force)?),
        )
    }

    fn check(&self, reply: Response) -> Result<Response, Error> {
        match reply.status().as_u16() {
            200 | 201 | 204 | 404 => Ok(reply),
            401 => Err(Error::Auth),
            403 => Err(Error::Repository),
            409 | 422 => Err(Error::Conflict),
            413 => Err(Error::TooLarge),
            _ => Err(Error::Invalid),
        }
    }
    fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, Error> {
        let response = self.request(self.client.get(format!("{API}{path}")))?;
        if response.status().as_u16() != 200 {
            return Err(Error::Repository);
        }
        decode(response, PAGE_LIMIT)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, Deserialize)]
pub(crate) struct Repo {
    pub(crate) full_name: String,
    pub(crate) id: u64,
    /// A secret gist instead of a repository, found or created on sign-in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) gist: Option<String>,
}

#[derive(Deserialize)]
struct Account {
    id: u64,
    login: String,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    avatar_url: Option<String>,
    #[serde(default)]
    name: Option<String>,
}

#[derive(Deserialize)]
struct Permissions {
    contents: Option<String>,
}
#[derive(Deserialize)]
struct Installation {
    id: u64,
    account: Option<Account>,
    permissions: Permissions,
    suspended_at: Option<String>,
}
#[derive(Deserialize)]
struct Installations {
    total_count: u64,
    installations: Vec<Installation>,
}
#[derive(Deserialize)]
struct Repositories {
    total_count: u64,
    repositories: Vec<Metadata>,
}

#[derive(Deserialize)]
struct Metadata {
    id: u64,
    owner: Account,
    full_name: String,
    private: bool,
    visibility: String,
    fork: bool,
    archived: bool,
    disabled: bool,
}

impl Metadata {
    fn eligible(self, user_id: u64, login: &str) -> Option<Repo> {
        if self.id == 0
            || self.owner.id != user_id
            || self.owner.kind != "User"
            || self.owner.login != login
            || !self.private
            || self.visibility != "private"
            || self.fork
            || self.archived
            || self.disabled
        {
            return None;
        }
        let (owner, repo) = self.full_name.split_once('/')?;
        if owner != login
            || repo.is_empty()
            || repo.len() > 100
            || matches!(repo, "." | "..")
            || !repo
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        {
            return None;
        }
        Some(Repo {
            full_name: self.full_name,
            id: self.id,
            gist: None,
        })
    }
}

#[derive(Clone)]
pub(crate) struct Session {
    pub(crate) id: u64,
    pub(crate) login: String,
    pub(crate) name: Option<String>,
    pub(crate) avatar: Option<String>,
    pub(crate) repos: Vec<Repo>,
    /// Seals the secret gist. Loaded from the keychain or a link code.
    pub(crate) key: Option<super::sealed::Key>,
    api: Api,
}

/// Only GitHub's avatar host, over HTTPS, with no credentials or port.
fn avatar_url(raw: Option<String>) -> Option<String> {
    let raw = raw?;
    let url = url::Url::parse(&raw).ok()?;
    (raw.starts_with(AVATARS)
        && url.scheme() == "https"
        && url.host_str() == Some("avatars.githubusercontent.com")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && raw.len() <= 300)
        .then_some(raw)
}

fn display_name(raw: Option<String>) -> Option<String> {
    let name = raw?.trim().to_owned();
    (!name.is_empty() && name.chars().count() <= 80 && !name.chars().any(char::is_control))
        .then_some(name)
}

/// Rebuild a remembered session from the keychain without a new sign-in.
pub(crate) fn resume(
    client_id: &str,
    credentials: Credentials,
    slot: String,
    stop: &AtomicBool,
) -> Result<Session, Error> {
    if !valid_client_id(client_id) {
        return Err(Error::Configuration);
    }
    if !credentials.valid() || !keychain::valid_slot(&slot) {
        return Err(Error::Auth);
    }
    Session::discover(
        Api {
            client: http()?,
            client_id: client_id.to_owned(),
            state: Arc::new(Mutex::new(Tokens {
                credentials,
                slot: Some(slot),
            })),
        },
        stop,
    )
}

pub(crate) struct Remote {
    pub(crate) bytes: Vec<u8>,
    pub(crate) sha: String,
}

impl Session {
    fn discover(api: Api, stop: &AtomicBool) -> Result<Self, Error> {
        let mut session = Self::discover_repos(api, stop)?;
        // The secret gist needs no installation, only the Gists permission
        // granted at sign-in. Without it, repositories still work.
        match session.find_gist(stop) {
            Err(e @ (Error::Cancelled | Error::Auth | Error::Expired)) => Err(e),
            _ => Ok(session),
        }
    }

    fn discover_repos(api: Api, stop: &AtomicBool) -> Result<Self, Error> {
        active(stop)?;
        let user: Account = api.get("/user")?;
        if user.kind != "User"
            || user.id == 0
            || user.login.is_empty()
            || user.login.len() > 100
            || !user
                .login
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
        {
            return Err(Error::Invalid);
        }
        let mut session = Self {
            id: user.id,
            login: user.login,
            name: display_name(user.name),
            avatar: avatar_url(user.avatar_url),
            repos: Vec::new(),
            key: None,
            api,
        };
        // Only the authenticated user's personal installation. GitHub also
        // includes organizations the user can access in the same listing.
        for page in 1..=MAX_PAGES {
            active(stop)?;
            let list: Installations = session
                .api
                .get(&format!("/user/installations?per_page=100&page={page}"))?;
            if let Some(install) = list.installations.into_iter().find(|i| {
                i.suspended_at.is_none()
                    && i.account.as_ref().is_some_and(|a| {
                        a.id == session.id && a.kind == "User" && a.login == session.login
                    })
            }) {
                if install.id == 0 || install.permissions.contents.as_deref() != Some("write") {
                    return Err(Error::Repository);
                }
                session.list(install.id, stop)?;
                active(stop)?;
                return Ok(session);
            }
            if page * 100 >= list.total_count {
                active(stop)?;
                return Ok(session);
            }
        }
        Err(Error::TooMany)
    }

    fn list(&mut self, installation: u64, stop: &AtomicBool) -> Result<(), Error> {
        for page in 1..=MAX_PAGES {
            active(stop)?;
            let list: Repositories = self.api.get(&format!(
                "/user/installations/{installation}/repositories?per_page=100&page={page}"
            ))?;
            self.repos.extend(
                list.repositories
                    .into_iter()
                    .filter_map(|r| r.eligible(self.id, &self.login)),
            );
            if page * 100 >= list.total_count {
                self.repos.sort_by(|a, b| a.full_name.cmp(&b.full_name));
                self.repos.dedup_by_key(|r| r.id);
                return Ok(());
            }
        }
        Err(Error::TooMany)
    }

    /// Start saving renewed credentials to this keychain slot, and return
    /// the current pair so the caller can store it right away.
    pub(crate) fn remember(&self, slot: &str) -> Option<Credentials> {
        let mut tokens = self.api.state.lock().ok()?;
        tokens.slot = Some(slot.to_owned());
        Some(tokens.credentials.clone())
    }

    /// Download the small avatar shown in My profile. PNG or JPEG only.
    pub(crate) fn avatar_bytes(&self) -> Option<Vec<u8>> {
        let mut url = url::Url::parse(self.avatar.as_deref()?).ok()?;
        url.query_pairs_mut().append_pair("s", "96");
        let reply = self.api.client.get(url).send().ok()?;
        if reply.status().as_u16() != 200 {
            return None;
        }
        let mut bytes = Vec::new();
        reply.take(256 * 1024 + 1).read_to_end(&mut bytes).ok()?;
        (bytes.len() <= 256 * 1024
            && (bytes.starts_with(b"\x89PNG") || bytes.starts_with(&[0xff, 0xd8, 0xff])))
        .then_some(bytes)
    }

    fn file_location(&self, repo: &Repo, file: &'static str) -> Result<String, Error> {
        if !matches!(file, FILE | SETTINGS) {
            return Err(Error::Invalid);
        }
        // Never trust an earlier listing for current visibility, ownership or
        // identity. A repository can be transferred, renamed or made public.
        if !self.repos.contains(repo) {
            return Err(Error::Repository);
        }
        let path = format!("/repos/{}", repo.full_name);
        let current: Metadata = self.api.get(&path)?;
        if current.eligible(self.id, &self.login).as_ref() != Some(repo) {
            return Err(Error::Repository);
        }
        Ok(format!("{API}{path}/contents/{file}"))
    }

    pub(crate) fn load(&self, repo: &Repo) -> Result<Option<Remote>, Error> {
        self.load_file(repo, FILE)
    }

    pub(crate) fn load_file(
        &self,
        repo: &Repo,
        name: &'static str,
    ) -> Result<Option<Remote>, Error> {
        if repo.is_gist() {
            return self.load_gist(repo, name);
        }
        let url = self.file_location(repo, name)?;
        let response = self.api.request(self.api.client.get(url))?;
        if response.status().as_u16() == 404 {
            return Ok(None);
        }
        let file: File = decode(response, PAGE_LIMIT)?;
        file.remote(name).map(Some)
    }

    /// Remove one of Sonexo's files at the observed revision. Git history
    /// keeps earlier commits; deleting the repository is left to the user.
    pub(crate) fn delete_file(
        &self,
        repo: &Repo,
        name: &'static str,
        sha: &str,
        stop: &AtomicBool,
    ) -> Result<(), Error> {
        active(stop)?;
        if !valid_sha(sha) {
            return Err(Error::Invalid);
        }
        if repo.is_gist() {
            return self.delete_gist(repo, name, sha, stop);
        }
        let url = self.file_location(repo, name)?;
        let body = serde_json::json!({"message":"Remove Sonexo Native data", "sha":sha});
        let request = self.api.client.delete(url).json(&body);
        active(stop)?;
        let response = self.api.request(request)?;
        if response.status().as_u16() == 404 {
            return Err(Error::Conflict);
        }
        Ok(())
    }

    pub(crate) fn save(
        &self,
        repo: &Repo,
        bytes: &[u8],
        expected_sha: Option<&str>,
        stop: &AtomicBool,
    ) -> Result<String, Error> {
        self.save_file(repo, FILE, bytes, expected_sha, stop)
    }

    pub(crate) fn save_file(
        &self,
        repo: &Repo,
        name: &'static str,
        bytes: &[u8],
        expected_sha: Option<&str>,
        stop: &AtomicBool,
    ) -> Result<String, Error> {
        if repo.is_gist() {
            return self.save_gist(repo, name, bytes, expected_sha, stop);
        }
        active(stop)?;
        let data = write_body(bytes, expected_sha)?;
        let url = self.file_location(repo, name)?;
        let request = self.api.client.put(url).json(&data);
        // Cancellation cannot roll back a commit once the PUT is in flight.
        active(stop)?;
        let response = self.api.request(request)?;
        if response.status().as_u16() == 404 {
            return Err(Error::Repository);
        }
        #[derive(Deserialize)]
        struct Saved {
            content: Identity,
        }
        let saved: Saved = decode(response, 128 * 1024)?;
        saved.content.verify(name)?;
        Ok(saved.content.sha)
    }
}

fn valid_sha(sha: &str) -> bool {
    sha.len() == 40 && sha.bytes().all(|b| b.is_ascii_hexdigit())
}
fn write_body(bytes: &[u8], expected_sha: Option<&str>) -> Result<serde_json::Value, Error> {
    if bytes.len() > MAX_BYTES {
        return Err(Error::TooLarge);
    }
    if bytes.is_empty() {
        return Err(Error::Invalid);
    }
    let mut body = serde_json::json!({"message":"Back up Sonexo Native library", "content":STANDARD.encode(bytes)});
    // Omit sha for create-only. GitHub requires the last observed blob SHA
    // for updates. Never fetch a newer SHA and silently retry a rejected PUT.
    if let Some(sha) = expected_sha {
        if !valid_sha(sha) {
            return Err(Error::Invalid);
        }
        body["sha"] = sha.into();
    }
    Ok(body)
}

#[derive(Deserialize)]
struct Identity {
    path: String,
    #[serde(rename = "type")]
    kind: String,
    sha: String,
    submodule_git_url: Option<String>,
    target: Option<String>,
}
impl Identity {
    fn verify(&self, name: &str) -> Result<(), Error> {
        if self.path != name
            || self.kind != "file"
            || !valid_sha(&self.sha)
            || self.submodule_git_url.is_some()
            || self.target.is_some()
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}

#[derive(Deserialize)]
struct File {
    #[serde(flatten)]
    identity: Identity,
    size: usize,
    encoding: String,
    content: String,
}
impl File {
    fn remote(self, name: &str) -> Result<Remote, Error> {
        self.identity.verify(name)?;
        if self.size > MAX_BYTES {
            return Err(Error::TooLarge);
        }
        if self.encoding != "base64" || self.size == 0 {
            return Err(Error::Invalid);
        }
        let mut content = self.content;
        content.retain(|c| c != '\n' && c != '\r');
        let bytes = STANDARD.decode(content).map_err(|_| Error::Invalid)?;
        if bytes.len() != self.size {
            return Err(Error::Invalid);
        }
        Ok(Remote {
            bytes,
            sha: self.identity.sha,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    const SHA: &str = "1234567890abcd1234567890abcd1234567890ab";

    #[test]
    fn accepts_app_ids_and_only_the_github_device_page() {
        assert!(valid_client_id("Iv1.0123456789abcdef"));
        assert!(valid_client_id("Iv23AaBbCcDd12345678"));
        for id in ["Ov23AaBbCcDd12345678", "Iv23AaBbCcDd1234&xyz", "12345", ""] {
            assert!(!valid_client_id(id));
        }
        let mut challenge = Challenge {
            user_code: "ABCD-1234".into(),
            device_code: "a".repeat(40),
            interval: 5,
            expires_in: 900,
            verification_uri: VERIFY_URL.into(),
        };
        assert!(challenge.valid());
        challenge.verification_uri.push_str("?next=outside");
        assert!(!challenge.valid());
        challenge.verification_uri = VERIFY_URL.to_owned();
        challenge.user_code = "abcd-1234\n".into();
        assert!(!challenge.valid());
        challenge.user_code = "ABCD-1234".into();
        challenge.interval = 0;
        assert!(!challenge.valid());
    }

    #[test]
    fn honours_backoff_and_closes_on_denial_expiry_or_cancellation() {
        let mut delay = 5;
        let poll = |v: Value, interval: &mut u64| {
            serde_json::from_value::<Grant>(v).unwrap().poll(interval)
        };
        assert!(poll(json!({"error":"authorization_pending"}), &mut delay)
            .unwrap()
            .is_none());
        assert_eq!(delay, 5);
        assert!(poll(json!({"error":"slow_down","interval":13}), &mut delay)
            .unwrap()
            .is_none());
        assert_eq!(delay, 13);
        assert!(poll(json!({"error":"slow_down"}), &mut delay)
            .unwrap()
            .is_none());
        assert_eq!(delay, 18);
        for (name, problem) in [
            ("expired_token", Error::Expired),
            ("access_denied", Error::Denied),
            ("device_flow_disabled", Error::Configuration),
        ] {
            assert_eq!(
                poll(
                    json!({"error":name,"error_description":"hidden"}),
                    &mut delay
                )
                .err()
                .unwrap(),
                problem
            );
            assert!(!problem.message(false).contains("hidden"));
            assert!(!problem.message(true).contains("hidden"));
        }
        assert_eq!(active(&AtomicBool::new(true)), Err(Error::Cancelled));
    }

    #[test]
    fn accepts_only_user_grants_and_marks_them_sensitive() {
        let grant = |kind: &str, prefix: &str| Grant {
            error: None,
            interval: None,
            token_type: Some(kind.into()),
            access_token: Some(format!("{prefix}{}", "x".repeat(36))),
            refresh_token: Some(format!("ghr_{}", "y".repeat(76))),
            expires_in: Some(28_800),
            refresh_token_expires_in: Some(15_811_200),
        };
        let mut delay = 5;
        let credentials = grant("bearer", "ghu_").poll(&mut delay).unwrap().unwrap();
        assert!(bearer(&credentials).unwrap().is_sensitive());
        let at = keychain::now();
        assert!(credentials.expires.is_some_and(|e| e >= at + 28_700));
        assert!(credentials.renewable(at));
        assert!(grant("bearer", "gho_").poll(&mut delay).is_err());
        assert!(grant("other", "ghu_").poll(&mut delay).is_err());
        let mut odd = grant("bearer", "ghu_");
        odd.refresh_token = Some("not-a-refresh-token".into());
        assert!(odd.poll(&mut delay).is_err());
        // Non-expiring tokens from apps without expiry stay valid.
        let mut fixed = grant("bearer", "ghu_");
        fixed.refresh_token = None;
        fixed.expires_in = None;
        let fixed = fixed.poll(&mut delay).unwrap().unwrap();
        assert!(!fixed.stale(u64::MAX - 1) && !fixed.renewable(at));
    }

    #[test]
    fn only_github_avatars_and_plain_names_are_kept() {
        assert_eq!(
            avatar_url(Some("https://avatars.githubusercontent.com/u/1?v=4".into())).as_deref(),
            Some("https://avatars.githubusercontent.com/u/1?v=4")
        );
        for bad in [
            "http://avatars.githubusercontent.com/u/1?v=4",
            "https://avatars.githubusercontent.com.evil.example/u/1",
            "https://avatars.githubusercontent.com:444/u/1",
            "https://user@avatars.githubusercontent.com/u/1",
            "https://example.com/u/1",
        ] {
            assert!(avatar_url(Some(bad.into())).is_none(), "{bad}");
        }
        assert_eq!(display_name(Some(" Ana ".into())).as_deref(), Some("Ana"));
        assert!(display_name(Some("a\nb".into())).is_none());
        assert!(display_name(Some(" ".into())).is_none());
    }

    #[test]
    fn only_sonexo_files_are_addressed() {
        let fixture = json!({"path":SETTINGS,"type":"file","sha":SHA,"size":2,"encoding":"base64","content":"e30="});
        let file = serde_json::from_value::<File>(fixture).unwrap();
        assert!(file.remote(SETTINGS).is_ok());
        let fixture = json!({"path":SETTINGS,"type":"file","sha":SHA,"size":2,"encoding":"base64","content":"e30="});
        assert!(serde_json::from_value::<File>(fixture)
            .unwrap()
            .remote(FILE)
            .is_err());
    }

    #[test]
    fn filters_private_personal_non_forks_and_revalidates_identity() {
        let metadata = json!({"id":42,"full_name":"user/Sonexo-v1.0","owner":{"id":1,"login":"user","type":"User"},
            "private":true,"visibility":"private","fork":false,"archived":false,"disabled":false});
        let select = |data: Value| {
            serde_json::from_value::<Metadata>(data)
                .unwrap()
                .eligible(1, "user")
        };
        let selected = select(metadata.clone()).unwrap();
        for (key, changed) in [
            ("/private", json!(false)),
            ("/visibility", json!("public")),
            ("/visibility", json!("internal")),
            ("/fork", json!(true)),
            ("/archived", json!(true)),
            ("/disabled", json!(true)),
            ("/owner/id", json!(2)),
            ("/owner/type", json!("Organization")),
            ("/owner/login", json!("other")),
            ("/full_name", json!("other/Sonexo-v1.0")),
            ("/full_name", json!("user/../secret")),
            ("/full_name", json!("user/..")),
            ("/full_name", json!("user/test?ref=other")),
        ] {
            let mut item = metadata.clone();
            *item.pointer_mut(key).unwrap() = changed;
            assert!(select(item).is_none(), "{key}");
        }
        let mut replaced = metadata;
        replaced["id"] = json!(43);
        assert_ne!(select(replaced).unwrap(), selected);
    }

    #[test]
    fn sends_exact_reviewed_revision_or_create_only() {
        let create = write_body(b"{}", None).unwrap();
        assert!(create.get("sha").is_none());
        assert_eq!(
            STANDARD
                .decode(create["content"].as_str().unwrap())
                .unwrap(),
            b"{}"
        );
        let update = write_body(b"{}", Some(SHA)).unwrap();
        assert_eq!(update["sha"], SHA);
        assert_eq!(write_body(b"{}", Some("bad")), Err(Error::Invalid));
        assert_eq!(
            write_body(&vec![0; MAX_BYTES + 1], None),
            Err(Error::TooLarge)
        );
    }

    #[test]
    fn accepts_wrapped_base64_and_rejects_unexpected_files_and_oversized_bodies() {
        let fixture = json!({"path":FILE,"type":"file","sha":SHA,"size":2,"encoding":"base64","content":"e3\r\n0=\n"});
        let parse = |data: Value| serde_json::from_value::<File>(data).unwrap().remote(FILE);
        let result = parse(fixture.clone()).unwrap();
        assert_eq!(result.bytes, b"{}");
        assert_eq!(result.sha, SHA);
        for (field, value) in [
            ("type", json!("symlink")),
            ("path", json!("other.json")),
            ("sha", json!("bad")),
            ("target", json!("other")),
            ("submodule_git_url", json!("other")),
            ("content", json!("!!!")),
            ("size", json!(1)),
            ("size", json!(MAX_BYTES + 1)),
            ("encoding", json!("none")),
        ] {
            let mut item = fixture.clone();
            item[field] = value;
            assert!(parse(item).is_err(), "{field}");
        }
        assert_eq!(decode::<Value>(&b"{} "[..], 2), Err(Error::TooLarge));
    }
}
