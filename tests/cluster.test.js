import test from 'node:test'
import assert from 'node:assert/strict'
import { busiestRegion } from '../src/cluster.js'
import { prepare } from '../src/engine.js'
const point = (miles) => {
  const x = (((miles * 1609.344) / 6371000) * 180) / Math.PI
  return [
    [0, x],
    [0, x],
  ]
}
test('150 mile radius includes both sides of the busiest center without chaining', () => {
  const items = [-150, 0, 150, 151, 900, 901].map(point)
  const result = busiestRegion(items)
  assert.equal(result.count, 3)
  assert.deepEqual(result.bounds, [items[1][0], items[3][1]])
  assert.equal(busiestRegion([point(0), point(150)]).count, 2)
  assert.equal(busiestRegion([point(0), point(150.01)]).count, 1)
  assert.equal(busiestRegion([]), null)
})
test('one vote per activity, including multiple segments, after clipping', () => {
  const a = {
    segments: [
      [
        [0, 0, 0],
        [1, 0, 10],
      ],
      [
        [0, 0, 0],
        [1, 0, 10],
      ],
    ],
  }
  const b = {
    segments: [
      [
        [50, 0, 0],
        [51, 0, 10],
      ],
    ],
  }
  const result = prepare([a, b, b], null, [0, 5])
  assert.equal(result.activityBounds.length, 3)
  assert.deepEqual(busiestRegion(result.activityBounds), {
    count: 2,
    bounds: [
      [0, 50],
      [0, 50.5],
    ],
  })
  assert.equal(
    busiestRegion(prepare([a, b, b], [-1, -1, 1, 1], null).activityBounds)
      .count,
    1,
  )
})
