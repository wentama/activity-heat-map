import test from 'node:test'
import assert from 'node:assert/strict'
import { labelSize, layoutLabels, placeLabels } from '../src/labels.js'

test('US overview shows states, then adds major cities before towns and neighborhoods', () => {
  for (const z of [4, 5, 6, 6.4]) {
    assert.ok(labelSize('state', 1, z) > 0)
    for (const k of ['country', 'city', 'town', 'village', 'suburb', 'island'])
      assert.equal(labelSize(k, 1, z), 0)
  }
  assert.ok(labelSize('city', 2, 7) > 0)
  assert.equal(labelSize('city', 10, 7), 0)
  assert.ok(labelSize('city', 10, 9) > 0)
  assert.ok(labelSize('town', 10, 10) > 0)
  assert.equal(labelSize('neighbourhood', 20, 12), 0)
  assert.ok(labelSize('neighbourhood', 20, 14) > 0)
})
test('names on opposite sides of a tile seam compete by rank and do not clip', () => {
  const p = (x, name, rank) => ({ x, y: 55, name, rank, kind: 'city' })
  const items = [
    p(271, 'Small', 8),
    p(248, 'Large', 2),
    p(499, 'Clipped', 1),
    p(90, 'Other', 3),
  ]
  const place = (list) =>
    layoutLabels(list, 10, 512, 120, (s) => s.length * 9).map((p) => p.name)
  assert.deepEqual(place(items), ['Large', 'Other'])
  assert.deepEqual(place(items.reverse()), ['Large', 'Other'])
})
test('ignore buffered duplicates outside the owning tile', () => {
  const layer = {
    extent: 256,
    length: 4,
    feature: (i) => ({
      type: 1,
      properties: { name: 'Name', class: 'state' },
      loadGeometry: () => [[{ x: [-1, 0, 256, 270][i], y: 128 }]],
    }),
  }
  assert.equal(placeLabels(layer).length, 1)
})
