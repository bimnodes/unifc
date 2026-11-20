// P1-04e-1 — What a browser decides when it meets a folder: the policy of §3, §5 and §6.2 of the P1-04e plan, with no folder access.
//
// Input: the project asked for, what `unifc.json` is (manifest.ts), the bindings this browser has for the project, and the handle of the
// folder just chosen. Output: a decision. Nothing is bound in silence, and nothing changes which folder is active without a confirmation:
//
//   already-bound       this very folder (same entry) is the ACTIVE binding of the project: nothing to confirm, nothing to write
//   reactivates         this very folder is registered for the project and instance but is NOT the active one: making it active changes
//                       which folder the project uses (D12), so it needs a confirmation. It is the same physical folder, so what this browser
//                       saw of it (`lastSeen`) is kept.
//   unknown-instance    the manifest is this project's, but this browser has no binding for that instance and none is active
//   replaces-active     the manifest is this project's, and ANOTHER instance is this browser's active binding: adopting it replaces that one
//   duplicate-instance  the browser has a binding for this very project and instance, and the chosen folder is NOT that entry (or the two
//                       cannot be compared): another physical copy with the same identity. Read-only until it is adopted explicitly, and what
//                       was seen of the other folder is NOT kept.
//
// Copying a folder keeps its manifest, so a copy and its original have the same `instanceId`. The manifest alone cannot tell them apart; the handle
// this browser registered can, and only here.
//
// A decision is TIED to what was evaluated, and that is kept PRIVATELY. `decideBinding` takes its own copy of everything it evaluates (the manifest
// classification and the records are copied; the caller's objects are neither kept nor frozen nor changed; the folder handle is kept by reference, it
// is the folder), keeps it in a private table, and hands out a view of it that is deeply frozen. `adoptBinding` ignores whatever the object it is given
// says and uses only the private snapshot, so changing the objects the caller passed in afterwards (the manifest, the records) changes nothing. Only
// `decideBinding` can issue a decision: a copy or one made by hand is refused.
// Before it writes, `adoptBinding` evaluates the same snapshot again against the bindings as they are NOW and compares everything the person was
// shown: which folder, which instance, which records, whether they are active, when they were bound and what was last seen in them (generation, commit
// and writer). If any of it differs the decision is refused (`stale-decision`), never turned into a silent replacement and never applied with older
// information. It writes only in the store, never in a folder, and creates or changes no identifier.
// Not covered here: that the manifest on disk still says what the decision was made from (nothing in this module reads a folder: the controller of
// P1-04e-3 reads it again under its lock), and a second tab changing the store between the check and the write (the same lock covers that).

import { checkManifest, type ManifestCheck, type ManifestKind, type ManifestV2 } from './manifest.ts'
import type { BindingRecord, BindingStore, HandleLike, StoreErrorCode } from './bindingStore.ts'

export interface DecideInput {
  projectId: string
  manifest: ManifestKind
  // The bindings this browser has for `projectId` (any other project's are ignored)
  registered: BindingRecord[]
  // The folder (`unifc/`) the person just chose or the browser just reopened
  selected: HandleLike
  // Tests: how long `isSameEntry` may take (default `SAME_ENTRY_TIMEOUT_MS`)
  compareTimeoutMs?: number
}

// What a decision was made from
export interface DecisionBasis {
  projectId: string
  manifest: ManifestKind
  selected: HandleLike
}

export type BindingDecision = { readonly input: DecisionBasis } & (
  // The manifest says the folder cannot be bound as it is: see `check`
  | { kind: 'blocked'; check: Exclude<ManifestCheck, { state: 'ok' }> }
  | { kind: 'already-bound'; record: BindingRecord; manifest: ManifestV2 }
  | { kind: 'reactivates'; record: BindingRecord; active: BindingRecord | null; manifest: ManifestV2; adoptable: true }
  | { kind: 'unknown-instance'; manifest: ManifestV2; adoptable: true }
  | { kind: 'replaces-active'; manifest: ManifestV2; active: BindingRecord; adoptable: true }
  | { kind: 'duplicate-instance'; manifest: ManifestV2; record: BindingRecord; comparable: boolean; adoptable: true }
)

// I-2c: how long the browser is given to answer `isSameEntry`. In Chrome the persisted handle of a restored project may never answer (nor its permission query). A comparison that does not
// answer in time ends as «identity NOT verifiable»: `{ same: false, comparable: false }`. It is never `same: true` and it is not «different folders» either: the policy treats it as a copy
// with the same identity that needs the person's explicit decision, and nothing is inherited from the folder that could not be compared.
export const SAME_ENTRY_TIMEOUT_MS = 5000
const NO_ANSWER = Symbol('no-answer')
function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T | typeof NO_ANSWER> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(NO_ANSWER), ms)
    // An answer that arrives after the deadline finds the promise already settled: it changes nothing (and a late rejection is handled here, not left loose)
    Promise.resolve(promise).then(
      value => (clearTimeout(timer), resolve(value)),
      error => (clearTimeout(timer), reject(error))
    )
  })
}

