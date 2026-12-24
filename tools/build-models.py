#!/usr/bin/env python3
"""Model the drone, the trees, the deer and the person, and pack them into one file.

  build-models.py <output dir>          writes models.bin        (needs numpy, scikit-image, fast-simplification)

Every shape is a distance function. That makes soft, moulded edges easy, and the same function gives exact normals
and the shade in the corners. File: u32 length of a JSON header, the header, then for every model the vertices
(int16 x y z, u8 material, u8 light, int8 nx ny nz, padding: 12 bytes) and the u16 or u32 indices.
"""
import json, struct, sys
import numpy as np
from skimage.measure import marching_cubes
import fast_simplification

V = lambda *a: np.array(a, float)
length = lambda p: np.sqrt((p * p).sum(-1))
def sphere(p, c, r): return length(p - V(*c)) - r
def ellipsoid(p, c, r): q = (p - V(*c)); k0 = length(q / V(*r)); k1 = length(q / V(*r) ** 2); return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
def box(p, c, h, r=0): q = np.abs(p - V(*c)) - V(*h) + r; return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r
def capsule(p, a, b, ra, rb=None):
    a, b = V(*a), V(*b); rb = ra if rb is None else rb; t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return length(p - a - t[..., None] * (b - a)) - (ra + (rb - ra) * t)
def cylinder(p, c, r, h, axis=1, e=.01):
    q = p - V(*c); o = [i for i in range(3) if i != axis]; d = np.stack([length(q[..., o]) - r + e, np.abs(q[..., axis]) - h + e], -1)
    return np.minimum(d.max(-1), 0) + length(np.maximum(d, 0)) - e
def join(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def mirror(p, axes): q = p.copy(); q[..., axes] = np.abs(q[..., axes]); return q

SHELL, DARK, GLASS, WAX, _, BARK, SKIN, CLOTH, FUR = range(9)

def drone(p):
    m = mirror(p, [0]); parts = []
    # Body: a long rounded box, flatter towards the nose, with a canopy on top
    s = p.copy(); s[..., 1] += .035 * np.clip(p[..., 2], 0, 1) ** 2 * 2
    body = box(s, (0, 0, -.04), (.235, .095, .50), .09)
    body = join(body, ellipsoid(s, (0, .07, -.06), (.19, .095, .42)), .07)
    body = join(body, ellipsoid(s, (0, -.05, .36), (.17, .10, .20)), .08)
    front, back = (.80, .085, .60), (.76, .02, -.62)
    arms = np.minimum(capsule(m, (.17, .02, .34), front, .058, .046), capsule(m, (.17, -.01, -.38), back, .062, .046))
    body = join(body, arms, .09)
    # A groove around the battery
    lid = np.abs(box(p, (0, .15, -.20), (.125, .2, .25), .05)); body = np.maximum(body, -(lid - .007) - 10 * (p[..., 1] < .06))
    legs = np.minimum(capsule(m, (.80, .05, .60), (.83, -.27, .63), .036, .020), capsule(m, (.76, 0, -.62), (.78, -.16, -.64), .036, .024))
    body = join(body, legs, .05)
    parts.append((body, SHELL))
    mot = np.minimum(cylinder(m, (.80, .155, .60), .075, .055, e=.02), cylinder(m, (.76, .09, -.62), .075, .055, e=.02))
    mot = np.minimum(mot, np.minimum(cylinder(m, (.80, .225, .60), .030, .03), cylinder(m, (.76, .16, -.62), .030, .03)))
    parts.append((mot, DARK))
    parts.append((np.minimum(sphere(m, (.826, -.285, .628), .026), sphere(m, (.779, -.175, -.64), .029)), DARK))
    parts.append((box(p, (0, -.075, .515), (.15, .035, .03), .025), DARK))                       # sensor bar
    parts.append((sphere(m, (.095, -.073, .533), .030), GLASS))
    ring = np.minimum(cylinder(m, (.80, .105, .60), .082, .012, e=.006), cylinder(m, (.76, .040, -.62), .082, .012, e=.006))
    parts.append((ring, WAX))
    parts.append((capsule(p, (0, .005, -.545), (0, .005, -.55), .022), WAX))
    parts.append((box(p, (0, -.115, .36), (.075, .03, .075), .02), DARK))
    return parts

def gimbal(p):                                              # turns around the origin
    parts = [(box(p, (0, 0, .01), (.088, .082, .095), .045), DARK)]
    parts.append((np.minimum(capsule(p, (-.105, 0, 0), (-.105, .10, -.02), .017), capsule(p, (-.105, .10, -.02), (0, .115, -.02), .017)), SHELL))
    parts.append((cylinder(p, (0, .008, .108), .056, .018, 2, .008), DARK))
    parts.append((ellipsoid(p, (0, .008, .118), (.045, .045, .016)), GLASS))
    return parts

def prop(p):
    out = []
    for s in (1, -1):
        q = p * V(s, 1, s); x = q[..., 0]; w = np.clip(x / .40, 0, 1)
        chord = .018 + .034 * np.sin(np.pi * np.clip(w * .85 + .08, 0, 1)) ** .8; z = q[..., 2] - .012 * np.sin(np.pi * w); y = q[..., 1] - z * (.38 - .28 * w)
        d = np.sqrt((z / chord) ** 2 + (y / .0065) ** 2 + (np.maximum(np.abs(x - .2) - .2, 0) / .02) ** 2)
        out.append((d - 1) * .0065)
    blades = np.minimum(*out); r = np.abs(p[..., 0])
    return [(np.where(r < .355, blades, 1), DARK), (np.where(r >= .35, blades, 1), WAX), (cylinder(p, (0, 0, 0), .028, .014, e=.006), DARK)]

def person(p):                                              # sitting on the ground, arms around the knees
    legs = np.minimum(join(capsule(mirror(p, [0]), (.10, .12, -.12), (.13, .50, .26), .085, .07), capsule(mirror(p, [0]), (.13, .50, .26), (.11, .07, .42), .07, .05), .03), box(mirror(p, [0]), (.11, .04, .48), (.05, .045, .11), .04))
    body = join(capsule(p, (0, .16, -.16), (0, .62, -.08), .16, .15), capsule(mirror(p, [0]), (.17, .62, -.06), (.17, .42, .20), .055, .05), .05)
    arms = capsule(mirror(p, [0]), (.17, .42, .20), (.02, .40, .34), .05, .04)
    return [(np.minimum(body, arms), WAX), (legs, CLOTH), (ellipsoid(p, (0, .93, -.04), (.105, .125, .115)), SKIN), (ellipsoid(p, (0, .965, -.065), (.118, .115, .12)), BARK)]
def deer(p):
    b = join(ellipsoid(p, (0, .82, 0), (.17, .21, .46)), capsule(p, (0, .92, .36), (0, 1.32, .56), .11, .065), .12)
    b = join(b, capsule(p, (0, 1.36, .58), (0, 1.29, .80), .075, .04), .04)
    m = mirror(p, [0]); b = join(b, capsule(m, (.05, 1.42, .55), (.14, 1.54, .52), .035, .012), .02)
    for z, k in ((.30, .03), (-.34, -.05)): b = join(b, join(capsule(m, (.09, .74, z), (.09, .38, z + k), .07, .034), capsule(m, (.09, .38, z + k), (.09, 0, z), .032, .024), .02), .05)
    return [(b, FUR)]

MODELS = {  #         function   lower corner        upper corner       step   triangles
    "drone":     (drone,     (-1.0, -.36, -.80), (1.0, .32, .74),   .0095, 26000),
    "gimbal":    (gimbal,    (-.16, -.12, -.14), (.13, .16, .15),   .0045, 3600),
    "prop":      (prop,      (-.46, -.05, -.10), (.46, .05, .10),   .0032, 1500),
    "person":    (person,    (-.4, -.1, -.5), (.4, 1.2, .8),        .016, 1500),
    "deer":      (deer,      (-.4, -.1, -.7), (.4, 1.7, 1.0),       .020, 1300),
}
head, blob = {}, b""
def solid(f, mat, lo, hi, step, tris):                      # one material of one model, so that colours meet in clean lines
    dist = lambda p: np.min([d for d, m in f(p) if m == mat], 0)
    ax = [np.arange(a, b + step, step) for a, b in zip(lo, hi)]; D = np.stack([dist(np.stack(np.meshgrid([x], ax[1], ax[2], indexing="ij"), -1))[0] for x in ax[0]])
    v, t, _, _ = marching_cubes(D, 0, spacing=(step,) * 3); v = v + V(*lo)
    if len(t) > tris: v, t = fast_simplification.simplify(v.astype("f4"), t.astype("i4"), target_count=tris, agg=6 if tris < 1000 else 3)
    v = v.astype(float); e = step * .6
    n = np.stack([dist(v + V(*(e * (i == k) for k in range(3)))) - dist(v - V(*(e * (i == k) for k in range(3)))) for i in range(3)], -1); n /= np.maximum(length(n), 1e-9)[:, None]
    if np.einsum("ij,ij", np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), n[t[:, 0]]) < 0: t = t[:, ::-1]
    return v, t, n
