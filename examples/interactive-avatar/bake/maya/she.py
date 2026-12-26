"""Turns the invented portrait into player layers: high-detail frames, a speech mouth grid and blinks."""
import sys, time, math, numpy as np, cv2
from lpgen import Portrait
N = 1024
POSES, PPS = 96, 12
OPEN = [0, .25, .5, .75, 1]
ROWS = [dict(woo=9, aaa=42), dict(aaa=58), dict(eee=7, aaa=44)]           # round, neutral, wide: lips + full jaw
PRESS = dict(aaa=-9, woo=3)
BLINKS = [.2, .4, .6, .8, 1]
MOUTH, EYES = (368, 336, 0, 22), (384, 150, 0, 0)                          # w, h, dx, dy

# Expression per mood in LivePortrait units. eye scales the resting lid opening. talk overrides values per mouth row (round, neutral, wide, pressed).
MOODS = dict(
    neutral=dict(smile=.12),
    happy=dict(smile=.9, brow=3, eye=.93, talk=[dict(smile=.55), dict(smile=.75), dict(smile=.75, eee=-3), dict(smile=.3)]),
    sad=dict(smile=-.35, brow=-14, eye=.85, gy=-3, pitch=1),
    surprised=dict(smile=.05, brow=16, eye=1.27, gy=-3, aaa=11, talk=[{}, {}, {}, dict(aaa=0)]),
    # Glances for thinking. She never speaks in these, so quiet=True renders no mouth shapes.
    glance_down={**dict(smile=.12, gx=-4, gy=-10, brow=-5, eye=.92), 'quiet': True},
    glance_side={**dict(smile=.12, gx=7, gy=1, brow=-4), 'quiet': True},
    glance_up={**dict(smile=.12, gx=-5, gy=5, brow=-4), 'quiet': True},
    angry=dict(smile=-.25, lower=25, knit=6, eye=.95))
GAZE = .67
def head(i, mood='neutral'):
    a = i / POSES * 2 * math.pi; s = math.sin; m = {k: v for k, v in MOODS[mood].items() if k not in ('eye', 'talk', 'quiet')}
    yaw = 3.0 * s(a) + 1.1 * s(2 * a + 1.3) + .3 * s(3 * a + .4)
    h = dict(pitch=1.0 * s(a + .6) + .7 * s(2 * a + 2.1) + .2 * s(5 * a), yaw=yaw, roll=.8 * s(a + 2.4) + .45 * s(2 * a), gx=GAZE * yaw, brow=2.5 * s(2 * a + .9) + 1.5 * s(3 * a))
    for k, v in m.items(): h[k] = h.get(k, 0) + v
    return h
def talk(h, k, mood='neutral'):
    """Pose h with mouth cell k on top of the mood."""
    row = 3 if k == 15 else k // 5; c = dict(PRESS if k == 15 else ROWS[row]); o = {**h, **MOODS[mood].get('talk', [{}] * 4)[row]}
    if k != 15: c['aaa'] *= OPEN[k % 5]
    for q, v in c.items(): o[q] = o.get(q, 0) + v
    if 'eye' in h: o['eye'] = h['eye']
    return o

class She(Portrait):
    def __init__(self, path):
        super().__init__(path)
        assert self.img.shape[:2] == (N, N)
        self.up = np.diag([2., 2., 1.]); self.Mi = (self.up @ self.M_o2c)[:2]          # frame -> 1024 crop
        hi = cv2.warpAffine(self.img, self.Mi, (N, N), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        self.id = self.render(); self.detail = hi.astype(np.float32) - self.big(self.id)
        self.idg = cv2.cvtColor(self.id, cv2.COLOR_RGB2GRAY)
        self.dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        gy, gx = np.mgrid[0:N, 0:N].astype(np.float32); self.gx, self.gy = gx, gy
        e = np.minimum.reduce([gx, gy, N - 1 - gx, N - 1 - gy]) / 90; e = np.clip(e, 0, 1); self.edge = (e * e * (3 - 2 * e))[..., None]
        inside = cv2.warpAffine(np.ones((N, N), np.float32), self.Mi, (N, N)); self.edge *= (cv2.erode(inside, np.ones((5, 5))) > .99)[..., None]
        self.edge = cv2.GaussianBlur(self.edge, (0, 0), 6)[..., None] * (self.edge > 0)
    def big(self, im): return cv2.resize(im, (N, N), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    def frame(self, breath=0, **kw):
        o = self.render(**kw); g = cv2.cvtColor(o, cv2.COLOR_RGB2GRAY)
        fl = cv2.GaussianBlur(self.dis.calc(g, self.idg, None), (0, 0), 2)
        y, x = np.mgrid[0:512, 0:512].astype(np.float32)
        back = cv2.remap(self.id, x + fl[..., 0], y + fl[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        err = cv2.GaussianBlur(np.abs(back - o).max(2), (0, 0), 2); w = cv2.resize(np.exp(-(err / 9) ** 2), (N, N))[..., None]
        F = cv2.resize(fl, (N, N)) * 2
        d = cv2.remap(self.detail, self.gx + F[..., 0], self.gy + F[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        c = self.big(o) + d * w
        # back into the full frame
        inv = cv2.WARP_INVERSE_MAP
        A = cv2.warpAffine(c, self.Mi, (N, N), flags=cv2.INTER_AREA | inv) if False else cv2.warpAffine(c, np.linalg.inv(np.vstack([self.Mi, [0, 0, 1]]))[:2], (N, N), flags=cv2.INTER_LINEAR)
        a = cv2.warpAffine(self.edge, np.linalg.inv(np.vstack([self.Mi, [0, 0, 1]]))[:2], (N, N), flags=cv2.INTER_LINEAR)[..., None]
        out = A * a + self.img * (1 - a)
        if breath:
            t = np.clip((self.gy - 660) / 200, 0, 1); lift = breath * t * t * (3 - 2 * t) * np.clip(1.25 - np.abs(self.gx - 512) / 520, 0, 1)
            out = cv2.remap(out, self.gx, self.gy + lift.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return np.clip(out, 0, 255).round().astype(np.uint8)
def save(p, im): cv2.imwrite(p, cv2.cvtColor(im, cv2.COLOR_RGB2BGR))
