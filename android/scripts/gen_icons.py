#!/usr/bin/env python3
"""Generates the Android launcher icons from the shared Windows app icon.

Source of truth: windows/resources/app-256.png (the same artwork used for the
Windows .ico / taskbar icon). Generates:
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png  (legacy launcher)
  - mipmap-*/ic_launcher_foreground.png                      (adaptive foreground)
  - mipmap-anydpi-v26/ic_launcher.xml                        (adaptive icon)
The old hand-drawn vector bars (drawable/ic_launcher_foreground.xml and
mipmap-anydpi/ic_launcher.xml) are removed so pre-26 devices use the PNGs and
API 26+ uses the adaptive icon.
"""
import os
import shutil

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID = os.path.dirname(HERE)
PROJECT = os.path.dirname(ANDROID)
SRC = os.path.join(PROJECT, "windows", "resources", "app-256.png")
BASE = os.path.join(ANDROID, "app", "src", "main", "res")
DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}
LEGACY_DP = 48
ADAPTIVE_DP = 108
FOREGROUND_ICON_DP = 108  # full-bleed: launcher mask crops the rounded corners; artwork fits the safe circle


def resize_rgba(im: Image.Image, size: int) -> Image.Image:
    return im.resize((size, size), Image.LANCZOS)


def main():
    if not os.path.isfile(SRC):
        raise SystemExit(f"missing shared icon: {SRC}")
    src = Image.open(SRC).convert("RGBA")
    if src.size != (256, 256):
        src = src.resize((256, 256), Image.LANCZOS)

    for density, scale in DENSITIES.items():
        d = os.path.join(BASE, f"mipmap-{density}")
        os.makedirs(d, exist_ok=True)

        # Legacy icon: 48dp (48..192 px), full artwork (rounded square).
        legacy_px = int(round(LEGACY_DP * scale))
        resize_rgba(src, legacy_px).save(os.path.join(d, "ic_launcher.png"), "PNG")

        # Adaptive foreground: 108dp canvas, transparent, icon centred at 84dp.
        canvas_px = int(round(ADAPTIVE_DP * scale))
        icon_px = int(round(FOREGROUND_ICON_DP * scale))
        canvas = Image.new("RGBA", (canvas_px, canvas_px), (0, 0, 0, 0))
        icon = resize_rgba(src, icon_px)
        off = (canvas_px - icon_px) // 2
        canvas.alpha_composite(icon, (off, off))
        canvas.save(os.path.join(d, "ic_launcher_foreground.png"), "PNG")

    # Adaptive icon (API 26+): dark background matching the Windows icon + foreground.
    anydpi26 = os.path.join(BASE, "mipmap-anydpi-v26")
    os.makedirs(anydpi26, exist_ok=True)
    with open(os.path.join(anydpi26, "ic_launcher.xml"), "w", encoding="utf-8", newline="\n") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '    <background android:drawable="@color/ic_launcher_background" />\n'
            '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
            '</adaptive-icon>\n'
        )

    # Remove the old hand-drawn vector icon resources: anydpi would shadow the
    # new PNGs on API < 26, and the old vector foreground is no longer referenced.
    old_vector = os.path.join(BASE, "drawable", "ic_launcher_foreground.xml")
    if os.path.isfile(old_vector):
        os.remove(old_vector)
    old_anydpi = os.path.join(BASE, "mipmap-anydpi")
    if os.path.isdir(old_anydpi):
        shutil.rmtree(old_anydpi)

    print("icons generated from", SRC, "->", BASE)


if __name__ == "__main__":
    main()
