/**
 * Renders the avatar's layers on this machine's GPU, one pack per emotion.
 * Open /bake.html, or /bake.html?emotions=neutral,happy for a subset.
 * Pack = uint32 header length, JSON header, then concatenated WebP images.
 */
import { loadAssets, Rig, shadeSplats, removeBackdropHalo } from './rig.js'
import { SplatRenderer } from './splat-renderer.js'
import * as C from './config.js'
import X from './expressions.json'

const log = (t) => { document.getElementById('log').textContent = t }
const save = async (n, b) => { const r = await fetch('/save/' + n, { method: 'POST', body: b }); if (!r.ok) throw new Error('save ' + n) }
const only = new URLSearchParams(location.search).get('emotions')?.split(',')
const cam = C.CAMERA, scale = cam.focal * C.SIZE

const expr = (mix) => {
  const e = new Float32Array(100)
  for (const [k, w] of Object.entries(mix)) X[k].forEach((v, i) => { e[i] += v * w })
  return e
}
const add = (a, b) => { const o = { ...a }; for (const k in b) o[k] = (o[k] ?? 0) + b[k]; return o }

/** Screen position of a head-fixed point under a neck rotation. */
function track(point, joint, n) {
  let [x, y, z] = point.map((v, i) => v - joint[i])
  const l = Math.hypot(...n)
  if (l > 1e-9) {
    const [a, b, c] = n.map((v) => v / l), co = Math.cos(l), si = Math.sin(l), d = (a * x + b * y + c * z) * (1 - co)
    ;[x, y, z] = [x * co + (b * z - c * y) * si + a * d, y * co + (c * x - a * z) * si + b * d, z * co + (a * y - b * x) * si + c * d]
  }
  const p = [x + joint[0] - cam.pos[0], y + joint[1] - cam.pos[1], cam.pos[2] - z - joint[2]]
  return [C.SIZE / 2 + p[0] / p[2] * scale, C.SIZE / 2 - p[1] / p[2] * scale]
}

async function main() {
  const A = await loadAssets(), rig = new Rig(A), r = new SplatRenderer(C.SIZE)
  rig.pose(); shadeSplats(A.splats, rig.positions(), cam.pos); removeBackdropHalo(A.splats)
  r.setSplats(A.splats, A.flame.faceCount)
  const joint = [...A.flame.joints.subarray(3, 6)], cell = (w, h, cols, rows) => { const c = new OffscreenCanvas(w * cols, h * rows); return [c, c.getContext('2d')] }
  const enc = (c, q) => c.convertToBlob({ type: 'image/webp', quality: q })
  const [base, bc] = cell(C.SIZE, C.SIZE, 1, 1), [mouth, mc] = cell(C.MOUTH.w, C.MOUTH.h, 4, 4), [eyes, ec] = cell(C.EYES.w, C.EYES.h, 1, C.BLINKS.length)
  const t0 = performance.now(); let done = 0
  const names = Object.keys(C.EMOTIONS).filter((n) => !only || only.includes(n))

  for (const name of names) {
    const em = C.EMOTIONS[name], blobs = [], poses = []; let at = 0
    const push = (b) => { blobs.push(b); at += b.size; return [at - b.size, b.size] }
    for (let i = 0; i < C.POSES; i++) {
      const neck = C.headPose(i).map((v, k) => v + (em.tilt?.[k] ?? 0)), g = em.gaze ?? [0, 0]
      const look = [-neck[0] + g[0], -neck[1] + g[1], 0], eyesPose = [...look, ...look], jaw0 = em.jaw ?? 0
      const draw = (mix, jaw = 0, close = 0) => r.render(rig.pose({
        expression: expr(close ? add(add(em.x, mix), { blink: 1.35 * close * (1 - (em.x.blink ?? 0)) }) : add(em.x, mix)),
        jaw: [jaw0 + jaw, 0, 0], neck, eyes: eyesPose, eyeSink: close * 0.01,
      }), cam, Math.max(0, (close - 0.6) / 0.4))
      const crop = (R, p) => { const [x, y] = track(p, joint, neck); return [Math.round(x + R.dx - R.w / 2), Math.round(y + R.dy - R.h / 2)] }
      const m = crop(C.MOUTH, [0, -0.045, 0.054]), e = crop(C.EYES, [0, 0.023, 0.035])

      bc.drawImage(draw({}), 0, 0)
      C.SHAPES.forEach((s, y) => C.OPEN.forEach((o, x) => {
        const k = y * C.OPEN.length + x
        mc.drawImage(draw(s, o * C.JAW_MAX), m[0], m[1], C.MOUTH.w, C.MOUTH.h, (k % 4) * C.MOUTH.w, (k >> 2) * C.MOUTH.h, C.MOUTH.w, C.MOUTH.h)
      }))
      mc.drawImage(draw({ press: 1.4 }, -jaw0), m[0], m[1], C.MOUTH.w, C.MOUTH.h, 3 * C.MOUTH.w, 3 * C.MOUTH.h, C.MOUTH.w, C.MOUTH.h)
      C.BLINKS.forEach((b, k) => ec.drawImage(draw({}, 0, b), e[0], e[1], C.EYES.w, C.EYES.h, 0, k * C.EYES.h, C.EYES.w, C.EYES.h))
      const [B, M, E] = await Promise.all([enc(base, 0.86), enc(mouth, 0.8), enc(eyes, 0.84)])
      poses.push({ base: push(B), mouth: push(M), eyes: push(E), m, e }); done++
      if (i % 8 === 0) { const s = (performance.now() - t0) / 1000; const t = `${name} ${i}/${C.POSES}, ${s.toFixed(0)}s, ${(s / done).toFixed(2)} s/pose, ${(at / 1e6).toFixed(1)} MB, ${r.gpu}`; log(t); await save('progress-' + name + '.txt', t) }
    }
    const head = new TextEncoder().encode(JSON.stringify({ size: C.SIZE, pps: C.POSES_PER_SECOND, mouth: C.MOUTH, eyes: C.EYES, open: C.OPEN, blinks: C.BLINKS, poses }))
    await save(name + '.pack', new Blob([new Uint32Array([head.length]), head, ...blobs]))
  }
  log('done'); await save('done-' + (only?.[0] ?? 'all') + '.txt', `${r.gpu} | ${names} | ${((performance.now() - t0) / 1000).toFixed(0)}s`)
}
main().catch(async (e) => { log(e.stack); await save('done-' + (only?.[0] ?? 'all') + '.txt', 'ERR ' + e.stack) })
