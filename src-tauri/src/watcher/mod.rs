mod debounce;

use crate::constants::{is_ignored_entry, is_tmp_file};
use crate::link_index::{is_md, LinkGraph};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize)]
pub struct FileChangedPayload {
    pub paths: Vec<String>,
    pub kind: String,
}

struct WatchFilter {
    root: PathBuf,
    resolved_root: Option<PathBuf>,
}

impl WatchFilter {
    fn new(root: PathBuf) -> Self {
        let resolved_root = root.canonicalize().ok().filter(|c| c != &root);
        Self {
            root,
            resolved_root,
        }
    }

    fn is_ignored(&self, path: &Path) -> bool {
        is_ignored(path, &self.root, self.resolved_root.as_deref())
    }
}

pub fn spawn_watcher(
    root: PathBuf,
    app: AppHandle,
    graph: Arc<LinkGraph>,
    mode: RecursiveMode,
) -> Result<RecommendedWatcher, notify::Error> {
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let mut watcher = RecommendedWatcher::new(tx, Config::default())?;
    watcher.watch(&root, mode)?;

    let filter = WatchFilter::new(root);

    std::thread::spawn(move || {
        debounce::debounced_receiver(rx, Duration::from_millis(150), |events| {
            for event in &events {
                for p in &event.paths {
                    if filter.is_ignored(p) {
                        continue;
                    }
                    apply_to_graph(&graph, &event.kind, p);
                }
            }
            let payload = build_payload(events, &filter);
            if !payload.paths.is_empty() {
                let _ = app.emit("file-changed", &payload);
            }
        });
    });

    Ok(watcher)
}

fn apply_to_graph(graph: &LinkGraph, kind: &EventKind, path: &Path) {
    if !is_md(path) {
        return;
    }
    match kind {
        EventKind::Remove(_) => graph.remove_file(path),
        _ => match std::fs::read_to_string(path) {
            Ok(source) => graph.reindex_file(path, &source),
            Err(_) => graph.remove_file(path),
        },
    }
}

fn build_payload(events: Vec<Event>, filter: &WatchFilter) -> FileChangedPayload {
    let mut paths = Vec::new();
    let mut kind = "modify".to_string();
    for event in &events {
        let filtered = event
            .paths
            .iter()
            .filter(|p| !filter.is_ignored(p))
            .map(|p| p.to_string_lossy().into_owned());
        paths.extend(filtered);
        kind = classify_kind(&event.kind);
    }
    paths.sort();
    paths.dedup();
    FileChangedPayload { paths, kind }
}

fn is_ignored(path: &Path, root: &Path, resolved_root: Option<&Path>) -> bool {
    // Temp files of atomic writes (ours and other tools'); the rename that
    // follows reports the real file.
    if path
        .file_name()
        .is_some_and(|n| is_tmp_file(&n.to_string_lossy()))
    {
        return true;
    }
    let (rel, initial_parent) = if let Ok(r) = path.strip_prefix(root) {
        (r, root.file_name().and_then(|n| n.to_str()))
    } else if let Some(rr) = resolved_root {
        if let Ok(r) = path.strip_prefix(rr) {
            (r, rr.file_name().and_then(|n| n.to_str()))
        } else {
            (path, None)
        }
    } else {
        (path, None)
    };
    let mut iter = rel.components();
    let mut parent: Option<String> = initial_parent.map(str::to_owned);
    while let Some(comp) = iter.next() {
        let name = comp.as_os_str().to_string_lossy();
        if name == ".git" {
            // Allow only the files that indicate git state changes.
            let rest: Vec<String> = iter
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect();
            let joined = rest.join("/");
            if joined == "HEAD" || joined == "index" || joined.starts_with("refs/heads/") {
                return false;
            }
            return true;
        }
        if is_ignored_entry(name.as_ref(), parent.as_deref()) {
            return true;
        }
        parent = Some(name.into_owned());
    }
    false
}

