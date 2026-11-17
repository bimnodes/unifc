// Shows the geometry of a huge IFC in a three.js scene while a worker is still computing it, and
// lets the user select elements in it.
//
// Batches arrive one by one; each becomes one mesh (one colour), so the model fills in progressively.
//
// Picking is done on the GPU: the scene is drawn once more, only for the pixel under the cursor,
// with every vertex coloured by the express id of its element, and the pixel is read back. That
// costs one draw and no CPU structure, which a raycast over tens of millions of triangles would.

import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshLambertMaterial,
  ShaderMaterial,
  Uint8BufferAttribute,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Material,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three'
import type { WorkerOutput } from './messages'

export interface DescribedElement {
  type: string
  name: string
}

export interface BigGeometryHandle {
  cancel: () => void
  // Resolves when every batch is in the scene; rejects when the worker fails
  done: Promise<{ elements: number }>
  // Express id of the element at a point of the canvas (CSS pixels from its top-left), 0 for none
  pick: (x: number, y: number) => number
  // Marks these elements (replacing the previous marking); returns the marking mesh, null if none shown
  select: (ids: number[]) => Mesh | null
  // While the camera moves only the biggest elements are drawn
  setMoving: (moving: boolean) => void
  describe: (id: number) => Promise<DescribedElement>
  // Where each room lies (known once `done` resolves), and how far the model sits from its own coordinates
  spaces: Map<number, Box3>
  offset: Vector3
}

export interface BigGeometryOptions {
  file: File
  scene: Scene
  renderer: WebGLRenderer
  camera: () => Camera
  // Called every time batches were added (box = everything shown so far); frame = a good moment to
  // move the camera over the model (first batch, and the end)
  onGrow: (box: Box3, frame: boolean) => void
  onProgress: (done: number, total: number) => void
}

// Share of the index buffer (biggest elements first) still drawn while the camera moves
const MOVING_SHARE = 0.3

const pickMaterial = new ShaderMaterial({
  vertexShader: `
    attribute vec4 pickId;
    varying vec4 vPickId;
    void main() {
      vPickId = pickId;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec4 vPickId;
    void main() { gl_FragColor = vPickId; }`,
  side: DoubleSide,
})

interface Piece {
  mesh: Mesh
  first: number
  count: number
}

