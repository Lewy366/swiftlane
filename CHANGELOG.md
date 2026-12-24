# Changelog

What's new in each version of Swiftlane.

## 2.7.1 (2026-12-24)

- Important fix: "Are you sure?" questions appear again. In earlier versions Swiftlane could skip them and go ahead, for example when moving files to the Recycle Bin, shredding originals in the Vault or ending share links. Please update.
- New: Privacy check, under PC & security. See which apps may use your camera, microphone and location, and open the matching Windows page to change it.
- Privacy check also has six switches against Windows tracking, such as the advertising ID and tracking which apps you open. Switching one back restores what you had before.
- New: PC health, under PC & security. One page tells you in plain words whether your drives, free space, memory, devices and battery are fine, and whether apps or Windows crashed lately. It only reads what Windows already knows and changes nothing.
- Storage: if the drive is full during a scan, Swiftlane now says so plainly instead of showing a technical error.

## 2.7.0 (2026-12-22)

- A new look: clean near-black and white in light and dark mode, with a new logo and a new default colour called Ink. If you picked your own colour, it stays. You can change it in Settings → Appearance.
- Your tool folders are now tabs along the top instead of a side menu. Press Edit to rearrange, rename or add folders. Ctrl+1 to Ctrl+9 jump straight to a tab.
- Home now shows how full drive C: is and whether your phone can connect, with buttons to free up space, send to your phone or show the QR code.
- Send to contacts: a Stop button lets you cancel a download while it's running. The unfinished file is removed, and the sender sees that you stopped it.
- Send to contacts: Show in folder opens the place where a received file was saved.
- Fixed a crash when removing a contact or closing Swiftlane, and a download from a contact that failed if phone transfer was switched on while it was running.
- Send to contacts now shows its error messages in German, Polish and Italian too.
- New: crash reports, only if you agree. If Swiftlane crashes, the next start shows you a short report and asks whether crash reports may be sent to the developer. Nothing is sent before you say yes; after a yes, later ones are sent automatically. A report contains the Swiftlane and Windows version, the time, the error, what was running and where in the program it happened. Folder paths and quoted text are removed first. You can change your answer in Settings.

## 2.6.3 (2026-12-19)

- PC remote can now show and control the PC screen from your phone, like a touchpad: tap to click, two-finger tap to right-click, two-finger drag to scroll, plus a keyboard and a row of handy keys. Switch it on in PC remote's settings; it's off by default.
- Screen control works on your home Wi-Fi and over Tailscale, only over an encrypted connection, and the PC shows a notification and a Stop button whenever a phone is watching. A locked PC is never shown.

## 2.6.2 (2026-12-17)

- Fixed Calculator square roots and cube roots (√, ∛, sqrt): clicking √, typing a number and pressing = now works without manually closing ), and writing √9, 2√2, √√16 or ∛8 without parentheses works too.
- Clearer HTTPS-only warning on Connect phone (with confirmation before re-enabling plain HTTP), and "Is my PC exposed?" now warns and links straight to Connect phone when plain HTTP is allowed.
- Stronger network and sharing safety: unified local-network address checks, connection limits on phone transfer, minimum 6-character share passwords, protected unlocked share sessions, safer Phone camera storage limits, and cleaner Tailscale Funnel shutdown on exit.
- More reliable tools and dialogs: faster failure recovery on NTFS MFT scans, guarded buttons that no longer stay stuck if an action fails, queued incoming peer/cast prompts, stricter Image editor resize validation, and visible error messages for PDF Split and Make smaller.
- Better keyboard accessibility across drop zones and modals (focus trapping, Escape handling, and narrow-window stacking fixes), plus full German, Polish, and Italian translations for Find files, Duplicate finder, Startup check, BIOS update USB, QR Studio, dropdown menus, and accessibility labels.

## 2.6.1 (2026-12-11)

- "Show in File Explorer" now opens the right folder with the item selected. Before, it could open your Documents folder instead when the path had a space in it. This affected Storage & Cleanup, Find files, Duplicate finder, Startup check and received phone files.

## 2.6.0 (2026-12-09)

- New Apps tool (in PC & security): tick the apps you want from about 150 popular ones and install them in one go, quietly in the background.
- The Updates tab lists every app on your PC that has a newer version. Tick the ones you want and press Update selected.
- Windows tweaks: switch on handy settings like showing file extensions, the classic right-click menu or End task in the taskbar. Switching one off puts back exactly what you had before.
- Apps are installed with Microsoft's own winget installer, from official sources only. WhatsApp and Apple Music come from the Microsoft Store.
- If an app needs administrator rights, Apps tells you and offers Retry as administrator. Nothing runs as administrator without your Yes.
- Tweaks change only your own Windows account, never other users or system-wide settings.

