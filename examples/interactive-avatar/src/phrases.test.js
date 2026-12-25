import test from 'node:test'
import assert from 'node:assert/strict'
import { takePhrase } from './phrases.js'

/** Feed text a few characters at a time, as the model streams it. */
function stream(text) {
  const out = []
  let buffer = ''
  for (const chunk of text.match(/[\s\S]{1,4}/g)) {
    buffer += chunk
    for (let cut; (cut = takePhrase(buffer, out.length === 0)); buffer = cut.rest) out.push(cut.phrase)
  }
  if (buffer.trim()) out.push(buffer.trim())
  return out
}

test('the first phrase is cut early, later ones stay whole', () => {
  assert.deepEqual(stream('Great question, my friend! Whales sing, and they travel far.'),
    ['Great question,', 'my friend!', 'Whales sing, and they travel far.'])
  assert.equal(stream('Did you know that oceans hold many secrets?')[0], 'Did you know')
})

test('no text is lost, and numbers and titles stay intact', () => {
  for (const t of ['It has over 200,000 species, says Dr. Smith. Pi is 3.14 or so.', 'Hi', 'Oh! Yes. One two three four five six seven eight, nine.']) {
    assert.equal(stream(t).join(' '), t)
  }
  assert.ok(stream('It is 200,000 or 3.14 now.').length === 1)
})
