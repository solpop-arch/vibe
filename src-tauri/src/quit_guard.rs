//! Dock quit, logout and restart send `terminate:`, which ends the app without
//! asking the window. While the frontend reports unsaved text, the quit is
//! cancelled and turned into a window close, where the user is asked.

use std::sync::atomic::{AtomicBool, Ordering};

static UNSAVED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn set_unsaved(unsaved: bool) {
    UNSAVED.store(unsaved, Ordering::Relaxed);
}

#[cfg(target_os = "macos")]
pub use macos::install;

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use std::ffi::{c_char, c_void};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Manager};

    static APP: OnceLock<AppHandle> = OnceLock::new();

    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *mut c_void;
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn class_addMethod(
            class: *mut c_void,
            selector: *const c_void,
            implementation: *const c_void,
            types: *const c_char,
        ) -> u8;
    }

    // NSApplicationTerminateReply
    const CANCEL: usize = 0;
    const NOW: usize = 1;

    extern "C" fn should_terminate(_: *mut c_void, _: *const c_void, _: *mut c_void) -> usize {
        if !UNSAVED.load(Ordering::Relaxed) {
            return NOW;
        }
        match APP.get() {
            Some(app) if app.get_webview_window("main").is_some() => {
                crate::menu::close_main(app);
                CANCEL
            }
            _ => NOW,
        }
    }

    /// tao's app delegate has no `applicationShouldTerminate:`, so it is added
    /// to that class. Call after the event loop exists (from `setup`).
    pub fn install(app: &AppHandle) {
        let _ = APP.set(app.clone());
        // SAFETY: the names are NUL-terminated, and the function matches the
        // type encoding (NSUInteger returned; self, _cmd, sender).
        let added = unsafe {
            let class = objc_getClass(c"TaoAppDelegateParent".as_ptr());
            !class.is_null()
                && class_addMethod(
                    class,
                    sel_registerName(c"applicationShouldTerminate:".as_ptr()),
                    should_terminate as *const c_void,
                    c"Q@:@".as_ptr(),
                ) != 0
        };
        if !added {
            eprintln!("quit guard not installed: Dock quit won't ask about unsaved text");
        }
    }
}
