import '@fontsource-variable/inter'
import {
  createIcons,
  Activity,
  ShieldCheck,
  Database,
  SlidersHorizontal,
  Download,
  UploadCloud,
  Play,
  ListFilter,
  RotateCcw,
  Footprints,
  Bike,
  SquareDashed,
  Maximize,
  Route,
  Clock3,
  X,
} from 'lucide'
import { createMap } from './map.js'
import { setupFormats } from './formats.js'
import { ingest } from './import.js'
import { sample } from './sample.js'
import { dateRange, timeRange } from './filter.js'
import { palettes } from './render.js'
import { openExport } from './export.js'
import './style.css'

createIcons({
  icons: {
    Activity,
    ShieldCheck,
    Database,
    SlidersHorizontal,
    Download,
    UploadCloud,
    Play,
    ListFilter,
    RotateCcw,
    Footprints,
    Bike,
    SquareDashed,
    Maximize,
    Route,
    Clock3,
    X,
  },
})
const $ = (id) => document.getElementById(id)
const view = createMap((bounds) => {
  area = [
    bounds.getWest(),
    bounds.getSouth(),
    bounds.getEast(),
    bounds.getNorth(),
  ]
  $('clear').hidden = false
  generate()
})
const worker = new Worker(new URL('./worker.js', import.meta.url), {
  type: 'module',
})
const checks = [...document.querySelectorAll('.types input')]
const fields = ['start', 'end', 'from', 'to']
const canvas = document.createElement('canvas')
const screen = document.createElement('canvas')
const hints = {
  tiled: 'Counts each pass through a 5 m cell.',
  vector: 'Overlapping routes grow brighter.',
  kde: 'Blends nearby routes into a smooth density map.',
}
function describe() {
  const method = $('method').value
  const distinct = $('frequency').value === 'activity'
  $('frequencyHint').textContent = distinct
    ? 'How many separate activities passed through a location.'
    : 'How many times you passed through a location.'
  $('methodHint').textContent = distinct
    ? {
        tiled: 'Shows distinct activity counts in 5 m cells.',
        vector: 'Colors route lines by distinct activity count.',
        kde: 'Smooths activity counts across nearby cells.',
      }[method]
    : hints[method]
  $('widthLabel').textContent =
    method === 'kde' ? 'Density spread' : 'Route thickness'
}
let dates, area, meta, globalStats, regions, manual, timer
let mode = 'frequent',
  serial = 0,
  loading = false,
  filtering = false,
  moving = false,
  busy = false
