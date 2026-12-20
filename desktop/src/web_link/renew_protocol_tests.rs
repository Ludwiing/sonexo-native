//! Proposed extension to the v1 desktop contract. No public requests or
//! credentials. Exercise the real callback listener with a local test client.
use super::*;
use serde_json::{json, Value};
use std::{cell::Cell, collections::HashMap, net::TcpStream};

struct Site<F>(F);
impl<F: Fn(Request) -> Result<Vec<u8>, Error>> Transport for Site<F> {
    fn send(&self, req: Request) -> Result<Vec<u8>, Error> {
        self.0(req)
    }
}

fn ticket() -> Value {
    json!({
        "token_type":"Bearer", "scope":SCOPE, "expires_in":900,
        "access_token":random().unwrap(), "refresh_token":random().unwrap()
    })
}

#[test]
fn remember_requires_explicit_v1_capability() {
    let mut config = json!({"version":1,"scope":SCOPE,"client_id":ID,"pkce":"S256"});
    let probe = |value: &Value| {
        capabilities(&Site(|req| {
            assert!(matches!(req, Request::Config));
            Ok(value.to_string().into_bytes())
        }))
    };
    assert_eq!(probe(&config), Ok(false));
    config["refresh_token_rotation"] = json!(false);
    assert_eq!(probe(&config), Ok(false));
    config["refresh_token_rotation"] = json!(true);
    assert_eq!(probe(&config), Ok(true));
    for (field, value) in [
        ("scope", json!("orbit.write")),
        ("pkce", json!("plain")),
        ("version", json!(2)),
        ("client_id", json!("unknown")),
        ("refresh_token_rotation", json!("true")),
    ] {
        let mut wrong = config.clone();
        wrong[field] = value;
        assert_eq!(probe(&wrong), Err(Error::Unsupported));
    }
}

fn callback(
    address: &str,
    remember: bool,
    code: &str,
    expected: &Cell<Option<(String, String)>>,
) -> Result<(), String> {
    let url = Url::parse(address).unwrap();
    assert_eq!(url.origin().ascii_serialization(), "https://www.sonexo.app");
    assert_eq!(url.path(), "/api/desktop/authorize");
    let pairs = url.query_pairs().collect::<HashMap<_, _>>();
    assert_eq!(pairs.len(), 7 + usize::from(remember));
    assert_eq!(pairs["scope"], SCOPE);
    assert_eq!(pairs["client_id"], ID);
    assert_eq!(pairs["response_type"], "code");
    assert_eq!(pairs["code_challenge_method"], "S256");
    assert_eq!(
        pairs.get("access_type").map(|s| s.as_ref()),
        remember.then_some("offline")
    );
    let redirect = &pairs["redirect_uri"];
    let target = Url::parse(redirect).unwrap();
    assert_eq!(target.host_str(), Some("127.0.0.1"));
    assert_eq!(target.path(), "/sonexo");
    expected.set(Some((
        redirect.to_string(),
        pairs["code_challenge"].to_string(),
    )));
    let port = target.port().unwrap();
    let mut stream = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port)).unwrap();
    let state = &pairs["state"];
    write!(
        stream,
        "GET /sonexo?code={code}&state={state} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
    )
    .unwrap();
    Ok(())
}

#[test]
fn pkce_callback_accepts_temporary_or_rotating_consent() {
    for (remember, issued) in [(false, false), (true, false), (true, true), (false, true)] {
        let mut response = ticket();
        if !issued {
            response.as_object_mut().unwrap().remove("refresh_token");
        }
        let code = random().unwrap();
        let expected = Cell::new(None);
        let site = Site(|req| {
            let Request::Token(fields) = req else {
                panic!("expected a token exchange")
            };
            assert_eq!(fields.len(), 5);
            let fields = fields.into_iter().collect::<HashMap<_, _>>();
            let (redirect, digest) = expected.take().unwrap();
            assert_eq!(fields["client_id"], ID);
            assert_eq!(fields["grant_type"], "authorization_code");
            assert_eq!(fields["code"], code);
            assert_eq!(fields["redirect_uri"], redirect);
            assert_eq!(challenge(&fields["code_verifier"]), digest);
            Ok(response.to_string().into_bytes())
        });
        let reply = authorize_device(
            &site,
            |url| callback(url, remember, &code, &expected),
            &AtomicBool::new(false),
            remember,
        );
        if issued && !remember {
            assert!(matches!(reply, Err(Error::Invalid)));
        } else {
            let (grant, token) = reply.unwrap();
            assert!(response["access_token"] == grant.token);
            assert!(response["refresh_token"].as_str() == token.as_deref());
        }
    }
}

