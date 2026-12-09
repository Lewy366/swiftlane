# Apps tool: install, update, tweak (design)

Date: 2026-12-09. Status: draft for the owner's approval.

## Why

The owner wants what Chris Titus Tech's WinUtil does: tick apps from a curated list and install them in one go, plus a few Windows options. On top of that, they want to see and apply updates for installed apps. All of it lives in one calm Swiftlane page.

## Goals

- **Install.** A curated list of about 40 apps in groups. Tick some, press Install, and they install one after another.
- **Updates.** List every app winget can update, tick the ones you want (or press "Select all"), and press Update.
- **Tweaks.** A small set of Windows options. Each is an on/off switch, and turning it off puts back exactly what was there before.

## Non-goals (not built)

- Starter bundles or presets.
- Uninstalling apps, an "Installed" browser, ignoring or holding updates, and scheduled or automatic updates.
- Tracking and ads switches. These belong to the upcoming Privacy check.
- Microsoft Store (msstore) apps, except the two catalogue entries the owner chose (WhatsApp and Apple Music; see the Catalogue section). Everything else uses only the official `winget` source.
- Installing winget itself.

## Anti-goals (would be a failure even if it works)

- Anything installs without the user pressing Install or Update on a visible list.
- A tweak weakens Defender, Windows Update, UAC, the firewall or SmartScreen.
- Swiftlane downloads an installer itself, takes a URL from the web, or always runs as admin.
- An Undo that guesses a "default" instead of restoring the user's own previous value.

## Constraints

- **Security first.** winget is started directly with an argument list, never through a shell string, and with no console window. Every install uses `--id <ID> --exact --source winget`, and winget checks each installer's hash.
- **Swiftlane stays non-admin.** Installers that need admin rights bring up Windows' own UAC prompt for each app. If the user says No, that app is marked "Cancelled" and the next one starts.
  - **Silent machine-wide installers can't prompt (Gemini's review).** These are mostly `.msi` installers, which fail with `0x8A150019` or `1603` instead of asking. That row then shows **Retry as administrator**. Pressing it runs only that one `winget` command elevated, and Windows shows its UAC prompt. Its arguments are the same fixed list, and the ID has already been checked against `^[A-Za-z0-9][A-Za-z0-9._+-]*$`. Swiftlane never elevates by itself and never retries an app that refuses elevation (`0x8A150056`).
- **The catalogue is fixed in the app.** It changes only with a Swiftlane release, so nothing from outside can add an app.
- **Windows on Arm.** No `--architecture` flag is passed. winget picks the Arm build when there is one and falls back to x64 otherwise, while forcing Arm would fail for x64-only apps. On an Arm PC, which is detected from the real OS with `IsWow64Process2`, the Install tab shows one line: "On this Arm PC, apps without an Arm version run in x64 emulation." There are no per-app tags, because winget's tables don't show the architecture and fetching it for each app would cost 40 extra calls (my call).
- **Calm design.** `.page-head` + `.page-actions`, tokens from `app.css`, Fluent icons, and element IDs that pass `check_ui.mjs`.
- **UI text** in English, German, Polish and Italian. A README entry, written for users only.
- **Tests** fake the winget runner, never install anything, and never write outside a fresh temp folder.

## Approaches

1. **Run winget's command line (chosen).** Start `winget.exe` with an argument list. Read its table by column positions taken from the dashes line, so it works in any Windows language. It's small, needs no new libraries, and the runner can be faked in tests. Risk: if Microsoft changes the table layout, the list won't read. The page then says "Couldn't read the update list" rather than guessing, and the tests built on recorded output catch the change.
2. **winget's COM programming interface (what UniGetUI uses).** This gives structured data and live progress. Swiftlane would need generated bindings for a Windows part it doesn't use today, the interface is less reliable for apps not installed through the Store, and it's much more code. Rejected.
3. **Microsoft's WinGet PowerShell module.** It needs a module downloaded from the internet and trusted. Rejected.

## Design research: what was taken

- **WinUtil:** the Install and Tweaks split, groups of tickable apps, and one Install button for the whole selection. Its tweak undo resets settings to Windows' defaults. We do better: we restore the user's own previous value.
- **UniGetUI:** the Updates list with a count, per-app ticks, and update-selected. We left out its ignore and skip-version features, which nobody asked for.
- **Microsoft Fluent guidance:** use a *toggle switch* for a setting that takes effect right away (tweaks), and *checkboxes* for picking items before a commit button (apps). Toggle labels say what is on, not what the toggle does.

## The page

