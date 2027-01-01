import test from 'node:test'
import assert from 'node:assert/strict'
import { sample } from '../src/sample.js'
import { dateRange, timeRange, select } from '../src/filter.js'
test('demo, bulk assignment and UTC range', () => {
  const data = sample(),
    dates = dateRange(data)
  assert.equal(dates[0], '2025-01-01')
  assert.equal(timeRange(dates, dates), null)
  assert.equal(
    timeRange([...dates, '12:00', ''], dates)[0],
    Date.UTC(2025, 0, 1, 12),
  )
  assert.throws(() => timeRange([...dates].reverse(), dates))
  assert.equal(
    select([...data, { type: 'Unknown' }], ['Running', 'Walking'], 'Walking')
      .length,
    data.filter((a) => a.type !== 'Cycling').length + 1,
  )
})

test('Los Angeles demo includes all three types and repeated laps', () => {
  const activities = sample()
  assert.equal(activities.length, 53)
  assert.deepEqual(
    new Set(activities.map((a) => a.type)),
    new Set(['Running', 'Walking', 'Cycling']),
  )
  for (const { segments } of activities)
    for (const [lon, lat] of segments.flat())
      assert.ok(lon > -118.6 && lon < -118 && lat > 33.8 && lat < 34.3)
  assert.ok(
    activities.some(({ segments: [points] }) => {
      const [x, y] = points[0]
      return points.filter(([lon, lat]) => lon === x && lat === y).length >= 3
    }),
  )
})

test('fictional runs have repeatable timing and varied sampling rates', () => {
  const runs = sample().filter((a) => a.type === 'Running')
  const intervals = new Set()
  assert.equal(runs.length, 18)
  for (const {
    segments: [points],
  } of runs) {
    assert.ok(points.length > 250)
    for (let i = 1; i < points.length; i++) {
      const dt = points[i][2] - points[i - 1][2]
      assert.ok(dt > 1000 && dt < 4000)
      intervals.add(dt)
    }
  }
  assert.ok(intervals.size > 100)
  assert.deepEqual(sample()[0], runs[0])
})
