use std::path::PathBuf;

use serde::Serialize;
use tauri::Manager;

use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum KeySource {
    Keychain,
    /// Debug builds only: a random key that lives for one app run and never touches the keychain.
    Ephemeral,
}

#[derive(Debug, Clone)]
pub struct Launcher {
    pub program: PathBuf,
    pub args: Vec<String>,
}

impl Launcher {
    fn python(program: PathBuf) -> Self {
        let args = ["-I", "-B", "-X", "utf8", "-m", "veilkit_sidecar"]
            .map(String::from)
            .to_vec();
        Self { program, args }
    }
}

#[derive(Debug, Clone)]
pub struct Profile {
    pub data_dir: PathBuf,
    pub store_path: PathBuf,
    pub key_source: KeySource,
    pub keychain_service: String,
    pub launcher: Result<Launcher, AppError>,
}

impl Profile {
    pub fn new(data_dir: PathBuf, key_source: KeySource, keychain_service: &str) -> Self {
        Self {
            store_path: data_dir.join("keysets.sqlite3"),
            data_dir,
            key_source,
            keychain_service: keychain_service.to_owned(),
            launcher: default_launcher(),
        }
    }

    pub fn resolve(app: &tauri::AppHandle, identifier: &str) -> Result<Self, AppError> {
        #[cfg(debug_assertions)]
        if let Some(directory) = std::env::var_os("VEILKIT_TEST_PROFILE") {
            return Ok(Self::new(PathBuf::from(directory), KeySource::Ephemeral, identifier));
        }
        let data_dir = app.path().app_data_dir().map_err(|_| AppError::profile_unavailable())?;
        let profile = Self::new(data_dir, KeySource::Keychain, identifier);
        #[cfg(not(debug_assertions))]
        let profile = Self {
            launcher: app
                .path()
                .resource_dir()
                .ok()
                .map(|path| {
                    path.join(if cfg!(windows) {
                        "sidecar/python/python.exe"
                    } else {
                        "sidecar/python/bin/python3.12"
                    })
                })
                .filter(|path| path.is_file())
                .map(Launcher::python)
                .ok_or_else(AppError::not_bundled),
            ..profile
        };
        Ok(profile)
    }
}

fn default_launcher() -> Result<Launcher, AppError> {
    if cfg!(any(debug_assertions, test)) {
        // `uv sync --project sidecar` creates this interpreter during development.
        let program = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(if cfg!(windows) {
            "../sidecar/.venv/Scripts/python.exe"
        } else {
            "../sidecar/.venv/bin/python"
        });
        Ok(Launcher::python(program))
    } else {
        Err(AppError::not_bundled())
    }
}