The tool is named **Apps** and sits in the "PC & security" group, next to Startup check. Its icon is the Fluent `apps` glyph. Three tabs reuse the Storage & Cleanup tab bar.

```
Apps                                         [ Search apps…        ]
Install, update and tune your PC.
[ Install ]  [ Updates (5) ]  [ Tweaks ]

Install tab
  Browsers
   [ ] Firefox          Mozilla                       Installed
   [ ] Brave            Brave Software
  Chat & calls …
                                    Will install 3 apps   [ Install ]

Updates tab
  [Select all]                                   [ Check again ]
   [ ] 7-Zip            24.06 → 26.06
   [ ] Audacity         3.7.5 → 4.0.2
                                     Will update 2 apps   [ Update ]

Tweaks tab
  Show file extensions                     [on/off]
    Shows ".pdf", ".exe" after file names.
  Classic right-click menu                 [on/off]
    Restart File Explorer to see it.  [Restart Explorer]
```

- **Install and Update run one app at a time.** Each row shows Waiting, Installing…, Done, Done (restart needed), Needs admin (with Retry as administrator), Cancelled or Failed (with a short reason). A **Stop** button stops after the current app. Install runs `winget install --id <ID> --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`. Upgrade runs `winget upgrade` with the same flags.
- **Exit codes**, read as `u32`:

  | Code | Row shows |
  |---|---|
  | `0` | Done |
  | `0x8A15002B` (no applicable update) | Done (already up to date) |
  | `0x8A150109`, `3010` | Done (restart needed) |
  | `0x800704C7` (user said No) | Cancelled |
  | `0x8A150019`, `1603` | Needs admin |
  | anything else | Failed, with the code |
- **"Installed" tag.** The Install tab marks catalogue apps that are already installed, using `winget list --source winget --accept-source-agreements --disable-interactivity`. Their checkboxes stay enabled, because winget then upgrades them.
- **The Updates tab** reads `winget upgrade --source winget --accept-source-agreements --disable-interactivity`. The tab title shows the count. Nothing is ticked at first, and "Select all" only ticks boxes.
- **Reading winget's tables (Gemini's review).**
  - Column starts come from the *header* line: two or more spaces separate the headings. The dashes line marks where the table starts.
  - Slicing is by character, not byte, so names like "Mürz™" still line up.
  - ANSI colour codes are stripped, and only the last `\r` part of each line is kept, which drops the progress spinners.
  - Reading stops at the first blank line, so winget's second "explicit targeting" table is ignored.
  - Rows whose installed version contains no digit, such as "Unknown" in any language, are skipped. A version like `< 3.21` is a real upgrade and is kept (Gemini found one on live output). Reading also stops at the summary line, which can follow the last row with no blank line in between.
  - When a piped table clips an ID with `…`, the full ID is found once with `winget export … -o <temp file>`, matching by prefix. If more than one ID matches, the row is dropped.
- **Search** filters the current tab's rows by name.
- **Without winget** (`winget --version` fails or is missing), all three tabs show a short note and an **Open App Installer in the Store** button (`ms-windows-store://pdp/?productid=9NBLGGH4NNS1`). Tweaks still work.
- **Package agreements.** A small line under the Install button reads: "Installing accepts each app's licence terms."

## Catalogue (owner's additions of 2026-12-09 included; to be tailored later)

Every ID below was checked with `winget show --id <ID> --exact --source winget` on 2026-12-09. IDs are case-sensitive with `--exact`. 150 apps in 10 groups.

