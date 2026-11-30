use serde_json::Value;
use tauri::State;

use crate::error::AppError;
use crate::sidecar::{Sidecar, Status};

/// `init` carries the key and stays inside the Rust shell.
pub const SCREEN_METHODS: [&str; 4] = ["capabilities", "detect", "mask_text", "restore_text"];

pub fn check_request(method: &str, params: &Value) -> Result<(), AppError> {
    if !SCREEN_METHODS.contains(&method) {
        return Err(AppError::method_not_allowed());
    }
    if !params.is_object() {
        return Err(AppError::invalid_params());
    }
    Ok(())
}

#[tauri::command]
pub async fn rpc(sidecar: State<'_, Sidecar>, method: String, params: Value) -> Result<Value, AppError> {
    check_request(&method, &params)?;
    sidecar.call(&method, params).await
}

#[tauri::command]
pub fn app_status(sidecar: State<'_, Sidecar>) -> Status {
    sidecar.status()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn screen_cannot_reach_init_or_unknown_methods() {
        for method in [
            "init",
            "preview_media",
            "prepare_payload",
            "restore_payload",
            "export_payload_image",
            "mask_file",
            "restore_file",
            "shutdown",
            "",
            "Capabilities",
        ] {
            assert_eq!(check_request(method, &json!({})), Err(AppError::method_not_allowed()));
        }
    }

    #[test]
    fn params_must_be_an_object() {
        assert_eq!(
            check_request("detect", &json!(["text"])),
            Err(AppError::invalid_params())
        );
        assert_eq!(check_request("detect", &json!({"text": "a"})), Ok(()));
    }
}