## 2.5.1 (2026-12-08)

- Home now shows a tile for each group. Click one to see its tools as tiles, then pick the tool you want. The ← Home button or Esc takes you back.
- Typing in the filter box on Home still shows matching tools straight away.
- Every tool's name and short description is now translated into German, Polish and Italian.

## 2.5.0 (2026-12-08)

- A calmer, simpler Swiftlane: warm greys in dark and light, one accent colour you pick, Windows' own font, and no more glows, patterns or busy boxes.
- Every tool page now works the same way: the name and a short line on what it does at the top, the main button in the same spot, and the extra options folded away.
- Tools are sorted into five groups in the sidebar and on Home: Phone & sharing, Files & media, PC & security, Network, and Everyday.
- Home is back to a simple start screen: the logo, a box to filter tools, and every tool listed by group, plus your recent tools and files once you've used some.
- Pin a tool to the top of the sidebar with the Pin button on its page, or by right-clicking it in the sidebar or on Home.
- A new logo: a pocket with a file in it, for your stuff kept close and ready to hand over. It shows on the app, the taskbar, Setup and your phone's home screen.
- The scientific calculator now works out of the box, with nothing extra to install.
- Your own background picture still works, and the panels now stay solid on top of it so text is always easy to read.
- The Setup wizard, the uninstaller and the phone page match the new look.

## 2.4.2 (2026-11-29)

- Fixed sending photos and files from iPhone to PC so selected photos upload reliably without stalling or failing.
- Fixed Phone camera & scan on PC: incoming camera shots now trigger a Windows notification, show a sidebar badge on Phone camera, open Phone camera automatically when you're on Home or Phone transfer, save iPhone HEIC photos cleanly, and appear in Received files once saved.
- Updated the phone web page and certificate setup page to match Swiftlane's new dark and light design.

## 2.4.1 (2026-11-28)

- Fixed the Home screen pinching toward the centre on wide and fullscreen displays — the menu button, Recent card, status pill and Updates card now dock cleanly to the screen edges.
- Sized the Recent tools & files card to fit its items instead of stretching down empty on tall screens, and gave patch notes more room so nothing gets cut off in fullscreen.

## 2.4.0 (2026-11-28)

- Refreshed design across the entire app with sharper contrast, cleaner cards, and a polished Home screen in both Dark and Light themes (plus full custom wallpaper and accent colour support).
- Redesigned Storage & Cleanup for clarity: single-row tabs, a live before/after free-space bar, sortable tables for Quick clean, Downloads and Steam games, a visible Remove bar at the bottom, and a collapsible activity log.
- Resizable Drive map with bottom-right corner clipping fixed: the map and tables grow smoothly when you resize the window, smaller folders group cleanly instead of getting cut off, and hovering any block shows instant details.
- Faster table selection: tick an entire safety section or full table in one click, use Shift+click for ranges, Ctrl+click to toggle individual items, and Ctrl+A inside the table.
- Safer Steam leftover cleanup: uninstalled leftover folders in the default Steam library now move cleanly to the Recycle Bin, while folders containing save files are flagged for review instead of auto-selected.

## 2.3.3 (2026-11-27)

- Faster AirPlay mirroring: smoother 60 fps video, GPU-accelerated rendering, and much lower audio and video delay (no extra download needed if AirPlay is already installed).
- Instant Screen mirroring page and quicker browser casting: the page now opens right away, and laptop browser casting connects faster at up to 60 fps.
- Updated Swiftlane Setup installer with the same full rollback safety, plus small Settings and Uninstaller text fixes.

## 2.3.2 (2026-11-26)

- Faster Duplicate finder: folder scans now run across multiple threads at once, matching the speed of Storage & Cleanup's drive map while still skipping system folders, symlinks and cloud placeholders.

## 2.3.1 (2026-11-24)

- Phone camera & document scan now takes pictures already on your PC: click "Add pictures from this PC…" or drop them on the page, then scan them like phone photos. Swiftlane works on a copy, so your originals are never changed.

## 2.3.0 (2026-11-24)

- New: BIOS update USB — Swiftlane recognises your motherboard, links you to its official download page, checks the file you got (zip or plain BIOS file) and puts it on a USB stick under the right name for your board, including the names BIOS Flashback buttons need. It only lists removable USB sticks, warns about BitLocker, battery power and brand-name PCs, and reads the copy back from the stick to prove it's identical before telling you to eject.

## 2.2.0 (2026-11-24)

