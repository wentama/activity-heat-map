export const types = ['Running', 'Walking', 'Cycling']
export function normalize(value = '') {
  const key = value.toLowerCase().replace(/[^a-z]/g, '')
  if (/^(trail|road|virtual)?(run|running|jog|jogging)$/.test(key))
    return types[0]
  if (/^(walk|walking|hiking|hike|nordicwalking)$/.test(key)) return types[1]
  if (
    /^(road|mountain|gravel|virtual|e)?(ride|cycling|bike|biking|bicycling|bicycle|mtb)$/.test(
      key,
    )
  )
    return types[2]
  return 'Unknown'
}
export function timestamp(s) {
  if (!s || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/i.test(s)) return null
  const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : s + 'Z')
  return Number.isFinite(ms) ? ms : null
}

const all = (el, name) => Array.from(el.getElementsByTagNameNS('*', name))
function readSegments(doc) {
  const segments = []
  for (const seg of all(doc, 'trkseg')) {
    let points = []
    const flush = () => {
      if (points.length > 1) segments.push(points)
      points = []
    }
    for (const p of all(seg, 'trkpt')) {
      const x = p.getAttribute('lon')?.trim(),
        y = p.getAttribute('lat')?.trim()
      if (!x || !y || !(Math.abs(x) <= 180 && Math.abs(y) <= 85.05112878)) {
        flush()
        continue
      }
      points.push([+x, +y, timestamp(all(p, 'time')[0]?.textContent.trim())])
    }
    flush()
  }
  return segments
}
function metadata(el) {
  return ['type', 'activityType', 'sport'].flatMap((k) =>
    all(el, k).map((e) => e.textContent.trim()),
  )
}
function classify(tags) {
  return tags.map(normalize).find((t) => t !== 'Unknown') || 'Unknown'
}
function readTrack(el, csv, filenameID, fallback) {
  const text = (k) =>
    Array.from(el.children)
      .find((c) => c.localName === k)
      ?.textContent.trim() || ''
  const name = text('name'),
    src = text('src')
  // Standard GPX src can be a device name. Only use it as an ID when
  // numeric or backed by a matching CSV record.
  const id = csv.has(src)
    ? src
    : (filenameID ?? (/^\d+$/.test(src) ? src : null))
  const record = csv.get(id)
  const date = name.match(
    /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?/,
  )?.[0]
  const start =
    timestamp(record?.date) ??
    (date ? timestamp(date.length === 10 ? date + 'T00:00' : date) : null)
  const desc = text('desc').match(
    /^(\d+(?:\.\d+)?)\s*(mi|km|m)(\s+\(no route\))?$/i,
  )
  const meters =
    record?.meters ??
    (desc
      ? Number(desc[1]) *
        { mi: 1609.344, km: 1000, m: 1 }[desc[2].toLowerCase()]
      : null)
  const segments = readSegments(el)
  const tags = metadata(el)
  const named =
    date && !tags.length && !record && !fallback.length
      ? name.match(/\b(run|running|walk|walking|ride|cycling|bike)\b/i)?.[0]
      : undefined
  return {
    id,
    segments,
    start,
    meters: Number.isFinite(meters) ? meters : null,
    ms: record?.ms,
    type: classify([record?.sport, ...tags, ...fallback, named]),
    noRoute: !segments.length && !!(record?.noRoute || desc?.[3]),
    name,
  }
}
export function readGPX(
  xml,
  csv = new Map(),
  filename = '',
  choose = () => false,
) {
  if (/<!DOCTYPE/i.test(xml)) return []
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (
    doc.documentElement.localName !== 'gpx' ||
    doc.querySelector('parsererror')
  )
    return []
  const nodes = all(doc, 'trk')
  const stem = filename
    .split(/[\\/]/)
    .pop()
    .replace(/\.gpx$/i, '')
  const fileId = csv.has(stem) ? stem : null
  const fallback = all(doc, 'metadata').flatMap(metadata)
  const tracks = (nodes.length ? nodes : [doc.documentElement]).map((el) =>
    readTrack(el, csv, nodes.length <= 1 ? fileId : null, fallback),
  )
  if (tracks.length <= 1) return tracks
  const distinctIds =
    tracks.every((a) => a.id) && new Set(tracks.map((a) => a.id)).size > 1
  const dated =
    tracks.every((a) => a.start != null) &&
    new Set(tracks.map((a) => a.name)).size > 1
  if (distinctIds || dated || choose(filename, tracks.length)) return tracks
  if (tracks.every((a) => a.id && a.id === tracks[0].id))
    return [{ ...tracks[0], segments: tracks.flatMap((a) => a.segments) }]
  return [
    {
      segments: tracks.flatMap((a) => a.segments),
      type: tracks.find((a) => a.type !== 'Unknown')?.type || 'Unknown',
    },
  ]
}
export function parseGPX(xml) {
  const [a] = readGPX(xml)
  return a?.segments.length ? a : null
}
