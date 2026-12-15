//! Share links in the app: the Share links page's calls, and keeping the share server and Tailscale
//! Funnel on exactly while a link can be used (same as the Python version's share_* methods).

use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::api::{push, AppState};
use crate::share_server::{self, ServerState};
use crate::{config, funnel, notify, transfer};

const READY_WAIT: Duration = Duration::from_secs(180); // the first time, Tailscale needs a minute or two

#[derive(Default)]
pub struct Sharing {
    pub server: Mutex<Option<(Arc<ServerState>, tokio::sync::oneshot::Sender<()>)>>,
    funnel_state: Mutex<Option<Value>>,
    note: Mutex<Option<Value>>,
    host: Mutex<Option<String>>,
    link_ready: Mutex<Option<bool>>, // None: not checked yet / checking
    checking: Mutex<bool>,
    sync_lock: Mutex<()>,
    shutting_down: AtomicBool,
}

fn st(app: &AppHandle) -> tauri::State<'_, AppState> {
    app.state::<AppState>()
}

fn base_url(app: &AppHandle) -> Option<String> {
    st(app).sharing.host.lock().unwrap().as_ref().map(|h| format!("https://{h}"))
}

fn refresh_funnel(app: &AppHandle) {
    let s = funnel::status();
    let sh = &st(app).sharing;
    if let Some(host) = s["host"].as_str().filter(|h| !h.is_empty()) {
        *sh.host.lock().unwrap() = Some(host.to_string());
        if let Some(srv) = share_server::server(app) {
            *srv.host_name.lock().unwrap() = Some(host.to_string());
        }
    }
    *sh.funnel_state.lock().unwrap() = Some(s);
}

pub fn info(app: &AppHandle, check: bool) -> Value {
    if check || st(app).sharing.funnel_state.lock().unwrap().is_none() {
        refresh_funnel(app);
    }
    let s = st(app);
    json!({
        "shares": s.shares.summary(base_url(app).as_deref()),
        "funnel": *s.sharing.funnel_state.lock().unwrap(),
        "ready": *s.sharing.link_ready.lock().unwrap(),
        "note": *s.sharing.note.lock().unwrap(),
        "defaults": s.cfg.lock().unwrap()["share"].clone(),
        "busy": share_server::server(app).map(|x| x.busy.load(Ordering::Relaxed)).unwrap_or(0),
    })
}

fn push_shares(app: &AppHandle) {
    push(app, "shares", info(app, false));
}

fn feature_on(app: &AppHandle) -> bool {
    st(app).cfg.lock().unwrap()["features"]["share"].as_bool().unwrap_or(true)
}

fn needed(app: &AppHandle) -> bool {
    let busy = share_server::server(app).map(|x| x.busy.load(Ordering::Relaxed)).unwrap_or(0);
    feature_on(app) && (st(app).shares.any_active() || busy > 0)
}

fn ensure_server(app: &AppHandle) {
    if st(app).sharing.is_shutting_down() || share_server::server(app).is_some() {
        return;
    }
    if st(app).sharing.host.lock().unwrap().is_none() {
        refresh_funnel(app);
    }
    let host = st(app).sharing.host.lock().unwrap().clone();
    if let Err(e) = share_server::start(app, host) {
        *st(app).sharing.note.lock().unwrap() = Some(json!({ "error": e }));
    }
}

trait SyncDriver {
    fn needed(&self) -> bool;
    fn ensure_server(&self);
    fn funnel_on(&self) -> Result<Value, String>;
    fn funnel_off(&self);
    fn stop_server(&self);
    fn start_ready_check(&self);
    fn refresh_funnel(&self);
    fn push_shares(&self);
}

