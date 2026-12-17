use super::*;
use http::request::Builder;

const HOST: &str = "www.sonexo.app";
const AUTH: &str = "/api/desktop/authorize";
const REDIRECT: &str = "http://127.0.0.1:49152/sonexo";
// RFC 7636 Appendix B
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const STATE: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

#[derive(Default)]
struct Host {
    revoked: bool,
}
impl Profiles for Host {
    fn session(&self, headers: &HeaderMap) -> Option<Session> {
        let binding = web::one(headers, "x-test-session")?;
        if self.revoked {
            return None;
        }
        Some(Session {
            account: STATE.into(),
            binding: binding.into(),
            google_linked: binding != "local",
        })
    }
    fn profile(&self, session: &Session) -> Option<Value> {
        (!self.revoked && session.binding == "user").then(|| {
            json!({
                "name":"private","sessions":["private"],"provider":"google",
                "orbit":[],"preferences":{"x":"private"}
            })
        })
    }
    fn sign_in_binding(&self, headers: &HeaderMap) -> Option<[u8; 32]> {
        web::one(headers, "x-test-guest").map(fingerprint)
    }
}

fn run(b: &mut Broker, req: Incoming) -> Outgoing {
    let response = b.handle(req, &Host::default());
    assert_eq!(response.headers()["cache-control"], "private, no-store");
    let is_form = response.status() == 200
        && response
            .headers()
            .get("content-type")
            .is_some_and(|value| value == "text/html; charset=utf-8");
    assert_eq!(
        response.headers()["referrer-policy"],
        if is_form {
            "strict-origin"
        } else {
            "no-referrer"
        }
    );
    response
}
fn req(r: Builder, body: &str) -> Incoming {
    r.header("host", HOST)
        .body(body.as_bytes().to_vec())
        .unwrap()
}
fn form(r: Builder, body: &str) -> Incoming {
    req(
        r.header("content-type", "application/x-www-form-urlencoded"),
        body,
    )
}
fn auth_uri() -> String {
    format!("{AUTH}?response_type=code&client_id={CLIENT}&scope={SCOPE}&redirect_uri={REDIRECT}&state={STATE}&code_challenge={CHALLENGE}&code_challenge_method=S256")
}
fn consent(b: &mut Broker) -> String {
    let r = run(
        b,
        req(
            Request::get(auth_uri()).header("x-test-session", "user"),
            "",
        ),
    );
    assert_eq!(r.status(), 200);
    assert_eq!(r.headers()["x-frame-options"], "DENY");
    csrf_field(&r)
}
fn csrf_field(page: &Outgoing) -> String {
    let html = std::str::from_utf8(page.body()).unwrap();
    let csrf = html
        .split_once("name=\"csrf\" value=\"")
        .unwrap()
        .1
        .split('"')
        .next()
        .unwrap();
    assert!(opaque(csrf));
    csrf.into()
}

