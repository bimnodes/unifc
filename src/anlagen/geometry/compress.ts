// «Comprimir»: all the parts of a shape fused into one, keeping only the triangles a person could see from outside. Pure: no browser, no web-ifc.
// A triangle is kept when, from at least one of 26 directions around the shape, it is the front-most surface at some pixel (a depth buffer filled by a small software rasteriser).
// What sits inside another element is never the front-most one from any direction, so it goes away; so do repeated triangles.
import { decimateMesh } from './decimate.ts'
import { triangleCount, vertexCount, weldMesh, type Mesh } from './mesh.ts'

// The views: the faces, edges and corners of a cube, turned into unit vectors
const DIRECTIONS: [number, number, number][] = []
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++) {
      if (x === 0 && y === 0 && z === 0) continue
      const length = Math.hypot(x, y, z)
      DIRECTIONS.push([x / length, y / length, z / length])
    }

export const COMPRESS_RESOLUTION = 800

export interface CompressResult {
  mesh: Mesh
  // Triangles before and after
  before: number
  after: number
}

// Two vectors that, with `d`, make a right-handed frame
function frameOf(d: [number, number, number]): [[number, number, number], [number, number, number]] {
  const helper: [number, number, number] = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
  let u: [number, number, number] = [helper[1] * d[2] - helper[2] * d[1], helper[2] * d[0] - helper[0] * d[2], helper[0] * d[1] - helper[1] * d[0]]
  const length = Math.hypot(u[0], u[1], u[2])
  u = [u[0] / length, u[1] / length, u[2] / length]
  const v: [number, number, number] = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]
  return [u, v]
}

// The same triangle written once: the ones repeated (the same three vertices, in any order) are dropped
function withoutRepeats(mesh: Mesh): Mesh {
  const seen = new Set<string>()
  const indices: number[] = []
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const sorted = [mesh.indices[t], mesh.indices[t + 1], mesh.indices[t + 2]].sort((a, b) => a - b)
    const key = `${sorted[0]},${sorted[1]},${sorted[2]}`
    if (seen.has(key)) continue
    seen.add(key)
    indices.push(mesh.indices[t], mesh.indices[t + 1], mesh.indices[t + 2])
  }
  return { positions: mesh.positions, indices: Uint32Array.from(indices) }
}

// Only the vertices that a triangle uses, renumbered
function compact(mesh: Mesh, keep: Uint8Array): Mesh {
  const remap = new Map<number, number>()
  const positions: number[] = []
  const indices: number[] = []
  for (let t = 0; t < keep.length; t++) {
    if (!keep[t]) continue
    for (let corner = 0; corner < 3; corner++) {
      const v = mesh.indices[3 * t + corner]
      let target = remap.get(v)
      if (target === undefined) {
        target = remap.size
        remap.set(v, target)
        positions.push(mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2])
      }
      indices.push(target)
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}

// The triangles that are the front-most surface somewhere, from `direction`: marks them in `visible`
function markVisible(mesh: Mesh, direction: [number, number, number], resolution: number, visible: Uint8Array): void {
  const [u, v] = frameOf(direction)
  const count = vertexCount(mesh)
  const px = new Float64Array(count)
  const py = new Float64Array(count)
  const pz = new Float64Array(count)
  let minU = Infinity
  let minV = Infinity
  let maxU = -Infinity
  let maxV = -Infinity
  for (let i = 0; i < count; i++) {
    const x = mesh.positions[3 * i]
    const y = mesh.positions[3 * i + 1]
    const z = mesh.positions[3 * i + 2]
    px[i] = x * u[0] + y * u[1] + z * u[2]
    py[i] = x * v[0] + y * v[1] + z * v[2]
    pz[i] = x * direction[0] + y * direction[1] + z * direction[2]
    if (px[i] < minU) minU = px[i]
    if (px[i] > maxU) maxU = px[i]
    if (py[i] < minV) minV = py[i]
    if (py[i] > maxV) maxV = py[i]
  }
  const extent = Math.max(maxU - minU, maxV - minV)
  if (!(extent > 0)) return
  const pixel = extent / resolution
  const width = Math.floor((maxU - minU) / pixel) + 1
  const height = Math.floor((maxV - minV) / pixel) + 1
  // Pixel space: a pixel centre is at (i + 0.5, j + 0.5)
  const sx = (i: number) => (px[i] - minU) / pixel
  const sy = (i: number) => (py[i] - minV) / pixel
  const depth = new Float32Array(width * height).fill(-Infinity)
  const tolerance = Math.max(pixel * 0.25, extent * 1e-4)
  const triangles = mesh.indices.length / 3

  // One pass over the triangles: `write` fills the buffer with the front-most depth; otherwise the triangle that reaches the buffer is marked
  const pass = (write: boolean) => {
    for (let t = 0; t < triangles; t++) {
      if (!write && visible[t]) continue
      const a = mesh.indices[3 * t]
      const b = mesh.indices[3 * t + 1]
      const c = mesh.indices[3 * t + 2]
      const ax = sx(a)
      const ay = sy(a)
      const bx = sx(b)
      const by = sy(b)
      const cx = sx(c)
      const cy = sy(c)
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
      const x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)))
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
      const y1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)))
      let covered = false
      if (Math.abs(area) > 1e-12) {
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const qx = x + 0.5
            const qy = y + 0.5
            const w0 = ((bx - qx) * (cy - qy) - (by - qy) * (cx - qx)) / area
            const w1 = ((cx - qx) * (ay - qy) - (cy - qy) * (ax - qx)) / area
            const w2 = 1 - w0 - w1
            if (w0 < 0 || w1 < 0 || w2 < 0) continue
            covered = true
            const z = w0 * pz[a] + w1 * pz[b] + w2 * pz[c]
            const at = y * width + x
            if (write) {
              if (z > depth[at]) depth[at] = z
            } else if (z >= depth[at] - tolerance) {
              visible[t] = 1
              break
            }
          }
      }
      // Smaller than a pixel (or edge-on): its centre stands for it
      if (!covered && !(!write && visible[t])) {
        const x = Math.min(width - 1, Math.max(0, Math.floor((ax + bx + cx) / 3)))
        const y = Math.min(height - 1, Math.max(0, Math.floor((ay + by + cy) / 3)))
        const z = Math.max(pz[a], pz[b], pz[c])
        const at = y * width + x
        if (write) {
          if (z > depth[at]) depth[at] = z
        } else if (z >= depth[at] - tolerance) visible[t] = 1
      }
    }
  }
  pass(true)
  pass(false)
}

// The shape in one part, lighter and looking the same: the triangles nobody can see are gone, and what is left loses only what the eye cannot tell (see decimate.ts)
export function compressMesh(mesh: Mesh, resolution = COMPRESS_RESOLUTION): CompressResult {
  const before = triangleCount(mesh)
  const clean = withoutRepeats(weldMesh(mesh))
  const total = triangleCount(clean)
  if (total === 0) return { mesh: clean, before, after: 0 }
  const visible = new Uint8Array(total)
  for (const direction of DIRECTIONS) markVisible(clean, direction, resolution, visible)
  const result = decimateMesh(compact(clean, visible))
  return { mesh: result, before, after: triangleCount(result) }
}
