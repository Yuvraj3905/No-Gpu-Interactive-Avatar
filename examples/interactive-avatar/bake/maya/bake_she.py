"""Writes one player pack: python bake_she.py <mood>.pack [first last]. Resumes from the cached poses."""
import sys, os, json, time, struct, numpy as np, cv2, math
import she; from she import *
def enc(im, q): return cv2.imencode('.webp', cv2.cvtColor(im, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_WEBP_QUALITY, q])[1].tobytes()
def box(c, B): w, h, dx, dy = B; return [int(round(c[0] + dx - w / 2)), int(round(c[1] + dy - h / 2))]
def cut(im, p, B): return im[p[1]:p[1] + B[1], p[0]:p[0] + B[0]]
DIS = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
def soft(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
def settle(im, base, c, r, f0, still):
    """Cancel the small whole-head shift, then keep only the change inside a soft ellipse, so layer edges match the base exactly."""
    g = lambda q: cv2.cvtColor(cv2.resize(q, (512, 512), interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY)
    fl = DIS.calc(g(base), g(im), None) * 2; y, x = np.mgrid[0:512:6, 0:512:6]; y, x = y.ravel(), x.ravel(); k = still(x * 2, y * 2)
    p = np.stack([x[k] * 2, y[k] * 2], 1).astype(np.float32); A, _ = cv2.estimateAffinePartial2D(p, p + fl[y[k], x[k]], ransacReprojThreshold=.6)
    al = cv2.warpAffine(im, A, (N, N), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    gy, gx = np.mgrid[0:N, 0:N].astype(np.float32); d = np.hypot((gx - c[0]) / r[0], (gy - c[1]) / r[1]); w = (1 - soft((d - f0) / (1 - f0)))[..., None]
    return np.clip(al * w + base * (1 - w), 0, 255).round().astype(np.uint8)
SHUT = dict(sad=1.12, surprised=1.05, glance_down=1.12, glance_side=1.12, glance_up=1.12, angry=1.2)   # raised or lowered brows hold the lids open, so aim past closed
def pose(S, i, mood='neutral'):
    h = head(i, mood); r = float(S.eye.mean()) * MOODS[mood].get('eye', 1)
    if 'eye' in MOODS[mood]: h['eye'] = r
    br = 2.6 * math.sin(2 * math.pi * i / POSES * 2 + .5) + 2.6; k = dict(breath=br)
    base = S.frame(**k, **h); l = S.landmarks(base, S.lmk); mc, ec = l[48:108].mean(0), l[:48].mean(0); m, e = box(mc, MOUTH), box(ec, EYES)
    face = lambda x, y: (np.abs(x - ec[0]) < 170) & (y > ec[1] - 230) & (y < ec[1] + 30)
    brow = lambda x, y: (np.abs(x - ec[0]) < 170) & (y > ec[1] + 70) & (y < ec[1] + 260)
    M = [settle(S.frame(**k, **talk(h, c, mood)), base, (mc[0], mc[1] + 22), (172, 158), .55, face) for c in range(16)] if not MOODS[mood].get('quiet') else [base] * 16
    E = [settle(S.frame(**k, **{**h, 'eye': r * (1 - q * SHUT.get(mood, 1)), 'gy': h.get('gy', 0) * (1 - q)}), base, (ec[0], ec[1]), (182, 68), .6, brow) for q in BLINKS]
    return base, m, e, M, E
if __name__ == '__main__':
    out = sys.argv[1]; mood = os.path.basename(out).split('.')[0]; a, b = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (0, POSES)
    S = She('faces/11.png'); d = out + '.d'; os.makedirs(d, exist_ok=True); t = time.time(); n = 0
    for i in range(a, b):
        f = f'{d}/{i:03d}'
        if os.path.exists(f + '.json'): continue
        base, m, e, M, E = pose(S, i, mood)
        at = np.vstack([np.hstack([cut(M[y * 4 + x], m, MOUTH) for x in range(4)]) for y in range(4)]); ey = np.vstack([cut(x, e, EYES) for x in E])
        for k, im, q in (('base', base, 90), ('mouth', at, 84), ('eyes', ey, 88)): open(f'{f}.{k}', 'wb').write(enc(im, q))
        json.dump(dict(m=m, e=e), open(f + '.json', 'w')); n += 1; print(i, round((time.time() - t) / n, 1), 's/pose', flush=True)
    if all(os.path.exists(f'{d}/{i:03d}.json') for i in range(POSES)):
        blobs, poses, at = [], [], 0
        for i in range(POSES):
            p = json.load(open(f'{d}/{i:03d}.json'))
            for k in ('base', 'mouth', 'eyes'): x = open(f'{d}/{i:03d}.{k}', 'rb').read(); p[k] = [at, len(x)]; at += len(x); blobs.append(x)
            poses.append(p)
        H = json.dumps(dict(size=N, pps=PPS, still=True, crisp=True, mouth=dict(w=MOUTH[0], h=MOUTH[1]), eyes=dict(w=EYES[0], h=EYES[1]), open=OPEN, blinks=BLINKS, poses=poses)).encode()
        open(out, 'wb').write(struct.pack('<I', len(H)) + H + b''.join(blobs)); print('pack', round(at / 1e6, 1), 'MB')
