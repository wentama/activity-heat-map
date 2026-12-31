import { drawLabels } from './labels.js'
import { drawTile } from './tiles.js'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw'
import 'leaflet-draw/dist/leaflet.draw.css'

// Draw once per frame above the basemap and below the heatmap. Tile coordinates
// come from Leaflet's events so panning and wrapped longitude stay aligned.
function labelLayer(map) {
  const pane = map.createPane('placeLabels')
  pane.style.zIndex = 350
  pane.style.pointerEvents = 'none'
  const canvas = L.DomUtil.create('canvas', 'leaflet-zoom-hide', pane)
  canvas.setAttribute('aria-hidden', 'true')
  const ctx = canvas.getContext('2d')
  const visible = new Map()
  let frame, style
  function paint() {
    frame = null
    if (canvas.hidden || !style || style === 'none') return
    const { x: w, y: h } = map.getSize()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]))
    const zoom = map.getZoom(),
      origin = map.getPixelBounds().min
    const z = Math.min(14, Math.round(zoom))
    const size = 256 * map.getZoomScale(zoom, z)
    const sources = []
    for (const [tile, coords] of visible) {
      if (coords.z !== z) continue
      sources.push({
        labels: tile.labels,
        x: (coords.x * size - origin.x) * dpr,
        y: (coords.y * size - origin.y) * dpr,
        size: size * dpr,
      })
    }
    const container = map.getContainer().getBoundingClientRect()
    const blocked = Array.from(
      document.querySelectorAll(
        '#source, .tools, .totals, .legend, .leaflet-control-zoom, .leaflet-control-attribution',
      ),
      (el) => {
        const rect = el.getBoundingClientRect()
        return {
          left: rect.left - container.left,
          top: rect.top - container.top,
          right: rect.right - container.left,
          bottom: rect.bottom - container.top,
        }
      },
    )
    drawLabels(ctx, sources, zoom, style, dpr, blocked)
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint)
  }
  map.on('moveend zoomend resize', schedule)
  return {
    setVisible(enabled) {
      canvas.hidden = !enabled
      if (enabled) schedule()
    },
    reset(next) {
      style = next
      visible.clear()
      canvas.width = 0
    },
    add({ tile, coords }) {
      if (tile.labels) {
        visible.set(tile, coords)
        schedule()
      }
    },
    remove({ tile }) {
      if (visible.delete(tile)) schedule()
    },
  }
}

export function createMap(onArea) {
  const map = L.map('map', {
    zoomControl: false,
    maxZoom: 20,
    minZoom: 2,
    zoomSnap: 0.1,
    attributionControl: false,
  }).setView([34.09, -118.28], 12)
  L.control.attribution({ prefix: false }).addTo(map)
  const attribution =
    '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

  L.control.zoom({ position: 'topright' }).addTo(map)
  const labels = labelLayer(map)
  let tiles, box, overlay
  const shapeOptions = {
    color: '#12bfe8',
    weight: 3,
    opacity: 1,
    fillOpacity: 0.12,
  }
  const drawer = new L.Draw.Rectangle(map, { shapeOptions, showArea: false })
  function clear() {
    drawer.disable()
    if (box) {
      box.editing.disable()
      box.remove()
      box = null
    }
  }
  map.on(L.Draw.Event.CREATED, ({ layer }) => {
    clear()
    box = layer.addTo(map)
    box.editing.enable()
    const update = () => onArea(box.getBounds())
    box.on('edit', update)
    update()
  })
  map.on('draw:drawstop', () =>
    document.querySelector('#draw').classList.remove('active'),
  )
  new ResizeObserver(() => map.invalidateSize()).observe(map.getContainer())
  return {
    map,
    clear,
    showLabels: labels.setVisible,
    draw() {
      if (drawer.enabled()) drawer.disable()
      else {
        drawer.enable()
        document.querySelector('#draw').classList.add('active')
      }
    },
    base(style) {
      document.querySelector('#tileWarning').hidden = true
      tiles?.remove()
      labels.reset(style)
      tiles = null
      if (style === 'none') return
      const Layer = L.GridLayer.extend({
        createTile(coords, done) {
          const tile = document.createElement('canvas')
          tile.width = tile.height = 512
          drawTile(tile, coords, style)
            .then((places) => {
              tile.labels = places
              done(null, tile)
            })
            .catch((e) => done(e, tile))
          return tile
        },
      })
      tiles = new Layer({
        maxNativeZoom: 14,
        maxZoom: 20,
        attribution,
      })
      tiles.on('tileload', labels.add)
      tiles.on('tileunload', labels.remove)
      tiles.addTo(map)
      tiles.on('tileerror', (e) => {
        if (tiles === e.target)
          document.querySelector('#tileWarning').hidden = false
      })
    },
    opacity(value) {
      overlay?.setOpacity(value)
    },
    show(canvas, bounds, opacity) {
      overlay?.remove()
      overlay = null
      if (!canvas) return
      const image = document.createElement('img')
      image.src = canvas.toDataURL()
      overlay = L.imageOverlay(image, bounds, { opacity }).addTo(map)
      box?.bringToFront()
    },
    fit(bounds) {
      map.fitBounds(bounds, {
        paddingTopLeft: [35, 66],
        paddingBottomRight: [35, window.innerWidth < 590 ? 220 : 166],
        maxZoom: 18,
        animate: false,
      })
    },
  }
}
