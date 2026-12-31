import test from 'node:test'
import assert from 'node:assert/strict'
import { colors } from '../src/render.js'
test('normalization preserves endpoints and changes intermediate colors', () => {
  const log = colors('Inferno', 10, true),
    linear = colors('Inferno', 10, false)
  assert.deepEqual(log(1), linear(1))
  assert.deepEqual(log(10), linear(10))
  assert.notDeepEqual(log(3), linear(3))
})
