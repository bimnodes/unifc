// P2.0 prototype: a Vorlage as an IFC4 file, and back. Kategorie > Untergruppe > Objekt, no Anlage (no IfcDistributionSystem):
//   Kategorie   IfcGroup  (ObjectType 'UniFC.Kategorie')
//   Untergruppe IfcGroup  (ObjectType 'UniFC.Untergruppe'), assigned to its Kategorie by IfcRelAssignsToGroup
//   Objekt      the IFC type of its class (IfcPumpType ...), assigned to its Untergruppe by IfcRelAssignsToGroup, declared by the IfcProject
// No Exemplare, no geometry, no rooms: it is a structure to start from, not a building. Pure: text in, text out.
import { sha256 } from '@noble/hashes/sha2.js'
import { decodeStepString, encodeStepString } from '../projectSetup/ifcSetup.ts'
import { addNode, childrenOf, EMPTY_FLAT, IFC_CLASSES, type AnlState, type IfcClass } from './model.ts'

export const KATEGORIE_TYPE = 'UniFC.Kategorie'
export const UNTERGRUPPE_TYPE = 'UniFC.Untergruppe'

// The IFC entity (upper case) that stands for each class a Objekt may have; IfcDistributionElementType has no PredefinedType
const TYPE_ENTITY: Record<IfcClass, string> = {
  IfcPump: 'IFCPUMPTYPE',
  IfcValve: 'IFCVALVETYPE',
  IfcPipeSegment: 'IFCPIPESEGMENTTYPE',
  IfcTank: 'IFCTANKTYPE',
  IfcFlowMeter: 'IFCFLOWMETERTYPE',
  IfcBoiler: 'IFCBOILERTYPE',
  IfcSensor: 'IFCSENSORTYPE',
  IfcBuildingElementProxy: 'IFCBUILDINGELEMENTPROXYTYPE',
  IfcDistributionElement: 'IFCDISTRIBUTIONELEMENTTYPE',
}
const CLASS_OF_ENTITY = new Map(Object.entries(TYPE_ENTITY).map(([ifcClass, entity]) => [entity, ifcClass as IfcClass]))

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'

// A GlobalId made from a text (the same text, the same id: the file does not change when it is written again)
function guidOf(text: string): string {
  let value = 0n
  for (const byte of sha256(new TextEncoder().encode(text)).slice(0, 16)) value = (value << 8n) | BigInt(byte)
  let out = ''
  for (let i = 0; i < 22; i++) {
    out = GUID_CHARS[Number(value & 63n)] + out
    value >>= 6n
  }
  return out
}

const text = (value: string) => `'${encodeStepString(value)}'`

export function writeVorlageIfc(state: AnlState, title: string, fileName: string, date = '2026-01-01T00:00:00'): string {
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
      if (node.kind === 'category' || node.kind === 'group') {
        ref = add(`IFCGROUP('${guidOf(here)}',$,${text(node.name)},$,'${node.kind === 'category' ? KATEGORIE_TYPE : UNTERGRUPPE_TYPE}')`)
        walk(node.id, ref, here)
      } else if (node.kind === 'family') {
        const ifcClass = (node.familyId && state.families[node.familyId]?.ifcClass) || 'IfcDistributionElement'
        const entity = TYPE_ENTITY[ifcClass]
        ref = add(`${entity}('${guidOf(here)}',$,${text(node.name)},$,$,$,$,$,$${ifcClass === 'IfcDistributionElement' ? '' : ',.NOTDEFINED.'})`)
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
    `FILE_DESCRIPTION(('UniFC Vorlage: Anlagenstruktur (Kategorie, Untergruppe, Objekt)'),'2;1');`,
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

type Arg = string | number | null | Ref | Arg[]
interface Ref {
  ref: number
}
const isRef = (value: Arg): value is Ref => typeof value === 'object' && value !== null && !Array.isArray(value)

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

interface Entity {
  id: number
  name: string
  args: Arg[]
}

// Every `#n=NAME(...)` of the DATA section (a string may hold `;` or `)`, so the end of a statement is found outside the quotes)
function entitiesOf(source: string): Entity[] {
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

export type ReadResult = { ok: true; state: AnlState; objects: number; skipped: number } | { ok: false; reason: 'not-ifc' | 'no-structure' }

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
      for (const objectRef of members.get(group.id) ?? []) {
        const type = byId.get(objectRef)
        const ifcClass = type ? CLASS_OF_ENTITY.get(type.name) : undefined
        if (!type || !ifcClass || nameOf(type) === '') continue
        const addedObject = addNode(state, addedGroup.value, { kind: 'family', name: nameOf(type), ifcClass })
        if (!addedObject.ok) continue
        state = addedObject.state
        objects++
        used++
      }
    }
  }
  const total = entities.filter(entity => entity.name === 'IFCGROUP' || [...CLASS_OF_ENTITY.keys()].includes(entity.name)).length
  void IFC_CLASSES
  return { ok: true, state, objects, skipped: Math.max(0, total - used) }
}
