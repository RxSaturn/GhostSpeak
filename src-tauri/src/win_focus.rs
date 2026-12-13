use std::sync::atomic::{AtomicIsize, Ordering};

use tauri::WebviewWindow;

/// Tracks the foreground Win32 window handle (`HWND`) prior to summoning GhostSpeak HUD
/// and provides reliable focus stealing / restoration bypassing Windows' foreground lock.
#[derive(Debug, Default)]
pub struct FocusTracker {
    previous_hwnd: AtomicIsize,
}

impl FocusTracker {
    pub fn new() -> Self {
        Self {
            previous_hwnd: AtomicIsize::new(0),
        }
    }

    pub fn last_captured_hwnd(&self) -> Option<isize> {
        let val = self.previous_hwnd.load(Ordering::Relaxed);
        if val == 0 {
            None
        } else {
            Some(val)
        }
    }

    pub fn clear(&self) {
        self.previous_hwnd.store(0, Ordering::Relaxed);
    }

    /// Captures the currently active foreground window before focusing the HUD.
    /// Ignores the HUD's own HWND so repeated summons don't overwrite the game's handle.
    pub fn capture_foreground_before_summon(&self, self_hwnd: Option<isize>) -> Option<isize> {
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

            let fg = unsafe { GetForegroundWindow() };
            let raw = fg.0 as isize;
            if raw != 0 && Some(raw) != self_hwnd {
                self.previous_hwnd.store(raw, Ordering::Relaxed);
                return Some(raw);
            }
            self.last_captured_hwnd()
        }

        #[cfg(not(windows))]
        {
            let _ = self_hwnd;
            None
        }
    }

    /// Forces Windows focus onto the HUD window even while a Borderless Windowed game
    /// holds the foreground lock, using `AttachThreadInput` + `ShowWindow` + `SetForegroundWindow`.
    pub fn force_focus_window(&self, window: &WebviewWindow) -> Result<(), String> {
        #[cfg(windows)]
        {
            let Some(target_hwnd) = extract_window_hwnd(window) else {
                return Err("Não foi possível obter o HWND da janela do HUD".into());
            };
            force_foreground_hwnd(target_hwnd)
        }

        #[cfg(not(windows))]
        {
            let _ = window.show();
            let _ = window.set_focus();
            Ok(())
        }
    }

    /// Returns keyboard/mouse focus to the previously active game/application window.
    /// Returns `Ok(true)` if focus was restored, `Ok(false)` if no valid previous window existed.
    pub fn restore_previous_window_focus(
        &self,
        self_window: Option<&WebviewWindow>,
    ) -> Result<bool, String> {
        #[cfg(windows)]
        {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::UI::WindowsAndMessaging::IsWindow;

            let prev_raw = self.previous_hwnd.load(Ordering::Relaxed);
            if prev_raw == 0 {
                return Ok(false);
            }

            let self_raw = self_window.and_then(extract_window_hwnd);
            if Some(prev_raw) == self_raw {
                return Ok(false);
            }

            let prev_hwnd = HWND(prev_raw as *mut core::ffi::c_void);
            let is_valid = unsafe { IsWindow(prev_hwnd).as_bool() };
            if !is_valid {
                self.previous_hwnd.store(0, Ordering::Relaxed);
                return Ok(false);
            }

            force_foreground_hwnd(prev_raw)?;
            Ok(true)
        }

        #[cfg(not(windows))]
        {
            let _ = self_window;
            Ok(false)
        }
    }
}

/// Extracts the raw Win32 `HWND` as `isize` using `raw-window-handle` (crate-version independent).
pub fn extract_window_hwnd(window: &WebviewWindow) -> Option<isize> {
    #[cfg(windows)]
    {
        use raw_window_handle::{HasWindowHandle, RawWindowHandle};

        let handle = window.window_handle().ok()?;
        match handle.as_raw() {
            RawWindowHandle::Win32(win32) => Some(win32.hwnd.get()),
            _ => None,
        }
    }

    #[cfg(not(windows))]
    {
        let _ = window;
        None
    }
}

#[cfg(windows)]
fn force_foreground_hwnd(target_raw: isize) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, IsIconic,
        SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
    };

    if target_raw == 0 {
        return Err("HWND alvo inválido (0)".into());
    }

    let target = HWND(target_raw as *mut core::ffi::c_void);

    unsafe {
        let fg = GetForegroundWindow();
        let cur_thread = GetCurrentThreadId();
        let fg_thread = if !fg.0.is_null() {
            GetWindowThreadProcessId(fg, None)
        } else {
            0
        };
        let target_thread = GetWindowThreadProcessId(target, None);

        let attached_fg = fg_thread != 0
            && fg_thread != cur_thread
            && AttachThreadInput(cur_thread, fg_thread, true).as_bool();

        let attached_target = target_thread != 0
            && target_thread != cur_thread
            && target_thread != fg_thread
            && AttachThreadInput(cur_thread, target_thread, true).as_bool();

        if IsIconic(target).as_bool() {
            let _ = ShowWindow(target, SW_RESTORE);
        } else {
            let _ = ShowWindow(target, SW_SHOW);
        }

        let _ = BringWindowToTop(target);
        let focused = SetForegroundWindow(target).as_bool();

        if attached_target {
            let _ = AttachThreadInput(cur_thread, target_thread, false);
        }
        if attached_fg {
            let _ = AttachThreadInput(cur_thread, fg_thread, false);
        }

        if focused {
            Ok(())
        } else {
            Err("SetForegroundWindow foi rejeitado pelo gerenciador de janelas".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn focus_tracker_starts_empty_and_clears_cleanly() {
        let tracker = FocusTracker::new();
        assert_eq!(tracker.last_captured_hwnd(), None);

        tracker.previous_hwnd.store(12345, Ordering::Relaxed);
        assert_eq!(tracker.last_captured_hwnd(), Some(12345));

        tracker.clear();
        assert_eq!(tracker.last_captured_hwnd(), None);
    }

    #[cfg(not(windows))]
    #[test]
    fn non_windows_restore_returns_safe_noop() {
        let tracker = FocusTracker::new();
        assert_eq!(tracker.restore_previous_window_focus(None), Ok(false));
    }
}
