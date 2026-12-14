// P2.0 prototype: finds the room a click lies in, from the lines of a plan (PDF, DXF or DWG). Pure: numbers in, numbers out.
//
// The lines are drawn into a grid (a raster), thickened a little so that small gaps in the walls close, and the grid is flooded from the clicked point. If the flood stays inside, the area it filled
// is the room: it is grown back by the thickness (so the outline lies on the faces of the walls, not inside them) and its edge is traced and reduced to a polygon. The biggest gap that works
// is used (a door drawn as an opening is closed); if the flood escapes even with the smallest one the room is said to be open.
//
// Everything is in the plan's own drawing units (the picture's corner is 0,0); `unit` (metres per drawing unit) is only used to say how big a gap is.

export interface Pt {
  x: number
  y: number
}

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type DetectResult = { ok: true; outline: Pt[]; gap: number } | { ok: false; reason: 'none' | 'open' | 'outside' | 'wall' }

// The gaps in the walls that are closed, in metres. The BIGGEST that still leaves the clicked point a room to itself is used: with a small one a door that is drawn as an opening lets the room
// run into the corridor, and the answer would be both
export const GAPS = [0.06, 0.25, 0.6, 1.1]
// The longest side of the grid, in cells. A plan of 60 m is then cells of 2 cm
export const GRID = 3000
// A box that stands on a wall (a shaft, a column) and is narrower than twice this, in metres, is part of the room
export const CLOSE = 0.4
// Floor, in square metres, that a smaller gap may add and still be taken as the same room (a pocket beside a wall that the big gap lost; a room behind a door adds more than this)
export const MAX_POCKET = 1.2
// A jog in a wall shorter than this, in metres (the thickness of a wall that changes), is straightened
export const STEP = 0.25
// A recess or a bump in a wall that goes less deep than this, in metres (a niche, a window reveal, a pilaster), is levelled with the wall
export const DEPTH = 0.5
// A wall is drawn with lines up to this far apart, in metres; a strip no wider than STRIP behind it (a duct, a lining, a layer) is part of the room, as far as MAX_REACH from its edge
export const WALL = 0.35
export const STRIP = 0.6
export const MAX_REACH = 0.95
// A strip narrower than this, in metres, is no strip: two lines that close are a pipe drawn with two lines (or one line drawn twice), not the edge of a layer of the wall. The absorbing stops at a line that is that close to the one before it or to the one after it
export const MIN_STRIP = 0.1
export interface RoomRaster {
  // Drawing units per cell
  cell: number
  width: number
  height: number
  minX: number
  minY: number
  // 1 where a line lies (not thickened)
  lines: Uint8Array
  unit: number
  // The lines it was made from (to put the outline on the real walls afterwards)
  segments: ArrayLike<number>
}

// The lines of a plan, as pairs of points (x1, y1, x2, y2), drawn into a grid. With a `window` only that part of the plan is drawn, as big as the grid allows: the second, finer look at one room.
export function rasterize(segments: ArrayLike<number>, unit: number, window?: { minX: number; minY: number; maxX: number; maxY: number }): RoomRaster | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  if (window) {
    ;({ minX, minY, maxX, maxY } = window)
  } else {
    for (let i = 0; i + 3 < segments.length; i += 2) {
      const x = segments[i]
      const y = segments[i + 1]
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (!Number.isFinite(minX) || !(maxX > minX) || !(maxY > minY)) return null
  const cell = Math.max(maxX - minX, maxY - minY) / GRID
  // A margin of free cells around the drawing: the flood of the outside has somewhere to go
  const margin = 4
  const width = Math.ceil((maxX - minX) / cell) + 2 * margin + 1
  const height = Math.ceil((maxY - minY) / cell) + 2 * margin + 1
  const lines = new Uint8Array(width * height)
  const toX = (x: number) => Math.round((x - minX) / cell) + margin
  const toY = (y: number) => Math.round((y - minY) / cell) + margin
  for (let i = 0; i + 3 < segments.length; i += 4) {
    let ax = segments[i]
    let ay = segments[i + 1]
    let bx = segments[i + 2]
    let by = segments[i + 3]
    if (![ax, ay, bx, by].every(Number.isFinite)) continue
    if (window) {
      // Only the part of the line inside the window (Liang-Barsky), so a long wall far outside costs nothing
      const pad = margin * cell
      const lo = { x: minX - pad, y: minY - pad }
      const hi = { x: maxX + pad, y: maxY + pad }
      const dxl = bx - ax
      const dyl = by - ay
      let t0 = 0
      let t1 = 1
      const clip = (p: number, q: number) => {
        if (p === 0) return q >= 0
        const r = q / p
        if (p < 0) {
          if (r > t1) return false
          if (r > t0) t0 = r
        } else {
          if (r < t0) return false
          if (r < t1) t1 = r
        }
        return true
      }
      if (!(clip(-dxl, ax - lo.x) && clip(dxl, hi.x - ax) && clip(-dyl, ay - lo.y) && clip(dyl, hi.y - ay))) continue
      const nx = ax + t0 * dxl
      const ny = ay + t0 * dyl
      bx = ax + t1 * dxl
      by = ay + t1 * dyl
      ax = nx
      ay = ny
    }
    let x0 = toX(ax)
    let y0 = toY(ay)
    const x1 = toX(bx)
    const y1 = toY(by)
    // Bresenham
    const dx = Math.abs(x1 - x0)
    const dy = -Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      if (x0 >= 0 && x0 < width && y0 >= 0 && y0 < height) lines[y0 * width + x0] = 1
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x0 += sx
      }
      if (e2 <= dx) {
        err += dx
        y0 += sy
      }
    }
  }
  return { cell, width, height, minX: minX - margin * cell, minY: minY - margin * cell, lines, unit, segments }
}

// The lines thickened by `radius` cells (a square brush, in two passes: along x and then along y)
function thicken(lines: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return lines
  const across = new Uint8Array(lines.length)
  for (let y = 0; y < height; y++) {
    const row = y * width
    let last = -Infinity
    for (let x = 0; x < width; x++) {
      if (lines[row + x]) last = x
      if (x - last <= radius) across[row + x] = 1
    }
    last = Infinity
    for (let x = width - 1; x >= 0; x--) {
      if (lines[row + x]) last = x
      if (last - x <= radius) across[row + x] = 1
    }
  }
  const out = new Uint8Array(lines.length)
  for (let x = 0; x < width; x++) {
    let last = -Infinity
    for (let y = 0; y < height; y++) {
      if (across[y * width + x]) last = y
      if (y - last <= radius) out[y * width + x] = 1
    }
    last = Infinity
    for (let y = height - 1; y >= 0; y--) {
      if (across[y * width + x]) last = y
      if (last - y <= radius) out[y * width + x] = 1
    }
  }
  return out
}

// Flood from (sx, sy) over the free cells (4 neighbours). Returns the filled cells, or null when it ran into the border of the grid (the outside: the room is not closed)
function flood(blocked: Uint8Array, width: number, height: number, sx: number, sy: number): Uint8Array | null {
  const filled = new Uint8Array(blocked.length)
  const stack = new Int32Array(blocked.length)
  let top = 0
  stack[top++] = sy * width + sx
  filled[sy * width + sx] = 1
  while (top > 0) {
    const at = stack[--top]
    const x = at % width
    const y = (at - x) / width
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) return null
    const left = at - 1
    const right = at + 1
    const up = at - width
    const down = at + width
    if (!blocked[left] && !filled[left]) {
      filled[left] = 1
      stack[top++] = left
    }
    if (!blocked[right] && !filled[right]) {
      filled[right] = 1
      stack[top++] = right
    }
    if (!blocked[up] && !filled[up]) {
      filled[up] = 1
      stack[top++] = up
    }
    if (!blocked[down] && !filled[down]) {
      filled[down] = 1
      stack[top++] = down
    }
  }
  return filled
}

// The region with its narrow inlets filled: a shaft, a column or a chimney breast that stands on a wall and is drawn as a closed box would otherwise cut a notch out of the room. A closing with the
// same square brush as the rest (grown by `radius` cells, then shrunk by as many): what lies in a slot narrower than twice the radius is taken into the room, the corners of the room stay as they are.
function closeRegion(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask
  // Padded by the radius with cells that are not the room: the grid's own edge must not stop the shrinking short
  const W = width + 2 * radius
  const H = height + 2 * radius
  const padded = new Uint8Array(W * H)
  for (let y = 0; y < height; y++) padded.set(mask.subarray(y * width, (y + 1) * width), (y + radius) * W + radius)
  const grown = thicken(padded, W, H, radius)
  const outside = new Uint8Array(grown.length)
  for (let i = 0; i < grown.length; i++) outside[i] = grown[i] ? 0 : 1
  const shrunk = thicken(outside, W, H, radius)
  const out = new Uint8Array(mask.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[y * width + x] = shrunk[(y + radius) * W + x + radius] ? 0 : 1
  }
  return out
}

