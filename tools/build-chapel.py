#!/usr/bin/env python3
"""Turn the photogrammetry of the chapel into what the page shows.

  build-chapel.py <photo dir> <poses.txt> <dir with pos.f32 uv.f32 tri.u32> <texture.png> <output dir> <x> <z> <radius> <first photo to show>

x, z and radius, in the units of the model, say what stays: a circle around the chapel. Everything else goes, also from the texture,
because people were standing next to the path.

The model comes from Apple's PhotogrammetrySession (macOS), see tools/chapel/:
  scan <photo dir> <out> <checkpoints> medium > scan.log ; poses.py <photo dir> scan.log poses.txt ; dump <model.usdz> <dir>

  chapel.bin    JSON header, then per vertex: int16x3 position, uint16 photo after which it is there, uint16x2 texture; triangles; the flight
  chapel.webp   the texture
"""
import os, sys
import numpy as np
import scenepack
from PIL import Image, ImageDraw, ImageFilter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

photos, poses, src, tex, out = sys.argv[1:6]; cx, cz, R = map(float, sys.argv[6:9]); start = sys.argv[9]
L = [l.split() for l in open(poses) if l.strip()]; L.sort(key=lambda l: l[0]); names = [l[0] for l in L]
C = np.array([[float(x) for x in l[1:4]] for l in L]); D = np.array([[float(x) for x in l[4:7]] for l in L])
def gps(n):
    g = Image.open(os.path.join(photos, n)).getexif().get_ifd(0x8825); d = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600; return d(g[2]), d(g[4]), float(g[6])
G = np.array([gps(n) for n in names]); lat0 = G[:, 0].mean()
E = np.stack([(G[:, 1] - G[:, 1].mean()) * 111320 * np.cos(np.radians(lat0)), G[:, 2] - G[:, 2].mean(), -(G[:, 0] - G[:, 0].mean()) * 111320], 1)      # east, up, south in metres
def fit(A, B):                                              # similarity transform A -> B (Umeyama)
    a, b = A.mean(0), B.mean(0); U, S, Vt = np.linalg.svd((B - b).T @ (A - a) / len(A)); W = np.eye(3); W[2, 2] = np.sign(np.linalg.det(U @ Vt)); Q = U @ W @ Vt; s = np.trace(np.diag(S) @ W) / ((A - a) ** 2).sum(1).mean(); return s, Q, b - s * Q @ a
