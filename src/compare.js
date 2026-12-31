import { clip, inverse } from './engine.js'
import { paint } from './render.js'
import { screenGrid } from './grids.js'

export function frameFor(route, viewport) {
  let { left, right, top, bottom } = route
  let width, height, res, ratio
  if (viewport) {
    // Work in Leaflet world pixels so low zoom views wider than the world
    // never wrap the projected width or stretch a viewport across the poles.
    const half = 20037508.342789244
    const { world, x, y, w, h } = viewport
    ratio = Math.min(2, 2200 / Math.max(w, h))
    const padding = 28
    const x0 = Math.max(0, Math.min(world - 1, x - padding))
    const y0 = Math.max(0, Math.min(world - 1, y - padding))
    const spanX = Math.max(1, Math.min(world, x + w + padding) - x0)
    const spanY = Math.max(1, Math.min(world, y + h + padding) - y0)
    left = (x0 / world) * 2 * half - half
    top = half - (y0 / world) * 2 * half
    width = Math.ceil(spanX * ratio)
    height = Math.ceil(spanY * ratio)
    res = ((spanX / world) * 2 * half) / width
    const sw = inverse(left, top - (spanY / world) * 2 * half)
    const ne = inverse(left + (spanX / world) * 2 * half, top)
    sw[1] = (x0 / world) * 360 - 180
    ne[1] = ((x0 + spanX) / world) * 360 - 180
    return { width, height, left, top, res, ratio, imageBounds: [sw, ne] }
  } else {
    // Export fits the selected rectangle or visible map at full resolution.
    res = Math.max((right - left) / 2160, (top - bottom) / 2160, 0.1)
    width = Math.ceil((right - left) / res)
    height = Math.ceil((top - bottom) / res)
    ratio = 3
  }
  const pad = Math.ceil(28 * ratio)
  width += 2 * pad
  height += 2 * pad
  left -= pad * res
  top += pad * res
  return {
    width,
    height,
    left,
    top,
    res,
    ratio,
    imageBounds: [
      inverse(left, top - height * res),
      inverse(left + width * res, top),
    ],
  }
}
function lines(edges, frame, visit) {
  const { left, top, width, height, res } = frame
  const area = [
    [0, width],
    [0, height],
  ]
  for (let k = 0; k < edges.length; k += 5) {
    const x = (edges[k + 1] - left) / res,
      y = (top - edges[k + 2]) / res
    const u = (edges[k + 3] - left) / res,
      v = (top - edges[k + 4]) / res
    const span = clip([x, y], [u, v], area)
    if (!span) continue
    const [a, b] = span
    visit(x + (u - x) * a, y + (v - y) * a, x + (u - x) * b, y + (v - y) * b, k)
  }
}
// Gaussian approximation: three normalized square box filters in two axes.
export function blur(values, w, h, r) {
  const tmp = new Float32Array(w * h)
  function pass(src, dst, rows, cols, step, stride) {
    for (let i = 0; i < rows; i++) {
      let sum = 0
      const start = i * stride
      for (let j = -r; j < cols; j++) {
        if (j + r < cols) sum += src[start + (j + r) * step]
        if (j - r > 0) sum -= src[start + (j - r - 1) * step]
        if (j >= 0) dst[start + j * step] = Math.max(0, sum / (2 * r + 1))
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    pass(values, tmp, h, w, 1, w)
    pass(tmp, values, w, h, w, 1)
  }
}
export function density(edges, frame, radius) {
  const { width: w, height: h } = frame
  const values = new Float32Array(w * h)
  let steps = 0
  lines(edges, frame, (x, y, u, v) => {
    const length = Math.hypot(u - x, v - y)
    const count = Math.ceil(length)
    if ((steps += count) > 30000000)
      throw Error('Too many density samples. Narrow the filters.')
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count
      const a = Math.floor(x + (u - x) * t),
        b = Math.floor(y + (v - y) * t)
      if (a >= 0 && a < w && b >= 0 && b < h)
        values[b * w + a] += length / count
    }
  })
  blur(values, w, h, radius)
  return values
}
function accumulate(edges, frame, weight) {
  const { width, height } = frame
  const ctx = new OffscreenCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  })
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = 'rgba(255,255,255,0.02)'
  ctx.lineWidth = weight
  lines(edges, frame, (x, y, u, v) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.stroke()
  })
  const pixels = ctx.getImageData(0, 0, width, height).data
  const values = new Uint8Array(width * height)
  for (let i = 0; i < values.length; i++) values[i] = pixels[i * 4 + 3]
  return values
}
// Weight each visible cell by its raw visit count. Distribute that mass across
// its projected footprint so zooming in doesn't multiply a cell's contribution.
function gridDensity(grid, frame, radius) {
  const { width, height, left, top, res } = frame
  const values = new Float32Array(width * height)
  const size = grid.cell / res
  grid.visible(frame, (x, y, count) => {
    const u = (x * grid.cell - left) / res
    const v = (y * grid.cell + top) / res
    const weight = count / (size * size)
    for (
      let j = Math.max(0, Math.floor(v));
      j < Math.min(height, v + size);
      j++
    ) {
      const dy = Math.min(j + 1, v + size) - Math.max(j, v)
      for (
        let i = Math.max(0, Math.floor(u));
        i < Math.min(width, u + size);
        i++
      ) {
        const dx = Math.min(i + 1, u + size) - Math.max(i, u)
        values[j * width + i] += weight * dx * dy
      }
    }
  })
  blur(values, width, height, radius)
  return values
}