const types = () => checks.filter((c) => c.checked).map((c) => c.value)
const opacity = () => +$('opacity').value / 100
function status(text = '') {
  $('status').hidden = !text
  $('status').textContent = text
}
function summary(text) {
  $('summary').hidden = !text
  $('summary').textContent = text
}
function metrics(s) {
  const unit = $('units').value
  const seconds = Math.round((s?.ms || 0) / 1000)
  const hours = Math.floor(seconds / 3600),
    minutes = Math.floor(seconds / 60) % 60
  return {
    distance:
      ((s?.meters || 0) / (unit === 'km' ? 1000 : 1609.344)).toFixed(
        s?.recorded ? 2 : 1,
      ) +
      ' ' +
      unit,
    duration:
      (s?.estimated ? '≈ ' : '') +
      (s?.timed
        ? hours
          ? hours + 'h ' + minutes + 'm'
          : minutes + 'm ' + (seconds % 60) + 's'
        : '—'),
    count: s?.count || 0,
  }
}
function stats() {
  const current = metrics(meta?.stats),
    all = metrics(globalStats)
  for (const key of ['distance', 'duration', 'count'])
    $(key).textContent = current[key]
  $('countLabel').textContent =
    types().length === 1
      ? { Running: 'Runs', Walking: 'Walks', Cycling: 'Rides' }[types()[0]]
      : 'Activities'
  $('scope').textContent = area ? 'Drawn area' : 'Visible area'
  $('globalStats').textContent =
    'Global · ' +
    all.distance +
    ' · ' +
    all.duration +
    ' · ' +
    all.count +
    ' ' +
    (all.count === 1 ? 'activity' : 'activities')
}
function viewControls() {
  for (const button of $('views').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(mode === button.value))
    button.disabled = !regions
  }
  $('fit').disabled = !regions
  $('viewHint').textContent = !regions
    ? ''
    : mode === 'frequent'
      ? regions.frequent.count +
        ' of ' +
        regions.total +
        ' in the busiest 150-mile cluster.'
      : mode === 'central'
        ? 'Fits all filtered activities.'
        : 'Pan or zoom to adjust this view.'
  if (area)
    $('viewHint').textContent += ' The drawn area sets stats and export.'
}
function position(next) {
  mode = next
  moving = true
  try {
    if (next === 'current' && !manual)
      manual = { center: view.map.getCenter(), zoom: view.map.getZoom() }
    if (next === 'current' && manual)
      view.map.setView(manual.center, manual.zoom, { animate: false })
    else if (next !== 'current')
      view.fit(next === 'frequent' ? regions.frequent.bounds : regions.all)
  } finally {
    moving = false
  }
  viewControls()
  render()
}
$('views').onclick = (e) => {
  const button = e.target.closest('button')
  if (button && regions) position(button.value)
}
view.map.on('moveend', () => {
  if (moving || !regions || filtering || document.querySelector('dialog').open)
    return
  manual = { center: view.map.getCenter(), zoom: view.map.getZoom() }
  mode = 'current'
  viewControls()
  render()
})
function viewport() {
  const map = view.map,
    b = map.getPixelBounds(),
    size = map.getSize(),
    bounds = map.getBounds()
  return {
    x: b.min.x,
    y: b.min.y,
    world: map.options.crs.scale(map.getZoom()),
    w: size.x,
    h: size.y,
    bounds: [
      Math.max(-180, bounds.getWest()),
      Math.max(-85.05112878, bounds.getSouth()),
      Math.min(180, bounds.getEast()),
      Math.min(85.05112878, bounds.getNorth()),
    ],
  }
}
function render(exporting = false) {
  clearTimeout(timer)
  if (!regions || filtering) return
  const style = {
    method: $('method').value,
    frequency: $('frequency').value,
    palette: $('palette').value,
    thickness: +$('thickness').value,
    log: $('log').checked,
    smooth: $('smooth').checked,
  }
  busy = true
  $('export').disabled = true
  status(exporting ? 'Preparing PNG…' : '')
  worker.postMessage({
    id: ++serial,
    style,
    viewport: viewport(),
    export: exporting,
  })
}
function empty(message) {
  meta = null
  busy = false
  view.show(null)
  $('export').disabled = true
  $('methodDetails').textContent = ''
  viewControls()
  stats()
  status(message)
}
function generate(data) {
  clearTimeout(timer)
  if (!dates) return
  serial++
  filtering = false
  regions = null
  viewControls()
  let time
  try {
    time = timeRange(
      fields.map((k) => $(k).value),
      dates,
    )
  } catch (e) {
    globalStats = null
    empty(e.message)
    return
  }
  filtering = busy = true
  $('export').disabled = true
  status('Finding activities…')
  worker.postMessage({
    id: serial,
    data,
    filters: { types: types(), assignment: $('unknown').value, area, time },
  })
}
worker.onmessage = ({ data }) => {
  if (data.id !== serial) {
    data.bitmap?.close()
    return
  }
  filtering = busy = false
  if (data.error) {
    empty(data.error)
    return
  }
  if ('regions' in data) {
    globalStats = data.globalStats
    stats()
    regions = data.regions
    if (!regions) {
      empty(
        !$('assign').hidden && !$('unknown').value
          ? 'Assign unclassified activities or change filters.'
          : !types().length
            ? 'Select an activity type.'
            : 'No matching routes. Change activity types, dates or area.',
      )
      return
    }
    if (area) {
      viewControls()
      render()
    } else position(mode)
    return
  }
  if (!data.bitmap) {
    empty('No routes in view. Choose Central or Most frequent.')
    return
  }
  meta = data.meta
  const target = data.export ? canvas : screen
  target.width = data.bitmap.width
  target.height = data.bitmap.height
  target.getContext('2d').drawImage(data.bitmap, 0, 0)
  data.bitmap.close()
  $('export').disabled = loading
  status()
  stats()
  if (data.export) {
    openExport(
      canvas,
      {
        ...meta,
        regionMetrics: metrics(meta.stats),
        globalMetrics: metrics(globalStats),
        autoFit: !area && mode !== 'current',
        labelZoom: area ? undefined : view.map.getZoom(),
      },
      opacity(),
    )
    return
  }
  view.show(screen, meta.imageBounds, opacity())
  $('legendTitle').textContent = meta.caption
  $('methodDetails').textContent = meta.detail || ''
}
worker.onerror = () =>
  empty('Unable to render. Try a browser with Canvas support.')
