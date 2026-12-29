"""Pose, blink and lip-shape edits of one invented portrait, using LivePortrait (MIT parts only, no InsightFace)."""
import os, sys, time, numpy as np, cv2, torch, onnxruntime, yaml
HERE = os.path.dirname(os.path.abspath(__file__)); W = HERE + '/liveportrait/'
LP = os.environ['LP_CODE']; sys.path.insert(0, LP)
from src.utils.helper import load_model, concat_feat
from src.utils.camera import get_rotation_matrix, headpose_pred_to_degree
from src.utils.crop import crop_image
from src.utils.retargeting_utils import calc_eye_close_ratio, calc_lip_close_ratio

class Portrait:
    def __init__(self, path, box=None, scale=2.3, vy=-0.125, device='cuda'):
        """box: rough (cx, cy, size) of the face in pixels; defaults to a centered portrait."""
        self.dev = device; self.img = cv2.cvtColor(cv2.imread(path), cv2.COLOR_BGR2RGB); H, Wd = self.img.shape[:2]
        self.sess = onnxruntime.InferenceSession(W + 'landmark.onnx', providers=['CPUExecutionProvider'])
        cx, cy, s = box or (Wd / 2, H * .43, H * .5)
        M = np.array([[224 / s, 0, 112 - cx * 224 / s], [0, 224 / s, 112 - cy * 224 / s]], np.float32)
        lmk = self._lmk(cv2.warpAffine(self.img, M, (224, 224), flags=cv2.INTER_AREA)); lmk = (lmk - M[:, 2]) / M[0, 0]
        for _ in range(3): lmk = self.landmarks(self.img, lmk)
        self.lmk = lmk
        c = crop_image(self.img, lmk, dsize=512, scale=scale, vy_ratio=vy, flag_do_rot=True)
        self.crop, self.M_c2o, self.M_o2c = c['img_crop'], c['M_c2o'], c['M_o2c']
        self.lmk_crop = lmk @ self.M_o2c[:2, :2].T + self.M_o2c[:2, 2]
        cfg = yaml.safe_load(open(LP + '/src/config/models.yaml'))
        f = dict(F='appearance_feature_extractor', M='motion_extractor', W='warping_module', G='spade_generator', S='stitching_retargeting_module')
        self.m = {k: load_model(W + v + '.pth', cfg, device, v) for k, v in f.items()}
        x = torch.from_numpy(cv2.resize(self.crop, (256, 256), interpolation=cv2.INTER_AREA).astype(np.float32) / 255).permute(2, 0, 1)[None].to(device)
        with torch.no_grad(), self.amp():
            self.f = self.m['F'](x).float(); k = {a: b.float() for a, b in self.m['M'](x).items()}
        for a in ('pitch', 'yaw', 'roll'): k[a] = headpose_pred_to_degree(k[a])[:, None]
        k['kp'] = k['kp'].reshape(1, -1, 3); k['exp'] = k['exp'].reshape(1, -1, 3); self.k = k
        self.xs = self.kp(0, 0, 0, k['exp'])
        self.eye, self.lip = calc_eye_close_ratio(self.lmk_crop[None]), calc_lip_close_ratio(self.lmk_crop[None])
    def amp(self): return torch.autocast(device_type=self.dev[:4], dtype=torch.float16, enabled=self.dev != 'cpu')
    def _lmk(self, im224): return self.sess.run(None, {'input': (im224.astype(np.float32) / 255).transpose(2, 0, 1)[None]})[2][0].reshape(-1, 2) * 224
    def landmarks(self, img, lmk):
        c = crop_image(img, lmk, dsize=224, scale=1.5, vy_ratio=-.1); p = self._lmk(c['img_crop']); M = c['M_c2o']
        return p @ M[:2, :2].T + M[:2, 2]
    def kp(self, p, y, r, exp, zoom=1.0, tx=0, ty=0):
        k = self.k; R = get_rotation_matrix(k['pitch'] + p, k['yaw'] + y, k['roll'] + r)
        x = zoom * k['scale'][..., None] * (k['kp'] @ R + exp); x[..., :2] += k['t'][:, None, :2]
        x[..., 0] += tx; x[..., 1] += ty; return x
    def render(self, pitch=0, yaw=0, roll=0, eye=None, lip=None, smile=0, brow=0, gx=0, gy=0, aaa=0, eee=0, woo=0, pout=0, lower=0, knit=0, stitch=True, exp=None, tx=0, ty=0):
        """eye, lip: target opening ratios, None keeps the photo's own. The other values are LivePortrait's slider units."""
        d = self.k['exp'].clone()
        def a(i, j, v): d[0, i, j] += v
        if gx or gy:
            a(11, 0, gx * (.0007 if gx > 0 else .001)); a(15, 0, gx * (.001 if gx > 0 else .0007)); a(11, 1, -.0005 * gy); a(15, 1, -.0005 * gy); a(13, 1, -.00015 * gy); a(16, 1, -.00015 * gy)
        if smile:
            for i, j, v in ((20,1,-.01),(14,1,-.02),(17,1,.0065),(17,2,.003),(13,1,-.00275),(16,1,-.00275),(3,1,-.0035),(7,1,-.0035)): a(i, j, v * smile)
        if brow > 0: a(1, 1, brow * .001); a(2, 1, -brow * .001)
        elif brow: a(1, 0, -brow * .001); a(2, 0, brow * .001); a(1, 1, brow * .0003); a(2, 1, -brow * .0003)
        a(1, 1, -lower * .001); a(2, 1, lower * .001); a(1, 0, knit * .001); a(2, 0, -knit * .001)   # frown: brows down, brows together
        a(19, 1, aaa * .001); a(19, 2, aaa * .0001); a(17, 1, -aaa * .0001)          # jaw drop
        a(20, 2, -eee * .001); a(20, 1, -eee * .001); a(14, 1, -eee * .001)          # spread
        a(14, 1, woo * .001); a(3, 1, -woo * .0005); a(7, 1, -woo * .0005); a(17, 2, -woo * .0005)  # round
        a(19, 0, pout)
        if exp is not None: d = d + exp
        x = self.kp(pitch, yaw, roll, d, tx=tx, ty=ty); t = lambda v: torch.tensor(v, dtype=torch.float32, device=self.dev)
        with torch.no_grad():
            if eye is not None: x = x + self.m['S']['eye'](concat_feat(self.xs, t(np.concatenate([self.eye, [[eye]]], 1)))).reshape(1, -1, 3)
            if lip is not None: x = x + self.m['S']['lip'](concat_feat(self.xs, t(np.concatenate([self.lip, [[lip]]], 1)))).reshape(1, -1, 3)
            if stitch:
                s = self.m['S']['stitching'](concat_feat(self.xs, x)); x = x + s[..., :63].reshape(1, 21, 3); x[..., :2] += s[..., 63:65].reshape(1, 1, 2)
            with self.amp(): o = self.m['G'](feature=self.m['W'](self.f, kp_source=self.xs, kp_driving=x)['out'])
        return (o[0].float().clamp(0, 1).permute(1, 2, 0).cpu().numpy() * 255).round().astype(np.uint8)

if __name__ == '__main__':
    t = time.time(); P = Portrait(sys.argv[1], device=sys.argv[3] if len(sys.argv) > 3 else 'cuda'); print('load', round(time.time() - t, 1), 's; eye', P.eye, 'lip', P.lip)
    J = [dict(), dict(eye=0), dict(lip=.0), dict(lip=.25), dict(aaa=60), dict(aaa=110), dict(eee=14), dict(woo=14), dict(smile=.6), dict(yaw=8), dict(yaw=-8), dict(pitch=6)]
    L = [P.crop]; t = time.time()
    for j in J: L.append(P.render(**j))
    print('per image', round((time.time() - t) / len(J), 2), 's; peak GPU MB', torch.cuda.max_memory_allocated() // 2**20 if P.dev != 'cpu' else 0)
    while len(L) % 5: L.append(np.zeros_like(P.crop))
    cv2.imwrite(sys.argv[2], cv2.cvtColor(np.vstack([np.hstack(L[i:i + 5]) for i in range(0, len(L), 5)]), cv2.COLOR_RGB2BGR))