// The filled cells grown back by `radius` cells: every free cell within that reach (a square, like the brush the lines were thickened with) that can be got to from the room without crossing a
// real line. Walls thinner than the reach are not crossed, so the neighbour room is left alone.
function growBack(filled: Uint8Array, lines: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return filled
  const reach = thicken(filled, width, height, radius)
  const out = filled.slice()
  const stack = new Int32Array(filled.length)
  let top = 0
  for (let i = filled.indexOf(1); i >= 0 && i < filled.length; i++) if (filled[i]) stack[top++] = i
  while (top > 0) {
    const at = stack[--top]
    const x = at % width
    const y = (at - x) / width
    if (x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1) continue
    for (const n of [at - 1, at + 1, at - width, at + width]) {
      if (!out[n] && reach[n] && !lines[n]) {
        out[n] = 1
        stack[top++] = n
      }
    }
  }
  return out
}

// The outer edge of a set of cells, as the corners of the cells where the edge turns. The walk keeps the filled cells on its right (grid y grows down; directions 0 right, 1 down, 2 left, 3 up).
export function traceOutline(mask: Uint8Array, width: number, height: number): Pt[] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : 0)
  const start = mask.indexOf(1)
  if (start < 0) return []
  const sx = start % width
  const sy = (start - sx) / width
  // The two cells ahead of a step from the corner (x, y) in direction d: [ahead-left, ahead-right]
  const AHEAD = [
    (x: number, y: number) => [at(x, y - 1), at(x, y)],
    (x: number, y: number) => [at(x, y), at(x - 1, y)],
    (x: number, y: number) => [at(x - 1, y), at(x - 1, y - 1)],
    (x: number, y: number) => [at(x - 1, y - 1), at(x, y - 1)]
  ]
  const DX = [1, 0, -1, 0]
  const DY = [0, 1, 0, -1]
  const points: Pt[] = []
  let x = sx
  let y = sy
  // As if the walk had arrived going up: the first corner then turns right and is kept
  let dir = 3
  const limit = (width + height) * 4 + mask.length
  for (let steps = 0; steps < limit; steps++) {
    // Turn right when the cell ahead on the right is empty, left when the one ahead on the left is filled, else go on
    const [aheadLeft, aheadRight] = AHEAD[dir](x, y)
    const next = !aheadRight ? (dir + 1) % 4 : aheadLeft ? (dir + 3) % 4 : dir
    if (next !== dir) points.push({ x, y })
    dir = next
    x += DX[dir]
    y += DY[dir]
    if (x === sx && y === sy) break
  }
  return points
}

// Douglas-Peucker on a closed polygon: the corners that matter, within `tolerance` of the full outline
export function simplify(points: Pt[], tolerance: number): Pt[] {
  if (points.length <= 3) return points
  // The two points furthest apart split the loop in two open runs
  let a = 0
  let b = 0
  let best = -1
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[0].x, points[i].y - points[0].y)
    if (d > best) {
      best = d
      a = i
    }
  }
  best = -1
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[a].x, points[i].y - points[a].y)
    if (d > best) {
      best = d
      b = i
    }
  }
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const first = points.slice(lo, hi + 1)
  const second = [...points.slice(hi), ...points.slice(0, lo + 1)]
  const run = (list: Pt[]): Pt[] => {
    if (list.length < 3) return list
    const p = list[0]
    const q = list[list.length - 1]
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1e-9
    let far = -1
    let at = 0
    for (let i = 1; i < list.length - 1; i++) {
      const d = Math.abs((q.x - p.x) * (p.y - list[i].y) - (p.x - list[i].x) * (q.y - p.y)) / length
      if (d > far) {
        far = d
        at = i
      }
    }
    if (far <= tolerance) return [p, q]
    return [...run(list.slice(0, at + 1)).slice(0, -1), ...run(list.slice(at))]
  }
  const out = [...run(first).slice(0, -1), ...run(second).slice(0, -1)]
  return out.length >= 3 ? out : points
}

export const polygonArea = (points: readonly Pt[]): number => {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const q = points[(i + 1) % points.length]
    sum += p.x * q.y - q.x * p.y
  }
  return sum / 2
}