export function loadBigGeometry({ file, scene, renderer, camera, onGrow, onProgress }: BigGeometryOptions): BigGeometryHandle {
  const worker = new Worker(new URL('./geometryWorker.ts', import.meta.url), { type: 'module' })
  const group = new Group()
  group.name = 'unifc-big-geometry'
  scene.add(group)

  const materials = new Map<string, Material>()
  const box = new Box3()
  // Where the triangles of each element are (an element can sit in several meshes: one per colour)
  const pieces = new Map<number, Piece[]>()
  const marking = new MeshLambertMaterial({ color: 0xff88ff, transparent: true, opacity: 0.6, depthTest: false, side: DoubleSide })
  let markingMesh: Mesh | null = null
  const waiting = new Map<number, (element: DescribedElement) => void>()
  let ticket = 0
  let shown = false
  const spaces = new Map<number, Box3>()
  const offset = new Vector3()

  const materialFor = ([r, g, b, a]: [number, number, number, number]) => {
    const key = `${r},${g},${b},${a}`
    let material = materials.get(key)

    if (!material) {
      material = new MeshLambertMaterial({ color: new Color(r, g, b), side: DoubleSide, transparent: a < 1, opacity: a })
      materials.set(key, material)
    }

    return material
  }

  const clearMarking = () => {
    if (markingMesh) {
      scene.remove(markingMesh)
      markingMesh.geometry.dispose()
      markingMesh = null
    }
  }

  const dispose = () => {
    worker.terminate()
    clearMarking()
    scene.remove(group)
    group.traverse(child => (child as Mesh).geometry?.dispose())
    materials.forEach(material => material.dispose())
    marking.dispose()
  }

  const done = new Promise<{ elements: number }>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<WorkerOutput>) => {
      const message = event.data

      if (message.kind === 'batch') {
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(message.positions, 3))
        geometry.setAttribute('normal', new BufferAttribute(message.normals, 3))
        geometry.setAttribute('pickId', new Uint8BufferAttribute(message.pickIds, 4, true))
        geometry.setIndex(new BufferAttribute(message.indices, 1))
        geometry.computeBoundingBox()

        const mesh = new Mesh(geometry, materialFor(message.color))
        group.add(mesh)

        for (let i = 0; i < message.pieces.length; i += 3) {
          const id = message.pieces[i]
          const list = pieces.get(id)
          const piece = { mesh, first: message.pieces[i + 1], count: message.pieces[i + 2] }
          if (list) list.push(piece)
          else pieces.set(id, [piece])
        }

        box.union(geometry.boundingBox!)
        // The first batch frames the camera at once; later ones only when asked by the caller
        onGrow(box, !shown)
        shown = true
      } else if (message.kind === 'progress') {
        onProgress(message.done, message.total)
      } else if (message.kind === 'described') {
        waiting.get(message.ticket)?.({ type: message.type, name: message.name })
        waiting.delete(message.ticket)
      } else if (message.kind === 'spaces') {
        const { boxes } = message
        for (let i = 0; i + 6 < boxes.length; i += 7) {
          spaces.set(boxes[i], new Box3(new Vector3(boxes[i + 1], boxes[i + 2], boxes[i + 3]), new Vector3(boxes[i + 4], boxes[i + 5], boxes[i + 6])))
        }
        offset.set(...message.offset)
      } else if (message.kind === 'done') {
        onGrow(box, true)
        resolve({ elements: message.elements })
      } else {
        worker.terminate()
        reject(new Error(message.message))
      }
    }

    worker.onerror = event => reject(new Error(event.message || 'Geometry worker failed'))
  })

  worker.postMessage({ kind: 'start', file, wasmPath: '/wasm/' })

  const target = new WebGLRenderTarget(1, 1)
  const pixel = new Uint8Array(4)

  return {
    cancel: () => {
      target.dispose()
      dispose()
    },
    done,
    spaces,
    offset,

    pick(x, y) {
      const view = camera() as PerspectiveCamera
      const size = renderer.getSize(new Vector2())
      const previousTarget = renderer.getRenderTarget()
      const previousBackground = renderer.getClearColor(new Color())
      const previousAlpha = renderer.getClearAlpha()

      // Only the pixel under the cursor is rendered, into a 1x1 target
      if (view.isPerspectiveCamera) view.setViewOffset(size.x, size.y, Math.floor(x), Math.floor(y), 1, 1)
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      // Meshes borrow the picking material for this one draw (and draw everything, not the moving subset)
      const meshes = group.children as Mesh[]
      const drawn = meshes.map(mesh => ({ material: mesh.material, range: { ...mesh.geometry.drawRange } }))
      meshes.forEach(mesh => {
        mesh.material = pickMaterial
        mesh.geometry.setDrawRange(0, Infinity)
      })
      renderer.render(group, view)
      meshes.forEach((mesh, i) => {
        mesh.material = drawn[i].material
        mesh.geometry.setDrawRange(drawn[i].range.start, drawn[i].range.count)
      })
      renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel)

      renderer.setRenderTarget(previousTarget)
      renderer.setClearColor(previousBackground, previousAlpha)
      if (view.isPerspectiveCamera) view.clearViewOffset()

      return (pixel[0] | (pixel[1] << 8) | (pixel[2] << 16) | (pixel[3] << 24)) >>> 0
    },

    select(ids) {
      clearMarking()

      // The marking shares the vertices of the batches and lists only the triangles of the picked elements
      const ranges = new Map<Mesh, number[]>()
      for (const id of ids) {
        for (const { mesh, first, count } of pieces.get(id) ?? []) {
          const list = ranges.get(mesh)
          if (list) list.push(first, count)
          else ranges.set(mesh, [first, count])
        }
      }
      if (ranges.size === 0) return null

      // One marking mesh per batch would be many draws: a single one needs a single vertex buffer,
      // so the picked triangles are copied out (a selection is small next to the model)
      const positions: number[] = []
      const normals: number[] = []
      const indices: number[] = []

      for (const [mesh, list] of ranges) {
        const source = mesh.geometry
        const index = source.index!.array as Uint32Array
        const position = source.getAttribute('position').array as Float32Array
        const normal = source.getAttribute('normal').array as Float32Array
        const remap = new Map<number, number>()

        for (let r = 0; r < list.length; r += 2) {
          for (let i = list[r]; i < list[r] + list[r + 1]; i++) {
            const old = index[i]
            let mapped = remap.get(old)
            if (mapped === undefined) {
              mapped = positions.length / 3
              remap.set(old, mapped)
              positions.push(position[old * 3], position[old * 3 + 1], position[old * 3 + 2])
              normals.push(normal[old * 3], normal[old * 3 + 1], normal[old * 3 + 2])
            }
            indices.push(mapped)
          }
        }
      }

      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
      geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1))
      markingMesh = new Mesh(geometry, marking)
      markingMesh.renderOrder = 2
      scene.add(markingMesh)
      return markingMesh
    },

    setMoving(moving) {
      group.children.forEach(child => {
        const geometry = (child as Mesh).geometry
        const total = geometry.index!.count
        geometry.setDrawRange(0, moving ? Math.ceil((total * MOVING_SHARE) / 3) * 3 : Infinity)
      })
    },

    describe(id) {
      return new Promise(resolve => {
        const mine = ++ticket
        waiting.set(mine, resolve)
        worker.postMessage({ kind: 'describe', ticket: mine, id })
      })
    },
  }
}
