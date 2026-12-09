//! Apps: install apps from a curated winget catalogue and apply winget updates.
//! winget.exe is started directly with an argument list (no shell, no console window), only from
//! its fixed Windows location, and only with exact package IDs that passed `valid_id`.
//! Swiftlane never elevates by itself: "Retry as administrator" asks Windows (UAC) for one call.

use super::arg;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::AppHandle;

pub struct CatalogueApp {
    pub group: &'static str,
    pub name: &'static str,
    pub id: &'static str,
    /// Microsoft Store product (installs with `--source msstore`; the Store keeps it updated).
    pub store: bool,
}

const fn w(group: &'static str, name: &'static str, id: &'static str) -> CatalogueApp {
    CatalogueApp { group, name, id, store: false }
}
const fn ms(group: &'static str, name: &'static str, id: &'static str) -> CatalogueApp {
    CatalogueApp { group, name, id, store: true }
}

const BR: &str = "Browsers";
const CH: &str = "Chat & calls";
const MV: &str = "Music & video";
const PD: &str = "Photo & design";
const OF: &str = "Office, notes & cloud";
const SP: &str = "Security & privacy";
const UT: &str = "Utilities";
const SH: &str = "System & hardware";
const DV: &str = "Developer";
const GM: &str = "Gaming";

