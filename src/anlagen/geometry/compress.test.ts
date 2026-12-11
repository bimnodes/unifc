import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compressMesh } from './compress.ts'
import { mergeMeshes, triangleCount, type Mesh } from './mesh.ts'

// An axis-aligned box as 12 triangles
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Mesh {
  const positions = Float32Array.from([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1])
  const indices = Uint32Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7])
  return { positions, indices }
}

test('a box inside another box is dropped, the outer one stays', () => {
  const merged = mergeMeshes([box(0, 0, 0, 10, 10, 10), box(3, 3, 3, 6, 6, 6)])
  const { mesh, before, after } = compressMesh(merged)
  assert.equal(before, 24)
  assert.equal(after, 12)
  assert.equal(triangleCount(mesh), 12)
  for (const value of mesh.positions) assert.ok(value === 0 || value === 10)
})

test('two boxes side by side both stay', () => {
  const { after } = compressMesh(mergeMeshes([box(0, 0, 0, 2, 2, 2), box(5, 0, 0, 7, 2, 2)]))
  assert.equal(after, 24)
})

test('repeated triangles are kept once', () => {
  const { after } = compressMesh(mergeMeshes([box(0, 0, 0, 2, 2, 2), box(0, 0, 0, 2, 2, 2)]))
  assert.equal(after, 12)
})

test('an empty shape stays empty', () => {
  const { mesh, after } = compressMesh({ positions: new Float32Array(0), indices: new Uint32Array(0) })
  assert.equal(after, 0)
  assert.equal(triangleCount(mesh), 0)
})

function sphere(rings: number, segments: number): Mesh {
  const positions: number[] = []
  const indices: number[] = []
  for (let r = 0; r <= rings; r++)
    for (let s = 0; s < segments; s++) {
      const phi = (Math.PI * r) / rings
      const theta = (2 * Math.PI * s) / segments
      positions.push(Math.sin(phi) * Math.cos(theta), Math.sin(phi) * Math.sin(theta), Math.cos(phi))
    }
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < segments; s++) {
      const a = r * segments + s
      const b = r * segments + ((s + 1) % segments)
      indices.push(a, b, a + segments, b, b + segments, a + segments)
    }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}

test('a heavy surface gets lighter and keeps its shape (no point moves more than a fraction of its size)', () => {
  const { mesh, before, after } = compressMesh(sphere(90, 90))
  assert.ok(before > 15000)
  assert.ok(after < before * 0.8 && after > 500, String(after))
  for (let v = 0; v < mesh.positions.length; v += 3) {
    const radius = Math.hypot(mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2])
    assert.ok(Math.abs(radius - 1) < 0.01, String(radius))
  }
})

test('a flat grid collapses to its corners', () => {
  const size = 20
  const positions: number[] = []
  const indices: number[] = []
  for (let y = 0; y <= size; y++) for (let x = 0; x <= size; x++) positions.push(x, y, 0)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const a = y * (size + 1) + x
      indices.push(a, a + 1, a + size + 2, a, a + size + 2, a + size + 1)
    }
  const { mesh, after } = compressMesh({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) })
  assert.ok(after <= 8, String(after))
  assert.equal(Math.max(...mesh.positions.filter((_, i) => i % 3 === 0)), size)
})

test('the corners of a box are not rounded', () => {
  const { mesh, after } = compressMesh(box(0, 0, 0, 10, 4, 2))
  assert.equal(after, 12)
  assert.equal(Math.max(...mesh.positions.filter((_, i) => i % 3 === 0)), 10)
})
