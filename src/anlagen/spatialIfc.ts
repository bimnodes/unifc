// The project structure of a Konzept (Gelände > Gebäude > Ebene > Raum) as IFC4 entities, and back:
//   IFCSITE > IFCBUILDING > IFCBUILDINGSTOREY (Elevation, in metres) > IFCSPACE (Name = the room number, LongName = its name), each linked to its parent by IFCRELAGGREGATES.
// It is added to the Vorlage file of the concept (which holds IFCPROJECT as #1) and read from it. Pure: text in, text out.
import { encodeStepString } from '../projectSetup/ifcSetup.ts'
import { entitiesOf, guidOf, isRef, type Arg, type Entity } from './vorlageIfc.ts'

// A wall of an Ebene: a rectangle in plan (four corners, metres east and north of the point 0,0 of the Ebene), extruded over the height of the Ebene. Written as an IfcWall of an IfcWallType per kind and thickness
export interface SpatialWall {
  corners: { x: number; y: number }[]
  exterior: boolean
}

// An Exemplar in a Raum, as written into the file: an element of the class of its Objekt's type (IfcPump for IfcPumpType), of that type (IfcRelDefinesByType) and contained in its Raum
export interface SpatialInstance {
  // The id of the Raum row it is in
  roomId: string
  name: string
  serial: number
  // The type of its Objekt (IfcPumpType ...) and its PredefinedType
  ifcClass: string
  predefined?: string
  // The GlobalId of the Objekt's type entity (nodeGuidOf)
  typeGuid: string
  // Metres east and north of the 0,0 of its Ebene
  position?: { x: number; y: number }
}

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
  // Räume: the shape of the room in the Grundriss; Ebenen: the perimeter of the building (the outer face of its outer walls), the corners in metres east and north of the point 0,0 of its Ebene. Written as the footprint of the IfcSpace (an extrusion over the Ebene's height)
  outline?: { x: number; y: number }[]
  // Ebenen only: the walls found in the gap between the perimeter and the Räume
  walls?: SpatialWall[]
}

