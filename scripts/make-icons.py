#!/usr/bin/env python3
"""Generate the PWA icon set from assets/img/avatar.png (pixel-bust, integer scaling).

Usage: python3 scripts/make-icons.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
AVATAR = ROOT / "assets/img/avatar.png"
OUT = ROOT / "assets/img/icons"

INDIGO = (20, 26, 46, 255)
NIGHT = (13, 17, 32, 255)
INK = (10, 14, 26, 255)
GOLD = (246, 196, 83, 255)
TEAL = (60, 200, 180, 255)


def native_bust():
    """Recover the native 22x31 pixel bust from the 4x avatar.png."""
    im = Image.open(AVATAR).convert("RGBA")
    bbox = im.getbbox()
    bust4 = im.crop(bbox)
    return bust4.resize((bust4.width // 4, bust4.height // 4), Image.NEAREST)


def make_icon(size, bust, scale, maskable=False, border=True):
    canvas = Image.new("RGBA", (size, size), INDIGO)
    # floor strip for a grounded pixel look
    floor_h = max(4, size // 16)
    canvas.paste(NIGHT, (0, size - floor_h, size, size))
    if border and not maskable:
        b = max(2, size // 32)
        canvas.paste(INK, (0, 0, size, b))
        canvas.paste(INK, (0, size - b, size, size))
        canvas.paste(INK, (0, 0, b, size))
        canvas.paste(INK, (size - b, 0, size, size))
        # gold corner pixels
        c = max(4, size // 16)
        canvas.paste(GOLD, (c, c, c + b, c + b))
        canvas.paste(GOLD, (size - c - b, c, size - c, c + b))
        canvas.paste(TEAL, (c, size - c - b, c + b, size - c))
        canvas.paste(TEAL, (size - c - b, size - c - b, size - c, size - c))
    big = bust.resize((bust.width * scale, bust.height * scale), Image.NEAREST)
    if big.width > size or big.height > size:
        raise ValueError(f"scale {scale} too big for {size}")
    x = (size - big.width) // 2
    y = (size - big.height) // 2
    if not maskable:
        y = max(0, y - floor_h // 2)
    canvas.alpha_composite(big, (x, y))
    return canvas


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    bust = native_bust()  # 22x31
    print("bust", bust.size)

    specs = [
        ("icon-96x96.png", 96, 3, False),
        ("icon-152x152.png", 152, 4, False),
        ("icon-192x192.png", 192, 6, False),
        ("icon-384x384.png", 384, 12, False),
        ("icon-512x512.png", 512, 16, False),
        ("icon-maskable-512x512.png", 512, 11, True),
        ("apple-touch-icon-180x180.png", 180, 5, False),
    ]
    for name, size, scale, maskable in specs:
        icon = make_icon(size, bust, scale, maskable=maskable)
        icon.save(OUT / name, optimize=True)
        print(name, icon.size)

    # favicons: build 32 natively (bust scale 1) then downscale to 16
    fav32 = make_icon(32, bust, 1, border=False)
    fav32.save(OUT / "favicon-32x32.png", optimize=True)
    fav16 = fav32.resize((16, 16), Image.NEAREST)
    fav16.save(OUT / "favicon-16x16.png", optimize=True)
    print("favicons 32/16 done")


if __name__ == "__main__":
    main()
