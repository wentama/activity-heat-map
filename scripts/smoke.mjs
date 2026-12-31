import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.goto(process.argv[2] || 'http://localhost:5173/activity-heat-map/')
  const el = (id) => page.locator('#' + id)
  const ready = () =>
    page.waitForFunction(() => !document.querySelector('#export').disabled)
  await ready()
  assert.equal(await el('count').innerText(), '18')
  assert.equal(await el('units').inputValue(), 'mi')
  assert.match(await el('distance').innerText(), / mi$/)
  const drag = async (x, y, a, b) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(a, b, { steps: 10 })
    await page.mouse.up()
  }
  // Leaflet's editing handles render independently of the SVG outline.
  const checkRectangle = async (x, y, width, height) => {
    const shape = page.locator('.leaflet-overlay-pane svg path')
    const rect = await shape.boundingBox()
    assert.ok(rect && (await shape.isVisible()))
    for (const [key, expected] of Object.entries({ x, y, width, height })) {
      assert.ok(Math.abs(rect[key] - expected) <= 4, 'Rectangle ' + key)
    }
  }
  await el('draw').click()
  await drag(660, 340, 966, 570)
  await ready()
  await checkRectangle(660, 340, 306, 230)
  const clipped = await el('distance').innerText()
  assert.ok(parseFloat(clipped) < 560)
  await drag(813, 455, 863, 455)
  await ready()
  await checkRectangle(710, 340, 306, 230)
  assert.notEqual(await el('distance').innerText(), clipped)
  await drag(710, 340, 625, 230)
  await ready()
  await checkRectangle(625, 230, 391, 340)
  await el('clear').click()
  await ready()
  assert.equal(await el('count').innerText(), '18')
  const labels = page.locator('.leaflet-placeLabels-pane canvas')
  await labels.waitFor({ state: 'visible' })
  await el('mapLabels').uncheck()
  assert.ok(await labels.isHidden())
  assert.ok((await page.locator('.leaflet-tile-loaded').count()) > 0)
  assert.ok(await page.locator('img.leaflet-image-layer').isVisible())
  await el('export').click()
  await page.waitForSelector('#download:enabled')
  assert.equal(await el('exportLabels').isChecked(), false)
  const previewSize = () => el('preview').evaluate((c) => c.toDataURL().length)
  const noLabels = await previewSize()
  await el('exportLabels').check()
  await page.waitForSelector('#download:enabled')
  assert.notEqual(await previewSize(), noLabels)
  await el('exportLabels').uncheck()
  await page.waitForSelector('#download:enabled')
  assert.equal(await previewSize(), noLabels)
  for (const base of ['dark', 'light', 'none']) {
    if (base === 'none') await el('background').selectOption('Transparent')
    else await el('exportBase').selectOption(base)
    await page.waitForFunction(
      () => !document.querySelector('#download').disabled,
    )
    assert.equal(
      await el('preview').evaluate(
        (c) => c.getContext('2d').getImageData(0, 0, 1, 1).data[3],
      ),
      base === 'none' ? 0 : 255,
    )
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      el('download').click(),
    ])
    const bytes = await readFile(await download.path())
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
    assert.equal(bytes.readUInt32BE(16), 2400)
    assert.equal(bytes.readUInt32BE(20), 1800)
    console.log(base, bytes.length)
  }
  for (const [format, width, height] of [
    ['square', 2400, 2400],
    ['portrait', 1920, 2400],
  ]) {
    await el('format').selectOption(format)
    await page.waitForSelector('#download:enabled')
    assert.deepEqual(await el('preview').evaluate((c) => [c.width, c.height]), [
      width,
      height,
    ])
  }
  await el('close').click()
  await el('mapLabels').check()
  await labels.waitFor({ state: 'visible' })
  await el('units').selectOption('km')
  await el('base').selectOption('none')
  const xml =
    '<gpx><trk><trkseg><trkpt lon="0" lat="0"><time>2025-01-01T00:00:00Z</time></trkpt><trkpt lon="0.1" lat="0"><time>2025-01-01T01:00:00Z</time></trkpt></trkseg></trk></gpx>'
  const buffer = await new JSZip()
    .file('sub/one.GPX', xml)
    .file('copy.gpx', xml)
    .file('bad.gpx', 'xxx')
    .generateAsync({ type: 'nodebuffer' })
  await el('file').setInputFiles({
    name: 'test.zip',
    mimeType: 'application/zip',
    buffer,
  })
  await el('assign').waitFor()
  assert.match(
    await el('summary').innerText(),
    /1 imported .*1 duplicates .*1 invalid/,
  )
  await el('unknown').selectOption('Walking')
  await ready()
  assert.equal(await el('distance').innerText(), '11.1 km')
  await page.locator('summary').click()
  await el('from').fill('00:30')
  await ready()
  assert.equal(await el('distance').innerText(), '5.6 km')
  await el('reset').click()
  await page.locator('.types input[value=Walking]').check()
  await ready()
  assert.equal(await el('distance').innerText(), '11.1 km')
  await el('clearData').click()
  assert.equal(await el('count').innerText(), '0')
  assert.equal(await el('start').inputValue(), '')
  assert.equal(await el('unknown').inputValue(), '')
  assert.ok(await el('source').isHidden())
  assert.ok(await el('export').isDisabled())
  assert.equal(await page.locator('.leaflet-image-layer').count(), 0)
  await el('demo').click()
  await ready()
  assert.equal(await el('count').innerText(), '18')
  await el('draw').click()
  await drag(660, 340, 966, 570)
  await el('clearData').click()
  assert.equal(await page.locator('.leaflet-marker-icon').count(), 0)
  await el('file').setInputFiles({
    name: 'test.zip',
    mimeType: 'application/zip',
    buffer,
  })
  await el('assign').waitFor()
  await el('unknown').selectOption('Cycling')
  await ready()
  assert.equal(await el('count').innerText(), '1')
  await page.setViewportSize({ width: 390, height: 844 })
  await el('toggle').click()
  assert.ok(await el('upload').isVisible())
  assert.deepEqual(errors, [])
  console.log('Browser checks passed')
} finally {
  await browser.close()
}
