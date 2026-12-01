// An IFC file chosen in the browser, turned into the pieces an Objekt can be made of. web-ifc is loaded the first time one is chosen, not before.
import type { IfcAPI } from 'web-ifc'
import type { ReadOutcome } from '../GeometryPanel'
import { readIfcPieces } from './readIfcMesh.ts'

let started: Promise<IfcAPI> | null = null

function webIfc(): Promise<IfcAPI> {
  started ??= import('web-ifc').then(async module => {
    const api = new module.IfcAPI()
    api.SetWasmPath('/wasm/')
    await api.Init()
    return api
  })
  // a start that failed is tried again on the next file
  started.catch(() => {
    started = null
  })
  return started
}

// The files of manufacturers can be large: only what fits in memory is read
const MAX_FILE_BYTES = 200 * 1024 * 1024

export async function readMeshFile(file: File): Promise<ReadOutcome> {
  if (file.size > MAX_FILE_BYTES) return { ok: false, reason: 'failed' }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    return readIfcPieces(await webIfc(), bytes)
  } catch (error) {
    console.error('Reading the shape failed:', error)
    return { ok: false, reason: 'failed' }
  }
}