fn guest_login(b: &mut Broker) -> String {
    let page = run(
        b,
        req(Request::get(auth_uri()).header("x-test-guest", "guest"), ""),
    );
    assert_eq!(page.status(), 200);
    let html = std::str::from_utf8(page.body()).unwrap();
    assert!(html.contains(r#"<form method="post" action="/api/desktop/sign-in">"#));
    assert!(!html.contains(STATE) && !html.contains(CHALLENGE) && !html.contains(REDIRECT));
    assert_eq!(html.matches("<input").count(), 1);
    assert!(!page.headers().contains_key("location"));
    csrf_field(&page)
}

fn sign_in_post(guest: &str, origin: &str, body: &str) -> Incoming {
    form(
        Request::post("/api/desktop/sign-in")
            .header("origin", origin)
            .header("x-test-guest", guest),
        body,
    )
}

#[test]
fn google_return_restarts_validated_consent_without_granting_access() {
    let mut b = Broker::new();
    let csrf = guest_login(&mut b);
    let login = sign_in_post("guest", ORIGIN, &format!("csrf={csrf}"));
    let host = Host::default();
    let path = b.take_sign_in(&login, &host).unwrap();
    assert!(b.take_sign_in(&login, &host).is_none());
    assert!(b.sign_ins.is_empty() && b.forms.is_empty() && b.codes.is_empty());
    let args: Authorize =
        serde_urlencoded::from_str(path.strip_prefix("/api/desktop/authorize?").unwrap()).unwrap();
    assert_eq!(args.state, STATE);
    assert_eq!(args.redirect_uri, REDIRECT);
    assert_eq!(args.code_challenge, CHALLENGE);
    assert!(path.contains("http%3A%2F%2F127.0.0.1%3A49152%2Fsonexo"));
    let page = run(
        &mut b,
        req(Request::get(path).header("x-test-session", "user"), ""),
    );
    assert_eq!(page.status(), 200);
    let html = std::str::from_utf8(page.body()).unwrap();
    for text in ["cada minuto", "15 minutos", "solo lectura"] {
        assert!(html.contains(text));
    }
    let consent_csrf = csrf_field(&page);
    assert_ne!(consent_csrf, csrf);
    assert!(b.codes.is_empty() && b.tokens.is_empty());
    assert_eq!(
        run(&mut b, decision(&csrf, "allow", ORIGIN, "user")).status(),
        403
    );
    let r = run(&mut b, decision(&consent_csrf, "allow", ORIGIN, "user"));
    assert_eq!(r.status(), 303);
    assert!(r.headers()["location"]
        .to_str()
        .unwrap()
        .starts_with(&format!("{REDIRECT}?state={STATE}&code=")));
}

#[test]
fn google_prompt_rejects_cross_origin_rebinding_tampering_and_expiry() {
    let mut b = Broker::new();
    let host = Host::default();
    for url in [
        auth_uri() + "&return=https://example.org/",
        auth_uri().replace(REDIRECT, "https://example.org/"),
    ] {
        assert_eq!(
            run(
                &mut b,
                req(Request::get(url).header("x-test-guest", "guest"), "")
            )
            .status(),
            400
        );
    }
    assert!(b.sign_ins.is_empty());
    let csrf = guest_login(&mut b);
    let body = format!("csrf={csrf}");
    for r in [
        sign_in_post("guest", "null", &body),
        sign_in_post("guest", "https://example.org", &body),
        sign_in_post("other", ORIGIN, &body),
        sign_in_post("guest", ORIGIN, &format!("{body}&return=//example.org")),
        sign_in_post("guest", ORIGIN, &format!("{body}&{body}")),
        form(
            Request::post("/api/desktop/sign-in").header("origin", ORIGIN),
            &body,
        ),
        form(
            Request::post(AUTH)
                .header("origin", ORIGIN)
                .header("x-test-guest", "guest"),
            &body,
        ),
    ] {
        assert!(b.take_sign_in(&r, &host).is_none());
    }
    let mut r = sign_in_post("guest", ORIGIN, &body);
    r.headers_mut()
        .insert("x-test-session", "user".parse().unwrap());
    assert!(b.take_sign_in(&r, &host).is_none());
    b.sign_ins.get_mut(&fingerprint(&csrf)).unwrap().expires = Instant::now();
    assert!(b
        .take_sign_in(&sign_in_post("guest", ORIGIN, &body), &host)
        .is_none());
    assert!(b.forms.is_empty() && b.codes.is_empty() && b.tokens.is_empty());
}
fn decision(csrf: &str, choice: &str, origin: &str, user: &str) -> Incoming {
    form(
        Request::post(AUTH)
            .header("x-test-session", user)
            .header("origin", origin),
        &format!("csrf={csrf}&decision={choice}"),
    )
}
fn code(b: &mut Broker) -> String {
    let csrf = consent(b);
    let r = run(b, decision(&csrf, "allow", ORIGIN, "user"));
    assert_eq!(r.status(), 303);
    let code = r.headers()["location"]
        .to_str()
        .unwrap()
        .strip_prefix(&format!("{REDIRECT}?state={STATE}&code="))
        .unwrap();
    assert!(opaque(code));
    code.into()
}
fn exchange(code: &str, verifier: &str, redirect: &str) -> Incoming {
    form(Request::post("/api/desktop/token"),&format!("grant_type=authorization_code&client_id={CLIENT}&code={code}&code_verifier={verifier}&redirect_uri={redirect}"))
}
fn token(b: &mut Broker) -> (String, String) {
    let c = code(b);
    let r = run(b, exchange(&c, VERIFIER, REDIRECT));
    assert_eq!(r.status(), 200);
    let data: Value = serde_json::from_slice(r.body()).unwrap();
    assert_eq!(data["expires_in"], 900);
    assert_eq!(data["scope"], SCOPE);
    let t = data["access_token"].as_str().unwrap();
    assert!(opaque(t));
    (c, t.into())
}
fn orbit(t: &str) -> Incoming {
    req(
        Request::get("/api/desktop/orbit").header("authorization", format!("Bearer {t}")),
        "",
    )
}

#[test]
fn host_and_authorization_are_pinned() {
    let mut b = Broker::new();
    let config = "/api/desktop/config";
    let r = run(&mut b, req(Request::get(config), ""));
    assert_eq!(
        serde_json::from_slice::<Value>(r.body()).unwrap(),
        json!({"client_id":CLIENT,"scope":SCOPE,"version":1,"pkce":"S256"})
    );
    for uri in [
        "http://www.sonexo.app/api/desktop/config",
        "https://example.org/api/desktop/config",
        "/api/desktop/config?client=foo",
    ] {
        assert_eq!(run(&mut b, req(Request::get(uri), "")).status(), 400);
    }
    assert_eq!(
        run(
            &mut b,
            req(Request::get(config).header("host", "elsewhere.invalid"), "")
        )
        .status(),
        400
    );
    assert_eq!(run(&mut b, req(Request::get(auth_uri()), "")).status(), 401);
    assert_eq!(
        run(
            &mut b,
            req(
                Request::get(auth_uri()).header("x-test-session", "local"),
                ""
            )
        )
        .status(),
        403
    );
    for uri in [
        auth_uri().replace("S256", "plain"),
        auth_uri().replace("orbit.read", "orbit.write"),
        auth_uri().replace(CLIENT, "different"),
        auth_uri().replace(CHALLENGE, "wrong"),
        auth_uri().replace("state=", "state=x&state="),
        auth_uri() + "&redirect_uri=other",
    ] {
        assert_eq!(
            run(
                &mut b,
                req(Request::get(uri).header("x-test-session", "user"), "")
            )
            .status(),
            400
        );
    }
    for uri in [
        "http://localhost:34000/sonexo",
        "http://127.0.0.1:04444/sonexo",
        "http://127.0.0.1:80/sonexo",
        "http://127.0.0.1:4444/sonexo/",
        "http://127.0.0.1:99999/sonexo",
        "http://127.0.0.1:4444@elsewhere.invalid/sonexo",
        "http://127.0.0.1:12345/sonexo?x",
    ] {
        assert_eq!(
            run(
                &mut b,
                req(
                    Request::get(auth_uri().replace(REDIRECT, uri))
                        .header("x-test-session", "user"),
                    ""
                )
            )
            .status(),
            400
        );
    }
    assert!(b.forms.is_empty());
}

#[test]
fn csrf_session_origin_denial_and_replay() {
    let mut b = Broker::new();
    let csrf = consent(&mut b);
    for r in [
        decision(&csrf, "allow", ORIGIN, "other"),
        decision(&csrf, "allow", "https://example.org", "user"),
        decision(&csrf, "invalid", ORIGIN, "user"),
        decision(STATE, "allow", ORIGIN, "user"),
    ] {
        assert_eq!(run(&mut b, r).status(), 403);
    }
    let r = run(&mut b, decision(&csrf, "deny", ORIGIN, "user"));
    assert_eq!(r.status(), 303);
    assert_eq!(
        r.headers()["location"],
        format!("{REDIRECT}?state={STATE}&error=access_denied")
    );
    assert_eq!(
        run(&mut b, decision(&csrf, "allow", ORIGIN, "user")).status(),
        403
    );
    assert!(b.codes.is_empty());
}

#[test]
fn single_use_requires_pkce_and_identical_redirect() {
    let mut b = Broker::new();
    let c = code(&mut b);
    assert_eq!(run(&mut b, exchange(&c, STATE, REDIRECT)).status(), 400);
    assert_eq!(run(&mut b, exchange(&c, VERIFIER, REDIRECT)).status(), 400);
    let c = code(&mut b);
    assert_eq!(
        run(
            &mut b,
            exchange(&c, VERIFIER, "http://127.0.0.1:30414/sonexo")
        )
        .status(),
        400
    );
    let (c, t) = token(&mut b);
    assert_eq!(run(&mut b, exchange(&c, VERIFIER, REDIRECT)).status(), 400);
    assert_eq!(run(&mut b, orbit(&t)).status(), 401);
}

#[test]
fn waits_require_current_session_and_expire() {
    let mut b = Broker::new();
    let csrf = consent(&mut b);
    b.forms.get_mut(&fingerprint(&csrf)).unwrap().expires = Instant::now();
    assert_eq!(
        run(&mut b, decision(&csrf, "allow", ORIGIN, "user")).status(),
        403
    );
    let c = code(&mut b);
    b.codes.get_mut(&fingerprint(&c)).unwrap().expires = Instant::now();
    assert_eq!(run(&mut b, exchange(&c, VERIFIER, REDIRECT)).status(), 400);
    let c = code(&mut b);
    let logged_out = Host { revoked: true };
    assert_eq!(
        b.handle(exchange(&c, VERIFIER, REDIRECT), &logged_out)
            .status(),
        400
    );
    let (_, t) = token(&mut b);
    b.tokens.get_mut(&fingerprint(&t)).unwrap().expires = Instant::now();
    assert_eq!(run(&mut b, orbit(&t)).status(), 401);
    let (_, t) = token(&mut b);
    assert_eq!(b.handle(orbit(&t), &logged_out).status(), 401);
    assert_eq!(run(&mut b, orbit(&t)).status(), 401);
}

#[test]
fn bearer_only_minimal_music_and_revocation() {
    let mut b = Broker::new();
    let (_, t) = token(&mut b);
    let r = run(&mut b, orbit(&t));
    assert_eq!(r.status(), 200);
    assert_eq!(
        serde_json::from_slice::<Value>(r.body()).unwrap(),
        json!({
            "account":STATE,"music":{"version":1,"orbit":[],"saved":[],"albums":[],"playlists":[]}
        })
    );
    let mut ambiguous = orbit(&t);
    ambiguous
        .headers_mut()
        .append("authorization", "Bearer extra".parse().unwrap());
    assert_eq!(run(&mut b, ambiguous).status(), 401);
    assert_eq!(
        run(
            &mut b,
            req(
                Request::get("/api/desktop/orbit").header("x-test-session", "user"),
                ""
            )
        )
        .status(),
        401
    );
    for _ in 0..2 {
        let revoke = req(
            Request::post("/api/desktop/revoke").header("authorization", format!("Bearer {t}")),
            "",
        );
        assert_eq!(run(&mut b, revoke).status(), 204);
    }
    assert_eq!(run(&mut b, orbit(&t)).status(), 401);
}
