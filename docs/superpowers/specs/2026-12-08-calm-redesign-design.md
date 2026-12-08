# Swiftlane calm redesign — design

Date: 2026-12-08 · Status: waiting for the owner's approval

## Intent and why

A friend's feedback: the app is overloaded ("ganze Design … überladen") and should be clearer and more intuitive. The owner agrees and goes further: the whole app looks like "AI slop" — decorated, over-engineered, trying to look "cool". The goal is an app that looks like a professional designer made it and feels like Spotify or Discord: calm, warm, comfy, content first, nothing distracting, and the same everywhere so it feels like home. Asked what needs it, the owner said "Everything".

Grouping the tools (five sidebar groups) is already done and stays.

## Goals

1. One calm visual style across every screen: the main app, the Setup wizard, the uninstaller, and the phone and certificate pages.
2. One page layout on every tool page, so learning one screen means you know them all.
3. Home: the owner's old Home (logo, name, search) with compact rows of tools per group added below.
4. A new logo that's a symbol for what Swiftlane does, not initials, used everywhere the old mark is.

## Non-goals

- No change to what any tool does, its settings, or its wording beyond headings (sentence case) and removing decoration text such as shortcut hints.
- No new features, no new dependencies, no UI framework.
- No change to the five groups or the sidebar's order.

## Anti-goals (a failure even if it works)

- It still looks "designed": gradients, glows, glass, patterns, tinted icon chips, coloured shadows, ALL-CAPS labels, lift-on-hover.
- It looks like a stock Microsoft app or a generic dashboard template instead of warm and friendly.
- Something stops working: a button loses its handler, an ID disappears, a page breaks in light mode or German.
- The logo looks like another brand's (Adidas stripes, Nike, Apple Swift bird, Phone Link, Tailscale and so on).

## Constraints

- Plain HTML/CSS/JS in `Source/web`. Element IDs that JS uses must keep working.
- Dark and light themes plus "auto"; DE/PL/IT translations must still fit.
- Accessibility: text contrast at least 4.5:1, visible keyboard focus, never colour alone.
- Security posture unchanged. This is a look-and-layout change only.

## Approaches considered

- **A. Restyle only** (new colours, type and spacing, decoration stripped, layouts untouched). Fast and low risk, but pages keep arranging things differently, so it won't feel "the same everywhere".
- **B. Restyle plus one shared page layout. Chosen.** The owner handed over the how, and B is what produces the consistent "home" feeling.
- **C. Rebuild on a ready-made kit such as Fluent components.** Dropped: it's a big new dependency and would look like a Microsoft app rather than warm.

## Decisions

### Visual style (my call, based on research)

Taken from: Spotify (layered greys instead of shadows; brand colour only on the main action), Discord's 2024–25 refresh (role-based colour tokens; users disliked saturated blue-greys; a light sidebar in light mode), and Microsoft Windows 11 / Fluent 2 (type ramp, 4/8px corners, spacing, sentence case, wording rules).

- **Colours.** Warm neutral greys, three or four layers, no shadows except on menus and dialogs.
  - Dark: page `#1A1A1A`, surface `#202020`, raised `#282828`, hover `#2E2E2E`, divider white at 8%, text `#F2F2F2` / `#B3B3B3` / `#8A8A8A`.
  - Light: page `#F3F3F3`, surface `#FAFAFA`, raised `#FFFFFF`, hover `#EAEAEA`, divider black at 6%, text `#1A1A1A` / `#5C5C5C` / a third grey checked to 4.5:1 on every surface.
  - The sidebar matches the page in both themes; no separate dark panel in light mode.
- **Accent.** A single colour, used only on the main button of a page, the selected sidebar item, focus rings, toggles and links. The second accent colour (cyan) and the gradient token go. The user's accent picker in Settings stays, now picking one colour.
- **Status colours** (ok, warn, error) only for real status, never decoration.
- **Type.** Segoe UI Variable for the interface (already on every Windows 11 PC, feels native, no bundled font needed). Geist Mono stays for numbers, sizes and code. Geist Sans is dropped from the UI. Sizes: 12/16 caption, 14/20 body, 14/20 semibold, 18/24, 20/28 semibold section, 28/36 semibold page title. Weights 400 and 600 only. Sentence case everywhere.
- **Spacing and shape.** A spacing scale of 4, 8, 12, 16, 24, 32, 48 as CSS variables. Corners: 4px on controls and rows, 8px on cards, dialogs and window, round only for toggles and avatars.
- **Heights.** Buttons and inputs 32. Sidebar items 36. List rows 40 single-line, about 56 two-line.
- **Remove.** Topographic background and glows, glass and backdrop blur (except where a modal needs to dim the page), the scroll-fade gradient, coloured and inset shadows, tinted icon chips and "orbs" (icons become plain monochrome), ALL-CAPS labels and group counts, pin stars on tiles, `Ctrl K` hints, the split SWIFT/LANE wordmark (becomes plain "Swiftlane"), boxes inside boxes, lift-on-hover animation.
- **Keep.** The image editor's transparency checkerboard (it's functional), the speed gauge, the storage treemap colours (data, not decoration; flatten any gradient on the tiles).

