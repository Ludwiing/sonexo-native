//! Sonexo is the issuer. Google signs the user in on the website only.
//! Discovery cannot supply arbitrary URLs, redirect targets or scopes.
mod panel;
#[cfg(test)]
mod renew_protocol_tests;
#[cfg(test)]
mod roundtrip;

use crate::connect::oauth::{challenge, random};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
pub(super) use panel::Link;
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde::Deserialize;
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

const ROOT: &str = "https://www.sonexo.app/api/desktop";
const ID: &str = "sonexo-native";
const SCOPE: &str = "orbit.read";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Error {
    Unsupported,
    LibraryExport,
    Network,
    Limited(u64),
    Rejected,
    Invalid,
    Timeout,
    Cancelled,
    Browser,
    Local,
    OtherAccount,
    Revocation,
    Storage,
    MissingDevice,
}

enum Request {
    Config,
    Token(Vec<(String, String)>),
    Orbit(String),
    Revoke(String),
}
trait Transport {
    fn send(&self, request: Request) -> Result<Vec<u8>, Error>;
}

struct Official(Client);
impl Official {
    fn new() -> Result<Self, Error> {
        Client::builder()
            .https_only(true)
            .redirect(Policy::none())
            .user_agent(concat!("SonexoNative/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(15))
            .build()
            .map(Self)
            .map_err(|_| Error::Network)
    }
}

fn check_response(status: u16, config: bool, json: bool) -> Result<(), Error> {
    match status {
        429 => Err(Error::Limited(60)),
        500..=599 if status != 501 => Err(Error::Network),
        404 | 405 | 410 | 501 if config => Err(Error::Unsupported),
        200 if json => Ok(()),
        200 if config => Err(Error::Unsupported),
        // The v1 broker returns an empty 401 on revocation. A 403 HTML
        // gateway challenge is not evidence that a device was revoked.
        400 | 401 | 403 if config => Err(Error::Network),
        400 | 403 if !json => Err(Error::Network),
        400 | 401 | 403 => Err(Error::Rejected),
        _ => Err(Error::Invalid),
    }
}

impl Transport for Official {
    fn send(&self, request: Request) -> Result<Vec<u8>, Error> {
        let config = matches!(request, Request::Config);
        let revoke = matches!(request, Request::Revoke(_));
        let reading_orbit = matches!(request, Request::Orbit(_));
        let limit = if reading_orbit {
            1_048_576 + 4096
        } else {
            16384
        };
        let req = match request {
            Request::Config => self.0.get(format!("{ROOT}/config")),
            Request::Token(form) => self.0.post(format!("{ROOT}/token")).form(&form),
            Request::Orbit(token) => self.0.get(format!("{ROOT}/orbit")).bearer_auth(token),
            Request::Revoke(token) => self.0.post(format!("{ROOT}/revoke")).bearer_auth(token),
        };
        let r = req
            .header("Accept", "application/json")
            .header("Cache-Control", "no-store")
            .send()
            .map_err(|_| Error::Network)?;
        if r.status().as_u16() == 429 {
            return Err(Error::Limited(crate::services::waittime::seconds(
                r.headers(),
                std::time::SystemTime::now(),
            )));
        }
        if revoke && r.status().as_u16() == 204 {
            return Ok(vec![]);
        }
        if reading_orbit && r.status().as_u16() == 422 {
            return Err(Error::LibraryExport);
        }
        let json = r
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(';').next())
            .is_some_and(|s| s.trim().eq_ignore_ascii_case("application/json"));
        check_response(r.status().as_u16(), config, json)?;
        if revoke {
            // The Sonexo contract confirms revocation with 204, never a
            // JSON success response intended for another operation.
            return Err(Error::Invalid);
        }
        let mut body = Vec::new();
        r.take(limit + 1)
            .read_to_end(&mut body)
            .map_err(|_| Error::Network)?;
        if body.len() as u64 > limit {
            return Err(Error::Invalid);
        }
        Ok(body)
    }
}

#[derive(Deserialize)]
struct Config {
    version: u32,
    client_id: String,
    scope: String,
    pkce: String,
    #[serde(default)]
    refresh_token_rotation: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ticket {
    token_type: String,
    access_token: String,
    expires_in: u32,
    scope: String,
    // Optional for legacy servers. A present value must be a string.
    #[serde(default, deserialize_with = "refresh_field")]
    refresh_token: Option<String>,
}

fn refresh_field<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    String::deserialize(d).map(Some)
}
// Do not derive Debug or Serialize for grants, replies or the local connection.
struct Grant {
    token: String,
    expiry: Instant,
}

struct Snapshot {
    account: String,
    music: Vec<u8>,
}
fn opaque(s: &str) -> bool {
    s.len() == 43 && URL_SAFE_NO_PAD.decode(s).is_ok_and(|v| v.len() == 32)
}

fn parse_callback(line: &str, state: &str) -> Option<Result<String, Error>> {
    let query = line
        .strip_prefix("GET /sonexo?")?
        .strip_suffix(" HTTP/1.1\r\n")?;
    let mut params = url::form_urlencoded::parse(query.as_bytes());
    let pair = params.next()?;
    let other = params.next()?;
    if params.next().is_some() {
        return None;
    }
    let (auth, answer) = if pair.0 == "state" {
        (pair, other)
    } else {
        (other, pair)
    };
    if auth.0 != "state" || auth.1 != state {
        return None;
    }
    match answer.0.as_ref() {
        "code" if opaque(&answer.1) => Some(Ok(answer.1.into_owned())),
        "error" if answer.1 == "access_denied" => Some(Err(Error::Cancelled)),
        _ => None,
    }
}

/// Share the bounded loopback listener. Each provider must validate its
/// own callback path, state and parameter set before the request is accepted.
pub(crate) fn receive(
    listener: TcpListener,
    cancelled: &AtomicBool,
    parse: impl Fn(&str) -> Option<Result<String, Error>>,
) -> Result<String, Error> {
    let deadline = Instant::now() + Duration::from_secs(180);
    let host = listener.local_addr().map_err(|_| Error::Local)?.to_string();
    while Instant::now() < deadline {
        guard(cancelled)?;
        let (mut stream, peer) = match listener.accept() {
            Ok(pair) => pair,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(70));
                continue;
            }
            Err(_) => return Err(Error::Local),
        };
        if !peer.ip().is_loopback()
            || stream.set_nonblocking(false).is_err()
            || stream
                .set_read_timeout(Some(Duration::from_millis(750)))
                .is_err()
        {
            continue;
        }
        // Stop after one request. Restrict both the address and the HTTP Host.
        let mut reader = BufReader::new((&stream).take(16384));
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() {
            continue;
        }
        let Some(answer) = parse(&line) else {
            continue;
        };
        let mut seen = false;
        let until = Instant::now() + Duration::from_secs(2);
        let complete = loop {
            line.clear();
            if cancelled.load(Ordering::Acquire)
                || Instant::now() >= until
                || !matches!(reader.read_line(&mut line), Ok(1..))
            {
                break false;
            }
            if line == "\r\n" {
                break seen;
            }
            let Some((key, val)) = line.split_once(':') else {
                break false;
            };
            if key.eq_ignore_ascii_case("host") {
                if seen || val.trim() != host {
                    break false;
                }
                seen = true;
            }
        };
        if !complete {
            continue;
        }
        let _ = stream.set_write_timeout(Some(Duration::from_millis(750)));
        let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Security-Policy: default-src 'none'\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\nVuelve a Sonexo Native. / Return to Sonexo Native.");
        return answer;
    }
    Err(Error::Timeout)
}
fn guard(cancelled: &AtomicBool) -> Result<(), Error> {
    if cancelled.load(Ordering::Acquire) {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}
#[cfg(test)]
fn connect(
    http: &impl Transport,
    open: impl FnOnce(&str) -> Result<(), String>,
    cancelled: &AtomicBool,
) -> Result<Grant, Error> {
    guard(cancelled)?;
    discover(http)?;
    authorize(http, open, cancelled)
}

#[cfg(test)]
fn discover(http: &impl Transport) -> Result<(), Error> {
    capabilities(http).map(|_| ())
}

/// Legacy deployments reject unknown authorization parameters. Require an
/// explicit opt-in by the issuer before offering to remember this device.
fn capabilities(http: &impl Transport) -> Result<bool, Error> {
    let cfg: Config =
        serde_json::from_slice(&http.send(Request::Config)?).map_err(|_| Error::Unsupported)?;
    if cfg.version != 1 || cfg.client_id != ID || cfg.scope != SCOPE || cfg.pkce != "S256" {
        return Err(Error::Unsupported);
    }
    Ok(cfg.refresh_token_rotation)
}

// Called after discovery only. Both the origin and the requested scope are fixed.
#[cfg(test)]
fn authorize(
    http: &impl Transport,
    open: impl FnOnce(&str) -> Result<(), String>,
    cancelled: &AtomicBool,
) -> Result<Grant, Error> {
    authorize_device(http, open, cancelled, false).map(|(grant, _)| grant)
}

/// Set remember only after both discovery and the user's explicit choice.
fn authorize_device(
    http: &impl Transport,
    open: impl FnOnce(&str) -> Result<(), String>,
    cancelled: &AtomicBool,
    remember: bool,
) -> Result<(Grant, Option<String>), Error> {
    guard(cancelled)?;
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| Error::Local)?;
    listener.set_nonblocking(true).map_err(|_| Error::Local)?;
    let callback = format!(
        "http://{}/sonexo",
        listener.local_addr().map_err(|_| Error::Local)?
    );
    let state = random().map_err(|_| Error::Local)?;
    let verifier = random().map_err(|_| Error::Local)?;
    let mut url = Url::parse(&format!("{ROOT}/authorize")).map_err(|_| Error::Invalid)?;
    url.query_pairs_mut().extend_pairs(&[
        ("response_type", "code"),
        ("client_id", ID),
        ("scope", SCOPE),
        ("redirect_uri", &callback),
        ("state", &state),
        ("code_challenge", &challenge(&verifier)),
        ("code_challenge_method", "S256"),
    ]);
    if remember {
        url.query_pairs_mut().append_pair("access_type", "offline");
    }
    guard(cancelled)?;
    open(url.as_str()).map_err(|_| Error::Browser)?;
    let code = receive(listener, cancelled, |line| parse_callback(line, &state))?;
    guard(cancelled)?;
    let (grant, refresh) = exchange(
        http,
        vec![
            ("grant_type".into(), "authorization_code".into()),
            ("client_id".into(), ID.into()),
            ("redirect_uri".into(), callback),
            ("code".into(), code),
            ("code_verifier".into(), verifier),
        ],
        remember,
    )?;
    // Consent can be cancelled while the token request is in flight.
    if cancelled.load(Ordering::Acquire) {
        let _ = match refresh.as_deref() {
            Some(token) => revoke_device(http, token),
            None => revoke(http, &grant),
        };
        return Err(Error::Cancelled);
    }
    Ok((grant, refresh))
}

