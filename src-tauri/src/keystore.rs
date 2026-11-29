use std::fs;
use std::path::Path;

use zeroize::Zeroizing;

use crate::error::AppError;
use crate::profile::{KeySource, Profile};

pub type Key = Zeroizing<Vec<u8>>;

pub(crate) const ACCOUNT: &str = "keyset-store-key";
const KEY_BYTES: usize = 32;

enum Lookup {
    Found(Key),
    NotFound,
}

#[derive(Debug, PartialEq, Eq)]
enum Plan {
    Use,
    Create,
}

/// Never replace a missing key while its store still holds keysets: a new key cannot open them.
fn plan(lookup: &Lookup, store_has_data: bool) -> Result<Plan, AppError> {
    match lookup {
        Lookup::Found(key) if key.len() == KEY_BYTES => Ok(Plan::Use),
        Lookup::Found(_) => Err(AppError::key_invalid()),
        Lookup::NotFound if store_has_data => Err(AppError::key_missing()),
        Lookup::NotFound => Ok(Plan::Create),
    }
}

pub fn store_has_data(path: &Path) -> bool {
    fs::metadata(path).map(|metadata| metadata.len() > 0).unwrap_or(false)
}

fn random_key() -> Result<Key, AppError> {
    let mut key = Zeroizing::new(vec![0u8; KEY_BYTES]);
    getrandom::fill(&mut key).map_err(|_| AppError::keychain_unavailable())?;
    Ok(key)
}

pub fn load_or_create(profile: &Profile) -> Result<Key, AppError> {
    if profile.key_source == KeySource::Ephemeral {
        return random_key();
    }
    let entry =
        keyring::Entry::new(&profile.keychain_service, ACCOUNT).map_err(|_| AppError::keychain_unavailable())?;
    let lookup = match entry.get_secret() {
        Ok(secret) => Lookup::Found(Zeroizing::new(secret)),
        Err(keyring::Error::NoEntry) => Lookup::NotFound,
        Err(_) => return Err(AppError::keychain_unavailable()),
    };
    match (plan(&lookup, store_has_data(&profile.store_path))?, lookup) {
        (Plan::Use, Lookup::Found(key)) => Ok(key),
        _ => {
            let key = random_key()?;
            entry.set_secret(&key).map_err(|_| AppError::keychain_unavailable())?;
            Ok(key)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_key_with_existing_store_is_not_replaced() {
        assert_eq!(plan(&Lookup::NotFound, true), Err(AppError::key_missing()));
        assert_eq!(plan(&Lookup::NotFound, false), Ok(Plan::Create));
    }

    #[test]
    fn found_key_must_be_32_bytes() {
        let good = Lookup::Found(Zeroizing::new(vec![7; 32]));
        let short = Lookup::Found(Zeroizing::new(vec![7; 16]));
        assert_eq!(plan(&good, true), Ok(Plan::Use));
        assert_eq!(plan(&short, false), Err(AppError::key_invalid()));
    }

    #[test]
    fn empty_store_file_counts_as_new() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("keysets.sqlite3");
        assert!(!store_has_data(&path));
        fs::write(&path, b"").unwrap();
        assert!(!store_has_data(&path));
        fs::write(&path, b"x").unwrap();
        assert!(store_has_data(&path));
    }

    #[test]
    fn ephemeral_keys_are_random_and_32_bytes() {
        let directory = tempfile::tempdir().unwrap();
        let profile = Profile::new(directory.path().to_path_buf(), KeySource::Ephemeral, "test");
        let first = load_or_create(&profile).unwrap();
        let second = load_or_create(&profile).unwrap();
        assert_eq!(first.len(), 32);
        assert_ne!(*first, *second);
    }
}
