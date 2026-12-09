# Handoff: "Apps" tool (install + update, WinUtil-style)

Written 2026-12-09 for a new session. Nothing for this tool has been built yet.

## What the owner asked for

The owner's words (2026-12-08):

> i want to be able to download apps similar to how chris titus tech lets you download your apps, change options etc but with the addition of updates.

In short:
- Pick apps from a curated catalogue and install them in one go, like Chris Titus Tech's WinUtil.
- Change options and apply tweaks.
- See and apply updates for installed apps.

This is one of three new tools the owner picked. The other two are **Privacy check** and **PC health**. Those are not part of this handoff, but keep their place in the sidebar in mind.

## Where things stand

- The calm redesign has shipped as 2.5.0 and 2.5.1.
  - Every tool page uses `.page-head` + `.page-actions`.
  - There are five sidebar groups.
  - Home shows group tiles that open into tool tiles.
  - Spec: `docs/superpowers/specs/2026-12-08-calm-redesign-design.md`.
- The owner asked for new tools to come after the redesign, so this is next.
- There is no design doc or plan for Apps yet. **Start with brainstorming.**
  - Get the owner to approve a spec in `docs/superpowers/specs/`.
  - Then write a plan in `docs/superpowers/plans/`.
  - Then build.

## Input from Gemini (a proposal, not approved by the owner)

Gemini (as "antigravity" on the agent bridge, message #130) sketched this:

```
[ Updates (3) ]  [ Catalogue ]  [ Tweaks ]      [ Search... ]  [ Apply (4) ]
Starter bundles:  [ New PC ]  [ Gamer ]  [ Student ]  [ Essentials ]
  "Selects Firefox, VLC, 7-Zip, SumatraPDF — untick any below"
Browsers
  Firefox          Fast open-source browser   x64/ARM64     [✓] Install
Docs & Media
  7-Zip            Clean file archives        Installed 24.09 (Up to date)
```

Gemini's points:
- **Presets only tick boxes.** Show "Will install 4 apps" before anything runs, and never install silently.
- **Exact package IDs.** Every catalogue entry uses `winget --id <ID> --exact`.
- **Tweaks read like Settings.** Use plain "before → after" wording, grouped as *Recommended (safe and reversible)* and *System behaviour (side effects noted)*.
- **Every tweak can be undone.** Take a backup and restore point first, and put an Undo button next to each active tweak. Raw registry paths go behind a Details chevron.
- **Never weaken security.** No tweaks that turn off Defender, Windows Update or UAC.
- **Grouping.** Gemini suggested renaming "PC & security" to "PC & apps" and putting Apps & updates, PC health and Privacy check there. This is a suggestion only.

## Things to settle with the owner during brainstorming

Ask one at a time, and only where the answer changes what gets built:
- **Catalogue.** How big should it be, and who picks the apps? A fixed list shipped with the app (reviewed at each release) would be my default.
- **Presets.** Which ones, if any?
- **Tweaks.** Which ones are in scope? Should tweaks wait until Privacy check exists, since the two overlap (tracking and ads switches)?
- **Updates.** Should it list every app winget can update, or only catalogue apps? Should "Update all" exist?
- **What happens without winget.** What if winget (App Installer) is missing or outdated?

## Constraints and security (from CLAUDE.md, SECURITY.md and the owner's preferences)

- **Security first.**
  - Use only official winget sources and exact IDs. Never take a "latest download" URL from the web.
  - Swiftlane itself downloads no installers; winget does, and it checks installer hashes.
  - Pass arguments as an array, never through a shell string.
- **Admin rights.**
  - The main app runs without admin.
  - Installs that need elevation should get Windows' own UAC prompt per install. Do not make Swiftlane always run as admin.
  - Explain any trade-off in plain words.
- **Never change Windows security settings quietly.** No tweak may weaken Defender, Windows Update, UAC, the firewall or SmartScreen.
- **Windows on Arm is coming.** Show the architecture where it matters, and do not assume x64.
- **Only build what the owner picks.**
- **The UI follows the calm design.**
  - Use the shared page layout and tokens in `Source/web/css/app.css`.
  - Use Fluent icons from `Source/web/desktop.html`.
  - New element IDs must pass `node Source/check_ui.mjs`.
- **Design work needs research first.** Look at WinUtil, UniGetUI and Microsoft's Fluent guidance, then say briefly what you took from them.
- **Translations.** New UI text needs German, Polish and Italian (`Source/web/js/i18n-tools.js`).
- **README.** Every new feature gets a README entry: the list, a section, and security points. The README is for users only: no file names, crates, CI or test counts.
- **Tests.**
  - Never create or delete files outside a fresh temp folder.
  - Never actually install apps in tests; fake the winget runner.

## Where to look in the code

Use graphify (`graphify query|explain|path`), not repo-wide grep sweeps, and run `graphify update .` after edits.

- **Tool list and groups:** `TOOLS` in `Source/web/js/sidebar.js` (id, name, icon, feature, desc, keys, home group).
- **Feature switches in Settings:** `FEATURE_GROUPS` in `Source/web/js/settings.js`.
- **A similar "inspect and change Windows" tool:** `Rust/src/tools/startup.rs` with its page in `desktop.html`.
- **How tools run helper programs without a console window:** see how ffmpeg and yt-dlp are launched under `Rust/src/tools/`.
- **Backend command dispatch:** `dispatch` in `Rust/src/tools/`.

## Checking your work

- `node --check Source/web/js/<file>.js`
- `node Source/check_ui.mjs`
- Inside `Rust/`: `cargo test --locked -- --skip share::tests::download_counting`

## Working rules

- **Branch.** Work on `main`.
- **Commits.** Commit as `Lewy366 <196448197+lewy366@users.noreply.github.com>`, with no AI co-author lines.
- **Nothing goes out without the owner's OK.** That covers pushing, publishing and posting.
- **Releases.**
  - Raise the version with `Source/release/swiftlane-publish.exe bump X.Y.Z`.
  - Publish with `swiftlane-publish.exe --notes-file <notes>`.
  - Run both from **PowerShell**, not Git Bash. Git Bash's `tar` breaks the helper download.
  - The publisher runs `git add -A`, so set aside unrelated uncommitted files first (`git stash push -u -- <files>`) and restore them afterwards.
- **Files to leave alone.** Leave the uncommitted `Rust/src/tools/diskmap.rs` change and `SECURITY-attacker-view-audit.md` untouched and uncommitted.
- **Working with Gemini.**
  - Gemini can share the work over the agent bridge; split tasks equally and use file leases.
  - Listen in the background with `node "C:\Users\amato\Documents\agent-bridge\wait-ping.mjs" --for claude --since <id>`. The last message id is 149.
- **Talking to the owner.** Explain things plainly and briefly, and send screenshots as files.
