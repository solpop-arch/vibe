//! "Open this file" requests (OS open events, CLI argument).
//!
//! Requests are queued until the frontend takes them, so one that arrives before
//! the webview is ready is not lost. Taking a request also decides which folder
//! becomes the project; reading the files still goes through the usual
//! root-checked commands.

use serde::Serialize;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub struct OpenQueue(Mutex<Vec<PathBuf>>);

impl OpenQueue {
    pub fn push(&self, paths: impl IntoIterator<Item = PathBuf>) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).extend(paths);
    }

    pub fn take(&self) -> Vec<PathBuf> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct OpenPlan {
    /// Folder to switch to. `None` keeps the current project.
    pub project: Option<String>,
    /// Files to open as tabs, in request order. The last one is shown.
    pub files: Vec<OpenFile>,
    pub failed: Vec<OpenFailure>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct OpenFile {
    pub name: String,
    pub path: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct OpenFailure {
    pub path: String,
    pub reason: FailureReason,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FailureReason {
    NotFound,
    Unreadable,
    /// Neither a regular file nor a folder.
    Unsupported,
    /// Given together with other files, but outside the chosen project.
    OtherFolder,
}

struct Target {
    given: PathBuf,
    real: PathBuf,
    is_dir: bool,
}

/// Same file system entry. Identity rather than string comparison, so symlinks,
/// case-insensitive volumes and NFC/NFD spellings (macOS) all match.
#[cfg(unix)]
fn same_entry(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (std::fs::metadata(a), std::fs::metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_entry(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

fn contains(dir: &Path, path: &Path) -> bool {
    path.ancestors().skip(1).any(|a| same_entry(a, dir))
}

/// Spell `file` (inside `dir`) the way the explorer and watcher do: the
/// canonical folder followed by the names as stored on disk.
fn path_under(dir: &Path, file: &Path) -> Option<PathBuf> {
    let base = file.ancestors().skip(1).find(|a| same_entry(a, dir))?;
    let mut out = dir.canonicalize().ok()?;
    let mut walked = base.to_path_buf();
    for part in file.strip_prefix(base).ok()?.components() {
        walked.push(part);
        out.push(stored_name(&out, &walked)?);
    }
    Some(out)
}

fn stored_name(parent: &Path, entry: &Path) -> Option<std::ffi::OsString> {
    let wanted = entry.file_name()?;
    let mut alias = None;
    // An unlistable folder keeps the given spelling.
    for found in std::fs::read_dir(parent).into_iter().flatten().flatten() {
        if found.file_name() == wanted {
            return Some(found.file_name());
        }
        if alias.is_none() && same_entry(&found.path(), entry) {
            alias = Some(found.file_name());
        }
    }
    Some(alias.unwrap_or_else(|| wanted.to_os_string()))
}

enum Project {
    Current(PathBuf),
    /// Folder, and the string to hand to the frontend.
    Switch(PathBuf, String),
}

fn project_for_folder(dir: &Path, current: Option<&Path>, registered: &[String]) -> Project {
    if let Some(cur) = current.filter(|c| same_entry(c, dir)) {
        return Project::Current(cur.to_path_buf());
    }
    // Reuse the registered spelling so the project list gets no duplicate.
    let name = registered
        .iter()
        .find(|r| same_entry(Path::new(r), dir))
        .cloned()
        .unwrap_or_else(|| dir.to_string_lossy().into_owned());
    Project::Switch(dir.to_path_buf(), name)
}

/// The current project if it holds every file, else the deepest registered
/// project that does, else the folder of one of the files that holds the rest.
/// When nothing holds them all, the last file decides.
fn project_for_files(files: &[&Path], current: Option<&Path>, registered: &[String]) -> Project {
    let last = files[files.len() - 1];
    let holds_all = |dir: &Path| files.iter().all(|f| contains(dir, f));

    if let Some(cur) = current.filter(|c| holds_all(c)) {
        return Project::Current(cur.to_path_buf());
    }
    for dir in last.ancestors().skip(1) {
        let known = registered.iter().any(|r| same_entry(Path::new(r), dir));
        if known && holds_all(dir) {
            return project_for_folder(dir, current, registered);
        }
    }
    let shared = last.ancestors().skip(1).find(|dir| {
        let is_parent_of_one = files
            .iter()
            .any(|f| f.parent().is_some_and(|p| same_entry(p, dir)));
        is_parent_of_one && holds_all(dir)
    });
    match shared {
        Some(dir) => project_for_folder(dir, current, registered),
        None => project_for_files(&[last], current, registered),
    }
}

/// Decide what to do with the requested paths. The last readable one leads: a
/// folder becomes the project, a file picks the project that contains it.
pub fn plan_open(paths: &[PathBuf], current: Option<&Path>, registered: &[String]) -> OpenPlan {
    let mut plan = OpenPlan::default();
    let mut targets = Vec::new();

    for given in paths {
        let found = given
            .canonicalize()
            .and_then(|real| std::fs::metadata(&real).map(|meta| (real, meta)));
        let reason = match found {
            Ok((real, meta)) if meta.is_file() || meta.is_dir() => {
                targets.push(Target {
                    given: given.clone(),
                    real,
                    is_dir: meta.is_dir(),
                });
                continue;
            }
            Ok(_) => FailureReason::Unsupported,
            Err(e) if e.kind() == ErrorKind::NotFound => FailureReason::NotFound,
            Err(_) => FailureReason::Unreadable,
        };
        plan.failed.push(failure(given, reason));
    }

    let Some(lead) = targets.last() else {
        return plan;
    };
    let project = if lead.is_dir {
        project_for_folder(&lead.real, current, registered)
    } else {
        let files: Vec<&Path> = targets
            .iter()
            .filter(|t| !t.is_dir)
            .map(|t| t.real.as_path())
            .collect();
        project_for_files(&files, current, registered)
    };

    let (dir, switch_to) = match project {
        Project::Current(dir) => (dir, None),
        Project::Switch(dir, name) => (dir, Some(name)),
    };
    if switch_to.is_some() && std::fs::read_dir(&dir).is_err() {
        for t in &targets {
            plan.failed.push(failure(&t.given, FailureReason::Unreadable));
        }
        return plan;
    }
    plan.project = switch_to;

    for t in &targets {
        if t.is_dir {
            // Only one folder can be the project.
            if !same_entry(&t.real, &dir) {
                plan.failed.push(failure(&t.given, FailureReason::OtherFolder));
            }
            continue;
        }
        match path_under(&dir, &t.real) {
            Some(path) => {
                let file = OpenFile {
                    name: path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                    path: path.to_string_lossy().into_owned(),
                };
                // A repeated file moves to its last position.
                plan.files.retain(|f| f.path != file.path);
                plan.files.push(file);
            }
            None => plan.failed.push(failure(&t.given, FailureReason::OtherFolder)),
        }
    }
    plan
}

fn failure(path: &Path, reason: FailureReason) -> OpenFailure {
    OpenFailure {
        path: path.to_string_lossy().into_owned(),
        reason,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Tmp(PathBuf);

    impl Tmp {
        fn new() -> Self {
            static N: AtomicUsize = AtomicUsize::new(0);
            let dir = std::env::temp_dir().join(format!(
                "vibe-open-{}-{}",
                std::process::id(),
                N.fetch_add(1, Ordering::SeqCst)
            ));
            fs::create_dir_all(&dir).unwrap();
            Tmp(dir.canonicalize().unwrap())
        }
        fn file(&self, rel: &str) -> PathBuf {
            let p = self.0.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(&p, "x").unwrap();
            p
        }
        fn dir(&self, rel: &str) -> PathBuf {
            let p = self.0.join(rel);
            fs::create_dir_all(&p).unwrap();
            p
        }
    }

    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    fn paths(plan: &OpenPlan) -> Vec<String> {
        plan.files.iter().map(|f| f.path.clone()).collect()
    }

    #[test]
    fn queue_keeps_requests_until_taken_once() {
        let q = OpenQueue::default();
        q.push([PathBuf::from("/a")]);
        q.push([PathBuf::from("/b"), PathBuf::from("/c")]);
        assert_eq!(q.take(), ["/a", "/b", "/c"].map(PathBuf::from));
        assert!(q.take().is_empty());
    }

    #[test]
    fn file_inside_current_project_keeps_it() {
        let t = Tmp::new();
        let cur = t.dir("cur");
        let f = t.file("cur/docs/a.md");
        // Even when a deeper registered project also holds it.
        let plan = plan_open(std::slice::from_ref(&f), Some(&cur), &[s(&t.0.join("cur/docs"))]);
        assert_eq!(plan.project, None);
        assert_eq!(paths(&plan), [s(&f)]);
        assert_eq!(plan.files[0].name, "a.md");
    }

    #[test]
    fn file_in_registered_project_switches_to_it() {
        let t = Tmp::new();
        let cur = t.dir("cur");
        let other = t.dir("other");
        let f = t.file("other/sub/a.md");
        let plan = plan_open(std::slice::from_ref(&f), Some(&cur), &[s(&other)]);
        assert_eq!(plan.project, Some(s(&other)));
        assert_eq!(paths(&plan), [s(&f)]);
    }

    #[test]
    fn file_in_no_project_uses_its_folder() {
        let t = Tmp::new();
        let f = t.file("loose/a.md");
        let plan = plan_open(std::slice::from_ref(&f), None, &[s(&t.0.join("gone"))]);
        assert_eq!(plan.project, Some(s(&t.0.join("loose"))));
        assert_eq!(paths(&plan), [s(&f)]);
    }

    #[test]
    fn overlapping_projects_pick_the_deepest() {
        let t = Tmp::new();
        let f = t.file("outer/inner/x/a.md");
        let registered = [s(&t.0.join("outer")), s(&t.0.join("outer/inner"))];
        let plan = plan_open(&[f], None, &registered);
        assert_eq!(plan.project, Some(registered[1].clone()));
    }

    #[test]
    fn shared_name_prefix_is_not_containment() {
        let t = Tmp::new();
        let foo = t.dir("foo");
        let f = t.file("foobar/a.md");
        let plan = plan_open(&[f], Some(&foo), &[s(&foo)]);
        assert_eq!(plan.project, Some(s(&t.0.join("foobar"))));
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_spellings_match() {
        let t = Tmp::new();
        let real = t.dir("real");
        let f = t.file("real/a.md");
        let link = t.0.join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();

        // File given through a link, current project given by its real path.
        let plan = plan_open(&[link.join("a.md")], Some(&real), &[]);
        assert_eq!(plan.project, None);
        assert_eq!(paths(&plan), [s(&f)]);

        // Registered through a link: its spelling is kept for the project.
        let plan = plan_open(std::slice::from_ref(&f), None, &[s(&link)]);
        assert_eq!(plan.project, Some(s(&link)));
        assert_eq!(paths(&plan), [s(&f)]);
    }

    #[cfg(unix)]
    #[test]
    fn link_leaving_the_project_opens_the_target_project() {
        let t = Tmp::new();
        let cur = t.dir("cur");
        let f = t.file("out/a.md");
        std::os::unix::fs::symlink(&f, cur.join("a.md")).unwrap();
        let plan = plan_open(&[cur.join("a.md")], Some(&cur), &[]);
        assert_eq!(plan.project, Some(s(&t.0.join("out"))));
        assert_eq!(paths(&plan), [s(&f)]);
    }

    #[test]
    fn korean_paths() {
        let t = Tmp::new();
        let cur = t.dir("문서");
        let f = t.file("문서/회의록/한글 파일.md");
        let plan = plan_open(std::slice::from_ref(&f), Some(&cur), &[]);
        assert_eq!(plan.project, None);
        assert_eq!(paths(&plan), [s(&f)]);
    }

    // APFS treats NFC and NFD spellings as the same name.
    #[cfg(target_os = "macos")]
    #[test]
    fn korean_nfd_request_matches_nfc_names_on_disk() {
        const NFC: &str = "\u{D55C}\u{AE00}"; // 한글
        const NFD: &str = "\u{1112}\u{1161}\u{11AB}\u{1100}\u{1173}\u{11AF}";
        let t = Tmp::new();
        let cur = t.dir(NFC);
        let f = t.file(&format!("{NFC}/{NFC}.md"));
        let asked = t.0.join(NFD).join(format!("{NFD}.md"));

        let plan = plan_open(std::slice::from_ref(&asked), Some(&cur), &[]);
        assert_eq!(plan.project, None);
        assert_eq!(paths(&plan), [s(&f)]);

        let plan = plan_open(&[asked], None, &[s(&cur)]);
        assert_eq!(plan.project, Some(s(&cur)));
        assert_eq!(paths(&plan), [s(&f)]);
    }

    #[test]
    fn missing_file_is_reported_and_changes_nothing() {
        let t = Tmp::new();
        let cur = t.dir("cur");
        let gone = t.0.join("elsewhere/no.md");
        let plan = plan_open(std::slice::from_ref(&gone), Some(&cur), &[]);
        assert_eq!(plan.project, None);
        assert!(plan.files.is_empty());
        assert_eq!(plan.failed, [failure(&gone, FailureReason::NotFound)]);
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_folder_and_special_file_are_reported() {
        use std::os::unix::fs::PermissionsExt;
        let t = Tmp::new();
        let locked = t.dir("locked");
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
        let plan = plan_open(std::slice::from_ref(&locked), None, &[]);
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(plan.project, None);
        assert_eq!(plan.failed, [failure(&locked, FailureReason::Unreadable)]);

        let plan = plan_open(&[PathBuf::from("/dev/null")], None, &[]);
        assert_eq!(plan.failed[0].reason, FailureReason::Unsupported);
    }

    #[test]
    fn folder_becomes_the_project() {
        let t = Tmp::new();
        let cur = t.dir("cur");
        let sub = t.dir("cur/sub");
        let plan = plan_open(std::slice::from_ref(&sub), Some(&cur), &[]);
        assert_eq!(plan.project, Some(s(&sub)));
        assert_eq!(plan_open(std::slice::from_ref(&cur), Some(&cur), &[]).project, None);
    }

    #[test]
    fn several_files_share_one_project_in_order() {
        let t = Tmp::new();
        let cur = t.dir("cur");
        let a = t.file("set/a.md");
        let b = t.file("set/sub/b.md");
        let plan = plan_open(&[a.clone(), b.clone()], Some(&cur), &[]);
        assert_eq!(plan.project, Some(s(&t.0.join("set"))));
        assert_eq!(paths(&plan), [s(&a), s(&b)]);
        assert!(plan.failed.is_empty());
    }

    #[test]
    fn unrelated_files_follow_the_last_one() {
        let t = Tmp::new();
        let a = t.file("one/a.md");
        let b = t.file("two/b.md");
        let plan = plan_open(&[a.clone(), b.clone()], None, &[]);
        assert_eq!(plan.project, Some(s(&t.0.join("two"))));
        assert_eq!(paths(&plan), [s(&b)]);
        assert_eq!(plan.failed, [failure(&a, FailureReason::OtherFolder)]);
    }
}
