"""Generates the Swiftlane "Pocket" app icons from the SVGs in Source/web/brand.

Run after changing the logo:
    python Source/make_icons.py

Needs Pillow and Microsoft Edge (used headless to draw the SVGs exactly as the
app does). Each SVG is drawn at 1024 px into a fresh temp folder, then scaled
down with LANCZOS. Sizes 32 and below use the simplified small tile.

Outputs:
    Source/web/icon-180.png  (180x180 square, iPhone Home Screen; iOS rounds it)
    Source/web/icon-512.png  (512x512 square, web manifest)
    Source/web/icon.ico      (256/64/48 full tile, 32/16 small tile, Windows)
    Rust/icons/icon.ico      (copy of icon.ico, Tauri Windows)
    Rust/icons/icon.png      (512x512 rounded PNG, Tauri)
"""
from pathlib import Path
import shutil
import subprocess
import tempfile

from PIL import Image

SOURCE = Path(__file__).resolve().parent
WEB = SOURCE / "web"
BRAND = WEB / "brand"
RUST_ICONS = SOURCE.parent / "Rust" / "icons"

RENDER = 1024
TILE_BLUE = (0x2B, 0x6F, 0xE0, 255)
EDGE_PATHS = [
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
]


def edge() -> Path:
    for p in EDGE_PATHS:
        if p.is_file():
            return p
    raise SystemExit("Microsoft Edge wasn't found; it is needed to draw the SVG icons.")


def render(svg: Path, tmp: Path) -> Image.Image:
    """Draw one SVG at RENDER px on a transparent background."""
    page = tmp / f"{svg.stem}.html"
    page.write_text(
        "<!doctype html><style>html,body{margin:0;background:transparent}img{display:block}</style>"
        f'<img src="{svg.as_uri()}" width="{RENDER}" height="{RENDER}">',
        encoding="utf-8",
    )
    out = tmp / f"{svg.stem}.png"
    subprocess.run(
        [str(edge()), "--headless", "--disable-gpu", "--hide-scrollbars",
         "--default-background-color=00000000", f"--user-data-dir={tmp / 'edge'}",
         f"--window-size={RENDER},{RENDER}", f"--screenshot={out}", page.as_uri()],
        check=True, capture_output=True, timeout=120,
    )
    img = Image.open(out).convert("RGBA")
    if img.size != (RENDER, RENDER):
        raise SystemExit(f"Edge drew {svg.name} at {img.size}, expected {RENDER}x{RENDER}")
    return img


def scaled(img: Image.Image, size: int) -> Image.Image:
    return img.resize((size, size), Image.Resampling.LANCZOS)


def square(tile: Image.Image) -> Image.Image:
    """The tile with its rounded corners filled, for places that round it themselves."""
    bg = Image.new("RGBA", tile.size, TILE_BLUE)
    bg.alpha_composite(tile)
    return bg


def main() -> None:
    RUST_ICONS.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        tile = render(BRAND / "pocket-tile.svg", tmp)
        small = render(BRAND / "pocket-tile-small.svg", tmp)

    scaled(square(tile), 180).save(WEB / "icon-180.png")
    scaled(square(tile), 512).save(WEB / "icon-512.png")

    # Pillow picks, for each size, the closest-sized frame given, so 32/16 come from the small tile.
    web_ico = WEB / "icon.ico"
    frames = [scaled(tile, 256), scaled(tile, 64), scaled(tile, 48), scaled(small, 32), scaled(small, 16)]
    frames[0].save(web_ico, format="ICO", sizes=[f.size for f in frames], append_images=frames[1:])

    shutil.copy2(web_ico, RUST_ICONS / "icon.ico")
    scaled(tile, 512).save(RUST_ICONS / "icon.png")
    print(f"Icons written to {WEB} and {RUST_ICONS}")


if __name__ == "__main__":
    main()
