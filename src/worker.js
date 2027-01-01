import { prepare, project } from './engine.js'
import { select } from './filter.js'
import { buildGrid } from './grids.js'
import { renderComparison } from './compare.js'
import { busiestRegion } from './cluster.js'

let data = [],
  selected = [],
  filters,
  full,
  route,
  grid,
  viewportKey

function visibleRoute(view) {
  if (filters.area) return full
  const [w, s, e, n] = view
  const [[south, west], [north, east]] = full.bounds
  if (w <= west && s <= south && e >= east && n >= north) return full
  return prepare(selected, view, filters.time)
}

self.onmessage = ({ data: msg }) => {
  const { id, style, viewport } = msg
  try {
    if (msg.clear) {
      data = selected = []
      full = route = grid = filters = viewportKey = null
      return
    }
    if (msg.filters) {
      if (msg.data) data = msg.data
      filters = msg.filters
      selected = select(data, filters.types, filters.assignment)
      route = grid = viewportKey = full = null
      // Global totals apply the type and date filters before any spatial clipping.
      const globalStats = { meters: 0, ms: 0, count: 0, timed: false }
      full = prepare(selected, null, filters.time, globalStats)
      if (full && filters.area)
        full = prepare(selected, filters.area, filters.time)
      const regions = full && {
        all: full.bounds,
        frequent: busiestRegion(full.activityBounds),
        total: full.stats.count,
      }
      return postMessage({ id, regions, globalStats })
    }
    if (!full) return postMessage({ id })
    const key = (filters.area || viewport.bounds).join(',')
    if (key !== viewportKey) {
      grid = route = null
      route = visibleRoute(viewport.bounds)
      viewportKey = key
    }
    if (!route) return postMessage({ id })
    const needsGrid = style.method === 'tiled' || style.frequency === 'activity'
    if (needsGrid && grid?.frequency !== style.frequency) {
      grid = null
      grid = buildGrid(route, style.frequency)
    }
    const model = { grid: needsGrid ? grid : null }
    if (msg.export) {
      const [w, s, e, n] = filters.area || viewport.bounds
      const [left, bottom] = project([w, s]),
        [right, top] = project([e, n])
      model.extent = { left, right, top, bottom }
    }
    const { bitmap, ...meta } = renderComparison(
      route,
      model,
      style,
      msg.export ? null : viewport,
    )
    postMessage(
      { id, export: msg.export, meta: { ...meta, stats: route.stats }, bitmap },
      [bitmap],
    )
  } catch (e) {
    postMessage({ id, error: e.message })
  }
}
