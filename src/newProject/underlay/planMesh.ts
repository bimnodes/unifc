// A background plan as a flat picture in a three.js scene: lying on its floor, at its scale, with its
// lower-left corner where the user put it. Shared by the journey's preview and the editor.

import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { renderPlan } from './planRender.ts'

// A plan placed on a floor that exists: the elevation is that floor's, in metres
export interface ResolvedPlan {
  file: File
  page: number | null
  // Metres per drawing unit
  scale: number
  // Metres east and north of the floor origin
  offset: { x: number; y: number }
  elevation: number
}

export async function buildPlanMesh(plan: ResolvedPlan): Promise<Mesh> {
  const image = await renderPlan(plan.file, plan.page)
  const width = image.width * plan.scale
  const height = image.height * plan.scale

  const texture = new CanvasTexture(image.canvas)
  const mesh = new Mesh(
    new PlaneGeometry(width, height),
    new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false })
  )

  // Flat, with the drawing's up pointing north (the scene's -z)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(plan.offset.x + width / 2, plan.elevation + 0.03, -(plan.offset.y + height / 2))
  mesh.name = 'unifc-plan'
  return mesh
}

export function disposePlanMesh(mesh: Mesh) {
  mesh.geometry.dispose()
  const material = mesh.material as MeshBasicMaterial
  material.map?.dispose()
  material.dispose()
}
