# Calm redesign and Pocket logo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every Swiftlane screen one calm Spotify/Discord-like style, one shared tool-page layout, the restored Home, and the new Pocket logo, without changing what any tool does.

**Architecture:** All look lives in `Source/web/css/app.css` tokens plus the shared building blocks (`.page-head`, `.card`, `.list > .row`, `.setting`, `.btn`, `.seg`, `details.fold`). We first add a small Node check script that guards element IDs and bans decoration, then change tokens, then components, then pages, Home, pinning, logo and the side screens. The JS keeps working because no element ID that JS reads is removed.

**Tech Stack:** Plain HTML/CSS/JS (no framework), Node ≥ 18 for the check script, Python + Pillow for `Source/make_icons.py`, headless Microsoft Edge to rasterise SVG icons.

**Spec:** `docs/superpowers/specs/2026-12-08-calm-redesign-design.md`

## Global Constraints

- Work on `main` only. Commits as `Lewy366 <196448197+lewy366@users.noreply.github.com>`, no AI co-author lines. Never push.
- No new dependencies, no UI framework, no font downloads.
- Never remove or rename an element `id` that any `Source/web/js/*.js` file reads (the check script enforces this).
- Colours dark: page `#1A1A1A`, surface `#202020`, raised `#282828`, hover `#2E2E2E`, divider `rgba(255,255,255,.08)`, text `#F2F2F2` / `#B3B3B3` / `#8A8A8A`.
- Colours light: page `#F3F3F3`, surface `#FAFAFA`, raised `#FFFFFF`, hover `#EAEAEA`, divider `rgba(0,0,0,.06)`, text `#1A1A1A` / `#5C5C5C` / third grey with ≥ 4.5:1 contrast on `#F3F3F3`, `#FAFAFA` and `#FFFFFF` (start at `#6B6B6B`).
- Fonts: `--sans` and `--display` = `"Segoe UI Variable Text"`/`"Segoe UI Variable Display"`, `"Segoe UI"`, `system-ui`, sans-serif. `--mono` stays Geist Mono. Weights 400 and 600 only.
- Type ramp (px size/line height): 12/16, 14/20, 14/20 semibold, 18/24, 20/28 semibold, 28/36 semibold page title. Body is 14/20.
- Spacing tokens `--s1..--s7` = 4, 8, 12, 16, 24, 32, 48 px. Radii: `--r-sm` 4px (controls, rows), `--r-md` 8px (cards, dialogs), `--r-pill` only for toggles and avatars.
- Heights: buttons and inputs 32px, sidebar items 36px, list rows 40px (single line) / about 56px (two lines).
- Accent: one colour only, used on the page's main button, the selected sidebar item, focus rings, toggles and links. Status colours only for real status.
- Sentence case everywhere: no `text-transform: uppercase`.
- Keep: image-editor checkerboard, speed gauge, storage treemap colours (flat, no gradient on tiles).
- Translations (DE/PL/IT) must still fit; check German.
- Tests never create or delete files outside a fresh temp folder.
- After edits run `graphify update .` (from repo root, `C:\Users\amato\AppData\Roaming\uv\tools\graphifyy\Scripts\graphify.exe`). Find code with `graphify query|explain|path`, not repo-wide grep.

## Review Focus

1. **Custom background set** (picture, GIF or video, with dim/blur): sidebar and pages must stay as readable as without one. Covered by Task 2's `has-bg` rules and Task 10's screenshots with a background set.
2. **German text** in the restyled page heads with a main action on the right: long titles must wrap, not push the button off-screen. Covered by Task 4 CSS (`.page-head` wraps) and Task 10 DE screenshots.
3. **Light mode / "auto" following Windows**: no white-on-white or invisible dividers after token changes. Covered by Task 2's contrast assert in the check script.
4. **Stored settings from older versions** (accent key like `sunset`, custom accent hex, pinned tools): must load without errors and look right. Covered by Task 2 (accent uses the first colour of the existing pair, no migration) and Task 6 (pins read the same `layout.pinned`).
5. **Narrow window / popped-out tools** (`.page-head` popout rules at app.css ~1831 and mobile ~1867): the head action must not overlap the title. Covered by Task 4 and Task 10 narrow screenshots.

