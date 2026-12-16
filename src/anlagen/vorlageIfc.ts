// P2.0 prototype: a Vorlage as an IFC4 file, and back. Kategorie > Untergruppe > IFC-Typ > Objekt, no Anlage (no IfcDistributionSystem):
//   Kategorie   IfcGroup  (ObjectType 'UniFC.Kategorie')
//   Untergruppe IfcGroup  (ObjectType 'UniFC.Untergruppe'), assigned to its Kategorie by IfcRelAssignsToGroup
//   IFC-Typ     IfcGroup  (ObjectType 'UniFC.Typ', named after the class: IfcPumpType ...), assigned to its Untergruppe by IfcRelAssignsToGroup
//   Objekt      the IFC type entity of its class (IFCPUMPTYPE ...) with its PredefinedType, assigned to its IFC-Typ group by IfcRelAssignsToGroup
// A file from before the IFC-Typ level (Objekte assigned straight to the Untergruppe) is still read: each Objekt goes under the IFC-Typ of its class.
// No Exemplare, no geometry, no rooms: it is a structure to start from, not a building. Pure: text in, text out.
import { sha256 } from '@noble/hashes/sha2.js'
import { decodeStepString, encodeStepString } from '../projectSetup/ifcSetup.ts'
import { meshId, stepReal, type Mesh } from './geometry/mesh.ts'
import { addNode, childrenOf, EMPTY_FLAT, IFC_CLASSES, validPredefined, type AnlNode, type AnlState, type IfcClass } from './model.ts'

export const KATEGORIE_TYPE = 'UniFC.Kategorie'
export const UNTERGRUPPE_TYPE = 'UniFC.Untergruppe'
export const TYP_TYPE = 'UniFC.Typ'

// The IFC entity (upper case) of each type an Objekt may have: the type's own name; IfcDistributionElementType has no PredefinedType
const typeEntity = (ifcClass: IfcClass): string => ifcClass.toUpperCase()
const CLASS_OF_ENTITY = new Map(IFC_CLASSES.map(ifcClass => [typeEntity(ifcClass), ifcClass]))

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'

// A GlobalId made from a text (the same text, the same id: the file does not change when it is written again)
export function guidOf(text: string): string {
  let value = 0n
  for (const byte of sha256(new TextEncoder().encode(text)).slice(0, 16)) value = (value << 8n) | BigInt(byte)
  let out = ''
  for (let i = 0; i < 22; i++) {
    out = GUID_CHARS[Number(value & 63n)] + out
    value >>= 6n
  }
  return out
}

// The GlobalId the writer gives the IFC type of an Objekt (the path of its node in the tree decides it): how an Exemplar in a file finds the Objekt it is of
export function nodeGuidOf(state: AnlState, nodeId: string): string {
  const chain: string[] = []
  for (let node: AnlNode | undefined = state.nodes[nodeId]; node; node = node.parentId ? state.nodes[node.parentId] : undefined) chain.unshift(`${node.kind}:${node.name}`)
  return guidOf(`root/${chain.join('/')}`)
}

const text = (value: string) => `'${encodeStepString(value)}'`

// The shape of an Objekt as the representation map of its type: a triangulated face set (IFC4), in metres, with its origin at the base
function writeShape(add: (body: string) => string, context: string, placement: string, mesh: Mesh): string {
  const points: string[] = []
  for (let i = 0; i < mesh.positions.length; i += 3) points.push(`(${stepReal(mesh.positions[i])},${stepReal(mesh.positions[i + 1])},${stepReal(mesh.positions[i + 2])})`)
  const faces: string[] = []
  for (let i = 0; i < mesh.indices.length; i += 3) faces.push(`(${mesh.indices[i] + 1},${mesh.indices[i + 1] + 1},${mesh.indices[i + 2] + 1})`)
  const list = add(`IFCCARTESIANPOINTLIST3D((${points.join(',')}))`)
  const set = add(`IFCTRIANGULATEDFACESET(${list},$,$,(${faces.join(',')}),$)`)
  const shape = add(`IFCSHAPEREPRESENTATION(${context},'Body','Tessellation',(${set}))`)
  return add(`IFCREPRESENTATIONMAP(${placement},${shape})`)
}

