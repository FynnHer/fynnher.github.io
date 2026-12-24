#!/usr/bin/env python3
"""The hill around the chapel for the first screen.

  build-hill.py <photo dir> <scan.log> <dir with pos.f32 uv.f32 tri.u32> <last photo with good light> <assets/scene> [triangles] [work dir]

Run build-chapel.py first; same tools as there for the model. The shape comes from all photos. The colours come only from
photos up to <last photo with good light>, because later ones were taken after sunset. The photos are laid onto the model here
and not by Apple's tool: it also takes out whoever was walking around, and close to the camera a metre gets more pixels.
Our van and the landing pad stood there the whole time, and some people stayed where they were. Those are painted over with
the ground next to them (GONE). LOOK AT top.png IN THE WORK DIR BEFORE PUBLISHING.

Needs: numpy scipy pillow numba xatlas fast-simplification
  hill.bin                 see scenepack.py; the extra column is the height above the ground in cm
  hill.avif, hill-s.avif   the texture, and a smaller one for phones
"""
import os, sys, time
from concurrent.futures import ThreadPoolExecutor
import fast_simplification, numpy as np, xatlas
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import ConvexHull, cKDTree
import scenepack
from hillbake import colours, poses, ready, refine, surface

photos, log, src, until, out = sys.argv[1:6]; MANY = int(sys.argv[6]) if len(sys.argv) > 6 else 80000; work = sys.argv[7] if len(sys.argv) > 7 else src; R, N = 66, 4096; t0 = time.time()
GONE = [
    # x0 z0 x1 z1 in metres from the chapel, x to the east and z to the south, and where to copy the ground from
    ((27.3, 10.9, 31.1, 17.6), (-.4, -7)), ((16.6, 6, 21.1, 12.3), (-7.5, -.5)), ((14.5, 9, 16.7, 11.4), (-4.2, 0)),                                          # van, landing pad, hose
    ((-6.3, -6.4, -4.2, -4.8), (-.6, 9)), ((-6.9, -4.9, -4.2, -3.6), (-.2, 7.6)), ((-7.4, -3.7, -4, -2.5), (.2, 7.4)), ((-7.6, -2.6, -4, 1), (.3, 4.7)),
    ((-5, .9, -1.2, 2.9), (0, 2)), ((.3, .8, 1.6, 1.9), (0, 1.5)), ((4.2, -.6, 5.4, .5), (0, 1.6)), ((-9.2, -3.9, -6.7, -.7), (.5, 6)), ((-9.2, -.7, -6.7, 2.1), (.42, 3.3)), ((-6.1, 7, -4.2, 9.3), (6, -.6)),       # people at the chapel, some of them on the bench
    ((-6.9, 5.4, -6, 6.9), (-.65, -1.7)), ((-1.8, 8.1, -.4, 9.3), (2.2, -.6)), ((-.9, 9.9, 1, 11), (2.6, .9)), ((-7.6, 1.3, -6.3, 2.8), (.25, 1.9)), ((-6.1, 5.8, -5, 7.1), (.7, -1.8)), ((.6, 9.9, 2.2, 11.2), (1.2, -2.6)), ((2.2, 10, 4.1, 12.3), (3.4, -1.6)), ((21.3, 7.8, 23.2, 9.9), (-9, -1)),
    ((27.7, 38.6, 30, 40.3), (.1, -3.2)), ((27, 43.1, 30, 47), (.9, -9.5)), ((23.2, 53.7, 25.5, 55.8), (-2.9, 2.6)), ((-24.2, 50.2, -21.4, 54), (-2.2, -6)), ((19.2, -58.2, 20.8, -55.6), (.3, 3.6)),                                          # and on the path
    ((-22.2, 2.9, -18.5, 7.1), (-1, 4.4)),                              # bare rock that looked like a deer from the front
]
say = lambda *a: print(round(time.time() - t0), *a, flush=True); rng = np.random.default_rng(0)
P = np.fromfile(src + "/pos.f32", "f4").reshape(-1, 3).astype(float); T = np.fromfile(src + "/tri.u32", "u4").reshape(-1, 3).astype(int)
_, first, w = np.unique((P * 1000).round().astype(int), axis=0, return_index=True, return_inverse=True); P = P[first]; T = w.ravel()[T]; T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]

