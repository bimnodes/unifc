// 3D, a Raum isolated: which walls of the Ebene bound it. A wall bounds a Raum when its outline touches the Raum's (the walls are found between the Räume and the perimeter, so they lie against the outlines).
// Pure geometry, in metres east and north of the point 0,0.
import { pointInPolygon, type Pt } from './roomDetect.ts'
import type { LevelGeometry } from './levelGroup3d.ts'

// How far apart two outlines may be and still touch (the outlines come from a raster of the plan)
const TOUCH = 0.05

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
function pointToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length2 = dx * dx + dy * dy
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
function segmentDistance(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0
  return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b))
}

export function touches(wall: readonly Pt[], outline: readonly Pt[], tolerance = TOUCH): boolean {
  if (wall.length < 3 || outline.length < 3) return false
  for (let i = 0; i < wall.length; i++) {
    for (let j = 0; j < outline.length; j++) {
      if (segmentDistance(wall[i], wall[(i + 1) % wall.length], outline[j], outline[(j + 1) % outline.length]) <= tolerance) return true
    }
  }
  // One inside the other, with no edges meeting
  return pointInPolygon(wall[0], outline) || pointInPolygon(outline[0], wall)
}

// 3D, a Raum isolated: its walls as ONE closed box. The Raum's outline is the inside of the box; the outside is the outline pushed out, edge by edge, by the thickness of the wall that lies against that edge
// (the corners are mitred, so the walls meet with no step and no seam). A wall is a rectangle; an edge of the outline lies against it when it runs along one of its faces. The outline is made counter-clockwise.
// The solids of the box: the whole box is one (outer outline with the Raum's outline as a hole); where a kind of wall is hidden the box is open there and every run of wall that is left is its own solid
export interface RoomRing {
  shapes: { outer: Pt[]; hole?: Pt[] }[]
}
// Where an edge with no wall against it still gets a sliver of wall, so that the box is closed
const SLIVER = 0.02

type Kind = 'exterior' | 'interior'

// The edges of the outline (counter-clockwise), how far the wall against each reaches outwards, and of which kind that wall is; an edge with no wall has none
function analyse(outline: readonly Pt[], levels: readonly LevelGeometry[], tolerance: number) {
  const area = outline.reduce((sum, p, i) => sum + (p.x * outline[(i + 1) % outline.length].y - outline[(i + 1) % outline.length].x * p.y), 0)
  const hole = area >= 0 ? outline.slice() : outline.slice().reverse()
  const count = hole.length
  const edges = hole.map((a, i) => {
    const b = hole[(i + 1) % count]
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { a, b, length, dir: { x: (b.x - a.x) / length, y: (b.y - a.y) / length }, normal: { x: (b.y - a.y) / length, y: -(b.x - a.x) / length } }
  })
  const depth = edges.map(() => 0)
  const kind: (Kind | null)[] = edges.map(() => null)
  for (const level of levels) {
    for (const wall of level.walls) {
      const corners = wall.corners
      if (corners.length !== 4 || !touches(corners, hole)) continue
      const long = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y) >= Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y)
        ? { x: corners[1].x - corners[0].x, y: corners[1].y - corners[0].y }
        : { x: corners[2].x - corners[1].x, y: corners[2].y - corners[1].y }
      const length = Math.hypot(long.x, long.y)
      if (length === 0) continue
      const u = { x: long.x / length, y: long.y / length }
      const v = { x: -u.y, y: u.x }
      const along = (p: Pt) => p.x * u.x + p.y * u.y
      const across = (p: Pt) => p.x * v.x + p.y * v.y
      const us = corners.map(along)
      const vs = corners.map(across)
      const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs)
      edges.forEach((edge, i) => {
        const ua = along(edge.a), ub = along(edge.b), va = across(edge.a), vb = across(edge.b)
        if (Math.abs(ub - ua) < 0.9 * edge.length) return
        if (va < v0 - tolerance || va > v1 + tolerance || vb < v0 - tolerance || vb > v1 + tolerance) return
        if (Math.min(u1, Math.max(ua, ub)) - Math.max(u0, Math.min(ua, ub)) <= 0.01) return
        // How far the wall reaches outwards from the edge: to its far face
        const far = Math.max(...corners.map(c => (c.x - edge.a.x) * edge.normal.x + (c.y - edge.a.y) * edge.normal.y))
        if (far > depth[i]) {
          depth[i] = far
          kind[i] = wall.exterior ? 'exterior' : 'interior'
        }
      })
    }
  }
  return { hole, edges, depth, kind }
}

// Which kinds of wall the Raum has against it
export function roomWallKinds(outline: readonly Pt[], levels: readonly LevelGeometry[], tolerance = 0.1): { exterior: boolean; interior: boolean } {
  if (outline.length < 3) return { exterior: false, interior: false }
  const { kind } = analyse(outline, levels, tolerance)
  return { exterior: kind.includes('exterior'), interior: kind.includes('interior') }
}

// `hidden`: the kinds of wall that are not shown; the edges they stand on shrink to a sliver, the rest of the box stays as it is
export function roomRing(outline: readonly Pt[], levels: readonly LevelGeometry[], hidden: { exterior?: boolean; interior?: boolean } = {}, tolerance = 0.1): RoomRing | null {
  if (outline.length < 3) return null
  const { hole, edges, depth: reach, kind } = analyse(outline, levels, tolerance)
  const count = hole.length
  // A hidden kind leaves no wall at all; an edge with no wall against it gets a sliver, so that the box is closed there
  const visible = kind.map(k => !(k && hidden[k]))
  const depth = reach.map((value, i) => (!visible[i] ? 0 : kind[i] ? Math.max(value, SLIVER) : SLIVER))
  if (!kind.some((k, i) => k && visible[i])) return null
  const outer = hole.map((p, i) => {
    const before = edges[(i - 1 + count) % count]
    const after = edges[i]
    const d1 = depth[(i - 1 + count) % count]
    const d2 = depth[i]
    const q1 = { x: p.x + before.normal.x * d1, y: p.y + before.normal.y * d1 }
    const q2 = { x: p.x + after.normal.x * d2, y: p.y + after.normal.y * d2 }
    const c = before.dir.x * after.dir.y - before.dir.y * after.dir.x
    if (Math.abs(c) < 1e-9) return q1
    const s = ((q2.x - q1.x) * after.dir.y - (q2.y - q1.y) * after.dir.x) / c
    const point = { x: q1.x + s * before.dir.x, y: q1.y + s * before.dir.y }
    // A very sharp corner would throw the mitre far out: it is cut back
    return Math.hypot(point.x - p.x, point.y - p.y) > 4 * Math.max(d1, d2) ? q1 : point
  })
  if (visible.every(Boolean)) return { shapes: [{ outer, hole }] }
  // Open box: each run of visible edges is a strip between the outer points and the outline's points
  const shapes: { outer: Pt[] }[] = []
  for (let start = 0; start < count; start++) {
    if (!visible[start] || visible[(start - 1 + count) % count]) continue
    let end = start
    while (visible[(end + 1) % count]) end++
    const through = Array.from({ length: end - start + 2 }, (_, k) => (start + k) % count)
    shapes.push({ outer: [...through.map(k => outer[k]), ...through.map(k => hole[k]).reverse()] })
  }
  return { shapes }
}
