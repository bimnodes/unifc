import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Plane, Vector3 } from 'three'
import { boundsInCrop } from './cropBounds.ts'

// A vertical box crop of x 2..6 and z -3..1: the planes keep what is inside
const crop = [new Plane(new Vector3(1, 0, 0), -2), new Plane(new Vector3(-1, 0, 0), 6), new Plane(new Vector3(0, 0, 1), 3), new Plane(new Vector3(0, 0, -1), 1)]

test('the part of a box that the crop keeps', () => {
  const kept = boundsInCrop(new Box3(new Vector3(0, 0, -10), new Vector3(10, 3, 10)), crop)!
  assert.ok(kept.min.distanceTo(new Vector3(2, 0, -3)) < 1e-2)
  assert.ok(kept.max.distanceTo(new Vector3(6, 3, 1)) < 1e-2)
})

test('a flat box (a plan on one height) is cropped too', () => {
  const kept = boundsInCrop(new Box3(new Vector3(0, 5, -10), new Vector3(4, 5, 10)), crop)!
  assert.ok(Math.abs(kept.min.x - 2) < 1e-2 && Math.abs(kept.max.x - 4) < 1e-2)
})

test('nothing kept: null', () => {
  assert.equal(boundsInCrop(new Box3(new Vector3(20, 0, 20), new Vector3(30, 3, 30)), crop), null)
})
