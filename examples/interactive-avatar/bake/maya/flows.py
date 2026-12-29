"""python flows.py <dir with packs> [mood...]  Writes <mood>.flow next to each pack. No GPU needed.

A flow says how far every part of the face moves between the neutral pack and a mood, pose by pose.
The player slides pixels along it when the mood changes, so brows and lips move instead of
showing twice. Needs: pip install opencv-python-headless numpy
"""
import sys, os, json, struct, gzip, glob, cv2, numpy as np
BOX = (192, 128, 640, 640)   # x, y, w, h: the face. Nothing outside it differs between moods.
CELL, Q = 8, 4               # one vector per 8 px, stored in quarter pixels
DIS = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM); DIS.setFinestScale(1)
CLAHE = cv2.createCLAHE(3, (8, 8))

def frames(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[:4])[0]; h = json.loads(b[4:4 + n])
    for p in h['poses']:
        o, size = p['base']
        yield CLAHE.apply(cv2.imdecode(np.frombuffer(b[4 + n + o:4 + n + o + size], np.uint8), cv2.IMREAD_GRAYSCALE))

def window(w, h, edge=6):
    """Fades the flow to nothing at the box edge, so the moved face joins the still frame around it."""
    r = lambda n: np.clip(np.minimum(np.arange(n), n - 1 - np.arange(n)) / edge, 0, 1)
    return (r(h)[:, None] * r(w)[None, :])[..., None]

def bake(folder, mood):
    x, y, w, h = BOX; gw, gh = w // CELL, h // CELL; win = window(gw, gh); out = []; worst = 0
    for a, b in zip(frames(f'{folder}/neutral.pack'), frames(f'{folder}/{mood}.pack')):
        f = cv2.GaussianBlur(DIS.calc(a, b, None), (0, 0), 4)[y:y + h, x:x + w]
        f = cv2.resize(f, (gw, gh), interpolation=cv2.INTER_AREA) * win
        # Moves under a pixel are mostly noise from hair and wall. Dropping them keeps the player's slow path to the face.
        f *= np.clip((np.hypot(f[..., 0], f[..., 1]) - .4) / .6, 0, 1)[..., None]; f *= Q
        worst = max(worst, float(np.abs(f).max())); out.append(np.clip(np.round(f), -127, 127).astype(np.int8))
    assert worst <= 127, f'{mood}: a move of {worst / Q:.0f} px does not fit, lower Q'
    head = json.dumps(dict(box=BOX, grid=[gw, gh], q=Q, poses=len(out))).encode()
    open(f'{folder}/{mood}.flow', 'wb').write(gzip.compress(struct.pack('<I', len(head)) + head + np.stack(out).tobytes(), 9, mtime=0))
    print(mood, 'largest move', round(worst / Q, 1), 'px,', os.path.getsize(f'{folder}/{mood}.flow') // 1024, 'KB', flush=True)

if __name__ == '__main__':
    folder = sys.argv[1]
    moods = sys.argv[2:] or sorted(os.path.basename(p)[:-5] for p in glob.glob(f'{folder}/*.pack'))
    for mood in moods:
        if mood != 'neutral': bake(folder, mood)
