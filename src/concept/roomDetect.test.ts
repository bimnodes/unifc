import assert from 'node:assert/strict'
import test from 'node:test'
import { detectRoom, findRoom, pointInPolygon, polygonArea, rasterize } from './roomDetect.ts'

// A rectangle of walls as segments x1,y1,x2,y2 (a door gap leaves a piece of the left wall out)
const box = (x0: number, y0: number, x1: number, y1: number, gap?: [number, number]): number[] => {
  const out = [x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1]
  if (gap) out.push(x0, y1, x0, gap[1], x0, gap[0], x0, y0)
  else out.push(x0, y1, x0, y0)
  return out
}

test('a closed room: the outline is the inside of its walls', () => {
  const raster = rasterize(new Float32Array([...box(2, 2, 12, 8), 0, 0, 20, 0, 20, 0, 20, 12, 20, 12, 0, 12, 0, 12, 0, 0]), 1)!
  const result = detectRoom(raster, { x: 7, y: 5 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 60) < 2.5, `area ${polygonArea(result.outline)}`)
  assert.ok(pointInPolygon({ x: 7, y: 5 }, result.outline))
  assert.ok(!pointInPolygon({ x: 14, y: 5 }, result.outline))
  assert.equal(result.outline.length, 4)
})

test('a door opening is closed with a bigger gap', () => {
  const raster = rasterize(new Float32Array([...box(2, 2, 12, 8, [4, 4.9]), 0, 0, 20, 0, 20, 0, 20, 12, 20, 12, 0, 12, 0, 12, 0, 0]), 1)!
  const result = detectRoom(raster, { x: 7, y: 5 })
  assert.equal(result.ok, true)
  if (result.ok) assert.ok(result.gap >= 0.6)
})

test('a click outside every room is open', () => {
  const raster = rasterize(new Float32Array(box(2, 2, 12, 8)), 1)!
  const result = detectRoom(raster, { x: 7, y: 5 })
  assert.equal(result.ok, true)
  const outside = detectRoom(rasterize(new Float32Array([...box(2, 2, 12, 8), 0, 0, 20, 0]), 1)!, { x: 16, y: 6 })
  assert.equal(outside.ok, false)
})

test('an L shaped room keeps its corners', () => {
  const l = [2, 2, 12, 2, 12, 2, 12, 5, 12, 5, 6, 5, 6, 5, 6, 9, 6, 9, 2, 9, 2, 9, 2, 2]
  const result = detectRoom(rasterize(new Float32Array([...l, 0, 0, 14, 0, 14, 0, 14, 11, 14, 11, 0, 11, 0, 11, 0, 0]), 1)!, { x: 4, y: 4 })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.outline.length, 6)
    assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - (10 * 3 + 4 * 4)) < 3)
  }
})

// A plan as a CAD draws it: walls 0.2 m thick (two lines), a door of 0.9 m in the middle wall, the rooms' inner faces at exact numbers
const walls = (): number[] => {
  const out: number[] = []
  const rect = (x0: number, y0: number, x1: number, y1: number) => out.push(x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0)
  rect(0, 0, 14.2, 9.2)
  rect(0.2, 0.2, 14, 9)
  // Middle wall x 6.9 .. 7.1 with a door from y 3.5 to 4.4 (the wall's lines are cut there)
  out.push(6.9, 0.2, 6.9, 3.5, 6.9, 4.4, 6.9, 9, 7.1, 0.2, 7.1, 3.5, 7.1, 4.4, 7.1, 9, 6.9, 3.5, 7.1, 3.5, 6.9, 4.4, 7.1, 4.4)
  return out
}

