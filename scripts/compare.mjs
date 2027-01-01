import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Offline comparison test. Only the app itself is served over localhost.
  const url = process.argv[2] || 'http://localhost:5173/activity-heat-map/'
  const requests = []
  await page.context().route('**/*', (route) => {
    if (new URL(route.request().url()).origin === new URL(url).origin)
      return route.continue()
    requests.push(route.request().url())
    return route.abort()
  })
  const el = (id) => page.locator('#' + id)
  page.setDefaultTimeout(10000)
  await page.goto(url)
  const ready = () =>
    page.waitForFunction(() => !document.querySelector('#export').disabled)
  await ready()
  await el('base').selectOption('none')
  const gpx = (lon, day = 1) =>
    '<gpx><trk><type>running</type><trkseg>' +
    [0, 0.01, 0.01, 0]
      .map(
        (dx, i) =>
          '<trkpt lon="' +
          (lon + dx) +
          '" lat="' +
          (i > 1 ? 0.01 : 0) +
          '"><time>2025-01-0' +
          day +
          'T00:' +
          (i * 10).toString().padStart(2, '0') +
          ':00Z</time></trkpt>',
      )
      .join('') +
    '</trkseg></trk></gpx>'
  assert.equal(await el('frequency').inputValue(), 'activity')
  assert.equal(await el('legendTitle').textContent(), 'Activity density')
  assert.ok(await el('log').isChecked())
  assert.equal(await el('smooth').isChecked(), false)
  assert.equal(await el('opacity').inputValue(), '100')
  assert.equal(await el('thickness').inputValue(), '2')
  assert.equal(await el('widthLabel').textContent(), 'Density spread')
  assert.equal(await el('alpha').textContent(), '100%')
  assert.equal(await el('weight').textContent(), '2 px')
  assert.equal(await el('palette').inputValue(), 'Ocean')
  assert.equal(await el('method').inputValue(), 'kde')
  assert.deepEqual(
    await page
      .locator('#method option')
      .evaluateAll((list) => list.map((o) => o.value)),
    ['tiled', 'vector', 'kde'],
  )
  assert.deepEqual(
    await page
      .locator('.types input:checked')
      .evaluateAll((list) => list.map((e) => e.value)),
    ['Running'],
  )
  const buffer = await new JSZip()
    .file('a.gpx', gpx(0))
    .file('b.gpx', gpx(0.015))
    .file('c.gpx', gpx(42, 2))
    .file('d.gpx', gpx(42.01).replace('running', 'walking'))
    .generateAsync({ type: 'nodebuffer' })
  await page.waitForTimeout(200)
  requests.length = 0
  await el('file').setInputFiles({
    name: 'cities.zip',
    mimeType: 'application/zip',
    buffer,
  })
  await page.waitForFunction(() =>
    document.querySelector('#summary').textContent.includes('4 imported'),
  )
  await ready()
  const view = (mode) => page.locator('#views button[value="' + mode + '"]')
  const choose = async (mode) => {
    await view(mode).click()
    await ready()
    assert.equal(await view(mode).getAttribute('aria-pressed'), 'true')
  }
  const current = () => el('distance').innerText()
  const total = await el('globalStats').innerText()
  assert.equal(total, 'Global · 6.2 mi · 1h 30m · 3 activities')
  const walking = page.locator('.types input[value=Walking]')
  await walking.check()
  await ready()
  assert.equal(
    await el('globalStats').innerText(),
    'Global · 8.3 mi · 2h 0m · 4 activities',
  )
  await el('end').fill('2025-01-01')
  await ready()
  assert.equal(await el('globalStats').innerText(), total)
  await walking.uncheck()
  await ready()
  assert.equal(
    await el('globalStats').innerText(),
    'Global · 4.1 mi · 1h 0m · 2 activities',
  )
  await page.locator('summary').click()
  await el('from').fill('00:15')
  await ready()
  assert.equal(
    await el('globalStats').innerText(),
    'Global · 2.1 mi · 30m 0s · 2 activities',
  )
  await el('reset').click()
  await ready()
  assert.equal(await el('globalStats').innerText(), total)
  assert.equal(await view('frequent').getAttribute('aria-pressed'), 'true')
  assert.equal(await el('count').innerText(), '2')
  const metrics = () =>
    Promise.all(
      ['distance', 'duration', 'count', 'globalStats'].map((id) =>
        el(id).innerText(),
      ),
    )
  async function switchFrequency(mode) {
    const before = await metrics()
    await el('frequency').selectOption(mode)
    await ready()
    assert.deepEqual(await metrics(), before)
  }
  await switchFrequency('traversal')
  for (const method of ['tiled', 'kde', 'vector']) {
    await el('method').selectOption(method)
    await ready()
    assert.equal(await el('count').innerText(), '2')
    const original = await el('legendTitle').textContent()
    await switchFrequency('activity')
    assert.equal(
      await el('legendTitle').textContent(),
      method === 'kde' ? 'Activity density' : 'Activity frequency',
    )
    await el('export').click()
    await page.waitForSelector('dialog[open] #download:enabled')
    await el('background').selectOption('Transparent')
    await page.waitForSelector('#download:enabled')
    await el('close').click()
    await switchFrequency('traversal')
    assert.equal(await el('legendTitle').textContent(), original)
  }
  const regional = await current()
  await choose('central')
  assert.equal(await el('count').innerText(), '3')
  await choose('frequent')
  assert.equal(await current(), regional)
  // Drag the conditioned viewport so it clips part of the two nearby routes.
  const map = await el('map').boundingBox()
  const x = map.x + map.width * 0.3,
    y = map.y + map.height * 0.48
  async function drag(dx) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y, { steps: 12 })
    await page.waitForTimeout(100)
    await page.mouse.up()
    await page.waitForTimeout(450)
    await ready()
  }
  await drag(300)
  assert.equal(await view('current').getAttribute('aria-pressed'), 'true')
  const manual = await current()
  assert.ok(parseFloat(manual) > 0 && parseFloat(manual) < parseFloat(regional))
  await choose('central')
  await choose('current')
  assert.equal(await current(), manual)
  await choose('frequent')
  await el('draw').click()
  await page.mouse.move(map.x + map.width * 0.05, map.y + map.height * 0.13)
  await page.mouse.down()
  await page.mouse.move(map.x + map.width * 0.45, map.y + map.height * 0.82, {
    steps: 12,
  })
  await page.mouse.up()
  await ready()
  const area = await current()
  assert.equal(await el('count').innerText(), '1')
  assert.equal(await el('scope').textContent(), 'Drawn area')
  async function preview() {
    await el('export').click()
    await page.waitForSelector('dialog[open] #download:enabled')
    assert.equal(await el('exportStats').inputValue(), 'region')
    const result = await el('preview').evaluate((c) => c.toDataURL().length)
    await el('preview').evaluate((c) => {
      const ctx = c.getContext('2d')
      const original = ctx.fillText.bind(ctx)
      const labels = []
      ctx.fillText = (str, ...args) => {
        labels.push(String(str))
        c.dataset.labels = JSON.stringify(labels)
        original(str, ...args)
      }
    })
    await el('exportStats').selectOption('global')
    await page.waitForSelector('#download:enabled')
    const labels = JSON.parse(await el('preview').getAttribute('data-labels'))
    for (const label of ['TOTAL DISTANCE', '6.2 mi', '1h 30m', '3'])
      assert.ok(labels.includes(label), label)
    assert.equal(await current(), area)
    await el('exportStats').selectOption('region')
    await page.waitForSelector('#download:enabled')
    assert.equal(
      await el('preview').evaluate((c) => c.toDataURL().length),
      result,
    )
    await el('close').click()
    return result
  }
  await switchFrequency('activity')
  assert.equal(await el('scope').textContent(), 'Drawn area')
  await preview()
  assert.ok(
    JSON.parse(await el('preview').getAttribute('data-labels')).includes(
      'Activity frequency',
    ),
  )
  await switchFrequency('traversal')
  const before = await preview()
  await drag(-200)
  assert.equal(await current(), area)
  assert.equal(await preview(), before)
  assert.equal(await el('globalStats').innerText(), total)
  await walking.check()
  await ready()
  assert.match(await el('globalStats').innerText(), /4 activities/)
  assert.equal(await current(), area)
  await walking.uncheck()
  await ready()
  await el('clear').click()
  await ready()
  await el('reset').click()
  await ready()
  assert.equal(await el('count').innerText(), '2')
  // Download and re-import every supported example without external requests.
  for (const [i, count] of [1, 2, 2, 4, 2].entries()) {
    await el('formatsLink').click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#examples button').nth(i).click(),
    ])
    await page.getByRole('button', { name: 'Close formats' }).click()
    const name = download.suggestedFilename()
    const { readFile } = await import('node:fs/promises')
    await el('file').setInputFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: await readFile(await download.path()),
    })
    await page.waitForFunction(
      (name) => document.querySelector('#source').textContent === name,
      name,
    )
    await ready()
    assert.equal(await el('count').innerText(), String(count))
  }
  assert.match(
    await el('summary').innerText(),
    /GPX \+ CSV.*3 imported.*2 mapped.*1 without routes/,
  )
  assert.match(
    await el('globalStats').innerText(),
    /6.52 mi .*52m 30s .*3 activities/,
  )
  await el('export').click()
  await page.waitForSelector('dialog[open] #download:enabled')
  await el('exportStats').selectOption('global')
  await page.waitForSelector('#download:enabled')
  await el('close').click()
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log(
    'All five formats, both frequency modes, three renderers, multi-city views, global totals, rectangle precedence and PNG checks passed offline.',
  )
} finally {
  await browser.close()
}