impl Sharing {
    fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }

    fn sync_with(&self, driver: &impl SyncDriver) {
        {
            if self.is_shutting_down() {
                return;
            }
            let _one_at_a_time = self.sync_lock.lock().unwrap();
            if self.is_shutting_down() {
                return;
            }
            if driver.needed() {
                driver.ensure_server();
                if self.is_shutting_down() {
                    driver.funnel_off();
                    driver.stop_server();
                    return;
                }
                let res = driver.funnel_on();
                if self.is_shutting_down() {
                    driver.funnel_off();
                    driver.stop_server();
                    return;
                }
                match res {
                    Ok(r) => {
                        *self.note.lock().unwrap() = r.get("approve").map(|a| json!({ "approve": a }));
                        if r["ok"] == true && *self.link_ready.lock().unwrap() != Some(true) {
                            *self.link_ready.lock().unwrap() = None;
                            driver.start_ready_check();
                        }
                    }
                    Err(e) => *self.note.lock().unwrap() = Some(json!({ "error": e })),
                }
            } else {
                driver.funnel_off();
                driver.stop_server();
                *self.note.lock().unwrap() = None;
                *self.link_ready.lock().unwrap() = None; // check again next time it's switched on
            }
            if self.is_shutting_down() {
                driver.funnel_off();
                driver.stop_server();
                return;
            }
            driver.refresh_funnel();
        }
        if !self.is_shutting_down() {
            driver.push_shares();
        }
    }

    fn shutdown_with(&self, funnel_off: impl FnOnce(), stop_server: impl FnOnce()) {
        self.shutting_down.store(true, Ordering::SeqCst);
        let _one_at_a_time = self.sync_lock.lock().unwrap();
        funnel_off();
        stop_server();
    }
}

struct AppSyncDriver<'a>(&'a AppHandle);

impl SyncDriver for AppSyncDriver<'_> {
    fn needed(&self) -> bool {
        needed(self.0)
    }
    fn ensure_server(&self) {
        ensure_server(self.0);
    }
    fn funnel_on(&self) -> Result<Value, String> {
        funnel::on()
    }
    fn funnel_off(&self) {
        funnel::off();
    }
    fn stop_server(&self) {
        share_server::stop(self.0);
    }
    fn start_ready_check(&self) {
        let app2 = self.0.clone();
        std::thread::spawn(move || check_link_ready(&app2));
    }
    fn refresh_funnel(&self) {
        refresh_funnel(self.0);
    }
    fn push_shares(&self) {
        push_shares(self.0);
    }
}

/// Server and Funnel on while a link can be used (or a download is running), off otherwise.
pub fn sync(app: &AppHandle) {
    st(app).sharing.sync_with(&AppSyncDriver(app));
}

fn sync_later(app: &AppHandle) {
    if st(app).sharing.is_shutting_down() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || sync(&app));
}

/// Funnel is on: try the link from the internet side until it works, then say so.
fn check_link_ready(app: &AppHandle) {
    let s = st(app);
    {
        let mut c = s.sharing.checking.lock().unwrap();
        if *c {
            return;
        }
        *c = true;
    }
    let host = s.sharing.funnel_state.lock().unwrap().as_ref().and_then(|f| f["host"].as_str().map(String::from))
        .or_else(|| s.sharing.host.lock().unwrap().clone());
    if let (Some(host), Some(srv)) = (host, share_server::server(app)) {
        let mut nonce = [0u8; 18];
        let _ = getrandom::getrandom(&mut nonce);
        let nonce = hex::encode(nonce);
        *srv.ready_nonce.lock().unwrap() = Some(nonce.clone());
        let deadline = std::time::Instant::now() + READY_WAIT;
        let mut why = String::new();
        let result = loop {
            if s.sharing.is_shutting_down() || std::time::Instant::now() > deadline || share_server::server(app).is_none_or(|x| !Arc::ptr_eq(&x, &srv)) {
                break Some(false);
            }
            let (ok, w) = funnel::reachable(&host, &nonce);
            why = w;
            match ok {
                None => {
                    config::log(&format!("Share links: not checked from the internet ({why})"));
                    break Some(true); // can't check here: don't hold the link back
                }
                Some(true) => {
                    config::log("Share links checked: reachable from the internet");
                    break Some(true);
                }
                Some(false) => std::thread::sleep(Duration::from_secs(4)),
            }
        };
        if result == Some(false) {
            config::log(&format!("Share links not reachable from the internet after {} s ({why})", READY_WAIT.as_secs()));
        }
        *s.sharing.link_ready.lock().unwrap() = result;
        *srv.ready_nonce.lock().unwrap() = None;
    }
    *s.sharing.checking.lock().unwrap() = false;
    if !s.sharing.is_shutting_down() {
        push_shares(app);
    }
}