- Cleaner native look: refreshed icons throughout the app, crisp solid buttons, calm neutral file badges, and understated selection states without glowing borders.
- New offline fonts (Geist and Geist Mono) for sharper text and aligned numbers across every tool, including English, German, Polish and Italian.
- Updated Setup wizard and Uninstaller with the Interlocked SL logo, Topographic backdrop, live Dark / Light / Auto appearance picker, and all 23 tools.
- Fixed the Home screen shifting upwards when opening the slide-out menu, plus Light-mode divider and spacing polish in Setup and Vault.

## 2.1.0 (2026-11-24)

- New: Shrink to size — right-click a video or picture (or drop it in) and pick Discord 10 MB, WhatsApp 16 MB, Email 25 MB or your own limit; the smaller file lands on your clipboard, ready to paste with Ctrl+V. It warns before a long video would look bad and offers to trim it first.
- New: Phone camera & document scan — take photos with your phone's real camera from the phone page and they appear on the PC; drag four corners to flatten a document, choose colour, grey or black & white, and save as JPG, a new PDF or added to an existing PDF (location data removed).

## 2.0.1 (2026-11-23)

- New: Full-bleed Home / Greeting screen with the centered Interlocked SL logo, slide-out menu, Recent tools, Recent files (excluding Vault), and a live Updates & Patch Notes card.
- Upgraded Disk space into Storage & Cleanup with 4 tabs: Drive map, Quick clean, Downloads, and Steam games, plus a live before/after free-space bar.
- Much faster Drive map: always-on multi-threaded FindFirstFileExW scanning (~5-10x faster, no admin) plus an optional Fast NTFS MFT scan (Admin) for ~2-5 second full-drive scans.
- New: Cleanup advisor in Drive map automatically sorts findings into Safe to remove, Consider removing, and Should stay with plain-English reasons.
- Built-in Quick clean clears safe temporary files, GPU shader caches, crash dumps, and orphaned Steam game folders; Downloads tidy offers one-click archive/installer selection to Recycle Bin; Games lists Steam libraries across all drives.

## 2.0.0 (2026-11-23)

- Rebuilt Swiftlane in Rust (Tauri) for faster startup, lower memory usage, and multi-core performance — keeping all your existing settings, pairing codes, contacts, and encrypted vaults.
- New Swiftlane 2.0 look: Interlocked SL emblem & wordmark, crisp solid slate dark & light themes, Topographic built-in backdrop (custom pictures, GIFs, and videos still supported in Settings), and category-tinted icons on All tools.
- New: Duplicate finder — fast multi-core SHA-256 duplicate scan with smart keep presets; removed copies only ever go to the Recycle Bin.
- New: Find files — instant search across hundreds of thousands of files (no-admin folder scan plus an optional read-only NTFS MFT admin scan).
- New: Startup check — see everything that starts with Windows (Registry Run, Startup folders, Scheduled Tasks) with publisher info and reversible Task Manager-compatible toggles.
- New: QR Studio — create offline Wi-Fi, link, contact, email, and text QR codes (PNG/SVG/clipboard) and decode QR codes locally from dropped images or pasted screenshots.

## 1.6.1 (2026-11-22)

- AirPlay is now Screen mirroring, with two more ways in besides iPhone, iPad and Mac.
- Android phones: mirror through Windows' own Wireless Display receiver (Miracast). Swiftlane sets it up from Windows Update and opens it; pick the PC under Smart View or Screen cast on the phone.
- Laptops and computers: open a link in Chrome, Edge, Firefox or Safari and share the screen, with nothing to install. Swiftlane asks you Allow or Deny first, and the picture opens in its own window (double-click or F11 for full screen).

## 1.6.0 (2026-11-21)

- New: AirPlay. Mirror your iPhone's screen, or play its videos and music, on this PC: pick the PC under Screen Mirroring on the iPhone and the picture opens in its own window (Alt+Enter for full screen).
- It's off until you switch it on, and a new phone types a 4-digit PIN once. The receiver (the open-source UxPlay) is a one-time 77 MB download, and Windows asks once for permission to install it.

## 1.5.1 (2026-11-11)

- On iPhone (Swiftlane added to the Home Screen), Save now opens the share sheet (Save to Photos / Save to Files) so you stay on the page, instead of a download screen with no way back

## 1.5.0 (2026-11-10)

- New: pop the calculator out into its own small window that stays on top of other windows (Pop out button on the Calculator page)
- The pin button in that window switches "stay on top" on or off, and Swiftlane remembers your choice
- Both windows share one calculator, so Ans, variables and matrices are the same in each
- The pop-out window can only use the calculator and the clipboard, nothing else in Swiftlane
- Closing the main window closes the pop-out too, so Swiftlane really quits (the vault locks and share links stop)
- Swiftlane's window can now be made much smaller; in a small window the sidebar opens from a menu button

## 1.4.1 (2026-11-01)