export function pointInPolygon(point: Pt, polygon: readonly Pt[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

// The room the point (drawing units, from the corner of the picture) lies in
export function detectRoom(raster: RoomRaster, point: Pt, gaps: readonly number[] = GAPS, close = 0, boxes: readonly Box[] = []): DetectResult {
  const { width, height, cell, lines } = raster
  const margin = 4
  const sx = Math.round((point.x - raster.minX) / cell)
  const sy = Math.round((point.y - raster.minY) / cell)
  if (sx <= margin || sy <= margin || sx >= width - margin || sy >= height - margin) return { ok: false, reason: 'outside' }
  // The click lies on a line: the nearest free cell around it
  let startX = sx
  let startY = sy
  if (lines[sy * width + sx]) {
    let found = false
    for (let r = 1; r <= 6 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) {
        for (let dx = -r; dx <= r && !found; dx++) {
          if (!lines[(sy + dy) * width + (sx + dx)]) {
            startX = sx + dx
            startY = sy + dy
            found = true
          }
        }
      }
    }
    if (!found) return { ok: false, reason: 'none' }
  }
  // The region of the clicked point when gaps of g metres are closed, or null when it runs out (the room is open) or the point is walled in by the thickening itself
  const regionAt = (gap: number): Uint8Array | null => {
    // A gap of g metres is closed by lines that grow g / 2 on each side
    const radius = Math.max(0, Math.round(gap / raster.unit / cell / 2))
    const blocked = thicken(lines, width, height, radius)
    if (blocked[startY * width + startX]) return null
    const filled = flood(blocked, width, height, startX, startY)
    return filled ? growBack(filled, lines, width, height, radius) : null
  }
  const cells = (mask: Uint8Array) => {
    let n = 0
    for (let i = mask.indexOf(1); i >= 0 && i < mask.length; i++) n += mask[i]
    return n
  }
  const metresOf = (count: number) => count * (cell * raster.unit) ** 2
  const ordered = [...gaps].sort((p, q) => q - p)
  // The biggest gap that still leaves the point a room of its own (a door drawn as an opening is closed)
  let chosen: { gap: number; mask: Uint8Array } | null = null
  for (const gap of ordered) {
    const mask = regionAt(gap)
    if (mask) {
      chosen = { gap, mask }
      break
    }
  }
  if (!chosen) return { ok: false, reason: 'open' }
  // Closing big gaps also loses small pockets beside a wall or a box (narrower than the gap). If a smaller gap finds the room with no more than this much more floor, that one is the room
  const base = cells(chosen.mask)
  for (const gap of [...ordered].reverse()) {
    if (gap >= chosen.gap) break
    const mask = regionAt(gap)
    if (mask && metresOf(cells(mask) - base) <= MAX_POCKET) {
      chosen = { gap, mask }
      break
    }
  }
  let grown = chosen.mask
  // A shaft (a box with an X) that touches the room belongs to it, however big it is: its cells, lines and all, are the room's
  if (boxes.length > 0) {
    grown = grown.slice()
    for (const box of boxes) {
      const x0 = Math.max(1, Math.round((box.minX - raster.minX) / cell) - 2)
      const x1 = Math.min(width - 2, Math.round((box.maxX - raster.minX) / cell) + 2)
      const y0 = Math.max(1, Math.round((box.minY - raster.minY) / cell) - 2)
      const y1 = Math.min(height - 2, Math.round((box.maxY - raster.minY) / cell) + 2)
      let touches = false
      for (let y = y0; y <= y1 && !touches; y++) for (let x = x0; x <= x1; x++) if (grown[y * width + x]) { touches = true; break }
      if (!touches) continue
      for (let y = y0; y <= y1; y++) grown.fill(1, y * width + x0, y * width + x1 + 1)
    }
  }
  if (close > 0) grown = closeRegion(grown, width, height, Math.round(close / raster.unit / cell))
  const traced = traceOutline(grown, width, height)
  if (traced.length < 3) return { ok: false, reason: 'open' }
  // Corners of cells -> drawing units, y up like the drawing
  const polygon = simplify(traced, 2).map(p => ({ x: raster.minX + p.x * cell, y: raster.minY + p.y * cell }))
  if (polygon.length < 3) return { ok: false, reason: 'open' }
  // A click between the two lines of a wall finds a ring that holds the whole building: what it fills is a small part of what it encloses
  if (cells(grown) < 0.5 * Math.abs(polygonArea(polygon)) / (cell * cell)) return { ok: false, reason: 'wall' }
  return { ok: true, outline: polygon, gap: chosen.gap }
}

// ---- Putting the outline on the real walls ----

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx

// Every edge of the outline is laid on the line of the wall it follows (the plan's own segment, parallel to the edge, no further than `tol` from it and covering a good part of it); each corner is
// then where two such lines meet. An edge that follows no segment (a door that was closed over) keeps its own line; a corner that would jump away or between nearly parallel edges stays where it was.
export function snapOutline(outline: readonly Pt[], segments: ArrayLike<number>, tol: number): Pt[] {
  const n = outline.length
  if (n < 3) return [...outline]
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of outline) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  // The segments that lie near the outline at all
  const near: { ax: number; ay: number; bx: number; by: number; length: number }[] = []
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const ax = segments[i]
    const ay = segments[i + 1]
    const bx = segments[i + 2]
    const by = segments[i + 3]
    if (Math.max(ax, bx) < minX - tol || Math.min(ax, bx) > maxX + tol || Math.max(ay, by) < minY - tol || Math.min(ay, by) > maxY + tol) continue
    const length = Math.hypot(bx - ax, by - ay)
    if (length >= 2 * tol) near.push({ ax, ay, bx, by, length })
  }
  // The line each edge lies on: a point and a direction (unit)
  type Line = { x: number; y: number; dx: number; dy: number; fitted: boolean }
  const lines: Line[] = []
  for (let i = 0; i < n; i++) {
    const p = outline[i]
    const q = outline[(i + 1) % n]
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1e-12
    const dx = (q.x - p.x) / length
    const dy = (q.y - p.y) / length
    let best: { line: Line; overlap: number; away: number } | null = null
    for (const s of near) {
      const ex = (s.bx - s.ax) / s.length
      const ey = (s.by - s.ay) / s.length
      // Nearly parallel (under 3 degrees)
      if (Math.abs(cross(dx, dy, ex, ey)) > 0.052) continue
      const away = Math.max(Math.abs(cross(dx, dy, s.ax - p.x, s.ay - p.y)), Math.abs(cross(dx, dy, s.bx - p.x, s.by - p.y)))
      if (away > tol) continue
      // How much of the edge the segment covers, along the edge
      const t0 = (s.ax - p.x) * dx + (s.ay - p.y) * dy
      const t1 = (s.bx - p.x) * dx + (s.by - p.y) * dy
      const overlap = Math.min(length, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))
      if (overlap < Math.min(length, s.length) * 0.5 || overlap < 2 * tol) continue
      if (!best || overlap > best.overlap + 1e-9 || (Math.abs(overlap - best.overlap) <= 1e-9 && away < best.away)) best = { line: { x: s.ax, y: s.ay, dx: ex, dy: ey, fitted: true }, overlap, away }
    }
    lines.push(best ? best.line : { x: p.x, y: p.y, dx, dy, fitted: false })
  }
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const before = lines[(i + n - 1) % n]
    const after = lines[i]
    const p = outline[i]
    const c = cross(before.dx, before.dy, after.dx, after.dy)
    let corner: Pt = p
    if (Math.abs(c) > 0.17) {
      // Where the two lines meet
      const t = cross(after.x - before.x, after.y - before.y, after.dx, after.dy) / c
      const meet = { x: before.x + before.dx * t, y: before.y + before.dy * t }
      if (Math.hypot(meet.x - p.x, meet.y - p.y) <= 4 * tol) corner = meet
    } else {
      // Nearly parallel: only the fitted one moves the corner, along its own line
      const fitted = after.fitted ? after : before.fitted ? before : null
      if (fitted) {
        const along = (p.x - fitted.x) * fitted.dx + (p.y - fitted.y) * fitted.dy
        corner = { x: fitted.x + fitted.dx * along, y: fitted.y + fitted.dy * along }
      }
    }
    out.push(corner)
  }
  // Corners that fell on a straight run or on each other are dropped
  const clean = out.filter((p, i) => {
    const a = out[(i + out.length - 1) % out.length]
    const b = out[(i + 1) % out.length]
    return Math.hypot(p.x - a.x, p.y - a.y) > tol * 0.25 && Math.abs(cross(p.x - a.x, p.y - a.y, b.x - p.x, b.y - p.y)) > tol * 0.05 * Math.hypot(b.x - a.x, b.y - a.y)
  })
  // A result that is no longer the room (the area moved by more than a few per cent) is not trusted
  const before = Math.abs(polygonArea(outline))
  const after = Math.abs(polygonArea(clean))
  return clean.length >= 3 && before > 0 && Math.abs(after - before) / before < 0.08 ? clean : [...outline]
}

// The boxes that are drawn with an X (both diagonals of the same rectangle): the sign of a shaft or an opening. In the plan's own units; `unit` is metres per unit.
export function findCrossBoxes(segments: ArrayLike<number>, unit: number, within: Box): Box[] {
  const q = 0.01 / unit
  const min = 0.4 / unit
  const found = new Map<string, { box: Box; up: boolean; down: boolean }>()
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const ax = segments[i]
    const ay = segments[i + 1]
    const bx = segments[i + 2]
    const by = segments[i + 3]
    const minX = Math.min(ax, bx)
    const maxX = Math.max(ax, bx)
    const minY = Math.min(ay, by)
    const maxY = Math.max(ay, by)
    if (maxX < within.minX || minX > within.maxX || maxY < within.minY || minY > within.maxY) continue
    // A diagonal: not along an axis, and big enough to be more than a hatch or a mark
    if (maxX - minX < min || maxY - minY < min) continue
    const key = [minX, minY, maxX, maxY].map(v => Math.round(v / q)).join('|')
    const entry = found.get(key) ?? { box: { minX, minY, maxX, maxY }, up: false, down: false }
    if ((bx - ax) * (by - ay) > 0) entry.up = true
    else entry.down = true
    found.set(key, entry)
  }
  return [...found.values()].filter(entry => entry.up && entry.down).map(entry => entry.box)
}

const dot = (ax: number, ay: number, bx: number, by: number) => ax * bx + ay * by

// A line through (p, q) and a line through (r, s) meet here; null when they are nearly parallel
function meeting(p: Pt, q: Pt, r: Pt, s: Pt): Pt | null {
  const d1x = q.x - p.x
  const d1y = q.y - p.y
  const d2x = s.x - r.x
  const d2y = s.y - r.y
  const l1 = Math.hypot(d1x, d1y)
  const l2 = Math.hypot(d2x, d2y)
  if (l1 < 1e-12 || l2 < 1e-12) return null
  const c = cross(d1x, d1y, d2x, d2y)
  if (Math.abs(c) / (l1 * l2) < 0.5) return null
  const t = cross(r.x - p.x, r.y - p.y, d2x, d2y) / c
  return { x: p.x + d1x * t, y: p.y + d1y * t }
}

// Small things in a wall are not the shape of a room: a jog shorter than `step` (a wall that gets thicker) is straightened onto the longer of its two sides, and a bump or a recess shallower than
// `depth` (a niche, a pilaster, a window reveal) is levelled with the wall it is in.
export function flattenSmallFeatures(outline: readonly Pt[], step: number, depth: number): Pt[] {
  let pts = [...outline]
  for (let guard = 0; guard < 200; guard++) {
    const n = pts.length
    if (n < 6) break
    let next: Pt[] | null = null
    // Bumps and recesses first (a recess is also two jogs, and must not be straightened as if it were)
    for (let pass = 0; pass < 2 && !next; pass++) for (let i = 0; i < n && !next; i++) {
      const r = (k: number) => pts[(i - 1 + k + n) % n]
      const a = r(1)
      const b = r(2)
      const c = r(3)
      const d = r(4)
      const e1x = b.x - a.x
      const e1y = b.y - a.y
      const bx = c.x - b.x
      const by = c.y - b.y
      const e3x = d.x - c.x
      const e3y = d.y - c.y
      const l1 = Math.hypot(e1x, e1y)
      const lB = Math.hypot(bx, by)
      const l3 = Math.hypot(e3x, e3y)
      if (l1 < 1e-12 || lB < 1e-12 || l3 < 1e-12) continue
      const rest = Array.from({ length: n - 5 }, (_, k) => r(5 + k))
      // A bump or a recess: out, across, back by the same depth
      const perpendicular = Math.abs(dot(e1x, e1y, bx, by)) / (l1 * lB) < 0.1 && Math.abs(dot(e3x, e3y, bx, by)) / (l3 * lB) < 0.1
      if (pass === 0 && perpendicular && dot(e1x, e1y, e3x, e3y) / (l1 * l3) < -0.9 && Math.max(l1, l3) <= depth && Math.abs(l1 - l3) <= 0.1 * depth) {
        next = [r(0), a, d, ...rest]
        continue
      }
      // A jog: along, a short step sideways, along again in the same direction
      if (pass === 1 && lB <= step && Math.abs(dot(e1x, e1y, bx, by)) / (l1 * lB) < 0.1 && dot(e1x, e1y, e3x, e3y) / (l1 * l3) > 0.9) {
        if (l1 >= l3) {
          const w = meeting(a, b, d, r(5))
          if (w) next = [r(0), a, w, ...rest]
        } else {
          const w = meeting(r(0), a, c, d)
          if (w) next = [r(0), w, d, ...rest]
        }
      }
    }
    if (!next) break
    pts = next
  }
  return pts
}

