"""The streets around Landau for the map in assets/reach.js. OpenStreetMap data, ODbL.
   build-streets.py <roads.json> <areas.json> <out.bin>   Both files come from the Overpass API; the two queries stand below.
   roads: way[highway] without motorways, private ways and building sites, "out body;>;out skel qt;"
   areas: way[landuse~forest|residential|...], way[natural~water|wood], waterways, motorways and rail, "out geom tags;"   """
import sys, json, math, gzip, struct
import numpy as np
S, W, N, E = 49.155, 8.035, 49.245, 8.205; LAT = (S + N) / 2; KX, KY = 111320 * math.cos(math.radians(LAT)), 111200   # metres per degree
xy = lambda lon, lat: ((lon - W) * KX, (N - lat) * KY)
WIDE, HIGH = xy(E, S)
def thin(p, tol):                                           # Douglas-Peucker
    if len(p) < 3: return p
    a, b = np.array(p[0]), np.array(p[-1]); q = np.array(p[1:-1]); d = b - a; l = math.hypot(*d) or 1e-9
    far = np.abs(d[0] * (q[:, 1] - a[1]) - d[1] * (q[:, 0] - a[0])) / l if l > 1e-6 else np.hypot(*(q - a).T); i = int(far.argmax())
    return [p[0], p[-1]] if far[i] < tol else thin(p[:i + 2], tol)[:-1] + thin(p[i + 1:], tol)

roads = json.load(open(sys.argv[1]))["elements"]; at = {e["id"]: xy(e["lon"], e["lat"]) for e in roads if e["type"] == "node"}
ways = [e for e in roads if e["type"] == "way" and e["tags"].get("service") not in ("parking_aisle", "driveway", "drive-through") and e["tags"].get("area") != "yes" and e["tags"]["highway"] not in ("platform", "bus_stop")]
uses = {}
for w in ways:
    for i, n in enumerate(w["nodes"]): uses[n] = uses.get(n, 0) + (2 if i in (0, len(w["nodes"]) - 1) else 1)
BIG = {"primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link"}; SMALL = {"track", "footway", "path", "steps", "cycleway"}
nodes, index, edges = [], {}, set()
def node(k, p):
    if k not in index: index[k] = len(nodes); nodes.append(p)
    return index[k]
for w in ways:
    h = w["tags"]["highway"]; kind = 2 if h in BIG else 0 if h in SMALL else 1; ns = [n for n in w["nodes"] if n in at]; run = []
    for n in ns:
        run.append(n)
        if len(run) > 1 and (uses[n] > 1 or n == ns[-1]):
            pts = thin([at[r] for r in run], 7); last = node(run[0], pts[0])
            for i, p in enumerate(pts[1:], 1):
                k = node(n, p) if i == len(pts) - 1 else node(("m", round(p[0], 1), round(p[1], 1)), p)
                if k != last: edges.add((min(last, k), max(last, k), kind))
                last = k
            run = [n]
near = {}                                                   # only what hangs together
for a, b, _ in edges: near.setdefault(a, []).append(b); near.setdefault(b, []).append(a)
best, left = set(), set(near)
while left:
    part, todo = set(), [left.pop()]
    while todo:
        n = todo.pop(); part.add(n); new = [m for m in near[n] if m in left]; left.difference_update(new); todo += new
    if len(part) > len(best): best = part
keep = sorted((n for n in best), key=lambda n: (int(nodes[n][1] // 250), nodes[n][0])); new = {n: i for i, n in enumerate(keep)}; edges = sorted((min(new[a], new[b]), max(new[a], new[b]), k) for a, b, k in edges if a in new)
P = np.clip(np.array([nodes[n] for n in keep]), -500, 14000).round().astype(int)

KINDS = {"wood": 0, "home": 1, "work": 2, "vine": 3, "water": 4, "stream": 5, "rail": 6, "fast": 7}; areas = []
for e in json.load(open(sys.argv[2]))["elements"]:
    t = e["tags"]; k = "wood" if t.get("landuse") == "forest" or t.get("natural") == "wood" else "home" if t.get("landuse") == "residential" else "vine" if t.get("landuse") == "vineyard" else "work" if "landuse" in t else "water" if t.get("natural") == "water" else "stream" if "waterway" in t else "rail" if "railway" in t else "fast" if "highway" in t else None
    if not k or (k == "rail" and "service" in t): continue
    p = thin([xy(g["lon"], g["lat"]) for g in e["geometry"] if g], 12)
    if len(p) > (1 if KINDS[k] > 4 else 3): areas.append((KINDS[k], [(int(np.clip(round(x), -3000, 16000)), int(np.clip(round(y), -3000, 14000))) for x, y in p]))
areas.sort(key=lambda a: a[0])
two = lambda a: np.asarray(a, dtype="<i2"); planes = lambda a: np.frombuffer(np.asarray(a, dtype="<i2").tobytes(), "u1").reshape(-1, 2).T.tobytes()
flat = [c for _, p in areas for c in p]; ea = np.array(edges)
head = json.dumps({"wide": round(WIDE), "high": round(HIGH), "west": W, "north": N, "kx": round(KX), "ky": KY, "nodes": len(P), "edges": len(ea), "areas": [[k, len(p)] for k, p in areas], "points": len(flat)}, separators=(",", ":")).encode(); head += b" " * (-(4 + len(head)) % 4)
data = struct.pack("<I", len(head)) + head + b"".join(planes(np.diff(c, prepend=0)) for c in (P[:, 0], P[:, 1], ea[:, 0], ea[:, 1] - ea[:, 0], np.array(flat)[:, 0], np.array(flat)[:, 1])) + ea[:, 2].astype("u1").tobytes()
open(sys.argv[3], "wb").write(gzip.compress(data, 9, mtime=0)); print(len(P), "corners,", len(ea), "streets,", len(areas), "areas,", len(gzip.compress(data, 9)) // 1024, "KB,", round(WIDE), "x", round(HIGH), "m; longest jump", int((ea[:, 1] - ea[:, 0]).max()))
