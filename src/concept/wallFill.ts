// P2.0 prototype: the walls of an Ebene, found as the gap between the perimeter of the building (outer face of its outer walls) and the outlines of its Räume (their inner faces).
// Wall = perimeter minus the union of the rooms. Pure: metres in, metres out.
//
// The plane is turned so that the longest side of the perimeter is horizontal, the coordinates of all the corners that are closer than SNAP are made one (the faces of one wall are never
// exactly in line), and the lines through every corner cut the plane into cells. A cell inside the perimeter and in no room is wall. The cells are joined into the fewest rectangles, rectangles that
// meet along a whole side are joined again, and every rectangle is one wall: its short side is the thickness, its long side the length. A rectangle thicker than MAX_THICK is not a wall but
// a part of the plan that has no room yet (stairs, shaft, a room not placed): it is counted and left out, never filled.
import { pointInPolygon, type Pt } from './roomDetect.ts'

export const SNAP = 0.03
export const MIN_THICK = 0.04
export const MAX_THICK = 0.8
// Anything shorter than this is a crumb left by two faces that do not line up
export const MIN_LENGTH = 0.1

export interface WallPiece {
  // Four corners, counter-clockwise, in metres east and north of the point 0,0 of the Ebene
  corners: Pt[]
  // Touches the outside of the building (a side of it lies on the perimeter)
  exterior: boolean
  // Metres, to the centimetre
  thickness: number
  length: number
}

export interface WallFill {
  walls: WallPiece[]
  // Areas of wall-less plan that were too thick to be a wall (m²): what is left to place a room in
  unfilled: number
}

const turn = (p: Pt, cos: number, sin: number): Pt => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos })

// The values closer than `tol` (chained) become one value (their mean); returns the sorted distinct values and a function that maps any of the inputs to its value
function cluster(values: number[], tol: number): { levels: number[]; of: (v: number) => number } {
  const sorted = [...values].sort((a, b) => a - b)
  const levels: number[] = []
  const bounds: number[] = []
  let group: number[] = []
  const flush = () => {
    if (group.length === 0) return
    levels.push(group.reduce((s, v) => s + v, 0) / group.length)
    bounds.push(group[group.length - 1])
    group = []
  }
  for (const value of sorted) {
    if (group.length > 0 && value - group[group.length - 1] > tol) flush()
    group.push(value)
  }
  flush()
  return {
    levels,
    of: v => {
      let lo = 0
      let hi = bounds.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (bounds[mid] >= v) hi = mid
        else lo = mid + 1
      }
      return levels[lo]
    },
  }
}

interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
}

// Cells (true = wall) covered by the fewest rectangles of two tries: runs along x first, runs along y first
function cover(wall: boolean[][], columns: number, rows: number): Array<[number, number, number, number]> {
  const attempt = (alongX: boolean) => {
    const used = wall.map(row => row.map(() => false))
    const free = (i: number, j: number) => i < columns && j < rows && wall[j][i] && !used[j][i]
    const out: Array<[number, number, number, number]> = []
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        if (!free(i, j)) continue
        let i1 = i
        let j1 = j
        if (alongX) {
          while (free(i1 + 1, j)) i1++
          while (j1 + 1 < rows && Array.from({ length: i1 - i + 1 }, (_, k) => i + k).every(k => free(k, j1 + 1))) j1++
        } else {
          while (free(i, j1 + 1)) j1++
          while (i1 + 1 < columns && Array.from({ length: j1 - j + 1 }, (_, k) => j + k).every(k => free(i1 + 1, k))) i1++
        }
        for (let b = j; b <= j1; b++) for (let a = i; a <= i1; a++) used[b][a] = true
        out.push([i, j, i1 + 1, j1 + 1])
      }
    }
    return out
  }
  const a = attempt(true)
  const b = attempt(false)
  return b.length < a.length ? b : a
}

// Two rectangles that share a whole side become one, until none does
function join(rects: Rect[]): Rect[] {
  const list = [...rects]
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-6
  for (let again = true; again; ) {
    again = false
    outer: for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const p = list[a]
        const q = list[b]
        const sideBySide = same(p.y0, q.y0) && same(p.y1, q.y1) && (same(p.x1, q.x0) || same(q.x1, p.x0))
        const stacked = same(p.x0, q.x0) && same(p.x1, q.x1) && (same(p.y1, q.y0) || same(q.y1, p.y0))
        if (!sideBySide && !stacked) continue
        list[a] = { x0: Math.min(p.x0, q.x0), x1: Math.max(p.x1, q.x1), y0: Math.min(p.y0, q.y0), y1: Math.max(p.y1, q.y1) }
        list.splice(b, 1)
        again = true
        break outer
      }
    }
  }
  return list
}

