//! Only a user-approved offline grant can create a device. System keychain
//! work and network operations run on workers, never on the render thread.
use super::*;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Device {
    pub(super) slot: String,
    pub(super) owner: String,
}

// The refresh token is single-use. Serialize the entire read/rotate/save
// operation against another process using the same local credential store.
// The file is empty. No lock is held while waiting for browser consent.
#[cfg(not(test))]
fn lock() -> Result<std::fs::File, Error> {
    use std::fs;
    let path = crate::Profile::file().with_file_name("web-session.lock");
    fs::create_dir_all(path.parent().ok_or(Error::Storage)?).map_err(|_| Error::Storage)?;
    let f = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path)
        .map_err(|_| Error::Storage)?;
    f.lock().map_err(|_| Error::Storage)?;
    Ok(f)
}
#[cfg(test)]
fn lock() -> Result<std::sync::MutexGuard<'static, ()>, Error> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    LOCK.lock().map_err(|_| Error::Storage)
}

impl Device {
    pub(super) fn from_profile(p: &crate::Profile) -> Result<Option<Self>, Error> {
        let Some(slot) = p.web_slot.as_ref() else {
            return Ok(None);
        };
        Self::bound(p, slot).map(Some)
    }

    pub(super) fn bound(p: &crate::Profile, slot: &str) -> Result<Self, Error> {
        let owner = p
            .orbit_owner
            .as_ref()
            .filter(|id| opaque(id))
            .ok_or(Error::OtherAccount)?;
        if !store::valid_slot(slot) {
            return Err(Error::Storage);
        }
        Ok(Self {
            slot: slot.to_owned(),
            owner: owner.clone(),
        })
    }

    pub(super) fn matches(&self, p: &crate::Profile) -> bool {
        p.web_slot.as_ref() == Some(&self.slot) && p.orbit_owner.as_ref() == Some(&self.owner)
    }

    fn rotate(&self, http: &impl Transport, stop: &AtomicBool) -> Result<Arc<Grant>, Error> {
        let _lock = lock()?;
        guard(stop)?;
        let token = store::load(&self.slot, &self.owner)?.ok_or(Error::MissingDevice)?;
        guard(stop)?;
        let (access, next) = match renew(http, &token) {
            Ok(pair) => pair,
            Err(Error::Rejected) => {
                store::forget(&self.slot)?;
                return Err(Error::Rejected);
            }
            Err(e) => return Err(e),
        };
        // A consumed refresh token must be replaced even if the profile was
        // switched during the exchange. Disconnect waits for the same lock.
        if let Err(e) = store::save(&self.slot, &self.owner, &next) {
            let _ = store::forget(&self.slot);
            let _ = revoke_device(http, &next);
            return Err(e);
        }
        Ok(Arc::new(access))
    }

    pub(super) fn remove(&self, http: Option<&impl Transport>) -> Result<(), Error> {
        let _lock = lock()?;
        let Some(token) = store::load(&self.slot, &self.owner)? else {
            return Ok(());
        };
        let remote = http
            .ok_or(Error::Revocation)
            .and_then(|h| revoke_device(h, &token).map_err(|_| Error::Revocation));
        store::forget(&self.slot).and(remote)
    }

    /// Use a valid access token until its last minute. A machine that wakes
    /// from sleep may see an early 401. Try at most one rotation per read.
    pub(super) fn read(
        &self,
        http: &impl Transport,
        existing: Option<Arc<Grant>>,
        stop: &AtomicBool,
    ) -> Result<(Arc<Grant>, Snapshot), Error> {
        guard(stop)?;
        if existing.is_none() && !capabilities(http)? {
            return Err(Error::Unsupported);
        }
        if let Some(g) = existing.filter(|g| {
            g.expiry.saturating_duration_since(Instant::now()) > Duration::from_secs(60)
        }) {
            match fetch(http, &g) {
                Ok(data) => return self.checked(http, g, data),
                Err(Error::Rejected) => {}
                Err(e) => return Err(e),
            }
        }
        let g = self.rotate(http, stop)?;
        guard(stop)?;
        match fetch(http, &g) {
            Ok(data) => self.checked(http, g, data),
            // /orbit may reject an access token after sleep or concurrent
            // rotation. Only /token can declare the device grant invalid.
            Err(Error::Rejected) => Err(Error::Network),
            Err(e) => Err(e),
        }
    }

    fn checked(
        &self,
        http: &impl Transport,
        grant: Arc<Grant>,
        snapshot: Snapshot,
    ) -> Result<(Arc<Grant>, Snapshot), Error> {
        if self.owner != challenge(&snapshot.account) {
            let _ = self.remove(Some(http));
            return Err(Error::OtherAccount);
        }
        Ok((grant, snapshot))
    }
}

// If the profile closes while a fresh login result is queued, dropping the
// unclaimed slot removes it. An already committed slot survives app exit.
pub(super) struct Pending(Option<Device>);
impl Pending {
    pub(super) fn prepare(owner: String, refresh: &str) -> Result<Self, Error> {
        let device = Device {
            slot: store::new_slot()?,
            owner,
        };
        let _lock = lock()?;
        store::save(&device.slot, &device.owner, refresh)?;
        Ok(Self(Some(device)))
    }
    pub(super) fn claim(mut self) -> Device {
        self.0.take().expect("pending device has not been claimed")
    }
}
impl Drop for Pending {
    fn drop(&mut self) {
        if let Some(device) = self.0.take() {
            #[cfg(test)]
            let _ = device.remove(None::<&Official>);
            #[cfg(not(test))]
            thread::spawn(move || {
                let _ = device.remove(Official::new().ok().as_ref());
            });
        }
    }
}
