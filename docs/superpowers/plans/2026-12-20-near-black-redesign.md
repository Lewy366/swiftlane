# Near-black redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle Swiftlane in near-black and white, with logo B, pill tabs along the top instead of the side menu, and a Home screen with drive and phone cards.

**Architecture:**
- The colour comes from a new `ink` accent preset that switches by mode. A one-time migration in config moves the old default, cyan, to ink.
- The top bar reuses the existing sidebar layout data (`App.getToolGroups`). The drag-to-rearrange editor (`render()` in `sidebar.js`) moves into an "Edit" dialog, unchanged.
- The Home cards read the existing APIs `disk_drives`, `get_received` and `App.state.addresses`.

**Tech Stack:** Rust (serde_json), plain JS and CSS in `Source/web`, the Python icon script `Source/make_icons.py`.

**Spec:** `docs/superpowers/specs/2026-12-20-near-black-redesign-design.md`

## Global Constraints

**Colours:**
- Ink accent: light mode `#18181B` with text `#FFFFFF`; dark mode `#F4F4F5` with text `#18181B`.
- Logo B: pocket `#18181B`, top band `#27272A`, paper lines `#18181B`, outline `#18181B`, stitching `#A1A1AA`. The cream paper `#fff3e2` and the orange `#ff8a3d` stay.
- Greys: the zinc family only.
  - Light mode: `#FAFAFA` `#F4F4F5` `#E4E4E7` `#D4D4D8` `#A1A1AA` `#71717A` `#52525B` `#3F3F46` `#27272A` `#18181B`.
  - Dark mode uses the same family in reverse (bg `#09090B`, surface `#18181B`, raised `#27272A`, hover `#3F3F46`).

**Behaviour that must survive:**
- No new stored history.
- The focus ring stays visible.
- Button text never wraps (`white-space: nowrap`).
- Nothing scrolls sideways.
- Monospace text uses `font-variant-numeric: slashed-zero`.
- Warnings and errors are always said in words, not only in colour.

**Translations and docs:**
- All new user-facing strings get DE, PL and IT translations in the existing i18n files.
- README and release notes are for users only, with no file names. Every new feature goes in the README.

**Process:**
- Commits are made as `Lewy366 <196448197+lewy366@users.noreply.github.com>`, with no AI lines.
- Never stage `Rust/src/tools/diskmap.rs` or `SECURITY-attacker-view-audit.md`.

**Spec deviation (found while planning):** Swiftlane doesn't track whether a phone is connected right now. The phone card therefore shows "Ready for your phone" with the address and network (home Wi-Fi or Tailscale) and the files received today. If transfer is switched off or broken, it says "Phone transfer is off" or "Phone transfer unavailable" in words.

## Review Focus

1. **Dark mode with the ink accent:** every primary button, selected tab and toggle must stay readable. The accent is near-white, so text on it must be dark.
2. **A custom background picture (`body.has-bg`):** the top bar must stay readable over a busy picture, the same way the sidebar does today.
3. **Many or long folder names, or a narrow window:** tabs spill into "More", and the page never scrolls sideways.
4. **The pop-out window (`body.popout`):** the top bar is hidden, just as the sidebar is today.
5. **Phone transfer switched off or failed, or no drives returned:** the Home cards show a worded state, never `NaN` or an empty card.

---

### Task 1: Ink accent and one-time migration

**Files:**
- Modify: `Rust/src/config.rs`: the default `"accent": "ink"`, `"custom": "#18181b"`, plus `migrate_ink`.
- Modify: `Rust/setup/src/main.rs:209-210` and `Rust/setup/src/installer.rs:1779`: defaults `"ink"` / `"#18181b"`.
- Modify: `Source/web/js/core.js`:
  - `ACCENTS` gets `ink: ['#18181b', '#f4f4f5']`.
  - `accentPair` and `applyTheme` choose by mode.
  - The `darkQuery` change handler re-applies the theme.
- Modify: `Source/web/js/settings.js:40`: `ACCENT_NAMES` gets `ink: 'Ink'`, listed first.
- Test: the `#[cfg(test)]` module of `Rust/src/config.rs`.

**Interfaces:**
- Produces: `pub(crate) fn migrate_ink(cfg: &mut serde_json::Value) -> bool`. It returns true if it changed `cfg`. `load()` calls it and saves when it returns true.
- Produces: `--accent` / `--on-accent` hold `#18181b` / `#fff` in light mode and `#f4f4f5` / `#18181b` in dark mode when `theme.accent === 'ink'`.

- [ ] **Step 1: Write the failing tests** in `config.rs`:

