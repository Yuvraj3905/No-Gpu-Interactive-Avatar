import { FLAMEModel } from '../../../packages/core/src/renderer/splat/FLAMEModel.ts'
import { GaussianUpdater } from '../../../packages/core/src/renderer/splat/GaussianUpdater.ts'
import { SplatAsset } from '../../../packages/core/src/renderer/splat/SplatAsset.ts'
import { addTeeth } from '../../../packages/core/src/renderer/splat/teeth.ts'

const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('missing ' + u); return r.arrayBuffer() }

export async function loadAssets() {
  const names = ['template', 'shapedirs', 'exprdirs', 'posedirs', 'lbs_weights', 'joints', 'joint_parents', 'faces']
  const [t, s, e, p, w, j, jp, f, map, ply, lca, off] = await Promise.all([
    ...names.map((n) => get(`/flame/flame_${n}.bin`)), get('/flame/arkit_to_flame_expr.bin'), get('/avatar.ply'), get('/avatar-animated.lca'), get(new URL('./static_offset.bin', import.meta.url).href),
  ])
  const flame = addTeeth({
    templateVertices: new Float32Array(t), shapeDirs: new Float32Array(s), exprDirs: new Float32Array(e), poseDirs: new Float32Array(p),
    lbsWeights: new Float32Array(w), joints: new Float32Array(j), jointParents: new Int32Array(jp), jointCount: 5,
    faces: new Uint32Array(f), vertexCount: t.byteLength / 12, faceCount: f.byteLength / 12,
  })
  // The capture's own per-vertex shape correction. Teeth are built first: they were trained without it.
  new Float32Array(off).forEach((v, i) => { flame.templateVertices[i] += v })
  roundEars(flame.templateVertices)
  pinJawOutline(flame)
  const asset = new SplatAsset(); await asset.load(lca)
  const splats = parsePly(ply), lw = flame.lbsWeights
  splats.eye = Uint8Array.from(splats.face, (f) => { const v = flame.faces[f * 3]; return lw[v * 5 + 3] + lw[v * 5 + 4] > 0.5 ? 1 : 0 })
  return { flame, shape: asset.getFLAMEShape(), map: new Float32Array(map), splats }
}

/**
 * The capture never recorded the outer rim of the ears, so the visible part ended in a
 * false point. Move that skin onto a round outline. [x, y, radius, dx, dy] in metres.
 */
const EAR_FIXES = [[-0.0943, 0.0243, 0.0058, 0.0042, -0.0016], [-0.0905, 0.0095, 0.0072, -0.0026, 0], [0.0971, 0.0195, 0.0058, -0.0042, 0.0004]]
function roundEars(v) {
  for (let i = 0; i < 5023 * 3; i += 3) {
    if (Math.abs(v[i]) < 0.07) continue
    let dx = 0, dy = 0
    for (const [x, y, r, a, b] of EAR_FIXES) { const w = Math.exp(-((v[i] - x) ** 2 + (v[i + 1] - y) ** 2) / (2 * r * r)); dx += a * w; dy += b * w }
    v[i] += dx; v[i + 1] += dy
  }
}

/** Strong expressions would drag splats off the side of the jaw. Fade expression movement out towards the outline. */
function pinJawOutline({ templateVertices: v, exprDirs: d }) {
  const fade = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
  for (let i = 0; i < 5023; i++) {
    const keep = 1 - fade(0.030, 0.066, Math.abs(v[i * 3])) * (1 - fade(-0.005, 0.015, v[i * 3 + 1]))
    if (keep < 1) for (let k = i * 300; k < i * 300 + 300; k++) d[k] *= keep
  }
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
  pose({ expression = new Float32Array(100), jaw = [0, 0, 0], neck = [0, 0, 0], eyes = [0, 0, 0, 0, 0, 0] } = {}) {
    const v = this.model.deform(this.shape, { expression, jawPose: Float32Array.from(jaw), neckPose: Float32Array.from(neck), eyePose: Float32Array.from(eyes) })
    this.vertices = v
    this.updater.updateFaceProperties(v); return this.updater.getFaceFrames()
  }
  positions() { const p = new Float32Array(this.n * 3); this.updater.transformGaussians(p, new Float32Array(this.n * 3), new Float32Array(this.n * 4)); return p }
}

/** Backdrop light also greyed the skin along the jaw and bleached the shirt outline. Restore plain skin and shirt colour. */
export function repaintBackdropLight(s, pos) {
  for (let i = 0; i < s.n; i++) {
    const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], c = s.rgb.subarray(i * 3, i * 3 + 3), lo = Math.min(...c), hi = Math.max(...c)
    if (y < -0.122 && x > 0.045 && c[0] - c[2] < 0.07 && lo > 0.36) { s.alpha[i] *= lo > 0.62 ? 0 : Math.min(1, Math.max(0, (0.145 - x) / 0.06)); const l = Math.min(1, 0.9 + 0.1 * lo); c.set([0.335 * l, 0.40 * l, 0.47 * l]); continue }
    if (y < -0.112 && x > 0.052 && x < 0.1 && c[0] - c[2] >= 0.07 && hi > 0.62) { c.set([c[0], c[1], c[2]].map((v) => v * 0.55 / hi)); continue }
    if (y < -0.122 && x > 0.14 && hi > 0.42) { c.set([c[0], c[1], c[2]].map((v) => v * 0.42 / hi)); continue }
    if (y < -0.122 && x > 0.045 && hi < 0.2) { c.set([0.2, 0.235, 0.275]); continue }
    if (s.face[i] >= 9976 || x < 0.026 || y > -0.03 || y < -0.112 || lo < 0.42 || hi - lo > 0.16) continue
    const l = Math.min(0.5, 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 0.5
    c.set([0.62 * l, 0.475 * l, 0.40 * l])
  }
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