#[test]
fn cancellation_during_exchange_revokes_the_issued_device() {
    let stop = AtomicBool::new(false);
    let response = ticket();
    let revoked = Cell::new(false);
    let site = Site(|req| match req {
        Request::Token(_) => {
            stop.store(true, Ordering::Release);
            Ok(response.to_string().into_bytes())
        }
        Request::Revoke(token) => {
            assert!(response["refresh_token"] == token);
            revoked.set(true);
            Ok(vec![])
        }
        _ => panic!("unexpected request"),
    });
    let result = authorize_device(
        &site,
        |url| callback(url, true, &random().unwrap(), &Cell::new(None)),
        &stop,
        true,
    );
    assert!(matches!(result, Err(Error::Cancelled)));
    assert!(revoked.get());
}

#[test]
fn renewal_rotates_without_browser_and_revokes_only_the_new_device_token() {
    let old = random().unwrap();
    let mut reply = ticket();
    reply["expires_in"] = json!(120);
    let revoked = Cell::new(0);
    let site = Site(|req| match req {
        Request::Token(fields) => {
            assert_eq!(fields.len(), 3);
            let fields = fields.into_iter().collect::<HashMap<_, _>>();
            assert_eq!(fields["grant_type"], "refresh_token");
            assert_eq!(fields["client_id"], ID);
            assert!(fields["refresh_token"] == old);
            Ok(reply.to_string().into_bytes())
        }
        Request::Revoke(token) => {
            assert!(reply["refresh_token"] == token);
            revoked.set(revoked.get() + 1);
            Ok(vec![])
        }
        _ => panic!("unexpected request"),
    });
    let (grant, token) = renew(&site, &old).unwrap();
    assert!(reply["access_token"] == grant.token);
    assert!(reply["refresh_token"] == token);
    assert!(grant.expiry <= Instant::now() + Duration::from_secs(120));
    revoke_device(&site, &token).unwrap();
    revoke_device(&site, &token).unwrap();
    assert_eq!(revoked.get(), 2);
}

#[test]
fn malformed_or_replayed_tickets_are_never_usable() {
    let old = random().unwrap();
    let valid = ticket();
    for (field, value) in [
        ("access_token", json!(old)),
        ("refresh_token", json!(old)),
        ("refresh_token", valid["access_token"].clone()),
        ("refresh_token", Value::Null),
        ("refresh_token", json!("bad")),
        ("access_token", json!("bad")),
        ("expires_in", json!(119)),
        ("expires_in", json!(901)),
        ("token_type", json!("Basic")),
        ("scope", json!("orbit.write")),
        ("unexpected", json!(true)),
    ] {
        let mut wrong = valid.clone();
        wrong[field] = value;
        assert!(matches!(
            renew(&Site(|_| Ok(wrong.to_string().into_bytes())), &old),
            Err(Error::Invalid)
        ));
    }
    let mut missing = valid;
    missing.as_object_mut().unwrap().remove("refresh_token");
    assert!(matches!(
        renew(&Site(|_| Ok(missing.to_string().into_bytes())), &old),
        Err(Error::Invalid)
    ));
    let no_transport = Site(|_| panic!("invalid credentials must never leave the device"));
    assert!(matches!(renew(&no_transport, "bad"), Err(Error::Invalid)));
    assert_eq!(revoke_device(&no_transport, "bad"), Err(Error::Invalid));
    for failure in [Error::Network, Error::Rejected, Error::Limited(75)] {
        let offline = Site(|_| Err(failure));
        assert!(matches!(renew(&offline, &old), Err(e) if e == failure));
        assert_eq!(revoke_device(&offline, &old), Err(failure));
    }
}