- Fixed: a very hard sum in the calculator (like 9^9^9) could freeze the whole app; now it stops after 10 seconds with "Time limit" and everything else keeps working
- The calculator keeps Ans, variables and matrices when a sum is stopped
- Password boxes now have their own show/hide eye that stays visible, also after you click elsewhere

## 1.4.0 (2026-11-01)

- Updates: Swiftlane checks every time it starts and every 30 minutes while it's open, and shows a big popup with what's new when an update is ready
- "Later" hides the popup until Swiftlane next starts; nothing installs until you click Update now
- Share links: chat apps now show a link card with the file name, number of files and size, plus a small picture if the first file is one
- New option "Show a picture in link previews" (on by default); chat apps may keep a copy of that picture, so you can switch it off per share
- The download page shows a big preview for a single picture, small previews in the list, plain file types and a big Download button
- Programs (.exe, .msi, .bat…) get a clear warning: only run them if you trust the sender
- Previews are fresh small copies without location or camera data, never the original file, and never count as a download
- Password-protected links show no file names or pictures until the password is entered

## 1.3.1 (2026-11-01)

- Share links: Swiftlane now checks each link from the internet side and only says "Your link is ready" once it really works
- The first time Tailscale sets up your secure address (a minute or two), the Share links page shows "Getting your link ready" instead of handing out a link that doesn't open yet
- If a link can't be reached from the internet, Swiftlane says so clearly with a "Check again" button

## 1.3.0 (2026-10-24)

- New: World clock. A live world map with the night side shaded from the sun's real position, and your cities as pins
- Analog clocks for each city (light by day, dark at night) with the time difference and whether it's today or tomorrow there
- Plan a time: drag along the hours to see any moment in every city at once, then jump back to now
- Works offline, with daylight saving always right

## 1.2.0 (2026-10-24)

- New: Send to contacts. If the other person has Swiftlane too, send files straight from your PC to theirs: no link, no account, no ports to open
- Add each other once with your contact codes; a short Check code lets you confirm it's really them
- The receiver always sees who's sending what and decides: nothing arrives until they click Accept
- End-to-end encrypted; only your contacts can reach you, and only while you have at least one contact
- For people without Swiftlane, "Make a link instead" hands the files to Share links as before

## 1.1.5 (2026-10-24)

- New PC remote page: switch it on, see how to use it on your phone, try the keys on the PC, and watch presses from your phone arrive
- The phone now shows or hides the Remote tab within a few seconds when you switch it on or off, no reload needed
- Fixed: the sidebar squashed some tools on top of each other when the list was long; it now scrolls and fades at the edge
- Fixed: messages like "Swiftlane is up to date" were cut off at the bottom of the window

## 1.1.4 (2026-10-23)

- Fixed: in Setup, the Features step couldn't scroll, so you couldn't reach the Next button and finish installing

## 1.1.3 (2026-10-22)

- Fixed: the sidebar couldn't scroll when the tool list was taller than the window

## 1.1.2 (2026-10-22)

- Fixed: updating from inside Swiftlane failed because the old Swiftlane folder counted as "in use"
- Fixed: the update window was invisible when started from Swiftlane, so errors never showed
- Setup now closes leftover update windows from earlier failed tries

## 1.1.1 (2026-10-22)

- Fixed: updating from inside Swiftlane stopped right after the permission prompt and nothing was installed

## 1.1.0 (2026-10-22)

- Folders in the sidebar: arrange tools your way, plus an All tools page and Ctrl+K search
- Encrypted phone transfer (HTTPS) with Swiftlane's own certificate, and an option to refuse unencrypted connections
- Request files: a link others use to send files to you, with limits and an optional password
- PC remote: media keys, volume and arrow keys from your phone (off until you switch it on)
- Right-click any file in File Explorer: Send to phone, Share with a link, Convert
- PDF tools: merge, reorder, rotate, split, sign and make smaller
- Video trimmer: fast or exact cuts, fit a size for Discord, email or WhatsApp, or keep only the sound
- Disk space: see what fills up your drives and move things to the Recycle Bin
- Vault: files locked with your password (AES-256), locks itself when not in use
- Network devices: who is on your home network, with an optional alert when a new device joins
- Is my PC exposed?: firewall, open ports, Remote Desktop and router port forwards at a glance
- Redesigned phone page

## 1.0.0 (2026-10-22)

- Phone transfer: send files between your phone and this PC over your home network, nothing to install on the phone
- Share links: send files or folders to anyone with a link, with time limits, download limits, personal links and passwords
- File converter, image editor, video downloader, currency converter, ClassWiz-style calculator, speed test and ad blocker test
- Liquid glass design with light and dark mode, and your own picture, GIF or video as background
- English, German, Polish and Italian
- Updates: Swiftlane shows what's new and updates itself with one click; only updates signed by the owner are accepted