export function fillWalls(perimeter: readonly Pt[], rooms: readonly (readonly Pt[])[]): WallFill {
  const empty: WallFill = { walls: [], unfilled: 0 }
  if (perimeter.length < 3) return empty
  const roomRings = rooms.filter(ring => ring.length >= 3)
  if (roomRings.length === 0) return empty

  // Turn the plane so that the longest side of the perimeter lies along x
  let longest = 0
  let angle = 0
  perimeter.forEach((p, i) => {
    const q = perimeter[(i + 1) % perimeter.length]
    const length = Math.hypot(q.x - p.x, q.y - p.y)
    if (length > longest) {
      longest = length
      angle = Math.atan2(q.y - p.y, q.x - p.x)
    }
  })
  const cos = Math.cos(-angle)
  const sin = Math.sin(-angle)
  const back = (p: Pt): Pt => turn(p, Math.cos(angle), Math.sin(angle))

  const turnedPerimeter = perimeter.map(p => turn(p, cos, sin))
  const turnedRooms = roomRings.map(ring => ring.map(p => turn(p, cos, sin)))
  const all = [...turnedPerimeter, ...turnedRooms.flat()]
  const xs = cluster(all.map(p => p.x), SNAP)
  const ys = cluster(all.map(p => p.y), SNAP)
  const snap = (p: Pt): Pt => ({ x: xs.of(p.x), y: ys.of(p.y) })
  const outer = turnedPerimeter.map(snap)
  const inner = turnedRooms.map(ring => ring.map(snap))

  const columns = xs.levels.length - 1
  const rows = ys.levels.length - 1
  if (columns < 1 || rows < 1) return empty
  const inside: boolean[][] = []
  const wall: boolean[][] = []
  for (let j = 0; j < rows; j++) {
    const line: boolean[] = []
    const inLine: boolean[] = []
    for (let i = 0; i < columns; i++) {
      const centre = { x: (xs.levels[i] + xs.levels[i + 1]) / 2, y: (ys.levels[j] + ys.levels[j + 1]) / 2 }
      const within = pointInPolygon(centre, outer)
      inLine.push(within)
      line.push(within && !inner.some(ring => pointInPolygon(centre, ring)))
    }
    inside.push(inLine)
    wall.push(line)
  }
  // A wall cell with the outside of the building next to it belongs to an outer wall; the others to inner walls. Each kind is covered on its own, so an inner wall stops at the outer wall
  const outside = (i: number, j: number) => i < 0 || j < 0 || i >= columns || j >= rows || !inside[j][i]
  const touchesOutside = (i: number, j: number) => outside(i - 1, j) || outside(i + 1, j) || outside(i, j - 1) || outside(i, j + 1)
  const layers = [true, false].map(isExterior => ({ isExterior, cells: wall.map((line, j) => line.map((on, i) => on && touchesOutside(i, j) === isExterior)) }))

  const walls: WallPiece[] = []
  let unfilled = 0
  for (const { isExterior, cells } of layers) {
    const rects = join(cover(cells, columns, rows).map(([i0, j0, i1, j1]) => ({ x0: xs.levels[i0], x1: xs.levels[i1], y0: ys.levels[j0], y1: ys.levels[j1] })))
    for (const r of rects) {
      const width = r.x1 - r.x0
      const height = r.y1 - r.y0
      const thickness = Math.min(width, height)
      const length = Math.max(width, height)
      if (thickness > MAX_THICK) {
        unfilled += width * height
        continue
      }
      if (thickness < MIN_THICK || length < MIN_LENGTH) continue
      walls.push({
        corners: [back({ x: r.x0, y: r.y0 }), back({ x: r.x1, y: r.y0 }), back({ x: r.x1, y: r.y1 }), back({ x: r.x0, y: r.y1 })],
        exterior: isExterior,
        thickness: Math.round(thickness * 100) / 100,
        length: Math.round(length * 100) / 100,
      })
    }
  }
  return { walls, unfilled: Math.round(unfilled * 100) / 100 }
}
