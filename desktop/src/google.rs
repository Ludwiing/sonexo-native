//! The user associates a Google identity with one local library. The stored
//! label is never used to grant access to Google, YouTube or Sonexo servers.
use crate::{
    browser,
    connect::oauth::{challenge, random},
    ui::{self, action, muted},
    web_link::{self, Error},
    Sonexo,
};
use eframe::egui;
use egui_phosphor::regular as ic;
use reqwest::{
    blocking::{Client, RequestBuilder},
    redirect::Policy,
    Url,
};
use serde::{Deserialize, Serialize};
use std::{
    io::Read,
    net::TcpListener,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
    time::Duration,
};

const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const USER: &str = "https://openidconnect.googleapis.com/v1/userinfo";
const CLIENTS: &str = "https://console.cloud.google.com/auth/clients";
const LIMIT: u64 = 65536;

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Account {
    subject_hash: String,
    name: String,
    email: String,
}

// Never derive Serialize or Debug for app credentials or login responses.
// All endpoints are fixed regardless of the contents of the selected file.
#[derive(Deserialize)]
struct Desktop {
    client_id: String,
    client_secret: Option<String>,
}

impl Desktop {
    fn configured() -> Option<Self> {
        // A publisher can distribute the public desktop ID on every platform.
        // Never attach a secret from another OAuth client to that ID.
        if let Ok(id) = std::env::var("SONEXO_YOUTUBE_CLIENT_ID") {
            if !id.trim().is_empty() {
                return Some(Self {
                    client_id: id.trim().to_owned(),
                    client_secret: std::env::var("SONEXO_YOUTUBE_CLIENT_SECRET")
                        .ok()
                        .filter(|s| !s.is_empty()),
                });
            }
        }
        Self::bundled(option_env!("SONEXO_GOOGLE_DESKTOP_CLIENT_ID"))
    }

    fn bundled(id: Option<&str>) -> Option<Self> {
        Self {
            client_id: id?.trim().to_owned(),
            client_secret: None,
        }
        .valid()
        .ok()
    }

    fn valid(self) -> Result<Self, Error> {
        let id = self
            .client_id
            .strip_suffix(".apps.googleusercontent.com")
            .unwrap_or_default();
        if id.is_empty()
            || id.len() > 256
            || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            || self.client_secret.as_ref().is_some_and(|s| {
                s.is_empty() || s.len() > 1024 || !s.bytes().all(|b| b.is_ascii_graphic())
            })
        {
            return Err(Error::Unsupported);
        }
        Ok(self)
    }

    fn from_json(reader: impl Read) -> Result<Self, Error> {
        #[derive(Deserialize)]
        struct Config {
            installed: Desktop,
        }
        let mut bytes = Vec::new();
        reader
            .take(LIMIT + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| Error::Unsupported)?;
        if bytes.len() as u64 > LIMIT {
            return Err(Error::Unsupported);
        }
        serde_json::from_slice::<Config>(&bytes)
            .map_err(|_| Error::Unsupported)?
            .installed
            .valid()
    }
}

fn callback(line: &str, state: &str) -> Option<Result<String, Error>> {
    let query = line.strip_prefix("GET /?")?.strip_suffix(" HTTP/1.1\r\n")?;
    let mut seen = false;
    let mut answer = None;
    for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
        match key.as_ref() {
            "state" if !seen && value == state => seen = true,
            "code"
                if answer.is_none()
                    && !value.is_empty()
                    && value.len() <= 4096
                    && value.bytes().all(|c| c.is_ascii_graphic()) =>
            {
                answer = Some(Ok(value.into_owned()))
            }
            "error" if answer.is_none() => {
                answer = Some(Err(if value == "access_denied" {
                    Error::Cancelled
                } else {
                    Error::Rejected
                }))
            }
            "state" | "code" | "error" => return None,
            // Google can add scope, authuser, prompt, hd and other metadata.
            _ => {}
        }
    }
    answer.filter(|_| seen)
}

fn response<T: serde::de::DeserializeOwned>(request: RequestBuilder) -> Result<T, Error> {
    let reply = request.send().map_err(|_| Error::Network)?;
    match reply.status().as_u16() {
        200 => {}
        429 => return Err(Error::Limited),
        400 | 401 | 403 => return Err(Error::Rejected),
        _ => return Err(Error::Network),
    }
    let mut bytes = Vec::new();
    reply
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Error::Network)?;
    if bytes.len() as u64 > LIMIT {
        return Err(Error::Invalid);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::Invalid)
}

