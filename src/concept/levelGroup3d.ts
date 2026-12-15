// P2.0 prototype: what the 3D view of an Ebene draws of its structure (the Räume are left out): the walls as grey boxes (darker the outer ones, with their edges) and the perimeter as a red line.
import { BufferGeometry, DoubleSide, EdgesGeometry, ExtrudeGeometry, Group, LineBasicMaterial, LineLoop, LineSegments, Mesh, MeshLambertMaterial, Plane, Shape, Vector2, Vector3 } from 'three'

// Elevation and height in metres; the corners in metres east and north of the point 0,0 of the Ebene
export interface LevelGeometry {
  // The Ebene's row, to say which walls are meant
  id: string
  elevation: number
  height: number
  walls: { corners: { x: number; y: number }[]; exterior: boolean }[]
  perimeter?: { x: number; y: number }[]
}

// The key of a wall: its Ebene and its place in the Ebene's list of walls
export const wallKey = (levelId: string, index: number): string => `${levelId}#${index}`

export function buildLevelGroup(levels: readonly LevelGeometry[]): { group: Group; dispose: () => void; setSelected: (keys: ReadonlySet<string>) => void; setClip: (planes: Plane[]) => void } {
  const group = new Group()
  const disposables: { dispose: () => void }[] = []
  // Both sides of a face are drawn, so a wall never looks hollow. The faces are pushed back a little so that the edges drawn on them are always in front
  const face = { side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }
  const outer = new MeshLambertMaterial({ color: 0x4a5261, ...face })
  const inner = new MeshLambertMaterial({ color: 0x768191, ...face })
  const edge = new LineBasicMaterial({ color: 0x0b0d12 })
  const red = new LineBasicMaterial({ color: 0xe11d1d })
  const picked = new MeshLambertMaterial({ color: 0xf59e0b, ...face })
  disposables.push(outer, inner, edge, red, picked)
  const walls: { mesh: Mesh; key: string; plain: MeshLambertMaterial }[] = []
  for (const level of levels) {
    level.walls.forEach((wall, index) => {
      const shape = new Shape(wall.corners.map(p => new Vector2(p.x, p.y)))
      const geo = new ExtrudeGeometry(shape, { depth: Math.max(level.height - 0.004, 0.1), bevelEnabled: false })
      // Extruded along z from the shape in x, y: turned so that z is up and y is south (the plan's north is -z)
      geo.rotateX(-Math.PI / 2)
      geo.translate(0, level.elevation, 0)
      const edges = new EdgesGeometry(geo, 20)
      disposables.push(geo, edges)
      const mesh = new Mesh(geo, wall.exterior ? outer : inner)
      mesh.userData.wall = wallKey(level.id, index)
      walls.push({ mesh, key: wallKey(level.id, index), plain: wall.exterior ? outer : inner })
      group.add(mesh, new LineSegments(edges, edge))
    })
    if (level.perimeter && level.perimeter.length >= 3) {
      const geo = new BufferGeometry().setFromPoints(level.perimeter.map(p => new Vector3(p.x, level.elevation, -p.y)))
      disposables.push(geo)
      group.add(new LineLoop(geo, red))
    }
  }
  const setSelected = (keys: ReadonlySet<string>) => {
    for (const wall of walls) wall.mesh.material = keys.has(wall.key) ? picked : wall.plain
  }
  // The vertical cut: nothing outside the planes is drawn (every material of the group, the one of a selected wall too)
  const setClip = (planes: Plane[]) => {
    for (const material of [outer, inner, edge, red, picked]) material.clippingPlanes = planes
  }
  return { group, dispose: () => disposables.forEach(item => item.dispose()), setSelected, setClip }
}
