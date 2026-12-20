//! GitHub user credentials kept in the operating system's credential store:
//! Windows Credential Manager, the macOS Keychain or the Secret Service on
//! Linux. Nothing secret is written to the library profile. The profile only
//! keeps a random slot name that selects this device's entry.
use keyring_core::{CredentialStore, Entry, Error as StoreError};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};

const SERVICE: &str = "io.github.ludwiing.sonexo-native";

/// None of the credential-bearing types implements Debug or Display.
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Credentials {
    pub(crate) access: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) refresh: Option<String>,
    /// Unix seconds. None means GitHub issued a non-expiring token.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) expires: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) refresh_expires: Option<u64>,
}

pub(crate) fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn token(value: &str, prefix: &str) -> bool {
    value.starts_with(prefix)
        && (16..=1024).contains(&value.len())
        && value.bytes().all(|b| b.is_ascii_graphic())
}

impl Credentials {
    pub(crate) fn valid(&self) -> bool {
        token(&self.access, "ghu_") && self.refresh.as_deref().is_none_or(|r| token(r, "ghr_"))
    }

    /// Refresh five minutes early so a request never races the expiry.
    pub(crate) fn stale(&self, at: u64) -> bool {
        self.expires.is_some_and(|e| at.saturating_add(300) >= e)
    }

    pub(crate) fn renewable(&self, at: u64) -> bool {
        self.refresh.is_some() && self.refresh_expires.is_none_or(|e| at < e)
    }
}

/// A slot names one profile's entry. Only lowercase hex is accepted, so a
/// tampered profile cannot select another application's credential.
pub(crate) fn valid_slot(slot: &str) -> bool {
    slot.len() == 32 && slot.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub(crate) fn new_slot() -> Option<String> {
    let mut bytes = [0u8; 16];
    ring::rand::SecureRandom::fill(&ring::rand::SystemRandom::new(), &mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Problem {
    /// No credential store is available, for example without a Secret
    /// Service on Linux. The session then lasts until Sonexo closes.
    Unavailable,
    Locked,
    Damaged,
}

impl Problem {
    pub(crate) fn message(self, en: bool) -> &'static str {
        match (self, en) {
            (Self::Unavailable, false) => "Este equipo no tiene un llavero disponible. La sesión de GitHub durará hasta que cierres Sonexo.",
            (Self::Unavailable, true) => "No credential store is available on this computer. Your GitHub session lasts until you quit Sonexo.",
            (Self::Locked, false) => "Desbloquea el llavero del sistema para recordar tu sesión de GitHub.",
            (Self::Locked, true) => "Unlock the system keychain to remember your GitHub session.",
            (Self::Damaged, false) => "La sesión guardada de GitHub no es válida. Vuelve a entrar con GitHub.",
            (Self::Damaged, true) => "The saved GitHub session is invalid. Continue with GitHub again.",
        }
    }
}

fn problem(error: StoreError) -> Problem {
    match error {
        StoreError::NoStorageAccess(_) => Problem::Locked,
        StoreError::BadEncoding(_) | StoreError::BadDataFormat(..) => Problem::Damaged,
        _ => Problem::Unavailable,
    }
}

fn platform() -> Option<Arc<CredentialStore>> {
    #[cfg(test)]
    {
        keyring_core::mock::Store::new()
            .ok()
            .map(|s| s as Arc<CredentialStore>)
    }
    #[cfg(all(not(test), target_os = "windows"))]
    {
        windows_native_keyring_store::Store::new()
            .ok()
            .map(|s| s as Arc<CredentialStore>)
    }
    #[cfg(all(not(test), target_os = "macos"))]
    {
        apple_native_keyring_store::keychain::Store::new()
            .ok()
            .map(|s| s as Arc<CredentialStore>)
    }
    #[cfg(all(not(test), target_os = "linux"))]
    {
        zbus_secret_service_keyring_store::Store::new()
            .ok()
            .map(|s| s as Arc<CredentialStore>)
    }
    #[cfg(all(
        not(test),
        not(any(target_os = "windows", target_os = "macos", target_os = "linux"))
    ))]
    {
        None
    }
}

fn entry(slot: &str) -> Result<Entry, Problem> {
    if !valid_slot(slot) {
        return Err(Problem::Damaged);
    }
    named(&format!("github-{slot}"))
}

/// Sonexo web grants share the platform backend, never GitHub's entry names.
pub(crate) fn orbit_entry(slot: &str) -> Result<Entry, Problem> {
    if !valid_slot(slot) {
        return Err(Problem::Damaged);
    }
    named(&format!("sonexo-orbit-{slot}"))
}

