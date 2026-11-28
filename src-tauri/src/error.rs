use serde::Serialize;
use serde_json::Value;

/// An error the screen can show by `code`. `message` is a fixed English sentence.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppError {
    pub code: String,
    pub message: String,
}

impl AppError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.to_owned(),
            message: message.to_owned(),
        }
    }

    pub fn from_sidecar(error: &Value) -> Self {
        let code = error
            .pointer("/data/name")
            .and_then(Value::as_str)
            .unwrap_or("SIDECAR_ERROR");
        let message = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("The sidecar reported an error.");
        Self::new(code, message)
    }

    pub fn method_not_allowed() -> Self {
        Self::new("METHOD_NOT_ALLOWED", "The screen cannot call this sidecar method.")
    }

    pub fn invalid_params() -> Self {
        Self::new("INVALID_PARAMS", "The request parameters are invalid.")
    }

    pub fn request_too_large() -> Self {
        Self::new("REQUEST_TOO_LARGE", "The request exceeds the sidecar input limit.")
    }

    pub fn start_failed() -> Self {
        Self::new("SIDECAR_START_FAILED", "The veilkit sidecar could not start.")
    }

    pub fn not_bundled() -> Self {
        Self::new(
            "SIDECAR_NOT_BUNDLED",
            "This build does not include the veilkit runtime yet.",
        )
    }

    pub fn exited() -> Self {
        Self::new("SIDECAR_EXITED", "The veilkit sidecar stopped before replying.")
    }

    pub fn protocol() -> Self {
        Self::new(
            "SIDECAR_PROTOCOL",
            "The veilkit sidecar sent a reply the app could not read.",
        )
    }

    pub fn timeout() -> Self {
        Self::new("SIDECAR_TIMEOUT", "The veilkit sidecar did not reply in time.")
    }

    pub fn profile_unavailable() -> Self {
        Self::new("PROFILE_UNAVAILABLE", "The app data folder is unavailable.")
    }

    pub fn key_missing() -> Self {
        Self::new(
            "KEY_MISSING",
            "The keyset store exists but its key is not in the keychain.",
        )
    }

    pub fn key_invalid() -> Self {
        Self::new("KEY_INVALID", "The keychain item does not hold a 32-byte key.")
    }

    pub fn keychain_unavailable() -> Self {
        Self::new("KEYCHAIN_UNAVAILABLE", "The keychain could not be read or written.")
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}