---

### Task 1: UI check script

**Files:**
- Create: `Source/check_ui.mjs` (dev-only, like `Source/make_icons.py`)

**Interfaces:**
- Produces: `node Source/check_ui.mjs` exits 0 and prints `ui ok`, or prints each problem and exits 1. Later tasks add rules to it.

- [ ] **Step 1: Write the script with three rules**
  - `ids`: every `id="..."` in `Source/web/desktop.html` is unique.
  - `refs`: every literal ID read in `Source/web/js/*.js` via `$('x')`, `getElementById('x')` or `querySelector('#x')` exists in `desktop.html`. Skip IDs that the JS itself creates (collect `\.id\s*=\s*'x'` and `id="x"` inside JS template strings as known).
  - `contrast(fg, bg)`: export a WCAG contrast helper used by later rules.
- [ ] **Step 2: Run it**
  Run: `node Source/check_ui.mjs` Expected: `ui ok`. If it reports real existing problems, list them in the script as `KNOWN = [...]` with a one-line comment each, so the baseline is green.
- [ ] **Step 3: Commit** — `git add Source/check_ui.mjs && git commit -m "Add a UI check for element IDs"`

### Task 2: Tokens, fonts, one accent, calmer custom background

**Files:**
- Modify: `Source/web/css/app.css` (`:root` 9-83, `body` derived tokens 86-103, `body.light` 106-156, `body.has-bg` 204-226, `.wall` 191-196)
- Modify: `Source/web/js/core.js` (`applyTheme` ~172)
- Modify: `Source/web/desktop.html` (remove the `.wall` SVG ~11-76)
- Modify: `Source/check_ui.mjs`

**Interfaces:**
- Consumes: `contrast()` from Task 1.
- Produces: CSS variables `--bg --surface --raised --hover --line --text --muted --faint --accent --on-accent --s1..--s7 --r-sm --r-md --r-pill --sans --display --mono`. Old names that other rules use (`--pane`, `--surface-2`, `--panel`, `--border`, `--violet`, `--cyan`, `--grad` …) stay as aliases pointing at the new tokens, so nothing breaks before Task 3 cleans up.

- [ ] **Step 1: Add failing rules to the check script**
  - `tokens`: parse `:root` and `body.light` in app.css; assert the hex values from Global Constraints and that `--muted` and `--faint` vs every surface give ≥ 4.5 with `contrast()`.
  - `wall`: no `class="wall"` in desktop.html.
- [ ] **Step 2: Run** `node Source/check_ui.mjs` — Expected: FAIL on `tokens` and `wall`.
- [ ] **Step 3: Implement**
  - Set the tokens. Make `--grad` equal `var(--accent)`, `--cyan` equal `var(--accent)`, and `--accent-glow` transparent.
  - In `applyTheme`, set only `--violet` (= accent) and `--on-accent`; set `--cyan` to the same value. No settings migration.
  - In `has-bg` mode, surfaces use the normal surface colours at 92% opacity, with `backdrop-filter: blur(12px)` allowed only under `body.has-bg`.
  - Delete the `.wall` markup and CSS.
- [ ] **Step 4: Run** `node Source/check_ui.mjs` and `node --check Source/web/js/core.js` — Expected: `ui ok`, no syntax error.
- [ ] **Step 5: Commit** — `"Calm colours, Segoe UI and one accent colour"`

### Task 3: Strip decoration from shared components and the sidebar

**Files:**
- Modify: `Source/web/css/app.css`, `Source/web/css/storage.css`
- Modify: `Source/web/desktop.html` (sidebar brand ~138-149: plain "Swiftlane" text, remove search `kbd`)
- Modify: `Source/web/js/sidebar.js` (~148-170 labels), `Source/web/js/home.js` (~120-130, 290-313 only where they emit `.tt-icon`/`cat-*`/`kbd` classes)
- Modify: `Source/check_ui.mjs`

**Interfaces:**
- Consumes: Task 2 tokens.
- Produces: component classes keep their names (`.card`, `.btn`, `.btn.primary`, `.row`, `.setting`, `.seg`, `.fold`, `.nav …`) with the new look; nothing renamed.

