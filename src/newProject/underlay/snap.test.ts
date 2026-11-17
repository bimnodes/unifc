import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nearestVertex } from './snap.ts'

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