// A strip that is no room of its own: behind a wall, a long clean strip of free space not wider than STRIP, closed by one more line, belongs to the room next to it. The edge of the outline moves out to
// that last line. `scale` is metres per drawing unit; `tol` is how far a line may be off the others and still be the same one.
export function absorbStrips(outline: readonly Pt[], segments: ArrayLike<number>, unit: number, tol: number): Pt[] {
  const n = outline.length
  if (n < 3) return [...outline]
  const wall = WALL / unit
  const strip = STRIP / unit
  const reach = MAX_REACH / unit
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of outline) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const near: { ax: number; ay: number; bx: number; by: number }[] = []
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const ax = segments[i]
    const ay = segments[i + 1]
    const bx = segments[i + 2]
    const by = segments[i + 3]
    if (Math.max(ax, bx) < minX - reach || Math.min(ax, bx) > maxX + reach || Math.max(ay, by) < minY - reach || Math.min(ay, by) > maxY + reach) continue
    near.push({ ax, ay, bx, by })
  }
  let area = 0
  for (let i = 0; i < n; i++) area += cross(outline[i].x, outline[i].y, outline[(i + 1) % n].x, outline[(i + 1) % n].y)
  // Outward is to the right of the walk for a counter-clockwise outline
  const turn = area >= 0 ? 1 : -1
  type Line = { x: number; y: number; dx: number; dy: number }
  const lines: Line[] = []
  let moved = false
  for (let i = 0; i < n; i++) {
    const p = outline[i]
    const q = outline[(i + 1) % n]
    const length = Math.hypot(q.x - p.x, q.y - p.y)
    const dx = length > 0 ? (q.x - p.x) / length : 1
    const dy = length > 0 ? (q.y - p.y) / length : 0
    const own: Line = { x: p.x, y: p.y, dx, dy }
    lines.push(own)
    if (length < 1 / unit) continue
    const nx = dy * turn
    const ny = -dx * turn
    // The lines parallel to this edge, further out: [offset, covered length along the edge]
    const found: { offset: number; from: number; to: number }[] = []
    const across: { v0: number; v1: number; u0: number; u1: number }[] = []
    for (const s of near) {
      const ux0 = (s.ax - p.x) * dx + (s.ay - p.y) * dy
      const ux1 = (s.bx - p.x) * dx + (s.by - p.y) * dy
      const v0 = (s.ax - p.x) * nx + (s.ay - p.y) * ny
      const v1 = (s.bx - p.x) * nx + (s.by - p.y) * ny
      if (Math.abs(v0 - v1) <= tol) {
        const v = (v0 + v1) / 2
        if (v > tol && v <= reach) found.push({ offset: v, from: Math.min(ux0, ux1), to: Math.max(ux0, ux1) })
      } else across.push({ v0: Math.min(v0, v1), v1: Math.max(v0, v1), u0: Math.min(ux0, ux1), u1: Math.max(ux0, ux1) })
    }
    // Group by offset; keep the ones that run along (nearly) the whole edge
    found.sort((a, b) => a.offset - b.offset)
    const groups: { offset: number; spans: [number, number][] }[] = []
    for (const f of found) {
      const g = groups[groups.length - 1]
      if (g && Math.abs(f.offset - g.offset) <= 1.5 * tol) g.spans.push([f.from, f.to])
      else groups.push({ offset: f.offset, spans: [[f.from, f.to]] })
    }
    const covering = groups.filter(g => {
      const spans = g.spans.map(([a, b]) => [Math.max(0, a), Math.min(length, b)] as [number, number]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])
      let covered = 0
      let end = 0
      for (const [a, b] of spans) {
        const from = Math.max(a, end)
        if (b > from) covered += b - from
        end = Math.max(end, b)
      }
      return covered >= 0.9 * length
    })
    // The wall, then the strip: the first line within WALL, the next within STRIP of it, and so on while the strip is clean
    let last = -1
    let previous = 0
    for (let k = 0; k < covering.length; k++) {
      const gap = covering[k].offset - previous
      if (k === 0 ? covering[0].offset > wall : gap > strip) break
      // Layers of the wall itself: lines at the same small spacing as the one before (a wall drawn with three lines 0.12 m apart) go on being the wall, not a strip behind it
      if (k > 0 && gap <= (THIN + 0.03) / unit && Math.abs(gap - (covering[k - 1].offset - (k > 1 ? covering[k - 2].offset : 0))) <= 0.02 / unit) break
      if (k > 0 && (gap < MIN_STRIP / unit || (k + 1 < covering.length && covering[k + 1].offset - covering[k].offset < MIN_STRIP / unit))) break
      // Something crossing the strip (a dimension tick, a rib) makes it more than a strip
      const lo = previous + tol
      const hi = covering[k].offset - tol
      // A band cut into cells by lines that cross it from side to side (a column of boxes, a duct in sections) is no wall: nothing behind it is a strip of the room
      if (k === 0 && across.some(c => c.v0 <= tol && c.v1 >= covering[0].offset - tol && c.u1 > 0.05 * length && c.u0 < 0.95 * length)) break
      if (k > 0 && across.some(c => c.v1 > lo && c.v0 < hi && c.u1 > 0.05 * length && c.u0 < 0.95 * length)) break
      if (k > 0) last = k
      previous = covering[k].offset
    }
    if (last >= 1) {
      const offset = covering[last].offset
      lines[i] = { x: p.x + nx * offset, y: p.y + ny * offset, dx, dy }
      moved = true
    }
  }
  if (!moved) return [...outline]
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const before = lines[(i + n - 1) % n]
    const after = lines[i]
    out.push(meeting({ x: before.x, y: before.y }, { x: before.x + before.dx, y: before.y + before.dy }, { x: after.x, y: after.y }, { x: after.x + after.dx, y: after.y + after.dy }) ?? outline[i])
  }
  // A result that is no longer the room (more than a third bigger or smaller) is not trusted
  const was = Math.abs(polygonArea(outline))
  const now = Math.abs(polygonArea(out))
  return was > 0 && now >= 0.9 * was && now <= 1.35 * was ? out : [...outline]
}

// ---- The swing of a door is no wall ----

