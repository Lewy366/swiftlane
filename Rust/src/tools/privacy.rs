//! Privacy check: which apps may use the camera, microphone and location, plus tracking switches.
//!
//! - The list is read-only and never leaves the PC. Permissions are changed in Windows' own
//!   settings, which a button opens (fixed addresses only).
//! - It deliberately doesn't show who used something last: since autumn 2026 Windows writes that
//!   only to a file that needs admin rights, and the old times left in the registry look current.
//! - The switches use the same exact undo as the Apps page (`tweaks.rs`), this account only.

use serde_json::{json, Value};
use tauri::AppHandle;

use super::arg;

/// (id, Windows' name for it, its settings page)
const KINDS: &[(&str, &str, &str)] = &[
    ("camera", "webcam", "ms-settings:privacy-webcam"),
    ("microphone", "microphone", "ms-settings:privacy-microphone"),
    ("location", "location", "ms-settings:privacy-location"),
];

/// Without the publisher and the ID: "5319275A.WhatsAppDesktop_cv1g1gvanyjgm" -> "WhatsAppDesktop"
fn app_name(package: &str) -> &str {
    let id = package.split('_').next().unwrap_or(package);
    id.split_once('.').map_or(id, |(_, name)| name)
}

/// What the page shows for one kind. `main` are Windows' master switches (this account's and the
/// whole PC's), `desktop` the one for all desktop programs, `apps` each Store app's own answer.
/// Apps that were never asked are left out; allowed ones come first.
fn summary(main: &[Option<String>], desktop: Option<String>, apps: Vec<(String, Option<String>)>) -> Value {
    let is = |v: &Option<String>, want: &str| v.as_deref() == Some(want);
    let mut list: Vec<(bool, String)> = apps
        .iter()
        .filter(|(_, v)| is(v, "Allow") || is(v, "Deny"))
        .map(|(k, v)| (is(v, "Allow"), app_name(k).to_string()))
        .collect();
    list.sort_by_key(|(allowed, name)| (!allowed, name.to_lowercase()));
    json!({
        "readable": main.iter().any(Option::is_some),
        "on": !main.iter().any(|v| is(v, "Deny")),
        "desktop": desktop.map(|v| v == "Allow"), // null when Windows has no answer: never guess
        "apps": list.iter().map(|(allowed, name)| json!({ "name": name, "allowed": allowed })).collect::<Vec<_>>(),
    })
}

#[cfg(windows)]
fn access() -> Value {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;
    const STORE: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";
    let mut out = serde_json::Map::new();
    for (kind, store, _) in KINDS {
        let answer = |root, sub: &str| -> Option<String> {
            RegKey::predef(root).open_subkey_with_flags(format!(r"{STORE}\{store}{sub}"), KEY_READ).ok()?.get_value("Value").ok()
        };
        let apps = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(format!(r"{STORE}\{store}"), KEY_READ)
            .map(|k| k.enum_keys().flatten().filter(|n| n != "NonPackaged").map(|n| { let v = answer(HKEY_CURRENT_USER, &format!(r"\{n}")); (n, v) }).collect())
            .unwrap_or_default();
        let main = [answer(HKEY_CURRENT_USER, ""), answer(HKEY_LOCAL_MACHINE, "")];
        out.insert(kind.to_string(), summary(&main, answer(HKEY_CURRENT_USER, r"\NonPackaged"), apps));
    }
    Value::Object(out)
}

#[cfg(not(windows))]
fn access() -> Value {
    json!({})
}

pub fn dispatch(_app: &AppHandle, method: &str, args: &[Value]) -> Option<Value> {
    match method {
        "privacy_access" => Some(access()),
        "privacy_settings" => {
            let kind = arg(args, 0).as_str().unwrap_or("");
            let uri = KINDS.iter().find(|k| k.0 == kind).map(|k| k.2);
            Some(match uri.map(super::cleaner::open_allowlisted_uri) {
                Some(true) => json!({ "ok": true }),
                _ => json!({ "error": "Couldn't open Windows Settings." }),
            })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &str) -> Option<String> {
        Some(v.into())
    }

    #[test]
    fn allowed_apps_first_and_never_asked_ones_left_out() {
        let apps = vec![
            ("Claude_pzs8sxrjxfjjc".into(), s("Deny")),
            ("5319275A.WhatsAppDesktop_cv1g1gvanyjgm".into(), s("Allow")),
            ("Asked.Never_x".into(), s("Prompt")),
            ("No.Answer_x".into(), None),
            ("Clipchamp.Clipchamp_y".into(), s("Allow")),
        ];
        let v = summary(&[s("Allow"), s("Allow")], s("Allow"), apps);
        assert_eq!(v["apps"], json!([{"name": "Clipchamp", "allowed": true}, {"name": "WhatsAppDesktop", "allowed": true}, {"name": "Claude", "allowed": false}]));
        assert_eq!((v["on"].as_bool(), v["desktop"].as_bool(), v["readable"].as_bool()), (Some(true), Some(true), Some(true)));
    }

    #[test]
    fn off_for_the_account_or_the_whole_pc_is_off() {
        for main in [[s("Deny"), s("Allow")], [s("Allow"), s("Deny")]] {
            assert_eq!(summary(&main, s("Allow"), vec![])["on"], false);
        }
    }

    #[test]
    fn dots_in_app_names_are_kept() {
        assert_eq!(app_name("PythonSoftwareFoundation.Python.3.12_qbz5n2kfra8p0"), "Python.3.12");
        assert_eq!(app_name("Claude_pzs8sxrjxfjjc"), "Claude");
    }

    #[test]
    fn missing_record_is_not_reported_as_fine() {
        let v = summary(&[None, None], None, vec![]);
        assert_eq!(v["readable"], false);
        assert!(v["desktop"].is_null());
    }
}
