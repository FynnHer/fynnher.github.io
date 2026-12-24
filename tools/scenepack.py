"""The .bin files of the scanned hill and chapel. Everything is stored as the difference to the one before and byte by byte,
because gzip likes that: about two thirds of the size. scenes.js reads it in surface().

  4 bytes length of the JSON header, header, 6 columns of the points (x y z extra u v, 2 bytes), triangles (3 bytes), rest
"""
import gzip, json, struct
import numpy as np

POINT = np.dtype([("p", "<i2", 3), ("w", "<u2"), ("uv", "<u2", 2)])


def planes(a, n): a = a.astype("<u4"); return b"".join((a >> 8 * i & 255).astype("u1").tobytes() for i in range(n))


def neighbours(T):
    """triangles in an order in which one touches the next"""
    E = {}
    for i, t in enumerate(T.tolist()):
        for a, b in ((0, 1), (1, 2), (2, 0)): E.setdefault((min(t[a], t[b]), max(t[a], t[b])), []).append(i)
    done, out, L = [False] * len(T), [], T.tolist()
    for s in range(len(T)):
        stack = [] if done[s] else [s]; done[s] = True
        while stack:
            i = stack.pop(); out.append(i); t = L[i]
            for a, b in ((0, 1), (1, 2), (2, 0)):
                for j in E[(min(t[a], t[b]), max(t[a], t[b]))]:
                    if not done[j]: done[j] = True; stack.append(j)
    return T[out]


def write(file, head, F, T, rest=b""):
    T = neighbours(np.asarray(T).reshape(-1, 3)); u, first = np.unique(T.ravel(), return_index=True); seq = u[np.argsort(first)]; new = np.zeros(len(F), int); new[seq] = np.arange(len(seq)); F, t = F[seq], new[T].ravel()
    C = F.view("<u2").reshape(-1, 6).astype(int); D = np.diff(C, axis=0, prepend=0) % 65536; newest = np.maximum.accumulate(np.r_[-1, t[:-1]])
    h = json.dumps(dict(vertices=len(F), indices=int(t.size), **head)).encode(); h += b" " * (-len(h) % 4)
    body = b"".join(planes(D[:, k], 2) for k in range(6)) + planes(newest + 1 - t, 3); open(file, "wb").write(gzip.compress(struct.pack("<I", len(h)) + h + body + rest, 9, mtime=0))
    a, b, c = read(file)[1:]; assert (a == F).all() and (b == t).all() and c == rest


def read(file):
    raw = gzip.decompress(open(file, "rb").read()); n = struct.unpack("<I", raw[:4])[0]; h = json.loads(raw[4:4 + n]); v, m, at = h["vertices"], h["indices"], 4 + n; B = np.frombuffer(raw, "u1")
    C = np.stack([(np.cumsum(B[at + 2 * k * v:][:v].astype(int) + 256 * B[at + (2 * k + 1) * v:][:v].astype(int)) % 65536).astype("<u2") for k in range(6)], 1); at += 12 * v
    d = sum(B[at + k * m:][:m].astype(int) << 8 * k for k in range(3)); t = np.empty(m, int); top = -1
    for i, x in enumerate(d.tolist()): t[i] = top + 1 - x; top = max(top, t[i])
    return h, np.ascontiguousarray(C).view(POINT).ravel(), t, raw[at + 3 * m:]