/// The catalogue (spec 2026-12-09). Every ID was checked with `winget show --id <ID> --exact`.
pub static CATALOGUE: &[CatalogueApp] = &[
    w(BR, "Firefox", "Mozilla.Firefox"),
    w(BR, "Firefox ESR", "Mozilla.Firefox.ESR"),
    w(BR, "Chrome", "Google.Chrome"),
    w(BR, "Edge", "Microsoft.Edge"),
    w(BR, "Brave", "Brave.Brave"),
    w(BR, "Zen Browser", "Zen-Team.Zen-Browser"),
    w(BR, "LibreWolf", "LibreWolf.LibreWolf"),
    w(BR, "Vivaldi", "Vivaldi.Vivaldi"),
    w(BR, "Opera", "Opera.Opera"),
    w(BR, "Waterfox", "Waterfox.Waterfox"),
    w(BR, "Floorp", "Ablaze.Floorp"),
    w(BR, "Tor Browser", "TorProject.TorBrowser"),
    w(BR, "Mullvad Browser", "MullvadVPN.MullvadBrowser"),
    w(BR, "Ungoogled Chromium", "eloston.ungoogled-chromium"),
    w(BR, "Thorium", "Alex313031.Thorium"),
    w(BR, "Arc", "TheBrowserCompany.Arc"),
    w(CH, "Discord", "Discord.Discord"),
    w(CH, "Vesktop", "Vencord.Vesktop"),
    w(CH, "Zoom", "Zoom.Zoom"),
    w(CH, "Teams", "Microsoft.Teams"),
    w(CH, "Webex", "Cisco.Webex"),
    w(CH, "Slack", "SlackTechnologies.Slack"),
    w(CH, "Telegram", "Telegram.TelegramDesktop"),
    w(CH, "Signal", "OpenWhisperSystems.Signal"),
    w(CH, "Element", "Element.Element"),
    w(CH, "Viber", "Rakuten.Viber"),
    w(CH, "Beeper", "Beeper.Beeper"),
    w(CH, "Thunderbird", "Mozilla.Thunderbird"),
    w(CH, "TeamSpeak", "TeamSpeakSystems.TeamSpeakClient"),
    w(CH, "Mumble", "Mumble.Mumble.Client"),
    ms(CH, "WhatsApp", "9NKSQGP7F2NH"),
    w(MV, "VLC", "VideoLAN.VLC"),
    w(MV, "MPC-HC", "clsid2.mpc-hc"),
    w(MV, "mpv", "shinchiro.mpv"),
    w(MV, "K-Lite Codec Pack", "CodecGuide.K-LiteCodecPack.Standard"),
    w(MV, "Spotify", "Spotify.Spotify"),
    w(MV, "TIDAL", "TIDALMusicAS.TIDAL"),
    w(MV, "Deezer", "Deezer.Deezer"),
    w(MV, "iTunes", "Apple.iTunes"),
    w(MV, "foobar2000", "PeterPawlowski.foobar2000"),
    w(MV, "AIMP", "AIMP.AIMP"),
    w(MV, "Plex", "Plex.Plex"),
    w(MV, "Jellyfin Media Player", "Jellyfin.JellyfinMediaPlayer"),
    w(MV, "Kodi", "XBMCFoundation.Kodi"),
    w(MV, "Stremio", "Stremio.Stremio"),
    w(MV, "OBS Studio", "OBSProject.OBSStudio"),
    w(MV, "HandBrake", "HandBrake.HandBrake"),
    w(MV, "MKVToolNix", "MoritzBunkus.MKVToolNix"),
    w(MV, "Audacity", "Audacity.Audacity"),
    ms(MV, "Apple Music", "9PFHDD62MXS1"),
    w(PD, "paint.net", "dotPDN.PaintDotNet"),
    w(PD, "GIMP", "GIMP.GIMP.3"),
    w(PD, "Krita", "KDE.Krita"),
    w(PD, "Inkscape", "Inkscape.Inkscape"),
    w(PD, "darktable", "darktable.darktable"),
    w(PD, "IrfanView", "IrfanSkiljan.IrfanView"),
    w(PD, "ImageGlass", "DuongDieuPhap.ImageGlass"),
    w(PD, "Upscayl", "Upscayl.Upscayl"),
    w(PD, "Blender", "BlenderFoundation.Blender"),
    w(PD, "Kdenlive", "KDE.Kdenlive"),
    w(PD, "Shotcut", "Meltytech.Shotcut"),
    w(PD, "ShareX", "ShareX.ShareX"),
    w(PD, "Greenshot", "Greenshot.Greenshot"),
    w(OF, "LibreOffice", "TheDocumentFoundation.LibreOffice"),
    w(OF, "ONLYOFFICE", "ONLYOFFICE.DesktopEditors"),
    w(OF, "WPS Office", "Kingsoft.WPSOffice"),
    w(OF, "Adobe Acrobat Reader", "Adobe.Acrobat.Reader.64-bit"),
    w(OF, "SumatraPDF", "SumatraPDF.SumatraPDF"),
    w(OF, "PDF24", "geeksoftwareGmbH.PDF24Creator"),
    w(OF, "PDF-XChange Editor", "TrackerSoftware.PDF-XChangeEditor"),
    w(OF, "Foxit PDF Reader", "Foxit.FoxitReader"),
    w(OF, "Okular", "KDE.Okular"),
    w(OF, "Xournal++", "Xournal++.Xournal++"),
    w(OF, "Notepad++", "Notepad++.Notepad++"),
    w(OF, "Obsidian", "Obsidian.Obsidian"),
    w(OF, "Notion", "Notion.Notion"),
    w(OF, "Joplin", "Joplin.Joplin"),
    w(OF, "Logseq", "Logseq.Logseq"),
    w(OF, "AppFlowy", "AppFlowy.AppFlowy"),
    w(OF, "Todoist", "Doist.Todoist"),
    w(OF, "Anki", "Anki.Anki"),
    w(OF, "Zotero", "DigitalScholar.Zotero"),
    w(OF, "calibre", "calibre.calibre"),
    w(OF, "Google Drive", "Google.GoogleDrive"),
    w(OF, "Dropbox", "Dropbox.Dropbox"),
    w(OF, "OneDrive", "Microsoft.OneDrive"),
    w(OF, "Proton Drive", "Proton.ProtonDrive"),
    w(SP, "Malwarebytes", "Malwarebytes.Malwarebytes"),
    w(SP, "AdwCleaner", "Malwarebytes.AdwCleaner"),
    w(SP, "Emsisoft Emergency Kit", "Emsisoft.EmergencyKit"),
    w(SP, "Bitwarden", "Bitwarden.Bitwarden"),
    w(SP, "KeePassXC", "KeePassXCTeam.KeePassXC"),
    w(SP, "1Password", "AgileBits.1Password"),
    w(SP, "Proton Pass", "Proton.ProtonPass"),
    w(SP, "Proton VPN", "Proton.ProtonVPN"),
    w(SP, "Mullvad VPN", "MullvadVPN.MullvadVPN"),
    w(SP, "NordVPN", "NordSecurity.NordVPN"),
    w(SP, "WireGuard", "WireGuard.WireGuard"),
    w(SP, "OpenVPN", "OpenVPNTechnologies.OpenVPN"),
    w(SP, "Tailscale", "Tailscale.Tailscale"),
    w(SP, "simplewall", "Henry++.simplewall"),
    w(UT, "7-Zip", "7zip.7zip"),
    w(UT, "NanaZip", "M2Team.NanaZip"),
    w(UT, "PeaZip", "Giorgiotani.Peazip"),
    w(UT, "WinRAR", "RARLab.WinRAR"),
    w(UT, "Everything", "voidtools.Everything"),
    w(UT, "PowerToys", "Microsoft.PowerToys"),
    w(UT, "Flow Launcher", "Flow-Launcher.Flow-Launcher"),
    w(UT, "QuickLook", "QL-Win.QuickLook"),
    w(UT, "AutoHotkey", "AutoHotkey.AutoHotkey"),
    w(UT, "Espanso", "Espanso.Espanso"),
    w(UT, "Ditto", "Ditto.Ditto"),
    w(UT, "EarTrumpet", "File-New-Project.EarTrumpet"),
    w(UT, "TeraCopy", "CodeSector.TeraCopy"),
    w(UT, "qBittorrent", "qBittorrent.qBittorrent"),
    w(UT, "LocalSend", "LocalSend.LocalSend"),
    w(UT, "AnyDesk", "AnyDesk.AnyDesk"),
    w(UT, "TeamViewer", "TeamViewer.TeamViewer"),
    w(SH, "CPU-Z", "CPUID.CPU-Z"),
    w(SH, "HWMonitor", "CPUID.HWMonitor"),
    w(SH, "HWiNFO", "REALiX.HWiNFO"),
    w(SH, "GPU-Z", "TechPowerUp.GPU-Z"),
    w(SH, "MSI Afterburner", "Guru3D.Afterburner"),
    w(SH, "CrystalDiskInfo", "CrystalDewWorld.CrystalDiskInfo"),
    w(SH, "CrystalDiskMark", "CrystalDewWorld.CrystalDiskMark"),
    w(SH, "Process Explorer", "Microsoft.Sysinternals.ProcessExplorer"),
    w(SH, "Autoruns", "Microsoft.Sysinternals.Autoruns"),
    w(SH, "Revo Uninstaller", "RevoUninstaller.RevoUninstaller"),
    w(SH, "Bulk Crap Uninstaller", "Klocman.BulkCrapUninstaller"),
    w(SH, "WinDirStat", "WinDirStat.WinDirStat"),
    w(SH, "WizTree", "AntibodySoftware.WizTree"),
    w(SH, "TreeSize Free", "JAMSoftware.TreeSize.Free"),
    w(SH, "Rufus", "Rufus.Rufus"),
    w(SH, "Ventoy", "Ventoy.Ventoy"),
    w(SH, "balenaEtcher", "Balena.Etcher"),
    w(SH, "Oracle VirtualBox", "Oracle.VirtualBox"),
    w(SH, "Windows Terminal", "Microsoft.WindowsTerminal"),
    w(DV, "Visual Studio Community 2026", "Microsoft.VisualStudio.Community"),
    w(DV, "Visual Studio Community 2022", "Microsoft.VisualStudio.2022.Community"),
    w(DV, "VS Code", "Microsoft.VisualStudioCode"),
    w(DV, "Cursor", "Anysphere.Cursor"),
    w(DV, "Zed", "ZedIndustries.Zed"),
    w(DV, "Sublime Text", "SublimeHQ.SublimeText.4"),
    w(DV, "Neovim", "Neovim.Neovim"),
    w(DV, "JetBrains Toolbox", "JetBrains.Toolbox"),
    w(DV, "IntelliJ IDEA Community", "JetBrains.IntelliJIDEA.Community"),
    w(DV, "Git", "Git.Git"),
    w(DV, "GitHub Desktop", "GitHub.GitHubDesktop"),
    w(DV, "GitHub CLI", "GitHub.cli"),
    w(DV, "PowerShell 7", "Microsoft.PowerShell"),
    w(DV, "WSL", "Microsoft.WSL"),
    w(DV, "Docker Desktop", "Docker.DockerDesktop"),
    w(DV, "Python 3.14", "Python.Python.3.14"),
    w(DV, "Python 3.13", "Python.Python.3.13"),
    w(DV, "Node.js LTS", "OpenJS.NodeJS.LTS"),
    w(DV, "Node.js", "OpenJS.NodeJS"),
    w(DV, "Rustup", "Rustlang.Rustup"),
    w(DV, "Go", "GoLang.Go"),
    w(DV, "Java 21 (Temurin)", "EclipseAdoptium.Temurin.21.JDK"),
    w(DV, ".NET SDK 10", "Microsoft.DotNet.SDK.10"),
    w(DV, ".NET SDK 9", "Microsoft.DotNet.SDK.9"),
    w(DV, "CMake", "Kitware.CMake"),
    w(DV, "Postman", "Postman.Postman"),
    w(DV, "WinSCP", "WinSCP.WinSCP"),
    w(DV, "PuTTY", "PuTTY.PuTTY"),
    w(DV, "Wireshark", "WiresharkFoundation.Wireshark"),
    w(GM, "Steam", "Valve.Steam"),
    w(GM, "Epic Games", "EpicGames.EpicGamesLauncher"),
    w(GM, "GOG Galaxy", "GOG.Galaxy"),
    w(GM, "Ubisoft Connect", "Ubisoft.Connect"),
    w(GM, "Rockstar Games Launcher", "RockstarGames.Launcher"),
    w(GM, "EA app", "ElectronicArts.EADesktop"),
    w(GM, "Battle.net", "Blizzard.BattleNet"),
    w(GM, "Amazon Games", "Amazon.Games"),
    w(GM, "Wargaming Game Center", "Wargaming.GameCenter"),
    w(GM, "itch.io", "ItchIo.Itch"),
    w(GM, "Playnite", "Playnite.Playnite"),
    w(GM, "Heroic", "HeroicGamesLauncher.HeroicGamesLauncher"),
    w(GM, "Minecraft Launcher", "Mojang.MinecraftLauncher"),
    w(GM, "Prism Launcher", "PrismLauncher.PrismLauncher"),
    w(GM, "CurseForge", "Overwolf.CurseForge"),
    w(GM, "Moonlight", "MoonlightGameStreamingProject.Moonlight"),
    w(GM, "Parsec", "Parsec.Parsec"),
    w(GM, "RetroArch", "Libretro.RetroArch"),
    w(GM, "PCSX2", "PCSX2Team.PCSX2"),
    w(GM, "DirectX runtime (older games)", "Microsoft.DirectX"),
];

