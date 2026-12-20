#!/usr/bin/env python3
"""Generates Android launcher icons from the shared Windows icon artwork.

Source of truth: windows/resources/app-256.png (the same artwork as the Windows
app icon / taskbar / installer).

Important Android adaptive-icon rules:
  * 108dp canvas, only ~72dp is visible and the guaranteed safe zone is a 66dp
    circle. The earlier full-bleed foreground (the whole rounded-square icon
    stretched over 108dp) was cropped by ColorOS/HarmonyOS launcher masks and
    users saw a "too large / cut off" icon.
  * We therefore extract the waveform glyph from the Windows icon and place it
    inside the 66dp safe circle on a full-bleed dark gradient background. No
    rounded-square frame in the adaptive foreground, so every mask shape
    (circle, squircle, rounded square) displays the whole glyph cleanly.
  * Legacy (API < 26) icons use a pre-composed rounded square with the same
    glyph and transparent outer margin, so they also look intentional rather
    than a raw oversized square.

Generated files:
  mipmap-*/ic_launcher.png             legacy 48dp icon (48..192 px)
  mipmap-*/ic_launcher_foreground.png  adaptive foreground (108dp, glyph only)
  mipmap-*/ic_launcher_background.png  adaptive background (108dp gradient)
  mipmap-anydpi-v26/ic_launcher.xml    adaptive icon XML
"""
import os
import shutil

from PIL import Image, ImageDraw
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID = os.path.dirname(HERE)
PROJECT = os.path.dirname(ANDROID)
SRC = os.path.join(PROJECT, "windows", "resources", "app-256.png")
BASE = os.path.join(ANDROID, "app", "src", "main", "res")
DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}
LEGACY_DP = 48
ADAPTIVE_DP = 108
# Adaptive safe circle is 66dp diameter; keep the glyph's bounding circle at 64dp.
GLYPH_DIAGONAL_DP = 64.0
LEGACY_GLYPH_WIDTH_DP = 27.0


def extract_glyph(src: Image.Image) -> Image.Image:
    """Crops the waveform + underline from the Windows icon (drops the card/border)."""
    a = np.array(src.convert("RGBA")).astype(np.float32)
    # Central region: excludes the rounded-square border and any glow at the edges.
    x0, y0, x1, y1 = 20, 20, 236, 236
    crop = a[y0:y1, x0:x1, :]
    mx = crop[:, :, :3].max(axis=2)
    # Background is dark (max channel mostly < 100; a small top-left corner glow
    # reaches ~137). The bars/underline are 210–255, so threshold above the glow.
    alpha = np.clip((mx - 140.0) / 70.0, 0.0, 1.0)
    rgba = np.zeros((crop.shape[0], crop.shape[1], 4), dtype=np.uint8)
    rgba[:, :, :3] = np.clip(crop[:, :, :3], 0, 255).astype(np.uint8)
    rgba[:, :, 3] = (alpha * 255.0).astype(np.uint8)
    ys, xs = np.where(alpha > 0.35)
    if len(xs) == 0:
        raise SystemExit("could not extract glyph from app icon")
    bx0, bx1 = int(xs.min()), int(xs.max()) + 1
    by0, by1 = int(ys.min()), int(ys.max()) + 1
    return Image.fromarray(rgba[by0:by1, bx0:bx1], "RGBA")


def gradient_bg(size: int) -> Image.Image:
    """Vertical dark blue-black gradient sampled from the Windows icon."""
    top = np.array([29, 44, 67], dtype=np.float32)
    bottom = np.array([7, 10, 17], dtype=np.float32)
    ys = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    col = top[None, :] * (1.0 - ys) + bottom[None, :] * ys
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[:, :, :3] = np.clip(col[:, None, :], 0, 255).astype(np.uint8)
    arr[:, :, 3] = 255
    return Image.fromarray(arr, "RGBA")


def place_glyph(canvas: Image.Image, glyph: Image.Image, target_w: int, target_h: int | None = None) -> None:
    gw, gh = glyph.size
    if target_h is None:
        target_h = max(1, int(round(gh * target_w / gw)))
    g = glyph.resize((max(1, target_w), max(1, target_h)), Image.LANCZOS)
    x = (canvas.width - g.width) // 2
    y = (canvas.height - g.height) // 2
    canvas.alpha_composite(g, (x, y))


def rounded_mask(size: int, radius: int) -> Image.Image:
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return m


