import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nearestVertex, SnapIndex } from './snap.ts'

// Three vertices of a plan seen from above: the screen is the floor (x, z) in pixels
const vertices = [0, 0, 0, 100, 0, 0, 100, 0, 60]
const flat = (x: number, _y: number, z: number) => ({ x, y: z })

test('the vertex near the pointer is taken, with where it lies on screen', () => {
  assert.deepEqual(nearestVertex(vertices, flat, { x: 96, y: 4 }, 14), { index: 1, x: 100, y: 0 })
})

test('with two close, the nearer one wins', () => {
  assert.equal(nearestVertex(vertices, flat, { x: 100, y: 40 }, 30)?.index, 2)
})

test('nothing within reach gives nothing', () => {
  assert.equal(nearestVertex(vertices, flat, { x: 50, y: 30 }, 14), null)
})

test('a vertex out of view is never taken', () => {
  assert.equal(nearestVertex(vertices, () => null, { x: 0, y: 0 }, 14), null)
})

// ---- SnapIndex: the lines of a PDF on screen ----

// A drawing 1:1 on screen, y turned down like a screen
const screenOf = (x: number, y: number) => ({ x, y: 400 - y })
// An L: 100,100 > 500,100 > 500,300
const L = new Float32Array([100, 100, 500, 100, 500, 100, 500, 300])
const corners = new Float32Array([100, 100, 500, 100, 500, 300])

function indexed() {
  const index = new SnapIndex(L, corners)
  index.prepare(screenOf, 'view')
  return index
}

test('an end within 14 px is taken, with the exact coordinate (not the cursor)', () => {
  const hit = indexed().find({ x: 108, y: 300 - 5 })
  assert.deepEqual(hit && { kind: hit.kind, x: hit.x, y: hit.y }, { kind: 'vertex', x: 100, y: 100 })
  assert.deepEqual(hit?.screen, { x: 100, y: 300 })
})

test('beyond 14 px of an end the end is not taken', () => {
  assert.equal(indexed().find({ x: 100 - 15, y: 300 })?.kind, undefined)
})

test('on the middle of a line, with no end near, the nearest point of the line is taken within 8 px', () => {
  const hit = indexed().find({ x: 300, y: 300 + 6 })
  assert.deepEqual(hit && { kind: hit.kind, x: hit.x, y: hit.y }, { kind: 'segment', x: 300, y: 100 })
  assert.deepEqual(hit?.screen, { x: 300, y: 300 })
  assert.equal(indexed().find({ x: 300, y: 300 + 9 }), null)
})

test('an end wins over the line next to it', () => {
  assert.equal(indexed().find({ x: 500, y: 300 + 2 })?.kind, 'vertex')
})

test('the point along a line never goes beyond the end of the segment', () => {
  const index = new SnapIndex(new Float32Array([0, 0, 100, 0]), new Float32Array([]))
  index.prepare(screenOf, 'view')
  // Past the end (and with no vertex list): the projection is held at the end, and only counts inside the 8 px
  assert.equal(index.find({ x: 105, y: 400 })?.x, 100)
  assert.equal(index.find({ x: 110, y: 400 }), null)
})

test('what is out of view or has no screen position is ignored', () => {
  const index = new SnapIndex(L, corners)
  index.prepare(() => null, 'hidden')
  assert.equal(index.find({ x: 100, y: 300 }), null)
})

test('the grid is rebuilt only when the view changes, but the mapping is always the latest', () => {
  const index = new SnapIndex(L, corners)
  index.prepare(screenOf, 'a')
  assert.equal(index.find({ x: 100, y: 300 })?.kind, 'vertex')
  // Moved 1000 px to the right under a new key: the old place has nothing, the new one has the corner
  index.prepare((x, y) => ({ x: x + 1000, y: 400 - y }), 'b')
  assert.equal(index.find({ x: 100, y: 300 }), null)
  assert.equal(index.find({ x: 1100, y: 300 })?.kind, 'vertex')
})

test('a very long line is still found (it is not lost in the cells)', () => {
  const index = new SnapIndex(new Float32Array([0, 0, 5000, 3000]), new Float32Array([]))
  index.prepare(screenOf, 'long')
  const hit = index.find({ x: 2500, y: 400 - 1500 + 3 })
  assert.equal(hit?.kind, 'segment')
})
