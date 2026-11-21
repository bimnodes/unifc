// Reads the HLSK catalog groups the new-project journey wrote (IfcGroup marked "unifc:hlsk", nested with
// IfcRelAssignsToGroup) so the Structure section can show them. Read-only, like the rest of the file reading.

import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { matchCatalog } from '../newProject/catalog/hlsk.ts'
import { resolveCatalogRef } from '../newProject/catalog/catalogIds.ts'
import { entities, ref, refs } from './ifcStructure.ts'

// The mark the groups carry (see newProject/catalog/catalogIfc.ts)
const CATALOG_MARK = 'unifc:hlsk'

export interface CatalogGroup {
  id: string
  name: string
  // The catalog node this group stands for according to the identity it carries (P1-05a); undefined when it carries none or one that is unknown
  nodeId?: string
  children: CatalogGroup[]
}

export function readCatalog(bytes: Uint8Array): CatalogGroup[] {
  return readCatalogFromText(decodeForReading(bytes))
}

export function readCatalogFromText(text: string): CatalogGroup[] {
  if (!text.includes(CATALOG_MARK)) return []

  const groups = new Map<string, CatalogGroup>()
  for (const { id, args } of entities(text, 'IFCGROUP')) {
    if (str(args[4]) === CATALOG_MARK) groups.set(id, { id, name: str(args[2]), nodeId: resolveCatalogRef(str(args[3])), children: [] })
  }

  const hasParent = new Set<string>()
  for (const { args } of entities(text, 'IFCRELASSIGNSTOGROUP')) {
    const parent = groups.get(ref(args[6]))
    if (!parent) continue

    for (const id of refs(args[4])) {
      const child = groups.get(id)
      if (child && child !== parent && !hasParent.has(id)) {
        parent.children.push(child)
        hasParent.add(id)
      }
    }
  }

  return [...groups.values()].filter(group => !hasParent.has(group.id))
}

// The ticked service lines of a file: the ids of the catalog that its groups stand for
export function readCatalogSelection(bytes: Uint8Array): string[] {
  return matchCatalog(readCatalog(bytes))
}
