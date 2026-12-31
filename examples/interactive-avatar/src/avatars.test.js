import test from 'node:test'
import assert from 'node:assert/strict'
import { pickAvatar } from './avatars.js'

test('Maya is the default and Alex can be chosen', () => {
  for (const search of ['', '?avatar=maya', '?avatar=nobody']) assert.equal(pickAvatar(search).name, 'Maya')
  assert.equal(pickAvatar('?avatar=alex').name, 'Alex')
})

import { AVATARS as ALL, packsFor, pickSize } from './avatars.js'

test('everyone gets the light packs unless they ask or the device is tight', () => {
  const maya = ALL.maya
  assert.equal(pickSize(maya, ''), 512)
  assert.equal(pickSize(maya, '', { memory: 8, cores: 8, net: '4g' }), 512)
  assert.equal(pickSize(maya, '?size=1024'), 1024)
  assert.equal(pickSize(maya, '?size=384'), 384)
  assert.equal(pickSize(maya, '?size=999'), 512) // no such size
  for (const device of [{ saveData: true }, { net: '3g' }, { memory: 2 }, { cores: 2 }]) assert.equal(pickSize(maya, '', device), 384)
  assert.equal(pickSize(ALL.alex, '?size=512'), 1024) // Alex has one size
  assert.equal(packsFor(maya, 512), './baked/maya/512/')
  assert.equal(packsFor(maya, 1024), './baked/maya/')
})
