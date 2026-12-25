use crate::constants::{is_broad_root, is_ignored_entry, is_tmp_file, is_walk_hidden_dot};
use crate::error::AppError;
use crate::state::AppState;
use base64::Engine;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::State;

const MAX_FILE_SIZE: u64 = 2 * 1024 * 1024;
const MAX_IMAGE_SIZE: u64 = 10 * 1024 * 1024;
const MAX_WALK_DEPTH: u32 = 20;
/// Files and folders (ignored ones not counted) the dashboard will walk. The
/// largest working folder measured while choosing it had about 10,000; far
/// beyond that, listing and line-counting every document stalls the window.
const MAX_WALK_ENTRIES: usize = 50_000;

fn validate_path(root: &Path, raw: &str, allow_root: bool) -> Result<PathBuf, AppError> {
    let resolved = if raw.is_empty() {
        root.to_path_buf()
    } else {
        PathBuf::from(raw)
    };

    let canonical = resolved.canonicalize().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound if resolved.parent().is_some_and(Path::is_dir) => {
            AppError::NotFound
        }
        std::io::ErrorKind::NotFound => AppError::FolderNotFound,
        _ => AppError::AccessDenied,
    })?;
    let canonical_root = root.canonicalize().map_err(|_| AppError::AccessDenied)?;

    if canonical == canonical_root {
        if !allow_root {
            return Err(AppError::RootNotAllowed);
        }
        return Ok(canonical);
    }

    if !canonical.starts_with(&canonical_root) {
        return Err(AppError::AccessDenied);
    }
    Ok(canonical)
}

fn validate_new_path(root: &Path, raw: &str) -> Result<PathBuf, AppError> {
    let path = PathBuf::from(raw);
    let parent = path
        .parent()
        .ok_or(AppError::AccessDenied)?;
    let parent_canonical = parent.canonicalize().map_err(|_| AppError::AccessDenied)?;
    let root_canonical = root.canonicalize().map_err(|_| AppError::AccessDenied)?;
    if !parent_canonical.starts_with(&root_canonical) {
        return Err(AppError::AccessDenied);
    }
    let filename = path
        .file_name()
        .ok_or(AppError::AccessDenied)?;
    Ok(parent_canonical.join(filename))
}