- [ ] **Step 1: Add a failing `decoration` rule**
  In app.css and storage.css, fail on:
  - `text-transform: uppercase`
  - `linear-gradient(`, `radial-gradient(` or `conic-gradient(`, except inside selectors matching `/checker|gauge|swatch\.custom/`
  - `backdrop-filter`, except under `body.has-bg` or `.modal`/`dialog` selectors
  - `box-shadow` with a non-neutral colour or `var(--accent-glow)`
  - `translateY(` inside `:hover`
  - `drop-shadow(`

  In desktop.html, fail on `<kbd`, `brand-word`, `home-wordmark`.
- [ ] **Step 2: Run** — Expected: FAIL listing the offenders (the audit expects ~40).
- [ ] **Step 3: Implement**
  - Flatten cards: border `1px solid var(--line)`, radius `--r-md`, no shadow.
  - Buttons: 32px tall, `--r-sm`. Primary = accent fill; others = surface with border.
  - Rows: 40px, hover `--hover`, no inner borders/boxes.
  - Icons in tiles/chips/orbs: plain `currentColor` at 20px, no tinted chip.
  - Labels, `.nav-sec-label` and `.folder-head`: sentence case, 12px `--muted`, no counts.
  - Remove the lift-on-hover effects, the scroll-fade mask and the `kbd` hints.
  - Flatten the treemap tile gradients to flat colour.
  - Menus and dialogs keep one neutral shadow.
- [ ] **Step 4: Run** `node Source/check_ui.mjs` and `node --check` on changed JS — Expected: `ui ok`.
- [ ] **Step 5: Commit** — `"Remove decoration from shared parts and the sidebar"`

### Task 4: One page layout on every tool page

**Files:**
- Modify: `Source/web/desktop.html` (page sections: transfer 199, pdf 221, trimmer 235, shrink 253, vault 272, diskmap 314, duplicates 540, findfiles 581, startup 614, biosusb 645, qrstudio 751, netscan 813, exposure 829, contacts 842, worldclock 870, remote 882, share 903, converter 946, images 977, downloader 1031, currency 1057, calculator 1072, airplay 1079, speedtest 1156, adblock 1177, phonecam 1195, connect 1242, settings 1285 — line numbers before Task 2/3)
- Modify: `Source/web/css/app.css` (`.page-head` 455-463, popout 1831-1836, mobile 1867)
- Modify: `Source/check_ui.mjs`

**Interfaces:**
- Produces: the head pattern
  `<div class="page-head"><div><h1>Title</h1><p>One line</p></div><div class="page-actions">[main button] [pin button from Task 6]</div></div>`,
  then an optional `.seg` tab row directly under it, left-aligned, then content.

- [ ] **Step 1: Add a failing `layout` rule:** every `<section class="page" id="page-*">` except `page-home` starts with a `.page-head` containing `h1` and `p`, followed by a `.page-actions` element (may be empty); no `.card` directly inside another `.card`.
- [ ] **Step 2: Run** — Expected: FAIL for pages without `.page-actions` and nested cards (`.dup-stats` cards, `.drop` inside cards are fine because `.drop` is not `.card`).
- [ ] **Step 3: Implement per page**
  - Move the page's single clear main action (keep its `id`) into `.page-actions` when it works before a file is picked (e.g. Scan now, Check now, Refresh, Add city, Lock now, Download).
  - Actions that need a picked file stay at the bottom right of the content.
  - Write the list of which pages got which into the commit message.
  - Section headings in cards: sentence case, no counts.
  - `.page-head` wraps on narrow widths (title above actions).
- [ ] **Step 4: Run** `node Source/check_ui.mjs` — Expected: `ui ok`.
- [ ] **Step 5: Commit** — `"Same page layout on every tool"`

### Task 5: Restore the old Home with group rows

**Files:**
- Modify: `Source/web/desktop.html` (`#page-home`), `Source/web/js/home.js`, `Source/web/css/app.css` (`.home-*` 820-945)
- Reference: `git show 6dad220:Source/web/desktop.html` (the old Home, ~line 163) and `git show 6dad220:Source/web/js/home.js`

