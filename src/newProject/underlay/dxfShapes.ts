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

const finite = (point: { x?: number; y?: number } | undefined): point is Pt =>
  !!point && Number.isFinite(point.x) && Number.isFinite(point.y)

function arc(centre: Pt, radius: number, start: number, end: number): Pt[] {
  // The sweep runs counter-clockwise from start to end
  let sweep = end - start
  while (sweep <= 0) sweep += Math.PI * 2
  const steps = Math.max(4, Math.ceil((sweep / (Math.PI * 2)) * SEGMENTS_PER_TURN))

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
    if (entity.type === 'LINE') {
      const [a, b] = entity.vertices ?? []
      if (finite(a) && finite(b)) paths.push([a, b].map(({ x, y }) => ({ x, y })))
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const points: Pt[] = (entity.vertices ?? []).filter(finite).map(({ x, y }: Pt) => ({ x, y }))
      if (points.length >= 2) {
        if (entity.shape && (points[0].x !== points[points.length - 1].x || points[0].y !== points[points.length - 1].y)) points.push({ ...points[0] })
        paths.push(points)
      }
    } else if (entity.type === 'CIRCLE' && finite(entity.center) && entity.radius > 0) {
      paths.push(arc(entity.center, entity.radius, 0, Math.PI * 2))
    } else if (entity.type === 'ARC' && finite(entity.center) && entity.radius > 0) {
      paths.push(arc(entity.center, entity.radius, entity.startAngle ?? 0, entity.endAngle ?? Math.PI * 2))
    }
  }

  if (paths.length === 0) throw new Error('The DXF has nothing to draw')

  const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const point of paths.flat()) {
    box.minX = Math.min(box.minX, point.x)
    box.minY = Math.min(box.minY, point.y)
    box.maxX = Math.max(box.maxX, point.x)
    box.maxY = Math.max(box.maxY, point.y)
  }

  return { paths, box }
}
