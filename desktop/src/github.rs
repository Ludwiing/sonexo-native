//! A GitHub session belongs to one running library. Only an explicit confirmation
//! can write a reviewed snapshot or merge one into the active library.
mod client;
mod library;
mod panel;

use client::{Error, Repo, Session};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
    time::{Duration, Instant},
};

type Counts = (usize, usize, usize, usize);

// Public identifiers for the same GitHub App on Linux, Windows and macOS.
// The device flow doesn't require distributing any client secret.
const PUBLIC_ID: &str = "Iv23liT7akoqyj7Egsma";
const PUBLIC_SLUG: &str = "sonexo-native-library";

fn configured_id(runtime: Option<String>, bundled: Option<&str>) -> Option<String> {
    runtime
        .or_else(|| bundled.map(str::to_owned))
        .filter(|id| client::valid_client_id(id))
}

fn client_id() -> Option<String> {
    configured_id(
        std::env::var("SONEXO_GITHUB_CLIENT_ID").ok(),
        option_env!("SONEXO_GITHUB_CLIENT_ID").or(Some(PUBLIC_ID)),
    )
}

fn install_link(slug: &str) -> Option<String> {
    if slug.is_empty()
        || slug.len() > 100
        || slug.starts_with('-')
        || slug.ends_with('-')
        || !slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return None;
    }
    Some(format!("https://github.com/apps/{slug}/installations/new"))
}

fn matching_installation(id: &str, bundled: Option<&str>, slug: Option<&str>) -> Option<String> {
    if id == PUBLIC_ID {
        return install_link(PUBLIC_SLUG);
    }
    // Don't offer installation of a different app when using an override.
    if bundled == Some(id) {
        return install_link(slug?);
    }
    None
}

pub(crate) fn installation_url() -> Option<String> {
    matching_installation(
        &client_id()?,
        option_env!("SONEXO_GITHUB_CLIENT_ID"),
        option_env!("SONEXO_GITHUB_APP_SLUG"),
    )
}

struct Code {
    value: String,
    expires: Instant,
}

// Capturing the bytes and revision here prevents later local activity or
// another device's edits from silently changing the user's confirmation.
enum Change {
    Upload {
        bytes: Vec<u8>,
        local: Counts,
        previous: Option<(Counts, String)>,
    },
    Restore(library::Backup),
}

struct Review {
    owner: u64,
    repo: Repo,
    change: Change,
}

enum Notice {
    Api(Error),
    Invalid(String),
    Empty,
    Missing,
    Interrupted,
    UnconfirmedWrite,
    Saved,
    Merged,
    Unsaved,
    Unchanged,
    Browser(String),
}

impl From<Error> for Notice {
    fn from(error: Error) -> Self {
        Self::Api(error)
    }
}

