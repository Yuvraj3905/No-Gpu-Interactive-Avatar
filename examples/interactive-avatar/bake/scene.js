/** Poses and draws the avatar for one emotion. Shared by the bake and by test renders. */
import { loadAssets, Rig, shadeSplats, removeBackdropHalo, repaintBackdropLight } from './rig.js'
import { SplatRenderer } from './splat-renderer.js'
import { REF, bindEyes, finishEyes } from './eyes.js'
import * as C from './config.js'
import X from './expressions.json'

const cam = C.CAMERA, scale = cam.focal * C.SIZE

const expr = (mix) => {
  const e = new Float32Array(100)
  for (const [k, w] of Object.entries(mix)) X[k].forEach((v, i) => { e[i] += v * w })
  return e
}
/** Lips already stretched by a strong emotion take less of the speech shape on top. */
const lips = (em, mix) => Object.fromEntries(Object.entries(mix).map(([k, w]) => [k, w * (em.lips?.[k] ?? 1)]))
const add = (a, b) => { const o = { ...a }; for (const k in b) o[k] = (o[k] ?? 0) + b[k]; return o }

/** Screen position of a world point. */
export const project = (x, y, z) => [C.SIZE / 2 + (x - cam.pos[0]) / (cam.pos[2] - z) * scale, C.SIZE / 2 - (y - cam.pos[1]) / (cam.pos[2] - z) * scale]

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

/** Smooth studio backdrop, part of every image so the player can blend solid pictures. */
function backdrop() {
  const c = new OffscreenCanvas(C.SIZE, C.SIZE), x = c.getContext('2d'), g = x.createRadialGradient(C.SIZE / 2, C.SIZE * 0.38, 0, C.SIZE / 2, C.SIZE * 0.38, C.SIZE * 0.8)
  C.BACKDROP.forEach((k, i) => g.addColorStop(i / (C.BACKDROP.length - 1), k))
  x.fillStyle = g; x.fillRect(0, 0, C.SIZE, C.SIZE)
  return c
}

export async function createScene() {
  const bg = backdrop()
  const A = await loadAssets(), rig = new Rig(A), r = new SplatRenderer(C.SIZE * C.SUPERSAMPLE), k = C.SUPERSAMPLE
  rig.pose()
  const rest = rig.positions()
  shadeSplats(A.splats, rest, cam.pos); repaintBackdropLight(A.splats, rest); removeBackdropHalo(A.splats)
  r.setSplats(A.splats, A.flame.faceCount)
  const joint = [...A.flame.joints.subarray(3, 6)]
  const loop = (em, i) => {
    const neck = C.headPose(i).map((v, n) => v + (em.tilt?.[n] ?? 0)), g = em.gaze ?? [0, 0], look = [-neck[0] + g[0], -neck[1] + g[1], 0]
    return { neck, eyes: [...look, ...look] }
  }
  rig.pose({ expression: expr(REF.em.x), ...loop(REF.em, REF.pose) })
  const eyes = bindEyes(rig)
  return {
    rig, gpu: r.gpu,
    /** Draw functions for emotion `em` at loop pose i. */
    at(em, i) {
      const { neck, eyes: look } = loop(em, i), jaw0 = em.jaw ?? 0
      const crop = (R, p) => { const [x, y] = track(p, joint, neck); return [Math.round(x + R.dx - R.w / 2), Math.round(y + R.dy - R.h / 2)] }
      return {
        m: crop(C.MOUTH, C.MOUTH_ANCHOR), e: crop(C.EYES, C.EYES_ANCHOR), jaw0,
        /** Draws into ctx at (dx, dy). rect = [x, y, w, h] in output pixels, or the full frame. */
        draw(ctx, dx, dy, { mix = {}, jaw = 0, close = 0, withEyes = true, rect = [0, 0, C.SIZE, C.SIZE] } = {}) {
          const c = r.render(rig.pose({ expression: expr(add(em.x, lips(em, mix))), jaw: [jaw0 + jaw, 0, 0], neck, eyes: look }), cam, rect.map((v) => v * k))
          ctx.drawImage(bg, ...rect, dx, dy, rect[2], rect[3])
          ctx.drawImage(c, rect[0] * k, rect[1] * k, rect[2] * k, rect[3] * k, dx, dy, rect[2], rect[3])
          if (withEyes) { const lid = em.lid ?? 0; finishEyes(ctx, rect[0] - dx, rect[1] - dy, rig, eyes, lid + close * (1 - lid)) }
        },
      }
    },
  }
}
