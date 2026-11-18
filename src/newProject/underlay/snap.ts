// The object snap of a CAD program, for the points of a plan: of a list of vertices (x, y, z in the scene, three numbers
// each), the one nearest the pointer on screen, if it is within `reach` pixels. `toScreen` says where a vertex lies on
// screen (null when it is out of view).

export interface Snapped {
  // Index of the vertex in the list (not of its first number)
  index: number
  x: number
  y: number
}

export function nearestVertex(
  vertices: ArrayLike<number>,
  toScreen: (x: number, y: number, z: number) => { x: number; y: number } | null,
  pointer: { x: number; y: number },
  reach: number
): Snapped | null {
  let best: Snapped | null = null
  let bestDistance = reach

  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const screen = toScreen(vertices[i], vertices[i + 1], vertices[i + 2])
    if (!screen) continue
    const distance = Math.hypot(screen.x - pointer.x, screen.y - pointer.y)
    if (distance < bestDistance) {
      bestDistance = distance
      best = { index: i / 3, x: screen.x, y: screen.y }
    }
  }

  return best
}

// ---- The snap of a vector PDF: corners and ends first, then the nearest point of a line ----

export type ToScreen = (x: number, y: number) => { x: number; y: number } | null

export interface SnapHit {
  // A corner or end of a line, or a point along one
  kind: 'vertex' | 'segment'
  // The point in the geometry's own units (what the click must use)
  x: number
  y: number
  // Where it lies on screen
  screen: { x: number; y: number }
}

export const VERTEX_REACH = 14
export const SEGMENT_REACH = 8

const CELL = 32
// A line that crosses more cells than this is kept in a short list of its own instead of in every cell
const MAX_CELLS = 64

const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768)

// The lines of a PDF page on screen, in a grid, so a pointer move looks at a handful of lines and not at all of them. The
// grid is built again only when the view has changed (`viewKey`): not on every pointer move.
export class SnapIndex {
  private viewKey: string | null = null
  private toScreen: ToScreen = () => null
  private vertexCells = new Map<number, number[]>()
  private segmentCells = new Map<number, number[]>()
  private longSegments: number[] = []
  // The vertices and segments on screen (NaN where out of view)
  private vertexScreen: Float64Array
  private segmentScreen: Float64Array

  private readonly segments: Float32Array
  private readonly vertices: Float32Array

  constructor(segments: Float32Array, vertices: Float32Array) {
    this.segments = segments
    this.vertices = vertices
    this.vertexScreen = new Float64Array(vertices.length)
    this.segmentScreen = new Float64Array(segments.length)
  }