def main():
    if not os.path.isfile(SRC):
        raise SystemExit(f"missing shared icon: {SRC}")
    src = Image.open(SRC).convert("RGBA")
    if src.size != (256, 256):
        src = src.resize((256, 256), Image.LANCZOS)
    glyph = extract_glyph(src)
    print("glyph extracted:", glyph.size)

    # Glyph bounding circle <= GLYPH_DIAGONAL_DP (safe zone 66dp).
    diag = (glyph.width ** 2 + glyph.height ** 2) ** 0.5
    adaptive_w_dp = GLYPH_DIAGONAL_DP * glyph.width / diag
    adaptive_h_dp = GLYPH_DIAGONAL_DP * glyph.height / diag
    print(f"adaptive glyph: {adaptive_w_dp:.1f} x {adaptive_h_dp:.1f} dp (safe circle 66dp)")

    for density, scale in DENSITIES.items():
        d = os.path.join(BASE, f"mipmap-{density}")
        os.makedirs(d, exist_ok=True)

        # --- Adaptive foreground: transparent 108dp canvas, glyph inside safe circle.
        fg_px = int(round(ADAPTIVE_DP * scale))
        fg = Image.new("RGBA", (fg_px, fg_px), (0, 0, 0, 0))
        place_glyph(fg, glyph, int(round(adaptive_w_dp * scale)), int(round(adaptive_h_dp * scale)))
        fg.save(os.path.join(d, "ic_launcher_foreground.png"), "PNG")

        # --- Adaptive background: full-bleed gradient.
        bg = gradient_bg(fg_px)
        bg.save(os.path.join(d, "ic_launcher_background.png"), "PNG")

        # --- Legacy icon: dark rounded square (44dp inside 48dp canvas so launchers
        # that don't mask still get a safe transparent margin) + glyph.
        legacy_px = int(round(LEGACY_DP * scale))
        margin = max(1, int(round(2 * scale)))
        card_px = legacy_px - 2 * margin
        legacy = Image.new("RGBA", (legacy_px, legacy_px), (0, 0, 0, 0))
        card = gradient_bg(card_px)
        card.putalpha(rounded_mask(card_px, max(2, int(round(11 * scale)))))
        legacy.alpha_composite(card, (margin, margin))
        g = glyph.resize(
            (max(1, int(round(LEGACY_GLYPH_WIDTH_DP * scale))),
             max(1, int(round(LEGACY_GLYPH_WIDTH_DP * scale * glyph.height / glyph.width)))),
            Image.LANCZOS,
        )
        legacy.alpha_composite(g, ((legacy_px - g.width) // 2, (legacy_px - g.height) // 2))
        legacy.save(os.path.join(d, "ic_launcher.png"), "PNG")

    anydpi26 = os.path.join(BASE, "mipmap-anydpi-v26")
    os.makedirs(anydpi26, exist_ok=True)
    with open(os.path.join(anydpi26, "ic_launcher.xml"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '    <background android:drawable="@mipmap/ic_launcher_background" />\n'
            '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
            '</adaptive-icon>\n'
        )

    # The old hand-drawn vector bars would shadow the PNGs on API < 26.
    old_vector = os.path.join(BASE, "drawable", "ic_launcher_foreground.xml")
    if os.path.isfile(old_vector):
        os.remove(old_vector)
    old_anydpi = os.path.join(BASE, "mipmap-anydpi")
    if os.path.isdir(old_anydpi):
        shutil.rmtree(old_anydpi)

    # Preview helpers (not shipped): circle / squircle / legacy.
    pv = os.path.join(PROJECT, "_tmp")
    os.makedirs(pv, exist_ok=True)
    fg = Image.open(os.path.join(BASE, "mipmap-xxxhdpi", "ic_launcher_foreground.png")).convert("RGBA")
    bg = Image.open(os.path.join(BASE, "mipmap-xxxhdpi", "ic_launcher_background.png")).convert("RGBA")
    full = bg.copy()
    full.alpha_composite(fg)
    for name, mask in [
        ("circle", lambda s: Image.new("L", (s, s), 0)),
        ("rounded", lambda s: rounded_mask(s, int(s * 0.22))),
    ]:
        m = mask(full.width)
        if name == "circle":
            ImageDraw.Draw(m).ellipse((0, 0, full.width - 1, full.height - 1), fill=255)
        out = Image.new("RGBA", full.size, (0, 0, 0, 0))
        out.paste(full, (0, 0), m)
        out.save(os.path.join(pv, f"icon-preview-{name}.png"))
    Image.open(os.path.join(BASE, "mipmap-xxxhdpi", "ic_launcher.png")).save(os.path.join(pv, "icon-preview-legacy.png"))
    print("icons generated from", SRC, "->", BASE)


if __name__ == "__main__":
    main()