#[derive(Deserialize)]
struct Identity {
    sub: String,
    #[serde(default)]
    name: String,
    email: String,
    email_verified: bool,
}

impl Identity {
    fn account(self) -> Result<Account, Error> {
        if !self.email_verified
            || self.sub.is_empty()
            || self.sub.len() > 255
            || !self.sub.bytes().all(|b| b.is_ascii_graphic())
            || self.email.len() > 320
            || !self.email.contains('@')
            || self
                .email
                .chars()
                .any(|c| c.is_control() || c.is_whitespace())
        {
            return Err(Error::Invalid);
        }
        Ok(Account {
            subject_hash: challenge(&self.sub),
            email: self.email,
            name: self
                .name
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(120)
                .collect(),
        })
    }
}

fn authorize(
    client_id: &str,
    stop: &AtomicBool,
    open: impl FnOnce(&str) -> Result<(), String>,
) -> Result<(String, String, String), Error> {
    if stop.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| Error::Local)?;
    listener.set_nonblocking(true).map_err(|_| Error::Local)?;
    let redirect = format!(
        "http://{}/",
        listener.local_addr().map_err(|_| Error::Local)?
    );
    let state = random().map_err(|_| Error::Local)?;
    let verifier = random().map_err(|_| Error::Local)?;
    let mut url = Url::parse(AUTH).map_err(|_| Error::Invalid)?;
    url.query_pairs_mut().extend_pairs(&[
        ("client_id", client_id),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("scope", "openid email profile"),
        ("prompt", "select_account"),
        ("access_type", "online"),
        ("state", &state),
        ("code_challenge", &challenge(&verifier)),
        ("code_challenge_method", "S256"),
    ]);
    open(url.as_str()).map_err(|_| Error::Browser)?;
    let code = web_link::receive(listener, stop, |line| callback(line, &state))?;
    Ok((code, verifier, redirect))
}

fn login(desktop: Desktop, stop: &AtomicBool) -> Result<Account, Error> {
    #[derive(Deserialize)]
    struct Token {
        token_type: String,
        access_token: String,
    }
    let (code, verifier, redirect) = authorize(&desktop.client_id, stop, browser::open_account)?;
    if stop.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    let client = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| Error::Network)?;
    let mut params = vec![
        ("client_id", desktop.client_id.as_str()),
        ("code", &code),
        ("code_verifier", &verifier),
        ("redirect_uri", &redirect),
        ("grant_type", "authorization_code"),
    ];
    if let Some(s) = desktop.client_secret.as_deref() {
        params.push(("client_secret", s));
    }
    let grant: Token = response(client.post(TOKEN).form(&params))?;
    if !grant.token_type.eq_ignore_ascii_case("Bearer") || grant.access_token.is_empty() {
        return Err(Error::Invalid);
    }
    if stop.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    // Trust only UserInfo over authenticated HTTPS, never fields copied
    // from a callback, client file or unverified ID token.
    response::<Identity>(client.get(USER).bearer_auth(&grant.access_token))?.account()
}

struct Job {
    stop: Arc<AtomicBool>,
    result: mpsc::Receiver<Result<Account, Error>>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

#[derive(Default)]
pub(crate) struct Link {
    job: Option<Job>,
    error: Option<Error>,
}

impl Link {
    pub(crate) fn cancel(&mut self) {
        *self = Self::default();
    }

    fn start(&mut self, desktop: Option<Desktop>, en: bool) {
        self.cancel();
        let desktop = if let Some(config) = desktop {
            config.valid()
        } else {
            let Some(path) = rfd::FileDialog::new()
                .set_title(if en {
                    "Google · Desktop OAuth client"
                } else {
                    "Google · Cliente OAuth de escritorio"
                })
                .add_filter("JSON", &["json"])
                .pick_file()
            else {
                return;
            };
            std::fs::File::open(path)
                .map_err(|_| Error::Unsupported)
                .and_then(Desktop::from_json)
        };
        let Ok(desktop) = desktop else {
            self.error = Some(Error::Unsupported);
            return;
        };
        let (tx, result) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        self.job = Some(Job {
            stop: stop.clone(),
            result,
        });
        thread::spawn(move || {
            let _ = tx.send(login(desktop, &stop));
        });
    }

