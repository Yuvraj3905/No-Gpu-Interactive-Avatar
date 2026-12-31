"""python resize.py <folder with packs> <new folder> <size> [base,mouth,eyes quality] [--mouth-every N] [--sample N]

Writes smaller copies of every pack, for phones and slow computers. No GPU needed. 512 is a quarter of the pixels
of the 1024 originals, so a quarter of the drawing work and far fewer bytes. The .flow files are carried over too.
--mouth-every N keeps the mouth shapes of every Nth pose only, and the player borrows the nearest for the poses between.
Mouth shapes are 70% of a pack, and with N = 3 a borrowed shape is never more than one pose away, where it looks the same.
--sample N only measures: it converts every Nth pose, prints the size the full pack would have, and writes nothing.
Needs: pip install opencv-python-headless numpy
"""
import sys, os, json, struct, glob, gzip, cv2, numpy as np
from multiprocessing import Pool
cv2.setNumThreads(1)
FULL = 1024

def read(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[:4])[0]
    return json.loads(b[4:4 + n]), b[4 + n:]

def one(job):
    """One pose -> its layers at the new size. A mouth or lid patch is pasted on the frame first and cut out again after
    shrinking, so it lands on whole pixels of the small frame and its edge still matches the frame exactly."""
    h, pose, images, size, quality = job; s = size / FULL; at = {}
    image = lambda b: cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_COLOR)
    small = lambda im: cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA)
    enc = lambda im, q: cv2.imencode('.webp', im, [cv2.IMWRITE_WEBP_QUALITY, q])[1].tobytes()
    base = image(images['base']); out = dict(base=enc(small(base), quality[0]))
    for k, q in (('mouth', quality[1]), ('eyes', quality[2])):
        if k not in h: continue
        w, hh = h[k]['w'], h[k]['h']; nw, nh = int(w * s), int(hh * s); x, y = pose[k[0]]; nx, ny = int(x * s), int(y * s); at[k[0]] = [nx, ny]
        if k not in images: continue
        atlas = image(images[k])
        cols, rows = atlas.shape[1] // w, atlas.shape[0] // hh; sheet = np.zeros((rows * nh, cols * nw, 3), np.uint8)
        for r in range(rows):
            for c in range(cols):
                frame = base.copy(); frame[y:y + hh, x:x + w] = atlas[r * hh:(r + 1) * hh, c * w:(c + 1) * w]
                sheet[r * nh:(r + 1) * nh, c * nw:(c + 1) * nw] = small(frame)[ny:ny + nh, nx:nx + nw]
        out[k] = enc(sheet, q)
    return out, at

def resize(path, dst, size, quality, sample, every, pool):
    h, blob = read(path); s = size / FULL; assert h['size'] == FULL, f'{path} is not a {FULL} px pack'
    layers = [k for k in ('base', 'mouth', 'eyes') if k in h['poses'][0]]
    assert len(h['poses']) % every == 0, 'the loop must be a whole number of mouth steps'
    wanted = lambda i: [k for k in layers if k != 'mouth' or i % every == 0]
    poses = list(enumerate(h['poses']))[::sample] if sample else list(enumerate(h['poses']))
    done = pool.map(one, [(h, p, {k: blob[p[k][0]:p[k][0] + p[k][1]] for k in wanted(i)}, size, quality) for i, p in poses], chunksize=2)
    total = sum(len(v) for out, _ in done for v in out.values()) * (len(h['poses']) / len(poses))
    if sample: return total
    blobs, at = [], 0
    for p, (out, where) in zip(h['poses'], done):
        p.update(where); p.pop('mouth', None)
        for k in layers:
            if k in out: p[k] = [at, len(out[k])]; at += len(out[k]); blobs.append(out[k])
    h['size'] = size
    if every > 1 and 'mouth' in layers: h['mouthEvery'] = every
    for k in ('mouth', 'eyes'): h[k] = dict(w=int(h[k]['w'] * s), h=int(h[k]['h'] * s))
    head = json.dumps(h).encode(); os.makedirs(dst, exist_ok=True)
    open(f'{dst}/{os.path.basename(path)}', 'wb').write(struct.pack('<I', len(head)) + head + b''.join(blobs))
    return total

def flow(path, dst, size):
    """The same moves in the smaller frame: the vectors stay, and the header says they are now shorter and cover a smaller box.
    Working them out again from small frames is less exact."""
    b = gzip.decompress(open(path, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; h = json.loads(b[4:4 + n]); s = size / FULL
    h['box'] = [round(v * s) for v in h['box']]; h['q'] = h['q'] / s
    assert h['box'][2] % h['grid'][0] == 0, f'{size} px does not divide into the flow grid'
    head = json.dumps(h).encode(); open(f'{dst}/{os.path.basename(path)}', 'wb').write(gzip.compress(struct.pack('<I', len(head)) + head + b[4 + n:], 9, mtime=0))

if __name__ == '__main__':
    src, dst, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
    quality = [int(q) for q in sys.argv[4].split(',')] if len(sys.argv) > 4 and ',' in sys.argv[4] else [86, 80, 84]
    flag = lambda name, default: int(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default
    sample, every = flag('--sample', 0), flag('--mouth-every', 1)
    with Pool() as pool:
        total = 0
        for path in sorted(glob.glob(f'{src}/*.pack')):
            mb = resize(path, dst, size, quality, sample, every, pool) / 1e6; total += mb
            print(f'{os.path.basename(path):18} {os.path.getsize(path) / 1e6:6.1f} -> {mb:5.1f} MB', flush=True)
        if not sample:
            for path in glob.glob(f'{src}/*.flow'): flow(path, dst, size)
        print(f'{"all packs":18} {size} px, quality {quality}, mouth every {every}: {total:.1f} MB' + (' (estimate from a sample)' if sample else ''))
