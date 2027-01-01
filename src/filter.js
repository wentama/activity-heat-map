export function dateRange(data) {
  let min = Infinity,
    max = -Infinity
  for (const a of data) {
    if (a.start != null) {
      min = Math.min(min, a.start)
      max = Math.max(max, a.start)
    }
    for (const s of a.segments)
      for (const [, , t] of s)
        if (t != null) {
          min = Math.min(min, t)
          max = Math.max(max, t)
        }
  }
  return [min, max].map((t) =>
    Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '',
  )
}
export function timeRange([start, end, from, to], dates) {
  if (
    !from &&
    !to &&
    (!start || start === dates[0]) &&
    (!end || end === dates[1])
  )
    return null
  const lo = start || dates[0],
    hi = end || dates[1]
  const range = [
    lo ? Date.parse(lo + 'T' + (from || '00:00') + ':00Z') : -Infinity,
    hi ? Date.parse(hi + 'T' + (to || '23:59') + ':59.999Z') : Infinity,
  ]
  if (!(range[0] <= range[1])) throw Error('Start must precede end.')
  return range
}
export const select = (data, enabled, assignment) =>
  data.filter((a) =>
    enabled.includes(a.type === 'Unknown' ? assignment : a.type),
  )
