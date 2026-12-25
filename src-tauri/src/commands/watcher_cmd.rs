use crate::constants::is_broad_root;
use crate::error::AppError;
use crate::link_index::LinkGraph;
use crate::state::AppState;
use crate::watcher;
use notify::RecursiveMode;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

pub fn set_root_internal(
    path: String,
    state: &AppState,
    app: AppHandle,
) -> Result<String, AppError> {
    let root = PathBuf::from(&path);
    if !root.exists() || !root.is_dir() {
        return Err(AppError::Io(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "Directory not found",
        )));
    }
    let canonical = root.canonicalize()?;

    // A home-sized folder is neither indexed nor watched below its top level.
    let broad = is_broad_root(&canonical);
    let graph = state.link_graph.clone();
    let mode = if broad {
        RecursiveMode::NonRecursive
    } else {
        RecursiveMode::Recursive
    };

    // Hold watcher lock for the full transition to avoid inconsistent state
    let mut w = state.watcher.lock().map_err(|_| AppError::LockPoisoned)?;
    move_project(&mut w, &state.root, &graph, &canonical, broad, || {
        watcher::spawn_watcher(canonical.clone(), app.clone(), graph.clone(), mode)
    })?;

    // Background: walk project, parse md files, populate graph.
    let root_for_event = canonical.to_string_lossy().into_owned();
    std::thread::spawn(move || {
        // Returns at once when the graph has no root.
        graph.build_sync();
        let _ = app.emit("link-index-ready", root_for_event);
    });

    Ok(canonical.to_string_lossy().into_owned())
}

/// Point root, link graph and watcher at `canonical`.
fn move_project<W>(
    watcher: &mut Option<W>,
    root: &Mutex<Option<PathBuf>>,
    graph: &LinkGraph,
    canonical: &Path,
    broad: bool,
    start: impl FnOnce() -> Result<W, notify::Error>,
) -> Result<(), AppError> {
    // Start the new watcher first: when that fails (Linux watch limit), root,
    // graph and watcher all stay with the previous project.
    let started = start()?;
    *watcher = None; // stop existing watcher
    *root.lock().map_err(|_| AppError::LockPoisoned)? = Some(canonical.to_path_buf());
    // Reset graph synchronously so stale data from the previous project is
    // never observable before the background build finishes.
    graph.set_root((!broad).then(|| canonical.to_path_buf()));
    *watcher = Some(started);
    Ok(())
}

#[tauri::command]
pub fn set_root(
    path: String,
    state: State<AppState>,
    app: AppHandle,
) -> Result<String, AppError> {
    set_root_internal(path, &state, app)
}

#[tauri::command]
pub fn get_root(state: State<AppState>) -> Result<String, AppError> {
    state
        .get_root()
        .map(|p| p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_that_cannot_be_watched_leaves_the_previous_project() {
        let old = PathBuf::from("/old");
        let root = Mutex::new(Some(old.clone()));
        let graph = LinkGraph::new();
        graph.set_root(Some(old.clone()));
        let mut watcher = Some("old watcher");

        let failed = move_project(&mut watcher, &root, &graph, Path::new("/new"), false, || {
            Err(notify::Error::generic("too many watches"))
        });
        assert!(failed.is_err());
        assert_eq!(*root.lock().unwrap(), Some(old.clone()));
        assert_eq!(graph.root(), Some(old));
        assert_eq!(watcher, Some("old watcher"));

        move_project(&mut watcher, &root, &graph, Path::new("/new"), false, || Ok("new watcher")).unwrap();
        assert_eq!(*root.lock().unwrap(), Some(PathBuf::from("/new")));
        assert_eq!(graph.root(), Some(PathBuf::from("/new")));
        assert_eq!(watcher, Some("new watcher"));
    }
}
