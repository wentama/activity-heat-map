import { placeLabels } from './labels.js'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

let template
async function request(url, signal) {
  const response = await fetch(url, {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
      : AbortSignal.timeout(12000),
  })
  if (!response.ok) throw Error('Tile unavailable')
  return response
}
export async function layers(x, y, z, signal) {
  template ??= request('https://tiles.openfreemap.org/planet')
    .then((r) => r.json())
    .then((json) => json.tiles[0])
    .catch((e) => {
      template = null
      throw e
    })
  const url = (await template)
    .replace('{z}', z)
    .replace('{x}', x)
    .replace('{y}', y)
  const bytes = await (await request(url, signal)).arrayBuffer()
  return new VectorTile(new PbfReader(new Uint8Array(bytes))).layers
}
export async function drawTile(canvas, { x, y, z }, style) {
  const tile = await layers(x, y, z)
  const dark = style === 'dark'
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / 256, canvas.width / 256)
  ctx.fillStyle = dark ? '#191c22' : '#f1efe9'
  ctx.fillRect(0, 0, 256, 256)
  function each(name, draw) {
    const layer = tile[name]
    if (!layer) return
    const scale = 256 / layer.extent
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      draw(f, f.properties.class, scale)
    }
  }
  function shape(f, s, color, width) {
    ctx.beginPath()
    for (const line of f.loadGeometry()) {
      ctx.moveTo(line[0].x * s, line[0].y * s)
      for (let i = 1; i < line.length; i++)
        ctx.lineTo(line[i].x * s, line[i].y * s)
    }
    if (width) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
    } else {
      ctx.fillStyle = color
      ctx.fill('evenodd')
    }
  }
  for (const name of ['landcover', 'landuse', 'park'])
    each(name, (f, k, s) => {
      if (
        name === 'park' ||
        [
          'wood',
          'forest',
          'grass',
          'park',
          'recreation_ground',
          'cemetery',
        ].includes(k)
      )
        shape(f, s, dark ? '#1c2a28' : '#d3e4cd')
    })
  each('water', (f, k, s) => shape(f, s, dark ? '#0c1119' : '#bedbea'))
  each('waterway', (f, k, s) => shape(f, s, dark ? '#0c1119' : '#bedbea', 1))
  if (z >= 14)
    each('building', (f, k, s) => shape(f, s, dark ? '#252932' : '#e1dfda'))
  each('transportation', (f, k, s) => {
    if (f.type !== 2 || ['rail', 'ferry', 'transit'].includes(k)) return
    if (z < 6) return
    if (z < 8) {
      if (['motorway', 'trunk'].includes(k))
        shape(f, s, dark ? '#30343d' : '#e1dfd8', 0.6)
      return
    }
    const major = ['motorway', 'trunk', 'primary', 'secondary'].includes(k)
    const minor = ['path', 'track', 'service'].includes(k)
    shape(
      f,
      s,
      major ? (dark ? '#494b54' : '#d2c9b7') : dark ? '#33373f' : '#fff',
      major ? 1.7 : minor ? 0.35 : 0.8,
    )
  })
  if (z >= 3 && z <= 9)
    each('boundary', (f, k, s) => {
      const level = Number(f.properties.admin_level)
      if (
        f.type !== 2 ||
        ![2, 4].includes(level) ||
        f.properties.maritime === 1
      )
        return
      shape(f, s, dark ? '#606772' : '#a5a9b0', level === 2 ? 1.25 : 0.85)
    })
  return placeLabels(tile.place)
}
