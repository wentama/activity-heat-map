import { traverse } from './engine.js'

// Exact integer keys for signed Mercator cell indices at 5 m or coarser.
const stride = 10000000
const key = (x, y) => (y + 5000000) * stride + x + 5000000
const unpack = (id) => [
  (id % stride) - 5000000,
  Math.floor(id / stride) - 5000000,
]
const size = 128
export function buildGrid(
  { edges, scale, activityStarts = [0] },
  frequency = 'traversal',
) {
  // One bit per cell in tiles touched by the current activity.
  const seen = frequency === 'activity' ? new Map() : null
  let nextActivity = 0
  const cell = 5 / scale
  const store = new Map()
  let max = 0,
    occupied = 0,
    last = -1,
    steps = 0
  function visit(x, y) {
    if (++steps > 30000000)
      throw Error('Too many crossings. Narrow the filters.')
    const id = key(x, y)
    if (id === last) return
    last = id
    const tx = Math.floor(x / size),
      ty = Math.floor(y / size),
      k = key(tx, ty)
    let tile = store.get(k)
    if (!tile) {
      if (store.size >= 1536)
        throw Error('Tile memory limit. Narrow the area or filters.')
      store.set(k, (tile = new Uint32Array(size * size)))
    }
    const index = (y - ty * size) * size + x - tx * size
    if (seen) {
      let bits = seen.get(k)
      if (!bits) seen.set(k, (bits = new Uint32Array((size * size) / 32)))
      const word = index >>> 5,
        mask = 1 << (index & 31)
      if (bits[word] & mask) return
      bits[word] |= mask
    }
    const count = ++tile[index]
    if (count === 1) occupied++
    max = Math.max(max, count)
  }
  for (let k = 0; k < edges.length; k += 5) {
    if (seen && k === activityStarts[nextActivity]) {
      seen.clear()
      nextActivity++
      last = -1
    }
    if (!edges[k]) last = -1
    traverse(
      edges[k + 1] / cell,
      -edges[k + 2] / cell,
      edges[k + 3] / cell,
      -edges[k + 4] / cell,
      visit,
    )
  }
  function visible({ left, top, width, height, res }, draw) {
    const x0 = Math.floor(left / cell),
      y0 = Math.floor(-top / cell)
    const x1 = Math.ceil((left + width * res) / cell),
      y1 = Math.ceil((height * res - top) / cell)
    for (const [id, entry] of store) {
      const [x, y] = unpack(id)
      const ox = x * size,
        oy = y * size
      if (ox > x1 || oy > y1 || ox + size <= x0 || oy + size <= y0) continue
      for (let j = Math.max(y0 - oy, 0); j < Math.min(size, y1 - oy + 1); j++)
        for (
          let i = Math.max(x0 - ox, 0);
          i < Math.min(size, x1 - ox + 1);
          i++
        ) {
          const count = entry[j * size + i]
          if (count) draw(ox + i, oy + j, count)
        }
    }
  }
  return { frequency, visible, max, cell, occupied, tiles: store.size }
}

export function screenGrid(grid, frame) {
  const { width, height, left, top, res } = frame
  const counts = new Uint32Array(width * height)
  const span = grid.cell / res
  grid.visible(frame, (x, y, n) => {
    const u = (x * grid.cell - left) / res,
      v = (y * grid.cell + top) / res
    const x0 = Math.max(0, Math.floor(u)),
      y0 = Math.max(0, Math.floor(v))
    const x1 = Math.min(width, Math.ceil(u + span)),
      y1 = Math.min(height, Math.ceil(v + span))
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        const k = j * width + i
        if (n > counts[k]) counts[k] = n
      }
  })
  return { width, height, counts, max: grid.max }
}
