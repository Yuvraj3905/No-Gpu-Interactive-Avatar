/**
 * Plays a pre-rendered photorealistic avatar on the CPU: no WebGL, no WebGPU.
 *
 * A pack holds a looping head motion as key poses. Each pose has a full frame,
 * an atlas of 16 mouth shapes and 3 eyelid stages. Per display frame we blend
 * the two nearest poses, with the mouth and lids mixed to the exact weights
 * requested. Images are decoded a few poses ahead, off the main thread.
 */
/** Shoulder motion of still packs, in pixels of a 1024 frame: rows from the neck down slide sideways, reaching full strength BODY_RISE lower. */
const BODY_TOP = 640, BODY_RISE = 170, BODY_STRIP = 8
/** How much of the head's sideways travel the shoulders copy. 0 turns the follow off. */
const BODY_FOLLOW = 0.22
/** Nod of still packs, in pixels of a 1024 frame: the band that holds the head, and how far the chin dips. The band's sides fade out over the wall. */
const NOD = { x: 180, w: 680, top: 120, chin: 560, neck: 640, end: 776, depth: 10, feather: 90, strip: 8 }
/** The measures above for a frame of another size. Smaller packs are the same picture with fewer pixels. */
function measures(size) {
  const k = size / 1024, r = (v) => Math.round(v * k), strip = Math.max(2, r(BODY_STRIP))
  return { k, bodyTop: r(BODY_TOP), bodyRise: BODY_RISE * k, strip, nod: { x: r(NOD.x), w: r(NOD.w), top: r(NOD.top), chin: r(NOD.chin), neck: r(NOD.neck), end: r(NOD.end), depth: NOD.depth * k, feather: r(NOD.feather) } }
}
/** Frame work, in ms, above which a slow device is given every second frame, and below which it gets them all again. */
const SLOW_FRAME = 13, FAST_FRAME = 6
/** Poses kept decoded on each side of the current one: the motion can run both ways. */
const LOOKAHEAD = 4
/** Poses fetched ahead on each side, about a second of head travel. Fewer saves download on moods shown briefly; too few and the head waits for the network. */
const FETCH_AHEAD = 16
const mod = (a, n) => ((a % n) + n) % n
const approach = (v, target, rate, dt) => v + (target - v) * (1 - Math.exp(-rate * dt))
const ease = (t) => t * t * (3 - 2 * t)
/** Critically damped spring, exact for any frame time. Unlike approach() it also eases in, the way a jaw starts to move. Returns [value, speed]. */
export function spring(x, v, target, rate, dt) {
  const d = x - target, k = (v + rate * d) * dt, e = Math.exp(-rate * dt)
  return [target + (d + k) * e, (v - rate * k) * e]
}

const RB = 0xff00ff
/**
 * Colour of packed RGBA photo D (w wide) at a point between pixels. This runs for every moved pixel, so it is
 * whole-number maths with weights out of 128: red and blue are mixed in one go and nothing leaves 31 bits.
 */
function tap(D, w, px, py) {
  const ix = px | 0, iy = py | 0, tx = ((px - ix) * 128) | 0, ty = ((py - iy) * 128) | 0, i = iy * w + ix
  const w11 = (tx * ty) >> 7, w10 = tx - w11, w01 = ty - w11, w00 = 128 - tx - ty + w11
  const a = D[i], b = D[i + 1], c = D[i + w], d = D[i + w + 1]
  return (((a & RB) * w00 + (b & RB) * w10 + (c & RB) * w01 + (d & RB) * w11) >> 7 & RB)
    | (((a >> 8 & 255) * w00 + (b >> 8 & 255) * w10 + (c >> 8 & 255) * w01 + (d >> 8 & 255) * w11) >> 7 << 8)
}

/**
 * Mix photo A into photo B at s = 0..1 by sliding pixels along F instead of fading them, so a brow moves up
 * rather than showing twice. Photos are w x h, one Int32 per RGBA pixel (signed keeps the maths in whole numbers). F holds one (x, y) move in pixels,
 * from A to B, per cell x cell block; the photos start (ox, oy) pixels into F's area. Still parts are a plain fade.
 */