    fn poll(&mut self) -> Option<Account> {
        let result = match self.job.as_ref()?.result.try_recv() {
            Ok(result) => result,
            Err(mpsc::TryRecvError::Empty) => return None,
            Err(mpsc::TryRecvError::Disconnected) => Err(Error::Local),
        };
        self.job = None;
        match result {
            Ok(account) => Some(account),
            Err(e) => {
                self.error = Some(e);
                None
            }
        }
    }
}

fn reason(error: Error, en: bool) -> &'static str {
    let label = match error {
        Error::Unsupported => (
            "Elige el JSON de un cliente OAuth de escritorio de Google Cloud.",
            "Select the JSON for a Google Cloud desktop OAuth client.",
        ),
        Error::Cancelled => ("Se canceló el acceso.", "Sign-in was cancelled."),
        Error::Rejected => (
            "Google rechazó el acceso. Revisa el cliente y la cuenta autorizada.",
            "Google declined sign-in. Check the client and allowed account.",
        ),
        Error::Browser => (
            "No se pudo abrir el navegador.",
            "Could not open the browser.",
        ),
        Error::Timeout => (
            "Se agotó el tiempo. Vuelve a iniciar sesión.",
            "Sign-in timed out. Please try again.",
        ),
        Error::Local => (
            "No se pudo iniciar la conexión local.",
            "Could not start the local connection.",
        ),
        Error::Network | Error::Limited => (
            "No se pudo conectar con Google. Inténtalo más tarde.",
            "Could not reach Google. Please try again later.",
        ),
        _ => (
            "Google no devolvió un perfil con correo verificado.",
            "Google did not return a profile with a verified email.",
        ),
    };
    if en {
        label.1
    } else {
        label.0
    }
}