// A door that opens into a room is drawn with its leaf (a straight line from the hinge) and the arc the leaf sweeps (a quarter of a circle, cut in short pieces). Together with the wall they close a pocket that
// the room cannot reach: the outline would go round the arc. The arc, and the leaf when it is only as long as the radius, are left out so the room goes on to the wall.
const SWING_MIN_TURN = (55 * Math.PI) / 180
const SWING_MAX_TURN = (110 * Math.PI) / 180
const MAX_SWING_LINES = 6000
export function dropDoorSwings(segments: ArrayLike<number>, unit: number, within: Box): ArrayLike<number> {
  const eps = 0.02 / unit
  const piece = 0.25 / unit
  const list: number[] = []
  const shortOnes: number[] = []
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const ax = segments[i]
    const ay = segments[i + 1]
    const bx = segments[i + 2]
    const by = segments[i + 3]
    if (![ax, ay, bx, by].every(Number.isFinite)) continue
    if (Math.max(ax, bx) < within.minX || Math.min(ax, bx) > within.maxX || Math.max(ay, by) < within.minY || Math.min(ay, by) > within.maxY) continue
    const long = Math.hypot(bx - ax, by - ay)
    if (long <= eps) continue
    list.push(i)
    if (long <= piece) shortOnes.push(i)
  }
  if (list.length > MAX_SWING_LINES || shortOnes.length < 4) return segments
  const near = (px: number, py: number, qx: number, qy: number) => Math.hypot(px - qx, py - qy) <= eps
  // The short lines that meet end to end: the walk of each chain from one of its ends
  const at = (i: number, end: 0 | 1) => (end === 0 ? [segments[i], segments[i + 1]] : [segments[i + 2], segments[i + 3]])
  const neighbours = new Map<number, { i: number; end: 0 | 1; other: 0 | 1 }[][]>()
  for (const i of shortOnes) neighbours.set(i, [[], []])
  for (let a = 0; a < shortOnes.length; a++) {
    for (let b = a + 1; b < shortOnes.length; b++) {
      const i = shortOnes[a]
      const j = shortOnes[b]
      for (const ei of [0, 1] as const) {
        for (const ej of [0, 1] as const) {
          const [px, py] = at(i, ei)
          const [qx, qy] = at(j, ej)
          if (near(px, py, qx, qy)) {
            neighbours.get(i)![ei].push({ i: j, end: ej, other: (1 - ej) as 0 | 1 })
            neighbours.get(j)![ej].push({ i, end: ei, other: (1 - ei) as 0 | 1 })
          }
        }
      }
    }
  }
  const seen = new Set<number>()
  const drop = new Set<number>()
  const taken: [number, number][] = []
  const waiting: { sub: { i: number; from: 0 | 1 }[]; ends: [number, number][] }[] = []
  for (const start of shortOnes) {
    if (seen.has(start)) continue
    // Find an end of the chain: walk back while there is exactly one neighbour
    let first = start
    let enter: 0 | 1 = 0
    const guard = new Set<number>([start])
    for (;;) {
      const back: { i: number; end: 0 | 1; other: 0 | 1 }[] = neighbours.get(first)![enter]
      if (back.length !== 1 || guard.has(back[0].i)) break
      guard.add(back[0].i)
      // Looking further back from the other end of the line that was found
      first = back[0].i
      enter = back[0].other
    }
    // Walk forward from `first`, leaving it by the end that is not `enter`
    const chain: { i: number; from: 0 | 1 }[] = []
    let cur = first
    let out: 0 | 1 = (1 - enter) as 0 | 1
    let ok = true
    const inChain = new Set<number>()
    for (;;) {
      inChain.add(cur)
      chain.push({ i: cur, from: (1 - out) as 0 | 1 })
      const next = neighbours.get(cur)![out]
      if (next.length === 0) break
      if (next.length > 1 || inChain.has(next[0].i)) {
        ok = false
        break
      }
      cur = next[0].i
      out = next[0].other
    }
    for (const c of chain) seen.add(c.i)
    if (!ok || chain.length < 4) continue
    const all: [number, number][] = []
    for (const c of chain) all.push(at(c.i, c.from) as [number, number])
    const lastC = chain[chain.length - 1]
    all.push(at(lastC.i, (1 - lastC.from) as 0 | 1) as [number, number])
    const turns: number[] = []
    for (let k = 1; k + 1 < all.length; k++) {
      const ux = all[k][0] - all[k - 1][0]
      const uy = all[k][1] - all[k - 1][1]
      const vx = all[k + 1][0] - all[k][0]
      const vy = all[k + 1][1] - all[k][1]
      turns.push(Math.atan2(cross(ux, uy, vx, vy), dot(ux, uy, vx, vy)))
    }
    // The chain is cut where it turns sharply or changes the side it bends to: two arcs that meet at a point (the leaves of a double door) are two chains
    const runs: [number, number][] = []
    let from = 0
    let bend = 0
    for (let k = 0; k < turns.length; k++) {
      const t = turns[k]
      const flips = Math.abs(t) > 0.02 && bend !== 0 && Math.sign(t) !== bend
      if (Math.abs(t) > (35 * Math.PI) / 180 || flips) {
        runs.push([from, k + 1])
        from = k + 1
        bend = 0
        continue
      }
      if (Math.abs(t) > 0.02 && bend === 0) bend = Math.sign(t)
    }
    runs.push([from, chain.length])
    for (const [r0, r1] of runs) {
    if (r1 - r0 < 4) continue
    const pts = all.slice(r0, r1 + 1)
    const sub = chain.slice(r0, r1)
    let turn = 0
    let sign = 0
    for (let k = r0; k + 1 <= r1 - 1; k++) {
      turn += turns[k]
      if (Math.abs(turns[k]) > 0.02 && sign === 0) sign = Math.sign(turns[k])
    }
    if (sign === 0) continue
    const [sx, sy] = pts[0]
    const [ex, ey] = pts[pts.length - 1]
    const chord = Math.hypot(ex - sx, ey - sy)
    // The turns at the points between the pieces leave out the turn of one piece
    const sweep = (Math.abs(turn) * (r1 - r0)) / (r1 - r0 - 1)
    const radius = chord / (2 * Math.sin(sweep / 2))
    if (sweep < SWING_MIN_TURN || sweep > SWING_MAX_TURN || radius < 0.4 / unit || radius > 1.5 / unit) continue
    let arcLength = 0
    for (let k = 1; k < pts.length; k++) arcLength += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])
    if (Math.abs(arcLength - radius * sweep) > 0.12 * radius * sweep) continue
    // The centre is on the side the chain bends to
    const nx = (-(ey - sy) / chord) * sign
    const ny = ((ex - sx) / chord) * sign
    const height = radius * Math.cos(sweep / 2)
    const cx = (sx + ex) / 2 + nx * height
    const cy = (sy + ey) / 2 + ny * height
    // The leaf: a line through the centre and one end of the arc
    const tol = 0.03 / unit
    let leaf = -1
    let leafIsLeaf = false
    for (const i of list) {
      if (sub.some(c => c.i === i)) continue
      const ax = segments[i]
      const ay = segments[i + 1]
      const dx = segments[i + 2] - ax
      const dy = segments[i + 3] - ay
      const length = Math.hypot(dx, dy)
      const side = (x: number, y: number) => Math.abs(cross(dx, dy, x - ax, y - ay)) / length
      const along = (x: number, y: number) => dot(dx, dy, x - ax, y - ay) / length
      if (side(cx, cy) > tol) continue
      for (const [px, py] of [[sx, sy], [ex, ey]]) {
        if (side(px, py) > tol) continue
        const lo = Math.min(along(cx, cy), along(px, py))
        const hi = Math.max(along(cx, cy), along(px, py))
        if (lo >= -tol && hi <= length + tol) {
          leaf = i
          leafIsLeaf = length <= 1.3 * radius
        }
      }
      if (leaf >= 0) break
    }
    if (leaf < 0) {
      waiting.push({ sub, ends: [[sx, sy], [ex, ey]] })
      continue
    }
    for (const c of sub) drop.add(c.i)
    if (leafIsLeaf) drop.add(leaf)
    taken.push([sx, sy], [ex, ey])
    }
  }
  // The second leaf of a double door has no leaf line of its own where the door is drawn half open: an arc that starts where an arc with its leaf ends is the same door
  for (let again = true; again; ) {
    again = false
    for (let k = waiting.length - 1; k >= 0; k--) {
      const w = waiting[k]
      if (!w.ends.some(([x, y]) => taken.some(([tx, ty]) => near(x, y, tx, ty)))) continue
      for (const c of w.sub) drop.add(c.i)
      taken.push(...w.ends)
      waiting.splice(k, 1)
      again = true
    }
  }
  if (drop.size === 0) return segments
  const out: number[] = []
  for (let i = 0; i + 3 < segments.length; i += 4) if (!drop.has(i)) out.push(segments[i], segments[i + 1], segments[i + 2], segments[i + 3])
  return new Float32Array(out)
}

// ---- Pipes laid over the plan are no walls ----

// Two lines closer than this, in metres, can be the two sides of a pipe or a duct run (the plan of another trade laid over this one); a wall that divides rooms is thicker, or ends at other walls and is kept
export const THIN = 0.15
// A closed box of four lines no bigger than this on a side, in metres, standing on its own, is a column: it does not close the gap between two walls (a door is between wall ends, not between a wall and a column)
export const COLUMN = 0.8
// More lines than this near the room and the search for pipes is not made (it compares them in pairs)
const MAX_PIPE_LINES = 4000