// Whether two handles are the same entry. Unsupported, a failure, no answer in time or `false` are all "not the same": the safe answer. `comparable` says whether the browser really answered:
// `{ same: false, comparable: true }` is «another folder»; `{ same: false, comparable: false }` is «could not be compared».
export async function sameEntry(a: HandleLike, b: HandleLike, timeoutMs: number = SAME_ENTRY_TIMEOUT_MS): Promise<{ same: boolean; comparable: boolean }> {
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    if (typeof x.isSameEntry !== 'function') continue
    try {
      const answer = await withDeadline(x.isSameEntry(y), timeoutMs)
      // No answer: not tried the other way round (it would wait as long again for the same browser): identity not verifiable
      if (answer === NO_ANSWER) return { same: false, comparable: false }
      return { same: answer, comparable: true }
    } catch {
      // try the other direction, then give up
    }
  }
  return { same: false, comparable: false }
}

// ---- Copies: nothing is shared with the caller -------------------------------------------------------------------------------------

// Everything but the folder handle, which IS the folder and is kept by reference
const copyRecord = (record: BindingRecord): BindingRecord => ({ ...record, lastSeen: record.lastSeen ? { ...record.lastSeen } : null })
const copyManifest = (manifest: ManifestV2): ManifestV2 => ({ ...manifest })
// A manifest classification is plain data (strings, numbers, nested plain objects): a structured copy is exact
const copyKind = (kind: ManifestKind): ManifestKind => JSON.parse(JSON.stringify(kind)) as ManifestKind

function copyDecision(decision: BindingDecision): BindingDecision {
  const input: DecisionBasis = { projectId: decision.input.projectId, manifest: copyKind(decision.input.manifest), selected: decision.input.selected }
  switch (decision.kind) {
    case 'blocked':
      return { input, kind: 'blocked', check: JSON.parse(JSON.stringify(decision.check)) as typeof decision.check }
    case 'already-bound':
      return { input, kind: 'already-bound', record: copyRecord(decision.record), manifest: copyManifest(decision.manifest) }
    case 'reactivates':
      return { input, kind: 'reactivates', record: copyRecord(decision.record), active: decision.active ? copyRecord(decision.active) : null, manifest: copyManifest(decision.manifest), adoptable: true }
    case 'unknown-instance':
      return { input, kind: 'unknown-instance', manifest: copyManifest(decision.manifest), adoptable: true }
    case 'replaces-active':
      return { input, kind: 'replaces-active', manifest: copyManifest(decision.manifest), active: copyRecord(decision.active), adoptable: true }
    case 'duplicate-instance':
      return { input, kind: 'duplicate-instance', manifest: copyManifest(decision.manifest), record: copyRecord(decision.record), comparable: decision.comparable, adoptable: true }
  }
}

// Frozen all the way down, except the folder handles (`handle` of a record, `selected`): those are the caller's folders, not data of ours
function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  Object.freeze(value)
  for (const [key, inner] of Object.entries(value)) if (key !== 'handle' && key !== 'selected') deepFreeze(inner)
  return value
}

// ---- What the person was shown: everything that must be the same for the decision to still hold -------------------------------------------

function signature(decision: BindingDecision): string {
  const seen = (record: BindingRecord) => (record.lastSeen ? `${record.lastSeen.generation}:${record.lastSeen.commitId}:${record.lastSeen.clientId ?? '-'}` : '-')
  const part = (record: BindingRecord | null) => (record ? `${record.projectId}/${record.instanceId}/${record.active}/${record.boundAt}/${record.folderName}/${seen(record)}` : '-')
  const base = `${decision.kind}|${decision.input.projectId}`
  switch (decision.kind) {
    case 'blocked':
      return `${base}|${decision.check.state}`
    case 'already-bound':
      return `${base}|${decision.manifest.instanceId}|${part(decision.record)}`
    case 'reactivates':
      return `${base}|${decision.manifest.instanceId}|${part(decision.record)}|${part(decision.active)}`
    case 'unknown-instance':
      return `${base}|${decision.manifest.instanceId}`
    case 'replaces-active':
      return `${base}|${decision.manifest.instanceId}|${part(decision.active)}`
    case 'duplicate-instance':
      return `${base}|${decision.manifest.instanceId}|${part(decision.record)}|${decision.comparable}`
  }
}

// ---- Deciding --------------------------------------------------------------------------------------------------------------------