fn exchange(
    http: &impl Transport,
    form: Vec<(String, String)>,
    remember: bool,
) -> Result<(Grant, Option<String>), Error> {
    let start = Instant::now();
    let raw = http.send(Request::Token(form))?;
    let ticket: Ticket = serde_json::from_slice(&raw).map_err(|_| Error::Invalid)?;
    if ticket.token_type != "Bearer"
        || ticket.scope != SCOPE
        || !(1..=900).contains(&ticket.expires_in)
        || !opaque(&ticket.access_token)
        || ticket.refresh_token.as_ref().is_some_and(|token| {
            !remember || ticket.expires_in < 120 || !opaque(token) || token == &ticket.access_token
        })
    {
        return Err(Error::Invalid);
    }
    let grant = Grant {
        token: ticket.access_token,
        expiry: start + Duration::from_secs(ticket.expires_in.into()),
    };
    Ok((grant, ticket.refresh_token))
}

/// A rotation must return two distinct credentials, neither equal to the
/// consumed refresh token. Never use a refresh token as an orbit bearer.
fn renew(http: &impl Transport, refresh: &str) -> Result<(Grant, String), Error> {
    if !opaque(refresh) {
        return Err(Error::Invalid);
    }
    let (grant, rotated) = exchange(
        http,
        vec![
            ("grant_type".into(), "refresh_token".into()),
            ("client_id".into(), ID.into()),
            ("refresh_token".into(), refresh.into()),
        ],
        true,
    )?;
    let rotated = rotated.ok_or(Error::Invalid)?;
    if rotated == refresh || grant.token == refresh {
        return Err(Error::Invalid);
    }
    Ok((grant, rotated))
}

