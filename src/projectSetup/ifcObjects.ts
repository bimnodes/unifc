// Reads the objects of an IFC the way the Families tree of Revit shows them, read-only:
//   category (IfcWall...)  >  family  >  type (IfcWallType...)  with the number of instances of each
// A type entity is any IFC...TYPE (or IFCDOORSTYLE/IFCWINDOWSTYLE in IFC2X3); its instances come
// from IfcRelDefinesByType. Types nobody uses are listed too, like the loaded-but-unplaced
// families of Revit. Revit writes type names as "Family:Type" (sometimes with a trailing id);
// when there is no colon the type has no family level.

import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { splitArgs, statementEnd } from './stepText.ts'

export interface ObjectType {
  id: string
  name: string
  instances: number
  // Express ids of the instances: what the 3D viewer selects
  instanceIds: number[]
}

export interface ObjectFamily {
  // '' when the type names carry no "Family:Type" split
  name: string
  types: ObjectType[]
  instances: number
  instanceIds: number[]
}

export interface ObjectCategory {
  // Class of the instances, upper case without the Type suffix: 'IFCWALL'
  className: string
  families: ObjectFamily[]
  instances: number
  instanceIds: number[]
}

// Classes the UI has a translation for (objects.cat.<CLASS>)
export const KNOWN_CATEGORIES: ReadonlySet<string> = new Set([
  'IFCBEAM', 'IFCBUILDINGELEMENTPROXY', 'IFCCHIMNEY', 'IFCCOLUMN', 'IFCCOVERING', 'IFCCURTAINWALL',
  'IFCDISCRETEACCESSORY', 'IFCDOOR', 'IFCFASTENER', 'IFCFOOTING', 'IFCFURNISHINGELEMENT', 'IFCMEMBER',
  'IFCPILE', 'IFCPLATE', 'IFCRAILING', 'IFCRAMP', 'IFCRAMPFLIGHT', 'IFCREINFORCINGBAR', 'IFCROOF',
  'IFCSLAB', 'IFCSTAIR', 'IFCSTAIRFLIGHT', 'IFCWALL', 'IFCWINDOW', 'IFCSANITARYTERMINAL',
  'IFCLIGHTFIXTURE', 'IFCFLOWSEGMENT', 'IFCFLOWTERMINAL', 'IFCFLOWFITTING', 'IFCDISTRIBUTIONELEMENT',
  'IFCSPACE', 'IFCOPENINGELEMENT', 'IFCTRANSPORTELEMENT',
])

// Abstract classes that also end in TYPE
const SKIPPED = new Set(['IFCTYPEOBJECT', 'IFCTYPEPRODUCT', 'IFCTYPERESOURCE', 'IFCTYPEPROCESS'])

const STYLES: Record<string, string> = { IFCDOORSTYLE: 'IFCDOOR', IFCWINDOWSTYLE: 'IFCWINDOW' }

const TYPE_ENTITY = /#(\d+)=(IFC[A-Z0-9]*(?:TYPE|STYLE))\(/g

function categoryOf(typeClass: string): string {
  return STYLES[typeClass] ?? typeClass.replace(/TYPE$/, '')
}

// "Basic Wall:Generic - 200mm:123456" -> family "Basic Wall", type "Generic - 200mm"
export function splitTypeName(name: string): { family: string; type: string } {
  const parts = name.split(':').map(part => part.trim())
  if (parts.length < 2) return { family: '', type: name }

  // Revit appends the element id of the type: drop it
  if (parts.length > 2 && /^\d+$/.test(parts[parts.length - 1])) parts.pop()

  return { family: parts[0], type: parts.slice(1).join(':') }
}

export function readObjects(bytes: Uint8Array): ObjectCategory[] {
  return readObjectsFromText(decodeForReading(bytes))
}

export function readObjectsFromText(text: string): ObjectCategory[] {
  const types = new Map<string, { className: string; name: string; instanceIds: number[] }>()

  for (const match of text.matchAll(TYPE_ENTITY)) {
    const [head, id, typeClass] = match
    if (typeClass.startsWith('IFCREL') || SKIPPED.has(typeClass)) continue

    const open = (match.index ?? 0) + head.length - 1
    const end = statementEnd(text, open + 1)
    if (end < 0) continue

    // IfcTypeObject: GlobalId, OwnerHistory, Name, ...
    const args = splitArgs(text.slice(open, end))
    types.set(id, { className: categoryOf(typeClass), name: str(args[2]), instanceIds: [] })
  }

  const relation = '=IFCRELDEFINESBYTYPE('
  let at = text.indexOf(relation)

  while (at >= 0) {
    const open = at + relation.length - 1
    const end = statementEnd(text, open + 1)
    if (end < 0) break

    // GlobalId, OwnerHistory, Name, Description, RelatedObjects, RelatingType
    const args = splitArgs(text.slice(open, end))
    const type = types.get(args[5]?.startsWith('#') ? args[5].slice(1) : '')
    if (type && args[4]?.startsWith('(')) {
      for (const related of splitArgs(args[4])) {
        const expressId = Number.parseInt(related.slice(1), 10)
        if (related.startsWith('#') && !Number.isNaN(expressId)) type.instanceIds.push(expressId)
      }
    }

    at = text.indexOf(relation, end)
  }

  const categories = new Map<string, Map<string, ObjectFamily>>()

  for (const [id, type] of types) {
    const { family, type: typeName } = splitTypeName(type.name)
    const families = categories.get(type.className) ?? new Map<string, ObjectFamily>()
    const entry = families.get(family) ?? { name: family, types: [], instances: 0, instanceIds: [] }

    entry.types.push({ id, name: typeName, instances: type.instanceIds.length, instanceIds: type.instanceIds })
    entry.instances += type.instanceIds.length
    entry.instanceIds.push(...type.instanceIds)
    families.set(family, entry)
    categories.set(type.className, families)
  }

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })

  return [...categories]
    .map(([className, families]) => {
      const list = [...families.values()].sort(byName)
      list.forEach(family => family.types.sort(byName))
      return {
        className,
        families: list,
        instances: list.reduce((sum, family) => sum + family.instances, 0),
        instanceIds: list.flatMap(family => family.instanceIds),
      }
    })
    .sort((a, b) => a.className.localeCompare(b.className))
}

// Keys that identify a node of the tree, shared by the tree view and the reveal below
export const categoryKey = (category: ObjectCategory) => `category-${category.className}`
export const familyKey = (family: ObjectFamily) => `family-${family.name}-${family.types[0]?.id}`
export const typeKey = (type: ObjectType) => `type-${type.id}`

// Where an element sits in the tree, as the nodes themselves; null when it has no type (not listed)
export function locateObject(
  categories: ObjectCategory[],
  expressId: number,
): { category: ObjectCategory; family: ObjectFamily; type: ObjectType } | null {
  for (const category of categories) {
    if (!category.instanceIds.includes(expressId)) continue

    for (const family of category.families) {
      const type = family.types.find(candidate => candidate.instanceIds.includes(expressId))
      if (type) return { category, family, type }
    }
  }

  return null
}

// The keys of the branches to open to see an element and the key of its type
export function findObject(categories: ObjectCategory[], expressId: number): { open: string[]; type: string } | null {
  const found = locateObject(categories, expressId)
  if (!found) return null

  const { category, family, type } = found
  return { open: family.name ? [categoryKey(category), familyKey(family)] : [categoryKey(category)], type: typeKey(type) }
}
