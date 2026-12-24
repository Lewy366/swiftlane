//! Safe per-user (HKCU) Windows tweaks with exact backup/undo.
//!
//! Security & safety rules:
//! - Touches HKCU only; never touches Defender, Windows Update, UAC, the firewall,
//!   SmartScreen, any `Policies` key, or packed `REG_BINARY` settings.
//! - Snapshots each key's original presence/type/value in `apps-tweaks.json` (first toggle only)
//!   before writing to the registry, so turning a tweak off restores what was there before.
//! - Explorer restart runs `%WINDIR%\System32\taskkill.exe` by absolute path with no shell.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::path::Path;
use tauri::AppHandle;

use super::arg;
#[cfg(windows)]
use super::command;
use crate::config;

const CLASSIC_MENU_PARENT: &str = r"Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}";
const CLASSIC_MENU_KEY: &str =
    r"Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32";
const EXPLORER_ADV: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
const TASKBAR_DEV: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced\TaskbarDeveloperSettings";
const PERSONALIZE: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
const MOUSE_KEY: &str = r"Control Panel\Mouse";
const AD_ID: &str = r"Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo";
const PRIVACY: &str = r"Software\Microsoft\Windows\CurrentVersion\Privacy";
const CONTENT: &str = r"Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager";
const USER_PROFILE: &str = r"Control Panel\International\User Profile";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value")]
enum RegVal {
    Dword(u32),
    Sz(String),
}

trait Reg {
    fn get(&self, key: &str, name: &str) -> Option<RegVal>;
    fn set(&mut self, key: &str, name: &str, v: &RegVal) -> Result<(), String>;
    fn delete_value(&mut self, key: &str, name: &str) -> Result<(), String>;
    fn key_exists(&self, key: &str) -> bool;
    fn create_key(&mut self, key: &str) -> Result<(), String>;
    fn delete_key_if_empty(&mut self, key: &str) -> Result<(), String>;
}

struct RegChange {
    key: &'static str,
    name: &'static str,
    on: RegVal,
    default: Option<RegVal>,
}

struct TweakSpec {
    id: &'static str,
    name: &'static str,
    desc: &'static str,
    effect: &'static str,
    create_keys: &'static [&'static str],
    changes: Vec<RegChange>,
}

fn d(n: u32) -> RegVal {
    RegVal::Dword(n)
}

fn s(v: &'static str) -> RegVal {
    RegVal::Sz(v.to_string())
}

