import JSZip from 'jszip'

const MiB = 1024 ** 2
export const limits = {
  zip: 40 * MiB,
  file: 8 * MiB,
  total: 96 * MiB,
  entries: 5000,
  points: 500000,
}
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
export function parseGPX(xml) {
  if (/<!DOCTYPE/i.test(xml)) return null
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (
    doc.documentElement.localName !== 'gpx' ||
    doc.querySelector('parsererror')
  )
    return null
  const all = (el, name) => Array.from(el.getElementsByTagNameNS('*', name))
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
  if (!segments.length) return null
  const metadata = ['type', 'activityType', 'sport'].flatMap((k) =>
    all(doc, k).map((el) => el.textContent.trim()),
  )
  return {
    segments,
    metadata,
    type: metadata.map(normalize).find((t) => t !== 'Unknown') || 'Unknown',
  }
}

// Bound actual decompressed bytes even if the directory understates the size.
function unpack(entry, budget) {
  return new Promise((resolve, reject) => {
    const stream = entry.internalStream('uint8array'),
      decoder = new TextDecoder('utf-8', { fatal: true })
    let xml = '',
      size = 0,
      crc = -1
    stream
      .on('data', (chunk) => {
        size += chunk.length
        budget.left -= chunk.length
        if (size > limits.file || budget.left < 0) {
          stream.pause()
          reject(Error('Archive size limit exceeded'))
          return
        }
        for (const b of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255]
        try {
          xml += decoder.decode(chunk, { stream: true })
        } catch {
          stream.pause()
          reject(Error('Encoding'))
        }
      })
      .on('error', reject)
      .on('end', () => {
        try {
          if (~crc !== (entry._data.crc32 | 0)) throw Error('CRC')
          resolve(xml + decoder.decode())
        } catch (e) {
          reject(e)
        }
      })
      .resume()
  })
}
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let n = 0; n < 8; n++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})
export async function ingest(file, progress = () => {}) {
  if (file.size > limits.zip) throw Error('ZIP exceeds 40 MiB.')
  const buffer = await file.arrayBuffer()
  // Check the central directory count before JSZip allocates entry objects.
  const view = new DataView(buffer)
  for (
    let pos = buffer.byteLength - 22;
    pos >= Math.max(0, buffer.byteLength - 65557);
    pos--
  ) {
    if (
      view.getUint32(pos, true) !== 0x06054b50 ||
      pos + 22 + view.getUint16(pos + 20, true) !== buffer.byteLength
    )
      continue
    if (view.getUint16(pos + 10, true) > limits.entries)
      throw Error('Too many ZIP entries (5,000 maximum).')
    break
  }
  let zip
  try {
    zip = await JSZip.loadAsync(buffer)
  } catch {
    throw Error('Cannot open ZIP. Choose an unencrypted, valid archive.')
  }
  const entries = Object.values(zip.files)
  if (entries.length > limits.entries)
    throw Error('Too many ZIP entries (5,000 maximum).')
  // Finder stores AppleDouble metadata alongside tracks with the same extension.
  const files = entries.filter(({ dir, name }) => {
    if (dir || !/\.gpx$/i.test(name)) return false
    const parts = name.split(/[\\/]/)
    return !parts.includes('__MACOSX') && !parts.at(-1).startsWith('._')
  })
  const summary = {
    imported: 0,
    ignored: entries.filter((e) => !e.dir).length - files.length,
    duplicates: 0,
    invalid: 0,
  }
  const activities = [],
    seen = new Set(),
    budget = { left: limits.total }
  let count = 0
  for (const [i, f] of files.entries()) {
    progress(i + 1, files.length)
    if (f._data.uncompressedSize > limits.file) {
      summary.invalid++
      summary.oversized = (summary.oversized || 0) + 1
      continue
    }
    let a
    try {
      a = parseGPX(await unpack(f, budget))
    } catch {
      a = null
    }
    if (budget.left < 0) throw Error('Expanded GPX data exceeds 96 MiB.')
    if (!a) {
      summary.invalid++
      continue
    }
    const key = JSON.stringify(a.segments)
    if (seen.has(key)) {
      summary.duplicates++
      continue
    }
    seen.add(key)
    count += a.segments.reduce((n, s) => n + s.length, 0)
    if (count > limits.points)
      throw Error('Too many GPS points (500,000 maximum).')
    activities.push(a)
  }
  summary.imported = activities.length
  return { activities, summary }
}
