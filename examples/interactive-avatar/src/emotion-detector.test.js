import test from 'node:test'
import assert from 'node:assert/strict'
import { detectEmotion } from './emotion-detector.js'

const all = (emotion, texts) => { for (const t of texts) assert.equal(detectEmotion(t), emotion, t) }

test('words hidden inside other words are ignored', () => {
  all('neutral', ['Whatever you prefer.', 'You need permission first.', 'The mission starts today.',
    'Put on your gloves.', 'He is unhappy about it.', 'The river can swell.', 'Take the ambassador along.'])
})

test('whole words and their usual endings set the emotion', () => {
  all('happy', ['I love it!', 'She loved it.', 'Thanks a lot', 'I enjoyed that.', 'A beautifully made boat.', 'GREAT!'])
  all('sad', ['Sadly, it closed.', 'I am sorry.', 'I missed you.', 'Unfortunately not.', 'She regretted it.'])
  all('angry', ['I hate this.', 'He hated it.', 'That is frustrating.', 'They were frustrated.', 'What a frustration.', 'An outrage!'])
  all('surprised', ['Wow, really?', 'An unexpected turn.'])
  all('thinking', ['Hmm, let me think.', 'Well, perhaps.', 'Consider this.'])
  all('fearful', ['That is scary.', 'She feared the dark.'])
})

test('grief reads as sad', () => {
  assert.equal(detectEmotion("It's normal to grieve the loss of a pet."), 'sad')
  assert.equal(detectEmotion('Grieving takes time.'), 'sad')
  assert.equal(detectEmotion('Weight loss needs patience.'), 'neutral')
})

import { detectMix } from './emotion-detector.js'

test('a phrase with two moods is a mix of both', () => {
  assert.deepEqual(detectMix('The weather is mild today.'), {})
  assert.deepEqual(detectMix('I am so glad for you.'), { happy: 1 })
  assert.deepEqual(detectMix('Wow, that is wonderful!'), { happy: 0.5, surprised: 0.5 })
})