// The plan without the pipes in `within`: runs of thin parallel pairs of lines (a pipe is drawn with two) that cross other lines of the plan. A wall's lines end at the walls they meet, a pipe goes through
// them; that is what tells a pipe from a thin partition (which is kept). The bends of a run are followed through the ends that meet, so one crossing marks the whole run. Returns the same lines when
// there is no pipe.
export function dropPipes(segments: ArrayLike<number>, unit: number, within: Box): ArrayLike<number> {
  const thin = THIN / unit
  // Two lines closer than this are one line drawn twice (a wall drawn by two overlapping elements), not the two sides of a pipe
  const dust = 0.03 / unit
  const eps = 0.02 / unit
  const list: number[] = []
  // The very short lines (the pieces of a small circle) are kept apart: they are not compared, only followed from the end of a pipe
  const tiny: number[] = []
  for (let i = 0; i + 3 < segments.length; i += 4) {
    const ax = segments[i]
    const ay = segments[i + 1]
    const bx = segments[i + 2]
    const by = segments[i + 3]
    if (![ax, ay, bx, by].every(Number.isFinite)) continue
    if (Math.max(ax, bx) < within.minX || Math.min(ax, bx) > within.maxX || Math.max(ay, by) < within.minY || Math.min(ay, by) > within.maxY) continue
    const long = Math.hypot(bx - ax, by - ay)
    if (long > eps) list.push(i)
    else if (long > 0) tiny.push(i)
  }
  const m = list.length
  // Three lines at least: the two of a pipe and one it crosses
  if (m < 3 || m > MAX_PIPE_LINES) return segments
  const ax = new Float64Array(m)
  const ay = new Float64Array(m)
  const bx = new Float64Array(m)
  const by = new Float64Array(m)
  const len = new Float64Array(m)
  for (let k = 0; k < m; k++) {
    const i = list[k]
    ax[k] = segments[i]
    ay[k] = segments[i + 1]
    bx[k] = segments[i + 2]
    by[k] = segments[i + 3]
    len[k] = Math.hypot(bx[k] - ax[k], by[k] - ay[k])
  }
  const parent = Int32Array.from({ length: m }, (_, k) => k)
  const root = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]]
    return k
  }
  const join = (p: number, q: number) => {
    parent[root(p)] = root(q)
  }
  const candidate = new Uint8Array(m)
  // Thin parallel pairs. A line belongs to the pair it is closest to, and only if that line is as close to it: the face of a wall 0.08 m from a pipe is not the pipe's second line, the other line of the pipe is
  const pairs: [number, number, number, number][] = []
  const nearest = new Float64Array(m).fill(Infinity)
  // The sides (1 and 2) on which a line has a thin parallel neighbour: a pipe is drawn with two lines, a wall drawn with three or more (layers 0.12 m apart) has neighbours on both sides of its middle lines
  const sides = new Uint8Array(m)
  for (let p = 0; p < m; p++) {
    const dx = (bx[p] - ax[p]) / len[p]
    const dy = (by[p] - ay[p]) / len[p]
    for (let q = p + 1; q < m; q++) {
      const ex = (bx[q] - ax[q]) / len[q]
      const ey = (by[q] - ay[q]) / len[q]
      if (Math.abs(cross(dx, dy, ex, ey)) > 0.03) continue
      const d = Math.abs(cross(dx, dy, (ax[q] + bx[q]) / 2 - ax[p], (ay[q] + by[q]) / 2 - ay[p]))
      if (d < dust || d > thin) continue
      const t0 = dot(dx, dy, ax[q] - ax[p], ay[q] - ay[p])
      const t1 = dot(dx, dy, bx[q] - ax[p], by[q] - ay[p])
      const overlap = Math.min(len[p], Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))
      // The two lines of a pipe are drawn alike: about as long, and side by side along (nearly) all of it. A short line beside a long wall is not its pair
      if (overlap < 0.9 * Math.min(len[p], len[q]) || Math.min(len[p], len[q]) < 0.75 * Math.max(len[p], len[q])) continue
      // On which side of p the line q lies, seen from the same normal for both
      const flip = dx < 0 || (dx === 0 && dy < 0) ? -1 : 1
      pairs.push([p, q, d, flip * cross(dx, dy, (ax[q] + bx[q]) / 2 - ax[p], (ay[q] + by[q]) / 2 - ay[p]) > 0 ? 1 : 2])
      if (d < nearest[p]) nearest[p] = d
      if (d < nearest[q]) nearest[q] = d
    }
  }
  // Lines of one wall are about as far from each other (0.12 and 0.125 m); a pipe has a wall face a little further (0.05 and 0.08 m) that is not one of its lines
  const alike = 0.02 / unit
  for (const [p, q, d, side] of pairs) {
    if (d > nearest[p] + alike || d > nearest[q] + alike) continue
    sides[p] |= side
    sides[q] |= 3 - side
  }
  const same = 0.005 / unit
  for (const [p, q, d] of pairs) {
    if (d > nearest[p] + same || d > nearest[q] + same) continue
    if (sides[p] === 3 || sides[q] === 3) continue
    candidate[p] = candidate[q] = 1
    join(p, q)
  }
  const near = (px: number, py: number, qx: number, qy: number) => Math.hypot(px - qx, py - qy) <= eps
  // Columns: four lines that meet end to end in a closed box
  const side = COLUMN / unit
  const columns: number[][] = []
  const link = Int32Array.from({ length: m }, (_, k) => k)
  const top = (k: number): number => {
    while (link[k] !== k) k = link[k] = link[link[k]]
    return k
  }
  const touching = (p: number, q: number) => near(ax[p], ay[p], ax[q], ay[q]) || near(ax[p], ay[p], bx[q], by[q]) || near(bx[p], by[p], ax[q], ay[q]) || near(bx[p], by[p], bx[q], by[q])
  const smallList: number[] = []
  for (let k = 0; k < m; k++) if (len[k] <= side) smallList.push(k)
  for (let a = 0; a < smallList.length; a++) for (let b = a + 1; b < smallList.length; b++) if (touching(smallList[a], smallList[b])) link[top(smallList[a])] = top(smallList[b])
  const byBox = new Map<number, number[]>()
  for (const k of smallList) byBox.set(top(k), [...(byBox.get(top(k)) ?? []), k])
  const meets = (p: number, x: number, y: number, among: number[]) => among.some(q => q !== p && (near(ax[q], ay[q], x, y) || near(bx[q], by[q], x, y)))
  for (const box of byBox.values()) {
    if (box.length !== 4 || !box.every(p => meets(p, ax[p], ay[p], box) && meets(p, bx[p], by[p], box))) continue
    const xs = box.flatMap(p => [ax[p], bx[p]])
    const ys = box.flatMap(p => [ay[p], by[p]])
    if (Math.max(...xs) - Math.min(...xs) <= side && Math.max(...ys) - Math.min(...ys) <= side) columns.push(box)
  }
  const onColumn = (x: number, y: number) =>
    columns.some(box => box.some(q => {
      const dx = bx[q] - ax[q]
      const dy = by[q] - ay[q]
      const t = Math.min(1, Math.max(0, ((x - ax[q]) * dx + (y - ay[q]) * dy) / (dx * dx + dy * dy)))
      return Math.hypot(ax[q] + dx * t - x, ay[q] + dy * t - y) <= eps
    }))
  const members = [...candidate.keys()].filter(k => candidate[k])
  // The runs go on round their bends: lines of pairs that meet at an end are one run
  for (let a = 0; a < members.length; a++) {
    for (let b = a + 1; b < members.length; b++) {
      const p = members[a]
      const q = members[b]
      if (near(ax[p], ay[p], ax[q], ay[q]) || near(ax[p], ay[p], bx[q], by[q]) || near(bx[p], by[p], ax[q], ay[q]) || near(bx[p], by[p], bx[q], by[q])) join(p, q)
    }
  }
  // A run that goes through a line of the plan (in the middle of both, not at an end) is a pipe
  const pipes = new Set<number>()
  for (const p of members) {
    if (pipes.has(root(p))) continue
    for (let q = 0; q < m; q++) {
      // Only a line of the plan itself is crossed: a pair of thin lines crossing another pair is no proof of a pipe (a wall drawn twice would be taken for one)
      if (candidate[q] || root(q) === root(p)) continue
      const rx = bx[p] - ax[p]
      const ry = by[p] - ay[p]
      const sx = bx[q] - ax[q]
      const sy = by[q] - ay[q]
      const c = cross(rx, ry, sx, sy)
      if (Math.abs(c) < 1e-9 * len[p] * len[q]) continue
      const t = cross(ax[q] - ax[p], ay[q] - ay[p], sx, sy) / c
      const u = cross(ax[q] - ax[p], ay[q] - ay[p], rx, ry) / c
      if (t * len[p] > eps && (1 - t) * len[p] > eps && u * len[q] > eps && (1 - u) * len[q] > eps) {
        pipes.add(root(p))
        break
      }
    }
  }
  // A thin partition (two lines 0.12 m apart) is not a pipe even when a pipe's lines cross it: all its lines end, at both ends, on lines of the plan (at least 0.5 m long, not the side of a column) that are not part of it: the walls it divides. A pipe
  // ends at a column, a unit or a bend, or goes through the wall
  const WALL_LINE = 0.5 / unit
  const inColumn = new Set(columns.flat())
  const onWall = (run: number, x: number, y: number) => {
    for (let q = 0; q < m; q++) {
      if (len[q] < WALL_LINE || root(q) === run || candidate[q] || inColumn.has(q)) continue
      const dx = bx[q] - ax[q]
      const dy = by[q] - ay[q]
      const t = ((x - ax[q]) * dx + (y - ay[q]) * dy) / (dx * dx + dy * dy)
      if (t < -eps / len[q] || t > 1 + eps / len[q]) continue
      const tc = Math.min(1, Math.max(0, t))
      if (Math.hypot(ax[q] + dx * tc - x, ay[q] + dy * tc - y) <= eps) return true
    }
    return false
  }
  for (const root0 of [...pipes]) {
    const run = members.filter(p => root(p) === root0)
    if (run.length > 0 && run.every(p => onWall(root0, ax[p], ay[p]) && onWall(root0, bx[p], by[p]))) pipes.delete(root0)
  }
  // A pair of thin lines that starts at a column is a pipe too (it need not cross anything: it runs from the column to a wall)
  for (const p of members) if (!pipes.has(root(p)) && (onColumn(ax[p], ay[p]) || onColumn(bx[p], by[p]))) pipes.add(root(p))
  const drop = new Set<number>()
  const dropped: number[] = []
  for (const p of members) {
    if (!pipes.has(root(p))) continue
    drop.add(list[p])
    dropped.push(p)
  }
  // The symbol a pipe starts or ends in (a small circle, cut in many short pieces) goes with it: short lines that follow on from an end of the pipe, and from each other
  const small = 0.05 / unit
  const bucket = 2 * eps
  const key = (x: number, y: number) => Math.round(x / bucket) + ',' + Math.round(y / bucket)
  // Short lines, by where they start and end (their index in `segments`)
  const shorts = new Map<string, number[]>()
  const addShort = (i: number) => {
    for (const id of [key(segments[i], segments[i + 1]), key(segments[i + 2], segments[i + 3])]) shorts.set(id, [...(shorts.get(id) ?? []), i])
  }
  for (const i of tiny) addShort(i)
  for (let k = 0; k < m; k++) if (len[k] <= small) addShort(list[k])
  const queue: [number, number][] = []
  for (const p of dropped) queue.push([ax[p], ay[p]], [bx[p], by[p]])
  while (queue.length > 0) {
    const [px, py] = queue.pop()!
    for (let u = -1; u <= 1; u++) {
      for (let v = -1; v <= 1; v++) {
        for (const i of shorts.get(Math.round(px / bucket) + u + ',' + (Math.round(py / bucket) + v)) ?? []) {
          if (drop.has(i)) continue
          if (!near(px, py, segments[i], segments[i + 1]) && !near(px, py, segments[i + 2], segments[i + 3])) continue
          drop.add(i)
          queue.push([segments[i], segments[i + 1]], [segments[i + 2], segments[i + 3]])
        }
      }
    }
  }
  // A column that stands on its own (nothing touches it, a pipe that came from it is gone) closes nothing: it is left out, so it does not make a door of the way between two walls
  for (const box of columns) {
    const xs = box.flatMap(p => [ax[p], bx[p]])
    const ys = box.flatMap(p => [ay[p], by[p]])
    const x0 = Math.min(...xs) - 2 * eps
    const x1 = Math.max(...xs) + 2 * eps
    const y0 = Math.min(...ys) - 2 * eps
    const y1 = Math.max(...ys) + 2 * eps
    const alone = list.every((i, k) => box.includes(k) || drop.has(i) || Math.max(ax[k], bx[k]) < x0 || Math.min(ax[k], bx[k]) > x1 || Math.max(ay[k], by[k]) < y0 || Math.min(ay[k], by[k]) > y1)
    if (alone) for (const p of box) drop.add(list[p])
  }
  if (drop.size === 0) return segments
  const out: number[] = []
  for (let i = 0; i + 3 < segments.length; i += 4) if (!drop.has(i)) out.push(segments[i], segments[i + 1], segments[i + 2], segments[i + 3])
  return new Float32Array(out)
}

