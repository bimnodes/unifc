import assert from 'node:assert/strict'
import test from 'node:test'
import { detectRoom, dropDoorSwings, dropPipes, findPerimeter, findRoom, mergeOutlines, pointInPolygon, polygonArea, rasterize } from './roomDetect.ts'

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

test('a strip divided into cells by cross lines is not a wall: the clean strip behind it is not absorbed', () => {
  // The room ends at x 6.9. Behind it a column of closed cells 0.32 m wide (lines at 6.9 and 7.22, cross lines at y 3 and 6), then a clean strip up to 7.5
  const plan = [0, 0, 7.5, 0, 0, 9, 7.5, 9, 0, 0, 0, 9, 6.9, -1, 6.9, 10, 7.22, -1, 7.22, 10, 7.5, -1, 7.5, 10, 6.9, 3, 7.22, 3, 6.9, 6, 7.22, 6]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 3, y: 4 })
  assert.equal(result.ok, true)
  if (result.ok) assert.ok(Math.abs(Math.max(...result.outline.map(p => p.x)) - 6.9) < 0.01, JSON.stringify(result.outline))
})

// ---- Pipes laid over the plan ----

test('a pipe (two thin lines) that runs along two walls and goes through them is not the edge of the room', () => {
  // Room 0..8 x 0..6 with single-line walls. A pipe in an L, 0.1 m inside the left and bottom walls: it comes in through the left wall (y 4.5), runs down and along, and leaves through the bottom wall at x 5
  const room = [0, 0, 8, 0, 8, 0, 8, 6, 8, 6, 0, 6, 0, 6, 0, 0]
  const pipe = [
    -1, 4.5, 0.1, 4.5, -1, 4.55, 0.15, 4.55,
    0.1, 4.5, 0.1, 0.1, 0.15, 4.55, 0.15, 0.15,
    0.1, 0.1, 5, 0.1, 0.15, 0.15, 5.05, 0.15,
    5, 0.1, 5, -1, 5.05, 0.15, 5.05, -1
  ]
  const result = findRoom(rasterize(new Float32Array([...room, ...pipe]), 1)!, { x: 3, y: 3 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const xs = result.outline.map(p => p.x)
  const ys = result.outline.map(p => p.y)
  assert.ok(Math.abs(Math.min(...xs)) < 0.02 && Math.abs(Math.min(...ys)) < 0.02, JSON.stringify(result.outline))
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 48) < 0.3, `area ${polygonArea(result.outline)}`)
})

test('a thin partition whose lines end at the walls still divides two rooms', () => {
  const plan = [0, 0, 8, 0, 8, 0, 8, 6, 8, 6, 0, 6, 0, 6, 0, 0, 4, 0, 4, 6, 4.08, 0, 4.08, 6]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 2, y: 3 })
  assert.equal(result.ok, true)
  if (result.ok) assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 24) < 0.5, `area ${polygonArea(result.outline)}`)
})

test('dropPipes keeps the plan as it is when there is no pipe', () => {
  const plan = new Float32Array([0, 0, 8, 0, 8, 0, 8, 6, 8, 6, 0, 6, 0, 6, 0, 0])
  assert.equal(dropPipes(plan, 1, { minX: -1, minY: -1, maxX: 9, maxY: 7 }), plan)
})

test('a lift shaft: the pipe lines that run along under its wall do not widen the room', () => {
  // The shaft 2.12 x 1.75 m (x 0..2.12, y 0..1.75), its wall on the left 0.42 m thick and below 0.21 m (outer face at y -0.21), then two lines of pipes: one 0.02 m under the face and another 0.16 m further down
  const plan = [
    ...rectSegs(0, 0, 2.12, 1.75),
    -0.42, 1.8, -0.42, -0.21, -0.42, -0.21, 2.4, -0.21,
    -0.55, 1.7, -0.55, -0.233, -0.55, -0.233, 2.8, -0.233,
    -0.6, 1.7, -0.6, -0.396, -0.6, -0.396, 2.8, -0.396,
    2.4, 1.8, 2.4, -0.21
  ]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 1, y: 1 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(Math.abs(Math.min(...result.outline.map(p => p.y))) < 0.01, JSON.stringify(result.outline))
})

