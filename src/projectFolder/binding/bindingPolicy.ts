// P1-04e-1 — What a browser decides when it meets a folder: the policy of §3, §5 and §6.2 of the P1-04e plan, with no folder access.
//
// Input: the project asked for, what `unifc.json` is (manifest.ts), the bindings this browser has for the project, and the handle of the
// folder just chosen. Output: a decision. Nothing is bound in silence:
//
//   already-bound       this very folder (same entry) is registered for this project and instance: nothing to confirm
//   unknown-instance    the manifest is this project's, but this browser has no binding for that instance and none is active
//   replaces-active     the manifest is this project's, and ANOTHER instance is this browser's active binding: adopting it replaces that one
//   duplicate-instance  the browser has a binding for this very project and instance, and the chosen folder is NOT that entry (or the two
//                       cannot be compared): another physical copy with the same identity. Read-only until it is adopted explicitly.
//
// Copying a folder keeps its manifest, so a copy and its original have the same `instanceId`. The manifest alone cannot tell them apart; the handle
// this browser registered can, and only here. Adopting a folder changes only this browser's record: it never writes in the folder and never changes
// an identifier. `adoptBinding` needs `confirmed: true`.

import { checkManifest, type ManifestCheck, type ManifestKind, type ManifestV2 } from './manifest.ts'
import type { BindingRecord, BindingStore, HandleLike, StoreErrorCode } from './bindingStore.ts'

export type BindingDecision =
  // The manifest says the folder cannot be bound as it is: see `check`
  | { kind: 'blocked'; check: Exclude<ManifestCheck, { state: 'ok' }> }
  | { kind: 'already-bound'; record: BindingRecord; manifest: ManifestV2 }
  | { kind: 'unknown-instance'; manifest: ManifestV2; adoptable: true }
  | { kind: 'replaces-active'; manifest: ManifestV2; active: BindingRecord; adoptable: true }
  | { kind: 'duplicate-instance'; manifest: ManifestV2; record: BindingRecord; comparable: boolean; adoptable: true }

export interface DecideInput {
  projectId: string
  manifest: ManifestKind
  // The bindings this browser has for `projectId` (any other project's are ignored)
  registered: BindingRecord[]
  // The folder (`unifc/`) the person just chose or the browser just reopened
  selected: HandleLike
}

// Whether two handles are the same entry. Unsupported, a failure or `false` are all "not the same": the safe answer.
export async function sameEntry(a: HandleLike, b: HandleLike): Promise<{ same: boolean; comparable: boolean }> {
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    if (typeof x.isSameEntry !== 'function') continue
    try {
      return { same: await x.isSameEntry(y), comparable: true }
    } catch {
      // try the other direction, then give up
    }
  }
  return { same: false, comparable: false }
}

export async function decideBinding(input: DecideInput): Promise<BindingDecision> {
  const mine = input.registered.filter(record => record.projectId === input.projectId)
  const active = mine.find(record => record.active) ?? null
  // The instance is compared below with the registered handles, not here: here only the project
  const check = checkManifest(input.manifest, { projectId: input.projectId, instanceId: null })
  if (check.state !== 'ok') return { kind: 'blocked', check }
  const manifest = check.manifest

  const sameInstance = mine.find(record => record.instanceId === manifest.instanceId)
  if (sameInstance) {
    const compared = await sameEntry(sameInstance.handle, input.selected)
    if (compared.same) return { kind: 'already-bound', record: sameInstance, manifest }
    return { kind: 'duplicate-instance', manifest, record: sameInstance, comparable: compared.comparable, adoptable: true }
  }
  if (active) return { kind: 'replaces-active', manifest, active, adoptable: true }
  return { kind: 'unknown-instance', manifest, adoptable: true }
}

export type AdoptResult = { ok: true; record: BindingRecord } | { ok: false; code: 'not-confirmed' | 'not-adoptable' | StoreErrorCode }

// Registers the folder as the ACTIVE binding of the project, after an explicit confirmation. It writes only in the store: not in the folder, and no
// identifier is created or changed (the record carries the manifest's own). `lastSeen` starts empty: nothing is known of a folder this browser has
// not seen, so the next check asks instead of assuming.
export async function adoptBinding(
  store: BindingStore,
  decision: BindingDecision,
  options: { confirmed: boolean; selected: HandleLike; now?: () => string }
): Promise<AdoptResult> {
  if (decision.kind === 'blocked') return { ok: false, code: 'not-adoptable' }
  if (options.confirmed !== true && decision.kind !== 'already-bound') return { ok: false, code: 'not-confirmed' }
  const manifest = decision.manifest
  const now = options.now ?? (() => new Date().toISOString())
  const previous = decision.kind === 'already-bound' ? decision.record : null
  const record: BindingRecord = {
    projectId: manifest.projectId,
    instanceId: manifest.instanceId,
    handle: options.selected,
    folderName: options.selected.name,
    boundAt: previous?.boundAt ?? now(),
    active: true,
    lastSeen: previous?.lastSeen ?? null,
  }
  const stored = await store.put(record)
  return stored.ok ? { ok: true, record } : { ok: false, code: stored.code }
}