// The room under the point, in two looks: a whole-plan one that finds it, and a second one of that room alone at the finest the grid allows, whose outline is then put on the plan's own walls
export function findRoom(raster: RoomRaster, point: Pt): DetectResult {
  const coarse = detectRoom(raster, point)
  if (!coarse.ok) return coarse
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of coarse.outline) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  // Around the room: the gap that was closed and a little more, so the closing sees the same walls
  const base = coarse.gap / raster.unit + Math.max(0.3 / raster.unit, 4 * raster.cell)
  const first = Math.abs(polygonArea(coarse.outline))
  let outline = coarse.outline
  let cell = raster.cell
  let segments: ArrayLike<number> = raster.segments
  // The pipes that run through the room are not its walls: the second look, and the fitting to the walls, are made without them. Without a pipe the room can be bigger than the first look found it
  // (a pipe along a wall or round a shaft cut it short), so when the room runs out of the window it is looked at again in a bigger one
  for (const extra of [0, 4, 12, 40]) {
    const pad = base + extra / raster.unit
    const around = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
    const cleaned = dropDoorSwings(dropPipes(raster.segments, raster.unit, around), raster.unit, around)
    const piped = cleaned !== raster.segments
    if (extra === 0 || piped) segments = cleaned
    const fine = rasterize(cleaned, raster.unit, around)
    if (!fine) break
    const boxes = findCrossBoxes(cleaned, raster.unit, around)
    let second = detectRoom(fine, point, [coarse.gap], CLOSE, boxes)
    // The coarse grid closes a gap by whole cells (a gap of 6 cm is closed as 10 cm when a cell is 5 cm); the fine one closes exactly the gap that is asked for, so the door the coarse look closed may stay
    // open for it. The next bigger gap is tried then
    if (!second.ok && second.reason === 'open') {
      const bigger = GAPS.filter(g => g > coarse.gap).sort((a, b) => a - b)[0]
      if (bigger !== undefined) second = detectRoom(fine, point, [bigger], CLOSE, boxes)
    }
    if (!second.ok) {
      if (piped && second.reason === 'open') continue
      break
    }
    // The second look must find the same room: about the same area, and more only by as much as the shafts it took in (or as much as the pipes took away from the first look)
    const area = Math.abs(polygonArea(second.outline))
    const shafts = boxes.reduce((sum, box) => sum + (box.maxX - box.minX) * (box.maxY - box.minY), 0)
    if (area >= 0.85 * first && (piped || area <= 1.15 * first + 1.1 * shafts)) {
      outline = second.outline
      cell = fine.cell
    }
    break
  }
  const tolerance = Math.max(4 * cell, 0.01 / raster.unit)
  return { ok: true, outline: snapOutline(absorbStrips(flattenSmallFeatures(outline, STEP / raster.unit, DEPTH / raster.unit), segments, raster.unit, tolerance), segments, tolerance), gap: coarse.gap }
}

