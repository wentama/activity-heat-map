import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import JSZip from 'jszip'
import { ingest, limits, parseGPX } from '../src/import.js'
globalThis.DOMParser = new JSDOM().window.DOMParser
const seg =
  '<trkseg><trkpt lat="1" lon="2"><time>2025-01-01T02:00:00+02:00</time></trkpt><trkpt lat="3" lon="4"/></trkseg>'
const xml =
  '<gpx xmlns="urn:gpx"><trk><type>Trail Run</type>' +
  seg +
  seg +
  '</trk></gpx>'
const load = async (zip) =>
  ingest(
    new Blob([
      await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    ]),
  )
test('nested, duplicates, invalid, ignored, metadata and segments', async () => {
  const {
    activities: [a],
    summary,
  } = await load(
    new JSZip()
      .file('x/y/A.GpX', xml)
      .file('copy.gpx', xml)
      .file('broken.gpx', '<')
      .file('x.txt', ''),
  )
  assert.deepEqual(summary, {
    imported: 1,
    duplicates: 1,
    invalid: 1,
    ignored: 1,
  })
  assert.equal(a.type, 'Running')
  assert.equal(a.segments.length, 2)
  assert.deepEqual(a.segments[0], [
    [2, 1, Date.UTC(2025, 0, 1)],
    [4, 3, null],
  ])
  assert.equal(parseGPX('<gpx>' + seg + '</gpx>').type, 'Unknown')
})
test('empty ZIP and malformed archive', async () => {
  assert.equal((await load(new JSZip())).activities.length, 0)
  await assert.rejects(ingest(new Blob(['broken'])), /Cannot open/)
})
test('bad checksum is skipped while other tracks survive', async () => {
  const bytes = await new JSZip()
    .file('bad.gpx', xml)
    .file('good.gpx', xml)
    .generateAsync({ type: 'nodebuffer' })
  bytes[bytes.indexOf('Trail Run')] = 65
  const { summary } = await ingest(new Blob([bytes]))
  assert.equal(summary.invalid, 1)
  assert.equal(summary.imported, 1)
})
test('compressed size limit checked before reading', async () => {
  await assert.rejects(ingest({ size: 41 * 1024 ** 2 }), /40 MiB/)
})
test('activity metadata priority, normalization and fallback', () => {
  const type = (tags) => parseGPX('<gpx>' + tags + seg + '</gpx>').type
  assert.equal(type('<sport>Ride</sport><type>HIKE</type>'), 'Walking')
  assert.equal(type('<type>other</type><activityType>Road Bike</activityType>'), 'Cycling')
  assert.equal(type('<sport>Jogging</sport>'), 'Running')
  assert.equal(type('<name>Run</name><type>Swim</type>'), 'Unknown')
})

test('Finder metadata is ignored while malformed tracks remain invalid', async () => {
  const sidecar = new Uint8Array([0, 5, 22, 7])
  const { summary } = await load(
    new JSZip()
      .file('nested/track.GPX', xml)
      .file('__MACOSX/nested/._track.GPX', sidecar)
      .file('nested/._track.gpx', sidecar)
      .file('nested/__MACOSX/metadata.gpx', sidecar)
      .file('nested/broken.gpx', '<broken'),
  )
  assert.deepEqual(summary, {
    imported: 1,
    ignored: 3,
    duplicates: 0,
    invalid: 1,
  })
})

test('oversized GPX is skipped while valid tracks still import', async () => {
  const { summary } = await load(
    new JSZip()
      .file('large.gpx', new Uint8Array(limits.file + 1))
      .file('valid.gpx', xml),
  )
  assert.equal(summary.oversized, 1)
  assert.equal(summary.invalid, 1)
  assert.equal(summary.imported, 1)
})

test('entry, expanded byte and retained point limits stop import', async (t) => {
  // Exercise each boundary with a small fixture instead of exhausting memory.
  const original = { ...limits }
  t.after(() => Object.assign(limits, original))
  const zip = new JSZip().file('first.gpx', xml).file('second.gpx', xml)
  limits.entries = 1
  await assert.rejects(load(zip), /Too many ZIP entries/)
  limits.entries = original.entries
  limits.total = xml.length + 1
  await assert.rejects(load(zip), /Expanded GPX data exceeds/)
  limits.total = original.total
  limits.points = 3
  await assert.rejects(load(zip), /Too many GPS points/)
})