/// Like `validate_path`, but only the parent is canonicalized so a symlink
/// itself (not its target) is the resolved item. The root itself is rejected.
fn validate_link_aware(root: &Path, raw: &str) -> Result<PathBuf, AppError> {
    let path = PathBuf::from(raw);
    let name = path.file_name().ok_or(AppError::AccessDenied)?;
    let parent = path.parent().ok_or(AppError::AccessDenied)?;
    let parent_canonical = parent.canonicalize().map_err(|_| AppError::AccessDenied)?;
    let root_canonical = root.canonicalize().map_err(|_| AppError::AccessDenied)?;
    if !parent_canonical.starts_with(&root_canonical) {
        return Err(AppError::AccessDenied);
    }
    Ok(parent_canonical.join(name))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub modified_ms: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirListing {
    pub current_path: String,
    pub items: Vec<FileEntry>,
}

#[tauri::command]
pub fn list_files(
    path: Option<String>,
    include_mtime: Option<bool>,
    state: State<AppState>,
) -> Result<DirListing, AppError> {
    let root = state.get_root()?;
    let target = match &path {
        Some(p) if !p.is_empty() => validate_path(&root, p, true)?,
        _ => root.canonicalize().map_err(|_| AppError::AccessDenied)?,
    };
    list_dir(&target, include_mtime.unwrap_or(false))
}

fn list_dir(target: &Path, want_mtime: bool) -> Result<DirListing, AppError> {
    let parent_name = target.file_name().and_then(|n| n.to_str());
    let mut entries: Vec<FileEntry> = std::fs::read_dir(target)?
        .filter_map(|e| e.ok())
        .filter(|e| {
            let name = e.file_name();
            let name_str = name.to_string_lossy();
            !is_ignored_entry(&name_str, parent_name) && !is_tmp_file(&name_str)
        })
        .map(|e| {
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            // stat syscall only when dashboard asks for mtime — Explorer nav stays cheap
            let modified_ms = if want_mtime {
                e.metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
            } else {
                None
            };
            FileEntry {
                name: e.file_name().to_string_lossy().into_owned(),
                path: e.path().to_string_lossy().into_owned(),
                is_directory: is_dir,
                modified_ms,
            }
        })
        .collect();

    entries.sort_by(|a, b| match (a.is_directory, b.is_directory) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(DirListing {
        current_path: target.to_string_lossy().into_owned(),
        items: entries,
    })
}

#[derive(Serialize)]
pub struct FileContent {
    pub content: String,
}

#[tauri::command]
pub fn read_file(path: String, state: State<AppState>) -> Result<FileContent, AppError> {
    let root = state.get_root()?;
    let validated = validate_path(&root, &path, true)?;
    let meta = std::fs::metadata(&validated)?;
    if meta.len() > MAX_FILE_SIZE {
        return Err(AppError::FileTooLarge);
    }
    let bytes = std::fs::read(&validated)?;
    let probe_len = bytes.len().min(8192);
    if bytes[..probe_len].contains(&0u8) {
        return Err(AppError::BinaryFile);
    }
    let content = String::from_utf8(bytes).map_err(|_| AppError::BinaryFile)?;
    Ok(FileContent { content })
}

#[tauri::command]
pub fn write_file(
    path: String,
    content: String,
    create: Option<bool>,
    state: State<AppState>,
) -> Result<(), AppError> {
    let root = state.get_root()?;
    write_within(&root, &path, &content, create.unwrap_or(false))
}

/// `create` is only for a file that is gone, as long as its folder is there.
/// It never replaces anything: a file that has come back is a conflict.
fn write_within(root: &Path, raw: &str, content: &str, create: bool) -> Result<(), AppError> {
    if !create {
        atomic_write(&validate_path(root, raw, false)?, content.as_bytes())?;
        return Ok(());
    }
    match validate_path(root, raw, false) {
        Err(AppError::NotFound) => {}
        Ok(_) => return Err(AppError::AlreadyExists),
        Err(e) => return Err(e),
    }
    let new = validate_new_path(root, raw)?;
    // A link that leads nowhere is still something there.
    if new.symlink_metadata().is_ok() {
        return Err(AppError::NotFound);
    }
    write_new(&new, content.as_bytes())
}

/// Fails if anything took the name in the meantime. There is no old content to
/// protect, so the file is written in place; a half-written one is removed.
fn write_new(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    let mut file = std::fs::File::create_new(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => AppError::AlreadyExists,
        _ => e.into(),
    })?;
    if let Err(e) = file.write_all(bytes) {
        drop(file);
        let _ = std::fs::remove_file(path);
        return Err(e.into());
    }
    Ok(())
}

/// Write via a sibling temp file + rename so an interrupted save never leaves a
/// truncated file. The temp name contains `.tmp.`, which the explorer and
/// watcher already skip. Existing permissions are preserved.
fn atomic_write(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let tmp = target.with_file_name(format!(".{}.tmp.{}", name, std::process::id()));
    let result = (|| {
        std::fs::write(&tmp, bytes)?;
        if let Ok(meta) = std::fs::metadata(target) {
            let _ = std::fs::set_permissions(&tmp, meta.permissions());
        }
        std::fs::rename(&tmp, target)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

#[tauri::command]
pub fn create_item(
    path: String,
    is_directory: bool,
    state: State<AppState>,
) -> Result<(), AppError> {
    let root = state.get_root()?;
    let validated = validate_new_path(&root, &path)?;
    create(&validated, is_directory)
}

/// Never touches something that is already there.
fn create(path: &Path, is_directory: bool) -> Result<(), AppError> {
    let made = if is_directory {
        std::fs::create_dir(path)
    } else {
        std::fs::File::create_new(path).map(drop)
    };
    made.map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => AppError::AlreadyExists,
        _ => e.into(),
    })
}

/// Whether the folder has an entry spelled exactly like `path`.
fn is_listed(path: &Path) -> std::io::Result<bool> {
    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return Ok(true);
    };
    for entry in std::fs::read_dir(parent)? {
        if entry?.file_name() == name {
            return Ok(true);
        }
    }
    Ok(false)
}

#[cfg(unix)]
fn same_item(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (a.symlink_metadata(), b.symlink_metadata()) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_item(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// Move to the system Trash. A link is moved itself, never its target.
fn move_to_trash(path: &Path) -> Result<(), trash::Error> {
    #[allow(unused_mut)]
    let mut ctx = trash::TrashContext::default();
    // The default asks Finder over AppleScript, which needs its own permission.
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        ctx.set_delete_method(DeleteMethod::NsFileManager);
    }
    ctx.delete(path)
}

#[tauri::command]
pub fn delete_item(path: String, state: State<AppState>) -> Result<(), AppError> {
    let root = state.get_root()?;
    let validated = validate_link_aware(&root, &path)?;
    move_to_trash(&validated).map_err(|e| AppError::Trash(e.to_string()))
}

#[tauri::command]
pub fn rename_item(
    old_path: String,
    new_path: String,
    state: State<AppState>,
) -> Result<(), AppError> {
    let root = state.get_root()?;
    rename_within(&root, &old_path, &new_path)
}

/// A link is renamed itself, never its target.
fn rename_within(root: &Path, old: &str, new: &str) -> Result<(), AppError> {
    let from = validate_link_aware(root, old)?;
    let to = validate_new_path(root, new)?;
    rename(&from, &to)
}

/// Refuses an existing target. A target that resolves to the source without
/// being listed under that name (only case or NFC/NFD differ) is the source.
fn rename(from: &Path, to: &Path) -> Result<(), AppError> {
    if to.symlink_metadata().is_ok() && (is_listed(to)? || !same_item(from, to)) {
        return Err(AppError::AlreadyExists);
    }
    std::fs::rename(from, to)?;
    Ok(())
}

// ── Recursive file listing for dashboard ─────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AllFilesListing {
    pub root_path: String,
    pub files: Vec<FileEntry>,
    pub total_folders: u32,
    /// Only the top level was listed because the folder is too large.
    pub shallow: bool,
}

/// False once more entries than `budget` turn up; the walk stops there.
fn walk_dir(
    dir: &Path,
    files: &mut Vec<FileEntry>,
    folder_count: &mut u32,
    depth: u32,
    budget: &mut usize,
) -> bool {
    if depth >= MAX_WALK_DEPTH {
        return true;
    }
    let entries = match std::fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return true,
    };
    let parent_name = dir.file_name().and_then(|n| n.to_str());
    for entry in entries.filter_map(|e| e.ok()) {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if is_ignored_entry(&name_str, parent_name) || is_tmp_file(&name_str) {
            continue;
        }
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_walk_hidden_dot(&name_str, is_dir) {
            continue;
        }
        match budget.checked_sub(1) {
            Some(left) => *budget = left,
            None => return false,
        }
        if is_dir {
            *folder_count += 1;
            if !walk_dir(&entry.path(), files, folder_count, depth + 1, budget) {
                return false;
            }
        } else {
            let modified_ms = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64);
            files.push(FileEntry {
                name: name_str.into_owned(),
                path: entry.path().to_string_lossy().into_owned(),
                is_directory: false,
                modified_ms,
            });
        }
    }
    true
}

