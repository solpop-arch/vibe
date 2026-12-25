use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Access denied: path escapes project root")]
    AccessDenied,
    #[error("Root not set — open a folder first")]
    NoRootSet,
    // The frontend tells these two apart by their text.
    #[error("File not found")]
    NotFound,
    #[error("Folder not found")]
    FolderNotFound,
    #[error("File too large (>2MB)")]
    FileTooLarge,
    #[error("Binary file")]
    BinaryFile,
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Action not allowed on root directory")]
    RootNotAllowed,
    #[error("Watcher error: {0}")]
    Watcher(#[from] notify::Error),
    #[error("Git error: {0}")]
    Git(#[from] git2::Error),
    #[error("A file or folder with that name already exists")]
    AlreadyExists,
    #[error("Couldn't move to Trash: {0}")]
    Trash(String),
    #[error("Internal lock error")]
    LockPoisoned,
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}
