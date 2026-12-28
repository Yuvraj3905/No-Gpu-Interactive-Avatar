import test from 'node:test'
import assert from 'node:assert/strict'
import { morphPixels, spring } from './baked-player.js'

/** A grey w x h photo with one white column. */
function column(w, h, at) {
  const d = new Uint8ClampedArray(w * h * 4).fill(40)
  for (let y = 0; y < h; y++) d[(y * w + at) * 4] = 255
  return new Int32Array(d.buffer)
}

test('a morph moves a feature instead of showing it twice', () => {
  const w = 32, h = 16, A = column(w, h, 10), B = column(w, h, 18), O = new Int32Array(w * h)
  const F = new Float32Array(4 * 2 * 2).map((_, i) => (i % 2 ? 0 : 8)) // everything moves 8 px to the right
  morphPixels(A, B, O, w, h, F, 4, 2, 8, 0.5)
  const row = (x) => O[8 * w + x] & 255
  assert.equal(row(14), 255) // half-way, at full strength
  assert.equal(row(10), 40)
  assert.equal(row(18), 40)
})

test('where nothing moves a morph is a plain fade', () => {
  const w = 16, h = 16, A = column(w, h, 4), B = column(w, h, 9), O = new Int32Array(w * h)
  morphPixels(A, B, O, w, h, new Float32Array(2 * 2 * 2), 2, 2, 8, 0.25)
  assert.equal(O[3 * w + 4] & 255, Math.round(255 * 0.75 + 40 * 0.25))
  assert.equal(O[3 * w + 9] & 255, Math.round(40 * 0.75 + 255 * 0.25))
})

test('the mouth spring starts gently, arrives and stays, whatever the frame time', () => {
  const [first] = spring(0, 0, 1, 36, 1 / 60)
  assert.ok(first > 0 && first < 0.15) // a plain exponential would already be at 0.45
  for (const dt of [1 / 144, 1 / 60, 0.1]) {
    let x = 0, v = 0
    for (let t = 0; t < 0.5; t += dt) { [x, v] = spring(x, v, 1, 36, dt); assert.ok(x >= 0 && x <= 1.0001) }
    assert.ok(Math.abs(x - 1) < 0.01)
  }
})
