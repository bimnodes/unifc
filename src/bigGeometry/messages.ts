// Messages between the main thread and the worker that builds the 3D geometry of huge IFC files

// A group of triangles sharing one colour, already in world space (not indexed against other batches)
export interface GeometryBatch {
  kind: 'batch'
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  // r, g, b, a
  color: [number, number, number, number]
  // [expressId, firstIndex, indexCount] per placed geometry, largest first: so triangles can be traced
  // back to elements, and the first part of the index buffer holds the biggest elements
  pieces: Uint32Array
  // One RGBA byte-quad per vertex holding its element's express id (32 bits): colour-coded picking
  pickIds: Uint8Array
}

export type WorkerOutput =
  | GeometryBatch
  | { kind: 'progress'; done: number; total: number }
  // Where each room (IfcSpace) lies, in the same coordinates as the geometry: id, then min x y z and max x y z, for
  // every room; and how far the model was moved from its own coordinates (what to add to a floor's elevation)
  | { kind: 'spaces'; boxes: Float64Array; offset: [number, number, number] }
  | { kind: 'done'; elements: number }
  | { kind: 'described'; ticket: number; id: number; type: string; name: string }
  | { kind: 'error'; message: string }

export type WorkerInput =
  | { kind: 'start'; file: File; wasmPath: string }
  // Type and name of an element (answered once the geometry is built)
  | { kind: 'describe'; ticket: number; id: number }
