//! Screen control: a paired phone sees this PC's main screen and can move the mouse, click,
//! scroll and type.
//!
//! Safety rules:
//! - Its own switch (`remote_screen`, off by default), on top of the PC remote switch.
//! - Home Wi-Fi or Tailscale only: private network addresses and Tailscale (100.64.0.0/10).
//!   Loopback is refused (Tailscale Funnel visitors from the internet arrive as loopback), and so
//!   is anything else.
//! - Encrypted connections only (the screen and the typing must not be readable on the Wi-Fi).
//! - The phone can only send the fixed input kinds in `parse_input`, with bounded values; keys
//!   come from a short fixed list (no Ctrl+Alt+Del, no Win+R style shortcuts).
//! - While a phone is watching, the PC shows a Windows notification and a banner with "Stop".
//! - A locked PC (or a Windows security prompt) is never sent: the phone is told it's locked.

use serde_json::{json, Value};
use std::net::IpAddr;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

use crate::api::{push, AppState};
use crate::config;

/// The widest picture the phone may ask for.
pub const MAX_WIDTH: u32 = 1920;
/// After this long without a picture request, the phone counts as gone.
const IDLE: Duration = Duration::from_secs(4);
const TEXT_MAX: usize = 200;
const INPUT_MAX_PER_SEC: usize = 120;

/// Only addresses on the home network (10/8, 172.16/12, 192.168/16, IPv4 link-local, IPv6
/// unique-local / link-local) or on Tailscale (100.64/10). Everything else (loopback, public) is refused.
pub fn home_or_tailscale(ip: IpAddr) -> bool {
    let ip = match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(IpAddr::V6(v6)),
        other => other,
    };
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_link_local() || (u32::from(v4) & 0xFFC0_0000) == 0x6440_0000,
        IpAddr::V6(v6) => (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80,
    }
}

pub fn enabled(app: &AppHandle) -> bool {
    let st = app.state::<AppState>();
    let cfg = st.cfg.lock().unwrap();
    cfg["features"]["remote"].as_bool().unwrap_or(false) && cfg["remote_screen"].as_bool().unwrap_or(false)
}

// ------------------------------------------------------------------ who is watching

struct Session {
    ip: String,
    last: Instant,
    inputs: std::collections::VecDeque<Instant>,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);

/// Called for every picture the phone fetches. The first one starts a session: notification,
/// banner on the PC, log line, and a watcher that ends the session once the phone goes quiet.
pub fn seen(app: &AppHandle, ip: IpAddr) {
    let ip = ip.to_string();
    let started = {
        let mut s = SESSION.lock().unwrap();
        match s.as_mut() {
            Some(sess) if sess.ip == ip => {
                sess.last = Instant::now();
                false
            }
            _ => {
                *s = Some(Session { ip: ip.clone(), last: Instant::now(), inputs: Default::default() });
                true
            }
        }
    };
    if !started {
        return;
    }
    config::log(&format!("Screen control: phone {ip} started watching the screen"));
    crate::notify::show(app, "Your phone is controlling this PC", &format!("From {ip} on your Wi-Fi. Stop it on Swiftlane's PC remote page."));
    push(app, "screen-control", state());
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let mut s = SESSION.lock().unwrap();
        let gone = s.as_ref().is_none_or(|sess| sess.ip != ip || sess.last.elapsed() > IDLE);
        if gone {
            if s.as_ref().is_some_and(|sess| sess.ip == ip) {
                *s = None;
            }
            drop(s);
            config::log(&format!("Screen control: phone {ip} stopped"));
            push(&app, "screen-control", state());
            return;
        }
    });
}

/// Only the phone that is currently watching may send input, and at a sane rate.
pub fn may_send_input(ip: IpAddr) -> Result<(), &'static str> {
    let ip = ip.to_string();
    let mut s = SESSION.lock().unwrap();
    let Some(sess) = s.as_mut().filter(|sess| sess.ip == ip && sess.last.elapsed() <= IDLE) else {
        return Err("Open the screen on your phone first.");
    };
    let now = Instant::now();
    while sess.inputs.front().is_some_and(|t| now.duration_since(*t) > Duration::from_secs(1)) {
        sess.inputs.pop_front();
    }
    if sess.inputs.len() >= INPUT_MAX_PER_SEC {
        return Err("Too fast. Slow down a little.");
    }
    sess.inputs.push_back(now);
    Ok(())
}