**Interfaces:**
- Consumes: `getToolGroups()`, `App.isToolPinned(id)` (existing in home.js/sidebar.js); the Home logo element is an inline `<svg class="home-logo">` that Task 7 later fills with the Pocket mark.
- Produces: IDs `homeSearchBtn`, `homeStatusText`, `homeStatusDot`, `homeWhatsNew`, `homeGroups`, `homeRecentToolsWrap`, `homeRecentFilesWrap`.

- [ ] **Step 1: Add a failing `home` rule:** `#page-home` contains `homeSearchBtn`, `homeStatusText`, `homeWhatsNew`, `homeGroups`; does not contain `homeGreeting`, `homeMenuBtn`, `homeAllTools`, `<kbd`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**
  - Centred column: logo (96px), "Swiftlane" as plain 28/36 semibold text, search button ("Jump to a tool…").
  - One quiet status line (dot + `homeStatusText`).
  - `homeWhatsNew` is a text link that opens the existing update notes.
  - Below: "Pinned" (only if any), then one section per group in sidebar order, with heading = group name and tools as rows (icon + name) in a 2–3 column grid.
  - Recent tools and recent files only when non-empty, as plain rows.
  - Remove greeting, menu button, "All →" and the update card markup; delete their JS.
- [ ] **Step 4: Run** `node Source/check_ui.mjs`, `node --check Source/web/js/home.js` — Expected: `ui ok`.
- [ ] **Step 5: Commit** — `"Bring back the old Home with tool rows per group"`

### Task 6: Pinning without stars

**Files:**
- Modify: `Source/web/js/sidebar.js` (layout pin helpers ~118-200), `Source/web/js/home.js` (remove star ~301-305), `Source/web/js/core.js` (page open hook), `Source/web/css/app.css` (`.tt-pin` 946-947 → delete), `Source/web/desktop.html` (`#i-star` symbol may go; add `#i-pin` icon from Fluent UI System Icons, 20 regular)

**Interfaces:**
- Consumes: existing `App.isToolPinned(id)` and the layout's `pinned` list.
- Produces: `App.togglePin(id: string): void` (pins/unpins, saves layout, re-renders sidebar and Home); a `.pin-btn` button with `aria-pressed` injected into each tool page's `.page-actions`; a context menu on sidebar and Home rows with "Pin"/"Unpin".

- [ ] **Step 1: Add a failing rule:** no `tt-pin` in app.css or home.js; `App.togglePin` defined in sidebar.js.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**
  - `togglePin` moves the id between `layout.pinned` and its group exactly like drag-to-pin does today (reuse `moveTool`).
  - The pin button's title is "Pin to sidebar" or "Unpin".
  - Right-click uses the existing context menu helper if there is one, else a small `.menu` element styled by Task 3.
- [ ] **Step 4: Run** `node Source/check_ui.mjs`, `node --check` changed JS — Expected: `ui ok`.
- [ ] **Step 5: Commit** — `"Pin tools from the page or a right-click"`

### Task 7: Pocket logo everywhere

**Files:**
- Create: `Source/web/brand/pocket-tile.svg`, `pocket-tile-small.svg`, `pocket-mark.svg` (copied from `screenshots/logo/pocket/`)
- Modify (replace old inline SL mark with the `pocket-mark.svg` content inline):
  - `Source/web/desktop.html` (sidebar `.brand-mark` ~138, Home logo)
  - `Source/web/setup.html:127-131`, `Source/web/setup/setup.js:14-20` (`brandMark()`)
  - `Source/web/uninstall.html:63-66`, `Source/web/phone.html:281-285`, `Source/web/cert.html:151-155`
- Modify: `Source/make_icons.py` — rewrite.
- Regenerate: `Source/web/icon-180.png`, `Source/web/icon-512.png`, `Source/web/icon.ico`, `Rust/icons/icon.ico`, `Rust/icons/icon.png`

**Interfaces:**
- Produces: `python Source/make_icons.py` writes the 5 files above.
  - ICO frames: 256/64/48 from `pocket-tile.svg`, 32/16 from `pocket-tile-small.svg`.
  - 180 and 512 PNGs from `pocket-tile.svg`. For the iPhone 180 icon, fill the corners with the tile blue (iOS rounds it itself).