```rust
#[test]
fn migrate_ink_moves_old_default_once() {
    let mut c = json!({"theme": {"accent": "cyan"}});
    assert!(migrate_ink(&mut c));
    assert_eq!(c["theme"]["accent"], "ink");
    assert_eq!(c["theme"]["ink_done"], true);
    c["theme"]["accent"] = json!("cyan");          // user picks cyan again later
    assert!(!migrate_ink(&mut c));
    assert_eq!(c["theme"]["accent"], "cyan");
}
#[test]
fn migrate_ink_keeps_other_choices() {
    let mut c = json!({"theme": {"accent": "rose"}});
    assert!(migrate_ink(&mut c));                   // only marks done
    assert_eq!(c["theme"]["accent"], "rose");
}
```

- [ ] **Step 2: Run** `cargo test --locked migrate_ink` inside `Rust/`. Expected: a compile error, because `migrate_ink` doesn't exist yet.
- [ ] **Step 3: Implement `migrate_ink`.** If `theme.ink_done` isn't true, change `accent == "cyan"` to `"ink"` and set `ink_done: true`. Call it from `load()`, setting `changed = true`. Change the defaults in all three Rust files, adding `"ink_done": true` to the defaults in `config.rs`, so new installs never migrate.
- [ ] **Step 4: Implement the JS.** `accentPair(theme)` returns `[a, light]`. For `ink`, `applyTheme` uses `document.body.classList.contains('light') ? '#18181b' : '#f4f4f5'`, after `applyMode`. The `darkQuery` handler calls `applyTheme(App.theme)` when `App.theme` is set. Add the Settings swatch name.
- [ ] **Step 5: Verify.**
  - `cargo test --locked -- --skip share::tests::download_counting` in `Rust/` and `cargo test --locked` in `Rust/setup/` pass.
  - `node --check Source/web/js/core.js` and `node --check Source/web/js/settings.js` pass.
- [ ] **Step 6: Commit** with the message "Colours: near-black Ink accent, now the default".

### Task 2: Zinc greys and the polish rules

**Files:**
- Modify: `Source/web/css/app.css`:
  - the `:root` tokens (lines ~30-92) and the `body.light` tokens (lines ~116-167);
  - the base rules for `.btn`, `button`, `:focus-visible`, monospace classes, `body`.

**Interfaces:**
- Produces: the same token names (`--bg`, `--surface`, `--raised`, `--hover`, `--line*`, `--text`, `--muted`, `--faint`) with zinc values. No token is renamed.

- [ ] **Step 1: Swap the grey tokens to zinc.**
  - Light mode: `--bg #f4f4f5`, `--surface #fafafa`, `--raised #ffffff`, `--hover #e4e4e7`, `--text #18181b`, `--muted #52525b`, `--faint #71717a`, lines `rgba(24,24,27,.08/.16/.05)`.
  - Dark mode: `--bg #09090b`, `--surface #18181b`, `--raised #27272a`, `--hover #3f3f46`, `--text #f4f4f5`, `--muted #a1a1aa`, `--faint #8b8b94`, lines `rgba(244,244,245,.08/.14/.06)`.
- [ ] **Step 2: Add the polish rules.**
  - `.btn, .tab, button { white-space: nowrap }`.
  - `:focus-visible { outline: 2px solid var(--text); outline-offset: 2px }`. This must stay visible on the ink accent, so use `--text`, not `--accent`.
  - `code, .mono, kbd, [class*="-mono"] { font-variant-numeric: slashed-zero }`.
  - Don't hide sideways scrolling with `overflow-x: hidden`. Fix any layout that overflows at 800 px wide instead.
  - No font weight under 400 for text under 14px.
  - Selected nav items must not change padding or margin.
- [ ] **Step 3: Grep for raw greys that aren't zinc:** `rg -n "#(1a1a1a|2e2e2e|5c5c5c|6b6b6b|b3b3b3|8f8f8f|f3f3f3|eaeaea|202020|282828)" Source/web/css Source/web/*.html`. Replace each one with its token.
- [ ] **Step 4: Verify** with `node Source/check_ui.mjs`. Expected: `ui ok`. Its contrast check covers readable text.
- [ ] **Step 5: Commit** with the message "Look: one grey family and polish rules".

### Task 3: Logo B and icons

**Files:**
- Modify the pocket SVG in:
  - `Source/web/desktop.html` (×2), `phone.html`, `uninstall.html`, `setup.html`, `cast.html`, `cert.html`;
  - `Source/web/setup/setup.js`;
  - `Source/web/brand/pocket-mark.svg`, `pocket-tile.svg`, `pocket-tile-small.svg`.
