# Near-black redesign — design

Date: 2026-12-20 · Status: approved by the owner

## Why

The owner shared three short videos. Two are about design: one turns a flashy, AI-looking dashboard into a calm one, and one lists 17 small polish rules. The owner wants Swiftlane to look like the calm result, with a colour that isn't the generic blue every dashboard uses. The third video, a security checklist, is a separate job that comes after this one.

## What was taken from the references

- **Video 1:** remove the glow and gradients; even spacing; one accent colour used sparingly; group related cards into one featured block; a short row of pill tabs along the top instead of a side menu; a big plain "Welcome back" heading; small touches like lighter decimals and pill buttons.
- **Video 2:** every grey in one family (one slight tint, no mix of warm and cool); fewer left edges to line up against; button text never wraps; the selected item doesn't jump sideways; the keyboard focus outline is always visible; no thin small text; warnings said in words as well as colour; nothing scrolls sideways; slashed zeros in monospace text.
- **Fluent guidance, already followed:** one accent role, clear keyboard focus, readable contrast. This design keeps those.

## Decisions the owner made

1. **Accent colour: near-black** `#18181B`, shown to the owner as option 1 of 4.
2. **Logo: version B.** The pocket becomes near-black (`#18181B`, with the top band `#27272A`), the lines on the paper become near-black, and the stitching becomes grey `#A1A1AA`. The cream paper and the orange corner and buttons stay.
3. **Home screen:** the new style, pill tabs along the top, and two live cards in one black block: how full drive C: is, and whether your phone is connected.
4. **No new history saved.** Recent (the Recent row of the sample) is not added. The existing "Recent tools / Recent files" row on Home stays, restyled.

## Goals

- The whole app looks calm and modern in near-black and white, in light and dark mode.
- Home answers "is my drive filling up?" and "is my phone connected?" at a glance.
- Every polish rule above holds on every screen touched.

## Non-goals

- No new tools and no new data collection.
- No change to how any tool works. This is a look and layout change only.

## Anti-goals (it fails if any of these happen)

- Low-contrast text or invisible buttons in either mode (for example black buttons on the dark background).
- The keyboard focus outline disappears.
- Users lose their own folders, pinned tools or chosen colour.

## How it's built

### Colour

- Add an **Ink** colour preset and make it the new default. Light mode uses `#18181B` with white text. Dark mode uses near-white `#F4F4F5` with near-black text, because black buttons would vanish on the dark background. The other colour presets and the custom colour stay in Settings.
- **Existing installs:** anyone still on the old default, cyan, moves to Ink once. Anyone who picked another colour keeps it.
- Greys become one family: zinc, which has a slight cool tint, in both modes.
- Green, amber and red stay for meaning only (done, needs attention, error), and always come with words.

### Logo and icons

- The new logo colours go everywhere the pocket appears: inside the app, the phone page, Setup, Uninstall, the cast and certificate pages, and the brand files.
- Then the app icon files are regenerated from the brand files with the existing icon script.

### Navigation: pill tabs along the top

- The tabs are **Home** plus your own folders, in your own order (by default: Phone & sharing, Files & media, PC & security, Network, Everyday). Clicking a folder tab opens that group's tool tiles, the same view as clicking the group tile on Home today.
- **On the right of the top bar:** search (Ctrl K), Connect phone, Settings, the update pill when there is one, and the status dot.
- **Pinned tools** show as a row of small tiles at the top of Home.
- **Inside a tool,** the tabs stay visible, so you can always switch.
- **Narrow windows:** tabs that don't fit move into a "More" menu, so nothing scrolls sideways.
- Rearranging folders and pins, which today is done by dragging in the side menu, moves to a small "Edit" button at the end of the tabs. It opens the same editor in a panel.
- Ctrl+1 to Ctrl+9 keep working, following the tab order.

### Home

- A short line ("Everything for your PC and phone, in one place") above a big "Welcome back".
- **One black block with two cards:**
  - **Drive C:** free space with lighter decimals, a used-space bar, and "Free up space" and "Open drive map" buttons, which open Storage & Cleanup.
  - **Your phone:** connected or not, home Wi-Fi or Tailscale, encrypted, files received today, and "Send to phone" and "Show QR code" buttons. If Phone transfer is turned off, the card says so in words, with a button to turn it on in Settings.
  - Both cards use data Swiftlane already has. Nothing new is stored.
- The existing Recent row, then the five group tiles, each showing how many tools it holds.

### Polish rules, applied to every screen touched

These are the rules from Video 2 listed under "What was taken from the references".

## Left to the builder

- Exact spacing values, and the icons for the tabs and cards.
- How "files received today" is counted, using the existing transfer history.
- The drive card's colour breakdown: shown only if the drive map scan already has it, otherwise a plain used/free bar.

## Owner answers (2026-12-20)

1. Yes: existing installs still on cyan move to Ink once.
2. Yes: the top-tabs layout as described.
