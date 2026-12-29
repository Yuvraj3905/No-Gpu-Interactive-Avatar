import test from 'node:test'
import assert from 'node:assert/strict'
import { nextGlance } from './avatar-controller.js'

test('two glances in a row are never the same', () => {
  const glances = ['down', 'side', 'up'], seen = new Set()
  for (let i = 0, last; i < 200; i++) {
    const g = nextGlance(glances, last)
    assert.notEqual(g, last)
    seen.add(last = g)
  }
  assert.equal(seen.size, 3)
})
