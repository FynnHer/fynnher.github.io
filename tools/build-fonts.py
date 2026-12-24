#!/usr/bin/env python3
"""Subset the text fonts and turn Craybond's 8x8 bitmap font into a webfont.

  build-fonts.py <dir with FiraSans-*.ttf> <craybond-os repo> <output dir>
"""
import re, subprocess, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

src, kernel, out = sys.argv[1:4]
for f in sys.argv[4:] or ["FiraSans-Regular", "FiraSans-Italic", "FiraSans-Medium", "FiraSans-SemiBold"]:
    subprocess.run([sys.executable, "-m", "fontTools.subset", f"{src}/{f}.ttf", "--unicodes=U+20-7E,U+A0-FF,U+2013,U+2014,U+2018-201E,U+2026,U+2192,U+2197,U+00D7,U+2212,U+202F",
                    "--layout-features=kern,liga,lnum,tnum,onum,pnum,mark", "--flavor=woff2", f"--output-file={out}/{f}.woff2"], check=True)

rows = {ord(c[-1]): row for c, row in re.findall(r"\['(\\?.)'\]\s*=\s*\{([^}]*)\}", open(f"{kernel}/kernel/graph/font8x8_basic.h").read())}
P = 128                                                     # font units per pixel; the last row hangs below the baseline
glyphs, cmap, names = {}, {}, [".notdef"]
glyphs[".notdef"] = TTGlyphPen(None).glyph()
for code, row in sorted(rows.items()):
    pen = TTGlyphPen(None)
    for y, bits in enumerate(int(b, 0) for b in row.replace(" ", "").strip(",").split(",")):
        x = 0
        while x < 8:                                        # one rectangle per horizontal run
            n = 0
            while x + n < 8 and bits >> (7 - x - n) & 1: n += 1
            if n:
                x0, x1, y0, y1 = x * P, (x + n) * P, (6 - y) * P, (7 - y) * P
                pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()
            x += n or 1
    name = f"u{code:04X}"; names.append(name); cmap[code] = name; glyphs[name] = pen.glyph()
fb = FontBuilder(8 * P, isTTF=True)
fb.setupGlyphOrder(names); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({n: (8 * P, 0) for n in names})
fb.setupHorizontalHeader(ascent=7 * P, descent=-P)
fb.setupNameTable(dict(familyName="Craybond", styleName="Regular"))
fb.setupOS2(sTypoAscender=7 * P, sTypoDescender=-P, usWinAscent=7 * P, usWinDescent=P); fb.setupPost(isFixedPitch=1)
fb.font.flavor = "woff2"; fb.save(f"{out}/Craybond.woff2")
print(len(cmap), "glyphs from font8x8_basic.h")
