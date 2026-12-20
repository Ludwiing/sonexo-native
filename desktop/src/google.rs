//! The user associates a Google identity with one local library. The stored
//! label is never used to grant access to Google, YouTube or Sonexo servers.
use crate::{
    browser,
    connect::oauth::{challenge, random},
    ui::{self, action, muted},
    web_link, Sonexo,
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
const PRIVACY: &str = "https://www.sonexo.app/privacidad";
const LIMIT: u64 = 65536;

// Only closed categories leave the worker. Provider descriptions, callback
// parameters and request bodies can contain credentials or personal data.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Step {
    Exchange,
    Profile,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Error {
    Unsupported,
    Local,
    Browser,
    Timeout,
    Cancelled,
    Consent,
    Organization,
    WrongRedirect,
    InvalidClient,
    MissingDesktopData,
    InvalidGrant,
    Rejected(Step),
    Network(Step),
    Limited,
    Invalid(Step),
    Unverified,
}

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

    // The desktop client used by these releases rejects an ID-only
    // exchange after consent. Check locally before opening the browser.
    // Read the ID and secret from the same configuration, never mix them.
    fn ready(self) -> Result<Self, Error> {
        let valid = self.valid()?;
        let Some(value) = valid.client_secret.as_deref() else {
            return Err(Error::MissingDesktopData);
        };
        if value.contains('*') || value.contains("...") {
            return Err(Error::MissingDesktopData);
        }
        Ok(valid)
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
            .ready()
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
                answer = Some(Err(match value.as_ref() {
                    "access_denied" => Error::Cancelled,
                    "admin_policy_enforced" | "org_internal" | "client_user_mismatch" => {
                        Error::Organization
                    }
                    "redirect_uri_mismatch" => Error::WrongRedirect,
                    "invalid_client" | "deleted_client" | "unauthorized_client" => {
                        Error::InvalidClient
                    }
                    _ => Error::Consent,
                }))
            }
            "state" | "code" | "error" => return None,
            // Google can add scope, authuser, prompt, hd and other metadata.
            _ => {}
        }
    }
    answer.filter(|_| seen)
}

fn classify(step: Step, status: u16, bytes: &[u8]) -> Error {
    match status {
        429 => return Error::Limited,
        400..=499 if step == Step::Profile => return Error::Rejected(step),
        400..=499 => {}
        _ => return Error::Network(step),
    }
    #[derive(Deserialize)]
    struct Problem {
        error: String,
        #[serde(default)]
        error_description: String,
    }
    let Ok(problem) = serde_json::from_slice::<Problem>(bytes) else {
        return Error::Rejected(step);
    };
    let description = problem.error_description.trim().trim_end_matches('.');
    match problem.error.as_str() {
        "invalid_request" | "invalid_client"
            if ["client_secret is missing", "client_secret is required"]
                .iter()
                .any(|msg| description.eq_ignore_ascii_case(msg)) =>
        {
            Error::MissingDesktopData
        }
        "invalid_client" | "unauthorized_client" | "deleted_client" => Error::InvalidClient,
        "invalid_grant" => Error::InvalidGrant,
        "redirect_uri_mismatch" => Error::WrongRedirect,
        "org_internal" | "admin_policy_enforced" | "client_user_mismatch" => Error::Organization,
        _ => Error::Rejected(step),
    }
}

fn decode<T: serde::de::DeserializeOwned>(
    step: Step,
    status: u16,
    bytes: &[u8],
) -> Result<T, Error> {
    if bytes.len() as u64 > LIMIT {
        return Err(Error::Invalid(step));
    }
    if status != 200 {
        return Err(classify(step, status, bytes));
    }
    serde_json::from_slice(bytes).map_err(|_| Error::Invalid(step))
}

fn response<T: serde::de::DeserializeOwned>(
    step: Step,
    request: RequestBuilder,
) -> Result<T, Error> {
    let reply = request.send().map_err(|_| Error::Network(step))?;
    let status = reply.status().as_u16();
    let mut bytes = Vec::new();
    reply
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Error::Network(step))?;
    decode(step, status, &bytes)
}

