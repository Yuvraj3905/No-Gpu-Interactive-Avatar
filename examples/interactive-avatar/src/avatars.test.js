import test from 'node:test'
import assert from 'node:assert/strict'
import { pickAvatar } from './avatars.js'

test('Maya is the default and Alex can be chosen', () => {
  for (const search of ['', '?avatar=maya', '?avatar=nobody']) assert.equal(pickAvatar(search).name, 'Maya')
  assert.equal(pickAvatar('?avatar=alex').name, 'Alex')
})
