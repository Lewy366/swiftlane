//! Crash reports: when Swiftlane's own code panics, a short report is saved next to the settings.
//! The next start shows it and asks once whether reports may be sent. After a yes, later ones are sent at the
//! next start and shown afterwards; nothing leaves the PC before that. They go to a small relay
//! (`Source/crash-relay/worker.js`), which files them in the developer's private GitHub repo.
//! Nobody reads the text first, so everything that could be personal is taken out before it is saved.
//! shortcut: panics only; crashes inside WebView2 or Windows need Windows Error Reporting dumps.

use crate::{api, config};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The relay's https address. The GitHub key stays on the relay, never in here. Empty: nothing is sent.
const RELAY: &str = "https://swiftlane-crashes.swiftlane-app.workers.dev/";
const MESSAGE_MAX: usize = 1500;

fn path() -> PathBuf {
    config::config_dir().join("crash-report.txt")
}

fn sent_path() -> PathBuf {
    config::config_dir().join("crash-sent.txt")
}

thread_local! {
    static DOING: RefCell<String> = const { RefCell::new(String::new()) };
}

/// Remembers which action (a method or job name, never its contents) this thread runs, for the report.
pub fn doing<T>(what: &str, work: impl FnOnce() -> T) -> T {
    let before = DOING.replace(what.to_string());
    let out = work();
    DOING.set(before);
    out
}

/// The running action, or else the thread's name.
fn during() -> String {
    let what = DOING.try_with(|d| d.try_borrow().map(|s| s.clone()).unwrap_or_default()).unwrap_or_default();
    if what.is_empty() { std::thread::current().name().unwrap_or("background work").to_string() } else { what }
}

pub fn install() {
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let message = info.payload().downcast_ref::<&str>().map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_default();
        let place = info.location().map(|l| l.to_string()).unwrap_or_default();
        let _ = std::fs::write(path(), report(&message, &place, &during(), &windows_version(), &config::now_utc()));
        before(info);
    }));
}

fn report(message: &str, place: &str, during: &str, windows: &str, time: &str) -> String {
    let message: String = clean(message).chars().take(MESSAGE_MAX).collect();
    format!("Swiftlane: {}\nWindows: {windows}\nTime: {time}\nDuring: {during}\nWhere: {}\nError: {message}\n", api::VERSION, hide_user(place))
}

/// Takes quoted text and file paths out of an error: they can hold names, file names or codes.
fn clean(text: &str) -> String {
    let c: Vec<char> = text.chars().collect();
    let (mut out, mut i) = (String::new(), 0);
    let slash = |i: usize| matches!(c.get(i), Some('\\' | '/'));
    while i < c.len() {
        let drive = c[i].is_ascii_alphabetic() && c.get(i + 1) == Some(&':') && slash(i + 2) && (i == 0 || !c[i - 1].is_alphanumeric());
        if c[i] == '"' {
            i += 1;
            while i < c.len() && c[i] != '"' {
                i += if c[i] == '\\' { 2 } else { 1 };
            }
            i += 1;
            out.push_str("\"…\"");
        } else if drive || (c[i] == '\\' && slash(i + 1)) {
            i += 2;
            while i < c.len() && !matches!(c[i], ':' | '"' | '\n') {
                i += 1;
            }
            out.push_str("<path>");
        } else {
            out.push(c[i]);
            i += 1;
        }
    }
    out
}

/// The place is a path from the PC that built Swiftlane: takes that user name out.
fn hide_user(place: &str) -> String {
    let low = place.to_ascii_lowercase();
    match low.find("\\users\\").map(|i| i + "\\users\\".len()) {
        Some(name) => format!("{}<user>{}", &place[..name], place[name..].find('\\').map_or("", |e| &place[name + e..])),
        None => place.to_string(),
    }
}

#[cfg(windows)]
fn windows_version() -> String {
    let Ok(key) = winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion") else {
        return "unknown".into();
    };
    let build: String = key.get_value("CurrentBuildNumber").unwrap_or_default();
    let patch: u32 = key.get_value("UBR").unwrap_or(0);
    format!("build {build}.{patch} ({})", std::env::consts::ARCH)
}

#[cfg(not(windows))]
fn windows_version() -> String {
    std::env::consts::OS.into()
}

fn post(url: &str, report: &str) -> bool {
    let client = reqwest::blocking::Client::builder()
        .user_agent("Swiftlane")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(20))
        .build();
    client.is_ok_and(|c| {
        c.post(url)
            .header("Content-Type", "text/plain; charset=utf-8")
            .body(report.to_string())
            .send()
            .is_ok_and(|r| r.status().is_success())
    })
}

/// Held while a saved report is being sent, so the page only asks for the result afterwards.
static SENDING: Mutex<()> = Mutex::new(());

/// Called before anything else starts: sends the report of the last crash, or deletes it unsent when crash
/// reports are switched off. Waits a moment, so the report also gets out if Swiftlane crashes at every start.
pub fn send_saved(on: bool) {
    if !path().exists() {
        return;
    }
    let (done, wait) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _busy = SENDING.lock().unwrap();
        send_now(on);
        let _ = done.send(());
    });
    let _ = wait.recv_timeout(std::time::Duration::from_secs(3));
}

fn send_now(on: bool) {
    send_file(&path(), &sent_path(), on, |report| RELAY.starts_with("https://") && post(RELAY, report));
}