// The GPS path supplies geometry only. Its color comes from tiled counts,
// even when several paths overlap. Glow is added after coloring the strokes.
function routeMask(edges, frame, thickness) {
  const { width, height } = frame
  const strokes = new OffscreenCanvas(width, height)
  const ctx = strokes.getContext('2d')
  ctx.lineWidth = thickness
  ctx.lineCap = 'round'
  let pending = 0
  ctx.beginPath()
  lines(edges, frame, (x, y, u, v) => {
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    if (++pending === 2048) {
      ctx.stroke()
      ctx.beginPath()
      pending = 0
    }
  })
  ctx.stroke()
  return strokes
}
export function renderComparison(route, model, style, viewport) {
  const frame = frameFor(model.extent || route, viewport)
  const { width, height, imageBounds, ratio } = frame
  const thickness = Math.max(1, Math.round(style.thickness * ratio))
  let field,
    caption,
    detail,
    relative = false,
    alpha
  const kde = style.method === 'kde'
  const grid = model.grid
  if (grid && !kde) {
    detail =
      model.grid.occupied.toLocaleString() +
      ' cells' +
      (model.grid.tiles ? ' in ' + model.grid.tiles + ' tiles' : '')
    field = screenGrid(model.grid, frame)
    caption =
      grid.frequency === 'activity'
        ? 'Activity frequency'
        : 'Traversal frequency'
  } else {
    relative = true
    const radius = Math.max(1, Math.round(thickness * 1.45))
    const values = kde
      ? grid
        ? gridDensity(grid, frame, radius)
        : density(route.edges, frame, radius)
      : accumulate(route.edges, frame, thickness)
    let peak = 0
    for (const v of values) peak = Math.max(peak, v)
    const counts = new Uint8Array(width * height)
    alpha = new Uint8ClampedArray(width * height)
    // A single opaque stroke adds five alpha levels. Anchor the low end
    // near one pass to retain palette contrast on small collections.
    const floor = kde ? 0 : Math.min(4, peak * 0.8)
    if (peak > 0)
      for (let i = 0; i < values.length; i++) {
        const f = values[i] / peak
        if (f < 0.001) continue
        counts[i] = Math.max(
          1,
          Math.round((100 * (values[i] - floor)) / (peak - floor)),
        )
        alpha[i] = kde
          ? 255 * Math.min(1, Math.sqrt(f) * 1.6)
          : 255 * Math.min(1, values[i] / 5)
      }
    field = { width, height, counts, max: 100 }
    caption = grid ? 'Activity density' : kde ? 'Route density' : 'Line overlap'
  }
  const bitmap = paint(
    field,
    {
      ...style,
      thickness: kde ? 1 : thickness,
    },
    alpha,
    grid && style.method === 'vector'
      ? routeMask(route.edges, frame, thickness)
      : null,
  )
  return { bitmap, imageBounds, caption, relative, detail, max: field.max }
}
