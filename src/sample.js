import { distance } from './distance.js'
import { types } from './import.js'

// A fictional network on the Westside of Los Angeles. Grid coordinates
// follow the shore southwards and then move inland in roughly 450 m steps.
const coast = [
  [-118.517, 34.032],
  [-118.512, 34.029],
  [-118.508, 34.025],
  [-118.504, 34.021],
  [-118.501, 34.017],
  [-118.497, 34.013],
  [-118.493, 34.009],
  [-118.489, 34.005],
  [-118.486, 34.001],
  [-118.483, 33.997],
  [-118.48, 33.993],
  [-118.477, 33.989],
  [-118.473, 33.985],
  [-118.47, 33.981],
]
function point([block, inland]) {
  const [lon, lat] = coast[block]
  return [lon + inland * 0.00394, lat + inland * 0.00247]
}
const shore = (from, to) =>
  coast.slice(from, to + 1).map((_, i) => [from + i, 0])
const thereAndBack = (path) => path.concat(path.slice(0, -1).reverse())
function loop(path, laps = 1) {
  return [
    path[0],
    ...Array(laps)
      .fill([...path.slice(1), path[0]])
      .flat(),
  ]
}
const circuits = [
  loop([...shore(4, 7), [7, 2], [4, 2]], 2),
  thereAndBack(shore(3, 9)),
  loop([
    [4, 2],
    [4, 6],
    [2, 6],
    [2, 9],
    [6, 9],
    [6, 2],
  ]),
  loop([...shore(6, 11), [11, 2], [9, 2], [9, 4], [6, 4]]),
  thereAndBack([
    [5, 0],
    [5, 2],
    [5, 5],
    [5, 8],
    [5, 11],
  ]),
  loop(
    [
      [8, 2],
      [8, 5],
      [10, 5],
      [10, 2],
    ],
    2,
  ),
  loop([...shore(2, 6), [6, 2], [4, 2], [4, 6], [2, 6]]),
  thereAndBack(shore(0, 7)),
  loop([
    [6, 2],
    [6, 6],
    [8, 6],
    [8, 8],
    [9, 9],
    [10, 9],
    [11, 8],
    [11, 6],
    [10, 5],
    [8, 5],
    [8, 2],
  ]),
  loop([...shore(5, 8), [8, 2], [5, 2]]),
  loop([
    [1, 3],
    [1, 7],
    [2, 9],
    [3, 10],
    [5, 11],
    [7, 10],
    [7, 7],
    [4, 7],
    [4, 3],
  ]),
  thereAndBack(shore(6, 13)),
  loop(
    [
      [3, 2],
      [3, 4],
      [5, 4],
      [5, 2],
    ],
    3,
  ),
  loop([...shore(3, 8), [8, 5], [7, 5], [7, 7], [5, 7], [5, 5], [3, 5]]),
  thereAndBack([
    [6, 0],
    [6, 2],
    [6, 6],
    [6, 9],
    [7, 10],
  ]),
  loop([...shore(8, 12), [12, 2], [11, 3], [10, 3], [10, 2], [8, 2]]),
  loop([
    [2, 2],
    [2, 6],
    [4, 6],
    [4, 4],
    [5, 4],
    [5, 2],
  ]),
  loop([...shore(1, 5), [5, 2], [3, 2], [3, 4], [1, 4]]),
]

// Fixed seed makes the demo reproducible across reloads and downloads.
function randomSource() {
  let seed = 48157
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
function simulate(route, start, speed, random) {
  const points = [[...route[0], start]]
  let seconds = 0
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i]
    const meters = distance(a, b)
    const count = Math.max(1, Math.round(meters / (speed * 2.5)))
    for (let j = 1; j <= count; j++) {
      const f = j / count
      const paceFactor =
        1 + 0.12 * Math.sin(seconds / 87) + 0.06 * (random() - 0.5)
      seconds += meters / (count * speed * paceFactor)
      points.push([
        a[0] + (b[0] - a[0]) * f,
        a[1] + (b[1] - a[1]) * f,
        start + Math.round(seconds * 1000),
      ])
    }
  }
  return points
}
export function sample() {
  const random = randomSource()
  return Array.from({ length: 53 }, (_, i) => {
    const kind = i % 3
    const route = circuits[Math.floor(i / 3)]
    const blocks =
      kind === 1
        ? thereAndBack(route.slice(0, 3))
        : kind === 2
          ? loop(route.slice(0, -1), 2)
          : route
    const speed = [
      2.35 + random() * 1.55,
      1.2 + random() * 0.5,
      5 + random() * 3,
    ][kind]
    const day = 1 + i * 6 + (i === 0 ? 0 : Math.floor(random() * 5))
    const start = Date.UTC(
      2025,
      0,
      day,
      14 + Math.floor(random() * 9),
      Math.floor(random() * 60),
    )
    return {
      type: types[kind],
      segments: [simulate(blocks.map(point), start, speed, random)],
    }
  })
}
