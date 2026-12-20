//! The native profile, event queue and keychain adapter are exercised together.
//! Only the credential backend and HTTPS peer are in memory.
use super::tests::{fixture, profile_text};
use super::*;
use serde_json::{json, Value};
use std::cell::Cell;

#[derive(Default)]
struct Site {
    generation: Cell<u32>,
    revoked: Cell<bool>,
    foreign: Cell<bool>,
    unavailable: Cell<bool>,
    deny_read: Cell<bool>,
    plays: Cell<u32>,
}
impl Site {
    fn secret(&self, role: &str) -> String {
        challenge(&format!("{}-{}", role, self.generation.get()))
    }
    fn access(&self) -> Arc<Grant> {
        Arc::new(Grant {
            token: self.secret("access"),
            expiry: Instant::now() + Duration::from_secs(900),
        })
    }
}
impl Transport for Site {
    fn send(&self, request: Request) -> Result<Vec<u8>, Error> {
        let value = match request {
            Request::Config => json!({"version":1,"client_id":ID,"scope":SCOPE,"pkce":"S256",
                "refresh_token_rotation":!self.unavailable.get()}),
            Request::Token(fields) => {
                assert_eq!(fields.len(), 3);
                assert!(fields.contains(&("grant_type".into(), "refresh_token".into())));
                assert!(fields.contains(&("client_id".into(), ID.into())));
                assert!(fields.contains(&("refresh_token".into(), self.secret("refresh"))));
                if self.revoked.get() {
                    return Err(Error::Rejected);
                }
                self.generation.set(self.generation.get() + 1);
                json!({"token_type":"Bearer","expires_in":900,"scope":SCOPE,
                    "access_token":self.secret("access"),"refresh_token":self.secret("refresh")})
            }
            Request::Orbit(token) => {
                if self.revoked.get() || self.deny_read.get() || token != self.secret("access") {
                    return Err(Error::Rejected);
                }
                let account = challenge(if self.foreign.get() { "other" } else { "demo" });
                let snapshot = super::super::tests::music(&account);
                let mut music: Value = serde_json::from_slice(&snapshot.music).unwrap();
                music["orbit"][0]["plays"] = json!(self.plays.get().max(24));
                json!({"account":account,"music":music})
            }
            Request::Revoke(token) => {
                assert_eq!(token, self.secret("refresh"));
                self.revoked.set(true);
                return Ok(Vec::new());
            }
        };
        Ok(serde_json::to_vec(&value).unwrap())
    }
}

fn paired() -> (egui::Context, Sonexo, Site, Device) {
    let (ctx, mut app) = fixture();
    let site = Site::default();
    let event = finish_pairing(
        &site,
        site.access(),
        Some(site.secret("refresh")),
        None,
        &AtomicBool::new(false),
    )
    .unwrap();
    let (tx, rx) = mpsc::channel();
    app.web_link.joining = true;
    app.web_link.job = Some(Job {
        pairing: None,
        rx,
        stop: Arc::new(AtomicBool::new(false)),
        status: ("", ""),
    });
    assert!(tx.send(event).is_ok());
    app.tick_web_music(&ctx);
    assert!(app.web_link.linked());
    let device = Device::from_profile(&app.db.p).unwrap().unwrap();
    assert!(app.db.p.web_baseline.is_some());
    assert_eq!(
        store::load(&device.slot, &device.owner).unwrap(),
        Some(site.secret("refresh"))
    );
    (ctx, app, site, device)
}

fn queue(app: &mut Sonexo, result: Reading) {
    let (tx, rx) = mpsc::channel();
    app.web_link.live.as_mut().unwrap().rx = Some(ReadJob {
        rx,
        stop: Arc::new(AtomicBool::new(false)),
    });
    assert!(tx.send(result).is_ok());
}

