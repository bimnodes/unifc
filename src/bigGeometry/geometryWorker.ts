// Builds the geometry of a huge IFC off the main thread, streaming it out in batches.
//
// The file is never held in memory: web-ifc asks for byte ranges (OpenModelFromCallback) and they
// are read straight from the File on disk. Meshes are streamed one element at a time, moved to
// world space, grouped by colour and posted in batches of about BATCH_VERTICES vertices, so the
// first walls appear while the rest is still being computed.

import * as WEBIFC from 'web-ifc'
import type { GeometryBatch, WorkerInput, WorkerOutput } from './messages'

// The DOM lib (not the worker one) is loaded for the app: declare the two worker-only pieces used here
declare class FileReaderSync {
  readAsArrayBuffer(blob: Blob): ArrayBuffer
}
interface WorkerScope {
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage: ((event: MessageEvent<WorkerInput>) => void) | null
}
const scope = self as unknown as WorkerScope

const BATCH_VERTICES = 400_000
const SKIPPED = new Set<number>([WEBIFC.IFCSPACE, WEBIFC.IFCOPENINGELEMENT, WEBIFC.IFCVIRTUALELEMENT])

interface Group {
  color: [number, number, number, number]
  positions: Float32Array[]
  normals: Float32Array[]
  indices: Uint32Array[]
  pieces: number[]
  vertices: number
  indexCount: number
}

const post = (message: WorkerOutput, transfer: Transferable[] = []) =>
  scope.postMessage(message, transfer)

function concat<T extends Float32Array | Uint32Array>(parts: T[], total: number, make: (n: number) => T): T {
  const out = make(total)
  let at = 0

  for (const part of parts) {
    out.set(part as never, at)
    at += part.length
  }

  return out
}

function flush(group: Group) {
  if (group.vertices === 0) return

  const batch: GeometryBatch = {
    kind: 'batch',
    positions: concat(group.positions, group.vertices * 3, n => new Float32Array(n)),
    normals: concat(group.normals, group.vertices * 3, n => new Float32Array(n)),
    indices: concat(group.indices, group.indexCount, n => new Uint32Array(n)),
    color: group.color,
    pieces: new Uint32Array(group.pieces),
  }

  group.positions = []
  group.normals = []
  group.indices = []
  group.pieces = []
  group.vertices = 0
  group.indexCount = 0
  post(batch, [batch.positions.buffer, batch.normals.buffer, batch.indices.buffer, batch.pieces.buffer])
}

async function run({ file, wasmPath }: WorkerInput) {
  const api = new WEBIFC.IfcAPI()
  api.SetWasmPath(wasmPath)
  await api.Init()

  const reader = new FileReaderSync()
  const modelID = api.OpenModelFromCallback(
    (offset, size) => new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + size))),
    // Large coordinates (survey positions) lose precision in 32-bit floats: move the model to the origin
    { COORDINATE_TO_ORIGIN: true }
  )
  if (modelID < 0) throw new Error('Could not open IFC file')

  const types = api
    .GetAllTypesOfModel(modelID)
    .filter(type => api.IsIfcElement(type.typeID) && !SKIPPED.has(type.typeID))
    .map(type => type.typeID)

  const groups = new Map<string, Group>()
  let pending = 0
  let elements = 0
  let lastProgress = 0

  api.StreamAllMeshesWithTypes(modelID, types, (mesh, index, total) => {
    elements++

    for (let g = 0; g < mesh.geometries.size(); g++) {
      const placed = mesh.geometries.get(g)
      const geometry = api.GetGeometry(modelID, placed.geometryExpressID)
      const data = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize())
      const index32 = api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize())
      const { x: r, y: gr, z: b, w: a } = placed.color
      const key = `${r.toFixed(2)},${gr.toFixed(2)},${b.toFixed(2)},${a.toFixed(2)}`
      let group = groups.get(key)

      if (!group) {
        group = { color: [r, gr, b, a], positions: [], normals: [], indices: [], pieces: [], vertices: 0, indexCount: 0 }
        groups.set(key, group)
      }

      // web-ifc vertex layout: x y z nx ny nz; the 4x4 matrix is column-major
      const m = placed.flatTransformation
      const count = data.length / 6
      const positions = new Float32Array(count * 3)
      const normals = new Float32Array(count * 3)

      for (let v = 0; v < count; v++) {
        const x = data[v * 6], y = data[v * 6 + 1], z = data[v * 6 + 2]
        const nx = data[v * 6 + 3], ny = data[v * 6 + 4], nz = data[v * 6 + 5]
        positions[v * 3] = m[0] * x + m[4] * y + m[8] * z + m[12]
        positions[v * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
        positions[v * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
        normals[v * 3] = m[0] * nx + m[4] * ny + m[8] * nz
        normals[v * 3 + 1] = m[1] * nx + m[5] * ny + m[9] * nz
        normals[v * 3 + 2] = m[2] * nx + m[6] * ny + m[10] * nz
      }

      const indices = new Uint32Array(index32.length)
      for (let i = 0; i < index32.length; i++) indices[i] = index32[i] + group.vertices

      group.pieces.push(mesh.expressID, group.indexCount, indices.length)
      group.positions.push(positions)
      group.normals.push(normals)
      group.indices.push(indices)
      group.vertices += count
      group.indexCount += indices.length
      pending += count
      geometry.delete?.()

      if (group.vertices >= BATCH_VERTICES) {
        pending -= group.vertices
        flush(group)
      }
    }

    mesh.delete?.()

    // Keep the memory of the worker flat: everything pending is sent once it grows too large
    if (pending >= BATCH_VERTICES * 3) {
      for (const group of groups.values()) flush(group)
      pending = 0
    }

    const now = Date.now()
    if (now - lastProgress > 250) {
      lastProgress = now
      post({ kind: 'progress', done: index + 1, total })
    }
  })

  for (const group of groups.values()) flush(group)
  api.CloseModel(modelID)
  post({ kind: 'done', elements })
}

scope.onmessage = event => {
  run(event.data).catch(error => post({ kind: 'error', message: String(error?.message ?? error) }))
}