export function morphPixels(A, B, O, w, h, F, gw, gh, cell, s, ox = 0, oy = 0) {
  const s7 = Math.round(s * 128), r7 = 128 - s7, r = 1 - s, xm = w - 1.001, ym = h - 1.001, row = gw * 2
  const gx = new Int32Array(w), fx = new Float32Array(w), U = new Float32Array(gw), V = new Float32Array(gw)
  for (let x = 0; x < w; x++) { const g = Math.max(0, Math.min(gw - 1, (x + ox + 0.5) / cell - 0.5)); gx[x] = Math.min(gw - 2, g | 0); fx[x] = g - gx[x] }
  for (let y = 0, o = 0; y < h; y++) {
    const g = Math.max(0, Math.min(gh - 1, (y + oy + 0.5) / cell - 0.5)), g0 = Math.min(gh - 2, g | 0), fy = g - g0
    for (let k = 0, i = g0 * row; k < gw; k++, i += 2) { U[k] = F[i] + (F[i + row] - F[i]) * fy; V[k] = F[i + 1] + (F[i + row + 1] - F[i + 1]) * fy }
    for (let x = 0; x < w; x++, o++) {
      const k = gx[x], u = U[k] + (U[k + 1] - U[k]) * fx[x], v = V[k] + (V[k + 1] - V[k]) * fx[x]
      let a = A[o], b = B[o]
      if (u * u + v * v > 0.2) { // under half a pixel nobody sees a move
        // A's pixel has come s of the way, B's has the rest still to go.
        a = tap(A, w, Math.max(0, Math.min(xm, x - s * u)), Math.max(0, Math.min(ym, y - s * v)))
        b = tap(B, w, Math.max(0, Math.min(xm, x + r * u)), Math.max(0, Math.min(ym, y + r * v)))
      }
      O[o] = 0xff000000 | (((a & RB) * r7 + (b & RB) * s7 + 0x400040) >> 7 & RB) | (((a >> 8 & 255) * r7 + (b >> 8 & 255) * s7 + 64) >> 7 << 8)
    }
  }
}

const LAYERS = ['base', 'mouth', 'eyes']
/** Enough of a pack's start to hold its list of poses and, in the small packs, the first frame as well: a picture from one request. */
const HEAD = 49152

/** Bytes first..last of a file. whole: the server ignored the range and sent the entire file. */
async function bytes(url, first, last) {
  const res = await fetch(url, { headers: { Range: `bytes=${first}-${last}` } })
  if (!res.ok) throw new Error(`Missing avatar pack ${url}. Run "pnpm bake" first.`)
  return { buf: await res.arrayBuffer(), whole: res.status !== 206 }
}

/**
 * One mood. Only the list of poses is read at first. A pose's images are fetched when the head gets near it,
 * so a mood shows after a few hundred KB instead of the whole file, and a mood nobody sees costs nothing.
 */
/**
 * What to show for a mix of moods, given as weights: { happy: 0.6 } is a mild smile, { happy: 0.5, surprised: 0.5 } is both at once.
 * The answer is a point on the way from one pack to another: level 0 is base alone, 1 is top alone.
 * Only two packs can be on screen, so a third mood is dropped, and two moods are shown at full strength between them.
 * blends false (no flow files): the strongest mood alone.
 */
export function mixGoal(mix, blends = true) {
  const [a, b] = Object.entries(mix).filter(([name, w]) => name !== 'neutral' && w > 0.02).sort((x, y) => y[1] - x[1])
  if (!a) return { base: 'neutral', top: 'neutral', level: 1 }
  if (!blends || (!b && a[1] > 0.98)) return { base: 'neutral', top: a[0], level: 1 }
  return b ? { base: a[0], top: b[0], level: +(b[1] / (a[1] + b[1])).toFixed(2) } : { base: 'neutral', top: a[0], level: +a[1].toFixed(2) }
}