const ENTITY: Record<SpatialKind, string> = { site: 'IFCSITE', building: 'IFCBUILDING', storey: 'IFCBUILDINGSTOREY', space: 'IFCSPACE' }
const KIND_OF = new Map(Object.entries(ENTITY).map(([kind, name]) => [name, kind as SpatialKind]))
// The thickness of a wall: the shorter side of its rectangle, to the centimetre
const wallThickness = (corners: readonly { x: number; y: number }[]): number => Math.round(Math.min(Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y), Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y)) * 100) / 100
const wallTypeName = (exterior: boolean, thickness: number): string => `${exterior ? 'Außenwand' : 'Innenwand'} ${Math.round(thickness * 100)} cm`
const text = (value: string) => `'${encodeStepString(value)}'`
const real = (value: number) => (Number.isInteger(value) ? `${value}.` : String(value))
// A length of a footprint: fixed decimals, never an exponent (the reader takes plain numbers)
const fixed = (value: number) => (Math.round(value * 1e6) / 1e6).toFixed(6)
// A room without a Gebäude above it, or the top Ebene, is this high, in metres
const DEFAULT_STOREY_HEIGHT = 3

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
export function appendSpatial(source: string, rows: readonly SpatialRow[], instances: readonly SpatialInstance[] = []): string {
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
  // The representation context the footprints are drawn in (the one the Vorlage file declares)
  const contextRef = /^(#\d+)=IFCGEOMETRICREPRESENTATIONCONTEXT\(/m.exec(source)?.[1] ?? '#2'
  // `outline` extruded `height` metres up from `elevation`. [placement, representation]
  const extrude = (outline: readonly { x: number; y: number }[], elevation: number, height: number): [string, string] => {
    // Counter-clockwise, as a profile is
    let area = 0
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length]
      area += p.x * q.y - q.x * p.y
    })
    const corners = area < 0 ? [...outline].reverse() : outline
    const points = corners.map(p => add(`IFCCARTESIANPOINT((${fixed(p.x)},${fixed(p.y)}))`))
    const line = add(`IFCPOLYLINE((${[...points, points[0]].join(',')}))`)
    const profile = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line})`)
    const origin = add('IFCCARTESIANPOINT((0.,0.,0.))')
    const position = add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)
    const up = add('IFCDIRECTION((0.,0.,1.))')
    const solid = add(`IFCEXTRUDEDAREASOLID(${profile},${position},${up},${fixed(height)})`)
    const shape = add(`IFCSHAPEREPRESENTATION(${contextRef},'Body','SweptSolid',(${solid}))`)
    const definition = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shape}))`)
    const floor = add(`IFCCARTESIANPOINT((0.,0.,${fixed(elevation)}))`)
    const floorAxis = add(`IFCAXIS2PLACEMENT3D(${floor},$,$)`)
    return [add(`IFCLOCALPLACEMENT($,${floorAxis})`), definition]
  }
  // The footprint of a Raum: its outline extruded over the height of its Ebene, placed at the height of the Ebene. [placement, representation]
  const heightOf = (storey: SpatialRow | undefined): number => {
    const elevation = storey?.elevation ?? 0
    const above = rows.filter(item => item.kind === 'storey' && item.parentId === storey?.parentId && (item.elevation ?? 0) > elevation).map(item => item.elevation ?? 0)
    return above.length > 0 ? Math.min(...above) - elevation : DEFAULT_STOREY_HEIGHT
  }
  const footprint = (row: SpatialRow): [string, string] | null => {
    const outline = row.outline
    if ((row.kind !== 'space' && row.kind !== 'storey') || !outline || outline.length < 3) return null
    // A Raum stands on its Ebene; an Ebene (its outline is the perimeter of the building) on its own height
    const storey = row.kind === 'storey' ? row : rows.find(item => item.id === row.parentId)
    const elevation = storey?.elevation ?? 0
    const height = heightOf(storey)
    return extrude(outline, elevation, height)
  }
  for (const row of walked) {
    const path = `${row.parentId ? paths.get(row.parentId) : ''}/${row.kind}:${row.name}`
    paths.set(row.id, path)
    const guid = `'${guidOf(`spatial:${path}:${row.id}`)}'`
    const shape = footprint(row)
    const head = `${guid},$,${text(row.kind === 'space' ? (row.number ?? '') : row.name)},$,$,${shape?.[0] ?? '$'},${shape?.[1] ?? '$'},${row.kind === 'space' ? text(row.name) : '$'},.ELEMENT.`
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
  // The walls of each Ebene: one IfcWallType per kind (Außenwand / Innenwand) and thickness, with its material layer; each IfcWall is of its type and contained in its Ebene
  for (const storey of walked) {
    if (storey.kind !== 'storey' || !storey.walls || storey.walls.length === 0) continue
    const height = heightOf(storey)
    const elevation = storey.elevation ?? 0
    const types = new Map<string, string>()
    const members = new Map<string, string[]>()
    const all: string[] = []
    storey.walls.forEach((wall, index) => {
      const thickness = wallThickness(wall.corners)
      const label = wallTypeName(wall.exterior, thickness)
      let type = types.get(label)
      if (!type) {
        type = add(`IFCWALLTYPE('${guidOf(`wall-type:${paths.get(storey.id)}:${label}`)}',$,${text(label)},$,$,$,$,$,$,.STANDARD.)`)
        types.set(label, type)
        members.set(type, [])
        const material = add(`IFCMATERIAL(${text(wall.exterior ? 'Außenwand' : 'Innenwand')},$,$)`)
        const layer = add(`IFCMATERIALLAYER(${material},${fixed(thickness)},$,$,$,$,$)`)
        const set = add(`IFCMATERIALLAYERSET((${layer}),${text(label)},$)`)
        add(`IFCRELASSOCIATESMATERIAL('${guidOf(`wall-material:${paths.get(storey.id)}:${label}`)}',$,$,$,(${type}),${set})`)
      }
      const [placement, definition] = extrude(wall.corners, elevation, height)
      const ref = add(`IFCWALL('${guidOf(`wall:${paths.get(storey.id)}:${index}`)}',$,${text(`${wall.exterior ? 'Außenwand' : 'Innenwand'} ${index + 1}`)},$,$,${placement},${definition},$,.STANDARD.)`)
      members.get(type)!.push(ref)
      all.push(ref)
    })
    for (const [type, walls] of members) add(`IFCRELDEFINESBYTYPE('${guidOf(`wall-defines:${paths.get(storey.id)}:${type}:${walls.join(',')}`)}',$,$,$,(${walls.join(',')}),${type})`)
    add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guidOf(`wall-contained:${paths.get(storey.id)}`)}',$,$,$,(${all.join(',')}),${refs.get(storey.id)})`)
  }
  // The Exemplare: each an element of its Objekt's class, of its type, contained in its Raum (at the spot it was put, when it was put at one)
  if (instances.length > 0) {
    const sourceEntities = entitiesOf(source)
    const typeRef = new Map(sourceEntities.filter(entity => typeof entity.args[0] === 'string').map(entity => [entity.args[0] as string, `#${entity.id}`]))
    const typeEntity = new Map(sourceEntities.map(entity => [`#${entity.id}`, entity]))
    // The shape of an Exemplar is its type's representation map, mapped to where it stands (IfcMappedItem): what other programs draw. The shape has Z up, like the IFC.
    let transform: string | null = null
    const shapeOf = (type: string): string => {
      const maps = typeEntity.get(type)?.args[6]
      const map = Array.isArray(maps) ? maps.find(isRef) : undefined
      if (!map || !isRef(map)) return '$'
      transform ??= add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${add('IFCCARTESIANPOINT((0.,0.,0.))')},$,$)`)
      const item = add(`IFCMAPPEDITEM(#${map.ref},${transform})`)
      const representation = add(`IFCSHAPEREPRESENTATION(${contextRef},'Body','MappedRepresentation',(${item}))`)
      return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${representation}))`)
    }
    const perType = new Map<string, string[]>()
    const perRoom = new Map<string, string[]>()
    for (const instance of instances) {
      const type = typeRef.get(instance.typeGuid)
      const room = refs.get(instance.roomId)
      if (!type || !room) continue
      const entity = instance.ifcClass.toUpperCase().replace(/TYPE$/, '')
      let placement = '$'
      const representation = shapeOf(type)
      // With a shape it needs a place to stand: where it was put, or the middle of its Raum
      const outline = rows.find(row => row.id === instance.roomId)?.outline
      const middle = outline && outline.length >= 3 ? { x: outline.reduce((sum, p) => sum + p.x, 0) / outline.length, y: outline.reduce((sum, p) => sum + p.y, 0) / outline.length } : { x: 0, y: 0 }
      const spot = instance.position ?? (representation === '$' ? null : middle)
      if (spot) {
        const storey = rows.find(row => row.id === rows.find(item => item.id === instance.roomId)?.parentId)
        const point = add(`IFCCARTESIANPOINT((${fixed(spot.x)},${fixed(spot.y)},${fixed(storey?.elevation ?? 0)}))`)
        placement = add(`IFCLOCALPLACEMENT($,${add(`IFCAXIS2PLACEMENT3D(${point},$,$)`)})`)
      }
      const predefined = instance.ifcClass === 'IfcDistributionElementType' ? '' : `,.${instance.predefined ?? 'NOTDEFINED'}.`
      const ref = add(`${entity}('${guidOf(`instance:${instance.typeGuid}:${instance.serial}`)}',$,${text(instance.name)},$,$,${placement},${representation},${text(String(instance.serial))}${predefined})`)
      perType.set(type, [...(perType.get(type) ?? []), ref])
      perRoom.set(instance.roomId, [...(perRoom.get(instance.roomId) ?? []), ref])
    }
    for (const [type, members] of perType) add(`IFCRELDEFINESBYTYPE('${guidOf(`instance-defines:${type}:${members.join(',')}`)}',$,$,$,(${members.join(',')}),${type})`)
    for (const [room, members] of perRoom) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guidOf(`instance-contained:${room}:${members.join(',')}`)}',$,$,$,(${members.join(',')}),${refs.get(room)})`)
  }
  // The replacement above keeps the line breaks, only the TrueNorth of the context changed length
  const cut = context.lastIndexOf('ENDSEC;')
  return `${context.slice(0, cut)}${lines.join('\n')}\n${context.slice(cut)}`
}

