#[cfg(unix)]
mod bulk;
mod commands;
mod error;
mod files;
mod keystore;
mod profile;
mod sidecar;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let identifier = app.config().identifier.clone();
            let profile = profile::Profile::resolve(app.handle(), &identifier)?;
            app.manage(sidecar::Sidecar::new(profile));
            app.manage(files::FileSelection::default());
            #[cfg(unix)]
            app.manage(bulk::Bulk::default());
            Ok(())
        })
        .on_window_event(|window, event| {
            files::on_window_event(window, event);
            #[cfg(unix)]
            bulk::on_window_event(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::rpc,
            commands::app_status,
            files::pick_file,
            #[cfg(unix)]
            files::process_file,
            files::preview_media,
            files::prepare_payload,
            files::restore_payload,
            files::export_payload_image,
            #[cfg(unix)]
            bulk::bulk_pick,
            #[cfg(unix)]
            bulk::bulk_start,
            #[cfg(unix)]
            bulk::bulk_status,
            #[cfg(unix)]
            bulk::bulk_control,
            #[cfg(unix)]
            bulk::bulk_retry,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build the Veilkit app")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<sidecar::Sidecar>().shutdown();
            }
        });
}
