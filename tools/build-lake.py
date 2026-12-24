#!/usr/bin/env python3
"""Cut the drone survey of the Lingenfelder See into one picture.

  build-lake.py <drone repo>/projects/lingenfelder_see/tiles <output dir>

Tiles are 512 px, xyz numbering. The outer rim is somebody else's satellite picture and is cut away.
"""
import json, os, sys
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]
Z, X, Y = 19, 274341, 179468                                # corner tile of the survey; all positions below are z19 pixels from there
MPP = 156543.03392 * np.cos(np.radians(49.2595)) / 2 ** Z / 2
def cut(z, x0, y0, x1, y1, size):
    k = 2 ** (z - Z); a, b, c, d = (int(v * k) for v in (x0, y0, x1, y1)); im = Image.new("RGB", (c - a, d - b))
    for tx in range(a // 512, c // 512 + 1):
        for ty in range(b // 512, d // 512 + 1):
            f = f"{src}/{z}/{X * k + tx}/{Y * k + ty}.png"
            if os.path.exists(f): im.paste(Image.open(f).convert("RGB"), (tx * 512 - a, ty * 512 - b))
    if size: im = im.resize(size, Image.LANCZOS)
    a = (np.asarray(im).astype(float) / 255); g = a.mean(2, keepdims=True)      # the camera's colours are a little loud
    a = g + (a - g) * .86; a = np.clip(a, 0, 1); a = a + (a * a * (3 - 2 * a) - a) * .25
    return Image.fromarray((a * 255).round().astype("u1"))
F = (292, 292, 9660, 6710)                                  # the whole survey
W, H = F[2] - F[0], F[3] - F[1]
cut(19, *F, (2560, round(2560 * H / W))).save(f"{out}/lake.webp", quality=80, method=6)
print(json.dumps(dict(metres=round(W * MPP, 1), aspect=round(H / W, 6))))
