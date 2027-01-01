import { parseCSV } from './activity-csv.js'
import { readGPX, normalize, timestamp } from './gpx.js'
export { parseGPX, types, normalize, timestamp } from './gpx.js'
import JSZip from 'jszip'

const MiB = 1024 ** 2
export const limits = {
  zip: 40 * MiB,
  file: 8 * MiB,
  total: 96 * MiB,
  entries: 5000,
  points: 500000,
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
async function archive(file) {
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
  return entries.filter((e) => !e.dir)
}
export async function ingest(file, progress = () => {}, choose) {
  const direct = /\.gpx$/i.test(file.name)
  if (direct && file.size > limits.file) throw Error('GPX exceeds 8 MiB.')
  const entries = direct ? [file] : await archive(file)
  const candidates = entries.filter(
    ({ name }) =>
      !name.split(/[\\/]/).some((p) => p === '__MACOSX' || p.startsWith('._')),
  )
  const files = candidates.filter((f) => /\.gpx$/i.test(f.name))
  const summary = {
    imported: 0,
    ignored: entries.length - files.length,
    duplicates: 0,
    invalid: 0,
  }
  const budget = { left: limits.total }
  async function read(f) {
    if (direct)
      return new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer(),
      )
    if (f._data.uncompressedSize > limits.file) {
      summary.oversized = (summary.oversized || 0) + 1
      throw Error('Oversized')
    }
    return unpack(f, budget)
  }
  function invalid() {
    if (budget.left < 0) throw Error('Expanded GPX data exceeds 96 MiB.')
    summary.invalid++
  }
  let csvCount = 0
  const csv = new Map(),
    tables = []
  for (const f of candidates.filter((f) => /\.csv$/i.test(f.name))) {
    if (!files.length) break
    let rows
    try {
      rows = parseCSV(await read(f))
    } catch {
      summary.ignored--
      invalid()
      continue
    }
    if (!rows?.length) continue
    csvCount += rows.length
    if (csvCount > 50000) throw Error('Too many CSV records.')
    for (const row of rows) {
      if (csv.has(row.id)) {
        summary.duplicates++
        continue
      }
      csv.set(row.id, row)
    }
    tables.push(rows.filter((row) => csv.get(row.id) === row))
  }
  const activities = [],
    seen = new Set()
  let count = 0,
    combined = false,
    matched = 0
  function add(a) {
    if (!a.segments.length && !a.noRoute) {
      summary.invalid++
      return
    }
    const key = a.id ? 'id:' + a.id : JSON.stringify([a.start, a.segments])
    if (seen.has(key)) {
      summary.duplicates++
      return
    }
    seen.add(key)
    count += a.segments.reduce((n, s) => n + s.length, 0)
    if (count > limits.points)
      throw Error('Too many GPS points (500,000 maximum).')
    if (activities.length >= 50000) throw Error('Too many activities.')
    activities.push(a)
  }
  for (const [i, f] of files.entries()) {
    progress(i + 1, files.length)
    let xml
    try {
      xml = await read(f)
    } catch {
      invalid()
      continue
    }
    let tracks
    try {
      tracks = readGPX(xml, csv, f.name, choose)
    } catch {
      invalid()
      continue
    }
    if (!tracks.length) invalid()
    if (tracks.length > 1) combined = true
    for (const a of tracks) add(a)
  }
  // A compatible spreadsheet must actually match GPX tracks in this archive.
  const matchedTables = tables.filter((rows) =>
    rows.some((r) => seen.has('id:' + r.id)),
  )
  for (const rows of matchedTables) {
    summary.ignored--
    matched++
    for (const r of rows)
      if (r.noRoute && !seen.has('id:' + r.id))
        add({
          id: r.id,
          segments: [],
          noRoute: true,
          type: normalize(r.sport),
          start: timestamp(r.date),
          meters: r.meters,
          ms: r.ms,
        })
  }
  summary.imported = activities.length
  const format = matched
    ? 'GPX + CSV'
    : (direct ? '' : 'ZIP · ') + (combined ? 'Combined GPX' : 'Standard GPX')
  return {
    activities,
    summary,
    format,
    mapped: activities.filter((a) => a.segments.length).length,
  }
}