/// App Installer's Store page, shown when winget is missing.
const APP_INSTALLER: &str = "9NBLGGH4NNS1";

fn catalogue_app(id: &str) -> Option<&'static CatalogueApp> {
    CATALOGUE.iter().find(|a| a.id == id)
}

/// A winget package ID: letters, digits and `._+-`, not starting with punctuation (so never a flag).
pub fn valid_id(id: &str) -> bool {
    let mut chars = id.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '+' | '-'))
        && !id.contains("..")
}

// ------------------------------------------------------------------ running winget

/// Runs winget with an argument list: (exit code, stdout). Faked in tests.
pub trait Winget: Send + Sync {
    fn run(&self, args: &[&str]) -> Result<(u32, String), String>;
}

struct RealWinget(PathBuf);

impl Winget for RealWinget {
    fn run(&self, args: &[&str]) -> Result<(u32, String), String> {
        // shortcut: no time limit, so an installer that ignores --silent keeps Apps busy until restart;
        // add a timeout only if users hit it (killing an installer mid-run can leave a broken install).
        let out = super::command(&self.0).args(args).output().map_err(|e| e.to_string())?;
        Ok((out.status.code().unwrap_or(-1) as u32, String::from_utf8_lossy(&out.stdout).into_owned()))
    }
}