test('the outline lies on the faces of the walls, to the millimetre', () => {
  const raster = rasterize(new Float32Array(walls()), 1)!
  const result = findRoom(raster, { x: 3, y: 4 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const want = [{ x: 0.2, y: 0.2 }, { x: 6.9, y: 0.2 }, { x: 6.9, y: 9 }, { x: 0.2, y: 9 }]
  assert.equal(result.outline.length, 4, JSON.stringify(result.outline))
  for (const corner of want) assert.ok(result.outline.some(p => Math.hypot(p.x - corner.x, p.y - corner.y) < 0.004), `no corner near ${JSON.stringify(corner)}: ${JSON.stringify(result.outline)}`)
})

test('the room on the other side of the door is as exact', () => {
  const result = findRoom(rasterize(new Float32Array(walls()), 1)!, { x: 10, y: 4 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  for (const corner of [{ x: 7.1, y: 0.2 }, { x: 14, y: 0.2 }, { x: 14, y: 9 }, { x: 7.1, y: 9 }]) assert.ok(result.outline.some(p => Math.hypot(p.x - corner.x, p.y - corner.y) < 0.004), JSON.stringify(result.outline))
})

test('a shaft that stands on a wall does not cut a notch out of the room', () => {
  // The room of the walls above, with a closed box 0.5 m wide and 1.8 m deep hanging from its top wall
  const withShaft = [...walls(), 2.5, 9, 2.5, 7.2, 2.5, 7.2, 3, 7.2, 3, 7.2, 3, 9]
  const result = findRoom(rasterize(new Float32Array(withShaft), 1)!, { x: 4.5, y: 4 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  // The whole room: 6.7 x 8.8
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 6.7 * 8.8) < 0.15, `area ${polygonArea(result.outline)}`)
  assert.equal(result.outline.length, 4, JSON.stringify(result.outline))
  assert.ok(pointInPolygon({ x: 2.75, y: 8 }, result.outline))
})

test('a column in the middle of the room is not a notch and the corners stay square', () => {
  const withColumn = [...walls(), 3, 4, 3.4, 4, 3.4, 4, 3.4, 4.4, 3.4, 4.4, 3, 4.4, 3, 4.4, 3, 4]
  const result = findRoom(rasterize(new Float32Array(withColumn), 1)!, { x: 1.5, y: 2 })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.outline.length, 4)
})

const axisAligned = (outline: readonly { x: number; y: number }[]) => outline.every((p, i) => { const q = outline[(i + 1) % outline.length]; return Math.abs(p.x - q.x) < 0.003 || Math.abs(p.y - q.y) < 0.003 })

test('a rectilinear room has only straight, axis-parallel edges: a notch is never cut across with a slant', () => {
  // A box 1.2 m wide that stands 0.6 m into the room from its right wall: too wide to be a shaft, so it stays a notch
  const room = [...walls(), 6.3, 3, 6.9, 3, 6.3, 3, 6.3, 4.2, 6.3, 4.2, 6.9, 4.2]
  const result = findRoom(rasterize(new Float32Array(room), 1)!, { x: 3, y: 6 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(axisAligned(result.outline), JSON.stringify(result.outline))
})

test('a small box on the wall at the corner of the room does not slant the wall', () => {
  // 0.5 m box on the right wall, 2 m above the corner (as a pilaster drawn as a closed box)
  const room = [...walls(), 6.4, 2.2, 6.9, 2.2, 6.9, 2.7, 6.4, 2.7, 6.4, 2.2, 6.4, 2.7]
  const result = findRoom(rasterize(new Float32Array(room), 1)!, { x: 3, y: 6 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(axisAligned(result.outline), JSON.stringify(result.outline))
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 6.7 * 8.8) < 0.2, `area ${polygonArea(result.outline)}`)
})

test('an opening wider than a door does not split a space in two', () => {
  // Two halves of one space joined by an opening 1.5 m wide in a wall: the click in one finds both
  const out: number[] = []
  const rect = (x0: number, y0: number, x1: number, y1: number) => out.push(x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0)
  rect(0, 0, 10, 4)
  rect(0, 4, 10, 8)
  // Cut the dividing wall y = 4 with a 1.5 m opening: remove it by drawing the two halves of it again only on each side
  const walls2 = [0, 0, 10, 0, 10, 0, 10, 8, 10, 8, 0, 8, 0, 8, 0, 0, 0, 4, 3, 4, 4.5, 4, 10, 4]
  const result = findRoom(rasterize(new Float32Array(walls2), 1)!, { x: 5, y: 2 })
  assert.equal(result.ok, true)
  if (result.ok) assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 80) < 3, `area ${polygonArea(result.outline)}`)
  void out
})

// ---- The cases of the second round: a shaft with an X, a jog in a wall, a niche ----

const rectSegs = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0]

test('a big shaft drawn with an X, standing on a wall, is part of the room', () => {
  // The room of the walls above (0.2 .. 6.9 by 0.2 .. 9) and a shaft of 3.2 x 3 m on its top wall, 0.1 m from it, with its two diagonals
  const shaft = [...rectSegs(1.5, 5.9, 4.7, 8.9), 1.5, 5.9, 4.7, 8.9, 1.5, 8.9, 4.7, 5.9]
  const result = findRoom(rasterize(new Float32Array([...walls(), ...shaft]), 1)!, { x: 1, y: 3 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.outline.length, 4, JSON.stringify(result.outline))
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 6.7 * 8.8) < 0.2, `area ${polygonArea(result.outline)}`)
})

test('a jog of 0.2 m where a wall gets thicker is straightened', () => {
  // The room's bottom wall: its inner face is at y 0.2 on the left half and at y 0.4 on the right half
  const room: number[] = [0, 0, 14, 0, 0, 9, 14, 9, 0, 0, 0, 9, 14, 0, 14, 9, 0.2, 0.2, 5, 0.2, 5, 0.2, 5, 0.4, 5, 0.4, 6.9, 0.4, 0.2, 0.2, 0.2, 9, 6.9, 0.4, 6.9, 9, 0.2, 9, 6.9, 9]
  const result = findRoom(rasterize(new Float32Array(room), 1)!, { x: 3, y: 5 })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.outline.length, 4, JSON.stringify(result.outline))
})