/// Every 30 s: forget old shares, close everything once nothing is shared, keep the PC awake.
pub fn share_loop(app: AppHandle) {
    sync(&app); // also closes a Funnel left open by a crash
    loop {
        std::thread::sleep(Duration::from_secs(30));
        if st(&app).sharing.is_shutting_down() {
            break;
        }
        st(&app).shares.prune();
        let need = needed(&app);
        if need != share_server::server(&app).is_some() {
            sync(&app);
        } else if st(&app).shares.has_any() {
            push_shares(&app);
        }
        if need && !st(&app).sharing.is_shutting_down() && st(&app).cfg.lock().unwrap()["share"]["keep_awake"].as_bool().unwrap_or(true) {
            funnel::keep_awake();
        }
    }
}

/// Swiftlane is closing: links stop working until it runs again, so close Funnel too.
pub fn shutdown(app: &AppHandle) {
    st(app).sharing.shutdown_with(funnel::off, || share_server::stop(app));
}

pub fn downloaded(app: &AppHandle, s: &Value, link: &Value) {
    notify::show(app, "Download started", &format!("{} · {}", s["title"].as_str().unwrap_or(""), link["label"].as_str().unwrap_or("")));
    push_shares(app);
}

pub fn uploaded(app: &AppHandle, s: &Value, name: &str) {
    notify::show(app, "File received through a link", &format!("{name} · {}", s["title"].as_str().unwrap_or("")));
    push_shares(app);
}

// ------------------------------------------------------------------ the Share links page's calls

pub fn copy_text(text: &str) -> bool {
    arboard::Clipboard::new().and_then(|mut c| c.set_text(text.to_string())).is_ok()
}

pub fn paste_text() -> Value {
    arboard::Clipboard::new().and_then(|mut c| c.get_text()).map(Value::String).unwrap_or(Value::Null)
}

fn link_url(app: &AppHandle, share_id: &str, first_only: bool) -> Option<String> {
    let list = st(app).shares.summary(base_url(app).as_deref());
    let s = list.as_array()?.iter().find(|s| s["id"] == share_id)?;
    let links = s["links"].as_array()?;
    if first_only && links.len() != 1 {
        return None;
    }
    links.first()?["url"].as_str().map(String::from)
}

fn after_change(app: &AppHandle, r: Result<(), String>, resync: bool) -> Value {
    if let Err(e) = r {
        return json!({ "error": e });
    }
    if resync {
        sync_later(app);
    }
    info(app, false)
}

