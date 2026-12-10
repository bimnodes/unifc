// The shape of an Objekt of the Vorlage: a triangle mesh in metres, Z up, standing on Z = 0 and centred on X and Y. Pure: no browser, no web-ifc.
import { sha256 } from '@noble/hashes/sha2.js'

export interface Mesh {
  // x, y, z of each vertex
  positions: Float32Array
  // three vertex numbers per triangle
  indices: Uint32Array
}

// What a shape may weigh in the IFC before the person is warned
export const MAX_IFC_BYTES = 5_000_000
// The most triangles kept when a shape is simplified: about 5 MB of IFC text
export const MAX_TRIANGLES = 100_000

export const triangleCount = (mesh: Mesh): number => mesh.indices.length / 3
export const vertexCount = (mesh: Mesh): number => mesh.positions.length / 3

export interface Box {
  min: [number, number, number]
  max: [number, number, number]
}

export function boundsOf(mesh: Mesh): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < mesh.positions.length; i += 3)
    for (let axis = 0; axis < 3; axis++) {
      const value = mesh.positions[i + axis]
      if (value < min[axis]) min[axis] = value
      if (value > max[axis]) max[axis] = value
    }
  return { min, max }
}

// Stands the shape on Z = 0 and centres it on X and Y (the origin of a type is its base), and drops the triangles that use a vertex that is not a number
export function normalizeMesh(mesh: Mesh): Mesh {
  const good = new Uint8Array(vertexCount(mesh)).fill(1)
  for (let v = 0; v < good.length; v++) if (!Number.isFinite(mesh.positions[3 * v]) || !Number.isFinite(mesh.positions[3 * v + 1]) || !Number.isFinite(mesh.positions[3 * v + 2])) good[v] = 0
  const kept: number[] = []
  for (let t = 0; t < mesh.indices.length; t += 3) if (good[mesh.indices[t]] && good[mesh.indices[t + 1]] && good[mesh.indices[t + 2]]) kept.push(mesh.indices[t], mesh.indices[t + 1], mesh.indices[t + 2])
  const clean = { positions: mesh.positions, indices: Uint32Array.from(kept) }
  if (clean.indices.length === 0) return clean
  const used = new Set(kept)
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
  for (const v of used)
    for (let axis = 0; axis < 3; axis++) {
      box.min[axis] = Math.min(box.min[axis], mesh.positions[3 * v + axis])
      box.max[axis] = Math.max(box.max[axis], mesh.positions[3 * v + axis])
    }
  const shift = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, box.min[2]]
  const positions = new Float32Array(mesh.positions.length)
  for (let i = 0; i < positions.length; i += 3) for (let axis = 0; axis < 3; axis++) positions[i + axis] = mesh.positions[i + axis] - shift[axis]
  return { positions, indices: clean.indices }
}

// Takes the vertices that share a cell of the grid together; the triangles that collapse go away
function cluster(mesh: Mesh, cell: number, box: Box): Mesh {
  const cellOf = new Map<number, number>()
  const remap = new Uint32Array(vertexCount(mesh))
  const sums: number[] = []
  const counts: number[] = []
  for (let v = 0; v < remap.length; v++) {
    const ix = Math.floor((mesh.positions[3 * v] - box.min[0]) / cell)
    const iy = Math.floor((mesh.positions[3 * v + 1] - box.min[1]) / cell)
    const iz = Math.floor((mesh.positions[3 * v + 2] - box.min[2]) / cell)
    const key = (ix * 1024 + iy) * 1024 + iz
    let target = cellOf.get(key)
    if (target === undefined) {
      target = counts.length
      cellOf.set(key, target)
      sums.push(0, 0, 0)
      counts.push(0)
    }
    remap[v] = target
    sums[3 * target] += mesh.positions[3 * v]
    sums[3 * target + 1] += mesh.positions[3 * v + 1]
    sums[3 * target + 2] += mesh.positions[3 * v + 2]
    counts[target]++
  }
  const positions = new Float32Array(sums.length)
  for (let c = 0; c < counts.length; c++) for (let axis = 0; axis < 3; axis++) positions[3 * c + axis] = sums[3 * c + axis] / counts[c]
  const indices: number[] = []
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]]
    const b = remap[mesh.indices[t + 1]]
    const c = remap[mesh.indices[t + 2]]
    if (a !== b && b !== c && a !== c) indices.push(a, b, c)
  }
  return { positions, indices: Uint32Array.from(indices) }
}

// Joins vertices that sit at the same place (the readers give each face its own) so the shape is lighter and the clustering below sees its real size
export function weldMesh(mesh: Mesh, step = 1e-4): Mesh {
  const seen = new Map<string, number>()
  const remap = new Uint32Array(vertexCount(mesh))
  const kept: number[] = []
  for (let v = 0; v < remap.length; v++) {
    const x = mesh.positions[3 * v]
    const y = mesh.positions[3 * v + 1]
    const z = mesh.positions[3 * v + 2]
    const key = `${Math.round(x / step)},${Math.round(y / step)},${Math.round(z / step)}`
    let target = seen.get(key)
    if (target === undefined) {
      target = kept.length / 3
      seen.set(key, target)
      kept.push(x, y, z)
    }
    remap[v] = target
  }
  const indices: number[] = []
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]]
    const b = remap[mesh.indices[t + 1]]
    const c = remap[mesh.indices[t + 2]]
    if (a !== b && b !== c && a !== c) indices.push(a, b, c)
  }
  return { positions: Float32Array.from(kept), indices: Uint32Array.from(indices) }
}