# --- onto the chapel: first by GPS, then by shape
h, C, _, _ = scenepack.read(out + "/chapel.bin"); C = C["p"] / 32767 * h["scale"]; o = h["origin"]; cams = poses(log, photos)
def gps(n): g = Image.open(os.path.join(photos, n)).getexif().get_ifd(0x8825); d = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600; return (d(g[4]) - o[1]) * 111320 * np.cos(np.radians(o[0])), float(g[6]) - o[2], -(d(g[2]) - o[0]) * 111320
def fit(A, B): a, b = A.mean(0), B.mean(0); U, s, Vt = np.linalg.svd((B - b).T @ (A - a) / len(A)); D = np.eye(3); D[2, 2] = np.sign(np.linalg.det(U @ Vt)); Q = U @ D @ Vt; k = np.trace(np.diag(s) @ D) / ((A - a) ** 2).sum(1).mean(); return k, Q, b - k * Q @ a
def move(s, Q, t): global P, cams; P = s * P @ Q.T + t; cams = [(n, s * Q @ c + t, Q @ Rm) for n, c, Rm in cams]
def scatter(T, n): a = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1); i = rng.choice(len(T), n, p=a / a.sum()); return (P[T[i]] * rng.dirichlet([1, 1, 1], n)[..., None]).sum(1)
E = np.array([gps(c[0]) for c in cams]); high = E[:, 1] > 25; move(*fit(np.array([c[1] for c in cams])[high], E[high]))
H = scatter(T[(np.hypot(P[T][..., 0], P[T][..., 2]) < 16).all(1)], 60000); k = C[np.hypot(C[:, 0], C[:, 2]) < 10]; k = k[rng.choice(len(k), 8000)]; s, Q, t = 1, np.eye(3), np.zeros(3)
for _ in range(80): d, j = cKDTree(s * H @ Q.T + t).query(k); g = d < np.quantile(d, .7); s, Q, t = fit(H[j[g]], k[g])
move(s, Q, t); say("fits the chapel: scale %.4f, moved %s m, median distance %.2f m" % (s, t.round(2), np.median(d))); assert np.median(d) < .25

# --- cut out, nothing floats, simplify
T = T[(np.hypot(P[T][..., 0], P[T][..., 2]) < R + 6).all(1)]; e = np.concatenate([T[:, :2], T[:, 1:]]); _, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(P),) * 2), False); c = np.bincount(lab[T[:, 0]]); T = T[c[lab[T[:, 0]]] > len(T) * .01]
used, T = np.unique(T, return_inverse=True); P = P[used]; T = T.reshape(-1, 3); n = len(T)
if n > MANY: P, T = fast_simplification.simplify(P.astype("f4"), T.astype("i4"), target_count=MANY, agg=4); P = P.astype(float); T = T.astype(int)
say(n, "triangles, simplified to", len(T)); gold = refine(P, T, [c for c in cams if c[0][:len(until)] <= until and c[1][1] > 25 and np.hypot(c[1][0], c[1][2]) < R + 45], photos, log=say); whole = P.copy(), T.copy()

# --- the good chapel takes the place of the coarse one: a box around the walls and roofs
B = C[(C[:, 1] > 2.6) & (np.hypot(C[:, 0], C[:, 2]) < 9.5)][:, [0, 2]]; hull = B[ConvexHull(B).vertices]; best = None
for ang in np.radians(np.arange(0, 90, .5)):
    m = np.array([[np.cos(ang), np.sin(ang)], [-np.sin(ang), np.cos(ang)]]); v = hull @ m.T; a, b = v.min(0), v.max(0)
    if best is None or np.prod(b - a) < best[0]: best = (np.prod(b - a), ang, (a + b) / 2 @ m, (b - a) / 2)
_, ang, mid, half = best; box = [*mid, *half, ang]
def outside(p): d = p[..., [0, 2]] - mid; u = np.stack([d[..., 0] * np.cos(ang) + d[..., 1] * np.sin(ang), -d[..., 0] * np.sin(ang) + d[..., 1] * np.cos(ang)], -1); return (np.abs(u) - half).max(-1)
def inside(X, b): return np.minimum(np.minimum(X[:, 0] - b[0], b[2] - X[:, 0]), np.minimum(X[:, 2] - b[1], b[3] - X[:, 2]))
ground = np.median(C[(outside(C) > .3) & (outside(C) < 1.2)][:, 1])
for b, _ in GONE:                                          # flat ground instead of what stood there
    d = inside(P, b); g = d > 0; ring = (d > -1.2) & ~g; M = np.c_[P[ring][:, [0, 2]], np.ones(ring.sum())]; y = P[ring][:, 1]; low = y < np.median(y) + .3; k = np.linalg.lstsq(M[low], y[low], rcond=None)[0]; P[g, 1] = np.c_[P[g][:, [0, 2]], np.ones(g.sum())] @ k