/// The whole tree, or only its top level when `broad` or over `limit` entries.
fn scan(root: &Path, broad: bool, limit: usize) -> AllFilesListing {
    let mut files = Vec::new();
    let mut total_folders: u32 = 0;
    let shallow = broad || !walk_dir(root, &mut files, &mut total_folders, 0, &mut { limit });
    if shallow {
        files.clear();
        total_folders = 0;
        let top = MAX_WALK_DEPTH - 1;
        walk_dir(root, &mut files, &mut total_folders, top, &mut { usize::MAX });
    }
    AllFilesListing {
        root_path: root.to_string_lossy().into_owned(),
        files,
        total_folders,
        shallow,
    }
}

// Off the main thread, so a slow walk doesn't freeze the window.
#[tauri::command(async)]
pub fn list_all_files(state: State<AppState>) -> Result<AllFilesListing, AppError> {
    let root = state.get_root()?;
    let canonical_root = root.canonicalize().map_err(|_| AppError::AccessDenied)?;
    let broad = is_broad_root(&canonical_root);
    Ok(scan(&canonical_root, broad, MAX_WALK_ENTRIES))
}

// ── Image reading (base64) ──────────────────────────────────────────────────

fn mime_from_ext(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        _ => "application/octet-stream",
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageData {
    pub data_url: String,
}

#[tauri::command]
pub fn read_image(path: String, state: State<AppState>) -> Result<ImageData, AppError> {
    let root = state.get_root()?;
    let validated = validate_path(&root, &path, true)?;
    let meta = std::fs::metadata(&validated)?;
    if meta.len() > MAX_IMAGE_SIZE {
        return Err(AppError::FileTooLarge);
    }
    let ext = validated
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    let mime = mime_from_ext(&ext);
    let bytes = std::fs::read(&validated)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(ImageData {
        data_url: format!("data:{};base64,{}", mime, b64),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmpdir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("vibe-test-{}-{}", tag, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d.canonicalize().unwrap()
    }

    #[test]
    fn atomic_write_replaces_and_leaves_no_tmp() {
        let d = tmpdir("aw");
        let f = d.join("a.md");
        std::fs::write(&f, "old").unwrap();
        atomic_write(&f, b"new").unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "new");
        let n = std::fs::read_dir(&d).unwrap().count();
        assert_eq!(n, 1);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[cfg(unix)]
    #[test]
    fn link_aware_removes_link_not_target() {
        let d = tmpdir("ln");
        let target = d.join("real.md");
        std::fs::write(&target, "x").unwrap();
        let link = d.join("link.md");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let v = validate_link_aware(&d, link.to_str().unwrap()).unwrap();
        assert_eq!(v, link);
        assert!(std::fs::symlink_metadata(&v).unwrap().file_type().is_symlink());
        std::fs::remove_file(&v).unwrap();
        assert!(target.exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn link_aware_rejects_outside_root() {
        let d = tmpdir("out");
        let root = d.join("root");
        std::fs::create_dir_all(&root).unwrap();
        let outside = d.join("x.md");
        std::fs::write(&outside, "x").unwrap();
        assert!(validate_link_aware(&root, outside.to_str().unwrap()).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    fn entry_names(dir: &Path) -> Vec<String> {
        let mut v: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        v.sort();
        v
    }

    #[test]
    fn create_never_touches_an_existing_entry() {
        let d = tmpdir("create");
        std::fs::write(d.join("a.md"), "keep").unwrap();
        std::fs::create_dir(d.join("sub")).unwrap();
        assert!(create(&d.join("a.md"), false).is_err());
        assert!(create(&d.join("sub"), true).is_err());
        assert!(create(&d.join("sub"), false).is_err());
        assert_eq!(std::fs::read_to_string(d.join("a.md")).unwrap(), "keep");
        create(&d.join("new.md"), false).unwrap();
        create(&d.join("newdir"), true).unwrap();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn rename_refuses_an_existing_target() {
        let d = tmpdir("rename");
        std::fs::write(d.join("a.md"), "a").unwrap();
        std::fs::write(d.join("b.md"), "b").unwrap();
        std::fs::create_dir(d.join("empty")).unwrap();
        std::fs::create_dir(d.join("other")).unwrap();
        assert!(rename(&d.join("a.md"), &d.join("b.md")).is_err());
        assert!(rename(&d.join("other"), &d.join("empty")).is_err());
        assert_eq!(std::fs::read_to_string(d.join("b.md")).unwrap(), "b");
        assert_eq!(std::fs::read_to_string(d.join("a.md")).unwrap(), "a");
        rename(&d.join("a.md"), &d.join("c.md")).unwrap();
        let _ = std::fs::remove_dir_all(&d);
    }

    #[cfg(unix)]
    #[test]
    fn rename_refuses_links_to_the_source() {
        let d = tmpdir("rename-link");
        std::fs::write(d.join("a.md"), "a").unwrap();
        std::fs::hard_link(d.join("a.md"), d.join("hard.md")).unwrap();
        std::os::unix::fs::symlink(d.join("a.md"), d.join("soft.md")).unwrap();
        assert!(rename(&d.join("a.md"), &d.join("hard.md")).is_err());
        assert!(rename(&d.join("a.md"), &d.join("soft.md")).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    // Case and NFC/NFD spellings name the same entry on macOS.
    #[cfg(target_os = "macos")]
    #[test]
    fn rename_allows_changing_only_case_or_normalization() {
        let d = tmpdir("rename-case");
        std::fs::write(d.join("a.md"), "a").unwrap();
        rename(&d.join("a.md"), &d.join("A.md")).unwrap();
        assert_eq!(entry_names(&d), ["A.md"]);
        let (nfc, nfd) = ("\u{D55C}.md", "\u{1112}\u{1161}\u{11AB}.md");
        rename(&d.join("A.md"), &d.join(nfc)).unwrap();
        rename(&d.join(nfc), &d.join(nfd)).unwrap();
        assert_eq!(entry_names(&d), [nfd]);
        let _ = std::fs::remove_dir_all(&d);
    }

    // Puts real items in the Trash, so it only runs when asked:
    // VIBE_TRASH_TEST_DIR=<scratch folder> cargo test trash -- --ignored
    #[cfg(unix)]
    #[test]
    #[ignore]
    fn trash_moves_files_folders_and_links_themselves() {
        let d = PathBuf::from(std::env::var("VIBE_TRASH_TEST_DIR").unwrap());
        let target = d.join("vibe-trash-check-target.md");
        let file = d.join("vibe-trash-check-file.md");
        let folder = d.join("vibe-trash-check-folder");
        let link = d.join("vibe-trash-check-link.md");
        std::fs::write(&target, "stays").unwrap();
        std::fs::write(&file, "x").unwrap();
        std::fs::create_dir_all(folder.join("inner")).unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        for item in [&file, &folder, &link] {
            move_to_trash(item).unwrap();
            assert!(item.symlink_metadata().is_err());
        }
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "stays");
        assert!(move_to_trash(&d.join("missing")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rename_moves_a_link_itself() {
        let d = tmpdir("rename-the-link");
        std::fs::write(d.join("real.md"), "x").unwrap();
        std::os::unix::fs::symlink(d.join("real.md"), d.join("link.md")).unwrap();
        rename_within(&d, d.join("link.md").to_str().unwrap(), d.join("moved.md").to_str().unwrap()).unwrap();
        assert_eq!(entry_names(&d), ["moved.md", "real.md"]);
        assert!(d.join("moved.md").symlink_metadata().unwrap().file_type().is_symlink());
        let root = d.to_str().unwrap();
        assert!(rename_within(&d, root, d.join("sub").to_str().unwrap()).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_missing_file_and_a_missing_folder_are_told_apart() {
        let d = tmpdir("missing");
        let err = |p: PathBuf| validate_path(&d, p.to_str().unwrap(), false).unwrap_err().to_string();
        assert_eq!(err(d.join("gone.md")), "File not found");
        assert_eq!(err(d.join("gone/a.md")), "Folder not found");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn write_recreates_a_file_only_when_asked() {
        let d = tmpdir("recreate");
        let root = d.join("root");
        std::fs::create_dir(&root).unwrap();
        let file = root.join("a.md");
        let at = |p: &Path| p.to_str().unwrap().to_string();
        assert!(write_within(&root, &at(&file), "x", false).is_err());
        write_within(&root, &at(&file), "x", true).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "x");
        assert!(write_within(&root, &at(&root.join("gone/a.md")), "x", true).is_err());
        assert!(write_within(&root, &at(&d.join("outside.md")), "x", true).is_err());
        assert_eq!(entry_names(&d), ["root"]);
        #[cfg(unix)]
        {
            let link = root.join("dangling.md");
            std::os::unix::fs::symlink(d.join("outside.md"), &link).unwrap();
            assert!(write_within(&root, &at(&link), "x", true).is_err());
            assert!(link.symlink_metadata().unwrap().file_type().is_symlink());
        }
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn creating_on_write_never_replaces_a_file_that_is_there() {
        let d = tmpdir("no-clobber");
        let file = d.join("a.md");
        std::fs::write(&file, "came back").unwrap();
        let err = write_within(&d, file.to_str().unwrap(), "mine", true).unwrap_err();
        assert_eq!(err.to_string(), "A file or folder with that name already exists");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "came back");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_folder_over_the_entry_limit_is_listed_shallow() {
        let d = tmpdir("limit");
        std::fs::create_dir_all(d.join("sub")).unwrap();
        std::fs::create_dir_all(d.join("node_modules")).unwrap();
        for f in ["a.md", "sub/b.md", "sub/c.md", "node_modules/d.md"] {
            std::fs::write(d.join(f), "").unwrap();
        }
        // Entries that count: a.md, sub, b.md, c.md.
        let whole = scan(&d, false, 4);
        assert!(!whole.shallow);
        assert_eq!(whole.files.len(), 3);
        let top = scan(&d, false, 3);
        assert!(top.shallow);
        assert_eq!(top.files.len(), 1);
        assert_eq!(top.total_folders, 1);
        assert!(scan(&d, true, 4).shallow);
        let _ = std::fs::remove_dir_all(&d);
    }

    fn scan_rel_paths(root: &Path) -> Vec<PathBuf> {
        let mut paths: Vec<PathBuf> = scan(root, false, MAX_WALK_ENTRIES)
            .files
            .into_iter()
            .map(|f| PathBuf::from(f.path).strip_prefix(root).unwrap().to_path_buf())
            .collect();
        paths.sort();
        paths
    }

    fn listed_names(dir: &Path) -> Vec<String> {
        list_dir(dir, false)
            .unwrap()
            .items
            .into_iter()
            .map(|e| e.name)
            .collect()
    }

    #[test]
    fn bin_and_claude_are_listed_but_claude_worktrees_is_not() {
        let d = tmpdir("claude-bin");
        for rel in [
            "bin/tool.sh",
            ".claude/CLAUDE.md",
            ".claude/worktrees/wt/hidden.md",
            ".worktrees/wt/hidden2.md",
        ] {
            let p = d.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, "").unwrap();
        }

        // File listing (list_dir)
        assert_eq!(listed_names(&d), vec![".claude", "bin"]);
        assert_eq!(listed_names(&d.join(".claude")), vec!["CLAUDE.md"]);

        // Recursive walk (scan / walk_dir)
        assert_eq!(
            scan_rel_paths(&d),
            vec![
                Path::new(".claude").join("CLAUDE.md"),
                Path::new("bin").join("tool.sh"),
            ]
        );

        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_worktrees_folder_elsewhere_is_listed() {
        let d = tmpdir("worktrees-ok");
        for rel in ["worktrees/a.md", "docs/worktrees/b.md"] {
            let p = d.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, "").unwrap();
        }

        assert_eq!(listed_names(&d), vec!["docs", "worktrees"]);
        assert_eq!(listed_names(&d.join("docs")), vec!["worktrees"]);
        assert_eq!(
            scan_rel_paths(&d),
            vec![
                Path::new("docs").join("worktrees").join("b.md"),
                Path::new("worktrees").join("a.md"),
            ]
        );

        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn other_dot_folders_are_still_skipped_by_the_walk() {
        let d = tmpdir("dot-walk");
        for rel in [
            ".claude/guide.md",
            ".claude/.secret.md",
            ".claude/.inner/x.md",
            ".github/ci.yml",
            ".env",
            "visible.md",
        ] {
            let p = d.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, "").unwrap();
        }

        assert_eq!(
            scan_rel_paths(&d),
            vec![
                Path::new(".claude").join("guide.md"),
                PathBuf::from("visible.md"),
            ]
        );

        let _ = std::fs::remove_dir_all(&d);
    }

}
