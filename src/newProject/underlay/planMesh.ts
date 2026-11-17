// A background plan as a flat picture in a three.js scene: lying on its floor, at its scale, with its
// lower-left corner where the user put it. Shared by the journey's preview and the editor.

import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { renderPlan } from './planRender.ts'

// A plan placed on a floor that exists: the elevation is that floor's, in metres
export interface ResolvedPlan {
  // Id of the plan reference in the IFC, when it has one (to tell which plan a click landed on)
  id?: string
  file: File
  page: number | null
  // Metres per drawing unit
  scale: number
  // Metres east and north of the floor origin
  offset: { x: number; y: number }
  elevation: number
}

// The picture itself, at the size of the drawing (one unit = one metre until placePlanMesh scales it)
export async function buildPlanMesh(plan: ResolvedPlan): Promise<Mesh> {
  const image = await renderPlan(plan.file, plan.page)
  const texture = new CanvasTexture(image.canvas)
  const mesh = new Mesh(
    new PlaneGeometry(image.width, image.height),
    new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false })
  )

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
  mesh.geometry.dispose()
  const material = mesh.material as MeshBasicMaterial
  material.map?.dispose()
  material.dispose()
}