fn named(name: &str) -> Result<Entry, Problem> {
    // At login the Linux secret service may still be starting. Cache only
    // successful initialization so an explicit retry can open the keychain.
    static STORE: OnceLock<Arc<CredentialStore>> = OnceLock::new();
    let store = match STORE.get() {
        Some(store) => store,
        None => {
            let candidate = platform().ok_or(Problem::Unavailable)?;
            STORE.get_or_init(|| candidate)
        }
    };
    Entry::new_in_store(store, SERVICE, name).map_err(problem)
}

/// The library key of one GitHub account, as its link code.
fn key_entry(account: u64) -> Result<Entry, Problem> {
    named(&format!("library-key-{account}"))
}

pub(crate) fn save_key(account: u64, key: &super::sealed::Key) -> Result<(), Problem> {
    key_entry(account)?
        .set_password(&key.code())
        .map_err(problem)
}

pub(crate) fn load_key(account: u64) -> Result<Option<super::sealed::Key>, Problem> {
    match key_entry(account)?.get_password() {
        Ok(code) => super::sealed::Key::parse(&code)
            .map(Some)
            .ok_or(Problem::Damaged),
        Err(StoreError::NoEntry) => Ok(None),
        Err(e) => Err(problem(e)),
    }
}

pub(crate) fn forget_key(account: u64) -> Result<(), Problem> {
    match key_entry(account)?.delete_credential() {
        Ok(()) | Err(StoreError::NoEntry) => Ok(()),
        Err(e) => Err(problem(e)),
    }
}

pub(crate) fn save(slot: &str, credentials: &Credentials) -> Result<(), Problem> {
    if !credentials.valid() {
        return Err(Problem::Damaged);
    }
    let text = serde_json::to_string(credentials).map_err(|_| Problem::Damaged)?;
    entry(slot)?.set_password(&text).map_err(problem)
}

pub(crate) fn load(slot: &str) -> Result<Option<Credentials>, Problem> {
    match entry(slot)?.get_password() {
        Ok(text) => serde_json::from_str::<Credentials>(&text)
            .ok()
            .filter(Credentials::valid)
            .map(Some)
            .ok_or(Problem::Damaged),
        Err(StoreError::NoEntry) => Ok(None),
        Err(e) => Err(problem(e)),
    }
}

pub(crate) fn forget(slot: &str) -> Result<(), Problem> {
    match entry(slot)?.delete_credential() {
        Ok(()) | Err(StoreError::NoEntry) => Ok(()),
        Err(e) => Err(problem(e)),
    }
}

#[cfg(test)]
pub(crate) fn sample(access: &str) -> Credentials {
    Credentials {
        access: format!("ghu_{access:x<36}"),
        refresh: Some(format!("ghr_{:x<76}", access)),
        expires: Some(now() + 28_800),
        refresh_expires: Some(now() + 15_811_200),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slots_are_random_hex_and_only_valid_credentials_are_stored() {
        let slot = new_slot().unwrap();
        assert!(valid_slot(&slot));
        assert_ne!(slot, new_slot().unwrap());
        for bad in ["", "../other", &"A".repeat(32), &"a".repeat(31)] {
            assert!(!valid_slot(bad));
            assert_eq!(load(bad).err(), Some(Problem::Damaged));
        }
        let mut bad = sample("a");
        bad.access = "gho_abc".into();
        assert_eq!(save(&slot, &bad), Err(Problem::Damaged));
    }

    #[test]
    fn expiry_and_renewal_follow_the_grant() {
        let mut c = sample("a");
        let at = now();
        assert!(!c.stale(at));
        assert!(c.stale(at + 28_600));
        assert!(c.renewable(at));
        c.refresh_expires = Some(at);
        assert!(!c.renewable(at));
        c.expires = None;
        assert!(!c.stale(u64::MAX));
    }

    #[test]
    fn store_roundtrip_and_forget() {
        let c = sample("b");
        let slot = new_slot().unwrap();
        assert!(matches!(load(&slot), Ok(None)));
        assert!(save(&slot, &c).is_ok());
        assert!(load(&slot).unwrap().unwrap() == c);
        let other = new_slot().unwrap();
        assert!(matches!(load(&other), Ok(None)));
        assert!(forget(&slot).is_ok());
        assert!(matches!(load(&slot), Ok(None)));
        assert!(forget(&slot).is_ok());
    }
}