#[test]
fn remembered_restart_reads_without_browser_and_preserves_local_changes_and_github() {
    let (ctx, mut app, site, device) = paired();
    let i = app.db.search("The Scientist Coldplay")[0];
    assert!(app.db.stat(i).liked);
    app.db.stat_mut(i).liked = false;
    app.db.p.github = Some(crate::github::Remembered {
        id: 8,
        login: "demo".into(),
        ..Default::default()
    });
    let profile = serde_json::to_string(&app.db.snapshot()).unwrap();
    for s in [
        site.secret("access"),
        site.secret("refresh"),
        challenge("demo"),
    ] {
        assert!(!profile.contains(&s));
    }
    drop(app);
    let mut app = Sonexo::with_profile(Ok(serde_json::from_str(&profile).unwrap()), None);
    app.db.p.offline = false;
    app.en = false;
    let current = Device::from_profile(&app.db.p).unwrap().unwrap();
    assert!(current == device);
    app.web_link.live = Some(Live::resume(current));
    assert!(app.web_link.live.as_ref().unwrap().due <= Instant::now());
    app.now = Some(i);
    app.queue.push_back(i);
    let view = app.view;
    let stop = AtomicBool::new(false);
    site.plays.set(36);
    queue(&mut app, device.read(&site, None, &stop));
    app.tick_web_music(&ctx);
    assert_eq!(site.generation.get(), 1);
    assert!(app.web_link.linked() && app.web_link.job.is_none());
    assert_eq!(app.view, view);
    assert_eq!(app.now, Some(i));
    assert_eq!(app.queue.front(), Some(&i));
    assert_eq!(app.db.stat(i).plays, 36);
    assert!(!app.db.stat(i).liked);
    assert_eq!(app.db.p.github.as_ref().unwrap().login, "demo");
    assert!(app.web_link.live.as_ref().unwrap().due > Instant::now() + Duration::from_secs(55));
    app.open(WebProfile);
    let labels = profile_text(&ctx, &mut app);
    for name in [
        "@demo · GitHub",
        "Biblioteca en GitHub",
        "Sincronizar ahora",
        "Desconectar",
        "Cerrar sesión de GitHub",
    ] {
        assert!(
            labels.iter().any(|(_, s)| s.ends_with(name)),
            "{name} missing in {labels:?}"
        );
    }
    assert!(!labels
        .iter()
        .any(|(_, s)| s.contains("Continuar con Google")));
    app.github.sign_out(&mut app.db);
    assert!(app.db.p.github.is_none() && device.matches(&app.db.p));
    let labels = profile_text(&ctx, &mut app);
    assert!(labels
        .iter()
        .any(|(_, s)| s.ends_with("Continuar con GitHub")));
    assert!(app.web_link.linked());
    let g = app.web_link.session.as_ref().unwrap().0.clone();
    assert!(device.read(&site, Some(g), &stop).is_ok());
    assert_eq!(site.generation.get(), 1);
    let expired = Arc::new(Grant {
        token: site.secret("access"),
        expiry: Instant::now(),
    });
    assert!(device.read(&site, Some(expired), &stop).is_ok());
    assert_eq!(site.generation.get(), 2);
    assert_eq!(
        store::load(&device.slot, &device.owner).unwrap(),
        Some(site.secret("refresh"))
    );
    device.remove(Some(&site)).unwrap();
    assert!(site.revoked.get());
    assert!(store::load(&device.slot, &device.owner).unwrap().is_none());
}