test('a niche 0.4 m deep in a wall is levelled with the wall', () => {
  const niche = [...rectSegs(0, 0, 14.2, 9.2), ...rectSegs(0.2, 0.2, 6.9, 9).slice(0, 0)]
  // Left room: walls of the plan above without the middle wall's door, plus a recess 1.6 m wide and 0.4 m deep in the right wall (x 6.9 .. 7.3)
  const room = [0.2, 0.2, 6.9, 0.2, 0.2, 9, 6.9, 9, 0.2, 0.2, 0.2, 9, 6.9, 0.2, 6.9, 3, 6.9, 3, 7.3, 3, 7.3, 3, 7.3, 4.6, 7.3, 4.6, 6.9, 4.6, 6.9, 4.6, 6.9, 9, ...niche.slice(0, 0)]
  const result = findRoom(rasterize(new Float32Array([...room, 0, 0, 14, 0, 14, 0, 14, 11, 14, 11, 0, 11, 0, 11, 0, 0]), 1)!, { x: 3, y: 5 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.outline.length, 4, JSON.stringify(result.outline))
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 6.7 * 8.8) < 0.2, `area ${polygonArea(result.outline)}`)
})

test('a shaft that takes up half of the room, with a niche in the wall, still gives the whole room', () => {
  const out: number[] = [...rectSegs(0, 0, 6.4, 5.4), ...rectSegs(0.2, 0.2, 6.2, 5.2), ...rectSegs(1.8, 1.95, 5, 5.15), 1.8, 1.95, 5, 5.15, 1.8, 5.15, 5, 1.95, 6.2, 0.8, 6.6, 0.8, 6.6, 0.8, 6.6, 2.4, 6.6, 2.4, 6.2, 2.4]
  const result = findRoom(rasterize(new Float32Array(out), 1)!, { x: 3, y: 1 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.outline.length, 4, JSON.stringify(result.outline))
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 6 * 5) < 0.1, `area ${polygonArea(result.outline)}`)
})

test('a click between the two lines of a wall is not a room', () => {
  const result = findRoom(rasterize(new Float32Array([...rectSegs(0, 0, 6.4, 5.4), ...rectSegs(0.2, 0.2, 6.2, 5.2)]), 1)!, { x: 0.1, y: 2.7 })
  assert.equal(result.ok, false)
})

// ---- A strip behind the wall is part of the room ----

test('a narrow strip behind a double line is part of the room: the outline reaches the outer line', () => {
  // The room's right edge is a wall of 2 lines (x 6.9 and 7.1) and then a strip 0.4 m wide closed by a third line (x 7.5); the lines run over the room's top and bottom
  const plan = [0, 0, 7.5, 0, 0, 9, 7.5, 9, 0, 0, 0, 9, 6.9, -1, 6.9, 10, 7.1, -1, 7.1, 10, 7.5, -1, 7.5, 10]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 3, y: 4 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const xs = result.outline.map(p => p.x)
  assert.ok(Math.abs(Math.max(...xs) - 7.5) < 0.01, JSON.stringify(result.outline))
  assert.equal(result.outline.length, 4)
})

test('a plain double wall is not taken for a strip', () => {
  const plan = [0, 0, 7.1, 0, 0, 9, 7.1, 9, 0, 0, 0, 9, 6.9, -1, 6.9, 10, 7.1, -1, 7.1, 10]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 3, y: 4 })
  assert.equal(result.ok, true)
  if (result.ok) assert.ok(Math.abs(Math.max(...result.outline.map(p => p.x)) - 6.9) < 0.01, JSON.stringify(result.outline))
})
