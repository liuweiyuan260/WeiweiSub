#!/usr/bin/env python3
"""Generate windows/resources/app.ico from the WeiweiSub brand mark (see web/assets/logo-mark.svg)."""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "resources", "app.ico")

S = 512  # design canvas (64 * 8)
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))


def rrect(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def gradient_rect(size, c0, c1, horizontal=False):
    w, h = size
    g = Image.new("RGBA", size)
    px = g.load()
    for y in range(h):
        for x in range(w):
            t = (x / max(1, w - 1)) if horizontal else (y / max(1, h - 1))
            px[x, y] = (
                int(c0[0] + (c1[0] - c0[0]) * t),
                int(c0[1] + (c1[1] - c0[1]) * t),
                int(c0[2] + (c1[2] - c0[2]) * t),
                255,
            )
    return g


# Background rounded square with vertical gradient #161F30 -> #080B12.
bg = gradient_rect((S, S), (0x16, 0x1F, 0x30), (0x08, 0x0B, 0x12))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(17 / 64 * S), fill=255)
img.paste(bg, (0, 0), mask)

# Teal glow in the top-left.
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse([-int(0.10 * S), -int(0.14 * S), int(0.72 * S), int(0.62 * S)], fill=(94, 234, 212, 70))
gd.ellipse([int(0.10 * S), -int(0.05 * S), int(0.95 * S), int(0.65 * S)], fill=(124, 140, 255, 40))
glow = glow.filter(ImageFilter.GaussianBlur(int(0.10 * S)))
glow.putalpha(Image.composite(glow.getchannel("A"), Image.new("L", (S, S), 0), mask))
img = Image.alpha_composite(img, glow)

# Subtle rim.
rim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rd = ImageDraw.Draw(rim)
rd.rounded_rectangle([2, 2, S - 3, S - 3], radius=int(17 / 64 * S), outline=(255, 255, 255, 70), width=4)
img = Image.alpha_composite(img, rim)

# Waveform bars (teal -> indigo gradient), matching the SVG geometry.
bars = [  # x, y, w, h (in 64 units)
    (9.2, 21.5, 4.2, 9.0),
    (16.2, 18.0, 4.2, 16.0),
    (23.2, 13.5, 4.2, 25.0),
    (30.2, 10.0, 4.2, 32.0),
    (37.2, 14.5, 4.2, 23.0),
    (44.2, 18.5, 4.2, 15.0),
    (51.2, 22.0, 4.2, 8.0),
]
u = S / 64.0
for i, (x, y, w, h) in enumerate(bars):
    t = i / (len(bars) - 1)
    col = (
        int(0x5E + (0x7C - 0x5E) * t),
        int(0xEA + (0x8C - 0xEA) * t),
        int(0xD4 + (0xFF - 0xD4) * t),
        255,
    )
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(
        [int(x * u), int(y * u), int((x + w) * u), int((y + h) * u)],
        radius=int(w * u / 2), fill=col,
    )
    img = Image.alpha_composite(img, layer)

# Caption lines.
line = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ld = ImageDraw.Draw(line)
ld.rounded_rectangle([int(13.5 * u), int(43.5 * u), int((13.5 + 37) * u), int((43.5 + 4.2) * u)],
                     radius=int(2.1 * u), fill=(246, 248, 252, 245))
ld.rounded_rectangle([int(13.5 * u), int(51.0 * u), int((13.5 + 23) * u), int((51.0 + 4.2) * u)],
                     radius=int(2.1 * u), fill=(127, 227, 230, 230))
img = Image.alpha_composite(img, line)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
img.save(OUT, format="ICO", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)])
img.resize((256, 256), Image.LANCZOS).save(os.path.join(os.path.dirname(OUT), "app-256.png"))
print("wrote", OUT, os.path.getsize(OUT), "bytes")
