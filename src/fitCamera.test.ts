import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitDistance, fitView, type FitInput, type Vec3 } from './fitCamera.ts'

// Camera looking down -Z: right = +X, up = +Y, forward = -Z
const base = { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 90, width: 1000, height: 1000, margin: 0 } as const

const box = (hx: number, hy: number, hz: number): Vec3[] =>
  [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x * hx, y * hy, z * hz] as Vec3)))

test('a flat box fills the view exactly with no margin (fov 90: distance = half size)', () => {
  assert.ok(Math.abs(fitDistance({ ...base, corners: box(2, 1, 0) }) - 2) < 1e-9)
})

test('the margin pushes the camera back, and the same box always gives the same distance', () => {
  const input: FitInput = { ...base, corners: box(2, 1, 0), margin: 100 }
  // 1000px wide, 100px free each side: the box covers 800px, so the distance is 2 / 0.8
  assert.ok(Math.abs(fitDistance(input) - 2.5) < 1e-9)
  assert.equal(fitDistance(input), fitDistance({ ...input }))
})

test('the taller side limits the fit when the box is tall', () => {
  const tall = fitDistance({ ...base, corners: box(1, 3, 0), margin: 100 })
  assert.ok(Math.abs(tall - 3.75) < 1e-9)
})

test('depth counts: a deeper box needs the camera further away', () => {
  const flat = fitDistance({ ...base, corners: box(1, 1, 0) })
  const deep = fitDistance({ ...base, corners: box(1, 1, 1) })
  assert.ok(deep > flat)
})

test('fitView centres a box seen at an angle and leaves the margin on the limiting side', () => {
  const s = Math.SQRT1_2
  // Looking along (-1, 0, -1): right = (s, 0, -s)
  const input: FitInput = {
    corners: box(4, 1, 0.2),
    right: [s, 0, -s],
    up: [0, 1, 0],
    forward: [-s, 0, -s],
    fov: 45,
    width: 1000,
    height: 700,
    margin: 100,
  }
  const { eye } = fitView(input)

  // Project again from the returned eye and check the pixel bounds
  const tanV = Math.tan((45 * Math.PI) / 360)
  const xs: number[] = []
  const ys: number[] = []
  for (const c of input.corners) {
    const rel = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]]
    const depth = rel[0] * input.forward[0] + rel[1] * input.forward[1] + rel[2] * input.forward[2]
    xs.push(((rel[0] * s - rel[2] * s) / (depth * tanV * (1000 / 700))) * 500)
    ys.push((rel[1] / (depth * tanV)) * 350)
  }
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]

  assert.ok(Math.abs(minX + maxX) < 0.5 && Math.abs(minY + maxY) < 0.5, 'centred')
  const free = Math.min(500 + minX, 500 - maxX, 350 + minY, 350 - maxY)
  assert.ok(Math.abs(free - 100) < 0.5, `limiting margin ${free}`)
})
