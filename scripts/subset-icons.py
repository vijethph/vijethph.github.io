#!/usr/bin/env python3
"""Subset the vendored Font Awesome webfonts to only the icons used in index.html.

Keeps the full fonts as *.full.woff2 and writes the subset to the paths referenced by
assets/vendor/fontawesome/css/all.min.css. Run again after adding/removing icon classes.

Usage:
    python3 scripts/subset-icons.py        # needs: pip install fonttools brotli
"""
import re
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
FA = ROOT / "assets/vendor/fontawesome"
CSS = FA / "css/all.min.css"
HTML = ROOT / "index.html"
FONTS = {
    "fa-solid": ("fa-solid-900.full.woff2", "fa-solid-900.woff2"),
    "fa-brands": ("fa-brands-400.full.woff2", "fa-brands-400.woff2"),
}


def used_icons():
    html = HTML.read_text(encoding="utf-8")
    import re as _re
    m = _re.search(r"<!-- @resume:projects -->([\s\S]*?)<!-- /@resume:projects -->", html)
    if m and "<button" not in m.group(1):
        raise SystemExit("index.html markers are not built yet. Run `node scripts/build.mjs` first, then subset-icons.py.")
    used = {"fa-solid": set(), "fa-brands": set()}
    for m in re.finditer(r'class="([^"]+)"', html):
        classes = m.group(1).split()
        for style in ("fa-solid", "fa-brands"):
            if style in classes:
                for cls in classes:
                    if cls.startswith("fa-") and cls not in ("fa-solid", "fa-brands", "fa-fw"):
                        used[style].add(cls[3:])
    return used


def icon_codepoints():
    """Map Font Awesome icon name -> unicode codepoint from all.min.css."""
    css = CSS.read_text(encoding="utf-8")
    mapping = {}
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel, body = m.group(1), m.group(2)
        cm = re.search(r'content\s*:\s*"\\([0-9a-fA-F]+)"', body)
        if not cm:
            continue
        cp = cm.group(1).lower()
        for name in re.findall(r"\.fa-([a-z0-9-]+)(?:::?before)?", sel):
            mapping.setdefault(name, cp)
    return mapping


def subset_font(src, dst, codepoints):
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.notdef_outline = True
    opts.recalc_bounds = True
    font = subset.load_font(str(src), opts)
    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(unicodes=sorted(int(cp, 16) for cp in codepoints))
    subsetter.subset(font)
    subset.save_font(font, str(dst), opts)


def main():
    used = used_icons()
    mapping = icon_codepoints()
    for style, (full_name, out_name) in FONTS.items():
        full = FA / "webfonts" / full_name
        out = FA / "webfonts" / out_name
        if not full.exists():
            print(f"{full_name} missing; saving current {out_name} as the full source")
            out.rename(full)
        names = sorted(used[style])
        missing = [n for n in names if n not in mapping]
        cps = sorted({mapping[n] for n in names if n in mapping})
        subset_font(full, out, cps)
        print(f"{style}: {len(names)} icons -> {len(cps)} codepoints; {full.stat().st_size} B -> {out.stat().st_size} B")
        if missing:
            print(f"  not found in Font Awesome CSS: {', '.join(missing)}")


if __name__ == "__main__":
    main()