fn specs() -> Vec<TweakSpec> {
    vec![
        TweakSpec {
            id: "file_ext",
            name: "Show file extensions",
            desc: "Shows \".pdf\", \".exe\" after file names.",
            effect: "explorer",
            create_keys: &[EXPLORER_ADV],
            changes: vec![RegChange {
                key: EXPLORER_ADV,
                name: "HideFileExt",
                on: d(0),
                default: Some(d(1)),
            }],
        },
        TweakSpec {
            id: "hidden_files",
            name: "Show hidden files",
            desc: "Shows hidden files and folders in File Explorer.",
            effect: "explorer",
            create_keys: &[EXPLORER_ADV],
            changes: vec![RegChange {
                key: EXPLORER_ADV,
                name: "Hidden",
                on: d(1),
                default: Some(d(2)),
            }],
        },
        TweakSpec {
            id: "explorer_this_pc",
            name: "Open File Explorer to \"This PC\"",
            desc: "Opens new File Explorer windows to your drives instead of Home.",
            effect: "now",
            create_keys: &[EXPLORER_ADV],
            changes: vec![RegChange {
                key: EXPLORER_ADV,
                name: "LaunchTo",
                on: d(1),
                default: Some(d(2)),
            }],
        },
        TweakSpec {
            id: "classic_menu",
            name: "Classic right-click menu",
            desc: "Shows the full Windows 10 right-click menu on Windows 11.",
            effect: "explorer",
            create_keys: &[CLASSIC_MENU_PARENT, CLASSIC_MENU_KEY],
            changes: vec![RegChange {
                key: CLASSIC_MENU_KEY,
                name: "",
                on: s(""),
                default: None,
            }],
        },
        TweakSpec {
            id: "taskbar_left",
            name: "Taskbar icons on the left",
            desc: "Aligns Start and taskbar icons to the left on Windows 11.",
            effect: "now",
            create_keys: &[EXPLORER_ADV],
            changes: vec![RegChange {
                key: EXPLORER_ADV,
                name: "TaskbarAl",
                on: d(0),
                default: Some(d(1)),
            }],
        },
        TweakSpec {
            id: "end_task",
            name: "\"End task\" in taskbar menu",
            desc: "Adds an \"End task\" button when right-clicking an app on the taskbar.",
            effect: "now",
            create_keys: &[TASKBAR_DEV],
            changes: vec![RegChange {
                key: TASKBAR_DEV,
                name: "TaskbarEndTask",
                on: d(1),
                default: Some(d(0)),
            }],
        },
        TweakSpec {
            id: "dark_mode",
            name: "Dark mode",
            desc: "Uses dark mode for Windows and apps.",
            effect: "now",
            create_keys: &[PERSONALIZE],
            changes: vec![
                RegChange {
                    key: PERSONALIZE,
                    name: "AppsUseLightTheme",
                    on: d(0),
                    default: Some(d(1)),
                },
                RegChange {
                    key: PERSONALIZE,
                    name: "SystemUsesLightTheme",
                    on: d(0),
                    default: Some(d(1)),
                },
            ],
        },
        TweakSpec {
            id: "mouse_accel",
            name: "Turn off mouse acceleration",
            desc: "Disables \"Enhance pointer precision\" for 1:1 mouse movement.",
            effect: "signout",
            create_keys: &[MOUSE_KEY],
            changes: vec![
                RegChange {
                    key: MOUSE_KEY,
                    name: "MouseSpeed",
                    on: s("0"),
                    default: Some(s("1")),
                },
                RegChange {
                    key: MOUSE_KEY,
                    name: "MouseThreshold1",
                    on: s("0"),
                    default: Some(s("6")),
                },
                RegChange {
                    key: MOUSE_KEY,
                    name: "MouseThreshold2",
                    on: s("0"),
                    default: Some(s("10")),
                },
            ],
        },
    ]
}

/// The switches on the Privacy check page. "On" always means more private.
fn privacy_specs() -> Vec<TweakSpec> {
    vec![
        TweakSpec {
            id: "ad_id",
            name: "Turn off the advertising ID",
            desc: "Apps can no longer use one shared ID to show you personalised ads.",
            effect: "now",
            create_keys: &[AD_ID],
            changes: vec![
                RegChange {
                    key: AD_ID,
                    name: "Enabled",
                    on: d(0),
                    default: Some(d(1)),
                },
            ],
        },
        TweakSpec {
            id: "tailored",
            name: "No tips and ads based on your diagnostic data",
            desc: "Windows stops using the data it collects about this PC to suggest things to you.",
            effect: "now",
            create_keys: &[PRIVACY],
            changes: vec![
                RegChange {
                    key: PRIVACY,
                    name: "TailoredExperiencesWithDiagnosticDataEnabled",
                    on: d(0),
                    default: Some(d(1)),
                },
            ],
        },
        TweakSpec {
            id: "app_launches",
            name: "Don't track which apps you open",
            desc: "Windows stops counting app launches to sort Start and search results.",
            effect: "now",
            create_keys: &[EXPLORER_ADV],
            changes: vec![
                RegChange {
                    key: EXPLORER_ADV,
                    name: "Start_TrackProgs",
                    on: d(0),
                    default: Some(d(1)),
                },
            ],
        },
        TweakSpec {
            id: "settings_tips",
            name: "No suggestions in the Settings app",
            desc: "Hides suggested content on the pages of Windows Settings.",
            effect: "now",
            create_keys: &[CONTENT],
            changes: vec![
                RegChange {
                    key: CONTENT,
                    name: "SubscribedContent-338393Enabled",
                    on: d(0),
                    default: Some(d(1)),
                },
                RegChange {
                    key: CONTENT,
                    name: "SubscribedContent-353694Enabled",
                    on: d(0),
                    default: Some(d(1)),
                },
                RegChange {
                    key: CONTENT,
                    name: "SubscribedContent-353696Enabled",
                    on: d(0),
                    default: Some(d(1)),
                },
            ],
        },
        TweakSpec {
            id: "start_tips",
            name: "No recommendations for tips and apps in Start",
            desc: "Hides suggested tips, shortcuts and new apps in the Start menu.",
            effect: "now",
            create_keys: &[EXPLORER_ADV],
            changes: vec![
                RegChange {
                    key: EXPLORER_ADV,
                    name: "Start_IrisRecommendations",
                    on: d(0),
                    default: Some(d(1)),
                },
            ],
        },
        TweakSpec {
            id: "language_list",
            name: "Don't show websites your language list",
            desc: "Websites can no longer read the languages set up in Windows.",
            effect: "now",
            create_keys: &[USER_PROFILE],
            changes: vec![
                RegChange {
                    key: USER_PROFILE,
                    name: "HttpAcceptLanguageOptOut",
                    on: d(1),
                    default: None,
                },
            ],
        },
    ]
}

