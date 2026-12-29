/**
 * Renders the avatar's layers on this machine's GPU, one pack per emotion.
 * Open /bake.html, or /bake.html?emotions=neutral,happy for a subset.
 * Pack = uint32 header length, JSON header, then concatenated WebP images.
 */
import { createScene } from './scene.js'
import * as C from './config.js'

const log = (t) => { document.getElementById('log').textContent = t }
const save = async (n, b) => { const r = await fetch('/save/' + n, { method: 'POST', body: b }); if (!r.ok) throw new Error('save ' + n) }
const only = new URLSearchParams(location.search).get('emotions')?.split(',')
async function main() {
  const scene = await createScene(), cell = (w, h, cols, rows) => { const c = new OffscreenCanvas(w * cols, h * rows); return [c, c.getContext('2d')] }
  const enc = (c, q) => c.convertToBlob({ type: 'image/webp', quality: q })
  const [base, bc] = cell(C.SIZE, C.SIZE, 1, 1), [mouth, mc] = cell(C.MOUTH.w, C.MOUTH.h, 4, 4), [eyes, ec] = cell(C.EYES.w, C.EYES.h, 1, C.BLINKS.length)
  const t0 = performance.now(); let done = 0
  const names = Object.keys(C.EMOTIONS).filter((n) => !only || only.includes(n))

  for (const name of names) {
    const em = C.EMOTIONS[name], blobs = [], poses = []; let at = 0
    const push = (b) => { blobs.push(b); at += b.size; return [at - b.size, b.size] }
    for (let i = 0; i < C.POSES; i++) {
      const p = scene.at(em, i), { m, e } = p, M_ = [...m, C.MOUTH.w, C.MOUTH.h], E_ = [...e, C.EYES.w, C.EYES.h]
      p.draw(bc, 0, 0)
      C.SHAPES.forEach((mix, y) => C.OPEN.forEach((o, x) => {
        const k = y * C.OPEN.length + x
        p.draw(mc, (k % 4) * C.MOUTH.w, (k >> 2) * C.MOUTH.h, { mix, jaw: o * C.JAW_MAX, rect: M_, withEyes: false })
      }))
      p.draw(mc, 3 * C.MOUTH.w, 3 * C.MOUTH.h, { mix: { press: 1.4 }, jaw: -p.jaw0, rect: M_, withEyes: false })
      C.BLINKS.forEach((close, k) => p.draw(ec, 0, k * C.EYES.h, { close, rect: E_ }))
      const [B, M, E] = await Promise.all([enc(base, 0.86), enc(mouth, 0.8), enc(eyes, 0.84)])
      poses.push({ base: push(B), mouth: push(M), eyes: push(E), m, e }); done++
      if (i % 8 === 0) { const s = (performance.now() - t0) / 1000; const t = `${name} ${i}/${C.POSES}, ${s.toFixed(0)}s, ${(s / done).toFixed(2)} s/pose, ${(at / 1e6).toFixed(1)} MB, ${scene.gpu}`; log(t); await save('progress-' + name + '.txt', t) }
    }
    const head = new TextEncoder().encode(JSON.stringify({ size: C.SIZE, pps: C.POSES_PER_SECOND, mouth: C.MOUTH, eyes: C.EYES, open: C.OPEN, blinks: C.BLINKS, poses }))
    await save(name + '.pack', new Blob([new Uint32Array([head.length]), head, ...blobs]))
  }
  log('done'); await save('done-' + (only?.[0] ?? 'all') + '.txt', `${scene.gpu} | ${names} | ${((performance.now() - t0) / 1000).toFixed(0)}s`)
}
main().catch(async (e) => { log(e.stack); await save('done-' + (only?.[0] ?? 'all') + '.txt', 'ERR ' + e.stack) })