impl Sonexo {
    pub(crate) fn google_panel(&mut self, ui: &mut egui::Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        let allowed = !self.db.p.offline && !self.protect;
        if !allowed {
            self.google.cancel();
        }
        if let Some(account) = self.google.poll() {
            self.db.p.google_account = Some(account);
            self.dirty = true;
        }
        ui.strong(tr("Cuenta de Google", "Google account"));
        if let Some(account) = &self.db.p.google_account {
            if !account.name.is_empty() {
                ui.label(ui::short(&account.name, 56));
            }
            ui.label(&account.email);
            ui.add_enabled_ui(!self.protect, |ui| {
                if action(ui, ic::X, tr("Desvincular", "Unlink"), false) {
                    self.db.p.google_account = None;
                    self.dirty = true;
                }
            });
        } else if self.google.job.is_some() {
            ui.horizontal_wrapped(|ui| {
                ui.spinner();
                ui.label(tr(
                    "Confirma tu cuenta en el navegador.",
                    "Confirm your account in the browser.",
                ));
                if action(ui, ic::X, tr("Cancelar", "Cancel"), false) {
                    self.google.cancel();
                }
            });
            ui.ctx().request_repaint_after(Duration::from_millis(100));
        } else {
            let config = Desktop::configured();
            if let Some(e) = self.google.error {
                ui.colored_label(ui::GOLD, reason(e, en));
            }
            if config.is_none() && allowed {
                muted(ui, tr("Selecciona el archivo JSON de tu cliente OAuth de escritorio. Se lee solo en este equipo.", "Select your desktop OAuth client JSON file. It is read locally only."));
            }
            ui.add_enabled_ui(allowed, |ui| {
                ui.horizontal_wrapped(|ui| {
                    let start = action(
                        ui,
                        ic::GOOGLE_LOGO,
                        tr("Iniciar sesión con Google", "Sign in with Google"),
                        true,
                    );
                    if config.is_none() {
                        ui.hyperlink_to(
                            tr(
                                "Crear cliente en Google Cloud",
                                "Create client in Google Cloud",
                            ),
                            CLIENTS,
                        );
                    }
                    if config.is_some()
                        && self.google.error == Some(Error::Rejected)
                        && action(
                            ui,
                            ic::FOLDER_OPEN,
                            tr(
                                "Usar cliente de escritorio local",
                                "Use local desktop client",
                            ),
                            false,
                        )
                        && !cfg!(test)
                    {
                        self.google.start(None, en);
                    }
                    if start && !cfg!(test) {
                        self.google.start(config, en);
                    }
                });
            });
        }
        muted(ui, tr("Solo se guardan los datos de perfil en esta biblioteca. YouTube Premium y la órbita de sonexo.app se gestionan por separado.", "Only profile details are saved in this library. YouTube Premium and the sonexo.app orbit are managed separately."));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "123-a.apps.googleusercontent.com";

    #[test]
    fn packaged_id_is_public_and_never_a_url_or_secret() {
        let id = Desktop::bundled(Some(ID)).unwrap();
        assert_eq!(id.client_id, ID);
        assert!(id.client_secret.is_none());
        assert!(Desktop::bundled(Some(&format!("http://{ID}/"))).is_none());
        assert!(Desktop::bundled(None).is_none());
        assert!(Desktop::bundled(Some("")).is_none());
    }

    #[test]
    fn reads_only_desktop_credentials() {
        let json = r#"{"installed":{"client_id":"123-a.apps.googleusercontent.com","client_secret":"secret","auth_uri":"http://example.org/"}}"#;
        let desktop = Desktop::from_json(json.as_bytes()).unwrap();
        assert_eq!(desktop.client_id, ID);
        for malformed in [
            json.replace("installed", "web"),
            json.replace("123-a", "evil.com"),
            json.replace(".com", ".com.evil"),
            format!("{}{}", json, " ".repeat(LIMIT as usize)),
        ] {
            assert!(Desktop::from_json(malformed.as_bytes()).is_err());
        }
    }

    #[test]
    fn callback_checks_root_state_and_ambiguity() {
        let parse = |s: &str| callback(&format!("GET {s} HTTP/1.1\r\n"), "ok");
        assert_eq!(
            parse("/?state=ok&code=4%2Fa%2Bb&scope=email&authuser=0"),
            Some(Ok("4/a+b".into()))
        );
        assert_eq!(
            parse("/?state=ok&error=access_denied"),
            Some(Err(Error::Cancelled))
        );
        for req in [
            "/sonexo?state=ok&code=1",
            "/?state=other&code=1",
            "/?state=ok&state=ok&code=1",
            "/?code=1&state=ok&code=1",
            "/?state=ok&error=denied&code=1",
            "/?code=1",
            "/?state=ok&code=",
            "/?state=ok&code=%0a",
        ] {
            assert_eq!(parse(req), None);
        }
    }

    #[test]
    fn loopback_google_sign_in_uses_pkce_and_rejects_wrong_host() {
        use std::{io::Write, net::TcpStream};
        let mut proof = String::new();
        let mut redirect = String::new();
        let (code, verifier, returned) = authorize(ID, &AtomicBool::new(false), |address| {
            let url = Url::parse(address).unwrap();
            assert_eq!(&url[..url::Position::AfterPath], AUTH);
            let params: std::collections::HashMap<_, _> = url.query_pairs().collect();
            assert_eq!(params["scope"], "openid email profile");
            assert_eq!(params["access_type"], "online");
            assert_eq!(params["code_challenge_method"], "S256");
            assert!(!params.contains_key("client_secret"));
            assert!(!params.contains_key("code_verifier"));
            proof = params["code_challenge"].to_string();
            redirect = params["redirect_uri"].to_string();
            let callback = Url::parse(&redirect).unwrap();
            assert_eq!(callback.host_str(), Some("127.0.0.1"));
            let host = &callback[url::Position::BeforeHost..url::Position::AfterPort];
            for (host_header, code) in [("example.org", "wrong"), (host, "right")] {
                let mut socket = TcpStream::connect(host).unwrap();
                write!(
                    socket,
                    "GET /?state={}&code={} HTTP/1.1\r\nHost: {}\r\n\r\n",
                    params["state"], code, host_header
                )
                .unwrap();
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(code, "right");
        assert_eq!(returned, redirect);
        assert_eq!(proof, challenge(&verifier));
        assert_eq!(
            authorize(ID, &AtomicBool::new(true), |_| panic!()),
            Err(Error::Cancelled)
        );
    }

    #[test]
    fn remembers_only_verified_identity_and_discards_cancelled_result() {
        let account = |email_verified| {
            Identity {
                sub: "google-subject".into(),
                name: "Test User".into(),
                email: "test@example.org".into(),
                email_verified,
            }
            .account()
        };
        assert!(account(false).is_err());
        let mut profile = crate::Profile {
            google_account: Some(account(true).unwrap()),
            ..Default::default()
        };
        let json = serde_json::to_value(&profile).unwrap();
        let label = &json["google_account"];
        assert_eq!(label.as_object().unwrap().len(), 3);
        assert_eq!(label["email"], "test@example.org");
        assert_eq!(label["name"], "Test User");
        assert_eq!(label["subject_hash"], challenge("google-subject"));
        profile.google_account = None;
        assert!(serde_json::to_value(&profile)
            .unwrap()
            .get("google_account")
            .is_none());
        let (tx, result) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let mut link = Link {
            job: Some(Job {
                stop: stop.clone(),
                result,
            }),
            error: None,
        };
        assert!(tx.send(account(true)).is_ok());
        link.cancel();
        assert!(link.poll().is_none());
        assert!(stop.load(Ordering::Acquire));
    }
}
