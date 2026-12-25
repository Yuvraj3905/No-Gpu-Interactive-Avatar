import { FLAMEModel } from '../../../packages/core/src/renderer/splat/FLAMEModel.ts'
import { GaussianUpdater } from '../../../packages/core/src/renderer/splat/GaussianUpdater.ts'
import { SplatAsset } from '../../../packages/core/src/renderer/splat/SplatAsset.ts'
import { addTeeth } from '../../../packages/core/src/renderer/splat/teeth.ts'

const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('missing ' + u); return r.arrayBuffer() }

export async function loadAssets() {
  const names = ['template', 'shapedirs', 'exprdirs', 'posedirs', 'lbs_weights', 'joints', 'joint_parents', 'faces']
  const [t, s, e, p, w, j, jp, f, map, ply, lca] = await Promise.all([
    ...names.map((n) => get(`/flame/flame_${n}.bin`)), get('/flame/arkit_to_flame_expr.bin'), get('/avatar.ply'), get('/avatar-animated.lca'),
  ])
  const flame = addTeeth({
    templateVertices: new Float32Array(t), shapeDirs: new Float32Array(s), exprDirs: new Float32Array(e), poseDirs: new Float32Array(p),
    lbsWeights: new Float32Array(w), joints: new Float32Array(j), jointParents: new Int32Array(jp), jointCount: 5,
    faces: new Uint32Array(f), vertexCount: t.byteLength / 12, faceCount: f.byteLength / 12,
  })
  const asset = new SplatAsset(); await asset.load(lca)
  const splats = parsePly(ply), lw = flame.lbsWeights
  splats.eye = Uint8Array.from(splats.face, (f) => { const v = flame.faces[f * 3]; return lw[v * 5 + 3] + lw[v * 5 + 4] > 0.5 ? 1 : 0 })
  return { flame, shape: asset.getFLAMEShape(), map: new Float32Array(map), splats }
}

/** GaussianAvatars PLY: face-local splats, SH degree 3, binding_0 = face index. All properties are float32. */
function parsePly(buf) {
  const head = new TextDecoder().decode(buf.slice(0, 8192)), end = head.indexOf('end_header\n') + 11
  const lines = head.slice(0, end).split('\n'), props = lines.filter((l) => l.startsWith('property')).map((l) => l.split(' ')[2])
  const n = +lines.find((l) => l.startsWith('element vertex')).split(' ')[2], w = props.length
  const a = new Float32Array(buf.slice(end, end + n * w * 4)), at = Object.fromEntries(props.map((k, i) => [k, i]))
  const s = { n, xyz: new Float32Array(n * 3), face: new Uint32Array(n), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3), alpha: new Float32Array(n), rgb: new Float32Array(n * 3), sh: new Float32Array(n * 48) }
  for (let i = 0; i < n; i++) {
    const o = i * w, g = (k) => a[o + at[k]]
    s.xyz.set([g('x'), g('y'), g('z')], i * 3); s.face[i] = g('binding_0')
    const q = [0, 1, 2, 3].map((k) => g('rot_' + k)), l = Math.hypot(...q); s.quat.set(q.map((v) => v / l), i * 4)
    s.scale.set([0, 1, 2].map((k) => Math.exp(g('scale_' + k))), i * 3); s.alpha[i] = 1 / (1 + Math.exp(-g('opacity')))
    for (let c = 0; c < 3; c++) { s.sh[i * 48 + c * 16] = g('f_dc_' + c); for (let k = 0; k < 15; k++) s.sh[i * 48 + c * 16 + 1 + k] = a[o + at.f_rest_0 + c * 15 + k] }
  }
  return s
}

/** Bake view-dependent colour for the fixed camera. */
export function shadeSplats(s, pos, cam) {
  for (let i = 0; i < s.n; i++) {
    let x = pos[i * 3] - cam[0], y = pos[i * 3 + 1] - cam[1], z = pos[i * 3 + 2] - cam[2]; const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l
    const b = [0.28209479, -0.48860251 * y, 0.48860251 * z, -0.48860251 * x, 1.09254843 * x * y, -1.09254843 * y * z, 0.31539157 * (3 * z * z - 1), -1.09254843 * x * z, 0.54627422 * (x * x - y * y),
      -0.59004359 * y * (3 * x * x - y * y), 2.89061144 * x * y * z, -0.45702707 * y * (5 * z * z - 1), 0.37317633 * z * (5 * z * z - 3), -0.45702707 * x * (5 * z * z - 1), 1.44530572 * z * (x * x - y * y), -0.59004359 * x * (x * x - 3 * y * y)]
    for (let c = 0; c < 3; c++) { let v = 0.5; for (let k = 0; k < 16; k++) v += b[k] * s.sh[i * 48 + c * 16 + k]; s.rgb[i * 3 + c] = Math.max(0, v) }
  }
}

export class Rig {
  constructor({ flame, shape, splats }) {
    this.flame = flame; this.shape = shape; this.model = new FLAMEModel(flame)
    this.updater = new GaussianUpdater(flame.faces, splats.face, splats.xyz, splats.scale.map(Math.log), splats.quat); this.n = splats.n
  }
  pose({ expression = new Float32Array(100), jaw = [0, 0, 0], neck = [0, 0, 0], eyes = [0, 0, 0, 0, 0, 0], eyeSink = 0 } = {}) {
    const v = this.model.deform(this.shape, { expression, jawPose: Float32Array.from(jaw), neckPose: Float32Array.from(neck), eyePose: Float32Array.from(eyes) })
    // Eyeball splats bleed through compressed lids, so tuck the eyeballs back as the lids close.
    if (eyeSink) { const w = this.flame.lbsWeights; for (let i = 0; i < v.length / 3; i++) if (w[i * 5 + 3] + w[i * 5 + 4] > 0.5) v[i * 3 + 2] -= eyeSink }
    this.updater.updateFaceProperties(v); return this.updater.getFaceFrames()
  }
  positions() { const p = new Float32Array(this.n * 3); this.updater.transformGaussians(p, new Float32Array(this.n * 3), new Float32Array(this.n * 4)); return p }
}

/** Remove halo splats learned from the white capture backdrop. Teeth, eyeballs and skin highlights stay. */
export function removeBackdropHalo(s, limit = 0.62) {
  const base = 9976; let removed = 0
  for (let i = 0; i < s.n; i++) {
    if (s.face[i] >= base || s.eye[i]) continue
    const r = s.rgb[i * 3], g = s.rgb[i * 3 + 1], b = s.rgb[i * 3 + 2]
    if (Math.min(r, g, b) > limit && Math.max(r, g, b) - Math.min(r, g, b) < 0.18) { s.alpha[i] = 0; removed++ }
  }
  return removed
}