/// winget's fixed location (the App Installer alias), never PATH or the current folder.
fn winget_path() -> Option<PathBuf> {
    let p = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(r"Microsoft\WindowsApps\winget.exe");
    // The alias is a special reparse point that `exists()` can't follow, so ask for its own metadata,
    // and accept only a reparse point there (not a plain .exe someone dropped in its place).
    let md = std::fs::symlink_metadata(&p).ok()?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if md.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0 {
            return None;
        }
    }
    let _ = md;
    Some(p)
}

fn real_winget() -> Option<RealWinget> {
    let w = RealWinget(winget_path()?);
    matches!(w.run(&["--version"]), Ok((0, _))).then_some(w)
}

const LIST_ARGS: [&str; 5] = ["--source", "winget", "--accept-source-agreements", "--disable-interactivity", "--nowarn"];

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Install,
    Update,
}

fn kind_of(s: &str) -> Option<Kind> {
    match s {
        "install" => Some(Kind::Install),
        "update" => Some(Kind::Update),
        _ => None,
    }
}

/// The exact winget arguments for installing or updating one package.
pub fn action_args(kind: Kind, id: &str) -> Vec<String> {
    let verb = if kind == Kind::Install { "install" } else { "upgrade" };
    let source = if catalogue_app(id).is_some_and(|a| a.store) { "msstore" } else { "winget" };
    [verb, "--id", id, "--exact", "--source", source, "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]
        .iter()
        .map(|s| s.to_string())
        .collect()
}

/// What a winget exit code means for the row.
pub fn exit_state(code: u32) -> &'static str {
    match code {
        0 => "done",
        0x8A15002B | 0x8A15010D => "up_to_date", // no applicable update / already installed
        0x8A150109 | 0x8A15010B | 3010 | 1641 => "done_restart",
        0x800704C7 | 0x8A15010C | 1602 => "cancelled",
        // Needs admin; 0x8A150006 is "installer failed", most often a silent machine-wide
        // installer that can't ask for admin rights from a normal process.
        0x8A150019 | 0x8A150006 | 1603 => "needs_admin",
        _ => "failed",
    }
}

// ------------------------------------------------------------------ reading winget's tables

/// The last `\r` segment of a line (drops spinners) without ANSI colour codes.
fn clean_line(line: &str) -> String {
    let last = line.rsplit('\r').next().unwrap_or("");
    let mut out = String::with_capacity(last.len());
    let mut chars = last.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Rows of a winget table, cut at the column starts of the heading line above the dashes line.
/// Works in any Windows language and slices by character, not byte.
/// shortcut: assumes each heading is one word (true in winget's locales seen); upgrade if a
/// locale ever uses a multi-word heading.
pub fn parse_table(text: &str) -> Vec<Vec<String>> {
    let lines: Vec<String> = text.lines().map(clean_line).collect();
    let Some(dash) = lines.iter().position(|l| {
        let t = l.trim();
        t.len() >= 3 && t.chars().all(|c| c == '-')
    }) else {
        return vec![];
    };
    if dash == 0 {
        return vec![];
    }
    let mut starts = vec![];
    let mut prev_space = true;
    for (i, c) in lines[dash - 1].chars().enumerate() {
        if c != ' ' && prev_space {
            starts.push(i);
        }
        prev_space = c == ' ';
    }
    if starts.len() < 2 {
        return vec![];
    }
    let mut rows = vec![];
    for line in &lines[dash + 1..] {
        let ch: Vec<char> = line.chars().collect();
        // A blank line, or a line too short to reach the Id column (the "N upgrades available."
        // summary), ends the table. Rows may leave the last columns blank (up-to-date apps in "list").
        if line.trim().is_empty() || ch.len() <= starts[1] {
            break;
        }
        let id_end = starts.get(2).copied().unwrap_or(ch.len()).min(ch.len());
        // Prose in the Id column is a footer sentence, not a package: the table is over.
        if ch[starts[1]..id_end].iter().collect::<String>().trim().contains(' ') {
            break;
        }
        let row = starts
            .iter()
            .enumerate()
            .map(|(k, &s)| {
                let e = starts.get(k + 1).copied().unwrap_or(ch.len()).min(ch.len());
                ch[s.min(e)..e].iter().collect::<String>().trim().to_string()
            })
            .collect();
        rows.push(row);
    }
    rows
}

#[derive(Debug, PartialEq, Clone)]
pub struct Update {
    pub id: String,
    pub name: String,
    pub version: String,
    pub available: String,
}

/// The update list from `winget upgrade`. An ID clipped with "…" is completed from `full_ids`
/// (called at most once, from `winget export`); a clipped ID with no single match is dropped.
pub fn parse_updates(text: &str, full_ids: &mut dyn FnMut() -> Vec<String>) -> Vec<Update> {
    let mut known: Option<Vec<String>> = None;
    let mut out = vec![];
    for row in parse_table(text) {
        if row.len() < 4 {
            continue;
        }
        let mut id = row[1].clone();
        if let Some(prefix) = id.strip_suffix('…') {
            let all = known.get_or_insert_with(&mut *full_ids);
            let matches: Vec<&String> = all.iter().filter(|f| f.starts_with(prefix)).collect();
            match matches.as_slice() {
                [one] => id = (*one).clone(),
                _ => continue,
            }
        }
        let has_digit = |s: &str| s.chars().any(|c| c.is_ascii_digit());
        if !valid_id(&id) || !has_digit(&row[2]) || !has_digit(&row[3]) {
            continue;
        }
        out.push(Update { id, name: row[0].clone(), version: row[2].clone(), available: row[3].clone() });
    }
    out
}

/// Full package IDs from `winget export` (only used when a table clipped an ID).
fn exported_ids(w: &dyn Winget) -> Vec<String> {
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = N.fetch_add(1, Ordering::SeqCst);
    let file = std::env::temp_dir().join(format!("swiftlane-winget-export-{}-{n}.json", std::process::id()));
    let _ = std::fs::remove_file(&file); // never read a stale file if export fails
    let path = file.to_string_lossy().into_owned();
    let _ = w.run(&["export", "-o", &path, "--source", "winget", "--accept-source-agreements", "--disable-interactivity", "--nowarn"]);
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let _ = std::fs::remove_file(&file);
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let mut ids = vec![];
    for source in v["Sources"].as_array().into_iter().flatten() {
        for p in source["Packages"].as_array().into_iter().flatten() {
            if let Some(id) = p["PackageIdentifier"].as_str() {
                ids.push(id.to_string());
            }
        }
    }
    ids
}

// ------------------------------------------------------------------ the queue

static BUSY: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);
/// IDs from the last update list: the only IDs `update` accepts.
static LAST_UPDATES: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Holds the one queue slot; dropping it (even on a panic) frees the slot.
struct Busy;

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst);
    }
}