// The corners of the footprint an IfcSpace carries (IFCPRODUCTDEFINITIONSHAPE > IFCSHAPEREPRESENTATION > IFCEXTRUDEDAREASOLID > closed profile > polyline), or null when it has none of that kind
function footprintOf(space: Entity, byId: Map<number, Entity>): { x: number; y: number }[] | null {
  const get = (arg: Arg) => (isRef(arg) ? byId.get(arg.ref) : undefined)
  const definition = get(space.args[6])
  const shapes = definition?.name === 'IFCPRODUCTDEFINITIONSHAPE' && Array.isArray(definition.args[2]) ? definition.args[2] : []
  for (const shapeRef of shapes) {
    const shape = get(shapeRef)
    for (const item of shape?.name === 'IFCSHAPEREPRESENTATION' && Array.isArray(shape.args[3]) ? shape.args[3] : []) {
      const solid = get(item)
      const profile = solid?.name === 'IFCEXTRUDEDAREASOLID' ? get(solid.args[0]) : undefined
      const line = profile?.name === 'IFCARBITRARYCLOSEDPROFILEDEF' ? get(profile.args[2]) : undefined
      if (line?.name !== 'IFCPOLYLINE' || !Array.isArray(line.args[0])) continue
      const corners: { x: number; y: number }[] = []
      for (const pointRef of line.args[0]) {
        const point = get(pointRef)
        const xy = point?.name === 'IFCCARTESIANPOINT' ? point.args[0] : undefined
        if (Array.isArray(xy) && typeof xy[0] === 'number' && typeof xy[1] === 'number') corners.push({ x: xy[0], y: xy[1] })
      }
      // The polyline closes on its first point
      if (corners.length > 1 && corners[0].x === corners[corners.length - 1].x && corners[0].y === corners[corners.length - 1].y) corners.pop()
      if (corners.length >= 3) return corners
    }
  }
  return null
}

