import { distance } from './distance.js'
export { distance }
import proj4 from 'proj4'
const projection = proj4('EPSG:4326', 'EPSG:3857')
export const project = (p) => projection.forward([p[0], p[1]])
export const inverse = (x, y) => projection.inverse([x, y]).reverse()

// Intersect the parameter intervals along every constrained axis.
export function clip(a, b, area, time) {
  let lo = 0,
    hi = 1
  for (let i = 0; i < 3; i++) {
    if (i === 2 ? !time : !area) continue
    if (a[i] == null || b[i] == null) return null
    const [min, max] = i === 2 ? time : area[i]
    const d = b[i] - a[i]
    if (!d) {
      if (a[i] < min || a[i] > max) return null
      continue
    }
    const u = (min - a[i]) / d,
      v = (max - a[i]) / d
    lo = Math.max(lo, Math.min(u, v))
    hi = Math.min(hi, Math.max(u, v))
    if (lo >= hi) return null
  }
  return [lo, hi]
}
// DDA traversal. At a corner advance both axes, skipping zero-length side contacts.
export function traverse(x, y, u, v, visit) {
  let i = Math.floor(x),
    j = Math.floor(y)
  const endX = Math.floor(u),
    endY = Math.floor(v),
    dx = u - x,
    dy = v - y
  const sx = Math.sign(dx),
    sy = Math.sign(dy)
  visit(i, j)
  while (i !== endX || j !== endY) {
    const tx = i === endX ? Infinity : (i + (sx > 0 ? 1 : 0) - x) / dx
    const ty = j === endY ? Infinity : (j + (sy > 0 ? 1 : 0) - y) / dy
    if (tx <= ty + 1e-12) i += sx
    if (ty <= tx + 1e-12) j += sy
    visit(i, j)
  }
}
// A summary-only activity is selected by its start. Never invent point times.
function inRange(start, time) {
  return !time || (start != null && start >= time[0] && start <= time[1])
}
export function prepare(data, bbox, time, totals) {
  const area = bbox && [
    [bbox[0], bbox[2]],
    [bbox[1], bbox[3]],
  ]
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity
  const stats = { count: 0, meters: 0, ms: 0, timed: false }
  const edges = new Float64Array(
    data.reduce(
      (n, a) => n + a.segments.reduce((k, s) => k + s.length - 1, 0),
      0,
    ) * 5,
  )
  const activityBounds = []
  // Offsets in the clipped edge buffer, independent of segment breaks.
  const activityStarts = []
  let n = 0
  for (const a of data) {
    const timedPoints = a.segments.some((s) => s.some((p) => p[2] != null))
    if (!timedPoints && !inRange(a.start, time)) continue
    const edgeTime = timedPoints ? time : null
    const beforeMeters = stats.meters,
      beforeMs = stats.ms
    let measured = false,
      totalLength = 0
    const before = n
    let west = 180,
      east = -180,
      south = 90,
      north = -90
    for (const points of a.segments) {
      let connected = false
      for (let i = 1; i < points.length; i++) {
        const p = points[i - 1],
          q = points[i]
        if (!timedPoints && a.ms != null && area) totalLength += distance(p, q)
        const span = clip(p, q, area, edgeTime)
        if (!span) {
          connected = false
          continue
        }
        const [lo, hi] = span
        const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
        const start = at(lo),
          end = at(hi)
        stats.meters += distance(start, end)
        if (p[2] != null && q[2] != null && q[2] >= p[2]) {
          stats.ms += (q[2] - p[2]) * (hi - lo)
          measured = stats.timed = true
        }
        edges[n++] = connected && lo === 0 ? 1 : 0
        for (const point of [start, end]) {
          west = Math.min(west, point[0])
          east = Math.max(east, point[0])
          south = Math.min(south, point[1])
          north = Math.max(north, point[1])
          const [x, y] = project(point)
          left = Math.min(left, x)
          right = Math.max(right, x)
          bottom = Math.min(bottom, y)
          top = Math.max(top, y)
          edges[n++] = x
          edges[n++] = y
        }
        connected = hi === 1
      }
    }
    const meters = stats.meters - beforeMeters
    if (totals && (n > before || a.noRoute)) {
      // For a time-clipped GPS track only credit its selected portion.
      const recorded = !edgeTime
      totals.count++
      totals.meters += recorded ? (a.meters ?? meters) : meters
      totals.ms += recorded
        ? (a.ms ?? stats.ms - beforeMs)
        : stats.ms - beforeMs
      if (measured || (recorded && a.ms != null)) totals.timed = true
      if (recorded && a.meters != null) totals.recorded = true
    }
    if (n > before) {
      if (!timedPoints && a.ms != null) {
        const fraction =
          area && totalLength > 0 ? Math.min(1, meters / totalLength) : 1
        stats.ms += a.ms * fraction
        stats.timed = true
        if (fraction < 0.999999) stats.estimated = true
      }
      stats.count++
      activityStarts.push(before)
      activityBounds.push([
        [south, west],
        [north, east],
      ])
    }
  }
  if (!n) return null
  const scale = Math.cos((inverse(left, (top + bottom) / 2)[0] * Math.PI) / 180)
  const bounds = [inverse(left, bottom), inverse(right, top)]
  return {
    stats,
    bounds,
    activityBounds,
    activityStarts,
    edges: edges.subarray(0, n),
    left,
    right,
    top,
    bottom,
    scale,
  }
}