- [ ] **Step 1: Add a failing rule:** none of the 7 files contains `wm-l` or the old `M 152 60 H 178` path; each contains `<title>Swiftlane</title>` or `aria-label="Swiftlane"`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**
  - Replace the inline marks (sidebar 24px, Home 96px, Setup hero 64px).
  - `make_icons.py`: rasterise each SVG at the exact size with headless Edge (`msedge --headless --disable-gpu --default-background-color=00000000 --user-data-dir=<temp dir> --window-size=N,N --screenshot=<temp png> file:///…svg`) into a fresh temp folder. Then build the ICO with Pillow (`save(format="ICO", sizes=…, append_images=…)`) so each size uses its own frame.
  - Update the module docstring.
- [ ] **Step 4: Run** `python Source/make_icons.py`, then `node Source/check_ui.mjs`. Open `Rust/icons/icon.ico` frames with Pillow and assert sizes `{16,32,48,64,256}` — Expected: `ui ok`, sizes match.
- [ ] **Step 5: Commit** — `"New Pocket logo"`

### Task 8: Side screens match

**Files:**
- Modify: `Source/web/setup.html`, `Source/web/setup/*.css|js` as needed, `Source/web/uninstall.html`, `Source/web/phone.html`, `Source/web/cert.html`, `Source/web/cast.html`, `Source/web/cast-view.html`
- Modify: `Source/check_ui.mjs`

**Interfaces:**
- Consumes: the Task 2 token values (these pages carry their own inline copies; copy the values, don't link app.css).

- [ ] **Step 1: Add a failing rule:** in these files, no `SWIFT</b>`, no `uppercase`, no `radial-gradient`/`linear-gradient` decoration, and the inline `--bg`/text colours equal the Task 2 values.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** — same colours, Segoe UI, 4/8px corners, plain "Swiftlane" wordmark, flat buttons. Keep every ID and every script hook.
- [ ] **Step 4: Run** `node Source/check_ui.mjs` — Expected: `ui ok`.
- [ ] **Step 5: Commit** — `"Setup, uninstaller and phone pages match the new look"`

### Task 9: Settings → appearance wording

**Files:**
- Modify: `Source/web/js/settings.js` (~39-149 accent swatches and background controls), `Source/web/css/app.css` (`.swatch`)

- [ ] **Step 1:** Swatches show one flat colour each (the first of each pair). The custom swatch keeps its rainbow only as the "pick any colour" hint. The background section explains in one line: "Panels stay solid so text is easy to read."
- [ ] **Step 2: Run** `node --check Source/web/js/settings.js`, `node Source/check_ui.mjs` — Expected: OK.
- [ ] **Step 3: Commit** — `"Simpler appearance settings"`

### Task 10: Full verification, README, graph

**Files:**
- Modify: `README.md` (users-only wording: new look, pin button and right-click, Home)
- Output (gitignored): `screenshots/redesign-calm/`

- [ ] **Step 1:** `node Source/check_ui.mjs` → `ui ok`. Then `node --check` on every `Source/web/js/*.js` and `Source/web/setup/*.js` → no output.
- [ ] **Step 2:** In `Rust/`, run `cargo test --locked -- --skip share::tests::download_counting` → all pass. In `Rust/setup/`, run `cargo test --locked` → all pass.
- [ ] **Step 3:** Build and launch the app; capture each page, Setup and the uninstaller:
  - in dark and light
  - with a custom background picture set
  - in German
  - at a narrow window width

  Put them in `screenshots/redesign-calm/`. Hand-check that buttons still work on transfer, PDF, vault, share and settings, plus pin/unpin from a page and from a right-click.
- [ ] **Step 4:** Update the README. Run `graphify update .`.
- [ ] **Step 5: Commit** — `"README: the new look"`. Send the owner the screenshots. Do not push.

---

**Parallel-safe split:** Tasks 1→2→3→4 are sequential (same files). After Task 3, Task 8 (side screens) and the `make_icons.py` part of Task 7 touch no shared files and can run alongside Tasks 4–6. Everything else runs in order.
