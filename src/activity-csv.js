import { timestamp } from './gpx.js'
// Quoted fields may include commas, escaped quotes and line breaks.
function* records(text) {
  let row = [],
    value = '',
    quoted = false,
    closed = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n'
    if (quoted) {
      if (c !== '"') value += c
      else if (text[i + 1] === '"') {
        value += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === ',' || c === '\n' || c === '\r') {
      row.push(value.trim())
      if (row.length > 128) throw Error('Too many columns')
      closed = false
      value = ''
      if (c !== ',') {
        if (row.some(Boolean)) yield row
        row = []
      }
    } else if (c === '"' && !value && !closed) quoted = true
    else if (closed || c === '"') throw Error('Malformed CSV')
    else value += c
    if (value.length > 65536) throw Error('Field too long')
  }
  if (quoted) throw Error('Unclosed CSV field')
}
const required = [
  'activity_id',
  'distance_meters',
  'start_datetime',
  'sport_type',
]
export function parseCSV(text) {
  const lines = records(text)
  const header = lines.next().value?.map((x) => x.toLowerCase())
  if (!header || !required.every((k) => header.includes(k))) return null
  if (new Set(header).size !== header.length) throw Error('Duplicate column')
  const rows = []
  for (const row of lines) {
    if (rows.length >= 50000) throw Error('Too many rows')
    const get = (k) => row[header.indexOf(k)]
    const id = get('activity_id'),
      date = get('start_datetime'),
      sport = get('sport_type')
    const meters = get('distance_meters'),
      seconds = get('moving_time_seconds') || get('elapsed_time_seconds')
    const number = (x) => /^\d+(\.\d+)?$/.test(x) && Number.isFinite(+x * 1000)
    if (
      row.length !== header.length ||
      !id ||
      !sport ||
      !number(meters) ||
      !date ||
      timestamp(date) == null
    )
      throw Error('Invalid record')
    rows.push({
      id,
      date,
      sport,
      meters: +meters,
      ms: number(seconds) ? +seconds * 1000 : null,
      noRoute: get('has_route')?.toLowerCase() === 'no',
    })
  }
  return rows
}
