"""python slim.py <pack>...  Drops the mouth shapes from packs that never speak (the glance_* packs). No GPU needed.

bake_she.py gives a quiet mood 16 copies of its own closed mouth. They draw the same as no mouth at all
and are more than half of the file. Refuses a pack whose mouth shapes differ from its frame.
Needs: pip install opencv-python-headless numpy
"""
import sys, os, json, struct, cv2, numpy as np

def slim(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[:4])[0]; h = json.loads(b[4:4 + n]); blob = b[4 + n:]
    if 'mouth' not in h['poses'][0]: return print(path, 'has no mouth shapes already')
    image = lambda part: cv2.imdecode(np.frombuffer(blob[part[0]:part[0] + part[1]], np.uint8), cv2.IMREAD_COLOR).astype(int)
    w, hh = h['mouth']['w'], h['mouth']['h']
    for p in h['poses'][::8]:
        atlas, (x, y) = image(p['mouth']), p['m']; rest = image(p['base'])[y:y + hh, x:x + w]
        for r in range(atlas.shape[0] // hh):
            for c in range(atlas.shape[1] // w):
                # A copy differs only by image compression, about 1.5 of 255. A spoken shape differs by far more.
                assert np.abs(atlas[r * hh:(r + 1) * hh, c * w:(c + 1) * w] - rest).mean() < 3, f'{path} speaks: its mouth shapes are needed'
    out, at = [], 0
    for p in h['poses']:
        del p['mouth']
        for k in ('base', 'eyes'): x = blob[p[k][0]:p[k][0] + p[k][1]]; p[k] = [at, len(x)]; at += len(x); out.append(x)
    head = json.dumps(h).encode(); open(path + '.tmp', 'wb').write(struct.pack('<I', len(head)) + head + b''.join(out)); os.replace(path + '.tmp', path)
    print(path, round(len(b) / 1e6, 1), '->', round(os.path.getsize(path) / 1e6, 1), 'MB')

if __name__ == '__main__':
    for path in sys.argv[1:]: slim(path)