pub fn dispatch(app: &AppHandle, method: &str, args: &[Value]) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or(Value::Null);
    let s = st(app);
    let id = a(0).as_str().unwrap_or("").to_string();
    Some(match method {
        "share_info" => info(app, a(0).as_bool().unwrap_or(false)),
        "share_create" => {
            if !feature_on(app) {
                return Some(json!({ "error": "Sharing is switched off in Settings." }));
            }
            let paths: Vec<PathBuf> = a(0).as_array().map(|v| v.iter().filter_map(|p| p.as_str()).map(PathBuf::from).collect()).unwrap_or_default();
            let r = match s.shares.create(&paths, &a(1), a(2).as_bool().unwrap_or(false)) {
                Ok(r) => r,
                Err(e) => return Some(json!({ "error": e })),
            };
            if r.get("confirm").is_some() {
                return Some(r);
            }
            ensure_server(app);
            let new_id = r["share"].as_str().unwrap_or("").to_string();
            let copied = link_url(app, &new_id, true).filter(|u| copy_text(u));
            sync_later(app);
            let mut out = info(app, false);
            out["share"] = json!(new_id);
            out["copied"] = json!(copied);
            out
        }
        "share_request" => {
            if !feature_on(app) {
                return Some(json!({ "error": "Sharing is switched off in Settings." }));
            }
            let o = a(0);
            let title = o["title"].as_str().unwrap_or("").trim().chars().take(80).collect::<String>();
            let title = if title.is_empty() { "Files for me".to_string() } else { title };
            let save = PathBuf::from(s.cfg.lock().unwrap()["save_dir"].as_str().unwrap_or(""));
            let folder = save.join("From links").join(transfer::safe_name(&format!("{title} {}", chrono::Local::now().format("%Y-%m-%d"))));
            let r = match s.shares.create_request(&folder, &title, &o) {
                Ok(r) => r,
                Err(e) => return Some(json!({ "error": e })),
            };
            ensure_server(app);
            let new_id = r["share"].as_str().unwrap_or("").to_string();
            let copied = link_url(app, &new_id, false).filter(|u| copy_text(u));
            sync_later(app);
            let mut out = info(app, false);
            out["share"] = json!(new_id);
            out["copied"] = json!(copied);
            out
        }
        "share_open_folder" => {
            if let Some(folder) = s.shares.get(&id).and_then(|x| x["folder"].as_str().map(PathBuf::from)) {
                let _ = std::fs::create_dir_all(&folder);
                crate::winapi::open_folder(&folder);
            }
            Value::Null
        }
        "share_extend" => after_change(app, s.shares.extend(&id, a(1).as_f64().unwrap_or(0.0)), true),
        "share_end" => after_change(app, s.shares.end(&id), true),
        "share_end_all" => {
            s.shares.end_all();
            after_change(app, Ok(()), true)
        }
        "share_remove" => {
            s.shares.remove(&id);
            after_change(app, Ok(()), true)
        }
        "share_password" => after_change(app, s.shares.set_password(&id, a(1).as_str().unwrap_or("")), false),
        "share_add_links" => {
            let labels: Vec<String> = a(2).as_array().map(|v| v.iter().filter_map(|x| x.as_str()).map(|x| x.trim().chars().take(60).collect::<String>()).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
            after_change(app, s.shares.add_links(&id, a(1).as_u64().unwrap_or(1) as usize, &labels, 1), true)
        }
        "share_link" => after_change(app, s.shares.set_link(&id, a(1).as_str().unwrap_or(""), &a(2)), true),
        "share_copy" => {
            let list = s.shares.summary(base_url(app).as_deref());
            let url = list.as_array().into_iter().flatten().filter(|x| x["id"] == id.as_str())
                .flat_map(|x| x["links"].as_array().cloned().unwrap_or_default())
                .find(|l| l["id"] == a(1)).and_then(|l| l["url"].as_str().map(String::from));
            json!(url.filter(|u| copy_text(u)))
        }
        "share_retry" => {
            {
                let mut r = s.sharing.link_ready.lock().unwrap();
                if *r == Some(false) {
                    *r = None; // try the internet-side check again
                }
            }
            sync(app);
            info(app, false)
        }
        "share_open_page" => {
            // only Tailscale's own pages
            if let Some(url) = a(0).as_str().filter(|u| u.starts_with("https://login.tailscale.com/") && u.len() < 500) {
                let _ = std::process::Command::new("explorer").arg(url).spawn();
            }
            Value::Null
        }
        "share_pick" => {
            let d = app.dialog().file();
            let picked: Vec<String> = if a(0).as_bool().unwrap_or(false) {
                d.blocking_pick_folder().and_then(|p| p.into_path().ok()).into_iter().map(|p| p.to_string_lossy().to_string()).collect()
            } else {
                d.blocking_pick_files().unwrap_or_default().into_iter().filter_map(|p| p.into_path().ok()).map(|p| p.to_string_lossy().to_string()).collect()
            };
            json!(picked)
        }
        "copy_text" => json!(copy_text(a(0).as_str().unwrap_or(""))),
        "paste_text" => paste_text(),
        _ => return None,
    })
}

