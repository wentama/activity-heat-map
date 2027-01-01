import JSZip from 'jszip'

const examples = [
  ['Single GPX', 'One activity, with one or more segments.', 'one-run.gpx'],
  [
    'Combined GPX',
    'Separate tracks with activity IDs or dated names.',
    'multiple-runs.gpx',
  ],
  [
    'ZIP of individual GPX files',
    'One GPX per activity, including nested folders.',
    'individual.zip',
  ],
  ['ZIP of combined GPX files', 'Multiple tracks per file.', 'combined.zip'],
  [
    'ZIP with GPX and CSV',
    'Routes with recorded totals and an indoor run.',
    'with-stats.zip',
  ],
]

export async function example(index) {
  const gpx = (...ids) =>
    '<gpx version="1.1" creator="Activity Heat Map" xmlns="http://www.topografix.com/GPX/1/1">' +
    ids
      .map((i) => {
        const points =
          i === 3
            ? ''
            : '<trkseg><trkpt lat="34.05" lon="-118.25"/><trkpt lat="34.06" lon="-118.24"/><trkpt lat="34.0' +
              (4 + i) +
              '" lon="-118.23"/></trkseg>'
        return (
          '<trk><name>2025-01-0' +
          i +
          ' Example run</name><src>' +
          i +
          '</src><type>running</type>' +
          points +
          '</trk>'
        )
      })
      .join('') +
    '</gpx>'
  const name = examples[index][2]
  if (index < 2)
    return new File([index === 0 ? gpx(1) : gpx(1, 2)], name, {
      type: 'application/gpx+xml',
    })
  const zip = new JSZip()
  if (index === 2) zip.file('runs/one.gpx', gpx(1)).file('runs/two.gpx', gpx(2))
  if (index === 3)
    zip.file('first.gpx', gpx(1, 2)).file('second.gpx', gpx(4, 5))
  if (index === 4)
    zip
      .file('activities.gpx', gpx(1, 2, 3))
      .file(
        'summary.csv',
        [
          'activity_id,distance_meters,start_datetime,sport_type,moving_time_seconds,has_route',
          '1,3000,2025-01-01T08:00:00,Run,900,yes',
          '2,2500,2025-01-02T09:00:00,Run,750,yes',
          '3,5000,2025-01-03T10:00:00,VirtualRun,1500,no',
        ].join('\r\n'),
      )
  return new File([await zip.generateAsync({ type: 'uint8array' })], name, {
    type: 'application/zip',
  })
}

export function setupFormats() {
  const dialog = document.getElementById('formats')
  document.getElementById('formatsLink').onclick = () => dialog.showModal()
  examples.forEach(([label, detail, name], index) => {
    const row = document.createElement('div'),
      description = document.createElement('div')
    const small = document.createElement('small'),
      button = document.createElement('button')
    small.textContent = detail
    description.append(label, small)
    button.textContent = '↓ ' + name.split('.').pop().toUpperCase()
    button.setAttribute('aria-label', 'Download ' + label)
    button.onclick = async () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await example(index))
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    }
    row.append(description, button)
    dialog.querySelector('#examples').append(row)
  })
}
