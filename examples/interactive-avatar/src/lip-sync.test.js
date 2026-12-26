import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTrack, estimateWords, sampleTrack, wordToMouths } from './lip-sync.js'
import { mouthWeights } from './baked-player.js'

const FIVE = [0, 0.25, 0.5, 0.75, 1]

test('m, b and p press the lips together', () => {
  for (const w of ['me', 'be', 'pea']) assert.equal(wordToMouths(w)[0].press, 1)
})

test('oo rounds the lips and ee spreads them', () => {
  assert.ok(wordToMouths('boot')[1].shape < -0.8)
  assert.ok(wordToMouths('beet')[1].shape > 0.8)
})

test('the mouth follows word timings and closes in pauses', () => {
  const track = buildTrack([{ text: 'ah', start: 1, end: 1.4 }, { text: 'ah', start: 2, end: 2.4 }])
  assert.equal(sampleTrack(track, 0.5, 0).open, 0)
  assert.ok(sampleTrack(track, 1.2, 0).open > 0.5)
  assert.equal(sampleTrack(track, 1.7, 0).open, 0)
  assert.ok(track.every((k, i) => i === 0 || k.t >= track[i - 1].t))
})

test('estimated words stay in order inside the clip', () => {
  const words = estimateWords('One small step, for all of us.', 2)
  assert.equal(words.length, 7)
  assert.ok(words.every((w, i) => w.end > w.start && (i === 0 || w.start >= words[i - 1].start)))
  assert.ok(words.at(-1).end <= 2.1)
})

test('mouth weights always sum to one and stay in the atlas', () => {
  for (const open of [0, 0.3, 1]) for (const shape of [-1, -0.4, 0, 1]) for (const press of [0, 0.5, 1]) {
    const w = mouthWeights({ open, shape, press }, { open: FIVE })
    assert.ok(Math.abs(w.reduce((s, [, v]) => s + v, 0) - 1) < 0.02)
    assert.ok(w.every(([c]) => c >= 0 && c < 16))
  }
})

test('crisp packs show one mouth cell except during a quick switch', () => {
  const near = mouthWeights({ open: 0.3, shape: 0.2, press: 0 }, { open: FIVE, crisp: true })
  assert.equal(near.length, 1)
  const total = mouthWeights({ open: 0.37, shape: 0.5, press: 0.5 }, { open: FIVE, crisp: true }).reduce((s, [, w]) => s + w, 0)
  assert.ok(Math.abs(total - 1) < 0.02)
})

test('a pack can carry more shapes and uneven openings', () => {
  const pack = { open: [0, 0.125, 0.25, 0.375, 0.5, 0.75, 1], shapes: 5, crisp: true }
  const cell = (m) => mouthWeights({ press: 0, ...m }, pack)
  assert.deepEqual(cell({ open: 0.375, shape: -1 }), [[3, 1]])
  assert.deepEqual(cell({ open: 0.75, shape: 0.5 }), [[26, 1]])
  assert.deepEqual(cell({ open: 1, shape: 1 }), [[34, 1]])
  assert.deepEqual(cell({ open: 0, shape: 0, press: 1 }), [[35, 1]])
})

test('misleading spellings use the real sound', () => {
  assert.ok(wordToMouths('one')[0].shape < -0.9) // starts with w
  assert.ok(wordToMouths('people')[1].shape > 0.8) // ee
  assert.deepEqual(wordToMouths('know'), wordToMouths('no'))
})

test('tongue consonants keep the lips near the vowel', () => {
  assert.ok(wordToMouths('noon').every((m) => m.shape < -0.5))
  assert.ok(wordToMouths('seen').every((m) => m.shape > 0.5))
})
