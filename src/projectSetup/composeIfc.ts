// P1-04f-1 — The bytes of the IFC file as «Save IFC» writes it, in ONE place.
//
// This is the chain that `saveIfc()` in `src/IFCViewer.tsx` ran inline, moved here without any change of behaviour so that whatever else needs the
// same bytes (the folder's versioned save, P1-04f-3) takes them from the same code instead of copying it. The order is fixed and is the original one:
//   writeProject (project setup values, standard places and the own property set) → writeCatalog → writePlanPlacements → writeUnits → writeViews
// Each part after the first is written ONLY when its group is given (`undefined` = it did not change, the file is left as it is). Nothing here reads
// the clock or the random source on its own: every GlobalId comes from `newGuid` — except the catalog groups, whose GlobalIds writeCatalog draws from
// the global generator (ifcGuid.ts), exactly as before. The function is pure over its input: it never touches the screen, a file or the network, and
// it throws what the writers throw (for example «No IfcProject found in the IFC file»): the caller decides what to do with the error.
//
// Not here, on purpose: the guard for files too big to hold in memory (`hugeFile`: their bytes are only what the panels read and must never be saved)
// stays where it was, in the caller, BEFORE anything is composed.

import { writeCatalog } from './ifcCatalogWrite.ts'
import { writeProject } from './ifcNativeWrite.ts'
import { writePlanPlacements, type PlanPlacement } from './ifcPlans.ts'
import type { SetupValues } from './ifcSetup.ts'
import { writeUnits } from './ifcUnits.ts'
import { writeViews } from './ifcViews.ts'
import type { ProjectUnits } from './units.ts'
import type { ViewConfig } from './viewSettings.ts'

export interface ComposeInput {
  // The file as it was opened or created (plus the structure edits the editor applies to it directly)
  ifcBytes: Uint8Array
  // What the Project setup panel holds
  values: SetupValues
  // The groups below are given ONLY when they changed since the last save; an empty list is a change (the person emptied the catalog)
  catalog?: string[]
  plans?: Record<string, PlanPlacement>
  units?: ProjectUnits
  views?: ViewConfig
  newGuid: () => string
}

export interface ComposedIfc {
  data: Uint8Array
  // False when the standard IFC places could not be written (the own property set still has every value); the file is saved all the same
  native: boolean
}

export function composeIfcBytes({ ifcBytes, values, catalog, plans, units, views, newGuid }: ComposeInput): ComposedIfc {
  const written = writeProject(ifcBytes, values, newGuid)
  const native = written.native
  // The catalog groups are rewritten only when the choice changed, so other files are left as they are
  const withCatalog = catalog !== undefined ? writeCatalog(written.data, catalog, newGuid) : written.data
  // The scale and position set in the viewer are written into the plan references
  const withPlans = plans !== undefined ? writePlanPlacements(withCatalog, plans) : withCatalog
  // The units are rewritten only when they changed
  const withUnits = units !== undefined ? writeUnits(withPlans, units, newGuid) : withPlans
  // The view settings are rewritten only when they changed
  const data = views !== undefined ? writeViews(withUnits, views, newGuid) : withUnits
  return { data, native }
}