SHARE = {("drone", SHELL): .56, ("drone", DARK): .26, ("drone", GLASS): .04, ("drone", WAX): .14}
for name, (f, lo, hi, step, tris) in MODELS.items():
    mats = sorted({m for _, m in f(np.zeros((1, 3)))}); P, T, Q, K, base = [], [], [], [], 0
    for m in mats:
        a, b, c = solid(f, m, lo, hi, step * (.62 if name == "drone" and m != SHELL else 1), int(tris * SHARE.get((name, m), 1 / len(mats))))
        P.append(a); T.append(b + base); Q.append(c); K.append(np.full(len(a), m)); base += len(a)
    v, t, n, mat = np.concatenate(P), np.concatenate(T), np.concatenate(Q), np.concatenate(K)
    whole = lambda p: np.min([d for d, _ in f(p)], 0); size = max(np.ptp(v, 0)); light = np.ones(len(v))      # how open the surface is, measured outwards along the normal
    for k, w in ((.012, .34), (.03, .28), (.07, .22), (.14, .16)): light -= w * np.clip(1 - whole(v + n * size * k) / (size * k), 0, 1)
    scale = np.abs(v).max(); big = len(v) > 65535
    vb = np.zeros(len(v), dtype=[("p", "<i2", 3), ("m", "u1"), ("a", "u1"), ("n", "i1", 3), ("_", "u1")])
    vb["p"] = np.rint(v / scale * 32767); vb["m"] = mat; vb["a"] = np.rint(np.clip(light, 0, 1) * 255); vb["n"] = np.rint(n * 127)
    ib = t.astype("<u4" if big else "<u2").tobytes(); ib += b"\0" * (-len(ib) % 4)
    head[name] = dict(at=len(blob), vertices=len(v), indices=int(t.size), big=big, scale=round(float(scale), 5)); blob += vb.tobytes() + ib
    print(f"{name:10} {len(v):6} vertices {len(t):6} triangles")
j = json.dumps(head, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
open(f"{sys.argv[1]}/models.bin", "wb").write(struct.pack("<I", len(j)) + j + blob)
