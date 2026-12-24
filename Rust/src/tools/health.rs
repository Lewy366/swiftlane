//! PC health: a read-only look at drives, space, memory, crashes, devices, restarts and battery.
//!
//! - No admin rights, nothing is changed and nothing leaves the PC. One Windows PowerShell run asks
//!   Windows for the raw facts; everything that judges them is in `judge` and tested.
//! - A fact Windows didn't give is `null` and shown as "couldn't check", never as fine.

use serde_json::{json, Value};
use tauri::AppHandle;

use super::arg;

/// Prints one JSON object. Every part fails on its own (null). No user input goes into it.
#[cfg(windows)]
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$since = (Get-Date).AddDays(-30); $r = [ordered]@{}
function Part($name, [scriptblock]$get) { try { $r[$name] = & $get } catch { $r[$name] = $null } }
function Events($filter) {
  $filter.StartTime = $since
  try { Get-WinEvent -FilterHashtable $filter } catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw } }
}
Part drives { ,@(Get-CimInstance -Namespace root/Microsoft/Windows/Storage MSFT_PhysicalDisk | ForEach-Object { @{ name = "$($_.FriendlyName)".Trim(); health = [int]$_.HealthStatus } }) }
Part os { $o = Get-CimInstance Win32_OperatingSystem; @{ free = [long]$o.FreePhysicalMemory * 1024; total = [long]$o.TotalVisibleMemorySize * 1024; boot = [DateTimeOffset]::new($o.LastBootUpTime).ToUnixTimeSeconds() } }
Part space { $d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"; @{ drive = $d.DeviceID; free = [long]$d.FreeSpace; total = [long]$d.Size } }
Part disk_errors { @(Events @{ LogName = 'System'; ProviderName = 'disk'; Id = 7, 52 }).Count }
Part power { ,@(Events @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Power'; Id = 41 } | ForEach-Object { [long]$_.Properties[0].Value }) }
Part hardware { @(Events @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WHEA-Logger'; Level = 1, 2 }).Count }
Part crashes { ,@(Events @{ LogName = 'Application'; ProviderName = 'Application Error'; Id = 1000 } | Group-Object { "$($_.Properties[0].Value)" } | Sort-Object Count -Descending | Select-Object -First 5 | ForEach-Object { @{ name = $_.Name; count = $_.Count } }) }
Part log_start { [DateTimeOffset]::new((Get-WinEvent -LogName System -Oldest -MaxEvents 1).TimeCreated).ToUnixTimeSeconds() }
Part devices { ,@(Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode<>0 AND ConfigManagerErrorCode<>22 AND ConfigManagerErrorCode<>45 AND ConfigManagerErrorCode<>47' | ForEach-Object { "$($_.Name)" }) }
Part restart { Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired' }
Part batteries { if ((Get-CimInstance Win32_ComputerSystem).PCSystemType -eq 2) { @(Get-CimInstance Win32_Battery).Count } else { 0 } } # laptops only: a desktop's UPS also counts as a battery
if ($r.batteries) { Part battery { $full = (Get-CimInstance -Namespace root/wmi BatteryFullChargedCapacity | Select-Object -First 1).FullChargedCapacity; $new = (Get-CimInstance -Namespace root/wmi BatteryStaticData | Select-Object -First 1).DesignedCapacity; @{ full = [long]$full; new = [long]$new } } }
$r | ConvertTo-Json -Depth 4 -Compress
"#;

fn check(id: &str, state: &str, value: Value, items: Vec<String>) -> Value {
    json!({ "id": id, "state": state, "value": value, "items": items })
}

/// Turns the raw facts into rows the page can show. States: ok, info, warn, bad, unknown.
fn judge(raw: &Value, now: i64) -> Value {
    let mut rows = Vec::new();
    let count = |key: &str| raw[key].as_u64();
    let level = |bad: bool, state: &'static str| if bad { state } else { "ok" };

    match raw["drives"].as_array().filter(|d| !d.is_empty()) {
        Some(drives) => {
            // Windows: 0 healthy, 1 warning, 2 unhealthy, anything else unknown
            let named = |want: &dyn Fn(i64) -> bool| -> Vec<String> {
                drives.iter().filter(|d| want(d["health"].as_i64().unwrap_or(5))).map(|d| d["name"].as_str().unwrap_or("").to_string()).collect()
            };
            let (failing, silent) = (named(&|h| h == 1 || h == 2), named(&|h| !(0..=2).contains(&h)));
            if !failing.is_empty() {
                rows.push(check("drives", "bad", Value::Null, failing));
            } else if !silent.is_empty() {
                rows.push(check("drives", "unknown", Value::Null, silent));
            } else {
                rows.push(check("drives", "ok", Value::Null, named(&|_| true)));
            }
        }
        None => rows.push(check("drives", "unknown", Value::Null, vec![])),
    }

    rows.push(match count("disk_errors") {
        Some(n) => check("disk_errors", level(n > 0, "bad"), json!(n), vec![]),
        None => check("disk_errors", "unknown", Value::Null, vec![]),
    });

    let part = |key: &str| match (raw[key]["free"].as_u64(), raw[key]["total"].as_u64()) {
        (Some(free), Some(total)) if total > 0 => Some((free, total)),
        _ => None,
    };
    rows.push(match part("space") {
        Some((free, total)) => {
            const GB: u64 = 1 << 30;
            let state = if free < 5 * GB { "bad" } else { level(free < 20 * GB && free < total / 5, "warn") };
            check("space", state, json!({ "free": free, "total": total }), vec![raw["space"]["drive"].as_str().unwrap_or("").to_string()])
        }
        None => check("space", "unknown", Value::Null, vec![]),
    });
    rows.push(match part("os") {
        Some((free, total)) => check("memory", level(free < total / 10, "warn"), json!({ "free": free, "total": total }), vec![]),
        None => check("memory", "unknown", Value::Null, vec![]),
    });

    // Windows notes a stop code when the bad shutdown was a blue screen, and 0 when it can't tell.
    match raw["power"].as_array() {
        Some(codes) => {
            let blue = codes.iter().filter(|c| c.as_i64() != Some(0)).count();
            let sudden = codes.len() - blue;
            rows.push(check("bluescreens", level(blue > 0, "warn"), json!(blue), vec![]));
            rows.push(check("shutdowns", if sudden >= 3 { "warn" } else { level(sudden > 0, "info") }, json!(sudden), vec![]));
        }
        None => {
            rows.push(check("bluescreens", "unknown", Value::Null, vec![]));
            rows.push(check("shutdowns", "unknown", Value::Null, vec![]));
        }
    }
    rows.push(match count("hardware") {
        Some(n) => check("hardware", level(n > 0, "warn"), json!(n), vec![]),
        None => check("hardware", "unknown", Value::Null, vec![]),
    });
    rows.push(match raw["devices"].as_array() {
        Some(d) => check("devices", level(!d.is_empty(), "warn"), json!(d.len()), d.iter().filter_map(|n| n.as_str()).map(String::from).collect()),
        None => check("devices", "unknown", Value::Null, vec![]),
    });
    rows.push(match raw["crashes"].as_array() {
        Some(apps) => {
            let items = apps.iter().map(|a| format!("{} × {}", a["name"].as_str().unwrap_or("?"), a["count"])).collect();
            check("crashes", level(!apps.is_empty(), "info"), Value::Null, items)
        }
        None => check("crashes", "unknown", Value::Null, vec![]),
    });
    let boot = raw["os"]["boot"].as_i64();
    rows.push(match raw["restart"].as_bool() {
        Some(waiting) => check("restart", level(waiting, "warn"), json!(boot), vec![]),
        None => check("restart", "unknown", json!(boot), vec![]),
    });
    if count("batteries") != Some(0) {
        rows.push(match (raw["battery"]["full"].as_u64(), raw["battery"]["new"].as_u64()) {
            (Some(full), Some(new)) if full > 0 && new > 0 => {
                let percent = (full * 100 / new).min(100);
                check("battery", level(percent < 80, "info"), json!(percent), vec![])
            }
            _ => check("battery", "unknown", Value::Null, vec![]),
        });
    }

    let any = |state: &str| rows.iter().any(|r| r["state"] == state);
    let verdict = ["bad", "warn", "unknown"].into_iter().find(|s| any(s)).unwrap_or("ok");
    // the log may be younger than the 30 days asked for
    let days = raw["log_start"].as_i64().map(|start| ((now - start) / 86400).clamp(1, 30));
    json!({ "verdict": verdict, "checks": rows, "days": days })
}

#[cfg(windows)]
fn read() -> Option<Value> {
    use super::casting::win;
    let out = win::run_capture(&win::powershell_exe(), &["-NoProfile", "-NonInteractive", "-Command", SCRIPT], 60)?;
    serde_json::from_str(out.trim()).ok()
}

#[cfg(not(windows))]
fn read() -> Option<Value> {
    None
}

#[cfg(windows)]
fn open(what: &str) -> bool {
    let system = super::casting::win::system32();
    match what {
        "restart" => super::cleaner::open_allowlisted_uri("ms-settings:windowsupdate"),
        "devices" => crate::winapi::shell_open(&system.join("devmgmt.msc")),
        "crashes" => super::command(&system.join("control.exe")).args(["/name", "Microsoft.ActionCenter", "/page", "pageReliabilityView"]).spawn().is_ok(),
        _ => false,
    }
}

#[cfg(not(windows))]
fn open(_what: &str) -> bool {
    false
}

pub fn dispatch(_app: &AppHandle, method: &str, args: &[Value]) -> Option<Value> {
    match method {
        "health_check" => Some(match read() {
            Some(raw) => judge(&raw, chrono::Utc::now().timestamp()),
            None => json!({ "error": "Couldn't read this from Windows." }),
        }),
        "health_open" => Some(if open(arg(args, 0).as_str().unwrap_or("")) { json!({ "ok": true }) } else { json!({ "error": "Windows couldn't open that." }) }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GB: u64 = 1 << 30;

    fn healthy() -> Value {
        json!({
            "drives": [{ "name": "Test SSD", "health": 0 }], "disk_errors": 0,
            "os": { "free": 8 * GB, "total": 16 * GB, "boot": 1000 }, "space": { "drive": "C:", "free": 100 * GB, "total": 500 * GB },
            "power": [], "hardware": 0, "crashes": [], "devices": [], "restart": false, "batteries": 0, "log_start": 0
        })
    }
    fn with(key: &str, value: Value) -> Value {
        let mut raw = healthy();
        raw[key] = value;
        judge(&raw, 86400 * 100)
    }
    fn state<'a>(v: &'a Value, id: &str) -> &'a str {
        v["checks"].as_array().unwrap().iter().find(|c| c["id"] == id).unwrap()["state"].as_str().unwrap()
    }

    #[test]
    fn healthy_pc_is_ok_and_has_no_battery_row() {
        let v = judge(&healthy(), 86400 * 100);
        assert_eq!(v["verdict"], "ok");
        assert_eq!(v["days"], 30);
        assert!(!v["checks"].as_array().unwrap().iter().any(|c| c["id"] == "battery"));
    }

    #[test]
    fn nothing_read_is_never_reported_as_fine() {
        let v = judge(&json!({}), 0);
        assert_eq!(v["verdict"], "unknown");
        assert!(v["checks"].as_array().unwrap().iter().all(|c| c["state"] == "unknown"));
        assert!(v["days"].is_null());
    }

    #[test]
    fn failing_drive_wins_over_one_that_says_nothing() {
        let v = with("drives", json!([{ "name": "Quiet", "health": 5 }, { "name": "Failing", "health": 1 }]));
        assert_eq!((state(&v, "drives"), v["verdict"].as_str()), ("bad", Some("bad")));
        assert_eq!(v["checks"][0]["items"], json!(["Failing"]));
        assert_eq!(state(&with("drives", json!([{ "name": "Quiet", "health": 5 }])), "drives"), "unknown");
    }

    #[test]
    fn blue_screens_and_sudden_shutdowns_are_told_apart() {
        let v = with("power", json!([0, 159, 0]));
        assert_eq!((state(&v, "bluescreens"), state(&v, "shutdowns")), ("warn", "info"));
        assert_eq!(state(&with("power", json!([0, 0, 0])), "shutdowns"), "warn");
        assert_eq!(with("power", json!([0]))["verdict"], "ok");
    }

    #[test]
    fn space_and_memory_limits() {
        let space = |free: u64, total: u64| { let v = with("space", json!({ "drive": "C:", "free": free, "total": total })); state(&v, "space").to_string() };
        assert_eq!(space(4 * GB, 500 * GB), "bad");
        assert_eq!(space(15 * GB, 500 * GB), "warn");
        assert_eq!(space(15 * GB, 60 * GB), "ok");
        assert_eq!(state(&with("os", json!({ "free": GB, "total": 16 * GB })), "memory"), "warn");
    }

    #[test]
    fn battery_wear_and_young_logs() {
        let mut raw = healthy();
        raw["batteries"] = json!(1);
        assert_eq!(state(&judge(&raw, 86400), "battery"), "unknown");
        raw["battery"] = json!({ "full": 60, "new": 100 });
        let v = judge(&raw, 86400 * 3);
        assert_eq!((state(&v, "battery"), v["days"].as_i64()), ("info", Some(3)));
    }

    #[cfg(windows)]
    #[test]
    fn windows_answers_in_the_expected_shape() {
        let raw = read().expect("Windows PowerShell gave no readable answer");
        assert!(raw["os"]["total"].as_u64().unwrap() > 0);
        assert!(raw["space"]["free"].is_u64());
        for list in ["power", "devices", "crashes"] {
            assert!(raw[list].is_array() || raw[list].is_null(), "{list}: {}", raw[list]);
        }
    }
}