  // `viewKey` changes whenever something that moves the drawing on screen does (camera, size, zoom, scroll, plan)
  prepare(toScreen: ToScreen, viewKey: string) {
    this.toScreen = toScreen
    if (viewKey === this.viewKey) return
    this.viewKey = viewKey
    this.vertexCells.clear()
    this.segmentCells.clear()
    this.longSegments = []

    const add = (cells: Map<number, number[]>, cx: number, cy: number, id: number) => {
      const key = cellKey(cx, cy)
      const list = cells.get(key)
      if (list) list.push(id)
      else cells.set(key, [id])
    }

    for (let i = 0; i < this.vertices.length; i += 2) {
      const at = toScreen(this.vertices[i], this.vertices[i + 1])
      const ok = at !== null && Number.isFinite(at.x) && Number.isFinite(at.y)
      this.vertexScreen[i] = ok ? at.x : Number.NaN
      this.vertexScreen[i + 1] = ok ? at.y : Number.NaN
      if (ok) add(this.vertexCells, Math.floor(at.x / CELL), Math.floor(at.y / CELL), i / 2)
    }

    for (let i = 0; i < this.segments.length; i += 4) {
      const a = toScreen(this.segments[i], this.segments[i + 1])
      const b = toScreen(this.segments[i + 2], this.segments[i + 3])
      const ok = a !== null && b !== null && [a.x, a.y, b.x, b.y].every(Number.isFinite)
      this.segmentScreen[i] = ok ? a.x : Number.NaN
      this.segmentScreen[i + 1] = ok ? a.y : Number.NaN
      this.segmentScreen[i + 2] = ok ? b.x : Number.NaN
      this.segmentScreen[i + 3] = ok ? b.y : Number.NaN
      if (!ok) continue

      const x0 = Math.floor((Math.min(a.x, b.x) - SEGMENT_REACH) / CELL)
      const x1 = Math.floor((Math.max(a.x, b.x) + SEGMENT_REACH) / CELL)
      const y0 = Math.floor((Math.min(a.y, b.y) - SEGMENT_REACH) / CELL)
      const y1 = Math.floor((Math.max(a.y, b.y) + SEGMENT_REACH) / CELL)
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELLS) {
        this.longSegments.push(i / 4)
        continue
      }
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) add(this.segmentCells, cx, cy, i / 4)
    }
  }

  find(pointer: { x: number; y: number }, vertexReach = VERTEX_REACH, segmentReach = SEGMENT_REACH): SnapHit | null {
    if (this.viewKey === null) return null

    // 1. A corner or end within reach: ends win, so a measured distance can be repeated
    let best = -1
    let bestDistance = vertexReach
    const reachCells = Math.ceil(vertexReach / CELL)
    const px = Math.floor(pointer.x / CELL)
    const py = Math.floor(pointer.y / CELL)
    for (let cx = px - reachCells; cx <= px + reachCells; cx++) {
      for (let cy = py - reachCells; cy <= py + reachCells; cy++) {
        for (const id of this.vertexCells.get(cellKey(cx, cy)) ?? []) {
          const distance = Math.hypot(this.vertexScreen[id * 2] - pointer.x, this.vertexScreen[id * 2 + 1] - pointer.y)
          if (distance <= bestDistance) {
            bestDistance = distance
            best = id
          }
        }
      }
    }
    if (best >= 0) {
      return {
        kind: 'vertex',
        x: this.vertices[best * 2],
        y: this.vertices[best * 2 + 1],
        screen: { x: this.vertexScreen[best * 2], y: this.vertexScreen[best * 2 + 1] },
      }
    }

    // 2. No corner near: the nearest point along a line, if the pointer is on it
    let hitId = -1
    let hitT = 0
    bestDistance = segmentReach
    const consider = (id: number) => {
      const ax = this.segmentScreen[id * 4]
      const ay = this.segmentScreen[id * 4 + 1]
      const bx = this.segmentScreen[id * 4 + 2]
      const by = this.segmentScreen[id * 4 + 3]
      if (Number.isNaN(ax)) return
      const dx = bx - ax
      const dy = by - ay
      const length2 = dx * dx + dy * dy
      if (length2 === 0) return
      // The projection stays on the segment: never beyond its ends
      const t = Math.min(1, Math.max(0, ((pointer.x - ax) * dx + (pointer.y - ay) * dy) / length2))
      const distance = Math.hypot(ax + dx * t - pointer.x, ay + dy * t - pointer.y)
      if (distance <= bestDistance) {
        bestDistance = distance
        hitId = id
        hitT = t
      }
    }
    for (const id of this.segmentCells.get(cellKey(px, py)) ?? []) consider(id)
    for (const id of this.longSegments) consider(id)

    if (hitId < 0) return null
    const s = this.segments
    const x = s[hitId * 4] + (s[hitId * 4 + 2] - s[hitId * 4]) * hitT
    const y = s[hitId * 4 + 1] + (s[hitId * 4 + 3] - s[hitId * 4 + 1]) * hitT
    // Shown where the chosen point really is on screen
    const screen = this.toScreen(x, y)
    return screen ? { kind: 'segment', x, y, screen } : null
  }
}
