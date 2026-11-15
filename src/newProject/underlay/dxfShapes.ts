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
  let entities: any[]
  try {
    entities = (new DxfParser().parseSync(text) as any)?.entities ?? []
  } catch {
    throw new Error('Not a readable DXF: nothing to draw')
  }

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
