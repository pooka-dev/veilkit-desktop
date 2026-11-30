use std::collections::HashMap;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::Sha256;

use super::storage::{manifest_error, path_key, relative, MAX_FILES};
use crate::error::AppError;
use crate::files::Format;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub(super) enum Issue {
    FileFormatUnsupported,
    FileFormatUnavailable,
    FileUnavailable,
    FileTooLarge,
    FileExists,
    FileInvalid,
    FileRoundTripFailed,
    FileKeysetMissing,
    FileHashMismatch,
    KeysetAuthFailed,
    SidecarExited,
    SidecarTimeout,
    SidecarProtocol,
    Internal,
}

impl From<&AppError> for Issue {
    fn from(error: &AppError) -> Self {
        match error.code.as_str() {
            "FILE_FORMAT_UNSUPPORTED" => Self::FileFormatUnsupported,
            "FILE_FORMAT_UNAVAILABLE" => Self::FileFormatUnavailable,
            "FILE_UNAVAILABLE" => Self::FileUnavailable,
            "FILE_TOO_LARGE" => Self::FileTooLarge,
            "FILE_EXISTS" => Self::FileExists,
            "FILE_INVALID" => Self::FileInvalid,
            "FILE_ROUND_TRIP_FAILED" => Self::FileRoundTripFailed,
            "FILE_KEYSET_MISSING" => Self::FileKeysetMissing,
            "FILE_HASH_MISMATCH" => Self::FileHashMismatch,
            "KEYSET_AUTH_FAILED" => Self::KeysetAuthFailed,
            "SIDECAR_EXITED" => Self::SidecarExited,
            "SIDECAR_TIMEOUT" => Self::SidecarTimeout,
            "SIDECAR_PROTOCOL" => Self::SidecarProtocol,
            _ => Self::Internal,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Engine {
    Openpyxl,
    Umya,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RestoreOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    header: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    engine: Option<Engine>,
}

impl RestoreOptions {
    pub fn for_format(format: Format) -> Self {
        Self {
            header: (format == Format::Csv).then_some(true),
            engine: (format == Format::Xlsx).then_some(Engine::Openpyxl),
        }
    }

    fn matches(&self, format: Format) -> bool {
        (self.header.is_some() == (format == Format::Csv)) && (self.engine.is_some() == (format == Format::Xlsx))
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "status", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum ResultState {
    Waiting,
    Skipped {
        code: Issue,
    },
    Failed {
        code: Issue,
    },
    Masked {
        keyset_id: String,
        sha256: String,
        options: RestoreOptions,
    },
    Restored,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Entry {
    pub path: String,
    pub format: Option<Format>,
    pub result: ResultState,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Manifest {
    pub version: u32,
    pub job_id: String,
    pub entries: Vec<Entry>,
    #[serde(default)]
    authentication: String,
}

pub(super) fn hex(value: &str, length: usize) -> bool {
    value.len() == length && value.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

pub(super) fn paths_are_unique(entries: &[Entry]) -> bool {
    let mut paths = HashMap::new();
    for entry in entries {
        for (index, _) in entry.path.match_indices('/') {
            let prefix = &entry.path[..index];
            let directory = (prefix, false);
            if *paths.entry(path_key(prefix)).or_insert(directory) != directory {
                return false;
            }
        }
        if paths.insert(path_key(&entry.path), (&entry.path, true)).is_some() {
            return false;
        }
    }
    true
}

impl Manifest {
    fn mac(&self, key: &[u8; 32]) -> Result<Hmac<Sha256>, AppError> {
        let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC accepts any key length");
        let payload = serde_json::to_vec(&(self.version, &self.job_id, &self.entries)).map_err(|_| manifest_error())?;
        mac.update(&payload);
        Ok(mac)
    }

    pub fn encode(id: &str, entries: &[Entry], key: &[u8; 32]) -> Result<Vec<u8>, AppError> {
        let mut manifest = Self {
            version: 2,
            job_id: id.into(),
            entries: entries.to_vec(),
            authentication: String::new(),
        };
        manifest.authentication = STANDARD.encode(manifest.mac(key)?.finalize().into_bytes());
        serde_json::to_vec_pretty(&manifest).map_err(|_| manifest_error())
    }

    pub fn parse(bytes: &[u8], key: &[u8; 32]) -> Result<Self, AppError> {
        let manifest: Self = serde_json::from_slice(bytes).map_err(|_| manifest_error())?;
        if manifest.version == 1 {
            return Err(unauthenticated());
        }
        if manifest.version != 2 || !hex(&manifest.job_id, 32) || manifest.entries.len() > MAX_FILES {
            return Err(manifest_error());
        }
        let mut authentication = [0u8; 32];
        let length = STANDARD
            .decode_slice(&manifest.authentication, &mut authentication)
            .map_err(|_| unauthenticated())?;
        manifest
            .mac(key)?
            .verify_slice(&authentication[..length])
            .map_err(|_| unauthenticated())?;
        if !paths_are_unique(&manifest.entries) {
            return Err(manifest_error());
        }
        for entry in &manifest.entries {
            let relative = relative(&entry.path)?;
            if entry.format != Format::for_bulk(relative).ok() {
                return Err(manifest_error());
            }
            match &entry.result {
                ResultState::Masked {
                    keyset_id,
                    sha256,
                    options,
                } => {
                    let format = entry.format.ok_or_else(manifest_error)?;
                    if !hex(keyset_id, 32) || !hex(sha256, 64) || !options.matches(format) {
                        return Err(manifest_error());
                    }
                }
                ResultState::Restored => return Err(manifest_error()),
                ResultState::Waiting | ResultState::Skipped { .. } | ResultState::Failed { .. } => {}
            }
        }
        Ok(manifest)
    }
}

fn unauthenticated() -> AppError {
    AppError::new(
        "BULK_MANIFEST_UNAUTHENTICATED",
        "The Veilkit manifest could not be authenticated.",
    )
}

pub(super) fn mask_result(format: Format, value: &Value) -> Result<ResultState, AppError> {
    let keyset_id = value["keyset_id"]
        .as_str()
        .filter(|id| hex(id, 32))
        .ok_or_else(AppError::protocol)?;
    let sha256 = value["sha256"]
        .as_str()
        .filter(|hash| hex(hash, 64))
        .ok_or_else(AppError::protocol)?;
    if value["format"] != json!(format) {
        return Err(AppError::protocol());
    }
    Ok(ResultState::Masked {
        keyset_id: keyset_id.into(),
        sha256: sha256.into(),
        options: RestoreOptions::for_format(format),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_traversal_conflicting_normalized_paths_and_invalid_options() {
        let key = [5; 32];
        let entry = |path: &str, options: Value| {
            serde_json::from_value(json!({
                "path": path, "format": "csv", "result": {
                    "status": "masked", "keyset_id": "a".repeat(32), "sha256": "b".repeat(64), "options": options,
                }
            }))
            .unwrap()
        };
        let manifest = |entries: Vec<Entry>| Manifest::encode(&"c".repeat(32), &entries, &key).unwrap();
        for invalid in [
            "/sample.csv",
            "../sample.csv",
            "dir/../sample.csv",
            "dir//sample.csv",
            "dir\\sample.csv",
        ] {
            assert!(Manifest::parse(&manifest(vec![entry(invalid, json!({"header": true}))]), &key).is_err());
        }
        assert!(Manifest::parse(
            &manifest(vec![entry("sample.csv", json!({"engine": "openpyxl"}))]),
            &key
        )
        .is_err());
        assert!(Manifest::parse(
            &manifest(vec![
                entry("É.csv", json!({"header": true})),
                entry("e\u{0301}.CSV", json!({"header": false})),
            ]),
            &key
        )
        .is_err());
        assert!(Manifest::parse(&manifest(vec![entry("dir/sample.csv", json!({"header": false}))]), &key).is_ok());
    }
}
