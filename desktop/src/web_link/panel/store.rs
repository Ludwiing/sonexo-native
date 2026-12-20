//! The profile holds a random slot and the existing hash of the account.
//! Only the OS credential store receives the rotating Sonexo refresh token.
//! Call from the serialized credential worker, never from a frame callback.
use super::{opaque, Error};
use crate::github::keychain;
use keyring_core::{Entry, Error as StoreError};

pub(super) use crate::github::keychain::valid_slot;

pub(super) fn new_slot() -> Result<String, Error> {
    keychain::new_slot().ok_or(Error::Storage)
}

fn entry(slot: &str) -> Result<Entry, Error> {
    keychain::orbit_entry(slot).map_err(|_| Error::Storage)
}

fn read(entry: &Entry, owner: &str) -> Result<Option<String>, Error> {
    if !opaque(owner) {
        return Err(Error::Storage);
    }
    let value = match entry.get_password() {
        Ok(value) => value,
        Err(StoreError::NoEntry) => return Ok(None),
        Err(_) => return Err(Error::Storage),
    };
    // One atomic credential update binds both fields. A dot is never part
    // of the canonical unpadded base64url representation of either field.
    let (saved_owner, refresh) = value
        .strip_prefix("v1.")
        .and_then(|s| s.split_once('.'))
        .filter(|(id, token)| opaque(id) && opaque(token))
        .ok_or(Error::Storage)?;
    if saved_owner != owner {
        return Err(Error::OtherAccount);
    }
    Ok(Some(refresh.to_owned()))
}

pub(super) fn load(slot: &str, owner: &str) -> Result<Option<String>, Error> {
    read(&entry(slot)?, owner)
}

pub(super) fn save(slot: &str, owner: &str, refresh: &str) -> Result<(), Error> {
    if !opaque(owner) || !opaque(refresh) {
        return Err(Error::Storage);
    }
    let entry = entry(slot)?;
    // Refuse to replace a different account's secret or a damaged entry.
    read(&entry, owner)?;
    entry
        .set_password(&format!("v1.{owner}.{refresh}"))
        .map_err(|_| Error::Storage)
}

pub(super) fn forget(slot: &str) -> Result<(), Error> {
    match entry(slot)?.delete_credential() {
        Ok(()) | Err(StoreError::NoEntry) => Ok(()),
        Err(_) => Err(Error::Storage),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::connect::oauth::challenge;

    #[test]
    fn rotation_survives_worker_restart_and_isolated_forget() {
        let slot = new_slot().unwrap();
        let other = new_slot().unwrap();
        assert!(valid_slot(&slot) && valid_slot(&other) && slot != other);
        let owner = challenge("account");
        let first = challenge("first");
        let second = challenge("second");
        let github = keychain::sample("independent");
        keychain::save(&slot, &github).unwrap();
        assert!(load(&slot, &owner).unwrap().is_none());
        save(&slot, &owner, &first).unwrap();
        assert!(load(&other, &owner).unwrap().is_none());
        std::thread::scope(|scope| {
            scope.spawn(|| {
                assert!(load(&slot, &owner).unwrap().as_ref() == Some(&first));
                save(&slot, &owner, &second).unwrap();
            });
        });
        assert!(load(&slot, &owner).unwrap().as_ref() == Some(&second));
        forget(&slot).unwrap();
        assert!(load(&slot, &owner).unwrap().is_none());
        forget(&slot).unwrap();
        assert!(keychain::load(&slot).unwrap().as_ref() == Some(&github));
        keychain::forget(&slot).unwrap();
    }

    #[test]
    fn wrong_account_cannot_read_or_overwrite_the_rotating_secret() {
        let slot = new_slot().unwrap();
        let owner = challenge("account");
        let other = challenge("other");
        let token = challenge("first");
        save(&slot, &owner, &token).unwrap();
        assert_eq!(load(&slot, &other).err(), Some(Error::OtherAccount));
        assert_eq!(
            save(&slot, &other, &challenge("second")),
            Err(Error::OtherAccount)
        );
        assert!(load(&slot, &owner).unwrap().as_ref() == Some(&token));
        forget(&slot).unwrap();
    }

    #[test]
    fn rejects_corrupted_records_tokens_and_foreign_slots() {
        let slot = new_slot().unwrap();
        let owner = challenge("account");
        let token = challenge("test");
        for invalid in ["", "../account", &"A".repeat(32), &"b".repeat(31)] {
            assert_eq!(load(invalid, &owner).err(), Some(Error::Storage));
            assert_eq!(save(invalid, &owner, &token), Err(Error::Storage));
            assert_eq!(forget(invalid), Err(Error::Storage));
        }
        for bad in ["", &format!("{token}="), &".".repeat(43), &"_".repeat(43)] {
            assert_eq!(save(&slot, bad, &token), Err(Error::Storage));
            assert_eq!(save(&slot, &owner, bad), Err(Error::Storage));
        }
        for bad in [
            format!("v2.{owner}.{token}"),
            format!("v1.bad.{token}"),
            format!("v1.{owner}.bad"),
            format!("v1.{owner}.{token}.extra"),
        ] {
            entry(&slot).unwrap().set_password(&bad).unwrap();
            assert_eq!(load(&slot, &owner).err(), Some(Error::Storage));
            assert_eq!(save(&slot, &owner, &token), Err(Error::Storage));
        }
        forget(&slot).unwrap();
    }

    #[test]
    fn locked_keychain_is_not_an_empty_or_deleted_entry() {
        let slot = new_slot().unwrap();
        let owner = challenge("account");
        let token = challenge("test");
        save(&slot, &owner, &token).unwrap();
        let credential = entry(&slot).unwrap();
        let lock = || {
            credential
                .as_any()
                .downcast_ref::<keyring_core::mock::Cred>()
                .unwrap()
                .set_error(StoreError::NoStorageAccess("locked".into()));
        };
        lock();
        assert_eq!(load(&slot, &owner).err(), Some(Error::Storage));
        lock();
        assert_eq!(forget(&slot), Err(Error::Storage));
        assert!(load(&slot, &owner).unwrap().as_ref() == Some(&token));
        forget(&slot).unwrap();
    }
}