/// What the PC page shows: whether the feature is on and which phone is watching.
pub fn state() -> Value {
    let s = SESSION.lock().unwrap();
    match s.as_ref().filter(|sess| sess.last.elapsed() <= IDLE) {
        Some(sess) => json!({ "active": true, "ip": sess.ip }),
        None => json!({ "active": false }),
    }
}

/// "Stop" on the PC: switches the feature off, which refuses the phone's next request at once.
pub fn stop(app: &AppHandle) -> Value {
    {
        let st = app.state::<AppState>();
        let mut cfg = st.cfg.lock().unwrap();
        cfg["remote_screen"] = json!(false);
        config::save(&cfg);
    }
    *SESSION.lock().unwrap() = None;
    config::log("Screen control: stopped from the PC and switched off");
    push(app, "screen-control", state());
    json!({ "ok": true })
}

// ------------------------------------------------------------------ input from the phone

#[derive(Debug, PartialEq)]
pub enum Button {
    Left,
    Right,
}

#[derive(Debug, PartialEq)]
pub enum Input {
    /// Trackpad style: move the pointer by this many pixels.
    Move { dx: i32, dy: i32 },
    /// Touch style: put the pointer at this spot (0..1 of the screen's width/height).
    MoveTo { x: f64, y: f64 },
    Click { button: Button, double: bool },
    Down,
    Up,
    /// Wheel steps (positive = up / right), at most 10 at a time.
    Scroll { dx: i32, dy: i32 },
    Text(String),
    Key(&'static str),
}

/// Keys the phone may press, by name. Deliberately no system shortcuts.
pub const KEYS: &[(&str, u16)] = &[
    ("enter", 0x0D),
    ("backspace", 0x08),
    ("tab", 0x09),
    ("escape", 0x1B),
    ("delete", 0x2E),
    ("left", 0x25),
    ("up", 0x26),
    ("right", 0x27),
    ("down", 0x28),
    ("home", 0x24),
    ("end", 0x23),
    ("windows", 0x5B), // opens Start, so apps can be searched for and opened
];

/// Checks what the phone sent. Anything unknown or out of range is refused.
pub fn parse_input(v: &Value) -> Result<Input, &'static str> {
    let num = |k: &str| v.get(k).and_then(Value::as_f64).filter(|n| n.is_finite());
    let int = |k: &str, max: f64| num(k).map(|n| n.clamp(-max, max).round() as i32).unwrap_or(0);
    let button = || match v.get("b").and_then(Value::as_str).unwrap_or("left") {
        "left" => Ok(Button::Left),
        "right" => Ok(Button::Right),
        _ => Err("Unknown button."),
    };
    Ok(match v.get("t").and_then(Value::as_str).unwrap_or("") {
        "move" => Input::Move { dx: int("dx", 2000.0), dy: int("dy", 2000.0) },
        "moveto" => {
            let (Some(x), Some(y)) = (num("x"), num("y")) else { return Err("Bad position.") };
            if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
                return Err("Bad position.");
            }
            Input::MoveTo { x, y }
        }
        "click" => Input::Click { button: button()?, double: v.get("double").and_then(Value::as_bool).unwrap_or(false) },
        "down" => Input::Down,
        "up" => Input::Up,
        "scroll" => Input::Scroll { dx: int("dx", 10.0), dy: int("dy", 10.0) },
        "text" => {
            let s = v.get("s").and_then(Value::as_str).unwrap_or("");
            if s.is_empty() || s.chars().count() > TEXT_MAX {
                return Err("Bad text.");
            }
            // Typed text only: control characters are dropped, so text can never act as keys.
            Input::Text(s.chars().filter(|c| !c.is_control()).collect())
        }
        "key" => {
            let k = v.get("k").and_then(Value::as_str).unwrap_or("");
            match KEYS.iter().find(|(name, _)| *name == k) {
                Some((name, _)) => Input::Key(name),
                None => return Err("That key isn't allowed."),
            }
        }
        _ => return Err("Unknown input."),
    })
}

