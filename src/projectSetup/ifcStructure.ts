// Reads the two things of an IFC the Structure and Documentation windows show, read-only:
//  - the spatial structure: IfcProject > IfcSite > IfcBuilding > IfcBuildingStorey > IfcSpace,
//    linked by IfcRelAggregates, with the elements each level holds (IfcRelContainedInSpatialStructure)
//  - the documents: IfcDocumentInformation (ISO 19650-style metadata: identifier, revision, status)
//    and IfcDocumentReference entries that point at a file or URL without a document record
// Entities are found with indexOf, like the rest of the file reading, so big files stay fast.

import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { splitArgs, statementEnd } from './stepText.ts'

export const SPATIAL_TYPES = ['IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCSPACE'] as const

export interface StructureNode {
  id: string
  type: (typeof SPATIAL_TYPES)[number]
  name: string
  // Storeys only, in the model's length unit
  elevation: number | null
  // Storeys only: 1 for the lowest of its building, 2 for the next... (needs elevations)
  number: number | null
  // Elements placed directly in this level (walls, doors, ...)
  elements: number
  // Rooms (IfcSpace) anywhere below this level
  rooms: number
  children: StructureNode[]
}

export interface DocumentInfo {
  id: string
  identification: string
  name: string
  description: string
  revision: string
  status: string
  location: string
}

export interface Entity {
  id: string
  args: string[]
}

export function entities(text: string, type: string): Entity[] {
  const needle = `=${type}(`
  const found: Entity[] = []
  let at = text.indexOf(needle)

  while (at >= 0) {
    let start = at
    while (start > 0 && text.charCodeAt(start - 1) >= 48 && text.charCodeAt(start - 1) <= 57) start--

    const end = statementEnd(text, at + needle.length)
    if (start < at && text[start - 1] === '#' && end > 0) {
      found.push({ id: text.slice(start, at), args: splitArgs(text.slice(at, end)) })
    }

    at = text.indexOf(needle, at + needle.length)
  }

  // Nothing at the fast path, yet the name is in the file (a longer name that starts with it, like IFCSPACEHEATER, also lands here and just finds nothing):
  // some exporters write spaces around '=' or '(' or lower case
  if (found.length === 0 && text.toUpperCase().includes(type)) {
    const loose = new RegExp(String.raw`#(\d+)\s*=\s*${type}\s*\(`, 'gi')

    for (let match = loose.exec(text); match; match = loose.exec(text)) {
      const from = match.index + match[0].length
      const end = statementEnd(text, from)
      if (end > 0) found.push({ id: match[1], args: splitArgs(`(${text.slice(from, end)}`) })
    }
  }

  return found
}

// '#12' -> '12'; anything else -> ''
export function ref(arg: string | undefined): string {
  return arg && arg[0] === '#' ? arg.slice(1) : ''
}

// Enumeration '.APPROVED.' -> 'approved'; $ and anything else -> ''
function enumeration(arg: string | undefined): string {
  return arg && /^\.[A-Z0-9_]+\.$/i.test(arg) ? arg.slice(1, -1).toLowerCase() : ''
}

export function refs(arg: string | undefined): string[] {
  if (!arg || arg[0] !== '(') return []
  return splitArgs(arg).map(ref).filter(id => id !== '')
}

export function readStructure(bytes: Uint8Array): StructureNode[] {
  return readStructureFromText(decodeForReading(bytes))
}

export function readStructureFromText(text: string): StructureNode[] {
  const nodes = new Map<string, StructureNode>()

  for (const type of SPATIAL_TYPES) {
    for (const { id, args } of entities(text, type)) {
      // Name and LongName sit at the same position in every spatial type
      const elevation = type === 'IFCBUILDINGSTOREY' ? Number.parseFloat(args[9] ?? '') : NaN
      nodes.set(id, {
        id,
        type,
        name: str(args[2]) || str(args[7]),
        elevation: Number.isNaN(elevation) ? null : elevation,
        number: null,
        elements: 0,
        rooms: 0,
        children: [],
      })
    }
  }

  const hasParent = new Set<string>()

  for (const { args } of entities(text, 'IFCRELAGGREGATES')) {
    const parent = nodes.get(ref(args[4]))
    if (!parent) continue

    for (const id of refs(args[5])) {
      const child = nodes.get(id)
      if (child && child !== parent && !hasParent.has(id)) {
        parent.children.push(child)
        hasParent.add(id)
      }
    }
  }

  for (const { args } of entities(text, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')) {
    const holder = nodes.get(ref(args[5]))
    if (!holder) continue

    // Some exporters (Revit's IFC2x3 among them) put the rooms into their level this way instead of aggregating them
    const held = refs(args[4]).filter(id => {
      const room = nodes.get(id)
      if (!room || room === holder || hasParent.has(id)) return !room
      holder.children.push(room)
      hasParent.add(id)
      return false
    })
    holder.elements += held.length
  }

  // Parents hold no cycles (every node has at most one parent), so this terminates
  const countRooms = (node: StructureNode): number => {
    node.rooms = node.children.reduce((sum, child) => sum + (child.type === 'IFCSPACE' ? 1 : 0) + countRooms(child), 0)
    return node.rooms
  }

  for (const node of nodes.values()) {
    // Floors bottom to top; everything else keeps the order of the file
    if (node.children.some(child => child.elevation !== null)) {
      node.children.sort((a, b) => (a.elevation ?? Infinity) - (b.elevation ?? Infinity))
      node.children
        .filter(child => child.type === 'IFCBUILDINGSTOREY' && child.elevation !== null)
        .forEach((child, index) => (child.number = index + 1))
    }
  }

  const roots = [...nodes.values()].filter(node => !hasParent.has(node.id))
  roots.forEach(countRooms)
  return roots
}

export function readDocuments(bytes: Uint8Array): DocumentInfo[] {
  return readDocumentsFromText(decodeForReading(bytes))
}

export function readDocumentsFromText(text: string): DocumentInfo[] {
  const documents: DocumentInfo[] = []

  // Same positions in IFC2X3 and IFC4 (Location is a plain string only in IFC4)
  for (const { id, args } of entities(text, 'IFCDOCUMENTINFORMATION')) {
    documents.push({
      id,
      identification: str(args[0]),
      name: str(args[1]),
      description: str(args[2]),
      location: str(args[3]),
      revision: str(args[7]),
      status: enumeration(args[16]),
    })
  }

  // A reference that points at a document record is already listed above
  for (const { id, args } of entities(text, 'IFCDOCUMENTREFERENCE')) {
    if (ref(args[4])) continue

    documents.push({
      id,
      identification: str(args[1]),
      name: str(args[2]),
      description: str(args[3]),
      location: str(args[0]),
      revision: '',
      status: '',
    })
  }

  return documents.filter(doc => doc.name || doc.identification || doc.location)
}