// `meshes` holds the shapes the Objekte point to (by the geometryId of their definition); an Objekt whose shape is missing is written without one
export function writeVorlageIfc(state: AnlState, title: string, fileName: string, date = '2026-01-01T00:00:00', meshes: ReadonlyMap<string, Mesh> = new Map()): string {
  const lines: string[] = []
  let next = 0
  const add = (body: string): string => {
    next++
    lines.push(`#${next}=${body};`)
    return `#${next}`
  }
  const project = add(`IFCPROJECT('${guidOf('project:' + title)}',$,${text(title)},$,$,$,$,(#2),#3)`)
  // the ids 2 and 3 are claimed above: the context and the units follow at once
  const context = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#4,$)`)
  const units = add(`IFCUNITASSIGNMENT((#6))`)
  const placement = add(`IFCAXIS2PLACEMENT3D(#5,$,$)`)
  add(`IFCCARTESIANPOINT((0.,0.,0.))`)
  add(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`)
  void [project, context, units, placement]

  const declared: string[] = []
  const walk = (parentId: string | null, parentRef: string | null, path: string) => {
    const kids = childrenOf(state, parentId)
    const assigned: string[] = []
    for (const node of kids) {
      const here = `${path}/${node.kind}:${node.name}`
      let ref: string
      if (node.kind === 'category' || node.kind === 'group' || node.kind === 'type') {
        const marker = node.kind === 'category' ? KATEGORIE_TYPE : node.kind === 'group' ? UNTERGRUPPE_TYPE : TYP_TYPE
        ref = add(`IFCGROUP('${guidOf(here)}',$,${text(node.name)},$,'${marker}')`)
        walk(node.id, ref, here)
      } else if (node.kind === 'family') {
        const def = node.familyId ? state.families[node.familyId] : undefined
        const ifcClass = def?.ifcClass || 'IfcDistributionElementType'
        const entity = typeEntity(ifcClass)
        const predefined = validPredefined(ifcClass, def?.predefined) ?? 'NOTDEFINED'
        const mesh = def?.geometryId ? meshes.get(def.geometryId) : undefined
        const maps = mesh && mesh.indices.length > 0 ? `(${writeShape(add, context, placement, mesh)})` : '$'
        ref = add(`${entity}('${guidOf(here)}',$,${text(node.name)},$,$,$,${maps},$,$${ifcClass === 'IfcDistributionElementType' ? '' : `,.${predefined}.`})`)
        declared.push(ref)
      } else {
        throw new Error(`The Vorlage view has no ${node.kind} level`)
      }
      assigned.push(ref)
    }
    if (parentRef && assigned.length > 0) add(`IFCRELASSIGNSTOGROUP('${guidOf(path + '/members')}',$,$,$,(${assigned.join(',')}),$,${parentRef})`)
    return assigned
  }
  const roots = walk(null, null, 'root')
  void roots
  if (declared.length > 0) add(`IFCRELDECLARES('${guidOf('declares')}',$,$,$,#1,(${declared.join(',')}))`)

  return [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('UniFC Vorlage: Anlagenstruktur (Kategorie, Untergruppe, IFC-Typ, Objekt)'),'2;1');`,
    `FILE_NAME(${text(fileName)},'${date}',('UniFC'),(''),'UniFC','UniFC','');`,
    `FILE_SCHEMA(('IFC4'));`,
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n')
}

// ── Reading ──

export type Arg = string | number | null | Ref | Arg[]
interface Ref {
  ref: number
}
export const isRef = (value: Arg): value is Ref => typeof value === 'object' && value !== null && !Array.isArray(value)

// One STEP argument list: strings (decoded), numbers, $ / * (null), #refs and nested lists
function parseArgs(source: string): Arg[] {
  let i = 0
  const value = (): Arg => {
    const c = source[i]
    if (c === "'") {
      let raw = ''
      i++
      while (i < source.length) {
        if (source[i] === "'" && source[i + 1] === "'") {
          raw += "''"
          i += 2
        } else if (source[i] === "'") {
          i++
          break
        } else raw += source[i++]
      }
      return decodeStepString(raw)
    }
    if (c === '(') {
      i++
      const list: Arg[] = []
      while (i < source.length && source[i] !== ')') {
        list.push(value())
        if (source[i] === ',') i++
      }
      i++
      return list
    }
    if (c === '#') {
      const match = /^#(\d+)/.exec(source.slice(i))
      if (!match) throw new Error('bad reference')
      i += match[0].length
      return { ref: Number(match[1]) }
    }
    const start = i
    while (i < source.length && source[i] !== ',' && source[i] !== ')') i++
    const word = source.slice(start, i).trim()
    return word === '$' || word === '*' ? null : /^-?[\d.]+(E[-+]?\d+)?$/i.test(word) ? Number(word) : word
  }
  const list: Arg[] = []
  while (i < source.length) {
    list.push(value())
    if (source[i] === ',') i++
  }
  return list
}

export interface Entity {
  id: number
  name: string
  args: Arg[]
}

// Every `#n=NAME(...)` of the DATA section (a string may hold `;` or `)`, so the end of a statement is found outside the quotes)
export function entitiesOf(source: string): Entity[] {
  const found: Entity[] = []
  const start = source.indexOf('DATA;')
  let i = start < 0 ? 0 : start + 5
  while (i < source.length) {
    const head = /#(\d+)\s*=\s*([A-Za-z0-9_]+)\s*\(/y
    head.lastIndex = i
    const match = head.exec(source)
    if (!match) {
      const skip = source.indexOf('#', i + 1)
      if (skip < 0) break
      i = skip
      continue
    }
    let depth = 1
    let j = head.lastIndex
    let quoted = false
    while (j < source.length && depth > 0) {
      const c = source[j]
      if (quoted) {
        if (c === "'") quoted = false
      } else if (c === "'") quoted = true
      else if (c === '(') depth++
      else if (c === ')') depth--
      j++
    }
    try {
      found.push({ id: Number(match[1]), name: match[2].toUpperCase(), args: parseArgs(source.slice(head.lastIndex, j - 1)) })
    } catch {
      // a statement this reader cannot parse is not part of the structure
    }
    i = j
  }
  return found
}

// `meshes`: the shapes of the Objekte, by the geometryId their definitions now carry
export type ReadResult = { ok: true; state: AnlState; objects: number; skipped: number; meshes: Map<string, Mesh> } | { ok: false; reason: 'not-ifc' | 'no-structure' }

// The shape written as the representation map of a type (see writeShape); null when the type has none or it is not a triangulated face set
function readShape(type: Entity, byId: Map<number, Entity>): Mesh | null {
  const maps = type.args[6]
  const mapRef = Array.isArray(maps) ? maps.find(isRef) : undefined
  const map = mapRef && isRef(mapRef) ? byId.get(mapRef.ref) : undefined
  const shapeRef = map?.name === 'IFCREPRESENTATIONMAP' ? map.args[1] : null
  const shape = shapeRef && isRef(shapeRef) ? byId.get(shapeRef.ref) : undefined
  const items = shape?.name === 'IFCSHAPEREPRESENTATION' && Array.isArray(shape.args[3]) ? shape.args[3] : []
  for (const item of items) {
    const set = isRef(item) ? byId.get(item.ref) : undefined
    if (set?.name !== 'IFCTRIANGULATEDFACESET') continue
    const listRef = set.args[0]
    const list = isRef(listRef) ? byId.get(listRef.ref) : undefined
    const points = list?.name === 'IFCCARTESIANPOINTLIST3D' ? list.args[0] : null
    const faces = set.args[3]
    if (!Array.isArray(points) || !Array.isArray(faces)) continue
    const positions = new Float32Array(points.length * 3)
    const indices = new Uint32Array(faces.length * 3)
    let sound = true
    points.forEach((point, n) => {
      if (!Array.isArray(point) || point.length < 3 || point.some(value => typeof value !== 'number')) sound = false
      else for (let axis = 0; axis < 3; axis++) positions[3 * n + axis] = point[axis] as number
    })
    faces.forEach((face, n) => {
      if (!Array.isArray(face) || face.length < 3 || face.some(value => typeof value !== 'number' || value < 1 || value > points.length)) sound = false
      else for (let corner = 0; corner < 3; corner++) indices[3 * n + corner] = (face[corner] as number) - 1
    })
    if (sound && indices.length > 0) return { positions, indices }
  }
  return null
}

// The structure a Vorlage file holds. What does not fit Kategorie > Untergruppe > Objekt (other groups, types outside an Untergruppe) is counted in `skipped`, never invented.
export function readVorlageIfc(source: string): ReadResult {
  if (!/ISO-10303-21/.test(source) || !/DATA\s*;/.test(source)) return { ok: false, reason: 'not-ifc' }
  const entities = entitiesOf(source)
  const byId = new Map(entities.map(entity => [entity.id, entity]))
  const members = new Map<number, number[]>()
  for (const entity of entities) {
    if (entity.name !== 'IFCRELASSIGNSTOGROUP') continue
    const group = entity.args[6]
    const related = entity.args[4]
    if (!isRef(group) || !Array.isArray(related)) continue
    members.set(group.ref, [...(members.get(group.ref) ?? []), ...related.filter(isRef).map(item => item.ref)])
  }
  const nameOf = (entity: Entity) => (typeof entity.args[2] === 'string' ? entity.args[2].trim() : '')
  const categories = entities.filter(entity => entity.name === 'IFCGROUP' && entity.args[4] === KATEGORIE_TYPE && nameOf(entity) !== '')
  if (categories.length === 0) return { ok: false, reason: 'no-structure' }

  let state = EMPTY_FLAT
  let objects = 0
  let used = 0
  const meshes = new Map<string, Mesh>()
  for (const category of categories) {
    const added = addNode(state, null, { kind: 'category', name: nameOf(category) })
    if (!added.ok) continue
    state = added.state
    used++
    for (const groupRef of members.get(category.id) ?? []) {
      const group = byId.get(groupRef)
      if (!group || group.name !== 'IFCGROUP' || nameOf(group) === '') continue
      const addedGroup = addNode(state, added.value, { kind: 'group', name: nameOf(group) })
      if (!addedGroup.ok) continue
      state = addedGroup.state
      used++
      // The IFC-Typ nodes of this Untergruppe: one per class, made on first use (a file from before that level has the Objekte straight under the Untergruppe)
      const holders = new Map<IfcClass, string>()
      const holderOf = (ifcClass: IfcClass): string | null => {
        const known = holders.get(ifcClass)
        if (known) return known
        const made = addNode(state, addedGroup.value, { kind: 'type', ifcClass })
        if (!made.ok) return null
        state = made.state
        holders.set(ifcClass, made.value)
        return made.value
      }
      const readObject = (objectRef: number) => {
        const type = byId.get(objectRef)
        const ifcClass = type ? CLASS_OF_ENTITY.get(type.name) : undefined
        if (!type || !ifcClass || nameOf(type) === '') return
        const holder = holderOf(ifcClass)
        if (!holder) return
        const raw = type.args[9]
        const predefined = typeof raw === 'string' ? validPredefined(ifcClass, raw.split('.').join('')) : undefined
        const addedObject = addNode(state, holder, { kind: 'family', name: nameOf(type), ifcClass, ...(predefined ? { predefined } : {}) })
        if (!addedObject.ok) return
        state = addedObject.state
        const shape = readShape(type, byId)
        const familyId = state.nodes[addedObject.value].familyId
        if (shape && familyId) {
          const geometryId = meshId(shape)
          meshes.set(geometryId, shape)
          state = { ...state, families: { ...state.families, [familyId]: { ...state.families[familyId], geometryId } } }
        }
        objects++
        used++
      }
      for (const memberRef of members.get(group.id) ?? []) {
        const member = byId.get(memberRef)
        if (member?.name === 'IFCGROUP' && member.args[4] === TYP_TYPE) {
          // the group itself counts as read; an empty one still makes its IFC-Typ node, if its name is a class
          const named = IFC_CLASSES.find(item => item === nameOf(member))
          if (named) holderOf(named)
          used++
          for (const objectRef of members.get(member.id) ?? []) readObject(objectRef)
        } else readObject(memberRef)
      }
    }
  }
  // `used` counts the groups and type entities read (an IFC-Typ node made for an old file has no entity of its own)
  const total = entities.filter(entity => entity.name === 'IFCGROUP' || CLASS_OF_ENTITY.has(entity.name)).length
  return { ok: true, state, objects, skipped: Math.max(0, total - used), meshes }
}
