import test from 'node:test'
import assert from 'node:assert/strict'
import { buildGrid, screenGrid } from '../src/grids.js'
import { prepare } from '../src/engine.js'
test('tiled grid counts correctly across negative coordinates and tile seams', () => {
  const data = {
    edges: [0, -4, 0, 8, 0, 1, 8, 0, -4, 0, 0, 639, 0, 641, 0],
    scale: 1,
  }
  const frame = { left: -5, top: 0, width: 130, height: 1, res: 5 }
  {
    const grid = buildGrid(data)
    assert.equal(grid.occupied, 5)
    assert.equal(grid.tiles, 3)
    const { counts } = screenGrid(grid, frame)
    assert.deepEqual([...counts].filter(Boolean), [2, 2, 1, 1, 1])
  }
})
test('distant routes retain local detail at city zoom', () => {
  const routes = [0, 42].map((x) => ({
    segments: [
      [
        [x, 0],
        [x + 0.01, 0],
      ],
    ],
  }))
  const route = prepare(routes)
  {
    const grid = buildGrid(route)
    assert.equal(grid.cell, 5)
    assert.ok(grid.occupied > 440)
    assert.ok(
      screenGrid(grid, {
        left: 0,
        top: 0,
        width: 1200,
        height: 6,
        res: 1,
      }).counts.filter(Boolean).length > 5500,
    )
  }
})
import { density } from '../src/compare.js'
test('KDE conserves length and tolerates denser GPS sampling', () => {
  const frame = { left: 0, top: 0, res: 1, width: 100, height: 100 }
  const a = density([0, 20, -50, 80, -50], frame, 4)
  const b = density([0, 20, -50, 30, -50, 1, 30, -50, 80, -50], frame, 4)
  assert.deepEqual(a, b)
  assert.ok(Math.abs(a.reduce((s, v) => s + v, 0) - 60) < 0.01)
  assert.ok(a[5050] > a[5450] && a[5450] > 0)
})