/**
 * Steps from what is on screen to a goal. On screen: pack `to` alone, or part-way (`level`) from pack `from` to it.
 * ['level', x] slides the current pair to x; at 0 or 1 one pack is alone again. ['go', pack, x] starts a new pair from the pack that is alone.
 * A pack is only ever swapped while it is invisible, so every step is a smooth morph.
 */
export function planMix({ from, to, level }, goal) {
  const steps = [], pure = goal.level === 1
  let alone = to
  if (from) {
    if (!pure && from === goal.base && to === goal.top) return [['level', goal.level]]
    if (!pure && from === goal.top && to === goal.base) return [['level', +(1 - goal.level).toFixed(2)]]
    const wanted = pure ? [goal.top] : [goal.base, goal.top], end = wanted.includes(to) ? 1 : wanted.includes(from) ? 0 : Math.round(level)
    steps.push(['level', end]); alone = end ? to : from
  }
  if (pure) { if (alone !== goal.top) steps.push(['go', goal.top, 1]) }
  else if (alone === goal.base) steps.push(['go', goal.top, goal.level])
  else if (alone === goal.top) steps.push(['go', goal.base, +(1 - goal.level).toFixed(2)])
  else steps.push(['go', goal.base, 1], ['go', goal.top, goal.level])
  return steps
}

class Pack {
  static async load(url, flow) {
    let head = await bytes(url, 0, HEAD - 1), len = new Uint32Array(head.buf, 0, 1)[0]
    if (!head.whole && head.buf.byteLength < 4 + len) head = await bytes(url, 0, 3 + len)
    const p = new Pack()
    Object.assign(p, JSON.parse(new TextDecoder().decode(new Uint8Array(head.buf, 4, len))))
    p.url = url; p.start = 4 + len; p.cache = new Map(); p.raw = new Map(); p.head = head.buf
    if (head.whole) p.buf = head.buf
    p.mx = p.poses.reduce((s, q) => s + q.m[0], 0) / p.poses.length
    if (flow) p.flow = await Pack.loadFlow(url.replace(/\.pack$/, '.flow')).catch((err) => console.warn(`No ${url} flow, fading instead:`, err.message))
    return p
  }