### One page layout (B)

Every tool page uses the existing `.page-head` pattern consistently:

```
Title                                          [Main action]
One-line description
──────────────────────────────────────────────────────────
Content as plain rows or one flat surface. No nested cards.
Secondary/advanced options folded under "More options".
```

- The main action (for example Save, Scan, Shrink, Download) moves to the head's right-hand slot when the page has one clear main action. When the main action only makes sense after picking a file, it stays next to the content but uses the same button style and position on every page (bottom right of the content).
- Tabs (`.seg`) sit directly under the head, left-aligned, the same on every page that has them.
- A card's title is a sentence-case section heading, not ALL CAPS with a count.

### Custom background (owner: keep it, calmer)

The Settings option to set a picture, GIF or video background stays, including its blur and dim sliders. With a background set, the sidebar and page surfaces become mostly solid (the normal surface colours at high opacity) instead of see-through glass, so text and rows read exactly as without a background. A light blur behind those surfaces is allowed only in this mode. Without a background, everything is flat as described above. Stored settings and the existing background commands stay as they are.

### Pinning (my call)

Pinning stays; only the star on tiles goes. Pin/unpin moves to a quiet pin button in each tool page's head and to a right-click menu on sidebar and Home rows. The "Pinned" section stays at the top of the sidebar and Home when something is pinned.

### Home

- Restores the old Home, meaning the one the owner saw before the grouping commit (as in 2.4.2): logo, the name "Swiftlane", and search, centred and calm. (My call:) the connection status stays as one quiet line of text, the update notes stay as a plain "What's new" link, and the greeting line, menu button and "All →" link go.
- Below that, one compact section per group (the five sidebar groups): a plain heading and a row of tools showing icon and name. No tiles, no chips, no stars, no counts.
- Recent tools and recent files appear only when there are some, as plain rows.

### Logo

**Picked: Pocket** (owner, after asking for something richer than the first minimal round). A navy jeans pocket with apricot stitching and two rivets, a cream file with a folded corner peeking out, on a blue rounded tile. Meaning: your stuff is kept close and private, ready to hand over. Palette: navy `#0e2747`, blue `#2b6fe0`, sky `#a9d1ff`, cream `#fff3e2`, apricot `#ff8a3d`. A simplified drawing is used at 32px and below (fewer stitches, no rivets). Final source SVGs: `screenshots/logo/pocket/` (`pocket-tile.svg` ≥48px, `pocket-tile-small.svg` 16–32px, `pocket-mark.svg` for inside the app at 24px and up; the in-app mark uses a blue pocket and an outlined file so it reads on dark and light). These move into the repo when building. The 48px icon may need a hand-tuned version. Inside the app the mark appears small (sidebar, Home), drawn in its own colours, not recoloured to the accent. The logo is the one place in the app allowed this much colour; the UI around it stays calm. It replaces the old mark in the sidebar, Home, Setup, uninstaller, phone page, certificate page, and the generated icons (app/taskbar/setup `.ico`, phone home-screen icons). The mark is drawn in the accent colour inside the app and as a white mark on an accent rounded square for the app icon.

### Other screens

Setup wizard, uninstaller, phone page, certificate page and cast page get the same colours, type, corners and plain wordmark. Their inline copies of the tokens are updated to match.

## Left to the builder

- Exact grey hex values within the ranges above after a contrast check.
- Which pages have "one clear main action" for the head slot (aim for consistency, report the list).
- How to migrate the stored two-colour theme setting to one colour without breaking existing settings.
- Order of work and how to split it between agents (CSS tokens first, then pages, then Home, then the other screens, then the logo).

## Checks

- `node --check` on every changed JS file; `cargo test` unaffected but run.
- Screenshot every page in dark and light, plus German, at normal and narrow width. Hand-check that every button still works on transfer, PDF, vault, share and settings.
- No duplicate IDs; every ID referenced by JS still exists.
