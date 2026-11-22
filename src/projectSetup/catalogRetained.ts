// P1-05d (D-6) — the catalog groups the file keeps although they are not chosen. The writer (P1-05b) never deletes a group that something outside the catalog still refers to:
// it retires it (`unifc:hlsk:retired`), keeping its GlobalId and place. The Structure panel tells the person, because the file holds more of the catalog than the tree shows ticked.

import { resolveCatalogRef } from '../newProject/catalog/catalogIds.ts'
import { CATALOG_RETIRED_MARK } from './ifcCatalogWrite.ts'
import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { entities } from './ifcStructure.ts'

export interface RetainedGroup {
  // The id the catalog tree and the editor use for the node (its position path, for example «430.4.3»)
  id: string
  name: string
}

// The retired groups of the file, once per node and in file order. A node the person ticks again is not «retained» any more: `chosen` leaves it out.
export function readRetainedGroups(bytes: Uint8Array, chosen: readonly string[] = []): RetainedGroup[] {
  const text = decodeForReading(bytes)
  if (!text.includes(CATALOG_RETIRED_MARK)) return []
  const seen = new Set<string>()
  const found: RetainedGroup[] = []
  for (const { args } of entities(text, 'IFCGROUP')) {
    if (str(args[4]) !== CATALOG_RETIRED_MARK) continue
    // Description holds the stable id (or an old path); either way this gives the id the tree uses
    const id = resolveCatalogRef(str(args[3]))
    if (id === undefined || seen.has(id) || chosen.includes(id)) continue
    seen.add(id)
    found.push({ id, name: str(args[2]) })
  }
  return found
}
