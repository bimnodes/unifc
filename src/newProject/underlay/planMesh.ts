// A background plan as a flat picture in a three.js scene: lying on its floor, at its scale, with its
// lower-left corner where the user put it. Shared by the journey's preview and the editor.

import { BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { renderPlan } from './planRender.ts'

// A plan placed on a floor that exists: the elevation is that floor's, in metres
export interface ResolvedPlan {
  // Id of the plan reference in the IFC, when it has one (to tell which plan a click landed on)
  id?: string
  // D-C1: the permanent Identification of the plan reference and the SHA-256 of the bytes it expects (absent: a plan for the session only, or an older caller). The editor matches the plan to
  // its reference by these, never by the file name.
  identification?: string
  sha256?: string
  file: File
  page: number | null
  // Metres per drawing unit
  scale: number
  // Metres east and north of the floor origin
  offset: { x: number; y: number }
  elevation: number
}

// The picture of a plan as a texture. Seen at a slant (a perspective view) a flat texture is smeared; anisotropic filtering keeps
// its lines readable (three never asks the card for more than it can do)
function sharpTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas)
  texture.anisotropy = 8
  return texture
}

// The picture itself, at the size of the drawing (one unit = one metre until placePlanMesh scales it)
export async function buildPlanMesh(plan: ResolvedPlan): Promise<Mesh> {
  const image = await renderPlan(plan.file, plan.page)
  // A PDF is a picture. A DXF or DWG is drawn as its lines instead: the plane stays (it gives the plan its size and
  // is what a click lands on) but shows nothing, and the lines on it stay sharp however far the view zooms in.
  const vector = image.segments !== undefined && image.segments.length > 0
  const mesh = new Mesh(
    new PlaneGeometry(image.width, image.height),
    vector
      ? new MeshBasicMaterial({ transparent: true, opacity: 0, side: DoubleSide, depthWrite: false })
      : new MeshBasicMaterial({ map: sharpTexture(image.canvas), transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false })
  )

  if (vector && image.segments) {
    const positions = new Float32Array((image.segments.length / 2) * 3)
    for (let i = 0, j = 0; i < image.segments.length; i += 2, j += 3) {
      positions[j] = image.segments[i] - image.width / 2
      positions[j + 1] = image.segments[i + 1] - image.height / 2
      positions[j + 2] = 0
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    const lines = new LineSegments(geometry, new LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.9, depthWrite: false }))
    lines.name = 'unifc-plan-lines'
    // A click is for the plane: the lines are only to look at
    lines.raycast = () => {}
    mesh.add(lines)
  }

  // Flat, with the drawing's up pointing north (the scene's -z)
  mesh.rotation.x = -Math.PI / 2
  mesh.name = 'unifc-plan'
  mesh.userData = { width: image.width, height: image.height }
  placePlanMesh(mesh, plan)
  return mesh
}

// Scale, floor and position of a plan already built: moving it does not draw it again
export function placePlanMesh(mesh: Mesh, plan: ResolvedPlan) {
  const { width, height } = mesh.userData as { width: number; height: number }
  mesh.scale.set(plan.scale, plan.scale, 1)
  mesh.position.set(plan.offset.x + (width * plan.scale) / 2, plan.elevation + 0.03, -(plan.offset.y + (height * plan.scale) / 2))
}

// Plans are told apart by file and page, so a new file with an old name is a new plan
const ids = new WeakMap<object, number>()
let counter = 0
export function planKey(plan: ResolvedPlan): string {
  if (!ids.has(plan.file)) ids.set(plan.file, ++counter)
  return `${ids.get(plan.file)}|${plan.page ?? 0}`
}

export function disposePlanMesh(mesh: Mesh) {
  for (const child of mesh.children) {
    if (child instanceof LineSegments) {
      child.geometry.dispose()
      ;(child.material as LineBasicMaterial).dispose()
    }
  }
  mesh.geometry.dispose()
  const material = mesh.material as MeshBasicMaterial
  material.map?.dispose()
  material.dispose()
}
