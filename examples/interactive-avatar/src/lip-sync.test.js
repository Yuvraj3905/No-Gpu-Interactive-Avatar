import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTrack, estimateWords, sampleTrack, wordToMouths } from './lip-sync.js'
import { mouthWeights } from './baked-player.js'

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
    const w = mouthWeights({ open, shape, press }, 5)
    assert.ok(Math.abs(w.reduce((s, [, v]) => s + v, 0) - 1) < 0.02)
    assert.ok(w.every(([c]) => c >= 0 && c < 16))
  }
})
