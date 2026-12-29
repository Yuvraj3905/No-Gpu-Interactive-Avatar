"""python densify.py <mood>...  Turns the 16 baked mouth cells into 36 (5 lip shapes x 7 openings, then pressed) and writes out/dense/<mood>.pack. Resumes."""
import sys, os, json, struct
from multiprocessing import Pool
from morph import *
cv2.setNumThreads(1)
OPEN, COLS = [0, .125, .25, .375, .5, .75, 1], 6
def one(a):
    m, i = a; f = f'out/{m}.dense.d/{i:03d}.mouth'
    if os.path.exists(f): return
    im = cv2.imread(f'out/{m}.pack.d/{i:03d}.mouth'); c = [im[r*H:(r+1)*H, k*W:(k+1)*W] for r in range(4) for k in range(4)]
    R = [[q[0], between(q[0], q[1]), q[1], between(q[1], q[2]), q[2], q[3], q[4]] for q in (c[0:5], c[5:10], c[10:15])]
    mid = lambda a, b: [between(x, y) for x, y in zip(a, b)]
    cells = R[0] + mid(R[0], R[1]) + R[1] + mid(R[1], R[2]) + R[2] + [c[15]]
    at = np.vstack([np.hstack(cells[r*COLS:(r+1)*COLS]) for r in range(6)])
    b = cv2.imencode('.webp', at, [cv2.IMWRITE_WEBP_QUALITY, 85])[1].tobytes(); open(f + '.tmp', 'wb').write(b); os.replace(f + '.tmp', f)
if __name__ == '__main__':
    os.makedirs('out/dense', exist_ok=True)
    for m in sys.argv[1:]: os.makedirs(f'out/{m}.dense.d', exist_ok=True)
    with Pool(4) as p:
        for m in sys.argv[1:]:
            p.map(one, [(m, i) for i in range(96)], chunksize=4)
            src = open(f'out/{m}.pack', 'rb'); n = struct.unpack('<I', src.read(4))[0]; h = json.loads(src.read(n)); blob = src.read(); at = 0; out = []
            for i, q in enumerate(h['poses']):
                for k in ('base', 'mouth', 'eyes'):
                    x = open(f'out/{m}.dense.d/{i:03d}.mouth', 'rb').read() if k == 'mouth' else blob[q[k][0]:q[k][0] + q[k][1]]
                    q[k] = [at, len(x)]; at += len(x); out.append(x)
            h.update(open=OPEN, shapes=5, cols=COLS); H_ = json.dumps(h).encode(); open(f'out/dense/{m}.pack', 'wb').write(struct.pack('<I', len(H_)) + H_ + b''.join(out)); print(m, round(at / 1e6, 1), 'MB', flush=True)