pub fn perform(input: &Input) -> Result<(), String> {
    win::perform(input)
}

// ------------------------------------------------------------------ the picture

pub enum FrameError {
    /// The PC is locked or showing a Windows security prompt: nothing is sent.
    Locked,
    Failed(String),
}

/// The main screen as a JPEG, at most `max_width` wide, with the mouse pointer drawn in.
pub fn frame(max_width: u32) -> Result<Vec<u8>, FrameError> {
    let (w, h, bgra) = win::capture()?;
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for px in bgra.chunks_exact(4) {
        rgb.extend_from_slice(&[px[2], px[1], px[0]]);
    }
    let img = image::RgbImage::from_raw(w, h, rgb).ok_or_else(|| FrameError::Failed("bad picture".into()))?;
    let target = max_width.clamp(320, MAX_WIDTH);
    let img = if w > target {
        let th = ((h as u64 * target as u64) / w as u64).max(1) as u32;
        image::imageops::resize(&img, target, th, image::imageops::FilterType::Triangle)
    } else {
        img
    };
    let mut out = Vec::new();
    let mut enc = jpeg_encoder::Encoder::new(&mut out, 60);
    enc.set_sampling_factor(jpeg_encoder::SamplingFactor::F_2_2);
    enc.encode(img.as_raw(), img.width() as u16, img.height() as u16, jpeg_encoder::ColorType::Rgb)
        .map_err(|e| FrameError::Failed(e.to_string()))?;
    Ok(out)
}

#[cfg(windows)]
mod win {
    use super::{Button, FrameError, Input, KEYS};
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::Graphics::Gdi::*;
    use windows_sys::Win32::System::StationsAndDesktops::{CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, UOI_NAME};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    const DESKTOP_READOBJECTS: u32 = 0x0001;

    /// True only while the normal desktop is showing (not the lock screen or a UAC prompt).
    fn normal_desktop() -> bool {
        unsafe {
            let desk = OpenInputDesktop(0, 0, DESKTOP_READOBJECTS);
            if desk.is_null() {
                return false;
            }
            let mut name = [0u16; 64];
            let mut needed = 0u32;
            let ok = GetUserObjectInformationW(desk, UOI_NAME, name.as_mut_ptr().cast(), (name.len() * 2) as u32, &mut needed);
            CloseDesktop(desk);
            if ok == 0 {
                return false;
            }
            let len = name.iter().position(|&c| c == 0).unwrap_or(name.len());
            String::from_utf16_lossy(&name[..len]).eq_ignore_ascii_case("Default")
        }
    }

