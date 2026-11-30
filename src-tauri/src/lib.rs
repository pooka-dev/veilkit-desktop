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
            app.manage(bulk::Bulk::default());
            Ok(())
        })
        .on_window_event(|window, event| {
            files::on_window_event(window, event);
            bulk::on_window_event(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::rpc,
            commands::app_status,
            files::pick_file,
            files::process_file,
            bulk::bulk_pick,
            bulk::bulk_start,
            bulk::bulk_status,
            bulk::bulk_control,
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
