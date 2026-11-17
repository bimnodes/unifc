// The lines of a DWG drawing, read with LibreDWG (WebAssembly, loaded only when a DWG is opened) and drawn by the
// same rules as a DXF: LINE, polylines, CIRCLE and ARC of the model space, on the layers that are on, with the
// blocks (INSERT) placed where they are used. Text, hatches, dimensions and the rest are left out.

import { metresPerUnit, shapesFromEntities, type DxfShapes } from './dxfShapes.ts'

interface Pt3 {
  x: number
  y: number
}

// What is used of LibreDWG's database (DwgDatabase)
interface DwgDb {
  entities: any[]
  header?: { INSUNITS?: number }
  tables?: {
    BLOCK_RECORD?: { entries: Array<{ name: string; handle: string; entities?: any[] }> }
    LAYER?: { entries: Array<{ name: string; off?: boolean; frozen?: boolean }> }
  }
}

const MAX_DEPTH = 4
// Blocks inside blocks can multiply: past this many entities the drawing is too heavy to draw
const MAX_ENTITIES = 500_000

interface Placement {
  dx: number
  dy: number
  scale: number
  cos: number
  sin: number
}

const IDENTITY: Placement = { dx: 0, dy: 0, scale: 1, cos: 1, sin: 0 }

const place = (p: Placement, point: Pt3): Pt3 => ({
  x: p.dx + p.scale * (point.x * p.cos - point.y * p.sin),
  y: p.dy + p.scale * (point.x * p.sin + point.y * p.cos),
})

// A bulge of a polyline segment is an arc: its points are added, so curved walls and doors keep their shape
function withBulges(vertices: Array<Pt3 & { bulge?: number }>, closed: boolean): Pt3[] {
  const out: Pt3[] = []
  const count = vertices.length
  for (let i = 0; i < count; i++) {
    const a = vertices[i]
    out.push({ x: a.x, y: a.y })
    const b = vertices[(i + 1) % count]
    if (i === count - 1 && !closed) break
    const bulge = a.bulge ?? 0
    if (!bulge || !Number.isFinite(bulge)) continue
    const chord = Math.hypot(b.x - a.x, b.y - a.y)
    if (chord === 0) continue
    const angle = 4 * Math.atan(bulge)
    const steps = Math.max(2, Math.ceil(Math.abs(angle) / (Math.PI / 12)))
    const radius = chord / (2 * Math.sin(Math.abs(angle) / 2))
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const toCentre = Math.sqrt(Math.max(radius * radius - (chord / 2) ** 2, 0)) * (bulge > 0 ? 1 : -1) * (Math.abs(angle) > Math.PI ? -1 : 1)
    const centre = { x: mid.x - (toCentre * (b.y - a.y)) / chord, y: mid.y + (toCentre * (b.x - a.x)) / chord }
    const start = Math.atan2(a.y - centre.y, a.x - centre.x)
    for (let step = 1; step < steps; step++) {
      const at = start + (angle * step) / steps
      out.push({ x: centre.x + radius * Math.cos(at), y: centre.y + radius * Math.sin(at) })
    }
  }
  return out
}