/// Sonexo revokes the whole device grant. An already revoked device also
/// receives HTTP 204, so repeating a successful sign-out is safe.
fn revoke_device(http: &impl Transport, refresh: &str) -> Result<(), Error> {
    if !opaque(refresh) {
        return Err(Error::Invalid);
    }
    http.send(Request::Revoke(refresh.to_owned())).map(|_| ())
}

fn fetch(http: &impl Transport, grant: &Grant) -> Result<Snapshot, Error> {
    if grant.expiry <= Instant::now() {
        return Err(Error::Rejected);
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Data {
        account: String,
        music: serde_json::Value,
    }
    let data: Data = serde_json::from_slice(&http.send(Request::Orbit(grant.token.clone()))?)
        .map_err(|_| Error::Invalid)?;
    if !opaque(&data.account) || !data.music.is_object() {
        return Err(Error::Invalid);
    }
    Ok(Snapshot {
        account: data.account,
        music: serde_json::to_vec(&data.music).map_err(|_| Error::Invalid)?,
    })
}

fn revoke(http: &impl Transport, grant: &Grant) -> Result<(), Error> {
    http.send(Request::Revoke(grant.token.clone())).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn closed_discovery_never_opens_a_browser() {
        struct Absent;
        impl Transport for Absent {
            fn send(&self, req: Request) -> Result<Vec<u8>, Error> {
                assert!(matches!(req, Request::Config));
                Ok(br#"{"version":1,"client_id":"sonexo-native","scope":"orbit.write","pkce":"S256"}"#.to_vec())
            }
        }
        assert!(matches!(
            connect(&Absent, |_| panic!(), &AtomicBool::new(false)),
            Err(Error::Unsupported)
        ));
        assert!(matches!(
            connect(&Absent, |_| panic!(), &AtomicBool::new(true)),
            Err(Error::Cancelled)
        ));
        assert_eq!(check_response(404, true, true), Err(Error::Unsupported));
        assert_eq!(check_response(200, true, false), Err(Error::Unsupported));
        assert_eq!(check_response(429, true, false), Err(Error::Limited(60)));
        assert_eq!(check_response(503, true, false), Err(Error::Network));
        assert_eq!(check_response(403, false, false), Err(Error::Network));
        assert_eq!(check_response(401, false, true), Err(Error::Rejected));
        assert_eq!(check_response(401, false, false), Err(Error::Rejected));
        assert_eq!(check_response(302, false, true), Err(Error::Invalid));
    }
    #[test]
    fn only_expected_callback_delivers_a_code() {
        let state = random().unwrap();
        let code = random().unwrap();
        let line = format!("GET /sonexo?state={state}&code={code} HTTP/1.1\r\n");
        assert_eq!(parse_callback(&line, &state), Some(Ok(code.clone())));
        for wrong in [
            line.replace("/sonexo?", "/?"),
            line.replace("GET", "POST"),
            line.replace(&state, "wrong"),
            line.replace("code=", "state=extra&code="),
            line.replace(&code, "empty"),
            line.replace("code=", "code=invalid&code="),
        ] {
            assert!(parse_callback(&wrong, &state).is_none());
        }
    }
}
