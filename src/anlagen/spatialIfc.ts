// The project structure of a Konzept (Gelände > Gebäude > Ebene > Raum) as IFC4 entities, and back:
//   IFCSITE > IFCBUILDING > IFCBUILDINGSTOREY (Elevation, in metres) > IFCSPACE (Name = the room number, LongName = its name), each linked to its parent by IFCRELAGGREGATES.
// It is added to the Vorlage file of the concept (which holds IFCPROJECT as #1) and read from it. Pure: text in, text out.
import { encodeStepString } from '../projectSetup/ifcSetup.ts'
import { entitiesOf, guidOf, isRef, type Entity } from './vorlageIfc.ts'

export type SpatialKind = 'site' | 'building' | 'storey' | 'space'

export interface SpatialRow {
  id: string
  kind: SpatialKind
  name: string
  parentId: string | null
  // Ebenen: the height of the level, in metres. Gelände: the height above sea level (IfcSite.RefElevation), in metres
  elevation?: number
  // Gelände only: the true north of the project (IfcGeometricRepresentationContext.TrueNorth), in degrees clockwise from the top of the plans (0 = north points up, 90 = to the right); undefined = not set.
  // The file has one true north: the first Gelände that has it is written, and it is read back into the first Gelände
  orientation?: number
  // Räume only
  number?: string
}

const ENTITY: Record<SpatialKind, string> = { site: 'IFCSITE', building: 'IFCBUILDING', storey: 'IFCBUILDINGSTOREY', space: 'IFCSPACE' }
const KIND_OF = new Map(Object.entries(ENTITY).map(([kind, name]) => [name, kind as SpatialKind]))
const text = (value: string) => `'${encodeStepString(value)}'`
const real = (value: number) => (Number.isInteger(value) ? `${value}.` : String(value))

// The same rows in the order they are written: each parent before its children, siblings as they are listed
function ordered(rows: readonly SpatialRow[]): SpatialRow[] {
  const out: SpatialRow[] = []
  const walk = (parentId: string | null) => {
    for (const row of rows.filter(item => item.parentId === parentId)) {
      out.push(row)
      walk(row.id)
    }
  }
  walk(null)
  return out
}

