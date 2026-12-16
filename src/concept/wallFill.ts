// Walls of an Ebene from its perimeter and its Räume. Self-contained: pure (metres in, metres out), no React, no IFC; the only caller is the «Create walls» button (PlanRooms.tsx) and the only
// thing it imports is the point-in-polygon test. Writing the walls to the IFC is spatialIfc.ts; drawing them is levelGroup3d.ts (3D) and PlanRooms.tsx (plan).
//
// Idea: wall = perimeter (outer face of the outer walls) minus the union of the rooms (their inner faces). The thickness of a wall is the real distance between the outlines; nothing is invented.
//
// Steps of fillWalls:
//  1. Turn the plane so that the longest side of the perimeter is horizontal (a turned building gives the same walls).
//  2. Snap: coordinates closer than SNAP (3 cm) become one, because the faces of one wall are never exactly in line.
//  3. Grid: the lines through every corner of the perimeter and the rooms cut the plane into cells. A cell inside the perimeter and in no room is wall.
//  4. Outer or inner: a wall cell with the outside of the building next to it is outer; so are the cells inwards from it while they keep wall beside them (an outer wall that is thicker than one cell
//     because the rooms along it are not in line). The rest is inner. Both kinds are cut on their own, so an inner wall stops at the outer wall.
//  5. Slabs (`slabs`): each kind is cut into pieces that cross the whole thickness of a wall and are cut only along its length, so a wall that gets thicker on one stretch is one wall per stretch and
//     never two strips side by side. Each cell goes with the way its longer run of cells goes (along x or along y). Pieces that share a whole side are joined (`join`).
//  6. Filter: every piece is a wall, its short side the thickness and its long side the length. A piece thicker than MAX_THICK (MAX_THICK_EXTERIOR for an outer one: the perimeter may step out)
//     is not a wall but a part of the plan with no room yet (stairs, shaft, a room not placed): it is counted in `unfilled` and left empty. Crumbs (MIN_THICK, MIN_LENGTH) are dropped.
//
// Limits: only orthogonal walls (a slanted one comes out as steps); a wall is not recalculated when a room changes (remove and create again). Tests: wallFill.test.ts.
import { pointInPolygon, type Pt } from './roomDetect.ts'

export const SNAP = 0.03
// Thinner than this is a crumb, not a wall (m)
export const MIN_THICK = 0.04
// Thicker than this (m) an inner piece is a part of the plan with no room, not a wall
export const MAX_THICK = 0.8
// An outer wall may be thicker where the perimeter steps out (a bay, a niche): there the gap still gets one wall
export const MAX_THICK_EXTERIOR = 2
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

// Cells (true = wall) cut into slabs that cross the whole thickness of the wall: the cells are taken in runs across the wall (one column of cells for a wall that runs along x, one row for a wall
// that runs along y) and neighbouring runs that are exactly equal are joined along the wall. A wall that is thicker on one stretch than on another gives one slab per stretch, never two strips side by side
function slabs(cells: boolean[][], columns: number, rows: number, acrossRows: boolean): Array<[number, number, number, number]> {
  // Lines along the wall (columns when the wall runs along x), cells across it
  const lines = acrossRows ? rows : columns
  const depth = acrossRows ? columns : rows
  const on = (line: number, k: number) => (acrossRows ? cells[line][k] : cells[k][line])
  const runsOf = (line: number): Array<[number, number]> => {
    const out: Array<[number, number]> = []
    for (let k = 0; k < depth; k++) {
      if (!on(line, k)) continue
      let end = k
      while (end + 1 < depth && on(line, end + 1)) end++
      out.push([k, end + 1])
      k = end
    }
    return out
  }
  const all = Array.from({ length: lines }, (_, line) => runsOf(line))
  const used = new Set<string>()
  const out: Array<[number, number, number, number]> = []
  for (let line = 0; line < lines; line++) {
    for (const [k0, k1] of all[line]) {
      if (used.has(`${line}:${k0}`)) continue
      let end = line
      while (end + 1 < lines && all[end + 1].some(([a, b]) => a === k0 && b === k1)) {
        end++
        used.add(`${end}:${k0}`)
      }
      out.push(acrossRows ? [k0, line, k1, end + 1] : [line, k0, end + 1, k1])
    }
  }
  return out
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
  // An outer wall is often thicker than one cell (the faces of the rooms along it are not in line), so its deeper cells touch no outside. They are part of the same wall: from a cell of the outer wall
  // we go inwards, cell by cell, while the next cell is wall and has wall beside it (a wall that starts there, a T, has rooms on both sides and is left as an inner wall)
  const exteriorCell = wall.map((line, j) => line.map((on, i) => on && touchesOutside(i, j)))
  const isWall = (i: number, j: number) => i >= 0 && j >= 0 && i < columns && j < rows && wall[j][i]
  for (let grew = true; grew; ) {
    grew = false
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        if (!wall[j][i] || exteriorCell[j][i]) continue
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const fi = i - di
          const fj = j - dj
          if (fi < 0 || fj < 0 || fi >= columns || fj >= rows || !exteriorCell[fj][fi]) continue
          // The sides of the step: perpendicular to the way in
          if (isWall(i + dj, j + di) || isWall(i - dj, j - di)) {
            exteriorCell[j][i] = true
            grew = true
            break
          }
        }
      }
    }
  }
  const layers = [true, false].map(isExterior => ({ isExterior, cells: wall.map((line, j) => line.map((on, i) => on && exteriorCell[j][i] === isExterior)) }))

  const walls: WallPiece[] = []
  let unfilled = 0
  for (const { isExterior, cells } of layers) {
    // Each cell belongs to the wall that runs the way its longer run of cells goes: along x or along y
    const runX = (i: number, j: number) => { let a = i; let b = i; while (a > 0 && cells[j][a - 1]) a--; while (b + 1 < columns && cells[j][b + 1]) b++; return xs.levels[b + 1] - xs.levels[a] }
    const runY = (i: number, j: number) => { let a = j; let b = j; while (a > 0 && cells[a - 1][i]) a--; while (b + 1 < rows && cells[b + 1][i]) b++; return ys.levels[b + 1] - ys.levels[a] }
    const alongX = cells.map((line, j) => line.map((on, i) => on && runX(i, j) >= runY(i, j)))
    const alongY = cells.map((line, j) => line.map((on, i) => on && !alongX[j][i]))
    const cut = [...slabs(alongX, columns, rows, false), ...slabs(alongY, columns, rows, true)]
    const rects = join(cut.map(([i0, j0, i1, j1]) => ({ x0: xs.levels[i0], x1: xs.levels[i1], y0: ys.levels[j0], y1: ys.levels[j1] })))
    for (const r of rects) {
      const width = r.x1 - r.x0
      const height = r.y1 - r.y0
      const thickness = Math.min(width, height)
      const length = Math.max(width, height)
      if (thickness > (isExterior ? MAX_THICK_EXTERIOR : MAX_THICK)) {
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