test('a lift shaft: a pair of pipe lines 0.055 m apart, further out than the wall, does not widen the room either', () => {
  // The wall below is 0.22 m thick (outer face at y -0.22); then a pipe drawn with two lines, 0.125 m and 0.18 m under the face
  const plan = [
    ...rectSegs(0, 0, 2.1, 1.75),
    -0.45, 1.8, -0.45, -0.22, -0.45, -0.22, 2.5, -0.22,
    -0.6, 1.7, -0.6, -0.345, -0.6, -0.345, 2.8, -0.345,
    -0.66, 1.7, -0.66, -0.4, -0.66, -0.4, 2.8, -0.4,
    2.5, 1.8, 2.5, -0.22
  ]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 1, y: 1 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(Math.abs(Math.min(...result.outline.map(p => p.y))) < 0.01, JSON.stringify(result.outline))
})

test('dropPipes: the face of a wall next to a pipe is not the pipe\'s second line', () => {
  // A line across the plan, a pipe of two lines 0.05 m apart that goes through it, and a wall 0.08 m from the pipe (shorter, so not its pair)
  const plan = new Float32Array([0, 3, 8, 3, 2, -1, 2, 7, 2.05, -1, 2.05, 7, 2.13, 0, 2.13, 6])
  const result = dropPipes(plan, 1, { minX: -1, minY: -2, maxX: 9, maxY: 8 })
  assert.deepEqual([...result], [...new Float32Array([0, 3, 8, 3, 2.13, 0, 2.13, 6])])
})

test('dropPipes: a wall drawn twice (lines a few mm apart) is not a pipe, even where a pipe crosses it', () => {
  const plan = new Float32Array([0, 6, 8, 6, 0, 6.004, 8, 6.004, 3, 0, 3, 7, 3.05, 0, 3.05, 7])
  const result = dropPipes(plan, 1, { minX: -1, minY: -1, maxX: 9, maxY: 8 })
  assert.deepEqual([...result], [...new Float32Array([0, 6, 8, 6, 0, 6.004, 8, 6.004])])
})

test('dropPipes: the small circle a pipe starts in goes with it', () => {
  const circle: number[] = []
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * 2 * Math.PI
    const b = ((k + 1) / 16) * 2 * Math.PI
    circle.push(2.025 + 0.03 * Math.cos(a), 0.4 + 0.03 * Math.sin(a), 2.025 + 0.03 * Math.cos(b), 0.4 + 0.03 * Math.sin(b))
  }
  // The pipe's two lines come down from the circle (their ends touch it) and cross the line y = 3 on their way up out of the plan
  const plan = new Float32Array([0, 3, 8, 3, 2, 0.4, 2, 7, 2.05, 0.4, 2.05, 7, ...circle])
  const result = dropPipes(plan, 1, { minX: -1, minY: -1, maxX: 9, maxY: 8 })
  assert.deepEqual([...result], [...new Float32Array([0, 3, 8, 3])])
})

test('a lift block in a bigger room is cut out along its walls, not along the pipes that go round it', () => {
  // Room 10 x 6; a lift block 3..6 x 4..6 on its top wall; a pipe of two lines 0.05 m apart goes round the block (0.1 m from its walls) and out through the top wall on both sides
  const plan = [
    ...rectSegs(0, 0, 10, 6),
    3, 4, 6, 4, 3, 4, 3, 6, 6, 4, 6, 6,
    2.9, 3.9, 6.1, 3.9, 2.9, 3.9, 2.9, 7, 6.1, 3.9, 6.1, 7,
    2.85, 3.85, 6.15, 3.85, 2.85, 3.85, 2.85, 7, 6.15, 3.85, 6.15, 7
  ]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 1, y: 1 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 54) < 0.15, `area ${polygonArea(result.outline)} ${JSON.stringify(result.outline)}`)
})