// `source` is a Vorlage IFC (written by writeVorlageIfc): the entities are added before the end of its DATA section
export function appendSpatial(source: string, rows: readonly SpatialRow[]): string {
  if (rows.length === 0) return source
  const end = source.lastIndexOf('ENDSEC;')
  if (end < 0) return source
  let next = 0
  for (const match of source.matchAll(/^#(\d+)=/gm)) next = Math.max(next, Number(match[1]))
  const refs = new Map<string, string>()
  const lines: string[] = []
  const add = (body: string): string => {
    next++
    lines.push(`#${next}=${body};`)
    return `#${next}`
  }
  const paths = new Map<string, string>()
  const walked = ordered(rows)
  // True north: the context of the file gets a direction (x, y) in the plane of the plans, north = (sin, cos) of the angle
  const north = rows.find(row => row.kind === 'site' && row.orientation !== undefined)?.orientation
  let context = source
  if (north !== undefined) {
    const radians = (north * Math.PI) / 180
    const direction = add(`IFCDIRECTION((${real(Number(Math.sin(radians).toFixed(10)))},${real(Number(Math.cos(radians).toFixed(10)))}))`)
    context = source.replace(/^(#\d+=IFCGEOMETRICREPRESENTATIONCONTEXT\(.*),\$\);/m, `$1,${direction});`)
  }
  for (const row of walked) {
    const path = `${row.parentId ? paths.get(row.parentId) : ''}/${row.kind}:${row.name}`
    paths.set(row.id, path)
    const guid = `'${guidOf(`spatial:${path}:${row.id}`)}'`
    const head = `${guid},$,${text(row.kind === 'space' ? (row.number ?? '') : row.name)},$,$,$,$,${row.kind === 'space' ? text(row.name) : '$'},.ELEMENT.`
    const body =
      row.kind === 'site'
        ? `IFCSITE(${head},$,$,${row.elevation === undefined ? '$' : real(row.elevation)},$,$)`
        : row.kind === 'building'
          ? `IFCBUILDING(${head},$,$,$)`
          : row.kind === 'storey'
            ? `IFCBUILDINGSTOREY(${head},${row.elevation === undefined ? '$' : real(row.elevation)})`
            : `IFCSPACE(${head},.INTERNAL.,$)`
    refs.set(row.id, add(body))
  }
  for (const parent of [null, ...walked.map(row => row.id)]) {
    const kids = rows.filter(row => row.parentId === parent)
    if (kids.length === 0) continue
    const from = parent === null ? '#1' : refs.get(parent)
    const guid = guidOf(`spatial-aggregates:${parent ?? 'project'}:${kids.map(kid => kid.id).join(',')}`)
    add(`IFCRELAGGREGATES('${guid}',$,$,$,${from},(${kids.map(kid => refs.get(kid.id)).join(',')}))`)
  }
  // The replacement above keeps the line breaks, only the TrueNorth of the context changed length
  const cut = context.lastIndexOf('ENDSEC;')
  return `${context.slice(0, cut)}${lines.join('\n')}\n${context.slice(cut)}`
}

// The structure a file holds (empty when it has none), with the ids of its rows made fresh
export function readSpatialIfc(source: string): SpatialRow[] {
  const found = entitiesOf(source)
  const byId = new Map(found.map(entity => [entity.id, entity]))
  const children = new Map<number, number[]>()
  for (const entity of found) {
    if (entity.name !== 'IFCRELAGGREGATES') continue
    const parent = entity.args[4]
    const related = entity.args[5]
    if (isRef(parent) && Array.isArray(related)) children.set(parent.ref, [...(children.get(parent.ref) ?? []), ...related.filter(isRef).map(item => item.ref)])
  }
  const rows: SpatialRow[] = []
  let count = 0
  const read = (entity: Entity, parentId: string | null) => {
    const kind = KIND_OF.get(entity.name)
    if (!kind) return
    const name = (index: number) => (typeof entity.args[index] === 'string' ? (entity.args[index] as string) : '')
    const id = `r${++count}`
    const row: SpatialRow = { id, kind, name: kind === 'space' ? name(7) : name(2), parentId }
    if (kind === 'storey' && typeof entity.args[9] === 'number') row.elevation = entity.args[9]
    // IfcSite.RefElevation: the height of the Gelände above sea level
    if (kind === 'site' && typeof entity.args[11] === 'number') row.elevation = entity.args[11]
    if (kind === 'site' && north !== undefined && !northTaken) {
      row.orientation = north
      northTaken = true
    }
    if (kind === 'space') row.number = name(2)
    rows.push(row)
    for (const childRef of children.get(entity.id) ?? []) {
      const child = byId.get(childRef)
      if (child) read(child, id)
    }
  }
  const project = found.find(entity => entity.name === 'IFCPROJECT')
  // True north: the direction of the first context that has one, as degrees clockwise from the top of the plans
  let north: number | undefined
  let northTaken = false
  for (const ref of project && Array.isArray(project.args[7]) ? project.args[7] : []) {
    const context = isRef(ref) ? byId.get(ref.ref) : undefined
    const direction = context && isRef(context.args[5]) ? byId.get(context.args[5].ref) : undefined
    const ratios = direction?.args[0]
    if (north === undefined && Array.isArray(ratios) && typeof ratios[0] === 'number' && typeof ratios[1] === 'number') {
      north = Math.round((((Math.atan2(ratios[0], ratios[1]) * 180) / Math.PI + 360) % 360) * 100) / 100
    }
  }
  for (const siteRef of project ? (children.get(project.id) ?? []) : []) {
    const site = byId.get(siteRef)
    if (site) read(site, null)
  }
  return rows
}