keep = np.ones(len(C), bool)
for _ in range(5): s, Q, t = fit(C[keep], E[keep]); err = np.linalg.norm(s * C @ Q.T + t - E, axis=1); keep = err < max(3 * np.median(err), .1)
print(f"{len(C)} camera positions, scale {s:.3f}, median error {np.median(err):.2f} m")
P = np.fromfile(src + "/pos.f32", "f4").reshape(-1, 3) @ Q.T * s + t; UV = np.fromfile(src + "/uv.f32", "f4").reshape(-1, 2); T = np.fromfile(src + "/tri.u32", "u4").reshape(-1, 3).astype(int); C = C @ Q.T * s + t; D = D @ Q.T
here = np.array([n >= start for n in names]); C, D = C[here], D[here]         # only the flight around the chapel
mid = s * Q @ np.array([cx, 0, cz]) + t; R *= s
g = P[np.hypot(P[:, 0] - mid[0], P[:, 2] - mid[2]) < 9]; mid[1] = np.percentile(g[:, 1], 20); P -= mid; C -= mid; o = [lat0 - mid[2] / 111320, G[:, 1].mean() + mid[0] / 111320 / np.cos(np.radians(lat0)), G[:, 2].mean() + mid[1]]; print(len(C), "photos shown, circle of", round(R, 1), "m")
r = np.hypot(P[:, 0], P[:, 2]); T = T[(r[T] < R).all(1)]
# loose pieces floating in the air go
_, w = np.unique((P * 200).round().astype(int), axis=0, return_inverse=True); w = w.ravel(); n = w.max() + 1; e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]]]); k, lab = connected_components(coo_matrix((np.ones(len(e)), (w[e[:, 0]], w[e[:, 1]])), (n, n)), False); c = np.bincount(lab[w[T[:, 0]]], minlength=k); T = T[c[lab[w[T[:, 0]]]] > len(T) * .01]
used, T = np.unique(T, return_inverse=True); T = T.reshape(-1, 3); P, UV = P[used], UV[used]; print(len(P), "vertices", len(T), "triangles")
# when had the drone seen enough of it? Seen means in the picture, facing it, and nothing in front (a coarse depth picture of every camera);
# near and frontal pictures count more, and enough is 40 % of everything that place ever got
N = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); [np.add.at(N, T[:, i], f) for i in range(3)]; N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
W = np.zeros((len(C), len(P)), 'f4'); cen = P[T].mean(1); S = np.concatenate([cen, P])
for i in range(len(C)):
    d = D[i] / np.linalg.norm(D[i]); x = np.cross(d, [0, 1, 0]); x /= max(np.linalg.norm(x), 1e-6); y = np.cross(x, d); q = S - C[i]; z = q @ d; ok = z > .3; u = np.where(ok, q @ x / np.maximum(z, .3), 9); vv = np.where(ok, q @ y / np.maximum(z, .3), 9); ins = ok & (abs(u) < .72) & (abs(vv) < .54)
    gx = ((u + .72) / 1.44 * 56).astype(int).clip(0, 55); gy = ((vv + .54) / 1.08 * 42).astype(int).clip(0, 41); Z = np.full((56, 42), 1e9); np.minimum.at(Z, (gx[ins], gy[ins]), z[ins])
    face = ((C[i] - P) * N).sum(1) / np.maximum(z[len(cen):], .3); W[i] = np.where((ins & (z < Z[gx, gy] * 1.06 + .35))[len(cen):], np.maximum(face, 0) ** 2 / np.maximum(z[len(cen):], 1) ** 2, 0)
S = W.cumsum(0); seen = S[-1] > 0; first = (S < S[-1] * .4).sum(0).astype(float); print("never seen", (~seen).mean().round(3))
tree = cKDTree(P[seen]); first = first[seen][tree.query(P, 12)[1]].mean(1); print("done after", {q: round(np.quantile(first, q) / len(C), 2) for q in (.05, .25, .5, .75, .95)})
scale = np.abs(P).max(); V = np.zeros(len(P), dtype=[("p", "<i2", 3), ("w", "<u2"), ("uv", "<u2", 2)]); V["p"] = np.round(P / scale * 32767); V["w"] = np.round(first / len(C) * 65535); V["uv"] = np.round(np.clip(np.stack([UV[:, 0], 1 - UV[:, 1]], 1), 0, 1) * 65535)
order = np.argsort(first[T].min(1), kind="stable"); T = T[order].astype("<u4")
F = np.concatenate([C, D], 1).astype("<f4")
scenepack.write(out + "/chapel.bin", dict(scale=round(float(scale), 4), photos=len(C), radius=R, origin=[round(float(v), 8) for v in o]), V, T, F.tobytes())
im = Image.open(tex).convert("RGB").resize((4096, 4096), Image.LANCZOS); mask = Image.new("L", im.size); dr = ImageDraw.Draw(mask)
for tri in np.stack([UV[:, 0], 1 - UV[:, 1]], 1)[T] * 4096: dr.polygon([tuple(p) for p in tri], fill=255)
mask = mask.filter(ImageFilter.MaxFilter(9)); Image.composite(im, Image.new("RGB", im.size, (120, 118, 100)), mask).resize((2048, 2048), Image.LANCZOS).save(out + "/chapel.webp", quality=82, method=6)
print({f: os.path.getsize(f"{out}/{f}") // 1024 for f in ("chapel.bin", "chapel.webp")}, "KB")
