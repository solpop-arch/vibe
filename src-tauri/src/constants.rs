pub const IGNORED: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    ".next",
    "dist",
    ".claude",
    "__pycache__",
    "venv",
    "build",
    "bin",
    "obj",
    "vendor",
];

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
