pub const IGNORED: &[&str] = &[
    ".git",
    ".worktrees",
    "node_modules",
    "target",
    ".next",
    "dist",
    "__pycache__",
    "venv",
    "build",
    "obj",
    "vendor",
];

/// Whether an entry `name` inside a folder named `parent` should be hidden
/// from listings, walks, link indexing, and the file watcher.
pub fn is_ignored_entry(name: &str, parent: Option<&str>) -> bool {
    IGNORED.contains(&name) || (name == "worktrees" && parent == Some(".claude"))
}

/// Whether a dot-prefixed entry should be skipped during recursive walks
/// (`walk_dir` and `link_index`). Only the `.claude` folder is walked into.
pub fn is_walk_hidden_dot(name: &str, is_dir: bool) -> bool {
    name.starts_with('.') && !(is_dir && name == ".claude")
}

/// Temp files created by atomic writes (ours and other tools').
pub fn is_tmp_file(name: &str) -> bool {
    name.contains(".tmp.")
}

/// The home folder or anything containing it (up to the file system root).
/// Walking such a tree would freeze the app, so only its top level is used.
pub fn is_broad_root(root: &std::path::Path) -> bool {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    covers_home(root, home.as_deref().map(std::path::Path::new))
}

fn covers_home(root: &std::path::Path, home: Option<&std::path::Path>) -> bool {
    root.parent().is_none()
        || home
            .and_then(|h| h.canonicalize().ok())
            .is_some_and(|h| h.starts_with(root))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_and_above_are_broad_but_folders_inside_are_not() {
        let base = std::env::temp_dir().canonicalize().unwrap();
        let home = base.join(format!("vibe-home-{}", std::process::id()));
        std::fs::create_dir_all(home.join("code")).unwrap();
        let home_opt = Some(home.as_path());
        assert!(covers_home(&home, home_opt));
        assert!(covers_home(&base, home_opt));
        assert!(covers_home(std::path::Path::new("/"), None));
        assert!(!covers_home(&home.join("code"), home_opt));
        let _ = std::fs::remove_dir_all(&home);
    }
}
