// The shape inside an IFC file (a manufacturer's pump, valve ...): every element with geometry, in metres, Z up. web-ifc does the reading; it is passed in
// so that the browser and a test can start it in their own way.
import { IFCSPACE, type IfcAPI } from 'web-ifc'
import { mergeMeshes, type Mesh, type Piece } from './mesh.ts'

export type ReadPiecesResult = { ok: true; pieces: Piece[] } | { ok: false; reason: 'not-ifc' | 'no-geometry' }
export type ReadMeshResult = { ok: true; mesh: Mesh; elements: number } | { ok: false; reason: 'not-ifc' | 'no-geometry' }

const nameOf = (value: unknown): string => {
  const text = (value as { value?: unknown } | null | undefined)?.value
  return typeof text === 'string' ? text.trim() : ''
}

// One piece for each element of the file that has geometry, labelled with its IFC class and name
export function readIfcPieces(api: IfcAPI, bytes: Uint8Array): ReadPiecesResult {
  let model = -1
  try {
    model = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: false })
  } catch {
    return { ok: false, reason: 'not-ifc' }
  }
  if (model < 0) return { ok: false, reason: 'not-ifc' }
  try {
    const pieces: Piece[] = []
    api.StreamAllMeshes(model, flat => {
      // the rooms are volumes of air, not part of what the Objekt looks like
      const type = api.GetLineType(model, flat.expressID)
      if (type === IFCSPACE) return
      const positions: number[] = []
      const indices: number[] = []
      for (let g = 0; g < flat.geometries.size(); g++) {
        const placed = flat.geometries.get(g)
        const geometry = api.GetGeometry(model, placed.geometryExpressID)
        const vertices = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize())
        const triangles = api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize())
        const m = placed.flatTransformation
        const base = positions.length / 3
        // web-ifc gives x, y, z and a normal per vertex, with Y up: back to the IFC axes (x, -z, y)
        for (let k = 0; k < vertices.length; k += 6) {
          const x = vertices[k]
          const y = vertices[k + 1]
          const z = vertices[k + 2]
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12]
          const wy = m[1] * x + m[5] * y + m[9] * z + m[13]
          const wz = m[2] * x + m[6] * y + m[10] * z + m[14]
          positions.push(wx, -wz, wy)
        }
        for (let k = 0; k < triangles.length; k++) indices.push(base + triangles[k])
        geometry.delete?.()
      }
      if (indices.length === 0) return
      let label = ''
      let kind: string | undefined
      try {
        const className = api.GetNameFromTypeCode(type)
        const name = nameOf((api.GetLine(model, flat.expressID) as { Name?: unknown }).Name)
        label = name ? `${className} · ${name}` : className
        kind = className
      } catch {
        // an element without a readable name is still a piece
      }
      pieces.push({ id: flat.expressID, label: label || `#${flat.expressID}`, ...(kind ? { kind } : {}), mesh: { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) } })
    })
    return pieces.length === 0 ? { ok: false, reason: 'no-geometry' } : { ok: true, pieces }
  } finally {
    api.CloseModel(model)
  }
}

// All the elements as one mesh
export function readIfcMesh(api: IfcAPI, bytes: Uint8Array): ReadMeshResult {
  const read = readIfcPieces(api, bytes)
  return read.ok ? { ok: true, mesh: mergeMeshes(read.pieces.map(piece => piece.mesh)), elements: read.pieces.length } : read
}