V = P[T]; T = T[~((outside(V) < .5).any(1) & (V[..., 1] > ground + .35).any(1)) & (outside(V.mean(1)) > -.1)]; T = T[(np.hypot(P[T][..., 0], P[T][..., 2]) < R).all(1)]; used, T = np.unique(T, return_inverse=True); P = P[used]; T = T.reshape(-1, 3)

# --- unfold it; near the chapel a metre gets more pixels
r = np.hypot(P[:, 0], P[:, 2]); near = np.r_[0, 2, -2]; atlas = xatlas.Atlas(); atlas.add_mesh((near + (P - near) / (1 + (np.maximum(r - 18, 0) / 38) ** 2)[:, None] ** .75).astype("f4"), T.astype("u4"))
a, b = xatlas.ChartOptions(), xatlas.PackOptions(); a.max_iterations, a.max_cost, b.resolution, b.padding = 1, 4, N, 5; atlas.generate(a, b); v, T, UV = atlas[0]; P, T = P[v], T.astype(int); say(atlas.chart_count, "pieces,", len(P), "points,", len(T), "triangles")

# --- colours
at, X, n, of = surface(P, UV, T, N); kit = ready(*whole, gold, photos, X, n, log=say); c, many = colours(kit, X, n); say("no photo sees %.1f %%" % ((many == 0).mean() * 100))
bad, good = np.flatnonzero(many == 0), np.flatnonzero(many > 1)[::15]; c[bad] = c[good][cKDTree(X[good]).query(X[bad], 6)[1]].mean(1) * .55        # the dark undersides
tree = cKDTree(whole[0][:, [0, 2]])
for b, (sx, sz) in GONE:
    d = inside(X, b); i = np.flatnonzero(d > -.35); Y = X[i] + [sx, 0, sz]; Y[:, 1] = whole[0][tree.query(Y[:, [0, 2]], 4)[1], 1].mean(1); f = np.clip(d[i] / .35 + 1, 0, 1)[:, None]; c[i] = c[i] * (1 - f) + colours(kit, Y, n[i])[0] * f
s = np.abs(P).max(); F = np.zeros(len(P), scenepack.POINT); F["p"] = np.round(P / s * 32767); F["uv"] = np.round(UV.clip(0, 1) * 65535); tree = cKDTree(P[:, [0, 2]])
near = tree.query_ball_point(P[:, [0, 2]], 4); low = np.array([P[k, 1].min() for k in near]); low = np.array([low[k].mean() for k in near]); F["w"] = np.clip((P[:, 1] - low) * 100, 0, 65535)
blind = np.bincount(of, many == 0, len(T)) / np.maximum(np.bincount(of, minlength=len(T)), 1); V = P[T]; up = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]); up = up[:, 1] / (np.linalg.norm(up, axis=1) + 1e-9); w = F["w"][T].astype(int)
tall = np.array([F["w"][k].max() for k in tree.query_ball_point(P[:, [0, 2]], 2.5)]) > 350; flat = (np.abs(low - ground) < 5) & (P[:, 0] > 5)
shade = (tall & flat)[T].all(1) & (w.max(1) > 80) & ((up < -.15) | (up < .5) & (w.min(1) < 250)); c *= np.where(shade[of], .42, 1)[:, None]        # under the trees the scan is a smooth skirt down to the ground
T = T[~((blind > .5) & (w.min(1) > 60))]
used, T = np.unique(T, return_inverse=True); F = F[used]

I = np.full((N * N, 3), c.mean(0)); I[at] = c; im = Image.fromarray(I.reshape(N, N, 3).astype("u1")); im.save(work + "/atlas.png")
with ThreadPoolExecutor(2) as ex: list(ex.map(lambda a: im.resize((a[1],) * 2, Image.LANCZOS).save(f"{out}/{a[0]}.avif", quality=48, speed=4), [("hill", 3840), ("hill-s", 2048)]))
scenepack.write(out + "/hill.bin", dict(scale=round(float(s), 4), radius=R, ground=round(float(ground), 3), box=[round(float(v), 4) for v in box]), F, T)

# --- from above, 25 pixels per metre, to look for people
S = 25; q = np.argsort(X[:, 1]); top = np.zeros((2 * R * S,) * 2 + (3,), "u1"); y, x = (((X[q][:, k] + R) * S).astype(int).clip(0, 2 * R * S - 1) for k in (2, 0)); top[y, x] = c[q]; top = top[tuple(distance_transform_edt(~top.any(-1), return_distances=False, return_indices=True))]; Image.fromarray(top).save(work + "/top.png")
say({f: os.path.getsize(f"{out}/{f}") // 1024 for f in ("hill.bin", "hill.avif", "hill-s.avif")}, "KB")