// At most `maxTriangles` triangles: the coarsest grid that still keeps them, found by halving. A shape that is small enough is returned as it is.
export function simplifyMesh(mesh: Mesh, maxTriangles = MAX_TRIANGLES): Mesh {
  if (triangleCount(mesh) <= maxTriangles) return mesh
  const box = boundsOf(mesh)
  const size = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2])
  if (!(size > 0)) return mesh
  let low = size / 1000 // fine: too many triangles
  let high = size // coarse: few
  let best = cluster(mesh, high, box)
  for (let round = 0; round < 14; round++) {
    const middle = (low + high) / 2
    const trial = cluster(mesh, middle, box)
    if (triangleCount(trial) <= maxTriangles) {
      best = trial
      high = middle
    } else low = middle
  }
  return best
}

const THIRD = (value: number): string => {
  const rounded = Math.round(value * 1e4) / 1e4
  const text = Object.is(rounded, -0) ? '0' : String(rounded)
  return /^-?\d+$/.test(text) ? `${text}.` : text
}
export { THIRD as stepReal }

// About what the shape weighs once it is written into the IFC
export function estimateIfcBytes(mesh: Mesh): number {
  return Math.round(vertexCount(mesh) * 26 + triangleCount(mesh) * 20)
}

// The same shape, the same id: two Objekte that use one shape share it, and a shape read back from a file is the one that was written
export function meshId(mesh: Mesh): string {
  const rounded = Float32Array.from(mesh.positions, value => Math.round(value * 1e4) / 1e4)
  const bytes = new Uint8Array(rounded.byteLength + mesh.indices.byteLength)
  bytes.set(new Uint8Array(rounded.buffer), 0)
  bytes.set(new Uint8Array(mesh.indices.buffer, mesh.indices.byteOffset, mesh.indices.byteLength), rounded.byteLength)
  return Array.from(sha256(bytes).slice(0, 12), byte => byte.toString(16).padStart(2, '0')).join('')
}

// The precision the IFC keeps (0.1 mm): a shape is rounded to it once, so what is written and read back is the same shape
export function roundMesh(mesh: Mesh): Mesh {
  return { positions: Float32Array.from(mesh.positions, value => Math.round(value * 1e4) / 1e4), indices: mesh.indices }
}

// From what a reader gives to what the Vorlage keeps: joined, simplified if heavy, standing on the floor, rounded
export function prepareMesh(raw: Mesh, maxTriangles = MAX_TRIANGLES): { mesh: Mesh; before: number } {
  const joined = weldMesh(raw)
  return { mesh: roundMesh(normalizeMesh(simplifyMesh(joined, maxTriangles))), before: triangleCount(joined) }
}

// ── Pieces: what a person can select and delete in the preview ──

// A part of a shape: an element of the IFC file it came from, or a loose piece of one
export interface Piece {
  id: number
  // What to call it in a list: «IfcPump · Pump», «Piece 3»
  label: string
  // The IFC class of the element it came from (IfcAnnotation ...); a loose part of a cut shape has none
  kind?: string
  mesh: Mesh
}

export function mergeMeshes(meshes: readonly Mesh[]): Mesh {
  const vertices = meshes.reduce((sum, mesh) => sum + mesh.positions.length, 0)
  const triangles = meshes.reduce((sum, mesh) => sum + mesh.indices.length, 0)
  const positions = new Float32Array(vertices)
  const indices = new Uint32Array(triangles)
  let at = 0
  let from = 0
  let base = 0
  for (const mesh of meshes) {
    positions.set(mesh.positions, at)
    for (let i = 0; i < mesh.indices.length; i++) indices[from + i] = mesh.indices[i] + base
    at += mesh.positions.length
    from += mesh.indices.length
    base += mesh.positions.length / 3
  }
  return { positions, indices }
}

// The loose pieces of a shape: groups of triangles that share vertices (after joining the vertices at the same place). A shape in one piece comes back as one.
export function splitComponents(mesh: Mesh): Mesh[] {
  const welded = weldMesh(mesh)
  const count = vertexCount(welded)
  const parent = new Uint32Array(count).map((_, i) => i)
  const find = (v: number): number => {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]]
      v = parent[v]
    }
    return v
  }
  for (let t = 0; t < welded.indices.length; t += 3) {
    const a = find(welded.indices[t])
    for (const corner of [1, 2]) {
      const b = find(welded.indices[t + corner])
      if (a !== b) parent[b] = a
    }
  }
  const groups = new Map<number, number[]>()
  for (let t = 0; t < welded.indices.length; t += 3) {
    const root = find(welded.indices[t])
    const list = groups.get(root)
    if (list) list.push(t)
    else groups.set(root, [t])
  }
  return [...groups.values()].map(triangles => {
    const remap = new Map<number, number>()
    const positions: number[] = []
    const indices: number[] = []
    for (const t of triangles)
      for (let corner = 0; corner < 3; corner++) {
        const v = welded.indices[t + corner]
        let target = remap.get(v)
        if (target === undefined) {
          target = remap.size
          remap.set(v, target)
          positions.push(welded.positions[3 * v], welded.positions[3 * v + 1], welded.positions[3 * v + 2])
        }
        indices.push(target)
      }
    return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
  })
}

// The same pieces cut into their loose parts, numbered from 1 in `label`
export function splitPieces(pieces: readonly Piece[], label: (n: number) => string): Piece[] {
  const out: Piece[] = []
  for (const piece of pieces) for (const mesh of splitComponents(piece.mesh)) out.push({ id: out.length + 1, label: label(out.length + 1), mesh })
  return out
}