| Group | Apps (winget ID) |
|---|---|
| Browsers (16) | Firefox `Mozilla.Firefox`, Firefox ESR `Mozilla.Firefox.ESR`, Chrome `Google.Chrome`, Edge `Microsoft.Edge`, Brave `Brave.Brave`, Zen Browser `Zen-Team.Zen-Browser`, LibreWolf `LibreWolf.LibreWolf`, Vivaldi `Vivaldi.Vivaldi`, Opera `Opera.Opera`, Waterfox `Waterfox.Waterfox`, Floorp `Ablaze.Floorp`, Tor Browser `TorProject.TorBrowser`, Mullvad Browser `MullvadVPN.MullvadBrowser`, Ungoogled Chromium `eloston.ungoogled-chromium`, Thorium `Alex313031.Thorium`, Arc `TheBrowserCompany.Arc` |
| Chat & calls (15) | Discord `Discord.Discord`, Vesktop `Vencord.Vesktop`, Zoom `Zoom.Zoom`, Teams `Microsoft.Teams`, Webex `Cisco.Webex`, Slack `SlackTechnologies.Slack`, Telegram `Telegram.TelegramDesktop`, Signal `OpenWhisperSystems.Signal`, Element `Element.Element`, Viber `Rakuten.Viber`, Beeper `Beeper.Beeper`, Thunderbird `Mozilla.Thunderbird`, TeamSpeak `TeamSpeakSystems.TeamSpeakClient`, Mumble `Mumble.Mumble.Client`, **WhatsApp** (see Store question) |
| Music & video (19) | VLC `VideoLAN.VLC`, MPC-HC `clsid2.mpc-hc`, mpv `shinchiro.mpv`, K-Lite Codec Pack `CodecGuide.K-LiteCodecPack.Standard`, Spotify `Spotify.Spotify`, TIDAL `TIDALMusicAS.TIDAL`, Deezer `Deezer.Deezer`, iTunes `Apple.iTunes`, foobar2000 `PeterPawlowski.foobar2000`, AIMP `AIMP.AIMP`, Plex `Plex.Plex`, Jellyfin Media Player `Jellyfin.JellyfinMediaPlayer`, Kodi `XBMCFoundation.Kodi`, Stremio `Stremio.Stremio`, OBS Studio `OBSProject.OBSStudio`, HandBrake `HandBrake.HandBrake`, MKVToolNix `MoritzBunkus.MKVToolNix`, Audacity `Audacity.Audacity`, **Apple Music** (see Store question) |
| Photo & design (13) | paint.net `dotPDN.PaintDotNet`, GIMP `GIMP.GIMP.3`, Krita `KDE.Krita`, Inkscape `Inkscape.Inkscape`, darktable `darktable.darktable`, IrfanView `IrfanSkiljan.IrfanView`, ImageGlass `DuongDieuPhap.ImageGlass`, Upscayl `Upscayl.Upscayl`, Blender `BlenderFoundation.Blender`, Kdenlive `KDE.Kdenlive`, Shotcut `Meltytech.Shotcut`, ShareX `ShareX.ShareX`, Greenshot `Greenshot.Greenshot` |
| Office, notes & cloud (22) | LibreOffice `TheDocumentFoundation.LibreOffice`, ONLYOFFICE `ONLYOFFICE.DesktopEditors`, WPS Office `Kingsoft.WPSOffice`, Adobe Acrobat Reader `Adobe.Acrobat.Reader.64-bit`, SumatraPDF `SumatraPDF.SumatraPDF`, PDF24 `geeksoftwareGmbH.PDF24Creator`, PDF-XChange Editor `TrackerSoftware.PDF-XChangeEditor`, Foxit PDF Reader `Foxit.FoxitReader`, Okular `KDE.Okular`, Xournal++ `Xournal++.Xournal++`, Notepad++ `Notepad++.Notepad++`, Obsidian `Obsidian.Obsidian`, Notion `Notion.Notion`, Joplin `Joplin.Joplin`, Logseq `Logseq.Logseq`, AppFlowy `AppFlowy.AppFlowy`, Todoist `Doist.Todoist`, Anki `Anki.Anki`, Zotero `DigitalScholar.Zotero`, calibre `calibre.calibre`, Google Drive `Google.GoogleDrive`, Dropbox `Dropbox.Dropbox`, OneDrive `Microsoft.OneDrive`, Proton Drive `Proton.ProtonDrive` |
| Security & privacy (15) | Malwarebytes `Malwarebytes.Malwarebytes`, AdwCleaner `Malwarebytes.AdwCleaner`, Emsisoft Emergency Kit `Emsisoft.EmergencyKit`, Bitwarden `Bitwarden.Bitwarden`, KeePassXC `KeePassXCTeam.KeePassXC`, 1Password `AgileBits.1Password`, Proton Pass `Proton.ProtonPass`, Proton VPN `Proton.ProtonVPN`, Mullvad VPN `MullvadVPN.MullvadVPN`, NordVPN `NordSecurity.NordVPN`, WireGuard `WireGuard.WireGuard`, OpenVPN `OpenVPNTechnologies.OpenVPN`, Tailscale `Tailscale.Tailscale`, simplewall `Henry++.simplewall` |
| Utilities (20) | 7-Zip `7zip.7zip`, NanaZip `M2Team.NanaZip`, PeaZip `Giorgiotani.Peazip`, WinRAR `RARLab.WinRAR`, Everything `voidtools.Everything`, PowerToys `Microsoft.PowerToys`, Flow Launcher `Flow-Launcher.Flow-Launcher`, QuickLook `QL-Win.QuickLook`, AutoHotkey `AutoHotkey.AutoHotkey`, Espanso `Espanso.Espanso`, Ditto `Ditto.Ditto`, EarTrumpet `File-New-Project.EarTrumpet`, TeraCopy `CodeSector.TeraCopy`, qBittorrent `qBittorrent.qBittorrent`, LocalSend `LocalSend.LocalSend`, AnyDesk `AnyDesk.AnyDesk`, TeamViewer `TeamViewer.TeamViewer` |
| System & hardware (19) | CPU-Z `CPUID.CPU-Z`, HWMonitor `CPUID.HWMonitor`, HWiNFO `REALiX.HWiNFO`, GPU-Z `TechPowerUp.GPU-Z`, MSI Afterburner `Guru3D.Afterburner`, CrystalDiskInfo `CrystalDewWorld.CrystalDiskInfo`, CrystalDiskMark `CrystalDewWorld.CrystalDiskMark`, Process Explorer `Microsoft.Sysinternals.ProcessExplorer`, Autoruns `Microsoft.Sysinternals.Autoruns`, Revo Uninstaller `RevoUninstaller.RevoUninstaller`, Bulk Crap Uninstaller `Klocman.BulkCrapUninstaller`, WinDirStat `WinDirStat.WinDirStat`, WizTree `AntibodySoftware.WizTree`, TreeSize Free `JAMSoftware.TreeSize.Free`, Rufus `Rufus.Rufus`, Ventoy `Ventoy.Ventoy`, balenaEtcher `Balena.Etcher`, Oracle VirtualBox `Oracle.VirtualBox`, Windows Terminal `Microsoft.WindowsTerminal` |
| Developer (25) | Visual Studio Community 2026 `Microsoft.VisualStudio.Community`, Visual Studio Community 2022 `Microsoft.VisualStudio.2022.Community`, VS Code `Microsoft.VisualStudioCode`, Cursor `Anysphere.Cursor`, Zed `ZedIndustries.Zed`, Sublime Text `SublimeHQ.SublimeText.4`, Neovim `Neovim.Neovim`, JetBrains Toolbox `JetBrains.Toolbox`, IntelliJ IDEA Community `JetBrains.IntelliJIDEA.Community`, Git `Git.Git`, GitHub Desktop `GitHub.GitHubDesktop`, GitHub CLI `GitHub.cli`, PowerShell 7 `Microsoft.PowerShell`, WSL `Microsoft.WSL`, Docker Desktop `Docker.DockerDesktop`, Python 3.14 `Python.Python.3.14`, Python 3.13 `Python.Python.3.13`, Node.js LTS `OpenJS.NodeJS.LTS`, Node.js `OpenJS.NodeJS`, Rustup `Rustlang.Rustup`, Go `GoLang.Go`, Java 21 (Temurin) `EclipseAdoptium.Temurin.21.JDK`, .NET SDK 10 `Microsoft.DotNet.SDK.10`, .NET SDK 9 `Microsoft.DotNet.SDK.9`, CMake `Kitware.CMake`, Postman `Postman.Postman`, WinSCP `WinSCP.WinSCP`, PuTTY `PuTTY.PuTTY`, Wireshark `WiresharkFoundation.Wireshark` |
| Gaming (20) | Steam `Valve.Steam`, Epic Games `EpicGames.EpicGamesLauncher`, GOG Galaxy `GOG.Galaxy`, Ubisoft Connect `Ubisoft.Connect`, Rockstar Games Launcher `RockstarGames.Launcher`, EA app `ElectronicArts.EADesktop`, Battle.net `Blizzard.BattleNet`, Amazon Games `Amazon.Games`, Wargaming Game Center `Wargaming.GameCenter`, itch.io `ItchIo.Itch`, Playnite `Playnite.Playnite`, Heroic `HeroicGamesLauncher.HeroicGamesLauncher`, Minecraft Launcher `Mojang.MinecraftLauncher`, Prism Launcher `PrismLauncher.PrismLauncher`, CurseForge `Overwolf.CurseForge`, Moonlight `MoonlightGameStreamingProject.Moonlight`, Parsec `Parsec.Parsec`, RetroArch `Libretro.RetroArch`, PCSX2 `PCSX2Team.PCSX2`, DirectX runtime (older games) `Microsoft.DirectX` |

