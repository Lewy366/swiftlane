//! The few Windows things Swiftlane needs directly: start with Windows (the Run key, same entry
//! as the Python version), opening folders in Explorer, and starting a program as administrator.

#[cfg(windows)]
mod imp {
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
    use winreg::RegKey;

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    pub fn autostart_enabled() -> bool {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(RUN_KEY, KEY_READ)
            .and_then(|k| k.get_value::<String, _>("Swiftlane"))
            .is_ok()
    }

    pub fn set_autostart(on: bool) -> bool {
        let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(RUN_KEY, KEY_SET_VALUE) else { return false };
        if on {
            let Ok(exe) = std::env::current_exe() else { return false };
            key.set_value("Swiftlane", &format!("\"{}\" --minimized", exe.display())).is_ok()
        } else {
            let _ = key.delete_value("Swiftlane");
            true
        }
    }

    fn wide(s: &std::ffi::OsStr) -> Vec<u16> {
        s.encode_wide().chain(std::iter::once(0)).collect()
    }

    fn shell_execute_runas(
        exe: &Path,
        params: &str,
        directory: &Path,
        f_mask: u32,
    ) -> Option<Option<windows_sys::Win32::Foundation::HANDLE>> {
        use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
        use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let verb = wide("runas".as_ref());
        let file = wide(exe.as_os_str());
        let args = wide(params.as_ref());
        let dir = wide(directory.as_os_str());
        unsafe {
            let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            info.fMask = f_mask;
            info.lpVerb = verb.as_ptr();
            info.lpFile = file.as_ptr();
            info.lpParameters = args.as_ptr();
            info.lpDirectory = dir.as_ptr();
            info.nShow = SW_SHOWNORMAL;
            if ShellExecuteExW(&mut info) == 0 {
                return None;
            }
            let handle = (!info.hProcess.is_null() && !std::ptr::eq(info.hProcess, INVALID_HANDLE_VALUE))
                .then_some(info.hProcess);
            Some(handle)
        }
    }

    /// Starts `exe` as administrator (Windows asks). False if the user said no.
    pub fn run_elevated(exe: &Path, params: &str, directory: &Path) -> bool {
        shell_execute_runas(exe, params, directory, 0).is_some()
    }

    /// RAII wrapper around an elevated child process handle from `ShellExecuteExW`.
    pub struct ElevatedProcess(Option<windows_sys::Win32::Foundation::HANDLE>);

    // Windows process handles are safe to poll and close across threads.
    unsafe impl Send for ElevatedProcess {}
    unsafe impl Sync for ElevatedProcess {}

    impl ElevatedProcess {
        /// Returns `true` once the child process has exited (non-blocking).
        /// Returns `false` if Windows didn't return a process handle or the child is still running.
        pub fn is_exited(&self) -> bool {
            use windows_sys::Win32::Foundation::WAIT_OBJECT_0;
            use windows_sys::Win32::System::Threading::WaitForSingleObject;
            let Some(h) = self.0 else { return false };
            unsafe { WaitForSingleObject(h, 0) == WAIT_OBJECT_0 }
        }
    }

    impl Drop for ElevatedProcess {
        fn drop(&mut self) {
            if let Some(h) = self.0.take() {
                unsafe {
                    windows_sys::Win32::Foundation::CloseHandle(h);
                }
            }
        }
    }

    /// Starts `exe` as administrator (Windows asks) and keeps a handle to detect early exit.
    /// Returns `None` if the user cancelled UAC or launch failed.
    pub fn run_elevated_process(exe: &Path, params: &str, directory: &Path) -> Option<ElevatedProcess> {
        use windows_sys::Win32::UI::Shell::SEE_MASK_NOCLOSEPROCESS;
        shell_execute_runas(exe, params, directory, SEE_MASK_NOCLOSEPROCESS).map(ElevatedProcess)
    }

    #[cfg(test)]
    mod process_tests {
        use super::ElevatedProcess;
        use std::os::windows::io::IntoRawHandle;
        use std::process::{Command, Stdio};

        #[test]
        fn elevated_process_tracks_exit_and_closes_handle_on_drop() {
            let empty = ElevatedProcess(None);
            assert!(!empty.is_exited());
            drop(empty);

            // Hold stdin open so the child stays alive until we drop our pipe end.
            let mut child = Command::new("findstr")
                .arg("^")
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("spawn findstr");
            let stdin = child.stdin.take().unwrap();
            let raw = child.into_raw_handle();
            let proc = ElevatedProcess(Some(raw as windows_sys::Win32::Foundation::HANDLE));
            assert!(!proc.is_exited(), "running child should not report exited");

            drop(stdin);
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while !proc.is_exited() && std::time::Instant::now() < deadline {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            assert!(proc.is_exited(), "exited child should report exited");
            drop(proc);
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::path::Path;
    pub fn autostart_enabled() -> bool {
        false
    }
    pub fn set_autostart(_on: bool) -> bool {
        false
    }
    pub fn run_elevated(_exe: &Path, _params: &str, _directory: &Path) -> bool {
        false
    }
    pub struct ElevatedProcess;
    impl ElevatedProcess {
        pub fn is_exited(&self) -> bool {
            false
        }
    }
    pub fn run_elevated_process(_exe: &Path, _params: &str, _directory: &Path) -> Option<ElevatedProcess> {
        None
    }
}

pub use imp::*;

/// Opens a file or folder with its usual program (only things that exist).
pub fn shell_open(path: &std::path::Path) -> bool {
    if !path.exists() {
        return false;
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
        let r = unsafe {
            windows_sys::Win32::UI::Shell::ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), wide.as_ptr(), std::ptr::null(), std::ptr::null(), 1)
        };
        r as usize > 32
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open").arg(path).spawn().is_ok()
    }
}

/// Shows a file selected in File Explorer.
pub fn reveal(path: &std::path::Path) -> bool {
    if !path.exists() {
        return false;
    }
    let mut cmd = std::process::Command::new("explorer");
    #[cfg(windows)]
    {
        // Explorer only understands `/select,"path"`; Rust's own quoting ("/select,path") makes it open Documents.
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(select_arg(path));
    }
    #[cfg(not(windows))]
    cmd.arg(select_arg(path));
    cmd.spawn().is_ok()
}

/// Explorer's select argument; Windows paths can't contain `"`, so quoting the path alone is safe.
fn select_arg(path: &std::path::Path) -> std::ffi::OsString {
    let mut arg = std::ffi::OsString::from("/select,\"");
    arg.push(path.as_os_str());
    arg.push("\"");
    arg
}

#[cfg(test)]
mod reveal_tests {
    #[test]
    fn select_arg_quotes_only_the_path() {
        let a = super::select_arg(std::path::Path::new(r"C:\Program Files\Windows NT\Accessories"));
        assert_eq!(a, r#"/select,"C:\Program Files\Windows NT\Accessories""#);
    }
}

/// Opens a folder in File Explorer (only folders that exist).
pub fn open_folder(path: &std::path::Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    std::process::Command::new(if cfg!(windows) { "explorer" } else { "xdg-open" }).arg(path).spawn().is_ok()
}
