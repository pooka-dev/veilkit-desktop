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
            Ok(())
        })
        .on_window_event(files::on_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::rpc,
            commands::app_status,
            files::pick_file,
            files::process_file,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build the Veilkit app")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<sidecar::Sidecar>().shutdown();
            }
        });
}