fn prepare(
    owner: u64,
    local: Option<Vec<u8>>,
    remote: Option<(Vec<u8>, String)>,
) -> Result<Change, Notice> {
    // Validate the current file even for replacement. Never overwrite unrelated
    // content or a backup owned by another GitHub account.
    let existing = match remote {
        Some((bytes, sha)) => Some((
            library::decode(&bytes, owner).map_err(Notice::Invalid)?,
            sha,
        )),
        None => None,
    };
    if let Some(bytes) = local {
        let local = library::decode(&bytes, owner)
            .map_err(Notice::Invalid)?
            .counts();
        if local == (0, 0, 0, 0) {
            return Err(Notice::Empty);
        }
        Ok(Change::Upload {
            bytes,
            local,
            previous: existing.map(|(backup, sha)| (backup.counts(), sha)),
        })
    } else {
        existing
            .map(|(backup, _)| Change::Restore(backup))
            .ok_or(Notice::Missing)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Task {
    Login,
    Check,
    Save,
}

enum Event {
    Code(Code),
    Session(Session),
    Preview(Box<Review>),
    Saved,
    Failed(Notice),
}

struct Job {
    task: Task,
    stop: Arc<AtomicBool>,
    rx: mpsc::Receiver<Event>,
}

impl Drop for Job {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

#[derive(Default)]
pub(crate) struct Link {
    session: Option<Session>,
    selected: Option<Repo>,
    job: Option<Job>,
    code: Option<Code>,
    review: Option<Box<Review>>,
    notice: Option<Notice>,
}

impl Link {
    pub(crate) fn username(&self) -> Option<&str> {
        self.session.as_ref().map(|account| account.login.as_str())
    }

    pub(crate) fn cancel(&mut self) {
        if matches!(self.notice, Some(Notice::Browser(_))) {
            self.notice = None;
        }
        if self.job.take().is_some_and(|j| j.task == Task::Save) {
            // Once a PUT has left this computer we cannot guarantee rollback.
            self.notice = Some(Notice::UnconfirmedWrite);
        }
        self.code = None;
        self.review = None;
    }

    fn start(
        &mut self,
        task: Task,
        work: impl FnOnce(&AtomicBool, &mpsc::Sender<Event>) -> Result<Event, Notice> + Send + 'static,
    ) {
        if self.job.is_some() {
            return;
        }
        self.notice = None;
        let (tx, rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        self.job = Some(Job {
            task,
            rx,
            stop: stop.clone(),
        });
        thread::spawn(move || {
            if !stop.load(Ordering::Acquire) {
                let event = work(&stop, &tx).unwrap_or_else(Event::Failed);
                let _ = tx.send(event);
            }
        });
    }

    fn login(&mut self, id: String) {
        self.start(Task::Login, move |stop, tx| {
            let started = Instant::now();
            let device = client::begin(&id)?;
            let expires = started
                .checked_add(Duration::from_secs(device.expires_in))
                .ok_or(Error::Expired)?;
            tx.send(Event::Code(Code {
                value: device.user_code.clone(),
                expires,
            }))
            .map_err(|_| Error::Cancelled)?;
            Ok(Event::Session(device.finish(stop)?))
        });
    }

    fn check(&mut self, source: Option<&crate::library::Library>) {
        let (Some(session), Some(repo)) = (self.session.clone(), self.selected.clone()) else {
            return;
        };
        let local = match source.map(|db| library::encode(db, session.id)).transpose() {
            Ok(local) => local,
            Err(message) => {
                self.notice = Some(Notice::Invalid(message));
                return;
            }
        };
        self.start(Task::Check, move |stop, _| {
            let remote = session.load(&repo)?.map(|r| (r.bytes, r.sha));
            if stop.load(Ordering::Acquire) {
                return Err(Error::Cancelled.into());
            }
            Ok(Event::Preview(Box::new(Review {
                owner: session.id,
                repo,
                change: prepare(session.id, local, remote)?,
            })))
        });
    }

    fn confirm(&mut self) -> Option<library::Backup> {
        let Review {
            owner,
            repo,
            change,
        } = *self.review.take()?;
        let session = self.session.as_ref()?;
        if self.job.is_some() || owner != session.id || self.selected.as_ref() != Some(&repo) {
            return None;
        }
        match change {
            Change::Restore(backup) => Some(backup),
            Change::Upload {
                bytes, previous, ..
            } => {
                let session = session.clone();
                self.start(Task::Save, move |stop, _| {
                    if stop.load(Ordering::Acquire) {
                        return Err(Error::Cancelled.into());
                    }
                    let sha = previous.as_ref().map(|(_, sha)| sha.as_str());
                    session.save(&repo, &bytes, sha, stop)?;
                    Ok(Event::Saved)
                });
                None
            }
        }
    }

    fn poll(&mut self) {
        let Some(job) = &self.job else { return };
        let event = match job.rx.try_recv() {
            Ok(Event::Code(code)) => {
                self.code = Some(code);
                return;
            }
            Ok(event) => event,
            Err(mpsc::TryRecvError::Empty) => return,
            Err(mpsc::TryRecvError::Disconnected) => Event::Failed(Notice::Interrupted),
        };
        self.job = None;
        self.code = None;
        self.notice = None;
        match event {
            Event::Session(session) => {
                self.selected = None;
                self.session = Some(session);
            }
            Event::Preview(review) => self.review = Some(review),
            Event::Saved => self.notice = Some(Notice::Saved),
            Event::Failed(notice) => {
                if matches!(notice, Notice::Api(Error::Auth | Error::Expired)) {
                    *self = Self::default();
                }
                self.notice = Some(notice);
            }
            Event::Code(_) => unreachable!(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_devices_use_one_public_app_unless_explicitly_overridden() {
        let id = configured_id(None, Some(PUBLIC_ID)).unwrap();
        assert_eq!(
            matching_installation(&id, None, None).as_deref(),
            Some("https://github.com/apps/sonexo-native-library/installations/new")
        );
        let custom = "Iv1.123456789abcdef0";
        assert!(matching_installation(custom, None, None).is_none());
        assert!(matching_installation(custom, Some(PUBLIC_ID), Some(PUBLIC_SLUG)).is_none());
        assert_eq!(
            matching_installation(custom, Some(custom), Some("custom-app")),
            install_link("custom-app")
        );
    }

    #[test]
    #[ignore = "requests a fresh GitHub device challenge without authorizing an account"]
    fn github_accepts_bundled_client() {
        let code = client::begin(&client_id().expect("GitHub client missing"))
            .expect("GitHub device flow unavailable");
        assert!(code.expires_in > 0);
    }

    #[test]
    fn an_invalid_runtime_id_does_not_silently_authorize_a_different_app() {
        assert!(configured_id(None, None).is_none());
        let id = "Iv1.123456789abcdef0";
        assert_eq!(configured_id(None, Some(id)).as_deref(), Some(id));
        assert!(configured_id(Some("bad".into()), Some(id)).is_none());
    }

    #[test]
    fn installation_links_are_confined_to_a_single_app_slug() {
        assert_eq!(
            install_link("sonexo-native-library").as_deref(),
            Some("https://github.com/apps/sonexo-native-library/installations/new")
        );
        for slug in [
            "",
            "-invalid",
            "invalid-",
            "../some",
            "slug?other",
            "%2Ffoo",
            "a.example",
            " #",
        ] {
            assert!(install_link(slug).is_none());
        }
    }

    #[test]
    fn cancel_drops_queued_results_and_stops_worker() {
        let (tx, rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let mut link = Link {
            job: Some(Job {
                task: Task::Save,
                stop: stop.clone(),
                rx,
            }),
            ..Default::default()
        };
        assert!(tx.send(Event::Saved).is_ok());
        link.cancel();
        link.poll();
        assert!(stop.load(Ordering::Acquire));
        assert!(tx.send(Event::Saved).is_err());
        assert!(matches!(link.notice, Some(Notice::UnconfirmedWrite)));
    }

    #[test]
    fn missing_and_unrecognized_files_are_not_restored_or_replaced() {
        assert!(matches!(prepare(1, None, None), Err(Notice::Missing)));
        let bad = (b"{}".to_vec(), "etag".to_owned());
        assert!(matches!(
            prepare(1, None, Some(bad.clone())),
            Err(Notice::Invalid(_))
        ));
        let mut db = crate::library::Library::new(Default::default());
        let empty = library::encode(&db, 1).unwrap();
        db.stat_mut(0).liked = true;
        let local = library::encode(&db, 1).unwrap();
        let other = library::encode(&db, 2).unwrap();
        assert!(matches!(
            prepare(1, Some(local.clone()), Some(bad)),
            Err(Notice::Invalid(_))
        ));
        assert!(matches!(
            prepare(1, Some(local.clone()), Some((other, "sha".into()))),
            Err(Notice::Invalid(_))
        ));
        assert!(matches!(
            prepare(1, Some(empty), Some((local, "sha".into()))),
            Err(Notice::Empty)
        ));
    }

    #[test]
    fn review_freezes_the_selected_revision_and_local_music() {
        let mut db = crate::library::Library::new(Default::default());
        db.stat_mut(0).liked = true;
        let previous = library::encode(&db, 7).unwrap();
        db.stat_mut(1).saved = true;
        let local = library::encode(&db, 7).unwrap();
        let remote = (previous, "original".to_owned());
        let Ok(Change::Upload {
            bytes,
            local: counts,
            previous: Some((old, sha)),
        }) = prepare(7, Some(local.clone()), Some(remote.clone()))
        else {
            panic!("missing review")
        };
        assert_eq!(counts, (2, 0, 0, 0));
        assert_eq!(old, (1, 0, 0, 0));
        assert_eq!(sha, "original");
        assert_eq!(bytes, local);
        assert!(matches!(
            prepare(7, Some(local), None),
            Ok(Change::Upload { previous: None, .. })
        ));
        assert!(matches!(
            prepare(7, None, Some(remote)),
            Ok(Change::Restore(_))
        ));
    }
}
