// Place data has a large buffer beyond each tile. Let only the tile that
// contains the anchor supply a label, then position it across tile seams.
export function placeLabels(layer) {
  const labels = []
  if (!layer) return labels
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    const p = feature.properties
    const name = p['name:en'] || p.name
    if (feature.type !== 1 || !name) continue
    const point = feature.loadGeometry()[0][0]
    const x = point.x / layer.extent,
      y = point.y / layer.extent
    if (x < 0 || y < 0 || x >= 1 || y >= 1) continue
    labels.push({ name, kind: p.class, rank: Number(p.rank) || 99, x, y })
  }
  return labels
}

export function labelSize(kind, rank, zoom) {
  if (zoom < 3.5) return kind === 'country' ? 12 : 0
  if (kind === 'state' || kind === 'province') return zoom < 7.5 ? 11 : 0
  if (zoom < 6.5) return 0
  if (kind === 'city') {
    if (zoom < 7.5 && rank > 4) return 0
    if (zoom < 8.5 && rank > 7) return 0
    return rank <= 5 ? 13 : 11
  }
  if (kind === 'town' && zoom >= 9.5) return 11
  if (['village', 'suburb'].includes(kind) && zoom >= 11.5) return 10
  if (['quarter', 'neighbourhood', 'hamlet'].includes(kind) && zoom >= 13.5)
    return 10
  return 0
}

export function layoutLabels(
  candidates,
  zoom,
  width,
  height,
  measure,
  blocked = [],
) {
  const used = [...blocked],
    result = []
  const places = []
  for (const place of candidates) {
    const size = labelSize(place.kind, place.rank, zoom)
    if (
      !size ||
      place.x < 0 ||
      place.y < 0 ||
      place.x > width ||
      place.y > height
    )
      continue
    const region = ['country', 'state', 'province'].includes(place.kind)
    const name = region ? place.name.toUpperCase() : place.name
    const font =
      (region || size >= 13 ? '600 ' : '500 ') + size + 'px sans-serif'
    places.push({ ...place, size, name, font, region })
  }
  // Stable ordering keeps late network responses from deciding which name wins.
  places.sort(
    (a, b) =>
      Number(b.region) - Number(a.region) ||
      a.rank - b.rank ||
      b.size - a.size ||
      a.name.localeCompare(b.name) ||
      a.x - b.x ||
      a.y - b.y,
  )
  for (const place of places) {
    const { x, y, size, name, font } = place
    const half = measure(name, font) / 2
    const padding = zoom < 8 ? 10 : 7
    const left = x - half - padding,
      right = x + half + padding
    const top = y - size / 2 - 5,
      bottom = y + size / 2 + 5
    if (left < 0 || top < 0 || right > width || bottom > height) continue
    if (
      used.some(
        (b) =>
          left < b.right && right > b.left && top < b.bottom && bottom > b.top,
      )
    )
      continue
    used.push({ left, right, top, bottom })
    result.push(place)
  }
  return result
}

export function drawLabels(ctx, tiles, zoom, style, scale, blocked = []) {
  const candidates = []
  for (const { x, y, size, labels } of tiles) {
    for (const p of labels)
      candidates.push({
        ...p,
        x: (x + p.x * size) / scale,
        y: (y + p.y * size) / scale,
      })
  }
  ctx.save()
  ctx.scale(scale, scale)
  const places = layoutLabels(
    candidates,
    zoom,
    ctx.canvas.width / scale,
    ctx.canvas.height / scale,
    (name, font) => {
      ctx.font = font
      return ctx.measureText(name).width
    },
    blocked,
  )
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  ctx.strokeStyle = style === 'dark' ? '#14171ceb' : '#f5f5f5ed'
  ctx.fillStyle = style === 'dark' ? '#b2b7c1' : '#565f6b'
  for (const { name, font, x, y } of places) {
    ctx.font = font
    ctx.strokeText(name, x, y)
    ctx.fillText(name, x, y)
  }
  ctx.restore()
}
