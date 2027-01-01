import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import JSZip from 'jszip'
import { example } from '../src/formats.js'
import { ingest } from '../src/import.js'
import { prepare } from '../src/engine.js'
import { dateRange } from '../src/filter.js'
import { buildGrid } from '../src/grids.js'
globalThis.DOMParser = new JSDOM().window.DOMParser
for (const [i, expected] of [1, 2, 2, 4, 3].entries()) {
  test(
    'downloadable format ' + (i + 1) + ' imports automatically',
    async () => {
      const result = await ingest(await example(i))
      assert.equal(result.activities.length, expected)
      assert.equal(result.mapped, i === 4 ? 2 : expected)
      assert.equal(result.summary.invalid, 0)
      assert.equal(
        buildGrid(prepare(result.activities), 'activity').max,
        result.mapped,
      )
    },
  )
}
test('recorded totals include indoor runs, local estimates clip by route length', async () => {
  const { activities } = await ingest(await example(4))
  assert.deepEqual(dateRange(activities), ['2025-01-01', '2025-01-03'])
  const totals = { count: 0, meters: 0, ms: 0 }
  const route = prepare(activities, null, null, totals)
  assert.equal(totals.meters, 10500)
  assert.equal(totals.ms, 3150000)
  assert.equal(totals.count, 3)
  assert.equal(route.stats.count, 2)
  const clipped = prepare(
    activities,
    [-119, 34, -118.245, 35],
    [Date.UTC(2025, 0, 1), Date.UTC(2025, 0, 2)],
  )
  assert.equal(clipped.stats.count, 1)
  assert.equal(clipped.stats.estimated, true)
  assert.ok(clipped.stats.ms > 0 && clipped.stats.ms < 900000)
  const indoor = { count: 0, meters: 0, ms: 0 }
  assert.equal(
    prepare(activities, null, [Date.UTC(2025, 0, 3), Infinity], indoor),
    null,
  )
  assert.equal(indoor.meters, 5000)
})
const segment =
  '<trkseg><trkpt lat="1" lon="2"/><trkpt lat="2" lon="2"/></trkseg>'
const xml = '<gpx><trk>' + segment + '</trk></gpx>'
const archive = async (zip) =>
  new File([await zip.generateAsync({ type: 'uint8array' })], 'test.ZIP')
test('CSV matches exact file stem, preserves long IDs, quoted records and ignores unrelated tables', async () => {
  const id = '1234567890123456789'
  const csv =
    '\ufeffactivity_id,name,distance_meters,start_datetime,sport_type\r\n' +
    id +
    ',"run, ""one""\nnext line",1234,2025-03-03T10:30:00,TrailRun'
  const zip = new JSZip()
    .file('sub/' + id + '.GpX', xml)
    .file('sub/test.CSV', csv)
    .file('other.csv', 'abc,def')
  const { activities, summary } = await ingest(await archive(zip))
  assert.equal(summary.ignored, 1)
  assert.equal(activities[0].id, id)
  assert.equal(activities[0].type, 'Running')
  assert.equal(activities[0].meters, 1234)
})
test('ambiguous tracks prompt, segments stay together', async () => {
  const file = new File(
    [
      '<gpx><trk>' +
        segment +
        segment +
        '</trk><trk>' +
        segment +
        '</trk></gpx>',
    ],
    'a.GPX',
  )
  assert.equal((await ingest(file)).activities[0].segments.length, 3)
  assert.deepEqual(
    (await ingest(file, undefined, () => true)).activities.map(
      (a) => a.segments.length,
    ),
    [2, 1],
  )
})
test('dated track names, description mileage and ID deduplication', async () => {
  const track = (i) =>
    '<trk><name>2025-01-0' +
    i +
    ' Morning Run</name><desc>2 mi</desc><src>' +
    i +
    '</src>' +
    segment +
    '</trk>'
  const result = await ingest(
    new File(
      ['<gpx>' + track(1) + track(2) + track(1) + '</gpx>'],
      'dated.gpx',
    ),
  )
  assert.equal(result.summary.duplicates, 1)
  assert.equal(result.activities[1].type, 'Running')
  assert.equal(result.activities[1].meters, 3218.688)
})

test('CSV-only indoor rows require a matching GPX record in the same table', async () => {
  const header =
    'activity_id,distance_meters,start_datetime,sport_type,has_route'
  const records = [
    header,
    'a,100,2025-01-03T12:00:00,Run,yes',
    'b,200,2025-01-04T06:00:00,Run,no',
  ].join('\n')
  const zip = new JSZip()
    .file('a.gpx', xml)
    .file('all.csv', records)
    .file('unrelated.csv', header + '\nc,800,2025-01-01T10:00:00,Run,no')
  const result = await ingest(await archive(zip))
  assert.equal(result.summary.ignored, 1)
  assert.equal(result.mapped, 1)
  assert.deepEqual(
    result.activities.map((a) => a.id),
    ['a', 'b'],
  )
})
test('invalid CSV falls back to GPX, invalid direct files return no routes', async () => {
  const zip = new JSZip()
    .file('a.gpx', xml)
    .file(
      'bad.csv',
      'activity_id,distance_meters,start_datetime,sport_type\na,0,invalid,Run',
    )
  const result = await ingest(await archive(zip))
  assert.equal(result.summary.invalid, 1)
  assert.equal(result.mapped, 1)
  assert.equal(
    (await ingest(new File(['<bad>'], 'bad.gpx'))).activities.length,
    0,
  )
})