test('a column with a pipe running from it to the wall does not split the room: its gap to a shaft is no door', () => {
  // Room 10 x 6 with a lift block 3..6 x 3..6 on the top wall; a column 0.5 m wide (4 .. 4.5 x 1.5 .. 2) 1 m under the block; from the column a pipe of two lines 0.12 m apart runs down to the bottom wall
  const plan = [
    ...rectSegs(0, 0, 10, 6),
    3, 3, 6, 3, 3, 3, 3, 6, 6, 3, 6, 6,
    ...rectSegs(4, 1.5, 4.5, 2),
    4.2, 0, 4.2, 1.5, 4.32, 0, 4.32, 1.5
  ]
  const result = findRoom(rasterize(new Float32Array(plan), 1)!, { x: 1, y: 1 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 51) < 0.15, `area ${polygonArea(result.outline)} ${JSON.stringify(result.outline)}`)
})

test('a column that stands on its own is left out of the lines; one against a wall is kept', () => {
  const free = new Float32Array([...rectSegs(2, 2, 2.5, 2.5), 0, 0, 8, 0, 0, 6, 8, 6])
  const out = dropPipes(free, 1, { minX: -1, minY: -1, maxX: 9, maxY: 7 })
  assert.deepEqual([...out], [0, 0, 8, 0, 0, 6, 8, 6])
  const attached = new Float32Array([...rectSegs(2, 0.0, 2.5, 0.5), 0, 0, 8, 0, 0, 6, 8, 6])
  assert.equal(dropPipes(attached, 1, { minX: -1, minY: -1, maxX: 9, maxY: 7 }), attached)
})

// A rectangle drawn as `layers` lines, each `gap` further out than the one before (a wall drawn with its layers)
const layered = (x0: number, y0: number, x1: number, y1: number, layers: number, gap: number): number[] => {
  const out: number[] = []
  for (let k = 0; k < layers; k++) out.push(...box(x0 - k * gap, y0 - k * gap, x1 + k * gap, y1 + k * gap))
  return out
}

test('dropPipes: a wall drawn with three lines 0.12 m apart is no pipe, even where a line crosses it', () => {
  // Three vertical lines 0.12 m apart, the same length, and a line across them in the middle
  const plan = new Float32Array([5, 0, 5, 4, 5.12, 0, 5.12, 4, 5.24, 0, 5.24, 4, 0, 2, 10, 2])
  const result = dropPipes(plan, 1, { minX: -1, minY: -1, maxX: 11, maxY: 5 })
  assert.equal(result, plan)
})

