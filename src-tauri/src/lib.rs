mod commands;
pub mod constants;
mod error;
#[cfg(target_os = "macos")]
mod menu;
pub mod link_index;
mod open_request;
mod quit_guard;
mod state;
pub mod watcher;

use commands::{dialog, file_ops, git, link_index as link_index_cmd, open_cmd, shell, watcher_cmd};
use open_request::OpenQueue;
use state::AppState;
use tauri::Manager;
use tauri_plugin_cli::CliExt;

pub fn run() {
    let builder = tauri::Builder::default();
    // The predefined Quit item ends the app without asking the window, so
    // unsaved tabs would be lost. Replace it with one that closes the window.
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::handle);
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_cli::init())
        .manage(AppState::new())
        .manage(OpenQueue::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            quit_guard::install(app.handle());

            // Handle CLI argument: `vibe /path/to/project` or `vibe /path/to/file`
            if let Ok(matches) = app.cli().matches() {
                if let Some(arg) = matches.args.get("path") {
                    if let serde_json::Value::String(val) = &arg.value {
                        if std::path::Path::new(val).is_dir() {
                            let state = app.state::<AppState>();
                            let handle = app.handle().clone();
                            let _ = watcher_cmd::set_root_internal(
                                val.to_string(),
                                &state,
                                handle,
                            );
                        } else if !val.is_empty() {
                            app.state::<OpenQueue>().push([val.into()]);
                        }
                    }
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            file_ops::list_files,
            file_ops::list_all_files,
            file_ops::read_file,
            file_ops::write_file,
            file_ops::create_item,
            file_ops::delete_item,
            file_ops::rename_item,
            file_ops::read_image,
            watcher_cmd::set_root,
            watcher_cmd::get_root,
            dialog::pick_folder,
            git::git_status,
            git::git_diff,
            link_index_cmd::get_outgoing_links,
            link_index_cmd::get_backlinks,
            link_index_cmd::get_broken_links,
            link_index_cmd::get_orphan_docs,
            link_index_cmd::get_graph_data,
            shell::open_external,
            open_cmd::take_open_request,
            quit_guard::set_unsaved,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app, _event| {
            // Files and folders sent by the OS (Finder, `open -a`).
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                open_cmd::receive(_app, urls.iter().filter_map(|u| u.to_file_path().ok()));
            }
        });
}