#[test]
fn late_music_and_gateway_failures_keep_the_device_but_revocation_clears_it() {
    let (ctx, mut app, site, device) = paired();
    let stop = AtomicBool::new(false);
    site.plays.set(81);
    let (_, music) = device.read(&site, None, &stop).unwrap();
    let expired = Arc::new(Grant {
        token: site.secret("access"),
        expiry: Instant::now(),
    });
    queue(&mut app, Ok((expired, music)));
    app.tick_web_music(&ctx);
    let i = app.db.search("The Scientist Coldplay")[0];
    assert_eq!(app.db.stat(i).plays, 24);
    assert!(app.web_link.session.is_none() && device.matches(&app.db.p));
    assert!(app.web_link.live.as_ref().unwrap().due <= Instant::now());
    site.deny_read.set(true);
    queue(&mut app, device.read(&site, None, &stop));
    app.tick_web_music(&ctx);
    assert!(device.matches(&app.db.p) && !site.revoked.get());
    assert!(app.web_link.live.as_ref().unwrap().due > Instant::now() + Duration::from_secs(55));
    site.revoked.set(true);
    queue(&mut app, device.read(&site, None, &stop));
    app.tick_web_music(&ctx);
    assert!(app.db.p.web_slot.is_none() && app.db.p.web_baseline.is_none());
    assert!(app.web_link.live.is_none() && app.web_link.session.is_none());
    assert!(store::load(&device.slot, &device.owner).unwrap().is_none());
    assert_eq!(app.db.stat(i).plays, 24);
}

#[test]
fn downgrade_and_missing_local_entry_pause_without_erasing_portable_link() {
    let (ctx, mut app, site, device) = paired();
    let stop = AtomicBool::new(false);
    site.unavailable.set(true);
    queue(&mut app, device.read(&site, None, &stop));
    app.tick_web_music(&ctx);
    assert!(app.web_link.live.as_ref().unwrap().paused);
    assert_eq!(site.generation.get(), 0);
    assert!(device.matches(&app.db.p));
    site.unavailable.set(false);
    store::forget(&device.slot).unwrap();
    app.web_link.live = Some(Live::resume(device.clone()));
    queue(&mut app, device.read(&site, None, &stop));
    app.tick_web_music(&ctx);
    assert!(device.matches(&app.db.p));
    assert_eq!(
        app.web_link.live.as_ref().unwrap().last_error,
        Some(Error::MissingDevice)
    );
    assert_eq!(site.generation.get(), 0);
}

#[test]
fn account_change_never_merges_another_orbit() {
    let (ctx, mut app, site, device) = paired();
    site.foreign.set(true);
    site.plays.set(100);
    queue(&mut app, device.read(&site, None, &AtomicBool::new(false)));
    app.tick_web_music(&ctx);
    assert!(site.revoked.get());
    assert_eq!(app.web_link.error, Some(Error::OtherAccount));
    assert!(app.db.p.web_slot.is_none());
    assert_eq!(app.db.p.orbit_owner, Some(device.owner));
    assert_eq!(
        app.db
            .stat(app.db.search("The Scientist Coldplay")[0])
            .plays,
        24
    );
}

#[test]
fn offline_signout_discards_queued_data_and_restart_can_only_finish_deletion() {
    let (ctx, mut app, site, device) = paired();
    app.db.p.github = Some(crate::github::Remembered {
        id: 8,
        login: "demo".into(),
        ..Default::default()
    });
    site.plays.set(90);
    queue(&mut app, device.read(&site, None, &AtomicBool::new(false)));
    app.db.p.offline = true;
    app.tick_web_music(&ctx);
    assert!(device.matches(&app.db.p) && app.web_link.live.is_none());
    app.disconnect_web();
    assert!(app.db.p.web_slot.is_none() && app.db.p.web_baseline.is_none());
    assert_eq!(app.db.p.web_forget.as_deref(), Some(device.slot.as_str()));
    let profile = app.db.snapshot();
    drop(app);
    let mut app = Sonexo::with_profile(Ok(profile), None);
    for _ in 0..200 {
        app.tick_web_music(&ctx);
        assert!(app.web_link.live.is_none() && app.web_link.session.is_none());
        if app.db.p.web_forget.is_none() {
            break;
        }
        thread::sleep(Duration::from_millis(5));
    }
    assert!(app.db.p.web_forget.is_none());
    assert_eq!(app.db.p.github.as_ref().unwrap().login, "demo");
    assert!(store::load(&device.slot, &device.owner).unwrap().is_none());
    assert_eq!(
        app.db
            .stat(app.db.search("The Scientist Coldplay")[0])
            .plays,
        24
    );
}
