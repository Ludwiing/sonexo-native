//! Use the same Rust handlers on both sides. Only the browser's return to the
//! desktop uses a socket. No external requests, credentials or profiles.
use super::{connect, fetch, revoke, Error, Grant, Request, Transport};
use crate::{sync_model, Library, Profile};
use serde_json::{json, Value};
use sonexo_desktop_link::{http, Broker, Profiles, Session};
use std::{
    io::{Read, Write},
    net::TcpStream,
    sync::{atomic::AtomicBool, Mutex},
};

const HOST: &str = "www.sonexo.app";
const ORIGIN: &str = "https://www.sonexo.app";
const FORM: &str = "application/x-www-form-urlencoded";
const ACCOUNT: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

struct TestProfiles;
impl Profiles for TestProfiles {
    fn session(&self, headers: &http::HeaderMap) -> Option<Session> {
        (headers.get("cookie")? == "test=browser").then(|| Session {
            account: ACCOUNT.to_owned(),
            binding: "fixture-session".into(),
            google_linked: true,
        })
    }

    fn profile(&self, session: &Session) -> Option<Value> {
        assert_eq!(session.account, ACCOUNT);
        assert_eq!(session.binding, "fixture-session");
        Some(json!({
            "name": "private-profile", "batchKey":"private-batch",
            "sessions":[{"id":"private-session"}],
            "orbit":[{"key":"private-key","track":["1122775993","The Scientist"],
                      "liked":true,"plays":24,"searches":3}],
            "preferences":{
                "language":"private-setting",
                "saved":[{"a":"1440838039","t":"Let It Happen"}],
                "playlists":[{"id":"private-id","title":"Road trip",
                    "tracks":[["1122775993","The Scientist"],["1440838039","Let It Happen"]]}]
            }
        }))
    }
}

pub(super) struct Site(pub(super) Mutex<Broker>);
impl Site {
    fn handle(&self, builder: http::request::Builder, body: Vec<u8>) -> http::Response<Vec<u8>> {
        let req = builder.header("host", HOST).body(body).unwrap();
        self.0.lock().unwrap().handle(req, &TestProfiles)
    }

    // The authenticated browser, never the native client, approves the request.
    fn consent(&self, address: &str, decision: &str) -> url::Url {
        let url = url::Url::parse(address).unwrap();
        assert_eq!(url.origin().ascii_serialization(), ORIGIN);
        assert_eq!(url.path(), "/api/desktop/authorize");
        let page = self.handle(
            http::Request::get(&url[url::Position::BeforePath..]).header("cookie", "test=browser"),
            vec![],
        );
        assert_eq!(page.status(), 200);
        let html = std::str::from_utf8(page.body()).unwrap();
        let csrf = html
            .split_once("name=\"csrf\" value=\"")
            .unwrap()
            .1
            .split('"')
            .next()
            .unwrap();
        let body = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("csrf", csrf)
            .append_pair("decision", decision)
            .finish();
        let reply = self.handle(
            http::Request::post(url.path())
                .header("origin", ORIGIN)
                .header("content-type", FORM)
                .header("cookie", "test=browser"),
            body.into_bytes(),
        );
        assert_eq!(reply.status(), 303);
        let target = url::Url::parse(reply.headers()["location"].to_str().unwrap()).unwrap();
        assert_eq!(target.scheme(), "http");
        assert_eq!(target.host_str(), Some("127.0.0.1"));
        assert_eq!(target.path(), "/sonexo");
        assert!(!target.as_str().contains("access_token"));
        target
    }

    pub(super) fn link(&self, decision: &str) -> Result<Grant, Error> {
        std::thread::scope(|scope| {
            connect(
                self,
                |address| {
                    let callback = self.consent(address, decision);
                    scope.spawn(move || visit_callback(callback));
                    Ok(())
                },
                &AtomicBool::new(false),
            )
        })
    }
}

fn visit_callback(callback: url::Url) {
    let port = callback.port().unwrap();
    let mut stream = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port)).unwrap();
    stream
        .set_read_timeout(Some(std::time::Duration::from_secs(5)))
        .unwrap();
    let path = &callback[url::Position::BeforePath..];
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    )
    .unwrap();
    let mut response = [0u8; 5];
    stream.read_exact(&mut response).unwrap();
    assert_eq!(&response, b"HTTP/");
}

impl Transport for Site {
    fn send(&self, request: Request) -> Result<Vec<u8>, Error> {
        let (builder, body) = match request {
            Request::Config => (http::Request::get("/api/desktop/config"), vec![]),
            Request::Token(fields) => {
                let form = url::form_urlencoded::Serializer::new(String::new())
                    .extend_pairs(fields)
                    .finish();
                (
                    http::Request::post("/api/desktop/token").header("content-type", FORM),
                    form.into_bytes(),
                )
            }
            Request::Orbit(token) => (
                http::Request::get("/api/desktop/orbit")
                    .header("authorization", format!("Bearer {token}")),
                vec![],
            ),
            Request::Revoke(token) => (
                http::Request::post("/api/desktop/revoke")
                    .header("authorization", format!("Bearer {token}")),
                vec![],
            ),
        };
        let reply = self.handle(builder, body);
        if !reply.status().is_success() {
            return Err(Error::Rejected);
        }
        assert!(!String::from_utf8_lossy(reply.body()).contains("private-"));
        Ok(reply.into_body())
    }
}

#[test]
fn consent_read_merge_again_and_revoke() {
    let site = Site(Mutex::new(Broker::new()));
    let grant = site.link("allow").unwrap();
    let mut db = Library::new(Profile::default());
    let i = db.search("The Scientist Coldplay")[0];
    let j = db.search("Let It Happen Tame Impala")[0];
    db.stat_mut(i).searches = 7;
    for _ in 0..2 {
        let snapshot = fetch(&site, &grant).unwrap();
        assert_eq!(snapshot.account, ACCOUNT);
        let preview = sync_model::parse(&snapshot.music, &db).unwrap();
        assert_eq!((preview.songs, preview.skipped), (2, 0));
        preview.apply(&mut db);
        assert_eq!(db.orbit().len(), 2);
        assert!(db.stat(i).liked && db.stat(j).saved);
        assert_eq!((db.stat(i).plays, db.stat(i).searches), (24, 7));
        assert_eq!(db.p.lists.len(), 1);
        assert_eq!(db.p.lists[0].ids.len(), 2);
        db = Library::new(db.snapshot());
    }
    revoke(&site, &grant).unwrap();
    assert!(matches!(fetch(&site, &grant), Err(Error::Rejected)));
}

#[test]
fn browser_refusal_does_not_issue_a_grant() {
    let site = Site(Mutex::new(Broker::new()));
    assert!(matches!(site.link("deny"), Err(Error::Cancelled)));
}