/// Sharing switched off in Settings: every link ends and Funnel closes.
pub fn feature_switched(app: &AppHandle, on: bool) {
    if !on {
        st(app).shares.end_all();
    }
    sync_later(app);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[derive(Default)]
    struct MockDriver {
        needed: AtomicBool,
        server_on: AtomicBool,
        funnel_on_state: AtomicBool,
        ensure_calls: AtomicUsize,
        funnel_on_calls: AtomicUsize,
        funnel_off_calls: AtomicUsize,
        stop_calls: AtomicUsize,
        ready_calls: AtomicUsize,
        refresh_calls: AtomicUsize,
        push_calls: AtomicUsize,
        on_funnel_enter: Option<Arc<(Mutex<bool>, std::sync::Condvar)>>,
        wait_for_shutdown: Option<Arc<AtomicBool>>,
    }

    impl SyncDriver for MockDriver {
        fn needed(&self) -> bool {
            self.needed.load(Ordering::SeqCst)
        }
        fn ensure_server(&self) {
            self.ensure_calls.fetch_add(1, Ordering::SeqCst);
            self.server_on.store(true, Ordering::SeqCst);
        }
        fn funnel_on(&self) -> Result<Value, String> {
            self.funnel_on_calls.fetch_add(1, Ordering::SeqCst);
            self.funnel_on_state.store(true, Ordering::SeqCst);
            if let Some(entered) = &self.on_funnel_enter {
                let (lock, cv) = &**entered;
                *lock.lock().unwrap() = true;
                cv.notify_all();
            }
            if let Some(flag) = &self.wait_for_shutdown {
                while !flag.load(Ordering::SeqCst) {
                    std::thread::yield_now();
                }
            }
            Ok(json!({ "ok": true }))
        }
        fn funnel_off(&self) {
            self.funnel_off_calls.fetch_add(1, Ordering::SeqCst);
            self.funnel_on_state.store(false, Ordering::SeqCst);
        }
        fn stop_server(&self) {
            self.stop_calls.fetch_add(1, Ordering::SeqCst);
            self.server_on.store(false, Ordering::SeqCst);
        }
        fn start_ready_check(&self) {
            self.ready_calls.fetch_add(1, Ordering::SeqCst);
        }
        fn refresh_funnel(&self) {
            self.refresh_calls.fetch_add(1, Ordering::SeqCst);
        }
        fn push_shares(&self) {
            self.push_calls.fetch_add(1, Ordering::SeqCst);
        }
    }

    #[test]
    fn sync_bails_out_when_already_shutting_down() {
        let sh = Sharing::default();
        let driver = MockDriver::default();
        driver.needed.store(true, Ordering::SeqCst);

        sh.shutdown_with(|| driver.funnel_off(), || driver.stop_server());
        assert!(sh.is_shutting_down());
        let off_before = driver.funnel_off_calls.load(Ordering::SeqCst);
        let stop_before = driver.stop_calls.load(Ordering::SeqCst);

        sh.sync_with(&driver);

        assert_eq!(driver.ensure_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.funnel_on_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.ready_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.refresh_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.push_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.funnel_off_calls.load(Ordering::SeqCst), off_before);
        assert_eq!(driver.stop_calls.load(Ordering::SeqCst), stop_before);
    }

    #[test]
    fn sync_undoes_server_and_funnel_if_shutdown_starts_mid_flight() {
        let sh = Arc::new(Sharing::default());
        let entered = Arc::new((Mutex::new(false), std::sync::Condvar::new()));
        let shutdown_started = Arc::new(AtomicBool::new(false));
        let driver = Arc::new(MockDriver {
            needed: AtomicBool::new(true),
            on_funnel_enter: Some(entered.clone()),
            wait_for_shutdown: Some(shutdown_started.clone()),
            ..Default::default()
        });

        let sh_sync = sh.clone();
        let drv_sync = driver.clone();
        let t_sync = std::thread::spawn(move || sh_sync.sync_with(&*drv_sync));

        {
            let (lock, cv) = &*entered;
            let mut guard = lock.lock().unwrap();
            while !*guard {
                guard = cv.wait(guard).unwrap();
            }
        }

        let sh_down = sh.clone();
        let drv_down = driver.clone();
        let t_down = std::thread::spawn(move || {
            sh_down.shutdown_with(|| drv_down.funnel_off(), || drv_down.stop_server());
        });
        while !sh.is_shutting_down() {
            std::thread::yield_now();
        }
        shutdown_started.store(true, Ordering::SeqCst);

        t_sync.join().unwrap();
        t_down.join().unwrap();

        assert!(sh.is_shutting_down());
        assert!(!driver.server_on.load(Ordering::SeqCst));
        assert!(!driver.funnel_on_state.load(Ordering::SeqCst));
        assert_eq!(driver.ready_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.refresh_calls.load(Ordering::SeqCst), 0);
        assert_eq!(driver.push_calls.load(Ordering::SeqCst), 0);
        assert!(driver.funnel_off_calls.load(Ordering::SeqCst) >= 2);
        assert!(driver.stop_calls.load(Ordering::SeqCst) >= 2);
    }
}