    pub fn screen_size() -> (i32, i32) {
        unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) }
    }

    pub fn capture() -> Result<(u32, u32, Vec<u8>), FrameError> {
        if !normal_desktop() {
            return Err(FrameError::Locked);
        }
        let (w, h) = screen_size();
        if w <= 0 || h <= 0 {
            return Err(FrameError::Failed("no screen".into()));
        }
        unsafe {
            let screen = GetDC(std::ptr::null_mut());
            if screen.is_null() {
                return Err(FrameError::Failed("GetDC failed".into()));
            }
            let mem = CreateCompatibleDC(screen);
            let mut info: BITMAPINFO = zeroed();
            info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
            info.bmiHeader.biWidth = w;
            info.bmiHeader.biHeight = -h; // top-down rows
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            info.bmiHeader.biCompression = BI_RGB;
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let bmp = CreateDIBSection(screen, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            let result = if mem.is_null() || bmp.is_null() || bits.is_null() {
                Err(FrameError::Failed("couldn't make a picture".into()))
            } else {
                let old = SelectObject(mem, bmp);
                let copied = BitBlt(mem, 0, 0, w, h, screen, 0, 0, SRCCOPY | CAPTUREBLT) != 0;
                if copied {
                    draw_pointer(mem);
                }
                GdiFlush();
                SelectObject(mem, old);
                if copied {
                    let len = (w as usize) * (h as usize) * 4;
                    Ok((w as u32, h as u32, std::slice::from_raw_parts(bits as *const u8, len).to_vec()))
                } else {
                    Err(FrameError::Failed("the screen couldn't be copied".into()))
                }
            };
            if !bmp.is_null() {
                DeleteObject(bmp);
            }
            if !mem.is_null() {
                DeleteDC(mem);
            }
            ReleaseDC(std::ptr::null_mut(), screen);
            result
        }
    }

    /// Screenshots don't include the mouse pointer, so it is drawn in.
    unsafe fn draw_pointer(dc: HDC) {
        let mut ci: CURSORINFO = zeroed();
        ci.cbSize = size_of::<CURSORINFO>() as u32;
        if GetCursorInfo(&mut ci) == 0 || ci.flags & CURSOR_SHOWING == 0 || ci.hCursor.is_null() {
            return;
        }
        let mut ii: ICONINFO = zeroed();
        let (mut hx, mut hy) = (0, 0);
        if GetIconInfo(ci.hCursor, &mut ii) != 0 {
            hx = ii.xHotspot as i32;
            hy = ii.yHotspot as i32;
            if !ii.hbmMask.is_null() {
                DeleteObject(ii.hbmMask);
            }
            if !ii.hbmColor.is_null() {
                DeleteObject(ii.hbmColor);
            }
        }
        DrawIconEx(dc, ci.ptScreenPos.x - hx, ci.ptScreenPos.y - hy, ci.hCursor, 0, 0, 0, std::ptr::null_mut(), DI_NORMAL);
    }

    fn mouse(dx: i32, dy: i32, data: i32, flags: u32) -> INPUT {
        INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        }
    }

    fn key(vk: u16, scan: u16, flags: u32) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        }
    }

    fn send(inputs: &[INPUT]) -> Result<(), String> {
        if inputs.is_empty() {
            return Ok(());
        }
        let sent = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32) };
        if sent as usize == inputs.len() {
            Ok(())
        } else {
            // Typically a window running as administrator, which Windows protects from other apps.
            Err("Windows didn't accept that. The app in front may be running as administrator.".into())
        }
    }

    pub fn perform(input: &Input) -> Result<(), String> {
        if !normal_desktop() {
            return Err("The PC is locked.".into());
        }
        let wheel = 120; // WHEEL_DELTA
        match input {
            Input::Move { dx, dy } => send(&[mouse(*dx, *dy, 0, MOUSEEVENTF_MOVE)]),
            Input::MoveTo { x, y } => {
                let ax = (x * 65535.0).round() as i32;
                let ay = (y * 65535.0).round() as i32;
                send(&[mouse(ax, ay, 0, MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE)])
            }
            Input::Click { button, double } => {
                let (down, up) = match button {
                    Button::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
                    Button::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
                };
                let mut v = vec![mouse(0, 0, 0, down), mouse(0, 0, 0, up)];
                if *double {
                    v.extend([mouse(0, 0, 0, down), mouse(0, 0, 0, up)]);
                }
                send(&v)
            }
            Input::Down => send(&[mouse(0, 0, 0, MOUSEEVENTF_LEFTDOWN)]),
            Input::Up => send(&[mouse(0, 0, 0, MOUSEEVENTF_LEFTUP)]),
            Input::Scroll { dx, dy } => {
                let mut v = Vec::new();
                if *dy != 0 {
                    v.push(mouse(0, 0, dy * wheel, MOUSEEVENTF_WHEEL));
                }
                if *dx != 0 {
                    v.push(mouse(0, 0, dx * wheel, MOUSEEVENTF_HWHEEL));
                }
                send(&v)
            }
            Input::Text(s) => {
                let mut v = Vec::new();
                for unit in s.encode_utf16() {
                    v.push(key(0, unit, KEYEVENTF_UNICODE));
                    v.push(key(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
                }
                send(&v)
            }
            Input::Key(name) => {
                let vk = KEYS.iter().find(|(n, _)| n == name).map(|(_, vk)| *vk).ok_or("unknown key")?;
                let ext = if matches!(vk, 0x21..=0x28 | 0x2D | 0x2E | 0x5B) { KEYEVENTF_EXTENDEDKEY } else { 0 };
                send(&[key(vk, 0, ext), key(vk, 0, ext | KEYEVENTF_KEYUP)])
            }
        }
    }
}

#[cfg(not(windows))]
mod win {
    use super::{FrameError, Input};
    pub fn capture() -> Result<(u32, u32, Vec<u8>), FrameError> {
        Err(FrameError::Failed("Only supported on Windows".into()))
    }
    pub fn perform(_input: &Input) -> Result<(), String> {
        Err("Only supported on Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_network_or_tailscale_only() {
        let ok = ["192.168.1.20", "10.0.0.5", "172.16.3.4", "169.254.1.1", "fd00::1", "fe80::1", "::ffff:192.168.0.9"];
        // Tailscale gives every device a 100.64.0.0/10 address.
        for ok in ok.iter().chain(&["100.64.0.1", "100.101.102.103", "100.127.255.254", "::ffff:100.100.1.1"]) {
            assert!(home_or_tailscale(ok.parse().unwrap()), "{ok} should be allowed");
        }
        // Just outside Tailscale's range, loopback (Funnel), public internet
        for bad in ["100.63.255.255", "100.128.0.1", "127.0.0.1", "::1", "8.8.8.8", "172.32.0.1", "2001:db8::1"] {
            assert!(!home_or_tailscale(bad.parse().unwrap()), "{bad} should be refused");
        }
    }

    #[test]
    fn parses_and_bounds_input() {
        assert_eq!(parse_input(&json!({"t":"move","dx":5.4,"dy":-3})), Ok(Input::Move { dx: 5, dy: -3 }));
        assert_eq!(parse_input(&json!({"t":"move","dx":1e9,"dy":-1e9})), Ok(Input::Move { dx: 2000, dy: -2000 }));
        assert_eq!(parse_input(&json!({"t":"scroll","dy":99})), Ok(Input::Scroll { dx: 0, dy: 10 }));
        assert_eq!(parse_input(&json!({"t":"moveto","x":0.5,"y":1})), Ok(Input::MoveTo { x: 0.5, y: 1.0 }));
        assert!(parse_input(&json!({"t":"moveto","x":1.5,"y":0})).is_err());
        assert!(parse_input(&json!({"t":"moveto","x":0.5})).is_err());
        assert_eq!(parse_input(&json!({"t":"click","b":"right"})), Ok(Input::Click { button: Button::Right, double: false }));
        assert!(parse_input(&json!({"t":"click","b":"middle"})).is_err());
        assert_eq!(parse_input(&json!({"t":"key","k":"enter"})), Ok(Input::Key("enter")));
        assert!(parse_input(&json!({"t":"key","k":"ctrl+alt+delete"})).is_err());
        assert!(parse_input(&json!({"t":"key","k":"f4"})).is_err());
        assert_eq!(parse_input(&json!({"t":"text","s":"hi\u{7}!"})), Ok(Input::Text("hi!".into())));
        assert!(parse_input(&json!({"t":"text","s":""})).is_err());
        assert!(parse_input(&json!({"t":"text","s":"x".repeat(201)})).is_err());
        assert!(parse_input(&json!({"t":"run","cmd":"calc"})).is_err());
        assert!(parse_input(&json!({"t":"move","dx":"NaN"})).is_ok_and(|i| i == Input::Move { dx: 0, dy: 0 }));
    }

    #[test]
    fn input_only_from_the_watching_phone() {
        let a: IpAddr = "192.168.1.50".parse().unwrap();
        let b: IpAddr = "192.168.1.51".parse().unwrap();
        *SESSION.lock().unwrap() = Some(Session { ip: a.to_string(), last: Instant::now(), inputs: Default::default() });
        assert!(may_send_input(a).is_ok());
        assert!(may_send_input(b).is_err());
        for _ in 0..INPUT_MAX_PER_SEC {
            let _ = may_send_input(a);
        }
        assert!(may_send_input(a).is_err(), "rate limit");
        *SESSION.lock().unwrap() = None;
        assert!(may_send_input(a).is_err());
    }
}
