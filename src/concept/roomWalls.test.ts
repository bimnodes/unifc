import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roomRing, roomWallKinds } from './roomWalls.ts'
import type { LevelGeometry } from './levelGroup3d.ts'

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
// A room 0..4 × 0..4 with walls 0.2 thick all round; the bottom wall is one long wall that goes on past the room (it is shared with the next room)
const level: LevelGeometry = {
  id: 'L',
  elevation: 0,
  height: 3,
  walls: [
    { corners: rect(-0.2, 0, 0, 4), exterior: true },
    { corners: rect(4, 0, 4.2, 4), exterior: false },
    { corners: rect(-0.2, 4, 4.2, 4.2), exterior: true },
    { corners: rect(-0.2, -0.2, 10, 0), exterior: true },
  ],
}

test('the walls of a Raum form one closed box, the corners filled', () => {
  const ring = roomRing(rect(0, 0, 4, 4), [level])!
  const outer = ring.shapes[0].outer
  const xs = outer.map(p => p.x)
  const ys = outer.map(p => p.y)
  assert.equal(ring.shapes.length, 1)
  assert.equal(outer.length, 4)
  assert.ok(Math.abs(Math.min(...xs) + 0.2) < 1e-6 && Math.abs(Math.max(...xs) - 4.2) < 1e-6)
  assert.ok(Math.abs(Math.min(...ys) + 0.2) < 1e-6 && Math.abs(Math.max(...ys) - 4.2) < 1e-6)
  // The wall shared with the next room gives only its thickness, not its length
  assert.ok(Math.max(...xs) < 5)
})

test('the outline may come in either direction', () => {
  const ring = roomRing(rect(0, 0, 4, 4).reverse(), [level])!
  assert.ok(Math.abs(Math.min(...ring.shapes[0].outer.map(p => p.x)) + 0.2) < 1e-6)
})

test('no wall against the Raum: no box', () => {
  assert.equal(roomRing(rect(20, 20, 24, 24), [level]), null)
})

test('the kinds of wall a Raum has, and the box open where the kind that is hidden stood', () => {
  assert.deepEqual(roomWallKinds(rect(0, 0, 4, 4), [level]), { exterior: true, interior: true })
  // The interior wall (x 4..4.2) is gone: nothing of the box reaches past x = 4, and it is one strip around the other three sides
  const ring = roomRing(rect(0, 0, 4, 4), [level], { interior: true })!
  const all = ring.shapes.flatMap(shape => shape.outer)
  assert.ok(Math.max(...all.map(p => p.x)) <= 4 + 1e-6)
  assert.ok(Math.abs(Math.min(...all.map(p => p.x)) + 0.2) < 1e-6)
  assert.equal(ring.shapes.length, 1)
  // Everything hidden: nothing to draw
  assert.equal(roomRing(rect(0, 0, 4, 4), [level], { interior: true, exterior: true }), null)
})