  /** How far each part of the face sits from the neutral pack, per pose. Written by bake/maya/flows.py. */
  static async loadFlow(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`status ${res.status}`)
    const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), len = new Uint32Array(buf, 0, 1)[0]
    return { ...JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))), data: new Int8Array(buf, 4 + len) }
  }

  /** The first frame alone, to show while the rest loads. Often it came with the list of poses and costs no request. */
  async poster() {
    const [o, n] = this.poses[0].base, at = this.start + o
    const buf = at + n <= this.head.byteLength ? this.head.slice(at, at + n) : await bytes(this.url, at, at + n - 1).then((r) => r.whole ? r.buf.slice(at, at + n) : r.buf)
    return createImageBitmap(new Blob([buf], { type: 'image/webp' }))
  }

  /** The file bytes of pose i as { buf, off }: a layer [o, n] is at buf[off + o .. off + o + n]. Fetched once, in one request. */
  bytes(i) {
    if (this.buf) return Promise.resolve({ buf: this.buf, off: this.start })
    if (!this.raw.has(i)) {
      const parts = LAYERS.map((k) => this.poses[i][k]).filter(Boolean)
      const first = Math.min(...parts.map(([o]) => o)), last = Math.max(...parts.map(([o, n]) => o + n)) - 1
      const got = bytes(this.url, this.start + first, this.start + last).then(({ buf, whole }) => whole ? { buf: this.buf = buf, off: this.start } : { buf, off: -first })
      // Offline or a dropped request: try again, but not on every frame.
      got.catch(() => setTimeout(() => this.raw.delete(i), 1000))
      this.raw.set(i, got)
    }
    return this.raw.get(i)
  }

  /** The pose whose mouth shapes pose i uses. A small pack keeps them for every few poses only: a neighbour's look the same. */
  mouthPose(i) { const e = this.mouthEvery ?? 1; return mod(Math.round(i / e) * e, this.poses.length) }

  /** True when everything needed to draw between poses i and i + 1 is decoded. */
  ready(i) {
    return [i, mod(i + 1, this.poses.length)].every((j) => this.get(j) && (!this.mouthEvery || this.get(this.mouthPose(j))))
  }

  /** Decoded layers of pose i, or undefined while loading. A pack that never speaks has no mouth layer. */
  get(i) {
    const hit = this.cache.get(i)
    if (hit) return hit.layers
    const entry = { layers: undefined }, pose = this.poses[i]
    this.cache.set(i, entry)
    entry.ready = this.bytes(i).then(({ buf, off }) => Promise.all(LAYERS.map((k) => pose[k] && createImageBitmap(new Blob([new Uint8Array(buf, off + pose[k][0], pose[k][1])], { type: 'image/webp' })))))
      .then(([base, mouth, eyes]) => {
        if (this.cache.get(i) !== entry) return [base, mouth, eyes].forEach((b) => b?.close())
        entry.layers = { base, mouth, eyes, m: pose.m, e: pose.e }
      })
    entry.ready.catch(() => { if (this.cache.get(i) === entry) this.cache.delete(i) })
    return undefined
  }

  prefetch(i) {
    const n = this.poses.length, keep = new Set()
    for (let k = 1 - LOOKAHEAD; k <= LOOKAHEAD; k++) keep.add(mod(i + k, n))
    for (const [k, entry] of this.cache) {
      if (keep.has(k)) continue
      this.cache.delete(k)
      if (entry.layers) for (const b of LAYERS) entry.layers[b]?.close()
    }
    for (const k of keep) this.get(k)
    this.fill(i)
    return this.cache.get(i).ready
  }

  /** While this pack is on screen, fetch the poses around the current one, one request at a time, nearest first, so the head does not wait for the network. */
  fill(i) {
    if (this.filling || this.buf) return
    const n = this.poses.length
    for (let d = LOOKAHEAD; d <= Math.min(FETCH_AHEAD, n / 2); d++) {
      const k = [mod(i + d, n), mod(i - d, n)].find((q) => !this.raw.has(q))
      if (k === undefined) continue
      this.filling = true
      this.bytes(k).catch(() => new Promise((r) => setTimeout(r, 1000))).finally(() => { this.filling = false })
      return
    }
  }

  release() {
    for (const { layers } of this.cache.values()) if (layers) for (const b of LAYERS) layers[b]?.close()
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

/** Opaque in the middle, fading to nothing at the left and right edges. */
function sideMask(w, h, edge) {
  const c = cpuCanvas(w, h), g = c.createLinearGradient(0, 0, w, 0)
  for (const [at, a] of [[0, 0], [edge / w, 1], [1 - edge / w, 1], [1, 0]]) g.addColorStop(at, `rgba(0,0,0,${a})`)
  c.fillStyle = g; c.fillRect(0, 0, w, h)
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
  /** flows: every pack but neutral has a .flow beside it, so moods morph into each other instead of cutting. */
  constructor(container, baseUrl = './baked/', flows = false) {
    this.baseUrl = baseUrl; this.container = container; this.packs = new Map(); this.flows = flows
    this.mouth = { open: 0, shape: 0, press: 0 }; this.mouthTarget = { ...this.mouth }; this.mouthSpeed = { open: 0, shape: 0, press: 0 }
    this.time = 0; this.phase = 0; this.speed = 0.6; this.speedTarget = 0.6; this.turnAt = 2; this.blinkAt = 1.5; this.blinkT = -1; this.nod = -1; this.energy = 0
    this.level = 1; this.leg = { from: 1, to: 1, t: 1 }; this.fadeTime = 0.35; this.stride = 1; this.tick = 0; this.cost = 0; this.stats = { frames: 0, held: 0, work: 0 }
    this.loop = this.loop.bind(this)
  }

  async init(emotion = 'neutral') {
    const pack = await this.loadPack(emotion)
    const { size, mouth, eyes } = pack
    this.out = cpuCanvas(size, size); this.container.appendChild(this.out.canvas)
    // A still picture at once: on a slow connection the poses that let her move take seconds more.
    this.out.drawImage(await pack.poster(), 0, 0); this.stats.poster = performance.now()
    // Then only the two poses she needs to start moving. Asking for more at once would share the connection and delay these.
    pack.get(0); pack.get(1)
    await Promise.all([0, 1].map((i) => pack.cache.get(i).ready))
    const px = this.px = measures(size), nod = px.nod
    this.fading = cpuCanvas(size, size); this.body = cpuCanvas(size, size - px.bodyTop)
    this.head = cpuCanvas(nod.w, nod.end - nod.top); this.headMask = sideMask(nod.w, nod.end - nod.top, nod.feather)
    this.container.style.overflow = 'hidden'
    this.out.canvas.style.transformOrigin = '50% 100%'
    this.mouthPatch = cpuCanvas(mouth.w, mouth.h); this.mouthMask = featherMask(mouth.w, mouth.h, size * 0.04)
    this.eyePatch = cpuCanvas(eyes.w, eyes.h); this.eyeMask = featherMask(eyes.w, eyes.h, size * 0.019)
    this.current = pack; this.emotion = emotion; this.names = { from: null, to: emotion }; this.last = performance.now()
    this.raf = requestAnimationFrame(this.loop)
  }

  loadPack(name) {
    if (!this.packs.has(name)) {
      const p = Pack.load(`${this.baseUrl}${name}.pack`, this.flows && name !== 'neutral')
      p.catch(() => this.packs.delete(name))
      this.packs.set(name, p)
    }
    return this.packs.get(name)
  }

  /** Change to one mood over the given seconds. The latest call wins. */
  setEmotion(name, seconds = 0.45) { return this.setMix({ [name]: 1 }, seconds) }

  /**
   * Change to a mix of moods: { happy: 0.6 } or { happy: 0.5, surprised: 0.5 }. See mixGoal. The latest call wins.
   * A mix that is held costs a morph on every frame; one mood at full strength costs nothing once it has arrived.
   */
  async setMix(mix, seconds = 0.45) {
    const goal = mixGoal(mix, this.flows), key = JSON.stringify(goal)
    if (this.wanted === key) return
    this.wanted = key
    const stale = () => this.wanted !== key
    const settled = async () => { while (this.leg.t < 1 && !stale()) await new Promise((r) => setTimeout(r, 30)) }
    await settled()
    if (stale()) return
    for (const [kind, a, b] of planMix({ from: this.previous && this.names.from, to: this.names.to, level: this.level }, goal)) {
      if (kind === 'go') {
        const pack = await this.loadPack(a)
        // The mood's images come over the network. Wait for the two poses under the head right now, or the head would freeze mid-change.
        for (let i; !stale(); await new Promise(requestAnimationFrame)) {
          pack.prefetch(i = Math.floor(this.pose()))
          if (pack.ready(i)) break
        }
        // Without flows the change is a cut hidden behind a blink.
        if (pack.crisp && !this.flows) await this.closeLids()
        if (stale()) return
        this.previous = this.current; this.current = pack; this.names = { from: this.names.to, to: a }; this.emotion = a; this.level = 0
        this.fadeTime = this.flows ? seconds : pack.crisp ? 0.1 : 0.35
      } else this.fadeTime = seconds
      this.leg = { from: this.level, to: kind === 'go' ? b : a, t: 0 }
      await settled()
      if (stale()) return
    }
  }

  /** Move the mix along. At either end one mood shows alone, so the other is let go. */
  advance(dt) {
    const leg = this.leg
    if (leg.t < 1) { leg.t = Math.min(1, leg.t + dt / this.fadeTime); this.level = leg.from + (leg.to - leg.from) * ease(leg.t) }
    if (!this.previous || leg.t < 1 || (this.level > 0 && this.level < 1)) return
    if (this.level <= 0) { const gone = this.current; this.current = this.previous; this.emotion = this.names.to = this.names.from; gone.release() } else this.previous.release()
    this.previous = null; this.names.from = null; this.level = 1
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

  /** Draw the live mouth over ctx with its corner at (x, y), from a pose's sheet of mouth shapes. */
  drawMouth(ctx, pack, sheet, x, y, mouth, alpha) {
    if (!sheet || !(this.mouth.open > 0.004 || Math.abs(this.mouth.shape) > 0.01 || this.mouth.press > 0.01)) return
    const { mouth: M, cols = 4 } = pack, c = this.mouthPatch
    c.globalCompositeOperation = 'source-over'
    let sum = 0
    for (const [cell, w] of mouth) {
      sum += w; c.globalAlpha = w / sum
      c.drawImage(sheet, (cell % cols) * M.w, Math.floor(cell / cols) * M.h, M.w, M.h, 0, 0, M.w, M.h)
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(this.mouthMask, 0, 0)
    ctx.globalAlpha = alpha; ctx.drawImage(c.canvas, x, y); ctx.globalAlpha = 1
  }

  /** Draw a pose's closing lids over ctx, at the given opacity. */
  drawLids(ctx, pack, layers, lid, alpha) {
    if (lid <= 0.01) return
    const E = pack.eyes, c = this.eyePatch, stops = [0, ...pack.blinks]
    let k = 1; while (k < stops.length - 1 && lid > stops[k]) k++
    const f = Math.min(1, (lid - stops[k - 1]) / (stops[k] - stops[k - 1]))
    c.globalCompositeOperation = 'source-over'
    if (k === 1) c.drawImage(layers.base, layers.e[0], layers.e[1], E.w, E.h, 0, 0, E.w, E.h)
    else c.drawImage(layers.eyes, 0, (k - 2) * E.h, E.w, E.h, 0, 0, E.w, E.h)
    c.globalAlpha = f; c.drawImage(layers.eyes, 0, (k - 1) * E.h, E.w, E.h, 0, 0, E.w, E.h)
    c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(this.eyeMask, 0, 0)
    ctx.globalAlpha = alpha; ctx.drawImage(c.canvas, layers.e[0], layers.e[1]); ctx.globalAlpha = 1
  }

  /** Blend the two poses around p into ctx. Returns false if a pose is not decoded yet. */
  drawPose(ctx, pack, p, mouth, lid) {
    const i = Math.floor(p), t = p - i, j = mod(i + 1, pack.poses.length)
    pack.prefetch(i)
    const a = pack.get(i), b = pack.get(j)
    if (!a || !b) return false
    ctx.drawImage(a.base, 0, 0)
    ctx.globalAlpha = t; ctx.drawImage(b.base, 0, 0); ctx.globalAlpha = 1
    const sa = pack.get(pack.mouthPose(i))?.mouth, sb = pack.get(pack.mouthPose(j))?.mouth
    // Both poses borrow the same mouth shapes: draw them once, where the mouth is between the two.
    if (sa === sb) this.drawMouth(ctx, pack, sa, a.m[0] + (b.m[0] - a.m[0]) * t, a.m[1] + (b.m[1] - a.m[1]) * t, mouth, 1)
    else { this.drawMouth(ctx, pack, sa, a.m[0], a.m[1], mouth, 1); this.drawMouth(ctx, pack, sb, b.m[0], b.m[1], mouth, t) }
    this.drawLids(ctx, pack, a, lid, 1); this.drawLids(ctx, pack, b, lid, t)
    return true
  }

  /** The part of the face that moves, part-way (s) from the previous mood to the current one. Undefined when there are no flows. */
  morph(p, s) {
    const meta = this.current.flow ?? this.previous.flow
    if (!meta) return
    const [gw, gh] = meta.grid, n = gw * gh * 2, i = Math.floor(p), t = p - i, j = mod(i + 1, meta.poses), cell = meta.box[2] / gw
    const F = this.flow ??= new Float32Array(n)
    F.fill(0)
    for (const [pack, sign] of [[this.current, 1], [this.previous, -1]]) {
      if (!pack.flow) continue
      const D = pack.flow.data, a = i * n, b = j * n, ka = sign * (1 - t) / meta.q, kb = sign * t / meta.q
      for (let k = 0; k < n; k++) F[k] += D[a + k] * ka + D[b + k] * kb
    }
    let x0 = gw, x1 = -1, y0 = gh, y1 = -1
    for (let k = 0; k < n; k += 2) {
      if (Math.abs(F[k]) + Math.abs(F[k + 1]) < 0.4) continue
      const gx = (k / 2) % gw, gy = Math.floor(k / 2 / gw)
      if (gx < x0) x0 = gx; if (gx > x1) x1 = gx; if (gy < y0) y0 = gy; if (gy > y1) y1 = gy
    }
    if (x1 < 0) return
    // One cell of margin: the move fades out between cell centres.
    const ox = Math.max(0, x0 - 1) * cell, oy = Math.max(0, y0 - 1) * cell, w = Math.min(gw, x1 + 2) * cell - ox, h = Math.min(gh, y1 + 2) * cell - oy
    const x = meta.box[0] + ox, y = meta.box[1] + oy, words = (d) => new Int32Array(d.data.buffer)
    if (this.morphed?.width !== w || this.morphed.height !== h) this.morphed = this.out.createImageData(w, h)
    morphPixels(words(this.fading.getImageData(x, y, w, h)), words(this.out.getImageData(x, y, w, h)), words(this.morphed), w, h, F, gw, gh, cell, s, ox, oy)
    return { image: this.morphed, x, y }
  }

  /**
   * A pack with a real room behind the person cannot move as a whole picture: the room would shake.
   * Instead the shoulders follow the head a little and shift weight slowly. Rows below the neck slide
   * sideways, most in the middle and not at all at the picture edges, so the room stays put.
   */
  lean(px) {
    const N = this.out.canvas.width, b = this.body, L = N * 0.25, R = N * 0.75, { bodyTop: top, bodyRise: rise, strip } = this.px
    b.drawImage(this.out.canvas, 0, -top)
    // Thin strips where the slide grows, then everything below in one piece: from there every row moves the same.
    for (let y = top, h; y < N; y += h) {
      const flat = y >= top + rise, d = px * (flat ? 1 : ease((y + strip / 2 - top) / rise)), sy = y - top
      h = flat ? N - y : strip
      if (Math.abs(d) < 0.03) continue
      this.out.drawImage(b.canvas, 0, sy, L, h, 0, y, L + d, h)
      this.out.drawImage(b.canvas, L, sy, R - L, h, L + d, y, R - L, h)
      this.out.drawImage(b.canvas, R, sy, N - R, h, R + d, y, N - R - d, h)
    }
  }

  /**
   * Nod of a still pack. The head cannot be turned without a GPU, so the face is pulled down instead: little at the
   * crown, most at the chin, and the neck takes up the slack. The band's sides fade into the wall, so the room stays put.
   */
  dip(px) {
    const { x, w, top, chin, neck, end } = this.px.nod, strip = this.px.strip, c = this.head
    const d = (y) => px * (y < chin ? ease((y - top) / (chin - top)) : y < neck ? 1 : ease(Math.max(0, end - y) / (end - neck)))
    c.globalCompositeOperation = 'source-over'
    for (let y = top; y < end; y += strip) {
      const a = d(y), b = d(y + strip)
      // One row more than the strip: the next strip covers it, which hides the seam.
      c.drawImage(this.out.canvas, x, y, w, strip + 1, 0, y - top + a, w, (strip + b - a) * (strip + 1) / strip)
    }
    c.globalCompositeOperation = 'destination-in'; c.drawImage(this.headMask, 0, 0)
    this.out.drawImage(c.canvas, x, top)
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop)
    // A slow device gets every second frame: a steady 30 a second looks better than an uneven 40.
    // ponytail: judged by time spent in step(), which misses work the browser does after it. Measure real frame gaps if this misjudges.
    if (this.stride > 1 && ++this.tick % this.stride) return
    const t0 = performance.now()
    this.step(Math.min(0.1, (now - this.last) / 1000)); this.last = now
    this.cost += (performance.now() - t0 - this.cost) * 0.05
    if (this.cost > SLOW_FRAME) this.stride = 2; else if (this.cost < FAST_FRAME) this.stride = 1
  }

  step(dt) {
    const t0 = performance.now()
    this.onFrame?.()
    const before = this.phase
    this.time += dt; this.drift(dt); this.advance(dt)
    const m = this.mouth, g = this.mouthTarget
    // Lips meet faster than the jaw swings.
    for (const [k, rate] of [['open', 36], ['shape', 24], ['press', 55]]) [m[k], this.mouthSpeed[k]] = spring(m[k], this.mouthSpeed[k], g[k], rate, dt)
    this.energy = approach(this.energy, g.open, 5, dt)
    const lid = this.blink(dt), p = this.pose(), i = Math.floor(p)
    // Down, back up, and a small rebound.
    let nod = 0
    if (this.nod >= 0) { this.nod += dt / 0.75; if (this.nod >= 1) this.nod = -1; else { nod = Math.sin(this.nod * Math.PI * 2) * Math.sin(this.nod * Math.PI); if (nod < 0) nod *= 0.35 } }

    // Every pack on screen needs both poses around p. Until then keep the last picture: half a mix would flash.
    const packs = this.previous ? [this.current, this.previous] : [this.current]
    const ready = packs.map((pack) => { pack.prefetch(i); return pack.ready(i) })
    this.stats.frames++
    // The poses ahead have not arrived. Stay on this picture and turn back through the poses that have, as a head does anyway.
    if (!ready.every(Boolean)) { this.phase = before; this.speed = 0; this.speedTarget = -this.speedTarget; this.stats.held++; return }
    this.stats.first ??= performance.now()
    this.drawPose(this.out, this.current, p, mouthWeights(m, this.current), lid)
    if (this.previous) {
      this.drawPose(this.fading, this.previous, p, mouthWeights(m, this.previous), lid)
      const face = this.morph(p, this.level)
      this.out.globalAlpha = 1 - this.level; this.out.drawImage(this.fading.canvas, 0, 0); this.out.globalAlpha = 1
      if (face) this.out.putImageData(face.image, face.x, face.y)
    }

    if (this.current.still) {
      const a = this.current.poses[i].m[0], b = this.current.poses[mod(i + 1, this.current.poses.length)].m[0]
      const head = a + (b - a) * (p - i) - this.current.mx, lively = Math.min(1, this.energy * 3)
      if (nod) this.dip(nod * this.px.nod.depth)
      this.lean(head * BODY_FOLLOW + ((1.5 + 1.5 * lively) * Math.sin(this.time * 0.53) + Math.sin(this.time * 0.31 + 1)) * this.px.k)
      this.stats.work += performance.now() - t0
      return
    }

    // Body motion on top of the baked head motion: breathing, slow sway, nod. No rotation: too slow without a GPU.
    const dy = Math.sin(this.time * 1.45) * 1.1 - this.energy * 1.5 + nod * 9
    const sway = Math.sin(this.time * 0.53) * 0.35 + Math.sin(this.time * 0.31 + 1) * 0.25
    this.out.canvas.style.transform = `translate(${sway.toFixed(3)}%, ${(dy / 6.4).toFixed(3)}%) scale(1.035)`
    this.stats.work += performance.now() - t0
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.out?.canvas.remove()
    this.packs.forEach((p) => p.then((x) => x.release(), () => {}))
  }
}
