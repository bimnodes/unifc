// P2.0 prototype: what the 3D view of an Ebene draws of its structure (the Räume are left out): the walls as grey boxes (darker the outer ones, with their edges) and the perimeter as a red line.
import { BufferGeometry, DoubleSide, EdgesGeometry, ExtrudeGeometry, Group, LineBasicMaterial, LineLoop, LineSegments, Mesh, MeshLambertMaterial, Path, Plane, Shape, Vector2, Vector3 } from 'three'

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

// Which walls and perimeters are drawn (the eye menu): the others are not rendered and cannot be picked
export interface ShownRule {
  wall: (levelId: string, exterior: boolean, key: string) => boolean
  perimeter: (levelId: string) => boolean
}

export function buildLevelGroup(levels: readonly LevelGeometry[]): { group: Group; dispose: () => void; setSelected: (keys: ReadonlySet<string>) => void; setClip: (planes: Plane[]) => void; setShown: (rule: ShownRule) => void; setRing: (ring: { shapes: { outer: { x: number; y: number }[]; hole?: { x: number; y: number }[] }[] } | null, levelId?: string | null) => void } {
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
  // The geometry of a wall, for one or several outlines (a wall cut down to the pieces against a Raum has several)
  const solid = (level: LevelGeometry, outlines: readonly { x: number; y: number }[][]) => {
    const geo = new ExtrudeGeometry(outlines.map(corners => new Shape(corners.map(p => new Vector2(p.x, p.y)))), { depth: Math.max(level.height - 0.004, 0.1), bevelEnabled: false })
    // Extruded along z from the shape in x, y: turned so that z is up and y is south (the plan's north is -z)
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, level.elevation, 0)
    return { geo, edges: new EdgesGeometry(geo, 20) }
  }
  const walls: { mesh: Mesh; edges: LineSegments; levelId: string; exterior: boolean; key: string; plain: MeshLambertMaterial}[] = []
  const outlines: { line: LineLoop; levelId: string }[] = []
  for (const level of levels) {
    level.walls.forEach((wall, index) => {
      const { geo, edges } = solid(level, [wall.corners])
      disposables.push(geo, edges)
      const mesh = new Mesh(geo, wall.exterior ? outer : inner)
      mesh.userData.wall = wallKey(level.id, index)
      const lines = new LineSegments(edges, edge)
      walls.push({ mesh, edges: lines, levelId: level.id, exterior: wall.exterior, key: wallKey(level.id, index), plain: wall.exterior ? outer : inner })
      group.add(mesh, lines)
    })
    if (level.perimeter && level.perimeter.length >= 3) {
      const geo = new BufferGeometry().setFromPoints(level.perimeter.map(p => new Vector3(p.x, level.elevation, -p.y)))
      disposables.push(geo)
      const line = new LineLoop(geo, red)
      outlines.push({ line, levelId: level.id })
      group.add(line)
    }
  }
  const setSelected = (keys: ReadonlySet<string>) => {
    for (const wall of walls) wall.mesh.material = keys.has(wall.key) ? picked : wall.plain
  }
  const setShown = (rule: ShownRule) => {
    for (const wall of walls) wall.mesh.visible = wall.edges.visible = rule.wall(wall.levelId, wall.exterior, wall.key)
    for (const outline of outlines) outline.line.visible = rule.perimeter(outline.levelId)
  }
  // 3D, a Raum isolated: its walls are drawn as one closed box (a single solid, outer outline with the Raum's outline as a hole: no seams at the corners); null puts it away. The box stands on its own Ebene (the first one when none is said).
  let ring: { mesh: Mesh; lines: LineSegments; geo: BufferGeometry; edges: BufferGeometry } | null = null
  const setRing = (outlines: { shapes: { outer: { x: number; y: number }[]; hole?: { x: number; y: number }[] }[] } | null, levelId?: string | null) => {
    if (ring) {
      group.remove(ring.mesh, ring.lines)
      ring.geo.dispose()
      ring.edges.dispose()
      ring = null
    }
    const level = (levelId ? levels.find(item => item.id === levelId) : undefined) ?? levels[0]
    if (!outlines || !level) return
    const shapes = outlines.shapes.map(item => {
      const shape = new Shape(item.outer.map(p => new Vector2(p.x, p.y)))
      if (item.hole) shape.holes.push(new Path(item.hole.map(p => new Vector2(p.x, p.y))))
      return shape
    })
    const geo = new ExtrudeGeometry(shapes, { depth: Math.max(level.height - 0.004, 0.1), bevelEnabled: false })
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, level.elevation, 0)
    const edges = new EdgesGeometry(geo, 20)
    const mesh = new Mesh(geo, inner)
    const lines = new LineSegments(edges, edge)
    group.add(mesh, lines)
    ring = { mesh, lines, geo, edges }
  }
  // The vertical cut: nothing outside the planes is drawn (every material of the group, the one of a selected wall too)
  const setClip = (planes: Plane[]) => {
    for (const material of [outer, inner, edge, red, picked]) material.clippingPlanes = planes
  }
  return { group, dispose: () => { disposables.forEach(item => item.dispose()); setRing(null) }, setSelected, setClip, setShown, setRing }
}