test('findRoom: a wall drawn with three layers 0.12 m apart: the room ends on its face, not inside the wall', () => {
  const plan = new Float32Array([...layered(2, 2, 8, 6, 3, 0.12), ...box(0, 0, 10, 8)])
  const result = findRoom(rasterize(plan, 1)!, { x: 5, y: 4 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const area = Math.abs(polygonArea(result.outline))
  assert.ok(Math.abs(area - 24) < 0.5, `area ${area}`)
})

test('dropDoorSwings: the arc of a door leaf and its leaf are left out, an arc with no leaf is kept', () => {
  // A leaf from the hinge (0,0) to (1,0) and its arc to (0,1), in eight pieces; and a second arc of the same size with no leaf
  const arc = (cx: number, cy: number): number[] => {
    const out: number[] = []
    for (let k = 0; k < 8; k++) {
      const a0 = (k * Math.PI) / 16
      const a1 = ((k + 1) * Math.PI) / 16
      out.push(cx + Math.cos(a0), cy + Math.sin(a0), cx + Math.cos(a1), cy + Math.sin(a1))
    }
    return out
  }
  const wall = [-1, 0, -1, 5]
  const within = { minX: -3, minY: -3, maxX: 12, maxY: 8 }
  const withLeaf = new Float32Array([...wall, 0, 0, 1, 0, ...arc(0, 0)])
  assert.deepEqual([...dropDoorSwings(withLeaf, 1, within)], wall)
  const without = new Float32Array([...wall, ...arc(5, 5)])
  assert.equal(dropDoorSwings(without, 1, within), without)
})

test('findRoom: the swing of a door inside the room does not cut a pocket out of it', () => {
  // A room of 6 by 4 m with a door leaf on its left wall (hinge in the corner) and the arc it sweeps
  const arc: number[] = []
  for (let k = 0; k < 8; k++) {
    const a0 = (k * Math.PI) / 16
    const a1 = ((k + 1) * Math.PI) / 16
    arc.push(2 + Math.cos(a0), 2 + Math.sin(a0), 2 + Math.cos(a1), 2 + Math.sin(a1))
  }
  const plan = new Float32Array([...box(2, 2, 8, 6), ...arc, 2, 2, 3, 2, 0, 0, 10, 0, 10, 0, 10, 8, 10, 8, 0, 8, 0, 8, 0, 0])
  const result = findRoom(rasterize(plan, 1)!, { x: 5, y: 4 })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.ok(Math.abs(Math.abs(polygonArea(result.outline)) - 24) < 0.6, `area ${polygonArea(result.outline)}`)
})

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]

test('mergeOutlines: two rooms a wall apart become one rectangle', () => {
  const merged = mergeOutlines([rect(0, 0, 5, 4), rect(5.2, 0, 9, 4)])!
  assert.ok(merged)
  assert.ok(Math.abs(Math.abs(polygonArea(merged)) - 9 * 4) < 0.3, `area ${polygonArea(merged)}`)
  assert.equal(merged.length, 4)
})

test('mergeOutlines: an L of three rooms keeps its notch', () => {
  const merged = mergeOutlines([rect(0, 0, 4, 4), rect(4.15, 0, 8, 4), rect(0, 4.15, 4, 8)])!
  assert.ok(merged)
  assert.ok(Math.abs(Math.abs(polygonArea(merged)) - (32 + 16)) < 0.8, `area ${polygonArea(merged)}`)
  assert.equal(pointInPolygon({ x: 6, y: 6 }, merged), false)
  assert.equal(pointInPolygon({ x: 2, y: 6 }, merged), true)
})

test('mergeOutlines: rooms far apart do not merge; a single room stays itself', () => {
  assert.equal(mergeOutlines([rect(0, 0, 4, 4), rect(8, 0, 12, 4)]), null)
  const one = mergeOutlines([rect(0, 0, 4, 3)])!
  assert.ok(Math.abs(Math.abs(polygonArea(one)) - 12) < 0.2)
})

test('findPerimeter: the outer face of the outer walls; a pipe that loops back to the wall is left out', () => {
  // A building of 20 x 12 m (mm), its outer wall two faces 0.5 m apart, one room inside, and a pipe drawn with two lines 0.1 m apart that runs out of the wall and back into it
  const lines = [...box(0, 0, 20000, 12000), ...box(500, 500, 19500, 11500), ...box(6000, 3000, 12000, 8000)]
  const pipe = [-4000, 2000, 0, 2000, -4000, 2100, 0, 2100, -4000, 2000, -4000, 8000, -4100, 2000, -4100, 8000, -4000, 8000, 0, 8000, -4000, 8100, 0, 8100]
  const outline = findPerimeter(new Float32Array([...lines, ...pipe]), 0.001)!
  assert.ok(outline)
  // On the lines of the outer faces, to the millimetre (the walls stand on the edge of the drawing: nothing is outside them in the grid)
  assert.ok(Math.abs(Math.abs(polygonArea(outline)) - 20000 * 12000) < 20000 * 12000 * 0.002, `area ${polygonArea(outline)}`)
  assert.equal(findPerimeter(new Float32Array([0, 0, 10, 0]), 0.001), null)
})

test('dropPipes: a thin partition that ends on the walls at both ends is kept, even where a pipe crosses it', () => {
  // A room of 10 x 6 m (units are metres) with a partition of two lines 0.13 m apart from the top wall to the bottom wall, and a pipe drawn with three lines that goes through it
  const walls = [...box(0, 0, 10, 6)]
  const partition = [5, 0, 5, 6, 5.13, 0, 5.13, 6]
  const pipe = [2, 3, 8, 3, 2, 3.05, 8, 3.05, 2, 3.1, 8, 3.1]
  const kept = dropPipes(new Float32Array([...walls, ...partition, ...pipe]), 1, { minX: -1, minY: -1, maxX: 11, maxY: 7 })
  const has = (x: number) => Array.from({ length: kept.length / 4 }, (_, i) => i).some(i => Math.abs(kept[4 * i] - x) < 1e-3 && Math.abs(kept[4 * i + 2] - x) < 1e-3 && Math.abs(kept[4 * i + 3] - kept[4 * i + 1]) > 5)
  assert.ok(has(5) && has(5.13), 'both lines of the partition stay')
})
