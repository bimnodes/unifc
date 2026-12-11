// Fewer triangles for the same look: edge collapses ordered by the error they cause (quadric error metrics), stopped as soon as the next one would move the surface by more than `tolerance`.
// A flat area or a finely cut curve gives up its redundant triangles; a corner, a border or a small detail costs too much to collapse, so it stays. Pure: no browser, no web-ifc.
import { boundsOf, vertexCount, type Mesh } from './mesh.ts'

// The most the surface may move, as a share of the shape's diagonal
export const DECIMATE_TOLERANCE = 0.0015
// Borders (an edge of one triangle only) weigh more, so they do not creep in
const BORDER_WEIGHT = 10
// A collapse may not turn a triangle further than this (cosine of the angle between its normals before and after)
const MIN_TURN = 0.4

interface Entry {
  cost: number
  from: number
  to: number
  stampFrom: number
  stampTo: number
}

class Heap {
  private items: Entry[] = []
  get size(): number {
    return this.items.length
  }
  push(entry: Entry): void {
    const items = this.items
    let i = items.length
    items.push(entry)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (items[parent].cost <= entry.cost) break
      items[i] = items[parent]
      i = parent
    }
    items[i] = entry
  }
  pop(): Entry | undefined {
    const items = this.items
    if (items.length === 0) return undefined
    const top = items[0]
    const last = items.pop() as Entry
    if (items.length > 0) {
      let i = 0
      for (;;) {
        let child = 2 * i + 1
        if (child >= items.length) break
        if (child + 1 < items.length && items[child + 1].cost < items[child].cost) child++
        if (items[child].cost >= last.cost) break
        items[i] = items[child]
        i = child
      }
      items[i] = last
    }
    return top
  }
}

// A quadric is the 4x4 symmetric matrix of a plane (a, b, c, d), kept as its 10 distinct numbers
function addPlane(q: Float64Array, at: number, a: number, b: number, c: number, d: number, weight: number): void {
  q[at] += weight * a * a
  q[at + 1] += weight * a * b
  q[at + 2] += weight * a * c
  q[at + 3] += weight * a * d
  q[at + 4] += weight * b * b
  q[at + 5] += weight * b * c
  q[at + 6] += weight * b * d
  q[at + 7] += weight * c * c
  q[at + 8] += weight * c * d
  q[at + 9] += weight * d * d
}

const errorAt = (qa: Float64Array, a: number, qb: Float64Array, b: number, x: number, y: number, z: number): number => {
  const q = (i: number) => qa[a + i] + qb[b + i]
  return q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9)
}

