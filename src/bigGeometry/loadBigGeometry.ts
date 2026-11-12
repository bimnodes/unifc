// Shows the geometry of a huge IFC in a three.js scene while a worker is still computing it.
// Batches arrive one by one; each becomes one mesh (one colour), so the model fills in progressively.

import { Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshLambertMaterial, type Material, type Scene } from 'three'
import type { WorkerOutput } from './messages'

export interface BigGeometryHandle {
  cancel: () => void
  // Resolves when every batch is in the scene; rejects when the worker fails
  done: Promise<{ elements: number }>
}

export interface BigGeometryOptions {
  file: File
  scene: Scene
  // Called every time batches were added (box = everything shown so far); frame = a good moment to
  // move the camera over the model (first batch, and the end)
  onGrow: (box: Box3, frame: boolean) => void
  onProgress: (done: number, total: number) => void
}

export function loadBigGeometry({ file, scene, onGrow, onProgress }: BigGeometryOptions): BigGeometryHandle {
  const worker = new Worker(new URL('./geometryWorker.ts', import.meta.url), { type: 'module' })
  const group = new Group()
  group.name = 'unifc-big-geometry'
  scene.add(group)

  const materials = new Map<string, Material>()
  const box = new Box3()
  let shown = false

  const materialFor = ([r, g, b, a]: [number, number, number, number]) => {
    const key = `${r},${g},${b},${a}`
    let material = materials.get(key)

    if (!material) {
      material = new MeshLambertMaterial({ color: new Color(r, g, b), side: DoubleSide, transparent: a < 1, opacity: a })
      materials.set(key, material)
    }

    return material
  }

  const dispose = () => {
    worker.terminate()
    scene.remove(group)
    group.traverse(child => (child as Mesh).geometry?.dispose())
    materials.forEach(material => material.dispose())
  }

  const done = new Promise<{ elements: number }>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<WorkerOutput>) => {
      const message = event.data

      if (message.kind === 'batch') {
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(message.positions, 3))
        geometry.setAttribute('normal', new BufferAttribute(message.normals, 3))
        geometry.setIndex(new BufferAttribute(message.indices, 1))
        geometry.computeBoundingBox()

        const mesh = new Mesh(geometry, materialFor(message.color))
        mesh.userData.pieces = message.pieces
        mesh.frustumCulled = true
        group.add(mesh)
        box.union(geometry.boundingBox!)
        // The first batch frames the camera at once; later ones only when asked by the caller
        onGrow(box, !shown)
        shown = true
      } else if (message.kind === 'progress') {
        onProgress(message.done, message.total)
      } else if (message.kind === 'done') {
        onGrow(box, true)
        worker.onmessage = null
        resolve({ elements: message.elements })
      } else {
        worker.terminate()
        reject(new Error(message.message))
      }
    }

    worker.onerror = event => reject(new Error(event.message || 'Geometry worker failed'))
  })

  worker.postMessage({ file, wasmPath: '/wasm/' })

  return { cancel: dispose, done }
}
