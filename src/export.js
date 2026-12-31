import { drawLabels } from './labels.js'
import L from 'leaflet'
import { drawTile } from './tiles.js'
import { colors } from './render.js'

const $ = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog')
const formats = {
  landscape: [2400, 1800],
  square: [2400, 2400],
  portrait: [1920, 2400],
}
// Fit the whole filtered raster with one scale for both Mercator axes.
function frame(bounds, W, H, autoFit) {
  const project = (p) => L.CRS.EPSG3857.latLngToPoint(L.latLng(p), 0)
  const [sw, ne] = bounds.map(project)
  const w = ne.x - sw.x,
    h = sw.y - ne.y
  // The automatic map presets already leave space above and below the routes.
  const scale = autoFit
    ? Math.min(W / w, H / h)
    : Math.min((W - 120) / w, (H - 410) / h)
  const x = (W - w * scale) / 2,
    y = (H - h * scale) / 2
  return {
    x,
    y,
    w: w * scale,
    h: h * scale,
    left: sw.x - x / scale,
    top: ne.y - y / scale,
    scale,
  }
}
async function background({ left, top, scale }, style, W, H, labelZoom) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const z = Math.min(14, Math.max(0, Math.floor(Math.log2(scale / 2))))
  const n = 2 ** z,
    size = (256 * scale) / n
  const x0 = (left * n) / 256,
    y0 = (top * n) / 256
  const jobs = [],
    sources = []
  for (
    let y = Math.max(0, Math.floor(y0));
    y < Math.min(n, y0 + H / size);
    y++
  ) {
    for (let x = Math.floor(x0); x < x0 + W / size; x++) {
      jobs.push(async () => {
        const tile = document.createElement('canvas')
        tile.width = tile.height = 768
        const labels = await drawTile(
          tile,
          { x: ((x % n) + n) % n, y, z },
          style,
        )
        const px = Math.round((x - x0) * size),
          py = Math.round((y - y0) * size)
        sources.push({ x: px, y: py, size, labels })
        ctx.drawImage(
          tile,
          px,
          py,
          Math.round((x + 1 - x0) * size) - px,
          Math.round((y + 1 - y0) * size) - py,
        )
      })
    }
  }
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (jobs.length) await jobs.pop()()
    }),
  )
  // Keep a consistent label hierarchy when the export has more pixels than the map.
  const ratio = Math.max(W, H) / 1024
  const zoom = labelZoom ?? Math.log2(scale / ratio)
  const blocked = [
    { left: 0, right: W / ratio, top: 0, bottom: 195 / ratio },
    { left: 0, right: W / ratio, top: (H - 225) / ratio, bottom: H / ratio },
  ]
  return { canvas, sources, zoom, ratio, blocked }
}
export function openExport(routes, meta, opacity) {
  const canvas = $('preview')
  const ctx = canvas.getContext('2d')
  const cache = new Map()
  let revision = 0
  $('exportStats').value = 'region'
  $('exportBase').value = $('base').value
  $('exportLabels').checked = $('mapLabels').checked
  if ($('exportBase').value !== 'none')
    $('background').value = $('base').value === 'dark' ? 'Black' : 'White'
  async function render(e) {
    const id = ++revision
    const [W, H] = formats[$('format').value]
    const layout = frame(meta.imageBounds, W, H, meta.autoFit)
    if (canvas.width !== W || canvas.height !== H) cache.clear()
    canvas.width = W
    canvas.height = H
    if (e?.target === $('background')) $('exportBase').value = 'none'
    const base = $('exportBase').value,
      bg = $('background').value
    $('exportLabels').disabled = base === 'none'
    const light = base === 'light' || (base === 'none' && bg === 'White')
    $('download').disabled = true
    $('notice').textContent = 'Rendering preview…'
    ctx.clearRect(0, 0, W, H)
    if (base !== 'none') {
      if (!cache.has(base))
        cache.set(base, background(layout, base, W, H, meta.labelZoom))
      try {
        const tiles = await cache.get(base)
        if (id !== revision) return
        ctx.drawImage(tiles.canvas, 0, 0)
        if ($('exportLabels').checked)
          drawLabels(
            ctx,
            tiles.sources,
            tiles.zoom,
            base,
            tiles.ratio,
            tiles.blocked,
          )
      } catch {
        cache.delete(base)
        if (id === revision)
          $('notice').textContent =
            'Basemap failed to load. Select None for a route-only PNG.'
        return
      }
    } else if (bg !== 'Transparent') {
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, W, H)
    }
    // Shade only the basemap behind the lettering. Route-only exports retain alpha.
    if (base !== 'none') {
      const shade = ctx.createLinearGradient(0, 0, 0, H)
      const tint = light ? '250,250,249' : '6,9,15'
      shade.addColorStop(0, 'rgba(' + tint + ',.92)')
      shade.addColorStop(0.24, 'rgba(' + tint + ',.06)')
      shade.addColorStop(0.73, 'rgba(' + tint + ',.06)')
      shade.addColorStop(1, 'rgba(' + tint + ',.95)')
      ctx.fillStyle = shade
      ctx.fillRect(0, 0, W, H)
    }
    ctx.globalAlpha = opacity
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(routes, layout.x, layout.y, layout.w, layout.h)
    ctx.globalAlpha = 1
    ctx.fillStyle = light ? '#14161c' : '#fff'
    ctx.shadowColor = light ? '#fff' : '#000'
    ctx.shadowBlur = 10
    const text = (str, x, y, size, weight = 560, width = W - 176) => {
      ctx.font = weight + ' ' + size + 'px "Inter Variable", sans-serif'
      ctx.fillText(str, x, y, width)
    }
    if ($('showTitle').checked) text($('title').value, 88, 146, 86, 700)
    const global = $('exportStats').value === 'global'
    const metrics = global ? meta.globalMetrics : meta.regionMetrics
    const items = []
    if ($('showDistance').checked) items.push(['Distance', metrics.distance])
    if ($('showDuration').checked) items.push(['Duration', metrics.duration])
    if ($('showCount').checked)
      items.push([$('countLabel').textContent, metrics.count])
    const spacing = Math.min(
      470,
      (W - ($('showLegend').checked ? 770 : 176)) / Math.max(1, items.length),
    )
    items.forEach(([label, value], i) => {
      const x = 88 + i * spacing
      ctx.globalAlpha = 0.78
      text(
        (global ? 'TOTAL ' : '') + label.toUpperCase(),
        x,
        H - 160,
        30,
        600,
        spacing - 30,
      )
      ctx.globalAlpha = 1
      text(value, x, H - 82, 66, 660, spacing - 30)
    })
    if ($('showLegend').checked) {
      const ramp = ctx.createLinearGradient(W - 620, 0, W - 88, 0)
      const color = colors($('palette').value, meta.max, $('log').checked)
      for (let i = 0; i <= 64; i++) {
        const n = $('log').checked
          ? meta.max ** (i / 64)
          : 1 + ((meta.max - 1) * i) / 64
        ramp.addColorStop(i / 64, 'rgb(' + color(n).join(',') + ')')
      }
      text(meta.caption, W - 620, H - 167, 32)
      text(meta.relative ? 'Low' : '1', W - 620, H - 79, 30)
      ctx.textAlign = 'right'
      text(meta.relative ? 'High' : meta.max, W - 88, H - 79, 30)
      ctx.textAlign = 'left'
      ctx.save()
      ctx.fillStyle = ramp
      ctx.fillRect(W - 620, H - 143, 532, 21)
      ctx.restore()
    }
    if (base !== 'none')
      text(
        'OpenFreeMap  © OpenMapTiles  © OpenStreetMap contributors',
        88,
        H - 28,
        23,
      )
    $('notice').textContent =
      W +
      ' × ' +
      H +
      ' px · ' +
      $('scope').textContent +
      (global && items.length ? ' · Global totals' : '') +
      ' · ' +
      (base === 'none'
        ? bg + ' background'
        : 'Basemap fills the background. Choose a background for routes only.')
    $('download').disabled = false
  }
  $('options').oninput = render
  $('close').onclick = () => dialog.close()
  $('download').onclick = () =>
    canvas.toBlob((blob) => {
      if (!blob) {
        $('notice').textContent = 'PNG encoding failed.'
        return
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'activity-heat-map.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    })
  dialog.onclose = () => {
    revision++
    cache.clear()
    canvas.width = 0
    $('options').oninput = $('download').onclick = $('close').onclick = null
    dialog.onclose = null
  }
  dialog.showModal()
  render()
}