#[derive(Deserialize)]
struct Identity {
    sub: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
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
            return Err(Error::Unverified);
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
    let mut url = Url::parse(AUTH).map_err(|_| Error::Local)?;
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
    // Keep Google diagnostics separate from the orbit listener's errors.
    // receive returns Rejected only after it has checked the HTTP Host.
    let refusal = std::cell::Cell::new(Error::Consent);
    let code = web_link::receive(listener, stop, |line| {
        Some(callback(line, &state)?.map_err(|e| {
            refusal.set(e);
            web_link::Error::Rejected
        }))
    })
    .map_err(|e| match e {
        web_link::Error::Rejected => refusal.get(),
        web_link::Error::Timeout => Error::Timeout,
        web_link::Error::Cancelled => Error::Cancelled,
        _ => Error::Local,
    })?;
    Ok((code, verifier, redirect))
}

fn exchange_request(
    client: &Client,
    desktop: &Desktop,
    code: &str,
    verifier: &str,
    redirect: &str,
) -> RequestBuilder {
    let mut params = vec![
        ("client_id", desktop.client_id.as_str()),
        ("code", code),
        ("code_verifier", verifier),
        ("redirect_uri", redirect),
        ("grant_type", "authorization_code"),
    ];
    if let Some(s) = desktop.client_secret.as_deref() {
        params.push(("client_secret", s));
    }
    client.post(TOKEN).form(&params)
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
        .map_err(|_| Error::Network(Step::Exchange))?;
    let request = exchange_request(&client, &desktop, &code, &verifier, &redirect);
    let grant: Token = response(Step::Exchange, request)?;
    if !grant.token_type.eq_ignore_ascii_case("Bearer") || grant.access_token.is_empty() {
        return Err(Error::Invalid(Step::Exchange));
    }
    if stop.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    // Trust only UserInfo over authenticated HTTPS, never fields copied
    // from a callback, client file or unverified ID token.
    response::<Identity>(
        Step::Profile,
        client.get(USER).bearer_auth(&grant.access_token),
    )?
    .account()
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
        if self.job.is_some() {
            return;
        }
        let desktop = if let Some(config) = desktop {
            config.ready()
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
        let desktop = match desktop {
            Ok(value) => value,
            Err(e) => {
                self.error = Some(e);
                return;
            }
        };
        self.error = None;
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
        Error::Consent => (
            "Google no autorizó el acceso en el navegador. Revisa el aviso que aparece allí.",
            "Google did not authorize access in the browser. Check the message there.",
        ),
        Error::Organization => (
            "Esta cuenta tiene restricciones de acceso a la aplicación. Usa una cuenta permitida o consulta al administrador.",
            "This account is restricted from using the app. Choose an allowed account or contact your administrator.",
        ),
        Error::WrongRedirect => (
            "Google rechazó el retorno a Sonexo. La configuración OAuth debe ser de tipo Aplicación de escritorio.",
            "Google rejected the return to Sonexo. The OAuth client must be a Desktop app.",
        ),
        Error::MissingDesktopData => (
            "Faltan datos del cliente de escritorio. Selecciona el JSON completo que descargaste al crear el cliente o su nuevo secreto.",
            "Incomplete desktop client. Select the full JSON downloaded when you created the client or its new secret.",
        ),
        Error::InvalidClient => (
            "Google no reconoce la configuración de la aplicación. El autor debe revisar el cliente OAuth. También puedes usar un cliente de escritorio propio.",
            "Google did not accept the app configuration. The publisher should check the OAuth client. You can also use your own desktop client.",
        ),
        Error::InvalidGrant => (
            "Google no pudo validar la autorización recibida. Inicia sesión de nuevo desde Sonexo y usa la última pestaña abierta.",
            "Google could not validate the authorization. Sign in again from Sonexo and use the newest tab.",
        ),
        Error::Rejected(Step::Exchange) => (
            "Google respondió al navegador, pero no completó el intercambio de autorización con Sonexo. Revisa el cliente de escritorio.",
            "The browser returned to Sonexo, but Google declined the authorization exchange. Check the desktop client.",
        ),
        Error::Rejected(Step::Profile) => (
            "Google completó la autorización, pero rechazó la consulta del perfil. Revisa el acceso al nombre y al correo.",
            "Google authorized sign-in but declined the profile request. Check access to your name and email.",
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
        Error::Network(Step::Exchange) | Error::Invalid(Step::Exchange) => (
            "No se pudo completar la autorización con Google. Comprueba la conexión y vuelve a iniciar sesión.",
            "Could not complete authorization with Google. Check your connection and sign in again.",
        ),
        Error::Network(Step::Profile) | Error::Invalid(Step::Profile) => (
            "Google autorizó el acceso, pero no se pudo leer el perfil. Inténtalo más tarde.",
            "Google authorized sign-in but the profile could not be read. Try again later.",
        ),
        Error::Limited => (
            "Google ha limitado las solicitudes. Espera antes de volver a intentarlo.",
            "Google has limited requests. Wait before trying again.",
        ),
        Error::Unverified => (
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
    /// The web profile lives on sonexo.app. A verified local identity must
    /// never be presented as a cloud session or an active subscription.
    pub(crate) fn web_profile(&mut self, ui: &mut egui::Ui) {
        crate::ui::themed(ui, self.accent());
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        ui.add_space(6.);
        // Keep the web code and cancel button in view, even for a long
        // GitHub library. A connected account retains its own identity.
        if self.web_link.pending() {
            self.private_profile(ui);
            return;
        }
        // Keep the GitHub identity first without burying Sonexo consent
        // below all saved songs and galaxies. A web-only user gets the
        // same library cards without another login prompt.
        let github = self.db.p.github.is_some();
        let connected = self.web_link.linked();
        if connected || !github {
            self.private_profile(ui);
            if self.panel != Some(crate::Panel::WebProfile) || self.web_link.pending() {
                return;
            }
            ui.separator();
        }
        if (github || !connected) && self.github_account(ui) {
            return;
        }
        if github && !connected && !self.db.p.offline {
            ui.separator();
            self.private_profile(ui);
            if self.panel != Some(crate::Panel::WebProfile) || self.web_link.pending() {
                return;
            }
            ui.separator();
        }
        if (github || connected) && self.profile_cards(ui) {
            return;
        }
        ui.horizontal_wrapped(|ui| {
            if action(
                ui,
                ic::GITHUB_LOGO,
                tr("Biblioteca en GitHub", "GitHub library"),
                false,
            ) {
                self.open(crate::Panel::GitHub);
            }
            if action(
                ui,
                ic::BOOKMARK_SIMPLE,
                tr("Mis guardados en este dispositivo", "Saved on this device"),
                false,
            ) {
                self.library_tab = 0;
                self.open(crate::Panel::Shelf);
            }
        });
        if self.panel != Some(crate::Panel::WebProfile) {
            return;
        }
        if let Some(account) = &self.db.p.google_account {
            ui.add_space(6.);
            ui.label(format!(
                "{} · {}",
                tr("Google en este equipo", "Google on this device"),
                account.email
            ));
        }
        // The web profile links its privacy notice. It covers sonexo.app;
        // GitHub sync is managed separately.
        ui.add_space(5.);
        if ui
            .link(tr("Privacidad de sonexo.app", "sonexo.app privacy"))
            .clicked()
            && crate::browser::open_account(PRIVACY).is_err()
        {
            self.note(PRIVACY);
        }
    }

    /// GitHub identity and sync controls, independent of web consent.
    /// Returns true when the panel changed.
    fn github_account(&mut self, ui: &mut egui::Ui) -> bool {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        if self.db.p.github.is_none() {
            ui.strong(tr("Biblioteca de GitHub", "GitHub library"));
            ui.label(tr(
                "Guarda tus galaxias, playlists, Me gusta, guardados y ajustes de reproducción en tu cuenta de GitHub para abrirlos en otro equipo.",
                "Keep your galaxies, playlists, likes, saved songs and playback settings in your GitHub account and open them on another computer.",
            ));
            muted(ui, tr(
                "Mi Órbita usa tus Me gusta y el número de veces que escuchas cada canción. Puedes borrar los recuentos desde tu perfil.",
                "My Orbit uses likes and how often you play each song. You can clear counts in your profile.",
            ));
            ui.add_space(4.);
            if action(
                ui,
                ic::GITHUB_LOGO,
                tr("Continuar con GitHub", "Continue with GitHub"),
                true,
            ) {
                self.open(crate::Panel::GitHub);
                if !self.db.p.offline && !self.protect {
                    self.github.start_login();
                }
                return true;
            }
            return false;
        }
        self.github.header(ui, &self.db, en);
        ui.add_space(5.);
        let mut login = false;
        // Without a repository there is nothing to sync: choose it here.
        let choosing = self.github.signed_in() && !self.github.has_repository();
        if choosing && !self.github.searching() {
            if self.github.repositories() > 0 {
                if self.github.repository_picker(ui, en, &mut self.db) {
                    self.dirty = true;
                }
                muted(
                    ui,
                    tr(
                        "Elige el mismo repositorio que en tus otros equipos para ver allí tu música.",
                        "Choose the same repository as on your other computers to see your music there.",
                    ),
                );
            } else {
                // Sonexo Native Library has no repository yet: nothing has
                // ever been synced from any computer.
                ui.colored_label(
                    crate::ui::GOLD,
                    tr(
                        "Tu música aún no está en GitHub: la app Sonexo Native Library no tiene acceso a ningún repositorio privado tuyo. Hazlo una vez y después elige el mismo repositorio en cada equipo.",
                        "Your music isn't on GitHub yet: the Sonexo Native Library app has no access to any private repository of yours. Do this once, then choose the same repository on every computer.",
                    ),
                );
                self.github.setup(ui, en);
                if action(
                    ui,
                    ic::ARROWS_CLOCKWISE,
                    tr("Ya lo hice, buscar de nuevo", "Done, look again"),
                    true,
                ) {
                    self.github.refresh();
                }
            }
            ui.add_space(5.);
        }
        self.link_code_section(ui);
        ui.horizontal_wrapped(|ui| {
            if self.github.signed_in() && !choosing {
                if action(ui, ic::ARROWS_CLOCKWISE, tr("Sincronizar", "Sync"), false) {
                    self.github.sync_manually();
                }
            } else if self.github.expired()
                && action(
                    ui,
                    ic::GITHUB_LOGO,
                    tr("Continuar con GitHub", "Continue with GitHub"),
                    true,
                )
            {
                login = true;
            }
            if action(ui, ic::SIGN_OUT, tr("Cerrar sesión", "Sign out"), false) {
                self.github.sign_out(&mut self.db);
                self.dirty = true;
            }
        });
        if login {
            self.open(crate::Panel::GitHub);
            if !self.db.p.offline && !self.protect {
                self.github.start_login();
            }
            return true;
        }
        ui.add_space(8.);
        false
    }

    /// The secret gist is sealed end to end. A new computer asks for the link
    /// code once; a linked one can show its code for the next computer.
    fn link_code_section(&mut self, ui: &mut egui::Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        if self.github.locked() {
            ui.colored_label(
                crate::ui::GOLD,
                tr(
                    "Tu biblioteca en GitHub está cifrada. En tu otro equipo abre Mi perfil → Código de vinculación y escríbelo aquí una sola vez.",
                    "Your library on GitHub is encrypted. On your other computer open My profile → Link code and type it here once.",
                ),
            );
            ui.horizontal_wrapped(|ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut self.github.typed_code)
                        .hint_text("XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX")
                        .font(egui::TextStyle::Monospace)
                        .desired_width(300.),
                );
                if action(ui, ic::LINK, tr("Vincular", "Link"), true) {
                    let code = std::mem::take(&mut self.github.typed_code);
                    self.github.link(&code);
                }
            });
            if self.github.wrong_code() {
                ui.colored_label(
                    egui::Color32::from_rgb(255, 120, 120),
                    tr(
                        "Ese código no abre tu biblioteca. Revísalo en tu otro equipo.",
                        "That code doesn't open your library. Check it on your other computer.",
                    ),
                );
            }
            ui.add_space(5.);
        } else if let Some(code) = self.github.link_code() {
            egui::CollapsingHeader::new(tr("Código de vinculación", "Link code"))
                .id_salt("github-link-code")
                .show(ui, |ui| {
                    muted(
                        ui,
                        tr(
                            "Tu biblioteca se guarda cifrada en un gist secreto. Escribe este código una vez en cada equipo nuevo. Guárdalo: sin él y sin tus equipos no se puede abrir la copia.",
                            "Your library is stored encrypted in a secret gist. Type this code once on each new computer. Keep it safe: without it and your computers the copy cannot be opened.",
                        ),
                    );
                    ui.horizontal_wrapped(|ui| {
                        ui.label(egui::RichText::new(&code).monospace().strong());
                        if action(ui, ic::COPY, tr("Copiar", "Copy"), false) {
                            ui.ctx().copy_text(code.clone());
                        }
                    });
                });
            ui.add_space(4.);
        }
    }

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
        if let Some(account) = &self.db.p.google_account {
            ui.strong(tr(
                "Cuenta de Google vinculada en este equipo",
                "Google account linked on this device",
            ));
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
                    "Confirma tu cuenta en el navegador. Deja este panel abierto.",
                    "Confirm your account in the browser. Keep this panel open.",
                ));
                if action(ui, ic::X, tr("Cancelar", "Cancel"), false) {
                    self.google.cancel();
                }
            });
            ui.ctx().request_repaint_after(Duration::from_millis(100));
        } else {
            ui.strong(tr("Iniciar sesión", "Sign in"));
            let config = Desktop::configured().and_then(|d| d.ready().ok());
            if !allowed {
                muted(
                    ui,
                    if self.protect {
                        tr(
                            "Abre un perfil que permita guardar.",
                            "Open a writable profile.",
                        )
                    } else {
                        tr(
                            "Desactiva el modo sin conexión para iniciar sesión.",
                            "Turn off offline mode to sign in.",
                        )
                    },
                );
            }
            if let Some(e) = self.google.error {
                ui.colored_label(ui::GOLD, reason(e, en));
            }
            let has_client = config.is_some();
            if has_client
                && ui
                    .add_enabled_ui(allowed, |ui| {
                        action(
                            ui,
                            ic::GOOGLE_LOGO,
                            tr("Continuar con Google", "Continue with Google"),
                            true,
                        )
                    })
                    .inner
                && !cfg!(test)
            {
                self.google.start(config, en);
            }
            {
                ui.add_space(6.);
                ui.label(tr("Elige el archivo JSON de tu cliente OAuth de escritorio. Google se abrirá en el navegador para que elijas tu cuenta.",
                            "Choose your desktop OAuth client JSON. Google will open in the browser so you can select your account."));
                ui.add_enabled_ui(allowed, |ui| {
                    if action(
                        ui,
                        ic::FOLDER_OPEN,
                        tr(
                            "Usar cliente de escritorio local",
                            "Use local desktop client",
                        ),
                        !has_client,
                    ) && !cfg!(test)
                    {
                        self.google.start(None, en);
                    }
                });
                ui.add_space(4.);
                ui.collapsing(tr("No tengo el archivo JSON", "I don't have the JSON file"),|ui|{
                    ui.label(tr("Si administras el proyecto, abre el cliente de escritorio en Google Cloud. Añade un secreto y guarda el JSON al crearlo. Si esa opción no está disponible, crea otro cliente de tipo Aplicación de escritorio.",
                    "If you manage the project, open its desktop client in Google Cloud. Add a secret and save the JSON when it's created. If this isn't available, create a new Desktop app client."));
                    ui.hyperlink_to(tr("Clientes de Google Cloud","Google Cloud clients"),CLIENTS);
                    muted(ui,tr("Conserva el archivo en tu equipo. No lo compartas.","Keep the file on your device. Do not share it."));
                });
            }
        }
        ui.add_space(5.);
        muted(ui, tr("Se guardan tu nombre y correo verificado en este perfil. La sesión de YouTube y la órbita privada de sonexo.app se gestionan por separado.", "Your name and verified email are saved in this profile. Your YouTube session and private sonexo.app orbit are managed separately."));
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
    fn missing_or_redacted_config_is_reported_before_browser_consent() {
        let mut link = Link::default();
        link.start(Desktop::bundled(Some(ID)), false);
        assert!(link.job.is_none());
        assert_eq!(link.error, Some(Error::MissingDesktopData));
        for secret in [None, Some("****fake"), Some("...test")] {
            let data = serde_json::json!({"installed":{"client_id":ID,"client_secret":secret}});
            assert!(matches!(
                Desktop::from_json(data.to_string().as_bytes()),
                Err(Error::MissingDesktopData)
            ));
        }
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
    fn local_client_is_used_only_for_a_fresh_google_exchange() {
        let json = br#"{"installed":{"client_id":"123-a.apps.googleusercontent.com","client_secret":"fixture","token_uri":"https://example.org/","auth_uri":"https://example.org/"}}"#;
        let selected = Desktop::from_json(json.as_slice()).unwrap();
        let client = Client::builder().https_only(true).build().unwrap();
        for (app, full) in [
            (Desktop::bundled(Some(ID)).unwrap(), false),
            (selected, true),
        ] {
            let req = exchange_request(
                &client,
                &app,
                "example-code",
                "proof",
                "http://127.0.0.1:43210/",
            )
            .build()
            .unwrap();
            assert_eq!(req.url().as_str(), TOKEN);
            assert_eq!(req.method(), reqwest::Method::POST);
            let bytes = req.body().unwrap().as_bytes().unwrap();
            let fields: std::collections::HashMap<_, _> =
                url::form_urlencoded::parse(bytes).collect();
            assert_eq!(fields["client_id"], ID);
            assert_eq!(fields["code_verifier"], "proof");
            assert_eq!(fields["grant_type"], "authorization_code");
            assert_eq!(fields.contains_key("client_secret"), full);
            assert!(!fields.contains_key("refresh_token"));
        }
    }

    #[test]
    fn response_errors_identify_the_failed_step_without_echoing_server_text() {
        use Step::{Exchange, Profile};
        let missing =
            br#"{"error":"invalid_request","error_description":"client_secret is missing."}"#;
        for (step,status,body,expected) in [
            (Exchange,400,missing.as_slice(), Error::MissingDesktopData),
            (Profile,400,missing, Error::Rejected(Profile)),
            (Exchange,400,br#"{"error":"invalid_request","error_description":"sample-private client_secret is missing."}"#,Error::Rejected(Exchange)),
            (Exchange,400,br#"{"error":"invalid_grant"}"#,Error::InvalidGrant),
            (Exchange,401,br#"{"error":"invalid_client"}"#,Error::InvalidClient),
            (Exchange,400,br#"{"error":"redirect_uri_mismatch"}"#,Error::WrongRedirect),
            (Exchange,403,br#"{"error":"org_internal"}"#,Error::Organization),
            (Exchange,403,b"sample-private",Error::Rejected(Exchange)),
            (Profile,401,b"sample-private",Error::Rejected(Profile)),
            (Profile,403,b"sample-private",Error::Rejected(Profile)),
            (Profile,429,b"",Error::Limited),
            (Exchange,503,b"",Error::Network(Exchange)),
            (Profile,302,b"",Error::Network(Profile)),
            (Exchange,200,b"sample-private",Error::Invalid(Exchange)),
            (Profile,200,b"",Error::Invalid(Profile)),
        ] {
            let err = decode::<serde_json::Value>(step, status, body).unwrap_err();
            assert_eq!(err, expected);
            for en in [false,true] {
                let msg = reason(err,en);
                assert!(!msg.contains("sample-private") && !msg.contains("client_secret"));
            }
        }
        assert!(matches!(
            decode::<Identity>(Profile, 200, &vec![b' '; LIMIT as usize + 1]),
            Err(Error::Invalid(Profile))
        ));
        let partial = decode::<Identity>(Profile, 200, br#"{"sub":"sample-private"}"#).unwrap();
        assert!(matches!(partial.account(), Err(Error::Unverified)));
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
        for (why, expected) in [
            ("admin_policy_enforced", Error::Organization),
            ("client_user_mismatch", Error::Organization),
            ("deleted_client", Error::InvalidClient),
            ("redirect_uri_mismatch", Error::WrongRedirect),
            ("untrusted_message", Error::Consent),
        ] {
            assert_eq!(
                parse(&format!("/?state=ok&error={why}")),
                Some(Err(expected))
            );
        }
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
