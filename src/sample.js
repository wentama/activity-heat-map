import { types } from './import.js'

// Fictional Los Angeles paths. Each waypoint encodes thousandths of a
// degree west of 118° W and north of 34° N, respectively.
const path = (s) =>
  s
    .split(' ')
    .map((p) => [
      -118 - Number(p.slice(0, 3)) / 1000,
      34 + Number(p.slice(3)) / 1000,
    ])
const silverLake = path(
  '264089 265091 267093 268096 267099 265101 263103 260103 258101 257099 258097 259094 261092 262090 264089',
)
const echoPark = path(
  '261073 260074 259076 258078 259079 261078 262076 263074 262073 261073',
)
const sunset = path(
  '239057 243060 246064 249067 253070 257073 261075 265077 269079 273081 277084 281087 285091 289095 294098 300098 309098 318098 326098 337098',
)
const river = path(
  '234063 230066 226070 224074 223078 224082 226086 229089 233092 238095 242098 245102 248105 253108 259110 265111 270113 275116 278120 280125 281130 283135 287139 293142 300144',
)
const griffith = path(
  '294104 295108 297111 299112 301114 302117 300119 296120 293119 290118 287119 285116 288113 290110 291106 294104',
)
const downtown = path(
  '239057 242055 246051 251047 256043 261039 265036 268039 264043 260046 256050 251054 248057 245059 243060 239057',
)
const bellevue = path(
  '261073 265071 269071 274072 279073 285073 291073 300073 309073 318073',
)
const losFeliz = path(
  '294104 291104 288104 284104 281105 278106 275107 271106 268105 265101',
)
const stadium = path(
  '249067 248072 245076 242079 239081 236080 233078 231075 230071 232068 234063 239057 243060 246064 249067',
)
const outAndBack = (points) => points.concat(points.slice(0, -1).reverse())
const laps = (points, n) => [
  points[0],
  ...Array(n).fill(points.slice(1)).flat(),
]

const routes = [
  laps(silverLake, 3),
  outAndBack(sunset.slice(0, 13)),
  laps(echoPark, 6),
  river,
  griffith,
  downtown,
  [
    ...silverLake,
    ...path('266086 269083'),
    ...sunset.slice(8, 15),
    ...losFeliz,
    ...silverLake.slice(6),
  ],
  outAndBack(bellevue),
  stadium,
  [
    ...echoPark,
    ...path('261075 263078 264083'),
    ...silverLake,
    ...path('264083 263078 261075 261073'),
  ],
  [
    ...sunset.slice(12),
    ...path('337102 337106 326106 318106 309106 309104 300104'),
    ...griffith,
  ],
  outAndBack(river.slice(8, 19)),
  [...downtown, ...stadium.slice(-4), ...sunset.slice(4, 7), ...echoPark],
  [
    ...bellevue.slice(0, 7),
    ...path('291080 291087 291094'),
    ...sunset.slice(6, 15).reverse(),
    ...echoPark,
  ],
  [
    ...losFeliz,
    ...silverLake.slice(6),
    ...path('268089 273091 277094 281098 284104'),
    ...losFeliz.slice(0, 3).reverse(),
  ],
  [...river.slice(0, 16), ...path('265107'), ...silverLake.slice(5)],
  outAndBack(sunset.slice(6, 16)),
  [...stadium, ...sunset.slice(4, 7), ...echoPark, ...bellevue.slice(1, 5)],
]

export function sample() {
  return Array.from({ length: 53 }, (_, i) => {
    const kind = i % types.length
    const route = routes[Math.floor(i / types.length)]
    const points =
      kind === 1
        ? route.slice(0, Math.ceil(route.length / 2))
        : kind === 2
          ? outAndBack(route)
          : route
    let time = Date.UTC(2025, 0, 1 + i * 4, 7 + (i % 10))
    const segment = points.map(([lon, lat], j) => {
      if (j) {
        const [x, y] = points[j - 1]
        const meters = Math.hypot((lon - x) * 92300, (lat - y) * 111000)
        time += Math.round((meters / [3, 1.5, 6][kind]) * 1000)
      }
      return [lon, lat, time]
    })
    return { type: types[kind], segments: [segment] }
  })
}