/// Without internet the report stays for the next start. A sent one is kept until the user has been told.
fn send_file(file: &Path, sent: &Path, on: bool, send: impl FnOnce(&str) -> bool) {
    let Ok(report) = std::fs::read_to_string(file) else { return };
    if !on {
        let _ = std::fs::remove_file(file);
    } else if send(&report) {
        let _ = std::fs::rename(file, sent);
    }
}

/// `answer`: whether reports may be sent, None while the user hasn't been asked.
pub fn dispatch(method: &str, answer: Option<bool>) -> Option<Value> {
    match method {
        "crash_notice" => {
            let _busy = SENDING.lock().unwrap();
            let text = std::fs::read_to_string(if answer.is_none() { path() } else { sent_path() }).ok();
            if answer.is_some() {
                let _ = std::fs::remove_file(sent_path());
            }
            Some(json!(text.map(|text| json!({ "ask": answer.is_none(), "text": text }))))
        }
        // Right after the answer: sends or deletes the report the user has just read.
        "crash_answered" => {
            let _busy = SENDING.lock().unwrap();
            send_now(answer?);
            Some(json!(std::fs::remove_file(sent_path()).is_ok()))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn personal_text_is_taken_out() {
        assert_eq!(clean(r#"can't open "tax \"2026\".pdf" now"#), "can't open \"…\" now");
        assert_eq!(clean(r"read C:\Users\Jane Doe\a.txt: not found (os error 2)"), "read <path>: not found (os error 2)");
        assert_eq!(clean(r"\\nas\Jane\x"), "<path>");
        assert_eq!(clean("see https://a.b/c: ü"), "see https://a.b/c: ü");
        assert_eq!(clean("open \"never closed"), "open \"…\"");
        assert_eq!(hide_user(r"C:\Users\jane\.cargo\x.rs:1:2"), r"C:\Users\<user>\.cargo\x.rs:1:2");
        assert_eq!(hide_user(r"src\tools\peers.rs:1:2"), r"src\tools\peers.rs:1:2");
    }

    #[test]
    fn the_relay_address_is_https() {
        assert!(RELAY.is_empty() || RELAY.starts_with("https://"));
    }

    /// A small local server stands in for the relay: answers once and gives back what it received.
    fn server(status: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", l.local_addr().unwrap());
        let got = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let (mut all, mut buf) = (Vec::new(), [0u8; 4096]);
            while !all.ends_with(b"line 2\n") {
                let n = s.read(&mut buf).unwrap();
                assert!(n > 0);
                all.extend_from_slice(&buf[..n]);
            }
            write!(s, "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            String::from_utf8(all).unwrap()
        });
        (url, got)
    }

    #[test]
    fn reports_are_deleted_only_when_sent_or_switched_off() {
        let mut b = [0u8; 6];
        getrandom::getrandom(&mut b).unwrap();
        let dir = std::env::temp_dir().join(format!("swl-crash-send-{}", hex::encode(b)));
        std::fs::create_dir(&dir).unwrap();
        let (file, sent) = (dir.join("crash-report.txt"), dir.join("crash-sent.txt"));
        let text = report("bad \"thing\"\nline 2", "src\\a.rs:1:2", "peer_send", "build 1", "now");
        send_file(&file, &sent, true, |_| panic!("nothing to send"));

        std::fs::write(&file, &text).unwrap();
        let (url, got) = server("429 Too Many Requests");
        send_file(&file, &sent, true, |r| post(&url, r));
        got.join().unwrap();
        assert!(file.exists() && !sent.exists());
        send_file(&file, &sent, true, |r| post("http://127.0.0.1:1/", r));
        assert!(file.exists() && !sent.exists());

        let (url, got) = server("204 No Content");
        send_file(&file, &sent, true, |r| post(&url, r));
        assert!(!file.exists());
        assert_eq!(std::fs::read_to_string(&sent).unwrap(), text);
        std::fs::remove_file(&sent).unwrap();
        let got = got.join().unwrap();
        assert_eq!(got.split_once("\r\n\r\n").unwrap().1, text);

        std::fs::write(&file, &text).unwrap();
        send_file(&file, &sent, false, |_| panic!("switched off"));
        assert!(!file.exists() && !sent.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Crashes a second copy of the test program for real and reads what it left behind.
    #[test]
    fn a_real_crash_leaves_a_report() {
        if std::env::var_os("SWL_CRASH_CHILD").is_some() {
            install();
            doing("finished", || ());
            doing("test_action", || panic!("boom in C:\\Users\\jane\\x"));
        }
        let mut b = [0u8; 6];
        getrandom::getrandom(&mut b).unwrap();
        let dir = std::env::temp_dir().join(format!("swl-crash-test-{}", hex::encode(b)));
        std::fs::create_dir_all(dir.join("Swiftlane")).unwrap();
        let out = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "crash::tests::a_real_crash_leaves_a_report"])
            .env("SWL_CRASH_CHILD", "1").env("APPDATA", &dir).output().unwrap();
        let text = std::fs::read_to_string(dir.join("Swiftlane").join("crash-report.txt"));
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(!out.status.success());
        let text = text.unwrap();
        assert!(text.starts_with(&format!("Swiftlane: {}\nWindows: ", api::VERSION)), "{text}");
        assert!(text.contains("\nDuring: test_action\n") && text.contains("crash.rs:") && text.ends_with("Error: boom in <path>\n"), "{text}");
    }
}
