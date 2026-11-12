// Messages between the main thread and the worker that builds the 3D geometry of huge IFC files

// A group of triangles sharing one colour, already in world space (not indexed against other batches)
export interface GeometryBatch {
  kind: 'batch'
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  // r, g, b, a
  color: [number, number, number, number]
  // [expressId, firstIndex, indexCount] per element, so triangles can be traced back to elements
  pieces: Uint32Array
}

export type WorkerOutput =
  | GeometryBatch
  | { kind: 'progress'; done: number; total: number }
  | { kind: 'done'; elements: number }
  | { kind: 'error'; message: string }

export interface WorkerInput {
  file: File
  wasmPath: string
}