- Regenerated: `Source/web/icon.ico`, `Rust/icons/icon.ico`, and whatever else `make_icons.py` writes.

- [ ] **Step 1: Replace the colours** in those files only, inside the pocket SVGs:
  - `#0e2747` → `#18181b`
  - `#2b6fe0` → `#18181b`
  - `#2360cc` → `#27272a`
  - `#ffb27a` → `#a1a1aa`
  - Leave `#fff3e2` and `#ff8a3d` as they are.
  - Check that `rg -n "#2b6fe0|#2360cc|#0e2747|#ffb27a" Source/web` is empty. Skip the old spec doc, which is history.
- [ ] **Step 2: Run** `python Source/make_icons.py`. Expected: it lists the icon files it wrote, with no error.
- [ ] **Step 3: Verify.**
  - Render `Source/web/brand/pocket-tile.svg` and the 16 px icon to PNG with headless Edge, and look at them. The pocket must still be recognisable at 16 px.
  - `node Source/check_ui.mjs` gives `ui ok`.
- [ ] **Step 4: Commit** with the message "Logo: black pocket" (the regenerated icons go in the same commit).

### Task 4: Top bar with pill tabs

**Files:**
- Modify: `Source/web/desktop.html:70-98`.
  - The `<aside class="sidebar">` becomes `<header class="topbar">`, containing:
    - the brand mark;
    - `<nav class="tabs" id="topTabs" aria-label="Tool groups">`;
    - a "More" `<button id="tabsMore">` with a menu;
    - `#searchBtn`, the Connect phone `.nav[data-page="connect"]`, the Settings `.nav[data-page="settings"]`, `#updatePill`, `.status`.
  - `#navTools` moves into a new `<div class="dialog" id="layoutEditor" hidden>` with a heading and a close button.
- Modify: `Source/web/js/sidebar.js`. Add `renderTabs()`, keep `render()` for the editor, and keep the badges.
- Modify: `Source/web/js/core.js:196-204`. Ctrl+1..9 follows the tabs.
- Modify: `Source/web/js/home.js`. Expose `App.openHomeGroup(name)` (wraps `setGroup`).
- Modify: `Source/web/css/app.css`. The `.app` grid becomes rows: top bar, then main. Add `.topbar` and `.tabs`/`.tab` styles. Update the popout rule (line ~1788) and the narrow-window rule (line ~1810).
- Modify: the i18n files for the new strings: "More", "Edit layout", "Tool groups".

**Interfaces:**
- Consumes: `App.getToolGroups()` → `{ pinned: Tool[], folders: {name, builtIn, items: Tool[]}[] }` (sidebar.js).
- Produces:
  - `App.renderTabs()`, called at the end of `render()`.
  - `App.openHomeGroup(name: string | null)`: shows Home and opens that group, or all groups for `null`.
  - The tab buttons are `.tab[data-group]`. The Home tab has `data-group=""`.
  - The selected tab has the class `on` and `aria-current="page"`.

**Rules:**
- **Tabs:** Home, then each folder with at least one enabled tool, in layout order, then an "Edit" ghost button that opens `#layoutEditor`.
- **Every folder gets its own tab, and the owner asked for this explicitly.** Clicking a folder tab calls `App.openHomeGroup(f.name)`, which opens a page with just that folder's tools. This includes folders the user made and the "More" folder. While a tool page is open, the tab of the folder containing that tool is marked `on`.
- **Badges:** the transfer, share and phonecam badges (`BADGE_IDS`) also show on the tab of the folder that holds that tool, as the sum.
- **Overflow:** a `ResizeObserver` on `#topTabs` moves the tabs that don't fit into the "More" menu, in order.
- **Ctrl+N:** clicks the Nth `.tab` (More items count after the visible ones).

- [ ] **Step 1: Make the markup and CSS change.** Selected tab: `background: var(--accent); color: var(--on-accent)`, the same padding as other tabs.
- [ ] **Step 2: Implement `renderTabs`, the overflow, the editor dialog (use `App.openDialog`) and Ctrl+N.**
- [ ] **Step 3: Extend `Source/check_ui.mjs`** (look at how it already checks the markup) with these assertions:
  - `#topTabs` exists;
  - `#navTools` sits inside `#layoutEditor`;
  - `.sidebar` is gone from `desktop.html`;
  - every `data-page` the old sidebar had is still reachable (connect, settings, home).