// The structure a file holds (empty when it has none), with the ids of its rows made fresh
export function readSpatialIfc(source: string): SpatialRow[] {
  return readSpatial(source).rows
}

// The Exemplare a file holds, in the Räume of its structure (the ids of the rows are the ones readSpatialIfc gives): each with the GlobalId of the type entity it is of
export interface ReadInstance {
  roomId: string
  roomLabel: string
  name: string
  serial: number | null
  typeGuid: string
  position?: { x: number; y: number }
}

export function readSpatialInstances(source: string): ReadInstance[] {
  return readSpatial(source).instances
}

function readSpatial(source: string): { rows: SpatialRow[]; instances: ReadInstance[] } {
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
  const rowOf = new Map<number, SpatialRow>()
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
    if (kind === 'space' || kind === 'storey') {
      const outline = footprintOf(entity, byId)
      if (outline) row.outline = outline
    }
    rows.push(row)
    rowOf.set(entity.id, row)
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
  // The walls: each IfcWall contained in an Ebene, with the kind its type says (a type named Außenwand...)
  const typeOf = new Map<number, Entity>()
  for (const entity of found) {
    if (entity.name !== 'IFCRELDEFINESBYTYPE' || !isRef(entity.args[5]) || !Array.isArray(entity.args[4])) continue
    const type = byId.get(entity.args[5].ref)
    if (type) for (const item of entity.args[4]) if (isRef(item)) typeOf.set(item.ref, type)
  }
  for (const entity of found) {
    if (entity.name !== 'IFCRELCONTAINEDINSPATIALSTRUCTURE' || !isRef(entity.args[5]) || !Array.isArray(entity.args[4])) continue
    const storey = rowOf.get(entity.args[5].ref)
    if (!storey || storey.kind !== 'storey') continue
    for (const item of entity.args[4]) {
      const wall = isRef(item) ? byId.get(item.ref) : undefined
      if (wall?.name !== 'IFCWALL') continue
      const corners = footprintOf(wall, byId)
      if (!corners || corners.length !== 4) continue
      const type = typeOf.get(wall.id)
      const exterior = typeof type?.args[2] === 'string' && type.args[2].startsWith('Außenwand')
      storey.walls = [...(storey.walls ?? []), { corners, exterior }]
    }
  }
  // The Exemplare: what is contained in a Raum and is of a type (a wall is not one)
  const instances: ReadInstance[] = []
  for (const entity of found) {
    if (entity.name !== 'IFCRELCONTAINEDINSPATIALSTRUCTURE' || !isRef(entity.args[5]) || !Array.isArray(entity.args[4])) continue
    const room = rowOf.get(entity.args[5].ref)
    if (!room || room.kind !== 'space') continue
    const storey = rows.find(row => row.id === room.parentId)
    for (const item of entity.args[4]) {
      const element = isRef(item) ? byId.get(item.ref) : undefined
      const type = element ? typeOf.get(element.id) : undefined
      if (!element || !type || element.name === 'IFCWALL' || typeof type.args[0] !== 'string') continue
      const serial = Number(element.args[7])
      instances.push({ roomId: room.id, roomLabel: `${storey ? `${storey.name} / ` : ''}${[room.number, room.name].filter(Boolean).join(' · ') || room.id}`, name: typeof element.args[2] === 'string' ? element.args[2] : '', serial: Number.isInteger(serial) && serial > 0 ? serial : null, typeGuid: type.args[0], ...(positionOf(element, byId) ? { position: positionOf(element, byId)! } : {}) })
    }
  }
  return { rows, instances }
}

// Where an element stands: the point of its local placement (metres east and north), or null
function positionOf(element: Entity, byId: Map<number, Entity>): { x: number; y: number } | null {
  const placement = isRef(element.args[5]) ? byId.get(element.args[5].ref) : undefined
  const axis = placement?.name === 'IFCLOCALPLACEMENT' && isRef(placement.args[1]) ? byId.get(placement.args[1].ref) : undefined
  const point = axis?.name === 'IFCAXIS2PLACEMENT3D' && isRef(axis.args[0]) ? byId.get(axis.args[0].ref) : undefined
  const xy = point?.name === 'IFCCARTESIANPOINT' ? point.args[0] : undefined
  return Array.isArray(xy) && typeof xy[0] === 'number' && typeof xy[1] === 'number' ? { x: xy[0], y: xy[1] } : null
}