export function decimateMesh(mesh: Mesh, tolerance = DECIMATE_TOLERANCE): Mesh {
  const n = vertexCount(mesh)
  const triangles = mesh.indices.length / 3
  if (triangles < 4) return mesh
  const box = boundsOf(mesh)
  const diagonal = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2])
  if (!(diagonal > 0)) return mesh
  const maxCost = (diagonal * tolerance) ** 2
  const pos = Float64Array.from(mesh.positions)
  const tri = Uint32Array.from(mesh.indices)
  const alive = new Uint8Array(triangles).fill(1)
  const around: Set<number>[] = Array.from({ length: n }, () => new Set<number>())
  const q = new Float64Array(10 * n)
  const stamp = new Uint32Array(n)
  const gone = new Uint8Array(n)

  const normalOf = (a: number, b: number, c: number): [number, number, number] => {
    const ux = pos[3 * b] - pos[3 * a]
    const uy = pos[3 * b + 1] - pos[3 * a + 1]
    const uz = pos[3 * b + 2] - pos[3 * a + 2]
    const vx = pos[3 * c] - pos[3 * a]
    const vy = pos[3 * c + 1] - pos[3 * a + 1]
    const vz = pos[3 * c + 2] - pos[3 * a + 2]
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  }

  // The quadric of every vertex: the planes of its triangles, and for the border edges a plane standing on the edge
  const edgeUse = new Map<number, number>()
  const edgeKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a)
  for (let t = 0; t < triangles; t++) {
    const a = tri[3 * t]
    const b = tri[3 * t + 1]
    const c = tri[3 * t + 2]
    for (const corner of [a, b, c]) around[corner].add(t)
    for (const [from, to] of [[a, b], [b, c], [c, a]]) edgeUse.set(edgeKey(from, to), (edgeUse.get(edgeKey(from, to)) ?? 0) + 1)
  }
  for (let t = 0; t < triangles; t++) {
    const corners = [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]]
    const normal = normalOf(corners[0], corners[1], corners[2])
    const length = Math.hypot(normal[0], normal[1], normal[2])
    if (length < 1e-18) continue
    const [nx, ny, nz] = [normal[0] / length, normal[1] / length, normal[2] / length]
    const d = -(nx * pos[3 * corners[0]] + ny * pos[3 * corners[0] + 1] + nz * pos[3 * corners[0] + 2])
    for (const corner of corners) addPlane(q, 10 * corner, nx, ny, nz, d, 1)
    for (let k = 0; k < 3; k++) {
      const from = corners[k]
      const to = corners[(k + 1) % 3]
      if (edgeUse.get(edgeKey(from, to)) === 2) continue
      // The plane through the edge, square to the triangle
      const ex = pos[3 * to] - pos[3 * from]
      const ey = pos[3 * to + 1] - pos[3 * from + 1]
      const ez = pos[3 * to + 2] - pos[3 * from + 2]
      const bx = ey * nz - ez * ny
      const by = ez * nx - ex * nz
      const bz = ex * ny - ey * nx
      const bl = Math.hypot(bx, by, bz)
      if (bl < 1e-18) continue
      const [px, py, pz] = [bx / bl, by / bl, bz / bl]
      const pd = -(px * pos[3 * from] + py * pos[3 * from + 1] + pz * pos[3 * from + 2])
      addPlane(q, 10 * from, px, py, pz, pd, BORDER_WEIGHT)
      addPlane(q, 10 * to, px, py, pz, pd, BORDER_WEIGHT)
    }
  }

  const neighbours = (v: number): Set<number> => {
    const set = new Set<number>()
    for (const t of around[v]) for (let k = 0; k < 3; k++) if (tri[3 * t + k] !== v) set.add(tri[3 * t + k])
    return set
  }
  const costOf = (from: number, to: number) => errorAt(q, 10 * from, q, 10 * to, pos[3 * to], pos[3 * to + 1], pos[3 * to + 2])

  const heap = new Heap()
  const queue = (from: number, to: number) => heap.push({ cost: costOf(from, to), from, to, stampFrom: stamp[from], stampTo: stamp[to] })
  for (const key of edgeUse.keys()) {
    const a = Math.floor(key / n)
    const b = key - a * n
    queue(a, b)
    queue(b, a)
  }

  // May `from` be merged into `to`: no triangle folds over, and the surface stays a surface (the two share only the corners of the triangles that disappear)
  const allowed = (from: number, to: number): boolean => {
    let shared = 0
    for (const t of around[from]) {
      const corners = [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]]
      if (corners.includes(to)) {
        shared++
        continue
      }
      const [a, b, c] = corners.map(corner => (corner === from ? to : corner)) as [number, number, number]
      const before = normalOf(...(corners as [number, number, number]))
      const after = normalOf(a, b, c)
      const lb = Math.hypot(before[0], before[1], before[2])
      const la = Math.hypot(after[0], after[1], after[2])
      if (la < 1e-18) return false
      if (lb > 1e-18 && (before[0] * after[0] + before[1] * after[1] + before[2] * after[2]) / (lb * la) < MIN_TURN) return false
    }
    if (shared === 0) return false
    const near = neighbours(to)
    let common = 0
    for (const w of neighbours(from)) if (w !== to && near.has(w)) common++
    return common === shared
  }

  let left = triangles
  for (;;) {
    const entry = heap.pop()
    if (!entry || entry.cost > maxCost) break
    const { from, to } = entry
    if (gone[from] || gone[to] || stamp[from] !== entry.stampFrom || stamp[to] !== entry.stampTo) continue
    if (!allowed(from, to)) continue
    for (const t of [...around[from]]) {
      const corners = [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]]
      if (corners.includes(to)) {
        alive[t] = 0
        left--
        for (const corner of corners) around[corner].delete(t)
      } else {
        for (let k = 0; k < 3; k++) if (tri[3 * t + k] === from) tri[3 * t + k] = to
        around[from].delete(t)
        around[to].add(t)
      }
    }
    for (let i = 0; i < 10; i++) q[10 * to + i] += q[10 * from + i]
    gone[from] = 1
    stamp[from]++
    stamp[to]++
    for (const w of neighbours(to)) {
      queue(to, w)
      queue(w, to)
    }
  }
  if (left === triangles) return mesh

  const remap = new Map<number, number>()
  const positions: number[] = []
  const indices: number[] = []
  for (let t = 0; t < triangles; t++) {
    if (!alive[t]) continue
    for (let k = 0; k < 3; k++) {
      const v = tri[3 * t + k]
      let target = remap.get(v)
      if (target === undefined) {
        target = remap.size
        remap.set(v, target)
        positions.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2])
      }
      indices.push(target)
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}
