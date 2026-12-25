use crate::open_request::{plan_open, OpenPlan, OpenQueue};
use crate::state::AppState;
use tauri::State;

/// Queue paths sent by the OS, then wake the frontend and raise the window.
/// If the frontend is not listening yet it picks them up when it starts.
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn receive(app: &tauri::AppHandle, paths: impl IntoIterator<Item = std::path::PathBuf>) {
    use tauri::{Emitter, Manager};

    app.state::<OpenQueue>().push(paths);
    let _ = app.emit("open-requested", ());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Hand the queued request to the frontend, which switches projects and opens
/// tabs (after asking about unsaved edits).
#[tauri::command]
pub fn take_open_request(
    registered: Vec<String>,
    queue: State<OpenQueue>,
    state: State<AppState>,
) -> Option<OpenPlan> {
    let paths = queue.take();
    if paths.is_empty() {
        return None;
    }
    let current = state.get_root().ok();
    Some(plan_open(&paths, current.as_deref(), &registered))
}
