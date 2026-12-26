/**
 * Plays a pre-rendered photorealistic avatar on the CPU: no WebGL, no WebGPU.
 *
 * A pack holds a looping head motion as key poses. Each pose has a full frame,
 * an atlas of 16 mouth shapes and 3 eyelid stages. Per display frame we blend
 * the two nearest poses, with the mouth and lids mixed to the exact weights
 * requested. Images are decoded a few poses ahead, off the main thread.
 */
/** Poses kept decoded on each side of the current one: the motion can run both ways. */
const LOOKAHEAD = 4
const mod = (a, n) => ((a % n) + n) % n
const approach = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt))

class Pack {
  static async load(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Missing avatar pack ${url}. Run "pnpm bake" first.`)
    const buf = await res.arrayBuffer(), len = new Uint32Array(buf, 0, 1)[0]
    const p = new Pack()
    Object.assign(p, JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))))
    p.buf = buf; p.start = 4 + len; p.cache = new Map()
    return p
  }

  /** Decoded layers of pose i, or undefined while decoding. */
  get(i) {
    const hit = this.cache.get(i)
    if (hit) return hit.layers
    const image = ([o, n]) => createImageBitmap(new Blob([new Uint8Array(this.buf, this.start + o, n)], { type: 'image/webp' }))
    const entry = { layers: undefined }
    this.cache.set(i, entry)
    const pose = this.poses[i]
    entry.ready = Promise.all([image(pose.base), image(pose.mouth), image(pose.eyes)]).then(([base, mouth, eyes]) => {
      if (this.cache.get(i) !== entry) return [base, mouth, eyes].forEach((b) => b.close())
      entry.layers = { base, mouth, eyes, m: pose.m, e: pose.e }
    })
    return undefined
  }

  prefetch(i) {
    const n = this.poses.length, keep = new Set()
    for (let k = 1 - LOOKAHEAD; k <= LOOKAHEAD; k++) keep.add(mod(i + k, n))
    for (const [k, entry] of this.cache) {
      if (keep.has(k)) continue
      this.cache.delete(k)
      if (entry.layers) for (const b of ['base', 'mouth', 'eyes']) entry.layers[b].close()
    }
    for (const k of keep) this.get(k)
    return this.cache.get(i).ready
  }

  release() {
    for (const { layers } of this.cache.values()) if (layers) for (const b of ['base', 'mouth', 'eyes']) layers[b].close()
    this.cache.clear()
  }
}

/** Plain 2D canvas kept in main memory, so drawing never needs a GPU. */
function cpuCanvas(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  return canvas.getContext('2d', { willReadFrequently: true })
}

/** Feathered edge so a layer melts into the frame below it. */
function featherMask(w, h, edge) {
  const c = cpuCanvas(w, h), d = c.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = Math.min(1, Math.min(x, y, w - 1 - x, h - 1 - y) / edge)
      d.data[(y * w + x) * 4 + 3] = 255 * t * t * (3 - 2 * t)
    }
  }
  c.putImageData(d, 0, 0)
  return c.canvas
}

/** Hold one cell for most of the way to the next, then switch over quickly. */
const settle = (f) => { const t = Math.max(0, Math.min(1, (f - 0.5) / 0.6 + 0.5)); return t * t * (3 - 2 * t) }

/**
 * Weights over the mouth cells. open 0..1, shape -1 round .. 1 wide, press 0..1.
 * Cells are lip shapes (round to wide) x jaw openings, then pressed lips. The pack says how many of each.
 * crisp: show one cell at a time where possible. Mixing photos of teeth looks like a double exposure.
 */
export function mouthWeights({ open, shape, press }, { open: opens, shapes = 3, crisp = false }) {
  const out = []
  const steps = opens.length
  const s = (Math.max(-1, Math.min(1, shape)) + 1) / 2 * (shapes - 1), row = Math.min(shapes - 2, Math.floor(s)), fr = crisp ? settle(s - row) : s - row
  const o = Math.max(0, Math.min(1, open))
  let col = 0; while (col < steps - 2 && o >= opens[col + 1]) col++
  const f = (o - opens[col]) / (opens[col + 1] - opens[col]), fc = crisp ? settle(f) : f
  const p = crisp ? settle(Math.max(0, Math.min(1, press))) : Math.max(0, Math.min(1, press))
  for (const [r, wr] of [[row, 1 - fr], [row + 1, fr]]) {
    for (const [c, wc] of [[col, 1 - fc], [col + 1, fc]]) {
      const w = wr * wc * (1 - p)
      if (w > 0.004) out.push([r * steps + c, w])
    }
  }
  if (p > 0.004) out.push([shapes * steps, p])
  return out
}

export class BakedPlayer {
  constructor(container, baseUrl = './baked/') {
    this.baseUrl = baseUrl; this.container = container; this.packs = new Map()
    this.mouth = { open: 0, shape: 0, press: 0 }; this.mouthTarget = { ...this.mouth }
    this.time = 0; this.phase = 0; this.speed = 0.6; this.speedTarget = 0.6; this.turnAt = 2; this.blinkAt = 1.5; this.blinkT = -1; this.nod = -1; this.energy = 0
    this.fade = 1; this.stats = { frames: 0, held: 0, work: 0 }
    this.loop = this.loop.bind(this)
  }

  async init(emotion = 'neutral') {
    const pack = await this.loadPack(emotion)
    await pack.prefetch(0)
    const { size, mouth, eyes } = pack
    this.out = cpuCanvas(size, size); this.container.appendChild(this.out.canvas)
    this.fading = cpuCanvas(size, size)
    this.container.style.overflow = 'hidden'
    this.out.canvas.style.transformOrigin = '50% 100%'
    this.mouthPatch = cpuCanvas(mouth.w, mouth.h); this.mouthMask = featherMask(mouth.w, mouth.h, size * 0.04)
    this.eyePatch = cpuCanvas(eyes.w, eyes.h); this.eyeMask = featherMask(eyes.w, eyes.h, size * 0.019)
    this.current = pack; this.emotion = emotion; this.last = performance.now()
    this.raf = requestAnimationFrame(this.loop)
  }

  loadPack(name) {
    if (!this.packs.has(name)) {
      const p = Pack.load(`${this.baseUrl}${name}.pack`)
      p.catch(() => this.packs.delete(name))
      this.packs.set(name, p)
    }
    return this.packs.get(name)
  }

  /** Crossfade to another emotion once its pack is ready. The latest call wins. */
  async setEmotion(name) {
    if (this.wanted === name) return
    this.wanted = name
    const pack = await this.loadPack(name)
    await pack.prefetch(Math.floor(this.pose()) + 1 < pack.poses.length ? Math.floor(this.pose()) + 1 : 0)
    while (this.fade < 1) await new Promise((r) => setTimeout(r, 30))
    if (pack.crisp) {
      await pack.prefetch((Math.floor(this.pose()) + 2) % pack.poses.length)
      await this.closeLids()
    }
    if (this.wanted !== name || this.current === pack) return
    this.previous = this.current; this.current = pack; this.emotion = name; this.fade = 0
  }

  setMouth(target) { this.mouthTarget = { open: 0, shape: 0, press: 0, ...target } }
  closeMouth() { this.setMouth({}) }
  playNod() { this.nod = 0 }

  pose() { return mod(this.phase * this.current.pps, this.current.poses.length) }

  /** Drift along the baked head motion at a changing pace, sometimes turning back, so it never reads as a loop. */
  drift(dt) {
    if (this.time > this.turnAt) {
      const lively = Math.min(1, this.energy * 3), flip = Math.random() < 0.35 ? -1 : 1
      this.speedTarget = Math.sign(this.speedTarget) * flip * (0.35 + Math.random() * 0.5 + lively * 0.7)
      this.turnAt = this.time + (lively > 0.3 ? 0.7 + Math.random() * 1.3 : 1.8 + Math.random() * 2.5)
    }
    this.speed = approach(this.speed, this.speedTarget, 2.2, dt)
    this.phase += this.speed * dt
  }

  /** Blink now and wait for the lids to meet: photos of two moods show double eyes and brows if mixed in plain sight. */
  async closeLids() {
    for (let i = 0; i < 60 && !(this.blinkT >= 0.06 && this.blinkT <= 0.12); i++) {
      if (this.blinkT < 0) this.blinkAt = this.time
      await new Promise(requestAnimationFrame)
    }
  }
  blink(dt) {
    if (this.blinkT < 0) {
      if (this.time >= this.blinkAt) this.blinkT = 0
      return 0
    }
    this.blinkT += dt
    const t = this.blinkT
    if (t > 0.26) { this.blinkT = -1; this.blinkAt = this.time + (Math.random() < 0.12 ? 0.15 : 2 + Math.random() * 3.5); return 0 }
    return t < 0.08 ? t / 0.08 : t < 0.12 ? 1 : 1 - (t - 0.12) / 0.14
  }

  /** Draw a pose's live mouth and lids over ctx, at the given opacity. */
  drawFace(ctx, pack, layers, mouth, lid, alpha) {
    const { mouth: M, eyes: E, cols = 4 } = pack
    ctx.globalAlpha = alpha
    if (this.mouth.open > 0.004 || Math.abs(this.mouth.shape) > 0.01 || this.mouth.press > 0.01) {
      const c = this.mouthPatch
      c.globalCompositeOperation = 'source-over'
      let sum = 0
      for (const [cell, w] of mouth) {
        sum += w; c.globalAlpha = w / sum
        c.drawImage(layers.mouth, (cell % cols) * M.w, Math.floor(cell / cols) * M.h, M.w, M.h, 0, 0, M.w, M.h)
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(this.mouthMask, 0, 0)
      ctx.drawImage(c.canvas, layers.m[0], layers.m[1])
    }
    if (lid > 0.01) {
      const c = this.eyePatch, stops = [0, ...pack.blinks]
      let k = 1; while (k < stops.length - 1 && lid > stops[k]) k++
      const f = Math.min(1, (lid - stops[k - 1]) / (stops[k] - stops[k - 1]))
      c.globalCompositeOperation = 'source-over'
      if (k === 1) c.drawImage(layers.base, layers.e[0], layers.e[1], E.w, E.h, 0, 0, E.w, E.h)
      else c.drawImage(layers.eyes, 0, (k - 2) * E.h, E.w, E.h, 0, 0, E.w, E.h)
      c.globalAlpha = f; c.drawImage(layers.eyes, 0, (k - 1) * E.h, E.w, E.h, 0, 0, E.w, E.h)
      c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(this.eyeMask, 0, 0)
      ctx.drawImage(c.canvas, layers.e[0], layers.e[1])
    }
    ctx.globalAlpha = 1
  }

  /** Blend the two poses around p into ctx. Returns false if a pose is not decoded yet. */
  drawPose(ctx, pack, p, mouth, lid) {
    const i = Math.floor(p), t = p - i
    pack.prefetch(i)
    const a = pack.get(i), b = pack.get(mod(i + 1, pack.poses.length))
    if (!a || !b) return false
    ctx.drawImage(a.base, 0, 0)
    ctx.globalAlpha = t; ctx.drawImage(b.base, 0, 0)
    this.drawFace(ctx, pack, a, mouth, lid, 1)
    this.drawFace(ctx, pack, b, mouth, lid, t)
    return true
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop)
    this.step(Math.min(0.1, (now - this.last) / 1000)); this.last = now
  }

  step(dt) {
    const t0 = performance.now()
    this.onFrame?.()
    const before = this.phase
    this.time += dt; this.drift(dt)
    const m = this.mouth, g = this.mouthTarget
    // Lips meet faster than the jaw swings.
    m.open = approach(m.open, g.open, 26, dt); m.shape = approach(m.shape, g.shape, 18, dt); m.press = approach(m.press, g.press, 40, dt)
    this.energy = approach(this.energy, g.open, 5, dt)
    const lid = this.blink(dt), weights = mouthWeights(m, this.current), p = this.pose()

    const drawn = this.drawPose(this.out, this.current, p, weights, lid)
    this.stats.frames++
    if (!drawn) { this.phase = before; this.stats.held++; return }
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / (this.current.crisp ? 0.1 : 0.35))
      if (this.fade < 1 && this.drawPose(this.fading, this.previous, p, weights, lid)) {
        this.out.globalAlpha = 1 - this.fade; this.out.drawImage(this.fading.canvas, 0, 0); this.out.globalAlpha = 1
      }
      if (this.fade >= 1) { this.previous.release(); this.previous = null }
    }

    // A pack with a real room behind the person has its body motion baked in: moving the whole picture would shake the room.
    if (this.current.still) { this.stats.work += performance.now() - t0; return }

    // Body motion on top of the baked head motion: breathing, slow sway, nod. No rotation: too slow without a GPU.
    let dy = Math.sin(this.time * 1.45) * 1.1 - this.energy * 1.5
    const sway = Math.sin(this.time * 0.53) * 0.35 + Math.sin(this.time * 0.31 + 1) * 0.25
    if (this.nod >= 0) { this.nod += dt / 0.75; if (this.nod >= 1) this.nod = -1; else dy += Math.sin(this.nod * Math.PI * 2) * Math.sin(this.nod * Math.PI) * 9 }
    this.out.canvas.style.transform = `translate(${sway.toFixed(3)}%, ${(dy / 6.4).toFixed(3)}%) scale(1.035)`
    this.stats.work += performance.now() - t0
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.out?.canvas.remove()
    this.packs.forEach((p) => p.then((x) => x.release(), () => {}))
  }
}
