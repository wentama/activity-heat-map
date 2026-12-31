import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { parseGPX } from '../src/import.js'
import { prepare } from '../src/engine.js'
import { buildGrid } from '../src/grids.js'

// Place synthetic samples inside 5 m grid cells close to the equator.
const point = (x, y = 0, t = 0) => [
  (x + 0.25) * 0.000045,
  -(y + 0.25) * 0.000045,
  t,
]
const activity = (...segments) => ({ segments })
function counts(route, mode) {
  const grid = buildGrid(route, mode)
  const values = {}
  grid.visible(
    { left: 0, top: 0, width: 1000, height: 100, res: 1 },
    (x, y, n) => {
      values[x + ',' + y] = n
    },
  )
  assert.equal(grid.max, Math.max(...Object.values(values)))
  return values
}
const laps = [point(0)]
for (let i = 0; i < 12; i++)
  laps.push(point(2), point(2, 2), point(0, 2), point(0))

test('12 laps count each re-entry, but just one distinct activity', () => {
  const route = prepare([activity(laps)])
  const visits = counts(route)
  assert.equal(visits['0,0'], 13) // Starting cell plus 12 returns.
  assert.equal(visits['1,0'], 12)
  assert.deepEqual(Object.values(counts(route, 'activity')), Array(8).fill(1))
})
test('out and back ignores consecutive samples and counts later visits', () => {
  const route = prepare([activity([point(0), point(0.1), point(2), point(0)])])
  assert.deepEqual(Object.values(counts(route)), [2, 2, 1])
  assert.deepEqual(Object.values(counts(route, 'activity')), [1, 1, 1])
})
test('three activities contribute three counts even across adjacent activity boundaries', () => {
  const route = prepare([activity(laps), activity(laps), activity(laps)])
  assert.deepEqual(Object.values(counts(route, 'activity')), Array(8).fill(3))
  assert.equal(counts(route)['1,0'], 36)
})
test('GPX segments share one visited set without connecting gaps', () => {
  globalThis.DOMParser = new JSDOM().window.DOMParser
  const seg = (a, b) =>
    '<trkseg>' +
    [a, b]
      .map((x) => '<trkpt lat="-0.00001" lon="' + point(x)[0] + '"/>')
      .join('') +
    '</trkseg>'
  const file = parseGPX(
    '<gpx><trk>' + seg(0, 1) + seg(4, 5) + seg(1, 0) + '</trk></gpx>',
  )
  const route = prepare([file])
  assert.deepEqual(counts(route, 'activity'), {
    '0,0': 1,
    '1,0': 1,
    '4,0': 1,
    '5,0': 1,
  })
  assert.deepEqual(Object.values(counts(route)), [2, 2, 1, 1])
})
test('clipping and re-entry preserve activity boundaries and statistics', () => {
  const trip = activity([
    point(30, 0, 0),
    point(132, 0, 102),
    point(30, 0, 204),
  ])
  const route = prepare(
    [trip, activity([point(0), point(1)]), trip],
    [point(31)[0], -1, point(129)[0], 1],
    [2, 202],
  )
  const stats = { ...route.stats }
  assert.equal(stats.count, 2)
  assert.equal(counts(route)['128,0'], 4)
  assert.deepEqual(Object.values(counts(route, 'activity')), Array(98).fill(2))
  assert.deepEqual(route.stats, stats)
})
