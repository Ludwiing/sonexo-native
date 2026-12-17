//! Optional Spotify public client. Only the consent screen uses the system
//! browser. Bind exclusively to IPv4 loopback, validate state, use S256 PKCE
//! and keep refresh/access tokens out of profiles, logs and playlist files.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::{blocking::Client, redirect::Policy, Url};
use ring::{
    digest,
    rand::{SecureRandom, SystemRandom},
};
use serde::Deserialize;
use std::{
    env,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

const REDIRECT: &str = "http://127.0.0.1:43871/callback";
const SCOPES: &str = "user-read-playback-state user-modify-playback-state";
const EXPORT: &str = "playlist-modify-private";
const SIGN_IN: &str = "Spotify · Inicia sesión / Sign in";
const CANCELLED: &str = "OAuth · Cancelado / Cancelled";

#[derive(Deserialize)]
struct Grant {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: u64,
    scope: Option<String>,
}

struct Credentials {
    grant: Grant,
    expires: Instant,
    export: bool,
}

struct Login {
    credentials: Option<Credentials>,
    env_allowed: bool,
    epoch: u64,
}

static SESSION: Mutex<Login> = Mutex::new(Login {
    credentials: None,
    env_allowed: true,
    epoch: 0,
});
static REFRESH: Mutex<()> = Mutex::new(());
static AUTHORIZING: Mutex<()> = Mutex::new(());

fn variable(key: &str) -> Option<String> {
    env::var(key)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

pub fn configured() -> bool {
    variable("SONEXO_SPOTIFY_CLIENT_ID").is_some()
}

pub fn available() -> bool {
    SESSION.lock().is_ok_and(|s| {
        s.credentials.is_some() || s.env_allowed && variable("SONEXO_SPOTIFY_TOKEN").is_some()
    })
}

pub fn logout() {
    if let Ok(mut state) = SESSION.lock() {
        state.epoch = state.epoch.wrapping_add(1);
        state.credentials = None;
        state.env_allowed = false;
    }
}

pub(crate) fn random() -> Result<String, String> {
    let mut bytes = [0_u8; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "OAuth · RNG")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub(crate) fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, verifier.as_bytes()).as_ref())
}

fn callback(request: &str, expected: &str, path: &str) -> Option<Result<String, String>> {
    let mut parts = request.split_ascii_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let query = parts.next()?.strip_prefix(path)?.strip_prefix('?')?;
    let params = url::form_urlencoded::parse(query.as_bytes());
    let mut states = params.filter(|(key, _)| key == "state");
    if states.next()?.1 != expected || states.next().is_some() {
        return None;
    }
    if params.clone().any(|(key, _)| key == "error") {
        return Some(Err(CANCELLED.into()));
    }
    let mut codes = params.filter(|(key, value)| key == "code" && !value.is_empty());
    let code = codes.next()?.1;
    codes.next().is_none().then(|| Ok(code.into_owned()))
}

pub(crate) fn listen(
    listener: TcpListener,
    state: &str,
    epoch: Option<u64>,
) -> Result<String, String> {
    let deadline = Instant::now() + Duration::from_secs(150);
    while Instant::now() < deadline {
        if epoch.is_some() && Some(SESSION.lock().map_err(|_| CANCELLED)?.epoch) != epoch {
            return Err(CANCELLED.into());
        }
        let (mut stream, addr) = match listener.accept() {
            Ok(pair) => pair,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(120));
                continue;
            }
            Err(_) => return Err("OAuth · Error de conexión local / Loopback error".into()),
        };
        if !addr.ip().is_loopback() {
            continue;
        }
        if stream.set_nonblocking(false).is_err()
            || stream
                .set_read_timeout(Some(Duration::from_secs(1)))
                .is_err()
        {
            continue;
        }
        let mut line = String::new();
        let mut reader = BufReader::new((&stream).take(16384));
        if reader.read_line(&mut line).is_err() || !line.ends_with('\n') {
            continue;
        }
        // Google Desktop returns to the loopback root. Only Spotify has
        // a persistent in-process session that can be explicitly cancelled.
        let path = if epoch.is_some() { "/callback" } else { "/" };
        let Some(result) = callback(&line, state, path) else {
            continue;
        };
        let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
        let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\nVuelve a Sonexo. / Return to Sonexo.");
        return result;
    }
    Err("OAuth · Tiempo agotado / Timed out".into())
}

fn exchange(params: &[(&str, &str)]) -> Result<Grant, String> {
    let response = Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| "Spotify · HTTPS")?
        .post("https://accounts.spotify.com/api/token")
        .form(params)
        .send()
        .map_err(|_| "Spotify · Sin conexión / Offline")?;
    let status = response.status();
    let mut body = Vec::new();
    response
        .take(65536)
        .read_to_end(&mut body)
        .map_err(|_| "Spotify · HTTP")?;
    if !status.is_success() {
        let reason = serde_json::from_slice::<serde_json::Value>(&body).unwrap_or_default();
        if reason["error"] == "invalid_grant" {
            return Err(SIGN_IN.into());
        }
        return Err(format!("Spotify · OAuth HTTP {status}"));
    }
    let grant: Grant = serde_json::from_slice(&body).map_err(|_| "Spotify · OAuth")?;
    if grant.access_token.is_empty() || grant.expires_in == 0 {
        return Err(SIGN_IN.into());
    }
    Ok(grant)
}

