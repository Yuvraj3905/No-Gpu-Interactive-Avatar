/**
 * Eyelids and pupils, finished in image space.
 *
 * Splats learned on an open eye tear when a lid is stretched over it, so the
 * lid is moved the way a real one does: his own lid skin and lashes slide down
 * over an eye that stays put. Points were picked on REF and follow the mesh.
 */
import { project } from './scene.js'

/** Reference frame the points were picked on: neutral emotion, loop pose 10, in 1024 px output. */
export const REF = { em: { x: { smile: 0.1 } }, pose: 10 }
const at = (pts) => pts.map(([x, y]) => [365 + x / 5, 395 + y / 5])
const EYES = [
  { iris: at([[325, 343]]), upper: at([[165, 365], [190, 330], [230, 295], [290, 265], [340, 260], [400, 278], [450, 312], [490, 352], [522, 385]]),
    lower: at([[165, 365], [200, 405], [240, 425], [290, 437], [350, 438], [400, 430], [450, 412], [490, 397], [522, 385]]) },
  { iris: at([[1229, 335]]), upper: at([[1058, 380], [1085, 335], [1120, 290], [1170, 257], [1230, 246], [1300, 260], [1350, 292], [1380, 322], [1398, 350]]),
    lower: at([[1058, 380], [1100, 406], [1150, 416], [1200, 425], [1250, 426], [1300, 419], [1350, 398], [1380, 372], [1398, 350]]) },
]
/** Distances above the lid margin, px: rigid lashes, skin fold, top of the moving skin. */
const LASH = 3.5, FOLD = 10, TOP = 21

/** Tie every picked point to its nearest mesh vertex. */
export function bindEyes(rig) {
  const V = rig.vertices, W = rig.flame.lbsWeights, n = 5023
  const nearest = ([x, y], ball) => {
    let best = Infinity, out
    for (let i = 0; i < n; i++) {
      if ((W[i * 5 + 3] + W[i * 5 + 4] > 0.5) !== ball || V[i * 3 + 2] < 0) continue
      const p = project(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]), d = Math.hypot(p[0] - x, p[1] - y)
      if (d < best) { best = d; out = [i, x - p[0], y - p[1]] }
    }
    return out
  }
  return EYES.map((e) => ({ iris: nearest(e.iris[0], true), upper: e.upper.map((p) => nearest(p, false)), lower: e.lower.map((p) => nearest(p, false)) }))
}

/** Smooth curve through points sorted by x (monotone cubic). */
function curve(p) {
  const n = p.length, d = [], m = []
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-3, p[i + 1][0] - p[i][0]))
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))
  return (x) => {
    let i = 0; while (i < n - 2 && x > p[i + 1][0]) i++
    const h = Math.max(1e-3, p[i + 1][0] - p[i][0]), t = Math.min(1, Math.max(0, (x - p[i][0]) / h)), a = t * t, b = a * t
    return (2 * b - 3 * a + 1) * p[i][1] + (b - 2 * a + t) * h * m[i] + (3 * a - 2 * b) * p[i + 1][1] + (b - a) * h * m[i + 1]
  }
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Apply pupils and lids to ctx, whose origin shows frame position (ox, oy). lid 0 open .. 1 closed. */
export function finishEyes(ctx, ox, oy, rig, bound, lid) {
  const V = rig.vertices, pos = ([i, dx, dy]) => { const p = project(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]); return [p[0] + dx, p[1] + dy] }
  for (const e of bound) {
    const up = e.upper.map(pos), lo = e.lower.map(pos), yu = curve(up), yl = curve(lo), [cx, cy] = pos(e.iris)
    const x0 = Math.floor(up[0][0]) - 1, x1 = Math.ceil(up[8][0]) + 1, y0 = Math.floor(Math.min(...up.map((p) => p[1]))) - TOP - 2, y1 = Math.ceil(Math.max(...lo.map((p) => p[1]))) + 4
    const w = x1 - x0, h = y1 - y0, img = ctx.getImageData(x0 - ox, y0 - oy, w, h), s = img.data
    // Pupil: the capture reflects the studio rig there. Calm the reflections, then restore a dark centre and one catchlight.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x + x0, Y = y + y0, o = (y * w + x) * 4, r = Math.hypot(X - cx, Y - cy)
      if (r > 17 || Y < yu(X) || Y > yl(X)) continue
      const inIris = 1 - smooth(13.5, 16.5, r), L = 0.3 * s[o] + 0.59 * s[o + 1] + 0.11 * s[o + 2], calm = inIris * Math.max(smooth(70, 120, L), 1 - smooth(25, 55, L)) * 0.88
      const ring = 0.8 + 0.35 * smooth(6, 12, r), tone = [96 * ring, 78 * ring, 46 * ring]
      const pupil = 1 - smooth(5.2, 7.2, r), glint = 1 - smooth(1.1, 2.6, Math.hypot(X - cx + 4, Y - cy + 5))
      for (let c = 0; c < 3; c++) { let v = s[o + c]; v += (tone[c] - v) * calm; v += ([16, 13, 12][c] - v) * pupil * 0.92; v += (225 - v) * glint * 0.85; s[o + c] = v }
    }
    if (lid > 0.002) {
      const src = s.slice()
      for (let x = 0; x < w; x++) {
        const X = x + x0; if (X <= up[0][0] || X >= up[8][0]) continue
        const u = yu(X), drop = Math.max(0, yl(X) + 3 * Math.min(1, (yl(X) - u) / 8) - u) * lid, taper = smooth(0, 5, Math.min(X - up[0][0], up[8][0] - X))
        if (drop < 0.05) continue
        // Source height above the open margin -> moved height. The fold moves a little, the lid plate a lot.
        const m = u + drop, fold = u - FOLD + drop * 0.35, top = u - TOP
        for (let y = 0; y < h; y++) {
          const Y = y + y0
          // The lowered lid and lashes shade what is left of the eye.
          if (Y >= m - 1 && Y < yl(X) + 2) { const o = (y * w + x) * 4, k = 1 - 0.55 * smooth(0.15, 0.8, lid) * taper * (1 - smooth(yl(X) - 2.5, yl(X) + 1.5, Y)); for (let c = 0; c < 3; c++) s[o + c] = src[o + c] = src[o + c] * k }
          if (Y <= top || Y >= m + 1) continue
          let q
          if (Y > m - LASH) q = u - (m - Y)
          else if (Y > fold) { const t = (Y - fold) / (m - LASH - fold); q = u - FOLD + t * (FOLD - LASH) }
          else { const t = (Y - top) / (fold - top); q = top + t * (TOP - FOLD) }
          const f = Math.max(0, Math.min(h - 1.001, q - y0)), i = Math.floor(f), t = f - i, cover = Math.min(1, m + 0.5 - Y), o = (y * w + x) * 4
          const lash = lid * smooth(m - 3.2, m - 1.2, Y) * smooth(2, 9, Math.min(X - up[0][0], up[8][0] - X))
          const plate = lid * smooth(fold - 2, fold + 6, Y) * (1 - smooth(m - 7, m - 2, Y)) * taper
          for (let c = 0; c < 3; c++) {
            let v = src[(i * w + x) * 4 + c] * (1 - t) + src[((i + 1) * w + x) * 4 + c] * t
            v += ([188, 134, 112][c] - v) * plate * 0.45
            v += ([62, 42, 34][c] - v) * lash * 0.6
            s[o + c] = src[o + c] * (1 - cover) + v * cover
          }
        }
      }
    }
    ctx.putImageData(img, x0 - ox, y0 - oy)
  }
}
