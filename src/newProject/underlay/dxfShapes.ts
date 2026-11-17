// The lines of a DXF drawing, as paths of points in the drawing's own units. Only the plain 2D
// entities a floor plan is made of are read (LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC); blocks, text
// and the rest are left out. Pure: text in, numbers out.

import DxfParser from 'dxf-parser'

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

export interface DxfShapes {
  paths: Pt[][]
  box: Box
  // Metres per drawing unit when the file says what its unit is (INSUNITS); undefined when it does not
  unit?: number
}

// AutoCAD's INSUNITS code -> metres per unit (0, unitless, and the codes that no building is drawn in give nothing)
export function metresPerUnit(code: unknown): number | undefined {
  const table: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 7: 1000 }
  return typeof code === 'number' ? table[code] : undefined
}

// A drawing whose file does not say its unit: metres when it is up to 300 units across, centimetres up to 5000 (a 3 to
// 50 m building), millimetres beyond (a building is at least 5 m, which is 5000 mm)
export function guessMetresPerUnit(extent: number): number {
  if (!(extent > 0) || extent <= 300) return 1
  return extent < 5000 ? 0.01 : 0.001
}

const SEGMENTS_PER_TURN = 48
const TURN = Math.PI * 2
// A drawing this heavy is not a floor plan: refuse it instead of freezing the tab
const MAX_PATHS = 200_000
const MAX_POINTS = 2_000_000
// Coordinates beyond this make the picture's size overflow
const MAX_COORDINATE = 1e12

const finite = (point: { x?: number; y?: number } | undefined): point is Pt =>
  !!point && Number.isFinite(point.x) && Number.isFinite(point.y) && Math.abs(point.x as number) <= MAX_COORDINATE && Math.abs(point.y as number) <= MAX_COORDINATE

const sound = (radius: unknown): radius is number => typeof radius === 'number' && Number.isFinite(radius) && radius > 0 && radius <= MAX_COORDINATE

function arc(centre: Pt, radius: number, start: number, end: number): Pt[] {
  // The sweep runs counter-clockwise from start to end; equal angles are a full turn
  let sweep = (((end - start) % TURN) + TURN) % TURN
  if (sweep === 0) sweep = TURN
  const steps = Math.max(4, Math.ceil((sweep / TURN) * SEGMENTS_PER_TURN))

  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = start + (sweep * i) / steps
    return { x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) }
  })
}

export function readDxfShapes(text: string): DxfShapes {
  let parsed: any
  try {
    parsed = new DxfParser().parseSync(text)
  } catch {
    throw new Error('Not a readable DXF: nothing to draw')
  }

  return { ...shapesFromEntities(parsed?.entities ?? []), unit: metresPerUnit(parsed?.header?.$INSUNITS) }
}

// The same drawing rules for any source of entities shaped like the DXF parser's (the DWG reader hands over its own
// in that shape): LINE and polylines with `vertices`, CIRCLE and ARC with `center`, `radius` and angles in radians
export function shapesFromEntities(entities: any[]): DxfShapes {
  const paths: Pt[][] = []

  for (const entity of entities) {
    // Paper-space layouts and hidden entities are not part of the floor
    if (entity.inPaperSpace || entity.visible === false) continue
    if (paths.length >= MAX_PATHS) throw new Error('The DXF is too complex to draw')

    if (entity.type === 'LINE') {
      const [a, b] = entity.vertices ?? []
      if (finite(a) && finite(b)) paths.push([a, b].map(({ x, y }) => ({ x, y })))
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const points: Pt[] = (entity.vertices ?? []).filter(finite).map(({ x, y }: Pt) => ({ x, y }))
      if (points.length >= 2) {
        if (entity.shape && (points[0].x !== points[points.length - 1].x || points[0].y !== points[points.length - 1].y)) points.push({ ...points[0] })
        paths.push(points)
      }
    } else if (entity.type === 'CIRCLE' && finite(entity.center) && sound(entity.radius)) {
      paths.push(arc(entity.center, entity.radius, 0, TURN))
    } else if (entity.type === 'ARC' && finite(entity.center) && sound(entity.radius)) {
      const start = entity.startAngle ?? 0
      const end = entity.endAngle ?? TURN
      if (Number.isFinite(start) && Number.isFinite(end)) paths.push(arc(entity.center, entity.radius, start, end))
    }
  }

  if (paths.length === 0) throw new Error('The DXF has nothing to draw')
  if (paths.reduce((sum, path) => sum + path.length, 0) > MAX_POINTS) throw new Error('The DXF is too complex to draw')

  const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const point of paths.flat()) {
    box.minX = Math.min(box.minX, point.x)
    box.minY = Math.min(box.minY, point.y)
    box.maxX = Math.max(box.maxX, point.x)
    box.maxY = Math.max(box.maxY, point.y)
  }

  // An arc of a huge circle can still leave points outside what a picture can hold
  if (![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite) || box.maxX - box.minX > MAX_COORDINATE || box.maxY - box.minY > MAX_COORDINATE) {
    throw new Error('The DXF has nothing to draw')
  }

  return { paths, box }
}