fn remember(grant: Grant, epoch: u64, requested_export: bool) -> Result<String, String> {
    let mut state = SESSION.lock().map_err(|_| CANCELLED)?;
    if epoch != state.epoch {
        return Err(CANCELLED.into());
    }
    let export = grant
        .scope
        .as_ref()
        .map(|s| s.split_ascii_whitespace().any(|v| v == EXPORT))
        .unwrap_or(requested_export);
    let expires =
        Instant::now() + Duration::from_secs(grant.expires_in.min(86400).saturating_sub(45));
    let access = grant.access_token.clone();
    state.credentials = Some(Credentials {
        grant,
        expires,
        export,
    });
    if requested_export && !export {
        return Err("Spotify · playlist-modify-private".into());
    }
    Ok(access)
}

/// Blocking on the app's job worker. The client ID is public, never a secret.
pub fn login(export: bool) -> Result<String, String> {
    let _guard = AUTHORIZING
        .try_lock()
        .map_err(|_| "Spotify · OAuth pendiente / OAuth in progress")?;
    let client_id =
        variable("SONEXO_SPOTIFY_CLIENT_ID").ok_or("Spotify · SONEXO_SPOTIFY_CLIENT_ID")?;
    let epoch = SESSION.lock().map_err(|_| CANCELLED)?.epoch;
    let state = random()?;
    let verifier = random()?;
    let scope = if export {
        format!("{SCOPES} {EXPORT}")
    } else {
        SCOPES.to_owned()
    };
    let listener = TcpListener::bind(std::net::SocketAddr::from(([127, 0, 0, 1], 43871)))
        .map_err(|_| "Spotify · Puerto local 43871 no disponible / Loopback unavailable")?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "Spotify · Loopback")?;
    let mut auth = Url::parse("https://accounts.spotify.com/authorize").unwrap();
    auth.query_pairs_mut().extend_pairs(&[
        ("response_type", "code"),
        ("client_id", &client_id),
        ("scope", &scope),
        ("redirect_uri", REDIRECT),
        ("state", &state),
        ("code_challenge_method", "S256"),
        ("code_challenge", &challenge(&verifier)),
    ]);
    open::that_detached(auth.as_str())
        .map_err(|_| "Spotify · No se pudo abrir el navegador / Browser unavailable")?;
    let code = listen(listener, &state, Some(epoch))?;
    let grant = exchange(&[
        ("client_id", &client_id),
        ("code", &code),
        ("code_verifier", &verifier),
        ("grant_type", "authorization_code"),
        ("redirect_uri", REDIRECT),
    ])?;
    let _refresh = REFRESH.lock().map_err(|_| CANCELLED)?;
    remember(grant, epoch, export)?;
    Ok("Spotify · Conectado / Connected".into())
}

pub(crate) fn token(export: bool) -> Result<String, String> {
    // Resolve concurrently requested refreshes once. Never block the UI's
    // available() or logout() on an HTTP call.
    let _refresh = REFRESH.lock().map_err(|_| CANCELLED)?;
    let (epoch, refresh, had_export) = {
        let state = SESSION.lock().map_err(|_| CANCELLED)?;
        let Some(c) = &state.credentials else {
            if state.env_allowed {
                return variable("SONEXO_SPOTIFY_TOKEN").ok_or_else(|| SIGN_IN.to_owned());
            }
            return Err(SIGN_IN.into());
        };
        if export && !c.export {
            return Err("Spotify · Autoriza / Authorize playlist-modify-private".into());
        }
        if Instant::now() < c.expires {
            return Ok(c.grant.access_token.clone());
        }
        (
            state.epoch,
            c.grant.refresh_token.clone().ok_or(SIGN_IN)?,
            c.export,
        )
    };
    let client_id = variable("SONEXO_SPOTIFY_CLIENT_ID").ok_or(SIGN_IN)?;
    let mut grant = match exchange(&[
        ("client_id", &client_id),
        ("refresh_token", &refresh),
        ("grant_type", "refresh_token"),
    ]) {
        Ok(grant) => grant,
        Err(reason) => {
            if reason == SIGN_IN {
                if let Ok(mut state) = SESSION.lock() {
                    if state.epoch == epoch {
                        state.credentials = None;
                        state.env_allowed = false;
                    }
                }
            }
            return Err(reason);
        }
    };
    if grant.refresh_token.is_none() {
        grant.refresh_token = Some(refresh)
    }
    remember(grant, epoch, had_export)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rfc7636_challenge() {
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }
    #[test]
    fn callback_checks_method_path_state_and_duplicates() {
        let valid = "GET /callback?state=abc&code=12%2B3 HTTP/1.1";
        assert_eq!(callback(valid, "abc", "/callback"), Some(Ok("12+3".into())));
        assert_eq!(callback(valid, "abc", "/"), None);
        assert_eq!(
            callback("GET /?state=abc&code=42 HTTP/1.1", "abc", "/"),
            Some(Ok("42".into()))
        );
        for line in [
            "POST /callback?state=abc&code=f HTTP/1.1",
            "GET /other?state=abc&code=f HTTP/1.1",
            "GET /callback?state=x&code=f HTTP/1.1",
            "GET /callback?state=abc&state=abc&code=f HTTP/1.1",
            "GET /callback?state=abc&code=f&code=g HTTP/1.1",
        ] {
            assert_eq!(callback(line, "abc", "/callback"), None);
        }
        assert!(callback(
            "GET /callback?error=access_denied&state=abc HTTP/1.1",
            "abc",
            "/callback"
        )
        .unwrap()
        .is_err());
    }
}
