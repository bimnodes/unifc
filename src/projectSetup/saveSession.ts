// P1-04f-1b — the pure part of a save session: what the editor's origin already holds, which groups a save must compose, what is adopted and what is cleared
// after a write (plan §4.1 P4/P5, §4.2). No React, no files, no clock: the interface and the tests drive the same functions.
//
// Two baselines that were one before (and caused the loss of §1.1):
//  - ORIGIN (`Src.origin`): what the bytes the editor composes FROM (`Src.bytes`) already contain. It decides WHAT a save writes.
//  - DISK (`savedCatalog`, `savedUnits`, `savedViewsKey`, `savedSetup`, `savedPlans` in the component and `Src.diskBytes`): what the last written file contains. It decides the
//    unsaved-work warning. Edits after the snapshot stay pending in both.
// Adopting what was written as the new origin is all-or-nothing and only when the origin is still the snapshot's (otherwise a structure edit made during the write would be lost).

import type { PlanPlacement } from './ifcPlans.ts'
import type { SetupValues } from './ifcSetup.ts'
import { sameUnits, type ProjectUnits } from './units.ts'
import { configKey, type ViewConfig } from './viewSettings.ts'

export interface OriginBase {
  catalog: string[]
  units: ProjectUnits
  viewsKey: string
}

// What the editor composes from: the bytes, what they already hold, and the bytes the last written file was composed from (for the structure warning)
export interface Src {
  bytes: Uint8Array
  origin: OriginBase
  diskBytes: Uint8Array
}

export interface EditorGroups {
  catalog: string[]
  units: ProjectUnits
  viewConfig: ViewConfig
  planChanges: Record<string, PlanPlacement>
}

export const sameCatalog = (a: string[], b: string[]): boolean => a.length === b.length && a.every(id => b.includes(id))

export const samePlacement = (a: PlanPlacement, b: PlanPlacement): boolean => a.page === b.page && a.scale === b.scale && a.offset.x === b.offset.x && a.offset.y === b.offset.y

export function samePlans(a: Record<string, PlanPlacement>, b: Record<string, PlanPlacement>): boolean {
  const ids = Object.keys(a)
  return ids.length === Object.keys(b).length && ids.every(id => id in b && samePlacement(a[id], b[id]))
}

export const makeSrc = (bytes: Uint8Array, origin: OriginBase): Src => ({ bytes, origin, diskBytes: bytes })

// What the origin would hold after a write of this editor state: the groups the file was composed with (a group not composed was already equal to the origin's)
export const originOf = (groups: EditorGroups): OriginBase => ({ catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig) })

// The groups a save must give `composeIfcBytes`: only those that differ from what the ORIGIN holds (an empty catalog the person chose is a change)
export function groupsToCompose(
  groups: EditorGroups,
  origin: OriginBase,
  originPlans: Record<string, PlanPlacement>
): { catalog?: string[]; plans?: Record<string, PlanPlacement>; units?: ProjectUnits; views?: ViewConfig } {
  const plans: Record<string, PlanPlacement> = {}
  for (const [id, placement] of Object.entries(groups.planChanges)) if (!(id in originPlans) || !samePlacement(placement, originPlans[id])) plans[id] = placement
  return {
    ...(sameCatalog(groups.catalog, origin.catalog) ? {} : { catalog: groups.catalog }),
    ...(Object.keys(plans).length > 0 ? { plans } : {}),
    ...(sameUnits(groups.units, origin.units) ? {} : { units: groups.units }),
    ...(configKey(groups.viewConfig) === origin.viewsKey ? {} : { views: groups.viewConfig }),
  }
}

// The functional update that adopts what was written. `snap`: the bytes and origin the save was composed from. Adoption needs the origin to be STILL the snapshot's
// (nothing edited the structure meanwhile); otherwise the origin stays, so every group is composed again next time, and only the structure warning is kept right.
export function adoptAfterSave(current: Src, snap: { bytes: Uint8Array; origin: OriginBase }, data: Uint8Array): Src {
  if (current.bytes === snap.bytes) return { bytes: data, origin: snap.origin, diskBytes: data }
  return { ...current, diskBytes: snap.bytes }
}

// The setup panel after a save as: only the project name the new file name gives, and only if the person did not type in that field since the snapshot (P6)
export function renameAfterSave(current: SetupValues, snapshot: SetupValues, written: SetupValues): SetupValues {
  if ((written.projectName ?? '') === (snapshot.projectName ?? '')) return current
  return (current.projectName ?? '') === (snapshot.projectName ?? '') ? { ...current, projectName: written.projectName } : current
}

// ---- what happens after a physical write (plan §4.2 table) ------------------------------------------------------------------------------------------------

export type Physical = 'delivered' | 'confirmed' | 'failed-create' | 'failed-write' | 'unknown-close' | 'blocked-stale' | 'blocked-uncertain' | 'blocked-known' | 'cancelled'

export type Notice = null | 'saveFailed' | 'unconfirmed' | 'savedNotReopened' | 'blockedStale' | 'blockedUncertain' | 'blockedKnown'

export interface Decision {
  // yes: the browser confirmed close() (the file was NOT read back, and nothing is promised about durability) · not-verifiable: a download handed to the browser
  // not-recorded: this operation recorded no write (not verified: the file may be unchanged, nobody checked) · unknown: close() failed, it may or may not be published
  written: 'yes' | 'not-verifiable' | 'not-recorded' | 'unknown'
  // The written bytes become the editor's origin (P4: still needs the session to be the current one, which is part of `current`, and the same origin, which `adoptAfterSave` checks)
  adopt: boolean
  // The disk baselines and the warnings are updated with the snapshot's values
  clean: boolean
  notice: Notice
}

export function decideAfterWrite({ physical, current, postError = false }: { physical: Physical; current: boolean; postError?: boolean }): Decision {
  const base = (): Decision => {
    switch (physical) {
      case 'delivered':
        return { written: 'not-verifiable', adopt: true, clean: true, notice: null }
      case 'confirmed':
        // An exception AFTER a completed write does not turn it into a write that never happened
        return { written: 'yes', adopt: true, clean: true, notice: postError ? 'savedNotReopened' : null }
      case 'failed-create':
      case 'failed-write':
        return { written: 'not-recorded', adopt: false, clean: false, notice: 'saveFailed' }
      case 'unknown-close':
        return { written: 'unknown', adopt: false, clean: false, notice: 'unconfirmed' }
      case 'blocked-stale':
        return { written: 'not-recorded', adopt: false, clean: false, notice: 'blockedStale' }
      case 'blocked-uncertain':
        return { written: 'not-recorded', adopt: false, clean: false, notice: 'blockedUncertain' }
      case 'blocked-known':
        return { written: 'not-recorded', adopt: false, clean: false, notice: 'blockedKnown' }
      default:
        return { written: 'not-recorded', adopt: false, clean: false, notice: null }
    }
  }
  const decision = base()
  // P7: the result of an operation that is no longer the current one changes nothing in the editor (it is only «written»)
  return current ? decision : { ...decision, adopt: false, clean: false, notice: null }
}