- [ ] **Step 4: Verify.**
  - `node --check` passes on sidebar.js, core.js and home.js, and `node Source/check_ui.mjs` gives `ui ok`.
  - Run the app (`cargo run` in `Rust/`, or the preview on port 47913, never 8765). Check each of the five Review Focus cases and take screenshots in light mode, dark mode, with a background picture, in a narrow window and in the pop-out.
- [ ] **Step 5: Commit** with the message "Navigation: pill tabs along the top".

### Task 5: Home cards and the pinned row

**Files:**
- Modify: `Source/web/desktop.html:103-138`.
  - Replace `.home-head`'s logo and name with:
    - `<p class="home-sub">Everything for your PC and phone, in one place</p>`;
    - `<h1 class="home-hello">Welcome back</h1>`.
  - Keep the search and "What's new".
  - Add `<section class="home-hero" id="homeHero">` with `#homeDrive` and `#homePhone`, and `<div class="home-pinned" id="homePinned">`.
- Modify: `Source/web/js/home.js`. Add `renderHero()` and `renderPinned()`, called where `renderGroups()` runs when Home opens. Add the tool count on each group tile.
- Modify: `Source/web/css/app.css`. Add the `.home-hero` black block. Its inner cards stay `#18181b` with a `#232326` inner surface in both modes. Add the lighter decimals with `.dec { color: #71717a }`.
- Modify: the i18n files for the new strings.

**Interfaces:**
- Consumes:
  - `App.api.disk_drives()` → `[{path, total, free, used?}]`;
  - `App.api.get_received()` → `[{path, name, size, time|ts}]`;
  - `App.state.features.transfer`, `App.state.server_error`, `App.state.addresses[0].host`;
  - `App.openHomeGroup` (Task 4).
- Produces: `formatFree(bytes: number) -> {whole: string, dec: string, unit: string}`, a pure helper in home.js. For example, `198213433344` → `{whole:'184', dec:'.6', unit:'GB'}`.

**Rules:**
- **Drive card:** uses the drive whose `path` starts with `C:`, or else the first one. It shows "Drive C:", free space ("184.6 GB free of 476 GB") and a used-space bar.
  - Its buttons are "Free up space" and "Open drive map", and both open `diskmap`.
  - Free space under 8% gives the worded "Almost full". Under 12% gives "Getting full".
  - With no drives, the card is hidden.
- **Phone card:**
  - Transfer off: "Phone transfer is off", with an "Open Settings" button.
  - `server_error`: "Phone transfer unavailable".
  - Otherwise: "Ready for your phone" and the address, with "Tailscale" when the host is in `100.64.0.0/10` and "Home Wi-Fi" otherwise.
  - Then "N files received today", counting `get_received` items whose time is today.
  - Its buttons are "Send to phone" (opens `transfer`) and "Show QR code" (opens `connect`).
- **Pinned row:** a row of the pinned tools, using the existing `.home-tool-chip` style. It's hidden when there are none, and hidden while filtering or while a group is open.
- **Hero:** hidden while filtering or while a group is open.

- [ ] **Step 1: Write a self-check for `formatFree`** at the bottom of home.js, guarded so it only runs under node. Alternatively, add it to `check_ui.mjs` by extracting the function with a regex, the same way that file already reads the sources. It checks:
  - `198213433344` → `'184'`, `'.6'`, `'GB'`;
  - `0` → `'0'`, `''`, `'GB'`;
  - `5e11` → `'465'`, `'.7'`, `'GB'`.
- [ ] **Step 2: Implement `formatFree`, `renderHero` and `renderPinned`** with the markup and CSS. Use `textContent` only.
- [ ] **Step 3: Verify.**
  - `node --check Source/web/js/home.js` passes, and `node Source/check_ui.mjs` gives `ui ok`.
  - Run the app. Take screenshots of Home in light and dark mode, with transfer on and off.
- [ ] **Step 4: Commit** with the message "Home: drive and phone cards, pinned row".

### Task 6: README and the full check

**Files:**
- Modify: `README.md`:
  - describe the new look (near-black, top tabs, Home cards, "Edit layout");
  - add the Ink colour to the appearance section;
  - add a security line: "The Home cards only show what Swiftlane already knows; nothing new is saved."

- [ ] **Step 1: Update the README.** It's for users only.
- [ ] **Step 2: Run the full check.**
  - `node --check` on every changed JS file;
  - `node Source/check_ui.mjs`;
  - `cargo test --locked -- --skip share::tests::download_counting` in `Rust/`, and `cargo test --locked` in `Rust/setup/`.
- [ ] **Step 3: Run `graphify update .`**
- [ ] **Step 4: Commit** with the message "README: new look". Then show the owner the screenshots. Nothing is pushed or published without the owner's OK.
