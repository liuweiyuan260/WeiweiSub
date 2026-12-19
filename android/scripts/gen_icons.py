#!/usr/bin/env python3
"""Generates the WeiweiSub Android launcher icon (vector drawables)."""
import os

BASE = os.path.join(os.path.dirname(__file__), "..", "app", "src", "main", "res")


def rr(x, y, w, h, r=3.0):
    return (
        f"M{x + r:.1f},{y:.1f} L{x + w - r:.1f},{y:.1f} Q{x + w:.1f},{y:.1f} {x + w:.1f},{y + r:.1f} "
        f"L{x + w:.1f},{y + h - r:.1f} Q{x + w:.1f},{y + h:.1f} {x + w - r:.1f},{y + h:.1f} "
        f"L{x + r:.1f},{y + h:.1f} Q{x:.1f},{y + h:.1f} {x:.1f},{y + h - r:.1f} "
        f"L{x:.1f},{y + r:.1f} Q{x:.1f},{y:.1f} {x + r:.1f},{y:.1f} Z"
    )


BARS = [
    (30, 42, 8, 24, "#FFFFFF"),
    (42, 31, 8, 46, "#5EEAD4"),
    (54, 22, 8, 64, "#7C5CFF"),
    (66, 33, 8, 42, "#5EEAD4"),
    (78, 44, 8, 20, "#FFFFFF"),
]


def paths():
    return "\n".join(
        f'    <path android:fillColor="{c}" android:pathData="{rr(x, y, w, h)}" />'
        for (x, y, w, h, c) in BARS
    )


def main():
    fg = f'''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
{paths()}
</vector>
'''
    legacy = f'''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#0E1118" android:pathData="{rr(0, 0, 108, 108, 24.0)}" />
    <path android:fillColor="#151B29" android:pathData="{rr(4, 4, 100, 100, 20.0)}" />
{paths()}
</vector>
'''
    adaptive = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
'''
    for d in ("drawable", "mipmap-anydpi-v26", "mipmap-anydpi"):
        os.makedirs(os.path.join(BASE, d), exist_ok=True)
    with open(os.path.join(BASE, "drawable", "ic_launcher_foreground.xml"), "w", encoding="utf-8") as f:
        f.write(fg)
    with open(os.path.join(BASE, "mipmap-anydpi", "ic_launcher.xml"), "w", encoding="utf-8") as f:
        f.write(legacy)
    with open(os.path.join(BASE, "mipmap-anydpi-v26", "ic_launcher.xml"), "w", encoding="utf-8") as f:
        f.write(adaptive)
    print("icons written to", BASE)


if __name__ == "__main__":
    main()