function clearArea() {
  area = null
  view.clear()
  $('clear').hidden = true
}
function resetFilters() {
  clearArea()
  checks.forEach((c) => (c.checked = c.value === 'Running'))
  fields.forEach((key, i) => ($(key).value = dates?.[i] || ''))
  mode = 'frequent'
}
function reset(data) {
  resetFilters()
  generate(data)
}
function clearData() {
  clearTimeout(timer)
  serial++
  worker.postMessage({ clear: true })
  dates = globalStats = regions = manual = null
  filtering = false
  canvas.width = screen.width = 0
  resetFilters()
  $('assign').hidden = true
  $('assign').firstChild.textContent = 'Unclassified activities'
  $('unknown').value = ''
  $('source').textContent = ''
  $('source').hidden = $('clearData').hidden = true
  $('draw').disabled = true
  summary('')
  view.map.fitWorld({ animate: false })
  empty('Upload GPX or ZIP or load sample data to get started.')
}
function load(data, name) {
  manual = null
  globalStats = null
  $('source').hidden = $('clearData').hidden = false
  $('draw').disabled = false
  dates = dateRange(data)
  $('source').textContent = name
  const unknown = data.filter((a) => a.type === 'Unknown').length
  $('assign').hidden = !unknown
  $('assign').firstChild.textContent = unknown + ' unclassified · assign all'
  $('unknown').value = ''
  reset(data)
}
function demo() {
  if (loading) return
  summary('')
  load(sample(), 'Sample data · Los Angeles')
}
async function upload(file) {
  if (!file || loading) return
  if (!/\.(gpx|zip)$/i.test(file.name))
    return summary('Choose one GPX or ZIP file.')
  loading = true
  $('clearData').disabled = true
  $('demo').disabled = $('upload').disabled = $('export').disabled = true
  summary('Opening file…')
  try {
    const {
      activities,
      summary: s,
      format,
      mapped,
    } = await ingest(
      file,
      (i, n) => summary('Reading GPX ' + i + ' of ' + n + '…'),
      (name, count) =>
        window.confirm(
          name +
            ' contains ' +
            count +
            ' tracks without clear activity boundaries. OK imports separate activities. Cancel keeps them as one activity.',
        ),
    )
    summary(
      format +
        ' · ' +
        s.imported +
        ' imported · ' +
        mapped +
        ' mapped · ' +
        (s.imported - mapped) +
        ' without routes · ' +
        s.ignored +
        ' ignored · ' +
        s.duplicates +
        ' duplicates · ' +
        s.invalid +
        ' invalid' +
        (s.oversized ? ' (' + s.oversized + ' over 8 MiB)' : '') +
        (!activities.length
          ? '. No usable GPX tracks.' +
            (dates ? ' Previous data retained.' : '')
          : ''),
    )
    if (activities.length) load(activities, file.name)
  } catch (e) {
    summary(e.message)
  } finally {
    loading = false
    $('clearData').disabled = false
    $('upload').disabled = $('demo').disabled = false
    $('export').disabled = busy || !meta
  }
}
$('frequency').onchange = $('method').onchange = () => {
  describe()
  render()
}
setupFormats()
$('clearData').onclick = clearData
$('demo').onclick = demo
$('upload').onclick = () => $('file').click()
$('file').onchange = (e) => {
  upload(e.target.files[0])
  e.target.value = ''
}
$('upload').ondragover = (e) => {
  e.preventDefault()
  $('upload').classList.add('drag')
}
$('upload').ondragleave = () => $('upload').classList.remove('drag')
$('upload').ondrop = (e) => {
  e.preventDefault()
  $('upload').classList.remove('drag')
  if (e.dataTransfer.files.length !== 1)
    return summary('Choose one GPX or ZIP at a time.')
  upload(e.dataTransfer.files[0])
}
$('filters').onchange = () => generate()
$('unknown').onchange = () => {
  for (const c of checks) if (c.value === $('unknown').value) c.checked = true
  generate()
}
$('reset').onclick = () => reset()
$('toggle').onclick = () =>
  document.querySelector('aside').classList.toggle('open')
$('map').addEventListener('pointerdown', () =>
  document.querySelector('aside').classList.remove('open'),
)
$('clear').onclick = () => {
  clearArea()
  generate()
}
$('draw').onclick = view.draw
$('fit').onclick = () => position('central')
for (const key in palettes) $('palette').add(new Option(key, key))
$('palette').value = 'Ocean'
function controls() {
  for (const b of document.querySelectorAll('.palette b,.legend b'))
    b.style.background =
      'linear-gradient(to right,' + palettes[$('palette').value].join(',') + ')'
  for (const key of ['opacity', 'thickness']) {
    const el = $(key)
    el.style.setProperty(
      '--fill',
      (100 * (el.value - el.min)) / (el.max - el.min) + '%',
    )
  }
  $('weight').value = $('thickness').value + ' px'
  $('alpha').value = $('opacity').value + '%'
}
$('appearance').oninput = (e) => {
  controls()
  switch (e.target.id) {
    case 'units':
      stats()
      break
    case 'mapLabels':
      view.showLabels(e.target.checked)
      break
    case 'base':
      $('mapLabels').disabled = e.target.value === 'none'
      view.base(e.target.value)
      break
    case 'opacity':
      view.opacity(opacity())
      break
    default:
      clearTimeout(timer)
      timer = setTimeout(() => render(), 70)
  }
}
$('export').onclick = () => render(true)
describe()
controls()
view.base('dark')
demo()