/// Takes the one queue slot; None if a queue or admin retry is already running.
fn claim_busy() -> Option<Busy> {
    BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_ok().then_some(Busy)
}

/// An admin retry that still fails is final: never offer the same retry again.
fn after_admin(state: &'static str) -> &'static str {
    if state == "needs_admin" { "failed" } else { state }
}

/// The catalogue ID behind a table ID clipped with "…", if exactly one matches.
fn unclip_catalogue(id: &str) -> Option<&'static str> {
    let prefix = id.strip_suffix('…')?;
    let mut hits = CATALOGUE.iter().filter(|a| a.id.starts_with(prefix));
    match (hits.next(), hits.next()) {
        (Some(a), None) => Some(a.id),
        _ => None,
    }
}

/// Refuses anything that isn't a well-formed ID from the catalogue (install) or the last update list.
pub fn check_ids(kind: Kind, ids: &[String]) -> Result<(), String> {
    if ids.is_empty() {
        return Err("Pick at least one app.".into());
    }
    let updates = LAST_UPDATES.lock().unwrap();
    for id in ids {
        let known = match kind {
            Kind::Install => catalogue_app(id).is_some(),
            Kind::Update => updates.contains(id),
        };
        if !valid_id(id) || !known {
            return Err("That app isn't on the list.".into());
        }
    }
    Ok(())
}

fn progress(id: &str, state: &str, code: Option<u32>) -> Value {
    json!({
        "id": id,
        "state": state,
        "code": code.map(|c| format!("0x{c:08X}")),
        "store": catalogue_app(id).is_some_and(|a| a.store),
    })
}

/// Installs or updates `ids` one after another, reporting each step; stops after the current app
/// once `stop` is set.
pub fn run_queue(w: &dyn Winget, kind: Kind, ids: &[String], stop: &AtomicBool, emit: &mut dyn FnMut(&str, Value)) {
    for id in ids {
        emit("apps_progress", progress(id, "waiting", None));
    }
    let mut stopped = false;
    for id in ids {
        if stop.load(Ordering::SeqCst) {
            stopped = true;
            break;
        }
        emit("apps_progress", progress(id, "running", None));
        let args = action_args(kind, id);
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let (state, code) = match w.run(&refs) {
            Ok((code, _)) => (exit_state(code), Some(code)),
            Err(_) => ("failed", None),
        };
        emit("apps_progress", progress(id, state, code));
    }
    emit("apps_done", json!({ "stopped": stopped }));
}

/// Runs winget once as administrator (Windows asks) and waits: Ok(exit code), Err("cancelled"|"failed").
#[cfg(windows)]
fn run_elevated_wait(exe: &Path, params: &str) -> Result<u32, &'static str> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    let wide = |s: &std::ffi::OsStr| s.encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let verb = wide("runas".as_ref());
    let file = wide(exe.as_os_str());
    let args = wide(params.as_ref());
    unsafe {
        let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = args.as_ptr();
        info.nShow = 0; // SW_HIDE
        if ShellExecuteExW(&mut info) == 0 {
            return Err(if GetLastError() == ERROR_CANCELLED { "cancelled" } else { "failed" });
        }
        if info.hProcess.is_null() {
            return Err("failed");
        }
        WaitForSingleObject(info.hProcess, INFINITE); // same no-time-limit shortcut as RealWinget::run
        let mut code = 1u32;
        GetExitCodeProcess(info.hProcess, &mut code);
        CloseHandle(info.hProcess);
        Ok(code)
    }
}

#[cfg(not(windows))]
fn run_elevated_wait(_exe: &Path, _params: &str) -> Result<u32, &'static str> {
    Err("failed")
}

/// True on Windows on Arm (the real OS, even when Swiftlane itself runs as x64).
fn is_arm() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, IsWow64Process2};
        let (mut process, mut native) = (0u16, 0u16);
        IsWow64Process2(GetCurrentProcess(), &mut process, &mut native) != 0 && native == 0xAA64
    }
    #[cfg(not(windows))]
    false
}

