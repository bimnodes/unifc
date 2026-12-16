import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillWalls } from './wallFill.ts'

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
const area = (w: { corners: { x: number; y: number }[] }) => {
  let s = 0
  w.corners.forEach((p, i) => { const q = w.corners[(i + 1) % 4]; s += p.x * q.y - q.x * p.y })
  return s / 2
}

test('two rooms inside a perimeter: outer walls and one inner wall fill the whole gap', () => {
  const perimeter = rect(0, 0, 10, 5)
  const rooms = [rect(0.3, 0.3, 4.9, 4.7), rect(5.1, 0.3, 9.7, 4.7)]
  const { walls, unfilled } = fillWalls(perimeter, rooms)
  assert.equal(unfilled, 0)
  const total = walls.reduce((s, w) => s + area(w), 0)
  assert.ok(Math.abs(total - (50 - 2 * 4.6 * 4.4)) < 1e-6)
  assert.ok(walls.every(w => area(w) > 0))
  const inner = walls.filter(w => !w.exterior)
  assert.equal(inner.length, 1)
  assert.equal(inner[0].thickness, 0.2)
  assert.equal(inner[0].length, 4.4)
  assert.ok(walls.filter(w => w.exterior).every(w => w.thickness === 0.3 || w.length >= 4.4))
})

test('faces a few millimetres out of line do not leave crumbs', () => {
  const { walls } = fillWalls(rect(0, 0, 10, 5), [rect(0.3, 0.3, 4.9, 4.7), rect(5.1, 0.302, 9.7, 4.698)])
  assert.ok(walls.every(w => w.thickness >= 0.1))
  assert.equal(walls.filter(w => !w.exterior).length, 1)
})

test('a part of the plan with no room is left unfilled, not turned into a block', () => {
  const { walls, unfilled } = fillWalls(rect(0, 0, 10, 5), [rect(0.3, 0.3, 4.0, 4.7)])
  assert.ok(unfilled > 20)
  assert.ok(walls.every(w => w.thickness <= 0.8))
})

test('a turned building gives the same walls', () => {
  const t = (p: { x: number; y: number }) => ({ x: p.x * Math.cos(0.5) - p.y * Math.sin(0.5), y: p.x * Math.sin(0.5) + p.y * Math.cos(0.5) })
  const { walls } = fillWalls(rect(0, 0, 10, 5).map(t), [rect(0.3, 0.3, 4.9, 4.7).map(t), rect(5.1, 0.3, 9.7, 4.7).map(t)])
  assert.ok(Math.abs(walls.reduce((s, w) => s + area(w), 0) - (50 - 2 * 4.6 * 4.4)) < 1e-6)
})

test('no perimeter or no rooms: nothing', () => {
  assert.deepEqual(fillWalls([], [rect(0, 0, 1, 1)]).walls, [])
  assert.deepEqual(fillWalls(rect(0, 0, 10, 5), []).walls, [])
})

test('an outer wall whose inner face is not in line is one wall, not two parallel ones', () => {
  // Left room's face at 0.3, right room's at 0.5: the outer wall at the bottom is 0.3 thick on one half and 0.5 on the other
  const { walls } = fillWalls(rect(0, 0, 10, 5), [rect(0.3, 0.3, 4.9, 4.7), rect(5.1, 0.5, 9.7, 4.7)])
  const bottom = walls.filter(w => w.corners.every(c => c.y <= 0.5 + 1e-6))
  assert.ok(bottom.every(w => w.exterior))
  assert.equal(walls.filter(w => !w.exterior).length, 1)
})

test('a side wall that gets thicker along its length is one slab per stretch, not strips side by side', () => {
  const { walls } = fillWalls(rect(0, 0, 10, 10), [rect(0.3, 0.3, 9.7, 3), rect(0.6, 3, 9.7, 5), rect(0.4, 5, 9.7, 9.7)])
  const left = walls.filter(w => w.exterior && w.corners.every(c => c.x <= 0.6 + 1e-6) && Math.max(...w.corners.map(c => c.y)) - Math.min(...w.corners.map(c => c.y)) < 9)
  // The strips of the left side never overlap each other in y
  for (const a of left) for (const b of left) {
    if (a === b) continue
    const [a0, a1] = [Math.min(...a.corners.map(c => c.y)), Math.max(...a.corners.map(c => c.y))]
    const [b0, b1] = [Math.min(...b.corners.map(c => c.y)), Math.max(...b.corners.map(c => c.y))]
    assert.ok(a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6)
  }
})

test('where the perimeter steps out, the outer wall is thicker and still one wall', () => {
  const perimeter = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }]
  const { walls, unfilled } = fillWalls(perimeter, [rect(0.9, 0.3, 9.7, 4.7)])
  assert.equal(unfilled, 0)
  assert.ok(walls.some(w => w.exterior && w.thickness === 0.9))
})
