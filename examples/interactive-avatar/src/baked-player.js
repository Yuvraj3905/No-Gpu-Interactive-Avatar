/**
 * Plays a pre-rendered photorealistic avatar on the CPU: no WebGL, no WebGPU.
 *
 * A pack holds a looping head motion as key poses. Each pose has a full frame,
 * an atlas of 16 mouth shapes and 3 eyelid stages. Per display frame we blend
 * the two nearest poses, with the mouth and lids mixed to the exact weights
 * requested. Images are decoded a few poses ahead, off the main thread.
 */
const LOOKAHEAD = 5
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
    for (let k = -1; k <= LOOKAHEAD; k++) keep.add(mod(i + k, n))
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

/**
 * Weights over the 16 mouth cells. open 0..1, shape -1 round .. 1 wide, press 0..1.
 * Cells are 3 lip shapes x 5 jaw openings, then pressed lips.
 */
export function mouthWeights({ open, shape, press }, steps) {
  const out = []
  const s = Math.max(-1, Math.min(1, shape)) + 1, row = Math.min(1, Math.floor(s)), fr = s - row
  const o = Math.max(0, Math.min(1, open)) * (steps - 1), col = Math.min(steps - 2, Math.floor(o)), fc = o - col
  const p = Math.max(0, Math.min(1, press))
  for (const [r, wr] of [[row, 1 - fr], [row + 1, fr]]) {
    for (const [c, wc] of [[col, 1 - fc], [col + 1, fc]]) {
      const w = wr * wc * (1 - p)
      if (w > 0.004) out.push([r * steps + c, w])
    }
  }
  if (p > 0.004) out.push([15, p])
  return out
}

export class BakedPlayer {
  constructor(container, baseUrl = './baked/') {
    this.baseUrl = baseUrl; this.container = container; this.packs = new Map()
    this.mouth = { open: 0, shape: 0, press: 0 }; this.mouthTarget = { ...this.mouth }
    this.time = 0; this.blinkAt = 1.5; this.blinkT = -1; this.nod = -1; this.energy = 0
    this.fade = 1; this.stats = { frames: 0, held: 0, work: 0 }
    this.loop = this.loop.bind(this)
  }

  async init(emotion = 'neutral') {
    const pack = await this.loadPack(emotion)
    await pack.prefetch(0)
    const { size, mouth, eyes } = pack
    this.out = cpuCanvas(size, size); this.container.appendChild(this.out.canvas)
    this.layers = [0, 1, 2, 3].map(() => cpuCanvas(size, size))
    this.mouthPatch = cpuCanvas(mouth.w, mouth.h); this.mouthMask = featherMask(mouth.w, mouth.h, 26)
    this.eyePatch = cpuCanvas(eyes.w, eyes.h); this.eyeMask = featherMask(eyes.w, eyes.h, 12)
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
    if (this.wanted !== name || this.current === pack) return
    this.previous = this.current; this.current = pack; this.emotion = name; this.fade = 0
  }

  setMouth(target) { this.mouthTarget = { open: 0, shape: 0, press: 0, ...target } }
  closeMouth() { this.setMouth({}) }
  playNod() { this.nod = 0 }

  pose() { return mod(this.time * this.current.pps, this.current.poses.length) }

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

  /** Draw one pose of one pack, with live mouth and lids, into ctx. */
  compose(ctx, pack, layers, mouth, lid) {
    ctx.drawImage(layers.base, 0, 0)
    const { mouth: M, eyes: E } = pack
    if (this.mouth.open > 0.004 || Math.abs(this.mouth.shape) > 0.01 || this.mouth.press > 0.01) {
      const c = this.mouthPatch
      c.globalCompositeOperation = 'source-over'
      let sum = 0
      for (const [cell, w] of mouth) {
        sum += w; c.globalAlpha = w / sum
        c.drawImage(layers.mouth, (cell % 4) * M.w, (cell >> 2) * M.h, M.w, M.h, 0, 0, M.w, M.h)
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
  }

  /** Blend the two poses around time t. Returns null if a pose is not decoded yet. */
  blended(pack, p, slot, mouth, lid) {
    const i = Math.floor(p), j = mod(i + 1, pack.poses.length)
    pack.prefetch(i)
    const a = pack.get(i), b = pack.get(j)
    if (!a || !b) return null
    const [A, B] = [this.layers[slot], this.layers[slot + 1]]
    this.compose(A, pack, a, mouth, lid); this.compose(B, pack, b, mouth, lid)
    A.globalAlpha = p - i; A.drawImage(B.canvas, 0, 0); A.globalAlpha = 1
    return A.canvas
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop)
    this.step(Math.min(0.1, (now - this.last) / 1000)); this.last = now
  }

  step(dt) {
    const t0 = performance.now()
    this.onFrame?.()
    const before = this.time
    this.time += dt
    const m = this.mouth, g = this.mouthTarget
    // Lips meet faster than the jaw swings.
    m.open = approach(m.open, g.open, 26, dt); m.shape = approach(m.shape, g.shape, 18, dt); m.press = approach(m.press, g.press, 40, dt)
    this.energy = approach(this.energy, g.open, 5, dt)
    const lid = this.blink(dt), weights = mouthWeights(m, this.current.open.length), p = this.pose()

    const frame = this.blended(this.current, p, 0, weights, lid)
    this.stats.frames++
    if (!frame) { this.time = before; this.stats.held++; return }
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / 0.35)
      const old = this.blended(this.previous, p, 2, weights, lid)
      if (old && this.fade < 1) { const c = this.layers[0]; c.globalAlpha = 1 - this.fade; c.drawImage(old, 0, 0); c.globalAlpha = 1 }
      if (this.fade >= 1) { this.previous.release(); this.previous = null }
    }

    // Small whole-frame motion on top of the baked head motion: breathing, speech emphasis, nod.
    let dy = Math.sin(this.time * 1.45) * 0.9 - this.energy * 3
    if (this.nod >= 0) { this.nod += dt / 0.75; if (this.nod >= 1) this.nod = -1; else dy += Math.sin(this.nod * Math.PI * 2) * Math.sin(this.nod * Math.PI) * 9 }
    const S = this.out.canvas.width, z = 1.035
    this.out.setTransform(z, 0, 0, z, (S - S * z) / 2, (S - S * z) / 2 + dy)
    this.out.drawImage(frame, 0, 0)
    this.stats.work += performance.now() - t0
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.out?.canvas.remove()
    this.packs.forEach((p) => p.then((x) => x.release(), () => {}))
  }
}
