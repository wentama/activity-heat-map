// One vote per clipped activity. Dot products on the unit sphere avoid an
// inverse trig operation for every pair and work across latitude bands.
const cutoff = Math.cos((150 * 1609.344) / 6371000)
function direction([[s, w], [n, e]]) {
  const lat = ((s + n) * Math.PI) / 360,
    lon = ((w + e) * Math.PI) / 360
  return [
    Math.cos(lat) * Math.cos(lon),
    Math.cos(lat) * Math.sin(lon),
    Math.sin(lat),
  ]
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export function busiestRegion(bounds) {
  if (!bounds.length) return null
  const centers = bounds.map(direction)
  let best,
    count = 0,
    compactness = -Infinity
  for (const center of centers) {
    let votes = 0,
      score = 0
    for (const point of centers) {
      const similarity = dot(center, point)
      if (similarity >= cutoff - 1e-14) {
        votes++
        score += similarity
      }
    }
    if (votes > count || (votes === count && score > compactness)) {
      best = center
      count = votes
      compactness = score
    }
    if (count === centers.length) break
  }
  let south = 90,
    west = 180,
    north = -90,
    east = -180
  bounds.forEach(([[s, w], [n, e]], i) => {
    if (dot(best, centers[i]) < cutoff - 1e-14) return
    south = Math.min(south, s)
    west = Math.min(west, w)
    north = Math.max(north, n)
    east = Math.max(east, e)
  })
  return {
    bounds: [
      [south, west],
      [north, east],
    ],
    count,
  }
}
