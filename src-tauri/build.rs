fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "rpc",
            "app_status",
            "pick_file",
            "process_file",
            "bulk_pick",
            "bulk_start",
            "bulk_status",
            "bulk_control",
            "bulk_retry",
        ])),
    )
    .expect("failed to run tauri-build");
}