fn find_spec(id: &str) -> Option<TweakSpec> {
    specs().into_iter().chain(privacy_specs()).find(|s| s.id == id)
}

fn is_on(reg: &dyn Reg, spec: &TweakSpec) -> bool {
    spec.changes
        .iter()
        .all(|ch| reg.get(ch.key, ch.name).as_ref() == Some(&ch.on))
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct BackupFile {
    version: u32,
    #[serde(default)]
    tweaks: BTreeMap<String, TweakBackup>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct TweakBackup {
    values: Vec<SavedValue>,
    #[serde(default)]
    created_keys: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct SavedValue {
    key: String,
    name: String,
    prev: Option<RegVal>,
}

fn backup_path() -> std::path::PathBuf {
    config::config_dir().join("apps-tweaks.json")
}

fn read_backup(path: &Path) -> Result<BackupFile, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("Couldn't read tweak backups ({}): {e}", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(BackupFile {
            version: 1,
            tweaks: BTreeMap::new(),
        }),
        Err(e) => Err(format!("Couldn't open tweak backups ({}): {e}", path.display())),
    }
}

fn write_backup(path: &Path, data: &BackupFile) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Couldn't create settings folder: {e}"))?;
    }
    let text = serde_json::to_string_pretty(data)
        .map_err(|e| format!("Couldn't save tweak backups: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, text)
        .map_err(|e| format!("Couldn't write tweak backups: {e}"))?;
    if let Err(e) = std::fs::rename(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("Couldn't save tweak backups: {e}"));
    }
    Ok(())
}

fn list_tweaks(reg: &dyn Reg, specs: Vec<TweakSpec>) -> Value {
    let items: Vec<Value> = specs
        .into_iter()
        .map(|t| {
            let on = is_on(reg, &t);
            json!({
                "id": t.id,
                "name": t.name,
                "desc": t.desc,
                "on": on,
                "effect": t.effect,
            })
        })
        .collect();
    json!({ "items": items })
}

fn apply(reg: &mut dyn Reg, backup: &Path, id: &str, on: bool) -> Result<Value, String> {
    let spec = find_spec(id).ok_or_else(|| format!("Unknown tweak: {id}"))?;
    let mut store = read_backup(backup)?;
    if store.version == 0 {
        store.version = 1;
    }

    if on {
        if !store.tweaks.contains_key(id) {
            let values = spec
                .changes
                .iter()
                .map(|c| SavedValue {
                    key: c.key.to_string(),
                    name: c.name.to_string(),
                    prev: reg.get(c.key, c.name),
                })
                .collect();
            let created_keys = spec
                .create_keys
                .iter()
                .filter(|k| !reg.key_exists(k))
                .map(|k| (*k).to_string())
                .collect();
            store.tweaks.insert(
                id.to_string(),
                TweakBackup {
                    values,
                    created_keys,
                },
            );
            write_backup(backup, &store)?;
        }

        for k in spec.create_keys {
            reg.create_key(k)?;
        }
        for c in spec.changes {
            reg.set(c.key, c.name, &c.on)?;
        }
        Ok(json!({ "ok": true, "on": true, "effect": spec.effect }))
    } else if let Some(entry) = store.tweaks.get(id).cloned() {
        for sv in &entry.values {
            match &sv.prev {
                Some(prev) => reg.set(&sv.key, &sv.name, prev)?,
                None => reg.delete_value(&sv.key, &sv.name)?,
            }
        }
        for k in entry.created_keys.iter().rev() {
            reg.delete_key_if_empty(k)?;
        }
        store.tweaks.remove(id);
        write_backup(backup, &store)?;
        Ok(json!({ "ok": true, "on": false, "effect": spec.effect }))
    } else {
        for c in spec.changes {
            match &c.default {
                Some(def) => reg.set(c.key, c.name, def)?,
                None => reg.delete_value(c.key, c.name)?,
            }
        }
        for k in spec.create_keys.iter().rev() {
            reg.delete_key_if_empty(k)?;
        }
        Ok(json!({ "ok": true, "on": false, "effect": spec.effect, "note": "default" }))
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::ptr::{null, null_mut};
    use winreg::enums::{RegType, HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
    use winreg::{RegKey, RegValue};

    pub struct WinReg;

    fn decode_sz(bytes: &[u8]) -> String {
        let u16s: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        let end = u16s.iter().position(|&c| c == 0).unwrap_or(u16s.len());
        String::from_utf16_lossy(&u16s[..end])
    }

    impl Reg for WinReg {
        fn get(&self, key: &str, name: &str) -> Option<RegVal> {
            let k = RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey_with_flags(key, KEY_READ)
                .ok()?;
            let raw: RegValue = k.get_raw_value(name).ok()?;
            match raw.vtype {
                RegType::REG_DWORD if raw.bytes.len() >= 4 => {
                    Some(RegVal::Dword(u32::from_le_bytes(raw.bytes[..4].try_into().ok()?)))
                }
                RegType::REG_SZ | RegType::REG_EXPAND_SZ => Some(RegVal::Sz(decode_sz(&raw.bytes))),
                _ => None,
            }
        }

        fn set(&mut self, key: &str, name: &str, v: &RegVal) -> Result<(), String> {
            let (k, _) = RegKey::predef(HKEY_CURRENT_USER)
                .create_subkey_with_flags(key, KEY_SET_VALUE)
                .map_err(|e| format!("Couldn't open registry key {key}: {e}"))?;
            let res = match v {
                RegVal::Dword(n) => k.set_value(name, n),
                RegVal::Sz(s) => k.set_value(name, s),
            };
            res.map_err(|e| format!("Couldn't write registry setting {name}: {e}"))
        }

        fn delete_value(&mut self, key: &str, name: &str) -> Result<(), String> {
            let k = match RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey_with_flags(key, KEY_SET_VALUE)
            {
                Ok(k) => k,
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
                Err(e) => return Err(format!("Couldn't open registry key {key}: {e}")),
            };
            match k.delete_value(name) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
                Err(e) => Err(format!("Couldn't delete registry setting {name}: {e}")),
            }
        }

        fn key_exists(&self, key: &str) -> bool {
            RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey_with_flags(key, KEY_READ)
                .is_ok()
        }

        fn create_key(&mut self, key: &str) -> Result<(), String> {
            RegKey::predef(HKEY_CURRENT_USER)
                .create_subkey_with_flags(key, KEY_SET_VALUE)
                .map(|_| ())
                .map_err(|e| format!("Couldn't create registry key {key}: {e}"))
        }

        fn delete_key_if_empty(&mut self, key: &str) -> Result<(), String> {
            let empty = match RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey_with_flags(key, KEY_READ)
            {
                Ok(k) => k.enum_values().next().is_none() && k.enum_keys().next().is_none(),
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
                Err(e) => return Err(format!("Couldn't inspect registry key {key}: {e}")),
            };
            if !empty {
                return Ok(());
            }
            match RegKey::predef(HKEY_CURRENT_USER).delete_subkey(key) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
                Err(e) => Err(format!("Couldn't remove registry key {key}: {e}")),
            }
        }
    }

    fn read_mouse_i32(reg: &dyn Reg, name: &str, fallback: i32) -> i32 {
        match reg.get(MOUSE_KEY, name) {
            Some(RegVal::Sz(s)) => s.trim().parse::<i32>().unwrap_or(fallback),
            Some(RegVal::Dword(n)) => n as i32,
            None => fallback,
        }
    }

    pub fn notify_after_apply(reg: &dyn Reg, id: &str) {
        use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SendMessageTimeoutW, SystemParametersInfoW, HWND_BROADCAST, SMTO_ABORTIFHUNG,
            SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETMOUSE, WM_SETTINGCHANGE,
        };

        if id == "mouse_accel" {
            let mut params = [
                read_mouse_i32(reg, "MouseThreshold1", 6),
                read_mouse_i32(reg, "MouseThreshold2", 10),
                read_mouse_i32(reg, "MouseSpeed", 1),
            ];
            unsafe {
                SystemParametersInfoW(
                    SPI_SETMOUSE,
                    0,
                    params.as_mut_ptr() as *mut _,
                    SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
                );
            }
        }

        for param in ["ImmersiveColorSet", "Environment"] {
            let wide: Vec<u16> = param.encode_utf16().chain(std::iter::once(0)).collect();
            unsafe {
                SendMessageTimeoutW(
                    HWND_BROADCAST,
                    WM_SETTINGCHANGE,
                    0,
                    wide.as_ptr() as _,
                    SMTO_ABORTIFHUNG,
                    1000,
                    null_mut(),
                );
            }
        }
        unsafe {
            SHChangeNotify(SHCNE_ASSOCCHANGED as _, SHCNF_IDLIST, null(), null());
        }
    }

    fn explorer_running(windir: &Path) -> bool {
        let tasklist = windir.join("System32").join("tasklist.exe");
        let Ok(out) = command(&tasklist)
            .args(["/FI", "IMAGENAME eq explorer.exe", "/NH"])
            .output()
        else {
            return false;
        };
        String::from_utf8_lossy(&out.stdout)
            .to_ascii_lowercase()
            .contains("explorer.exe")
    }

    pub fn restart_explorer() -> Result<(), String> {
        let windir_os = std::env::var_os("WINDIR").unwrap_or_else(|| r"C:\Windows".into());
        let windir = Path::new(&windir_os);
        let taskkill = windir.join("System32").join("taskkill.exe");
        let status = command(&taskkill)
            .args(["/f", "/im", "explorer.exe"])
            .status()
            .map_err(|e| format!("Couldn't restart File Explorer: {e}"))?;
        if !status.success() && explorer_running(windir) {
            return Err("Couldn't stop File Explorer.".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(400));
        if !explorer_running(windir) {
            let explorer = windir.join("explorer.exe");
            command(&explorer)
                .spawn()
                .map_err(|e| format!("Couldn't start File Explorer again: {e}"))?;
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod win {
    use super::*;

    pub struct WinReg;
    impl Reg for WinReg {
        fn get(&self, _key: &str, _name: &str) -> Option<RegVal> {
            None
        }
        fn set(&mut self, _key: &str, _name: &str, _v: &RegVal) -> Result<(), String> {
            Err("Tweaks are only available on Windows.".into())
        }
        fn delete_value(&mut self, _key: &str, _name: &str) -> Result<(), String> {
            Err("Tweaks are only available on Windows.".into())
        }
        fn key_exists(&self, _key: &str) -> bool {
            false
        }
        fn create_key(&mut self, _key: &str) -> Result<(), String> {
            Err("Tweaks are only available on Windows.".into())
        }
        fn delete_key_if_empty(&mut self, _key: &str) -> Result<(), String> {
            Err("Tweaks are only available on Windows.".into())
        }
    }

    pub fn notify_after_apply(_reg: &dyn Reg, _id: &str) {}
    pub fn restart_explorer() -> Result<(), String> {
        Err("File Explorer is only on Windows.".into())
    }
}

/// Dispatches `tweaks_*` App.api calls for the Apps page Tweaks tab.
pub fn dispatch(_app: &AppHandle, method: &str, args: &[Value]) -> Option<Value> {
    match method {
        "tweaks_list" => {
            let reg = win::WinReg;
            Some(list_tweaks(&reg, specs()))
        }
        "privacy_switches" => Some(list_tweaks(&win::WinReg, privacy_specs())),
        "tweaks_set" => {
            let id = arg(args, 0).as_str().unwrap_or("");
            let Some(on) = arg(args, 1).as_bool() else {
                return Some(json!({ "error": "Missing toggle state." }));
            };
            static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(()); // the backup file is read, changed and written
            let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
            let mut reg = win::WinReg;
            match apply(&mut reg, &backup_path(), id, on) {
                Ok(res) => {
                    win::notify_after_apply(&reg, id);
                    Some(res)
                }
                Err(e) => Some(json!({ "error": e })),
            }
        }
        "tweaks_restart_explorer" => Some(match win::restart_explorer() {
            Ok(()) => json!({ "ok": true }),
            Err(e) => json!({ "error": e }),
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[derive(Default)]
    struct FakeReg {
        keys: BTreeMap<String, BTreeMap<String, RegVal>>,
        fail_set: Option<String>,
    }

    impl FakeReg {
        fn norm(k: &str) -> String {
            k.to_ascii_lowercase()
        }
    }

    impl Reg for FakeReg {
        fn get(&self, key: &str, name: &str) -> Option<RegVal> {
            self.keys.get(&Self::norm(key))?.get(name).cloned()
        }

        fn set(&mut self, key: &str, name: &str, v: &RegVal) -> Result<(), String> {
            if self.fail_set.as_deref() == Some(name) {
                return Err(format!("simulated failure on {name}"));
            }
            self.keys
                .entry(Self::norm(key))
                .or_default()
                .insert(name.to_string(), v.clone());
            Ok(())
        }

        fn delete_value(&mut self, key: &str, name: &str) -> Result<(), String> {
            if let Some(m) = self.keys.get_mut(&Self::norm(key)) {
                m.remove(name);
            }
            Ok(())
        }

        fn key_exists(&self, key: &str) -> bool {
            self.keys.contains_key(&Self::norm(key))
        }

        fn create_key(&mut self, key: &str) -> Result<(), String> {
            self.keys.entry(Self::norm(key)).or_default();
            Ok(())
        }

        fn delete_key_if_empty(&mut self, key: &str) -> Result<(), String> {
            let k = Self::norm(key);
            let has_vals = self.keys.get(&k).is_some_and(|m| !m.is_empty());
            let prefix = format!("{k}\\");
            let has_children = self.keys.keys().any(|existing| existing.starts_with(&prefix));
            if !has_vals && !has_children {
                self.keys.remove(&k);
            }
            Ok(())
        }
    }

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let mut b = [0u8; 8];
            getrandom::getrandom(&mut b).unwrap();
            let dir = std::env::temp_dir().join(format!("swl-tweaks-{tag}-{}", hex::encode(b)));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn backup(&self) -> PathBuf {
            self.0.join("apps-tweaks.json")
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn on_then_off_restores_previous_value() {
        let tmp = TempDir::new("restore");
        let mut reg = FakeReg::default();
        reg.set(EXPLORER_ADV, "HideFileExt", &d(1)).unwrap();

        let on_res = apply(&mut reg, &tmp.backup(), "file_ext", true).unwrap();
        assert_eq!(on_res["on"], true);
        assert_eq!(reg.get(EXPLORER_ADV, "HideFileExt"), Some(d(0)));

        let off_res = apply(&mut reg, &tmp.backup(), "file_ext", false).unwrap();
        assert_eq!(off_res["on"], false);
        assert!(off_res.get("note").is_none());
        assert_eq!(reg.get(EXPLORER_ADV, "HideFileExt"), Some(d(1)));
    }

    #[test]
    fn off_deletes_value_that_did_not_exist() {
        let tmp = TempDir::new("delete-val");
        let mut reg = FakeReg::default();
        reg.create_key(EXPLORER_ADV).unwrap();
        assert_eq!(reg.get(EXPLORER_ADV, "LaunchTo"), None);

        apply(&mut reg, &tmp.backup(), "explorer_this_pc", true).unwrap();
        assert_eq!(reg.get(EXPLORER_ADV, "LaunchTo"), Some(d(1)));

        apply(&mut reg, &tmp.backup(), "explorer_this_pc", false).unwrap();
        assert_eq!(reg.get(EXPLORER_ADV, "LaunchTo"), None);
    }

    #[test]
    fn classic_menu_creates_and_removes_only_its_keys() {
        let tmp = TempDir::new("classic");
        let mut reg = FakeReg::default();

        apply(&mut reg, &tmp.backup(), "classic_menu", true).unwrap();
        assert!(reg.key_exists(CLASSIC_MENU_PARENT));
        assert!(reg.key_exists(CLASSIC_MENU_KEY));
        assert_eq!(reg.get(CLASSIC_MENU_KEY, ""), Some(s("")));

        apply(&mut reg, &tmp.backup(), "classic_menu", false).unwrap();
        assert!(!reg.key_exists(CLASSIC_MENU_KEY));
        assert!(!reg.key_exists(CLASSIC_MENU_PARENT));

        // Turn back on, add an unrelated value under parent CLSID, then turn off: parent stays.
        apply(&mut reg, &tmp.backup(), "classic_menu", true).unwrap();
        reg.set(CLASSIC_MENU_PARENT, "KeepMe", &d(1)).unwrap();
        apply(&mut reg, &tmp.backup(), "classic_menu", false).unwrap();
        assert!(!reg.key_exists(CLASSIC_MENU_KEY));
        assert!(reg.key_exists(CLASSIC_MENU_PARENT));
        assert_eq!(reg.get(CLASSIC_MENU_PARENT, "KeepMe"), Some(d(1)));
    }

    #[test]
    fn second_on_keeps_first_backup() {
        let tmp = TempDir::new("first-backup");
        let mut reg = FakeReg::default();
        reg.set(EXPLORER_ADV, "Hidden", &d(2)).unwrap();

        apply(&mut reg, &tmp.backup(), "hidden_files", true).unwrap();
        // Simulate external edit while backup still holds original `2`
        reg.set(EXPLORER_ADV, "Hidden", &d(0)).unwrap();
        apply(&mut reg, &tmp.backup(), "hidden_files", true).unwrap();
        apply(&mut reg, &tmp.backup(), "hidden_files", false).unwrap();

        assert_eq!(reg.get(EXPLORER_ADV, "Hidden"), Some(d(2)));
    }

    #[test]
    fn off_without_backup_restores_default_and_says_so() {
        let tmp = TempDir::new("default-note");
        let mut reg = FakeReg::default();
        reg.set(EXPLORER_ADV, "TaskbarAl", &d(0)).unwrap();

        let res = apply(&mut reg, &tmp.backup(), "taskbar_left", false).unwrap();
        assert_eq!(res["on"], false);
        assert_eq!(res["note"], "default");
        assert_eq!(reg.get(EXPLORER_ADV, "TaskbarAl"), Some(d(1)));
    }

    #[test]
    fn is_on_reads_live_registry() {
        let mut reg = FakeReg::default();
        reg.set(PERSONALIZE, "AppsUseLightTheme", &d(0)).unwrap();
        reg.set(PERSONALIZE, "SystemUsesLightTheme", &d(0)).unwrap();

        let list = list_tweaks(&reg, specs());
        let dark = list["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == "dark_mode")
            .unwrap();
        assert_eq!(dark["on"], true);

        reg.set(PERSONALIZE, "SystemUsesLightTheme", &d(1)).unwrap();
        let list2 = list_tweaks(&reg, specs());
        let dark2 = list2["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == "dark_mode")
            .unwrap();
        assert_eq!(dark2["on"], false);
    }

    #[test]
    fn backup_written_before_change() {
        let tmp = TempDir::new("backup-first");
        let mut reg = FakeReg::default();
        reg.set(EXPLORER_ADV, "HideFileExt", &d(1)).unwrap();
        reg.fail_set = Some("HideFileExt".into());

        let err = apply(&mut reg, &tmp.backup(), "file_ext", true).unwrap_err();
        assert!(err.contains("simulated failure"));
        let store = read_backup(&tmp.backup()).unwrap();
        let saved = store.tweaks.get("file_ext").unwrap();
        assert_eq!(saved.values[0].prev, Some(d(1)));
    }

    #[test]
    fn unknown_tweak_id_is_rejected() {
        let tmp = TempDir::new("unknown");
        let mut reg = FakeReg::default();
        let err = apply(&mut reg, &tmp.backup(), "no_such_tweak", true).unwrap_err();
        assert!(err.contains("Unknown tweak"));
    }

    /// Every privacy switch, from three starting points, goes on and back to exactly what was there.
    #[test]
    fn privacy_switches_undo_exactly() {
        for start in [None, Some(d(1)), Some(d(0))] {
            for spec in privacy_specs() {
                let dir = TempDir::new("privacy");
                let backup = dir.backup();
                let mut reg = FakeReg::default();
                for c in &spec.changes {
                    if let Some(v) = &start {
                        reg.set(c.key, c.name, v).unwrap();
                    }
                }
                let before = reg.keys.clone();
                apply(&mut reg, &backup, spec.id, true).unwrap();
                assert!(is_on(&reg, &spec), "{}", spec.id);
                apply(&mut reg, &backup, spec.id, false).unwrap();
                assert_eq!(reg.keys, before, "{}", spec.id);
            }
        }
    }
}
