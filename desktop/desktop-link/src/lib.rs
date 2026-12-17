//! Proposed Sonexo web host adapter. Mount behind the official TLS origin only.
//! Keep one shared broker per host and serialize calls. For multiple instances
//! use shared storage with the same expiry and atomic take semantics. Enforce
//! body size and request rate limits at ingress, before buffering or routing.
#![forbid(unsafe_code)]

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
pub use http;
use http::{HeaderMap, Request, Response, StatusCode};
use ring::{
    digest,
    rand::{SecureRandom, SystemRandom},
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

mod projection;
mod web;

const CLIENT: &str = "sonexo-native";
const SCOPE: &str = "orbit.read";
const ORIGIN: &str = "https://www.sonexo.app";
const LIMIT: usize = 4096;
const TOKEN_SECONDS: u64 = 900;

/// Produced by the official host after authenticating the browser. The stable
/// per-account ID is a 32-byte pairwise pseudonym encoded as unpadded base64url.
/// The binding identifies one session on the server. Never put a cookie, Google
/// token, or other usable credential in either field.
#[derive(Clone, PartialEq, Eq)]
pub struct Session {
    pub account: String,
    pub binding: String,
    pub google_linked: bool,
}

/// Integrate with the same private store as Sonexo's web profile endpoint.
pub trait Profiles {
    /// Validate the browser's Sonexo session, including expiry and account links.
    fn session(&self, headers: &HeaderMap) -> Option<Session>;
    /// Load a fresh profile for the exact binding. Return None on logout,
    /// expiry, revoked access, account deletion or Google unlinking.
    fn profile(&self, session: &Session) -> Option<Value>;
    /// Opt into the site's Google sign-in route. Return a noncredential,
    /// unpredictable binding for this anonymous browser, stable across the
    /// authorization GET and sign-in POST. The host owns pre-login sessions.
    fn sign_in_binding(&self, _headers: &HeaderMap) -> Option<[u8; 32]> {
        None
    }
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Authorize {
    client_id: String,
    response_type: String,
    scope: String,
    redirect_uri: String,
    state: String,
    code_challenge_method: String,
    code_challenge: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SignIn {
    csrf: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Decision {
    csrf: String,
    decision: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Exchange {
    client_id: String,
    grant_type: String,
    redirect_uri: String,
    code: String,
    code_verifier: String,
}

type Key = [u8; 32];

fn fingerprint(value: &str) -> Key {
    let mut key = [0; 32];
    key.copy_from_slice(digest::digest(&digest::SHA256, value.as_bytes()).as_ref());
    key
}

fn nonce() -> Result<String, Failure> {
    let mut data = [0; 32];
    SystemRandom::new()
        .fill(&mut data)
        .map_err(|_| Failure::Unavailable)?;
    Ok(URL_SAFE_NO_PAD.encode(data))
}

fn opaque(value: &str) -> bool {
    value.len() == 43
        && URL_SAFE_NO_PAD
            .decode(value)
            .is_ok_and(|bytes| bytes.len() == 32)
}

// Only a canonical loopback URI with an explicit unprivileged port is accepted.
// Compare the entire value again when redeeming the authorization code.
fn loopback(uri: &str) -> bool {
    let Some(port) = uri
        .strip_prefix("http://127.0.0.1:")
        .and_then(|s| s.strip_suffix("/sonexo"))
    else {
        return false;
    };
    port.parse::<u16>()
        .is_ok_and(|p| p >= 1024 && port == p.to_string())
}

struct Pending {
    session: Session,
    redirect: String,
    challenge: String,
}

struct Access {
    session: Session,
    code: Key,
}

struct Ticket<T> {
    expires: Instant,
    data: T,
}

impl<T> Ticket<T> {
    fn new(data: T, seconds: u64) -> Self {
        Self {
            expires: Instant::now() + Duration::from_secs(seconds),
            data,
        }
    }
}

/// Short-lived state only. Raw bearer tokens, codes and consent handles are
/// never stored. All transitions require exclusive access through &mut self.
#[derive(Default)]
pub struct Broker {
    sign_ins: HashMap<Key, Ticket<(Key, String)>>,
    forms: HashMap<Key, Ticket<(Pending, String)>>,
    codes: HashMap<Key, Ticket<Pending>>,
    tokens: HashMap<Key, Ticket<Access>>,
}

type Incoming = Request<Vec<u8>>;
type Outgoing = Response<Vec<u8>>;
type Outcome = Result<Outgoing, Failure>;

enum Failure {
    Invalid,
    Forbidden,
    InvalidGrant,
    InvalidToken,
    Unavailable,
}

impl Broker {
    pub fn new() -> Self {
        Self::default()
    }

    /// Requests must enter via the pinned TLS authority. The host must not
    /// expose this handler through other origins or log private URLs or bodies.
    pub fn handle(&mut self, request: Incoming, profiles: &impl Profiles) -> Outgoing {
        let now = Instant::now();
        self.sign_ins.retain(|_, t| t.expires > now);
        self.forms.retain(|_, t| t.expires > now);
        self.codes.retain(|_, t| t.expires > now);
        self.tokens.retain(|_, t| t.expires > now);
        web::finish(self.dispatch(request, profiles))
    }

    /// Call from the optional site's POST /api/desktop/sign-in handler,
    /// instead of handle(). On success, keep this relative path server-side
    /// in the site's login transaction. Return the browser there only after
    /// the site authenticates it. This never grants access or starts OAuth.
    pub fn take_sign_in(
        &mut self,
        request: &Request<Vec<u8>>,
        profiles: &impl Profiles,
    ) -> Option<String> {
        web::validate(request).ok()?;
        let headers = request.headers();
        if request.method() != "POST"
            || request.uri().path() != "/api/desktop/sign-in"
            || web::one(headers, "origin") != Some(ORIGIN)
            || profiles.session(headers).is_some()
        {
            return None;
        }
        let form: SignIn = web::form(request).ok()?;
        if !opaque(&form.csrf) {
            return None;
        }
        let id = fingerprint(&form.csrf);
        let ticket = self.sign_ins.get(&id)?;
        if ticket.data.0 != profiles.sign_in_binding(headers)? || ticket.expires <= Instant::now() {
            return None;
        }
        let (_, path) = self.sign_ins.remove(&id)?.data;
        Some(path)
    }

    fn at_capacity(&self) -> bool {
        self.sign_ins.len() + self.forms.len() + self.codes.len() + self.tokens.len() >= LIMIT
    }

    fn dispatch(&mut self, request: Incoming, profiles: &impl Profiles) -> Outcome {
        web::validate(&request)?;
        let headers = request.headers();
        match (request.method().as_str(), request.uri().path()) {
            ("GET", "/api/desktop/config") => Ok(web::json(json!({
                "version":1,"client_id":CLIENT,"scope":SCOPE,"pkce":"S256"
            }))),
            ("GET", "/api/desktop/authorize") => {
                let args = serde_urlencoded::from_str(request.uri().query().unwrap_or_default())
                    .map_err(|_| Failure::Invalid)?;
                self.consent(args, headers, profiles)
            }
            ("POST", "/api/desktop/authorize") => {
                self.decide(web::form(&request)?, headers, profiles)
            }
            ("POST", "/api/desktop/token") => self.exchange(web::form(&request)?, profiles),
            ("GET", "/api/desktop/orbit") => {
                let key = web::bearer(headers)?;
                let grant = &self.tokens.get(&key).ok_or(Failure::InvalidToken)?.data;
                let Some(row) = profiles.profile(&grant.session) else {
                    self.tokens.remove(&key);
                    return Err(Failure::InvalidToken);
                };
                let music = projection::project(&row).map_err(|_| Failure::Unavailable)?;
                Ok(web::json(
                    json!({"account":grant.session.account,"music":music}),
                ))
            }
            ("POST", "/api/desktop/revoke") if request.body().is_empty() => {
                self.tokens.remove(&web::bearer(headers)?);
                Ok(Response::builder()
                    .status(StatusCode::NO_CONTENT)
                    .body(vec![])
                    .unwrap())
            }
            _ => Err(Failure::Invalid),
        }
    }

    fn consent(
        &mut self,
        args: Authorize,
        headers: &HeaderMap,
        profiles: &impl Profiles,
    ) -> Outcome {
        if args.client_id != CLIENT
            || args.scope != SCOPE
            || args.response_type != "code"
            || args.code_challenge_method != "S256"
            || !opaque(&args.state)
            || !opaque(&args.code_challenge)
            || !loopback(&args.redirect_uri)
        {
            return Err(Failure::Invalid);
        }
        let Some(session) = profiles.session(headers) else {
            let Some(binding) = profiles.sign_in_binding(headers) else {
                return Ok(web::sign_in(false));
            };
            if self.at_capacity() {
                return Err(Failure::Unavailable);
            }
            // Rebuild only from validated fields. No caller-supplied return URL.
            let query = serde_urlencoded::to_string(&args).map_err(|_| Failure::Invalid)?;
            let path = format!("/api/desktop/authorize?{query}");
            let csrf = nonce()?;
            self.sign_ins
                .insert(fingerprint(&csrf), Ticket::new((binding, path), 120));
            return Ok(web::start_sign_in(&csrf));
        };
        if !session.google_linked {
            return Ok(web::sign_in(true));
        }
        if !opaque(&session.account)
            || session.binding.is_empty()
            || session.binding.len() > 256
            || self.at_capacity()
        {
            return Err(Failure::Unavailable);
        }
        let csrf = nonce()?;
        let page = web::consent(&csrf, &session.account, &args.redirect_uri);
        let pending = Pending {
            session,
            redirect: args.redirect_uri,
            challenge: args.code_challenge,
        };
        self.forms
            .insert(fingerprint(&csrf), Ticket::new((pending, args.state), 120));
        Ok(page)
    }

    fn decide(&mut self, form: Decision, headers: &HeaderMap, profiles: &impl Profiles) -> Outcome {
        if web::one(headers, "origin") != Some(ORIGIN)
            || !matches!(form.decision.as_str(), "allow" | "deny")
            || !opaque(&form.csrf)
        {
            return Err(Failure::Forbidden);
        }
        let session = profiles.session(headers).ok_or(Failure::Forbidden)?;
        let id = fingerprint(&form.csrf);
        let ticket = self.forms.get(&id).ok_or(Failure::Forbidden)?;
        if ticket.data.0.session != session || ticket.expires <= Instant::now() {
            return Err(Failure::Forbidden);
        }
        let (pending, state) = self.forms.remove(&id).unwrap().data;
        let mut location = format!("{}?state={state}", pending.redirect);
        if form.decision == "allow" {
            let code = nonce()?;
            self.codes
                .insert(fingerprint(&code), Ticket::new(pending, 60));
            location.push_str(&format!("&code={code}"));
        } else {
            location.push_str("&error=access_denied");
        }
        Ok(Response::builder()
            .status(StatusCode::SEE_OTHER)
            .header("location", location)
            .body(vec![])
            .unwrap())
    }

    fn exchange(&mut self, form: Exchange, profiles: &impl Profiles) -> Outcome {
        if form.client_id != CLIENT
            || form.grant_type != "authorization_code"
            || !opaque(&form.code)
            || !(43..=128).contains(&form.code_verifier.len())
            || !form
                .code_verifier
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'.' | b'_' | b'~'))
        {
            return Err(Failure::Invalid);
        }
        let id = fingerprint(&form.code);
        let Some(ticket) = self.codes.remove(&id) else {
            // Reuse also invalidates the token previously issued from this code.
            self.tokens.retain(|_, slot| slot.data.code != id);
            return Err(Failure::InvalidGrant);
        };
        let pending = ticket.data;
        if pending.redirect != form.redirect_uri
            || pending.challenge != URL_SAFE_NO_PAD.encode(fingerprint(&form.code_verifier))
            || profiles.profile(&pending.session).is_none()
            || ticket.expires <= Instant::now()
        {
            return Err(Failure::InvalidGrant);
        }
        let token = nonce()?;
        self.tokens.insert(
            fingerprint(&token),
            Ticket::new(
                Access {
                    session: pending.session,
                    code: id,
                },
                TOKEN_SECONDS,
            ),
        );
        Ok(web::json(
            json!({"access_token":token,"token_type":"Bearer","expires_in":TOKEN_SECONDS,"scope":SCOPE}),
        ))
    }
}

#[cfg(test)]
mod tests;