/// Opens a Store page, only for App Installer and the catalogue's Store apps.
fn open_store(id: &str) -> bool {
    if id != APP_INSTALLER && !catalogue_app(id).is_some_and(|a| a.store) {
        return false;
    }
    #[cfg(windows)]
    {
        let url: Vec<u16> = format!("ms-windows-store://pdp/?productid={id}").encode_utf16().chain(std::iter::once(0)).collect();
        let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
        let r = unsafe {
            windows_sys::Win32::UI::Shell::ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), url.as_ptr(), std::ptr::null(), std::ptr::null(), 1)
        };
        r as usize > 32
    }
    #[cfg(not(windows))]
    false
}

// ------------------------------------------------------------------ page calls

const NO_WINGET: &str = "winget (App Installer) isn't installed.";

fn info() -> Value {
    let mut groups: Vec<Value> = vec![];
    for a in CATALOGUE {
        let app = if a.store { json!({ "id": a.id, "name": a.name, "store": true }) } else { json!({ "id": a.id, "name": a.name }) };
        match groups.iter_mut().find(|g| g["name"] == a.group) {
            Some(g) => g["apps"].as_array_mut().unwrap().push(app),
            None => groups.push(json!({ "name": a.group, "apps": [app] })),
        }
    }
    json!({ "winget": real_winget().is_some(), "arm": is_arm(), "groups": groups })
}

/// Catalogue IDs found in a `winget list` table (clipped IDs matched by their unique prefix).
fn installed_ids(text: &str) -> Vec<&'static str> {
    let found: Vec<&'static str> = parse_table(text)
        .iter()
        .filter_map(|r| r.get(1))
        .filter_map(|id| unclip_catalogue(id).or_else(|| catalogue_app(id).map(|a| a.id)))
        .collect();
    CATALOGUE.iter().map(|a| a.id).filter(|id| found.contains(id)).collect()
}

fn installed() -> Value {
    let Some(w) = real_winget() else { return json!({ "error": NO_WINGET }) };
    let mut args = vec!["list"];
    args.extend(LIST_ARGS);
    match w.run(&args) {
        Ok((_, text)) => {
            json!({ "ids": installed_ids(&text) })
        }
        Err(_) => json!({ "error": "Couldn't read the list of installed apps." }),
    }
}

fn updates() -> Value {
    let Some(w) = real_winget() else { return json!({ "error": NO_WINGET }) };
    let mut args = vec!["upgrade"];
    args.extend(LIST_ARGS);
    let Ok((_, text)) = w.run(&args) else { return json!({ "error": "Couldn't read the update list." }) };
    let items = parse_updates(&text, &mut || exported_ids(&w));
    *LAST_UPDATES.lock().unwrap() = items.iter().map(|u| u.id.clone()).collect();
    let items: Vec<Value> =
        items.iter().map(|u| json!({ "id": u.id, "name": u.name, "version": u.version, "available": u.available })).collect();
    json!({ "items": items })
}

fn ids_arg(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect()
}

fn start(app: &AppHandle, kind: Option<Kind>, ids: Vec<String>) -> Value {
    let Some(kind) = kind else { return json!({ "error": "Unknown action." }) };
    if let Err(e) = check_ids(kind, &ids) {
        return json!({ "error": e });
    }
    let Some(w) = real_winget() else { return json!({ "error": NO_WINGET }) };
    let Some(busy) = claim_busy() else {
        return json!({ "error": "Apps are already being installed. Wait until that finishes." });
    };
    STOP.store(false, Ordering::SeqCst);
    let app = app.clone();
    std::thread::spawn(move || {
        let _busy = busy;
        run_queue(&w, kind, &ids, &STOP, &mut |event, data| crate::api::push(&app, event, data));
    });
    json!({ "ok": true })
}

fn retry_admin(app: &AppHandle, kind: Option<Kind>, id: String) -> Value {
    let Some(kind) = kind else { return json!({ "error": "Unknown action." }) };
    if let Err(e) = check_ids(kind, std::slice::from_ref(&id)) {
        return json!({ "error": e });
    }
    let Some(w) = real_winget() else { return json!({ "error": NO_WINGET }) };
    let Some(busy) = claim_busy() else {
        return json!({ "error": "Apps are already being installed. Wait until that finishes." });
    };
    let app = app.clone();
    std::thread::spawn(move || {
        let _busy = busy;
        crate::api::push(&app, "apps_progress", progress(&id, "running", None));
        // IDs passed valid_id (no spaces, quotes or flags), so joining with spaces is exact.
        let params = action_args(kind, &id).join(" ");
        let p = match run_elevated_wait(&w.0, &params) {
            Ok(code) => progress(&id, after_admin(exit_state(code)), Some(code)),
            Err(state) => progress(&id, state, None),
        };
        crate::api::push(&app, "apps_progress", p);
    });
    json!({ "ok": true })
}

pub fn dispatch(app: &AppHandle, method: &str, args: &[Value]) -> Option<Value> {
    match method {
        "apps_info" => Some(info()),
        "apps_installed" => Some(installed()),
        "apps_updates" => Some(updates()),
        "apps_run" => Some(start(app, kind_of(arg(args, 0).as_str().unwrap_or("")), ids_arg(arg(args, 1)))),
        "apps_stop" => {
            STOP.store(true, Ordering::SeqCst);
            Some(json!({ "ok": true }))
        }
        "apps_retry_admin" => Some(retry_admin(
            app,
            kind_of(arg(args, 0).as_str().unwrap_or("")),
            arg(args, 1).as_str().unwrap_or("").to_string(),
        )),
        "apps_open_store" => Some(if open_store(arg(args, 0).as_str().unwrap_or("")) {
            json!({ "ok": true })
        } else {
            json!({ "error": "Couldn't open the Microsoft Store." })
        }),
        _ => None,
    }
}