export function shapesFromDwg(db: DwgDb): DxfShapes {
  const records = db.tables?.BLOCK_RECORD?.entries ?? []
  const model = records.find(record => /^\*model_space$/i.test(record.name))
  const blocks = new Map(records.map(record => [record.name, record.entities ?? []]))
  // Layers switched off or frozen are not part of what is seen
  const hidden = new Set((db.tables?.LAYER?.entries ?? []).filter(layer => layer.off || layer.frozen).map(layer => layer.name))
  const out: any[] = []

  let visited = 0
  const walk = (entities: any[], p: Placement, depth: number) => {
    for (const entity of entities) {
      // Counted whatever the entity is: blocks inside blocks that hold no lines still multiply
      if (++visited > MAX_ENTITIES || out.length > MAX_ENTITIES) throw new Error('The DWG is too complex to draw')
      if (entity.isVisible === false || hidden.has(entity.layer)) continue

      switch (entity.type) {
        case 'LINE':
          if (entity.startPoint && entity.endPoint) out.push({ type: 'LINE', vertices: [place(p, entity.startPoint), place(p, entity.endPoint)] })
          break
        case 'LWPOLYLINE':
        case 'POLYLINE2D':
        case 'POLYLINE3D': {
          const closed = entity.type === 'LWPOLYLINE' ? ((entity.flag ?? 0) & 512) !== 0 : ((entity.flag ?? 0) & 1) !== 0
          const vertices = withBulges(entity.vertices ?? [], closed)
          out.push({ type: 'LWPOLYLINE', shape: closed, vertices: vertices.map(point => place(p, point)) })
          break
        }
        case 'CIRCLE':
        case 'ARC': {
          if (!entity.center) break
          // A circle or arc is turned by the placement; a stretched block is drawn with its x scale
          const turn = Math.atan2(p.sin, p.cos)
          const arc = entity.type === 'ARC'
          out.push({
            type: entity.type,
            center: place(p, entity.center),
            radius: entity.radius * Math.abs(p.scale),
            ...(arc ? { startAngle: entity.startAngle + turn + (p.scale < 0 ? Math.PI : 0), endAngle: entity.endAngle + turn + (p.scale < 0 ? Math.PI : 0) } : {}),
          })
          break
        }
        case 'INSERT': {
          if (depth >= MAX_DEPTH) break
          const content = blocks.get(entity.name)
          if (!content?.length || !entity.insertionPoint) break
          // A block that is stretched unevenly or turned in space is placed by its x scale only
          const scale = Number.isFinite(entity.xScale) && entity.xScale !== 0 ? entity.xScale : 1
          const rotation = Number.isFinite(entity.rotation) ? entity.rotation : 0
          const at = place(p, entity.insertionPoint)
          const turn = Math.atan2(p.sin, p.cos) + rotation
          const total = scale * p.scale
          walk(content, { dx: at.x, dy: at.y, scale: total, cos: Math.cos(turn), sin: Math.sin(turn) }, depth + 1)
          break
        }
        default:
          break
      }
    }
  }

  const modelEntities = model ? db.entities.filter(entity => entity.ownerBlockRecordSoftId === model.handle) : db.entities
  walk(modelEntities, IDENTITY, 0)

  try {
    return { ...shapesFromEntities(out), unit: metresPerUnit(db.header?.INSUNITS) }
  } catch (error) {
    throw new Error((error as Error).message.replace('DXF', 'DWG'))
  }
}

// The wasm file next to the library: Vite gives it its own address in the build
const WASM_URL = new URL('../../../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', import.meta.url).href

// One WebAssembly module for every DWG read (each one holds its own memory): made on first use, made again if a read fails
let library: Promise<{ lib: any; type: number }> | null = null

function loadLibrary() {
  library ??= import('@mlightcad/libredwg-web').then(async ({ LibreDwg, Dwg_File_Type, createModule }) => {
    const instance = await createModule({ locateFile: (name: string) => (name.endsWith('.wasm') ? WASM_URL : name) })
    return { lib: LibreDwg.createByWasmInstance(instance), type: Dwg_File_Type.DWG as number }
  })
  library.catch(() => (library = null))
  return library
}

export async function readDwgShapes(bytes: ArrayBuffer): Promise<DxfShapes> {
  const { lib, type } = await loadLibrary()
  try {
    const data = lib.dwg_read_data(bytes, type)
    if (!data) throw new Error('Not a readable DWG: nothing to draw')
    try {
      return shapesFromDwg(lib.convert(data) as unknown as DwgDb)
    } finally {
      lib.dwg_free(data)
    }
  } catch (error) {
    // After a failed read the module's memory may be spoiled: the next one starts a fresh module
    library = null
    throw error
  }
}
