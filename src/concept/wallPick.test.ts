import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera } from 'three'
import { wallsInRect } from './wallPick.ts'

// A camera looking down at the plan: 1 metre = 10 pixels, east to the right, north up; the canvas starts at 0,0 and is 200 x 200 pixels
const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100)
camera.position.set(0, 50, 0)
camera.up.set(0, 0, -1)
camera.lookAt(0, 0, 0)
camera.updateMatrixWorld()
camera.updateProjectionMatrix()
const box = { left: 0, top: 0, width: 200, height: 200 }
const square = (x: number, y: number) => [{ x, y }, { x: x + 1, y }, { x: x + 1, y: y + 1 }, { x, y: y + 1 }]
const levels = [{ id: 'L', elevation: 0, height: 3, walls: [{ corners: square(-8, -8), exterior: true }, { corners: square(5, 5), exterior: false }] }]

test('a rectangle takes the walls it touches, and only those', () => {
  assert.deepEqual(wallsInRect(levels, camera, box, { x0: 0, y0: 0, x1: 40, y1: 200 }, false), ['L#0'])
  assert.deepEqual(wallsInRect(levels, camera, box, { x0: 0, y0: 0, x1: 200, y1: 200 }, false), ['L#0', 'L#1'])
  assert.deepEqual(wallsInRect(levels, camera, box, { x0: 90, y0: 90, x1: 100, y1: 100 }, false), [])
})

test('the corners of the rectangle can be given in any order', () => {
  assert.deepEqual(wallsInRect(levels, camera, box, { x0: 40, y0: 200, x1: 0, y1: 0 }, false), ['L#0'])
})
