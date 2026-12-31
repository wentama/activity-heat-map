import test from 'node:test'
import assert from 'node:assert/strict'
import { traverse, prepare, clip } from '../src/engine.js'
import { buildGrid } from '../src/grids.js'
const walk = (...segments) =>
  buildGrid(
    prepare([
      { segments: segments.map((s) => s.map((x) => [x * 0.000045, 0, null])) },
    ]),
  )
const visits = (r) => {
  const values = []
  r.visible({ left: 0, top: 0, width: 100, height: 5, res: 1 }, (x, y, n) =>
    values.push(n),
  )
  return values
}
test('A A B C B A, different sample rates, laps and disconnected segments', () => {
  assert.deepEqual(visits(walk([0, 0, 1, 2, 1, 0])), [2, 2, 1])
  assert.deepEqual(visits(walk([0, 2, 0])), [2, 2, 1])
  assert.deepEqual(visits(walk([0, 2, 0, 2, 0])), [3, 4, 2])
  assert.deepEqual(visits(walk([0, 1], [4, 5])), [1, 1, 1, 1])
  assert.deepEqual(visits(walk([0, 1], [1, 0])), [2, 2])
})
test('corner ties and reverse direction', () => {
  const cells = []
  traverse(2.5, 0.5, 0.5, 2.5, (x, y) => cells.push([x, y]))
  assert.deepEqual(cells, [
    [2, 0],
    [1, 1],
    [0, 2],
  ])
})
test('intersection and re-entry, unknown timestamps', () => {
  const a = [0, 0, 0],
    b = [10, 0, 10000]
  assert.deepEqual(
    clip(
      a,
      b,
      [
        [1, 6],
        [-1, 1],
      ],
      [3000, 9000],
    ),
    [0.3, 0.6],
  )
  assert.equal(clip(a, [10, 0, null], null, [0, 9000]), null)
  const r = prepare([{ segments: [[a, b, a]] }], [1, -1, 6, 1], [3000, 9000])
  assert.equal(r.stats.count, 1)
  assert.equal(r.stats.ms, 3000)
  assert.ok(Math.abs(r.stats.meters - 667170) < 5)
  assert.equal(buildGrid(r).max, 2)
})
