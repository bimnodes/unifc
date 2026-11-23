// P1-06c.1 — EXPERIMENTAL zone. What restoring the files of a verified project package into the browser's plan store would do, decided BEFORE anything is written, and nothing
// destructive (ADR-P1-06-03, option R0; plan P1-06c §3.1). Pure: no storage, no clock.
//
// The store of production (`planStore.ts`) keeps one file per project and NAME, and the editor finds a plan by name: two plans with the same name on different floors cannot both live
// there (reproduced in `evidence/p1-06c-plan/`). This module never makes that worse and never hides it:
//   `write`      nothing is stored under that name: it can be written
//   `unchanged`  exactly these bytes are already there (idempotent: a second import changes nothing)
//   `blocked`    it is NOT written, and why: `name-collision` (the package holds two or more files that share the name, with different content: the person must say which reference
//                gets the name, and even then only one of them can be stored), `store-has-different-file` (the store already holds another file under it: never overwritten) or
//                `store-content-unknown` (the store entry has no copy to compare with)
//   `no-store`   this kind of file has no store in the browser (attachments): its bytes stay in the package
// Whatever is not written stays in the package, intact, and is listed.

import { isIdentification } from '../../newProject/underlay/planKeys.ts'
import type { PackageResource } from '../storage/packageFormat.ts'
import type { Recreatable } from '../storage/resources.ts'

export type StoreTarget = 'plan' | 'linked-model'
export type RestoreAction = 'write' | 'unchanged' | 'blocked' | 'no-store'
export type RestoreReason = 'name-collision' | 'store-has-different-file' | 'store-content-unknown' | 'no-identification'

// What the store holds now, one entry per stored file of the project (`sha256` null: there is a record but no copy to compare with)
export interface ExistingRecord {
  target: StoreTarget
  name: string
  sha256: string | null
  // A plan record of D-C1: the Identification of the reference it belongs to (with `sha256`, the key of the record)
  identification?: string
}

export interface RestoreEntry {
  resource: PackageResource
  target: StoreTarget | null
  action: RestoreAction
  reason?: RestoreReason
  // The bytes to store, for `write` only (a view of the package's bytes)
  bytes?: Uint8Array
  // Another reference to the SAME file under the same name: its outcome is whatever the outcome of the first one turns out to be (decided when it is applied, not now)
  follows?: true
}

export interface RestoreOptions {
  // For a name shared by files with different content: which reference gets the name (key: `<target>|<name>`, value: the `referenceId`). Without it the whole name is blocked.
  choose?: Record<string, string>
}

export const restoreKey = (target: StoreTarget, name: string): string => `${target}|${name}`

const targetOf = (resource: PackageResource): StoreTarget | null => (resource.kind === 'plan' ? 'plan' : resource.kind === 'linked-model' ? 'linked-model' : null)

export function planRestore(files: readonly Recreatable[], existing: readonly ExistingRecord[], options: RestoreOptions = {}): RestoreEntry[] {
  // The linked model is still kept by name (outside D-C1): one record per name. A PLAN is kept by (Identification, hash): a plan with the same name but other bytes or another reference is
  // another record, so plans never collide and never overwrite one another (D-C1).
  const held = new Map(existing.filter(record => record.target === 'linked-model').map(record => [restoreKey(record.target, record.name), record.sha256]))
  const heldPlans = new Set(existing.filter(record => record.target === 'plan' && record.identification && record.sha256).map(record => `${record.identification}|${record.sha256}`))
  const choose = options.choose ?? {}

  // The files by the name they would be stored under
  const groups = new Map<string, Recreatable[]>()
  for (const file of files) {
    const target = targetOf(file.resource)
    if (target !== 'linked-model') continue
    const key = restoreKey(target, file.resource.name)
    groups.set(key, [...(groups.get(key) ?? []), file])
  }

  const out: RestoreEntry[] = []
  // What was decided for a name (the first file of it decides; the others with the SAME content follow it)
  const decided = new Map<string, { action: RestoreAction; reason?: RestoreReason }>()
  for (const file of files) {
    const target = targetOf(file.resource)
    if (!target) {
      out.push({ resource: file.resource, target: null, action: 'no-store' })
      continue
    }
    if (target === 'plan') {
      // Needs the Identification of its reference: without a well-formed one nothing can be stored for it, and it stays in the package
      if (!isIdentification(file.resource.identification)) out.push({ resource: file.resource, target, action: 'blocked', reason: 'no-identification' })
      else if (heldPlans.has(`${file.resource.identification}|${file.resource.sha256}`)) out.push({ resource: file.resource, target, action: 'unchanged' })
      else out.push({ resource: file.resource, target, action: 'write', bytes: file.bytes })
      continue
    }
    const key = restoreKey(target, file.resource.name)
    const group = groups.get(key) as Recreatable[]
    const distinct = new Set(group.map(item => item.resource.sha256))

    // Several files, different contents, one name: only an explicit choice stores one of them, and the others stay out. If the store ALREADY holds one of those files (an earlier
    // choice), the references that carry it are what is stored, and only the others stay blocked: planning again after a choice does not undo the report of it.
    if (distinct.size > 1 && choose[key] !== file.resource.referenceId) {
      const stored = held.has(key) ? held.get(key) : undefined
      if (typeof stored === 'string' && stored === file.resource.sha256) out.push({ resource: file.resource, target, action: 'unchanged', follows: true })
      else out.push({ resource: file.resource, target, action: 'blocked', reason: 'name-collision' })
      continue
    }
    const before = decided.get(key)
    if (before) {
      // The same content again (another reference to the same file): it is written once, the rest follow
      out.push({ resource: file.resource, target, action: before.action === 'write' ? 'unchanged' : before.action, ...(before.reason ? { reason: before.reason } : {}), follows: true })
      continue
    }
    const sha = held.has(key) ? held.get(key) : undefined
    let entry: RestoreEntry
    if (sha === undefined) entry = { resource: file.resource, target, action: 'write', bytes: file.bytes }
    else if (sha === null) entry = { resource: file.resource, target, action: 'blocked', reason: 'store-content-unknown' }
    else if (sha === file.resource.sha256) entry = { resource: file.resource, target, action: 'unchanged' }
    else entry = { resource: file.resource, target, action: 'blocked', reason: 'store-has-different-file' }
    decided.set(key, { action: entry.action, ...(entry.reason ? { reason: entry.reason } : {}) })
    out.push(entry)
  }
  return out
}