// The outline of several rooms taken as one: the union of their outlines. Neighbouring rooms stand a wall apart (each outline lies on the face of the wall), so the union is drawn into a grid and the
// walls between them are closed, the smallest gap (in metres) that makes ONE piece; the edge of that piece is traced and reduced. Null when the rooms do not touch even across the biggest gap.
export const MERGE_GAPS = [0.3, 0.6, 1.2]
export function mergeOutlines(outlines: readonly (readonly Pt[])[]): Pt[] | null {
  const polygons = outlines.filter(outline => outline.length >= 3)
  if (polygons.length === 0) return null
  const all = polygons.flat()
  const minX = Math.min(...all.map(p => p.x))
  const maxX = Math.max(...all.map(p => p.x))
  const minY = Math.min(...all.map(p => p.y))
  const maxY = Math.max(...all.map(p => p.y))
  const cell = Math.max(0.02, (Math.max(maxX - minX, maxY - minY) + 2 * MERGE_GAPS[2]) / 1500)
  const pad = Math.ceil(MERGE_GAPS[2] / cell) + 2
  const width = Math.ceil((maxX - minX) / cell) + 2 * pad + 1
  const height = Math.ceil((maxY - minY) / cell) + 2 * pad + 1
  // The rooms, filled row by row: the cells whose centre lies between a pair of crossings of the row with an edge
  const mask = new Uint8Array(width * height)
  for (const polygon of polygons) {
    for (let row = 0; row < height; row++) {
      const y = minY + (row - pad + 0.5) * cell
      const crossings: number[] = []
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i]
        const b = polygon[(i + 1) % polygon.length]
        if (a.y > y !== b.y > y) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
      }
      crossings.sort((p, q) => p - q)
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.max(0, Math.ceil((crossings[k] - minX) / cell + pad - 0.5))
        const to = Math.min(width - 1, Math.floor((crossings[k + 1] - minX) / cell + pad - 0.5))
        for (let x = from; x <= to; x++) mask[row * width + x] = 1
      }
    }
  }
  for (const gap of MERGE_GAPS) {
    const closed = closeRegion(mask, width, height, Math.ceil(gap / 2 / cell))
    if (pieces(closed, width) !== 1) continue
    const corners = traceOutline(closed, width, height).map(p => ({ x: minX + (p.x - pad) * cell, y: minY + (p.y - pad) * cell }))
    const outline = simplify(corners, cell * 1.5)
    return outline.length >= 3 ? outline : null
  }
  return null
}

// How many separate pieces the filled cells make (4 neighbours)
function pieces(mask: Uint8Array, width: number): number {
  const seen = new Uint8Array(mask.length)
  const stack = new Int32Array(mask.length)
  let count = 0
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    count++
    let top = 0
    stack[top++] = start
    seen[start] = 1
    while (top > 0) {
      const at = stack[--top]
      const x = at % width
      for (const n of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (n >= 0 && n < mask.length && mask[n] && !seen[n]) {
          seen[n] = 1
          stack[top++] = n
        }
      }
    }
  }
  return count
}

// ---- The outer outline of a building ----

// The biggest gap in the outer wall (a door or a window drawn as an opening) that is still closed, in metres
export const PERIMETER_GAP = 0.3
// Two lines this close or closer (metres) are a pipe, not a wall
export const PAIR = 0.16
export const MIN_BUILDING = 4

// The outline of the whole building: the outer face of its outer walls. Everything the walls enclose counts, so no room has to be found; the lines are drawn into a grid and thickened until the gaps of the
// outer wall close, the grid is flooded from outside, and what the flood did not reach is the building (the flood's own skirt, the thickness it was blocked early by, is taken off again). Pipes and door
// swings are left out first, as for a room: a pipe that runs into the wall would otherwise enclose a piece of its own. Null when the walls do not close (the flood gets in everywhere).
export function findPerimeter(segments: ArrayLike<number>, unit: number): Pt[] | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i + 1 < segments.length; i += 2) {
    const x = segments[i]
    const y = segments[i + 1]
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  if (!Number.isFinite(minX)) return null
  const all = { minX, minY, maxX, maxY }
  // Two lines a hand apart (a pipe drawn with two lines, the thickness of a duct) are no wall of the building: a pipe that loops back to the wall would enclose a piece of its own
  const cleaned = dropLinePairs(dropDoorSwings(dropPipes(segments, unit, all), unit, all), PAIR / unit)
  // Free space round the drawing, wider than the walls are thickened: a building that fills its sheet would otherwise have no outside for the flood to start from
  const air = (2 * PERIMETER_GAP + 1) / unit
  const raster = rasterize(cleaned, unit, { minX: minX - air, minY: minY - air, maxX: maxX + air, maxY: maxY + air })
  if (!raster) return null
  const { width, height, cell } = raster
  const radius = Math.max(1, Math.ceil(PERIMETER_GAP / unit / cell / 2))
  const blocked = thicken(raster.lines, width, height, radius)
  // The flood from the corner of the grid (a margin of free cells surrounds the plan)
  const outside = new Uint8Array(blocked.length)
  const stack = new Int32Array(blocked.length)
  let top = 0
  stack[top++] = 0
  outside[0] = 1
  while (top > 0) {
    const at = stack[--top]
    const x = at % width
    for (const n of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
      if (n >= 0 && n < blocked.length && !blocked[n] && !outside[n]) {
        outside[n] = 1
        stack[top++] = n
      }
    }
  }
  // The skirt is taken off on a grid with a band of outside cells all round: a wall on the very edge of the drawing must be taken back to its line like any other
  const padded = width + 2 * radius
  const heightPadded = height + 2 * radius
  const around = new Uint8Array(padded * heightPadded).fill(1)
  for (let y = 0; y < height; y++) around.set(outside.subarray(y * width, (y + 1) * width), (y + radius) * padded + radius)
  const skirt = thicken(around, padded, heightPadded, radius)
  const inside = new Uint8Array(blocked.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) inside[y * width + x] = skirt[(y + radius) * padded + x + radius] ? 0 : 1
  // Only the biggest piece: a loose shape that the walls enclose elsewhere in the drawing is not the building
  const label = new Int32Array(inside.length)
  let best = 0
  let bestSize = 0
  let next = 0
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || label[start]) continue
    next++
    let size = 0
    top = 0
    stack[top++] = start
    label[start] = next
    while (top > 0) {
      const at = stack[--top]
      size++
      const x = at % width
      for (const n of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (n >= 0 && n < inside.length && inside[n] && !label[n]) {
          label[n] = next
          stack[top++] = n
        }
      }
    }
    if (size > bestSize) {
      bestSize = size
      best = next
    }
  }
  // Walls that enclose less than this (square metres) are no building: a lone line is a sliver one cell wide
  if (best === 0 || bestSize * (cell * unit) ** 2 < MIN_BUILDING) return null
  const mask = new Uint8Array(inside.length)
  for (let i = 0; i < mask.length; i++) mask[i] = label[i] === best ? 1 : 0
  const traced = traceOutline(mask, width, height)
  const polygon = simplify(traced, 2).map(p => ({ x: raster.minX + p.x * cell, y: raster.minY + p.y * cell }))
  if (polygon.length < 3) return null
  const tolerance = Math.max(4 * cell, 0.01 / unit)
  return snapOutline(polygon, cleaned, tolerance)
}

// The lines that have a parallel one no further than `reach` (and not on top of it: 2 % of the reach is a line drawn twice) that covers at least half of the shorter of the two are dropped, both of them
export function dropLinePairs(segments: ArrayLike<number>, reach: number): ArrayLike<number> {
  const count = Math.floor(segments.length / 4)
  if (count > 20000) return segments
  const drop = new Uint8Array(count)
  let any = false
  const ux = new Float64Array(count)
  const uy = new Float64Array(count)
  const length = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    const dx = segments[4 * i + 2] - segments[4 * i]
    const dy = segments[4 * i + 3] - segments[4 * i + 1]
    length[i] = Math.hypot(dx, dy)
    ux[i] = length[i] > 0 ? dx / length[i] : 0
    uy[i] = length[i] > 0 ? dy / length[i] : 0
  }
  for (let i = 0; i < count; i++) {
    if (length[i] < 2 * reach) continue
    const x = segments[4 * i]
    const y = segments[4 * i + 1]
    for (let j = i + 1; j < count; j++) {
      if (length[j] < 2 * reach || Math.abs(ux[i] * uy[j] - uy[i] * ux[j]) > 0.01) continue
      // Distance of j from the line of i, and how much of the two overlap along it
      const across = Math.abs((segments[4 * j] - x) * -uy[i] + (segments[4 * j + 1] - y) * ux[i])
      if (across > reach || across < 0.02 * reach) continue
      const a0 = (segments[4 * j] - x) * ux[i] + (segments[4 * j + 1] - y) * uy[i]
      const a1 = (segments[4 * j + 2] - x) * ux[i] + (segments[4 * j + 3] - y) * uy[i]
      const overlap = Math.min(length[i], Math.max(a0, a1)) - Math.max(0, Math.min(a0, a1))
      if (overlap >= 0.5 * Math.min(length[i], length[j])) {
        drop[i] = 1
        drop[j] = 1
        any = true
      }
    }
  }
  if (!any) return segments
  const kept: number[] = []
  for (let i = 0; i < count; i++) if (!drop[i]) kept.push(segments[4 * i], segments[4 * i + 1], segments[4 * i + 2], segments[4 * i + 3])
  return new Float32Array(kept)
}