The group counts are approximate. The builder copies the lists exactly, and the final count is whatever the table holds.

**Left out on purpose:**
- **Not on winget:** RustDesk, MusicBee, DaVinci Resolve, DS4Windows, Medal, the NVIDIA app, SteamVR, Session and Messenger.
- **Confusing or wrong product:** "Microsoft 365 Apps for enterprise" needs a work licence. "BitDefender Agent" is the business agent, not the home antivirus. "Cloudflare One Client" is the business build. The Dolphin package on winget is the 2016 release.
- **Region-only installers:** League of Legends EUW and Valorant EU.
- **Niche, or with a history of bundled offers:** NTLite and BlueStacks.
- **Owner's call:** Opera GX.

**Store apps (owner's decision: install from the Store).** WhatsApp (`9NKSQGP7F2NH`, in Chat & calls) and Apple Music (`9PFHDD62MXS1`, in Music & video) exist only on the Microsoft Store source.
- They install with `winget install --id <productId> --exact --source msstore --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`. No Microsoft account is needed for these free apps.
- `--source msstore` is used only when one of these two is ticked. All other apps, and the Updates tab, use `--source winget` only.
- Their rows carry a "Store" tag. When one is ticked, a one-line note reads: "Installed from the Microsoft Store, which shares your PC's region code with Microsoft and keeps the app updated."
- They never appear on the Updates tab, because the Store updates them itself.
- If the install fails, the row shows an **Open in Store** button for that app. That happens when the Store is blocked or missing, or when Apple Music isn't offered on an Arm PC.

## Tweaks (draft for the owner to trim)

These touch the current user's settings only (HKCU), so no admin is needed. None touches security.

| Tweak | Setting it changes | Takes effect |
|---|---|---|
| Show file extensions | `Explorer\Advanced` `HideFileExt` = 0 | after an Explorer restart |
| Show hidden files | `Explorer\Advanced` `Hidden` = 1 | after an Explorer restart |
| Open File Explorer to "This PC" | `Explorer\Advanced` `LaunchTo` = 1 | next window |
| Classic right-click menu (Windows 11) | creates `Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32` (default value empty) | after an Explorer restart |
| Taskbar icons on the left (Windows 11) | `Explorer\Advanced` `TaskbarAl` = 0 | right away |
| "End task" in the taskbar right-click menu | `Explorer\Advanced\TaskbarDeveloperSettings` `TaskbarEndTask` = 1 | right away |
| Dark mode | `Themes\Personalize` `AppsUseLightTheme` = 0 and `SystemUsesLightTheme` = 0 | right away |
| Turn off mouse acceleration | `Control Panel\Mouse` `MouseSpeed`/`MouseThreshold1`/`MouseThreshold2` = "0" | after signing out |

- **Dropped: "No web results in Start search".** It works only through a `Policies` key, which makes Windows Settings say "managed by your organization" (Gemini's review). It can come back with Privacy check if a clean way is found.
- **Only single-purpose values.** No packed binary settings (`UserPreferencesMask`, `ShellState`, `StuckRects3`), because restoring an old blob would undo unrelated settings. After each change Swiftlane broadcasts `WM_SETTINGCHANGE` (and calls `SHChangeNotify`), so most Explorer tweaks apply without a restart.
- **Undo is exact.** Before a tweak is turned on, Swiftlane saves each value it will change (its type and data, or a "did not exist" marker) in `apps-tweaks.json` in Swiftlane's settings folder. Turning the tweak off writes those values back, or deletes the ones that didn't exist. Keys the tweak created are recorded too, and Undo removes only those keys, deepest first, and only while they hold nothing but what Swiftlane put there. The backup is taken on the first change only. Turning a tweak on again never overwrites the original saved value.
- **The switch shows the real state.** It is read from the registry each time the tab opens, so a change made in Windows Settings is shown correctly. If a tweak was turned on outside Swiftlane, so there's no saved value, turning it off restores Windows' default and says so.
- **Restart Explorer** is a button shown only after a tweak that needs it. It asks first, because open Explorer windows close.

## Settings & sidebar

- There's a new feature switch, "Apps", in Settings under the PC & security group (`FEATURE_GROUPS`). It is on by default, like other tools.
- `TOOLS` gets an entry: `{ id: 'apps', icon: 'apps', feature: 'apps', home: 'PC & security' }`, with keywords for winget, install, update, upgrade, tweaks and WinUtil.

## Left to the builder

- Backend module layout (one `apps.rs` under `Rust/src/tools/`, following `startup.rs`) and dispatch method names.
- How progress reaches the page (polling a status call, as other long jobs do).
- Exact wording of the status messages, kept short.
- Mapping winget exit codes to the six row states. At minimum: installer cancelled or UAC declined → Cancelled, and any other non-zero code → Failed with a short reason.
