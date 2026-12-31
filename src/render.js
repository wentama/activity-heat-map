export const palettes = {
  Inferno: ['#9734d7', '#ea2974', '#ff4834', '#ff7722', '#ffda4a', '#ffffab'],
  Ocean: ['#364aff', '#187aea', '#009ce3', '#08d8d7', '#72ffd2', '#f3fff6'],
  Viridis: ['#633c9a', '#4266a3', '#25868e', '#38b578', '#8cd84b', '#fde725'],
}
export function colors(palette, max, log) {
  const stops = palettes[palette].map((c) =>
    c
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16)),
  )
  return (n) => {
    const t =
      max === 1 ? 0.65 : log ? Math.log(n) / Math.log(max) : (n - 1) / (max - 1)
    const f = Math.min(1, t) * (stops.length - 1),
      i = Math.min(stops.length - 2, Math.floor(f))
    return stops[i].map((c, k) =>
      Math.round(c + (stops[i + 1][k] - c) * (f - i)),
    )
  }
}
// Expand centerlines for display only. Highest visit count wins on overlap.
export function paint(
  { counts, width: w, height: h, max },
  { palette, log, thickness, smooth },
  alpha,
  mask,
) {
  const color = colors(palette, max, log)
  const pixels = new Uint8ClampedArray(w * h * 4)
  const radius = thickness / 2,
    span = Math.floor(radius)
  const expanded = alpha ? counts : new Uint32Array(w * h)
  const table = new Map()
  for (let i = 0; i < counts.length; i++) {
    const n = counts[i]
    if (!n) continue
    if (!table.has(n)) table.set(n, color(n))
    if (alpha) continue
    const x = i % w
    for (let y = -span; y <= span; y++) {
      const dx = Math.floor(Math.sqrt(Math.max(0, radius * radius - y * y)))
      for (
        let j = i + y * w - Math.min(dx, x);
        j <= i + y * w + Math.min(dx, w - 1 - x);
        j++
      )
        if (expanded[j] < n) expanded[j] = n
    }
  }
  for (let i = 0; i < expanded.length; i++)
    if (expanded[i]) {
      pixels.set(table.get(expanded[i]), i * 4)
      pixels[i * 4 + 3] = alpha ? alpha[i] : 255
    }
  const layer = new OffscreenCanvas(w, h),
    ctx = layer.getContext('2d')
  ctx.putImageData(new ImageData(pixels, w, h), 0, 0)
  if (mask) {
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(mask, 0, 0)
  }
  if (!smooth) return layer.transferToImageBitmap()
  const out = new OffscreenCanvas(w, h),
    c = out.getContext('2d')
  c.filter = 'blur(' + Math.max(2, thickness * 0.72) + 'px)'
  c.globalAlpha = 0.78
  c.drawImage(layer, 0, 0)
  c.filter = 'blur(0.85px)'
  c.globalAlpha = 1
  c.drawImage(layer, 0, 0)
  return out.transferToImageBitmap()
}