// ------------------------------------------------------------------ Unit tests

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    const SAMPLE: &str = "\
Name                                                         Id                                        Version                   Available
----------------------------------------------------------------------------------------------------------------------------------------------------------
7-Zip 24.06 (x64)                                            7zip.7zip                                 24.06                     26.06
";

    fn no_export() -> Vec<String> {
        panic!("export should not be needed")
    }

    #[test]
    fn parse_updates_reads_rows_by_header_positions() {
        let u = parse_updates(SAMPLE, &mut no_export);
        assert_eq!(
            u,
            vec![Update { id: "7zip.7zip".into(), name: "7-Zip 24.06 (x64)".into(), version: "24.06".into(), available: "26.06".into() }]
        );
    }

    #[test]
    fn parse_updates_handles_localized_headers_and_source_column() {
        let text = "\
Name               ID                 Version  Verfügbar  Quelle
-----------------------------------------------------------------
Mürz™ Paket Grün   Muerz.Paket        1.0      1.2        winget
";
        let u = parse_updates(text, &mut no_export);
        assert_eq!(u.len(), 1);
        assert_eq!(u[0].id, "Muerz.Paket");
        assert_eq!(u[0].name, "Mürz™ Paket Grün");
        assert_eq!(u[0].available, "1.2");
    }

    #[test]
    fn parse_updates_skips_spinner_ansi_unknown_and_footer() {
        let text = "  -  \r  \\  \r\x1b[0mName       Id            Version          Available\n\
-------------------------------------------------------\n\
\x1b[32mGood App\x1b[0m   Good.App      1.0              2.0\n\
Unity Hub  Unity.UnityHub < 3.21.0.65535  3.22.0\n\
Mystery    Mystery.App   Unknown          4.0\n\
59 upgrades available.\n\
\n\
Name   Id     Version\n\
---------------------\n\
Pinned Pin.It 1.0\n";
        let u = parse_updates(text, &mut no_export);
        let ids: Vec<&str> = u.iter().map(|x| x.id.as_str()).collect();
        assert_eq!(ids, vec!["Good.App", "Unity.UnityHub"]);
        assert_eq!(u[1].version, "< 3.21.0.65535");
    }

    #[test]
    fn parse_table_keeps_rows_with_blank_last_columns() {
        let text = "\
Name                      Id                   Version    Available
-------------------------------------------------------------------
Adobe Acrobat (64-bit)    Adobe.Reader         1.0        2.0
Audacity 3.7.5            Audacity.Audacity    3.7.5
Bitwarden                 Bitwarden.Bitwarden  2026.10.0
2 upgrades available.
";
        let ids: Vec<String> = parse_table(text).into_iter().map(|r| r[1].clone()).collect();
        assert_eq!(ids, ["Adobe.Reader", "Audacity.Audacity", "Bitwarden.Bitwarden"]);
    }

    #[test]
    fn parse_updates_on_garbage_is_empty() {
        assert!(parse_updates("", &mut no_export).is_empty());
        assert!(parse_updates("No installed package found matching input criteria.", &mut no_export).is_empty());
        assert!(parse_updates("Name  Id  Version  Available\nFoo  Foo.Bar  1  2\n", &mut no_export).is_empty());
    }

    #[test]
    fn parse_updates_completes_clipped_ids_once() {
        let text = "\
Name      Id                Version  Available
----------------------------------------------
Long One  Some.VeryLongI…   1.0      2.0
Twin      Twin.Pk…          1.0      2.0
";
        let mut calls = 0;
        let u = parse_updates(text, &mut || {
            calls += 1;
            vec!["Some.VeryLongId.Thing".into(), "Twin.PkgA".into(), "Twin.PkgB".into()]
        });
        assert_eq!(calls, 1);
        assert_eq!(u.len(), 1, "ambiguous clipped ID is dropped");
        assert_eq!(u[0].id, "Some.VeryLongId.Thing");
    }

    #[test]
    fn valid_id_rules() {
        for ok in ["7zip.7zip", "Notepad++.Notepad++", "Zen-Team.Zen-Browser", "9NKSQGP7F2NH"] {
            assert!(valid_id(ok), "{ok}");
        }
        for bad in ["", "a b", "x&calc", "-flag", "..\\x", "a..b", "\"q\""] {
            assert!(!valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn catalogue_ids_are_valid_and_unique() {
        let mut seen = HashSet::new();
        for a in CATALOGUE {
            assert!(valid_id(a.id), "{}", a.id);
            assert!(seen.insert(a.id), "duplicate {}", a.id);
        }
        assert!(CATALOGUE.len() >= 150);
        assert!(!CATALOGUE.iter().any(|a| a.id == "Opera.OperaGX"), "owner removed Opera GX");
    }

    #[test]
    fn exit_state_map() {
        assert_eq!(exit_state(0), "done");
        assert_eq!(exit_state(0x8A15002B), "up_to_date");
        assert_eq!(exit_state(0x8A150109), "done_restart");
        assert_eq!(exit_state(3010), "done_restart");
        assert_eq!(exit_state(0x800704C7), "cancelled");
        assert_eq!(exit_state(0x8A150019), "needs_admin");
        assert_eq!(exit_state(1603), "needs_admin");
        assert_eq!(exit_state(0x8A150056), "failed");
        assert_eq!(exit_state(5), "failed");
    }

    struct Fake {
        codes: Mutex<Vec<u32>>,
        seen: Mutex<Vec<Vec<String>>>,
        stop_after_first: Option<&'static AtomicBool>,
    }

    impl Winget for Fake {
        fn run(&self, args: &[&str]) -> Result<(u32, String), String> {
            self.seen.lock().unwrap().push(args.iter().map(|s| s.to_string()).collect());
            if let Some(stop) = self.stop_after_first {
                stop.store(true, Ordering::SeqCst);
            }
            Ok((self.codes.lock().unwrap().remove(0), String::new()))
        }
    }

    fn fake(codes: Vec<u32>, stop: Option<&'static AtomicBool>) -> Fake {
        Fake { codes: Mutex::new(codes), seen: Mutex::new(vec![]), stop_after_first: stop }
    }

    fn run(w: &Fake, kind: Kind, ids: &[&str], stop: &AtomicBool) -> Vec<(String, Value)> {
        let ids: Vec<String> = ids.iter().map(|s| s.to_string()).collect();
        let mut events = vec![];
        run_queue(w, kind, &ids, stop, &mut |e, v| events.push((e.to_string(), v)));
        events
    }

    #[test]
    fn queue_runs_in_order_and_reports_each_app() {
        let w = fake(vec![0, 0x8A150019], None);
        let ev = run(&w, Kind::Install, &["7zip.7zip", "9NKSQGP7F2NH"], &AtomicBool::new(false));
        let states: Vec<String> = ev.iter().map(|(e, v)| format!("{e}:{}", v["state"].as_str().unwrap_or(""))).collect();
        assert_eq!(
            states,
            [
                "apps_progress:waiting",
                "apps_progress:waiting",
                "apps_progress:running",
                "apps_progress:done",
                "apps_progress:running",
                "apps_progress:needs_admin",
                "apps_done:"
            ]
        );
        assert_eq!(ev[5].1["code"], "0x8A150019");
        assert_eq!(ev[5].1["store"], true);
        assert_eq!(ev[6].1["stopped"], false);
        let seen = w.seen.lock().unwrap();
        assert_eq!(
            seen[0],
            [
                "install",
                "--id",
                "7zip.7zip",
                "--exact",
                "--source",
                "winget",
                "--silent",
                "--accept-package-agreements",
                "--accept-source-agreements",
                "--disable-interactivity"
            ]
        );
        assert_eq!(seen[1][5], "msstore", "Store apps install from the Store source");
    }

    #[test]
    fn queue_stop_after_current() {
        static STOP_FLAG: AtomicBool = AtomicBool::new(false);
        let w = fake(vec![0, 0], Some(&STOP_FLAG));
        let ev = run(&w, Kind::Update, &["7zip.7zip", "Git.Git"], &STOP_FLAG);
        assert_eq!(w.seen.lock().unwrap().len(), 1, "second app never runs");
        assert_eq!(w.seen.lock().unwrap()[0][0], "upgrade");
        assert_eq!(ev.last().unwrap().0, "apps_done");
        assert_eq!(ev.last().unwrap().1["stopped"], true);
    }

    #[test]
    fn refuses_bad_ids_before_running() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert!(check_ids(Kind::Install, &s(&["x&calc"])).is_err());
        assert!(check_ids(Kind::Install, &s(&["Not.In.Catalogue"])).is_err());
        assert!(check_ids(Kind::Install, &[]).is_err());
        assert!(check_ids(Kind::Install, &s(&["7zip.7zip", "Valve.Steam"])).is_ok());
        assert!(check_ids(Kind::Update, &s(&["Foo.Bar"])).is_err());
        LAST_UPDATES.lock().unwrap().push("Foo.Bar".into());
        assert!(check_ids(Kind::Update, &s(&["Foo.Bar"])).is_ok());
        LAST_UPDATES.lock().unwrap().clear();
    }

    #[test]
    fn second_queue_is_refused_and_slot_frees_on_drop() {
        let first = claim_busy();
        assert!(first.is_some());
        assert!(claim_busy().is_none());
        drop(first);
        assert!(claim_busy().is_some(), "dropping the guard (also on a panic) frees the slot");
    }

    #[test]
    fn admin_retry_never_loops() {
        assert_eq!(after_admin(exit_state(1603)), "failed");
        assert_eq!(after_admin(exit_state(0)), "done");
    }

    #[test]
    fn installed_ids_match_clipped_catalogue_ids_and_stop_at_footer() {
        let text = "\
Name                      Id                          Version    Available
--------------------------------------------------------------------------
7-Zip 24.06 (x64)         7zip.7zip                   24.06      26.06
Moonlight                 MoonlightGameStreamingPro…  6.1.0
Visual Studio             Microsoft.VisualStudio.…    17.0
Some App                  Some.Other.App              1.0
2 packages have version numbers that cannot be determined. Use --include-unknown to see all.
Ghost                     Valve.Steam                 1.0
";
        assert_eq!(installed_ids(text), ["7zip.7zip", "MoonlightGameStreamingProject.Moonlight"]);
    }

    #[test]
    fn store_page_only_for_allowed_ids() {
        assert!(!open_store("Mozilla.Firefox"));
        assert!(!open_store("9XXXXXXXXXXX"));
    }
}
