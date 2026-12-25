#!/usr/bin/env python3
"""
Solve FLAME expression coefficients for the shapes the baked avatar needs.

Each shape is described by where a few landmarks should move (mm). Ridge least
squares finds the smallest expression vector that does it while the rest of the
face stays still. The rest face is this person's own: template + identity shape + static offset.
Usage: python solve_expressions.py <flame_dir> <avatar.lca> <static_offset.bin> <out.json>
"""
import json, sys
import numpy as np

F, LCA, OFFSET, OUT = sys.argv[1].rstrip('/') + '/', *sys.argv[2:5]
load = lambda n, t=np.float32: np.fromfile(F + n, t)
shape = np.frombuffer(open(LCA, 'rb').read()[-1200:], '<f4').astype(float)  # last block of the file
GENERIC = load('flame_template.bin').reshape(-1, 3).astype(float)
T = GENERIC + np.fromfile(OFFSET, '<f4').reshape(-1, 3) + load('flame_shapedirs.bin').reshape(-1, 3, 300) @ shape
D = load('flame_exprdirs.bin').reshape(-1, 3, 100).astype(float)
W = load('flame_lbs_weights.bin').reshape(-1, 5)
J = load('flame_joints.bin').reshape(5, 3).astype(float)

UP = [1713, 1715, 1716, 1735, 1696, 1694, 1657, 3543, 2774, 2811, 2813, 2850, 2833, 2832, 2830]
LO = [1576, 1577, 1773, 1774, 1795, 1802, 1865, 3503, 2948, 2905, 2898, 2881, 2880, 2713, 2712]
eyeball = (W[:, 3] > .5) | (W[:, 4] > .5)
face = (T[:, 2] > 0.0) & (T[:, 1] > -0.09) & ~eyeball


def lids(j):
    """Lid margin vertices of one eye as (upper, lower) index lists, paired by x. Picked on the clean generic face."""
    T = GENERIC
    c = J[j]
    r = np.linalg.norm(T[W[:, j] > .5] - c, axis=1).max()
    d = T - c
    near = ~eyeball & (np.linalg.norm(d, axis=1) < r * 1.22) & (d[:, 2] > r * .45)
    up, lo = [], []
    for x in np.linspace(-.75, .75, 9) * r:
        col = near & (np.abs(d[:, 0] - x) < r * .14)
        a, b = np.where(col & (d[:, 1] > 0.0005))[0], np.where(col & (d[:, 1] < -0.0005))[0]
        if len(a) and len(b):
            up.append(a[np.argmin(d[a, 1])]); lo.append(b[np.argmax(d[b, 1])])
    return up, lo


lid = [lids(3), lids(4)]
for u, l in lid:
    print('lid gap mm', ((T[u, 1] - T[l, 1]) * 1000).round(1))
lidv = sorted({v for u, l in lid for v in u + l})
region = lambda y0, y1, x0=0, x1=.2: np.where(face & (T[:, 1] > y0) & (T[:, 1] < y1) & (np.abs(T[:, 0]) >= x0) & (np.abs(T[:, 0]) < x1))[0]
eyes_y = J[3, 1]
UPPER, LOWER = region(eyes_y - .012, .2), region(-.09, eyes_y - .03)
BROW = region(eyes_y + .014, eyes_y + .026, 0, .055)


def solve(targets, still, still_w=.25, ridge=1.5e-4):
    A, b = [], []
    for v, t, w in targets:
        A.append(D[v] * w); b.append(np.asarray(t, float) / 1000 * w)
    s = np.sqrt(still_w * max(1, len(targets)) / max(1, len(still)))
    A.append(D[still].reshape(-1, 100) * s); b.append(np.zeros(len(still) * 3))
    A, b = np.concatenate(A), np.concatenate([np.ravel(x) for x in b])
    c = np.linalg.solve(A.T @ A + ridge ** 2 * len(targets) * np.eye(100), A.T @ b)
    got = np.array([D[v] @ c * 1000 for v, _, _ in targets])
    want = np.array([t for _, t, _ in targets])
    print(f'  |c|={np.linalg.norm(c):5.1f} max={np.abs(c).max():4.1f}  mean target error {np.linalg.norm(got - want, axis=1).mean():.2f} mm of {np.linalg.norm(want, axis=1).mean():.2f}')
    return c


def mouth(corner, up_mid, lo_mid):
    """corner = (out, up, forward) mm; up_mid / lo_mid = (up, forward) mm."""
    t = []
    for ring, mid in ((UP, up_mid), (LO, lo_mid)):
        for i, v in enumerate(ring):
            k = abs(i - 7) / 7
            side = np.sign(T[v, 0]) if i != 7 else 0
            t.append((v, [side * corner[0] * k, mid[0] * (1 - k) + corner[1] * k ** 2, mid[1] * (1 - k) + corner[2] * k], 1))
    return t


def brow(inner, outer, squeeze=0):
    t = []
    for v in BROW:
        k = min(1, abs(T[v, 0]) / .045)
        t.append((v, [-np.sign(T[v, 0]) * squeeze * (1 - k), inner * (1 - k) + outer * k, 0], 1))
    return t


def blink():
    t = []
    for u, l in lid:
        for a, b in zip(u, l):
            g = (T[a, 1] - T[b, 1]) * 1000
            t.append((a, [0, -.82 * g, .6], 1)); t.append((b, [0, .2 * g, 0], 1))
    return t


keep = [(v, [0, 0, 0], .7) for v in lidv]
S = {}
for name, args in {
    'blink': (blink(), np.concatenate([LOWER, BROW])),
    'smile': (mouth((6, 5, -4), (.5, -1), (0, -1)), UPPER),
    'wide': (mouth((5, .5, -2.5), (.5, -.5), (-.5, -.5)), UPPER),
    'round': (mouth((-8, 0, 3), (.5, 5), (-.5, 5)), UPPER),
    'press': (mouth((0, 0, 0), (-1.6, -1.5), (1.6, -1.5)), UPPER),
    'frown': (mouth((0, -4, -1), (0, 0), (.8, .5)), UPPER),
    'browUp': (brow(5, 5) + keep, LOWER),
    'browSad': (brow(5, -1, 1) + keep, LOWER),
    'browDown': (brow(-4, -1, 2) + keep, LOWER),
}.items():
    print(name); S[name] = solve(*args)
print('lids', json.dumps([[[int(v) for v in u], [int(v) for v in l]] for u, l in lid]))
json.dump({k: [round(float(x), 4) for x in v] for k, v in S.items()}, open(OUT, 'w'))
