"""In-between mouth shapes by moving pixels along optical flow, so teeth and lips stay sharp instead of double-exposed."""
import cv2, numpy as np
W, H = 368, 336
X, Y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
def flow(a, b):
    D = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM); D.setFinestScale(0); D.setVariationalRefinementIterations(8)
    g = [cv2.createCLAHE(3, (4, 4)).apply(cv2.cvtColor(x, cv2.COLOR_BGR2GRAY)) for x in (a, b)]
    return cv2.GaussianBlur(D.calc(g[0], g[1], None), (0, 0), 1.5)
def warp(im, f, t): return cv2.remap(im, X + f[..., 0] * t, Y + f[..., 1] * t, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
def between(a, b, t=.5):
    """Frame a fraction t from a to b. The mix favors the nearer frame, which keeps edges crisp."""
    ab, ba = flow(a, b), flow(b, a)
    # flow at the middle frame, seen from each side
    fa, fb = warp(ab, ba, t * .5), warp(ba, ab, (1 - t) * .5)
    pa, pb = warp(a, fa, -t).astype(np.float32), warp(b, fb, -(1 - t)).astype(np.float32); w = np.clip((t - .5) / .5 + .5, 0, 1)
    return np.clip(pa * (1 - w) + pb * w, 0, 255).astype(np.uint8)
