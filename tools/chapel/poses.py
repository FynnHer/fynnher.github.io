#!/usr/bin/env python3
"""Camera positions and view directions out of what `scan` printed.   poses.py <photo dir> <scan.log> <poses.txt>"""
import os, re, sys
import numpy as np

photos, log, out = sys.argv[1:]; names = sorted(os.listdir(photos)); s = open(log, errors="ignore").read(); i = s.index("done poses"); s = s[i:s.index("\n", i)]
n = r"(-?[\d.]+(?:e-?\d+)?)"; three = ", ".join([n] * 3); rows = []
for k, *v in re.findall(rf"(\d+): RealityFoundation\.PhotogrammetrySession\.Pose\(translation: SIMD3<Float>\({three}\), rotation: simd_quatf\(real: {n}, imag: SIMD3<Float>\({three}\)\)", s):
    x, y, z, w, *q = map(float, v); q, d = np.array(q), np.array([0, 0, -1.]); rows.append((names[int(k)], x, y, z, *(d + 2 * np.cross(q, np.cross(q, d) + w * d)).round(6)))
open(out, "w").write("\n".join(" ".join(map(str, r)) for r in sorted(rows))); print(len(rows), "of", len(names), "photos placed")