fn classify_kind(kind: &notify::EventKind) -> String {
    use notify::EventKind::*;
    match kind {
        Create(_) => "create",
        Modify(_) => "modify",
        Remove(_) => "remove",
        _ => "modify",
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn temp_files_of_atomic_writes_are_ignored() {
        let root = Path::new("/p");
        assert!(is_ignored(Path::new("/p/.a.md.tmp.123"), root, None));
        assert!(is_ignored(Path::new("/p/a.md.tmp.123"), root, None));
        assert!(!is_ignored(Path::new("/p/a.md"), root, None));
        assert!(!is_ignored(Path::new("/p/x.tmp.y/a.md"), root, None));
    }

    #[test]
    fn git_state_files_pass_while_other_git_internals_are_ignored() {
        let root = Path::new("/p");
        assert!(!is_ignored(Path::new("/p/.git/HEAD"), root, None));
        assert!(!is_ignored(Path::new("/p/.git/index"), root, None));
        assert!(!is_ignored(Path::new("/p/.git/refs/heads/main"), root, None));
        assert!(!is_ignored(Path::new("/p/.git/refs/heads/feat/x"), root, None));
        assert!(is_ignored(Path::new("/p/.git/objects/ab/1234"), root, None));
        assert!(is_ignored(Path::new("/p/.git/FETCH_HEAD"), root, None));
        assert!(is_ignored(Path::new("/p/.git/index.lock"), root, None));
        assert!(is_ignored(Path::new("/p/.git/refs/tags/v1"), root, None));
        assert!(is_ignored(Path::new("/p/.git"), root, None));
        assert!(is_ignored(Path::new("/p/.git/index.tmp.99"), root, None));
        assert!(is_ignored(Path::new("/p/.claude/worktrees/w/.git/HEAD"), root, None));
    }

    #[test]
    fn changes_are_seen_in_a_project_inside_a_folder_named_build() {
        let root = Path::new("/x/build/app");
        assert!(!is_ignored(Path::new("/x/build/app/a.md"), root, None));
        assert!(is_ignored(Path::new("/x/build/app/build/a.md"), root, None));
        assert!(!is_ignored(Path::new("/x/build/app/bin/tool.sh"), root, None));
        assert!(!is_ignored(Path::new("/x/build/app/.claude/CLAUDE.md"), root, None));
        assert!(!is_ignored(Path::new("/x/build/app/worktrees/a.md"), root, None));
        assert!(is_ignored(Path::new("/x/build/app/.claude/worktrees/w/a.md"), root, None));
        assert!(is_ignored(Path::new("/x/build/app/.worktrees/w/a.md"), root, None));
        assert!(is_ignored(Path::new("/x/build/other/a.md"), root, None));
    }

    #[test]
    fn a_change_reported_under_the_resolved_root_is_judged_the_same() {
        let filter = WatchFilter {
            root: PathBuf::from("/var/app"),
            resolved_root: Some(PathBuf::from("/private/var/build/app")),
        };
        assert!(!filter.is_ignored(Path::new("/private/var/build/app/a.md")));
        assert!(filter.is_ignored(Path::new("/private/var/build/app/build/a.md")));
        assert!(filter.is_ignored(Path::new("/private/var/build/app/.claude/worktrees/w/a.md")));
        assert!(!filter.is_ignored(Path::new("/private/var/build/app/.claude/CLAUDE.md")));

        #[cfg(unix)]
        {
            let base = std::env::temp_dir()
                .join(format!("vibe-watch-symlink-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&base);
            let real = base.join("build/app");
            std::fs::create_dir_all(&real).unwrap();
            let link = base.join("link");
            std::os::unix::fs::symlink(&real, &link).unwrap();

            let real_canon = real.canonicalize().unwrap();
            let live = WatchFilter::new(link.clone());
            assert!(!live.is_ignored(&real_canon.join("a.md")));
            assert!(live.is_ignored(&real_canon.join("build/a.md")));
            assert!(!live.is_ignored(&link.join("a.md")));
            assert!(live.is_ignored(&link.join("build/a.md")));

            let _ = std::fs::remove_dir_all(&base);
        }
    }
}