// The evaluation itself, on data that is already ours
async function evaluate(input: DecisionBasis, registered: BindingRecord[], compareTimeoutMs?: number): Promise<BindingDecision> {
  const mine = registered.filter(record => record.projectId === input.projectId)
  const active = mine.find(record => record.active) ?? null
  // The instance is compared below with the registered handles, not here: here only the project
  const check = checkManifest(input.manifest, { projectId: input.projectId, instanceId: null })
  if (check.state !== 'ok') return { input, kind: 'blocked', check }
  const manifest = check.manifest

  const sameInstance = mine.find(record => record.instanceId === manifest.instanceId)
  if (sameInstance) {
    const compared = await sameEntry(sameInstance.handle, input.selected, compareTimeoutMs)
    if (!compared.same) return { input, kind: 'duplicate-instance', manifest, record: sameInstance, comparable: compared.comparable, adoptable: true }
    // The same folder: if it is already the active one there is nothing to decide; if not, activating it changes the active folder
    if (sameInstance.active) return { input, kind: 'already-bound', record: sameInstance, manifest }
    return { input, kind: 'reactivates', record: sameInstance, active, manifest, adoptable: true }
  }
  if (active) return { input, kind: 'replaces-active', manifest, active, adoptable: true }
  return { input, kind: 'unknown-instance', manifest, adoptable: true }
}

// The decisions this module issued, and what each one was made from. Private: the object handed out says nothing `adoptBinding` listens to.
const snapshots = new WeakMap<object, { draft: BindingDecision; signature: string }>()

export async function decideBinding(input: DecideInput): Promise<BindingDecision> {
  // Our own copy of everything evaluated: later changes to the caller's objects cannot reach it
  const basis: DecisionBasis = { projectId: input.projectId, manifest: copyKind(input.manifest), selected: input.selected }
  const draft = await evaluate(
    basis,
    input.registered.map(copyRecord),
    input.compareTimeoutMs
  )
  // What is handed out is another copy, frozen; what is kept is `draft`, which nobody else holds
  const view = deepFreeze(copyDecision(draft))
  snapshots.set(view, { draft, signature: signature(draft) })
  return view
}

export type AdoptResult = { ok: true; record: BindingRecord; written: boolean } | { ok: false; code: 'not-confirmed' | 'not-adoptable' | 'stale-decision' | StoreErrorCode }

// Registers THE FOLDER THE DECISION WAS MADE FOR as the active binding of the project, after an explicit confirmation, if the decision still holds.
// `lastSeen` is kept only when it is the same physical folder (`reactivates`) and nothing about it changed since the person saw it; a copy
// (`duplicate-instance`), a new instance or a replacement start with `null`: nothing is known of a folder this browser has not seen.
export async function adoptBinding(store: BindingStore, decision: BindingDecision, options: { confirmed: boolean; now?: () => string; compareTimeoutMs?: number }): Promise<AdoptResult> {
  // Only a decision `decideBinding` issued, untouched: not a copy, not one made by hand. What it says is NOT read: the private snapshot is.
  const snapshot = typeof decision === 'object' && decision !== null ? snapshots.get(decision) : undefined
  if (!snapshot) return { ok: false, code: 'stale-decision' }
  const draft = snapshot.draft
  if (draft.kind === 'blocked') return { ok: false, code: 'not-adoptable' }
  if (draft.kind !== 'already-bound' && options.confirmed !== true) return { ok: false, code: 'not-confirmed' }

  // Evaluate the same snapshot again against the bindings as they are now, and compare everything that was shown
  const listed = await store.listByProject(draft.input.projectId)
  if (!listed.ok) return { ok: false, code: listed.code }
  // The same bounded comparison as when the person was shown the decision: a comparison that does not answer now either gives the same signature (`comparable: false`); one that answers
  // now when it did not before (or the opposite) changes the signature and the decision is refused as stale, never applied.
  const current = await evaluate(draft.input, listed.value.map(copyRecord), options.compareTimeoutMs)
  if (signature(current) !== snapshot.signature) return { ok: false, code: 'stale-decision' }

  // Already the active binding of this very folder: nothing to write; what is returned is the record as it is NOW
  if (current.kind === 'already-bound') return { ok: true, record: copyRecord(current.record), written: false }
  if (current.kind === 'blocked') return { ok: false, code: 'not-adoptable' }

  const manifest = current.manifest
  const clock = options.now ?? (() => new Date().toISOString())
  const sameFolder = current.kind === 'reactivates'
  const selected = current.input.selected
  const record: BindingRecord = {
    projectId: manifest.projectId,
    instanceId: manifest.instanceId,
    handle: selected,
    folderName: selected.name,
    boundAt: sameFolder ? current.record.boundAt : clock(),
    active: true,
    // The current value, which the signature has just shown to be the one the person saw
    lastSeen: sameFolder && current.record.lastSeen ? { ...current.record.lastSeen } : null,
  }
  const stored = await store.put(record)
  return stored.ok ? { ok: true, record, written: true } : { ok: false, code: stored.code }
}
