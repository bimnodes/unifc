// P1-04e-3 — `FolderBinding`: the controller that joins the pieces of P1-04a..e (adapter, recover, version store, binding store and policy,
// migration) into the flow of the plan P1-04e v0.2 (§6 reopening and permissions, §7 concurrency, §6.4 advanced-by-other). It is independent of React
// and it is NOT connected to the interface or to the current IFC save: nothing in the product imports it (a test checks it). It duplicates nothing:
// every decision comes from `decideBinding`, every diagnosis from `recover`, every migration from `migrate`, every save from the version store.
//
// WHAT IT GUARANTEES
//  - `queryPermission` never opens a dialog. `requestPermission` is the FIRST thing `reconnect` does, in the same turn as the user's gesture, with
//    no `await` before it. A denied permission is never asked again by itself. The permission is queried again before every operation that writes.
//  - Nothing is written until the folder passed the checks of §6.2 in their order: the handle answers; `unifc.json` exists and is readable; its
//    format is valid; it is this project's; it is this instance (or the person adopted it explicitly); `recover` in 'chain' mode is complete, verified
//    and has no repair blockers; and HEAD is compared with what this browser last saw. The 'head' mode only observes ('observing'): it never allows a write.
//  - Every operation carries a witness `(projectId, epoch)`. Changing project, resetting or starting an incompatible operation invalidates it: it starts
//    no new write and its result never reaches the screen. A selector that ends after a project change is discarded, and its folder is not even stored.
//    It does NOT undo, and does not deny, a write that already began: it reports what it knows, and the next verification settles the rest.
//  - One operation that changes things per project at a time (`busy`); across tabs of the same profile, the Web Locks `unifc:<instance>:head`
//    (saves, the version store) and `unifc:project:<project>:manifest` (migration) serialize them. Between different browsers, profiles or
//    computers there is NO exclusion, and nothing here says otherwise: other writers are detected, never kept apart.
//  - `denied` means the permission was refused BEFORE a write began. If a write may have begun and its result cannot be established, it is `unknown`.
//  - `advanced-by-other`: if HEAD moved by another writer (or this browser has never seen it), reading is allowed and the first save needs an explicit
//    confirmation tied to the exact commit observed. The save then compares HEAD again under the lock (`expectedHead`): if it moved, the confirmation is
//    void and nothing is written. `lastSeen` changes only after a verified `saved` or `unchanged`, never earlier, never after anything else.
//    A pending commit of another writer is never continued.

import { PROJECT_FOLDER, type DirHandle, type PickResult } from '../folderAccess.ts'
import { createBlobStore, DEFAULT_MAX_BLOB_BYTES } from '../storage/blobStore.ts'
import { validProjectId } from '../storage/commitFormat.ts'
import type { StorageAdapter } from '../storage/contract.ts'
import { createFsaAdapter } from '../storage/fsaAdapter.ts'
import { bestLocks, type LockProvider } from '../storage/locks.ts'
import { readOnly, type ReadOnlyStorage } from '../storage/readOnly.ts'
import { recover, type RecoverMode, type RecoverReport } from '../storage/recover.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { importPackageBytes } from '../storage/importPackage.ts'
import { policyOf } from '../experimental/partialPolicy.ts'
import { adoptBinding, decideBinding, sameEntry, type BindingDecision } from './bindingPolicy.ts'
import type { BindingRecord, BindingStore } from './bindingStore.ts'
import { newIdentity } from './identity.ts'
import { MANIFEST_MAX_BYTES, checkManifest, classifyManifest, encodeManifestV2, type ManifestKind } from './manifest.ts'
import { MANIFEST_PATH, migrate, planMigration, scanManifestBackups, type MigrationPlan, type MigrationRefusal } from './migration.ts'

export type Operation = 'open' | 'choose' | 'reconnect' | 'adopt' | 'plan-migration' | 'migrate' | 'verify' | 'save' | 'import'

export type Phase =
  // nothing is bound for this project
  | 'idle'
  // the project has no valid GlobalId: it cannot be bound (the usual save stays)
  | 'no-project'
  // this browser has no folder picker: nothing to offer
  | 'unsupported'
  // an operation of THIS project is running (it is never shown for another project)
  | 'working'
  // the permission was lost or must be asked again: a gesture ("reconnect") is needed
  | 'needs-permission'
  // the permission was refused
  | 'denied'
  // the folder is not there (moved, renamed, deleted, unmounted) or cannot be reached
  | 'unavailable'
  // the folder is this project's but this browser has not bound it (or it is another physical copy, or another instance): an explicit adoption is needed
  | 'needs-adoption'
  | 'needs-migration'
  | 'manifest-empty'
  | 'foreign-project'
  | 'foreign'
  | 'read-only'
  // HEAD was observed ('head' mode) and the chain is not verified yet: nothing can be written
  | 'observing'
  // incomplete diagnosis, fork, another project's data, a pending commit of another writer, a HEAD that is not official...
  | 'blocked'
  // HEAD moved by another writer or was never seen by this browser: readable; the first save needs a confirmation
  | 'advanced-by-other'
  | 'connected'
  | 'failed'

export interface HeadSummary {
  generation: number
  commitId: string
  clientId: string | null
  instanceId: string | null
}

// What a confirmation of `advanced-by-other` is tied to
export interface AdvanceNotice {
  reason: 'other-writer' | 'unseen' | 'diverged'
  head: HeadSummary
  // The writers of the commits after what this browser last saw
  writers: (string | null)[]
  confirmed: boolean
}

export interface FolderState {
  phase: Phase
  operation: Operation | null
  folderName: string | null
  instanceId: string | null
  // A code for the person (the decision kind in needs-adoption, the manifest problem, the failure...)
  reason: string | null
  blockers: string[]
  head: HeadSummary | null
  advance: AdvanceNotice | null
  // The whole chain was verified down to the origin
  chainVerified: boolean
  message: string | null
}

const IDLE: FolderState = { phase: 'idle', operation: null, folderName: null, instanceId: null, reason: null, blockers: [], head: null, advance: null, chainVerified: false, message: null }

// What an operation says about itself. `stale`: the witness was no longer valid when it ended, so the screen was not touched; `status` is still the truth.
export interface OpResult {
  ok: boolean
  status: string
  stale: boolean
  code: string | null
  message: string | null
  data: Record<string, unknown> | null
}

export interface FolderBindingOptions {
  store: BindingStore
  // The browser's folder dialog
  pickFolder: () => Promise<PickResult>
  canPick: () => boolean
  locks?: LockProvider
  // Over a folder handle: the storage adapter (tests and the harness wrap it)
  createAdapter?: (dir: DirHandle) => StorageAdapter
  appVersion?: string
  // Largest IFC kept in a folder (the blob store's limit)
  maxBytes?: number
  now?: () => string
  newInstanceId?: () => string
  // Tests: how long a comparison of two folder handles (`isSameEntry`) may take before the identity is declared not verifiable
  compareTimeoutMs?: number
}

export interface FolderBinding {
  getState: (projectId: string) => FolderState
  subscribe: (listener: () => void) => () => void
  // The project on screen changed: every operation of the old one is invalidated
  switchProject: (projectId: string | null) => void
  open: (projectId: string) => Promise<OpResult>
  choose: (projectId: string, options?: { deferReplacement?: boolean }) => Promise<OpResult>
  // MUST be called from the user's gesture: the permission is asked for before anything else
  reconnect: (projectId: string) => Promise<OpResult>
  confirmAdoption: (projectId: string, options: { confirmed: boolean }) => Promise<OpResult>
  previewMigration: (projectId: string) => Promise<OpResult & { plan: MigrationPlan | null; refusals: MigrationRefusal[] }>
  confirmMigration: (projectId: string, options: { confirmed: string }) => Promise<OpResult>
  confirmAdvance: (projectId: string, options: { confirmed: boolean }) => Promise<OpResult>
  diagnose: (projectId: string, options?: { mode?: RecoverMode }) => Promise<{ ok: boolean; status: string; report: RecoverReport | null }>
  save: (projectId: string, bytes: Uint8Array) => Promise<OpResult>
  // P1-06c.2: a READ-ONLY view of the storage of the folder this project is bound to, only while the folder is verified (`connected` or `advanced-by-other`): what exporting a
  // package and listing or opening versions read from. null in any other phase.
  storageFor: (projectId: string) => ReadOnlyStorage | null
  // P1-06c.2: puts a package of THIS project into the EMPTY folder this project was just bound to (`connected` with no version yet). Verified and applied in one call
  // (`importPackageBytes`), under the same locks and binding checks as a save; a recovery-partial package is refused before anything is written. The registry is NOT told that
  // this browser has seen the imported history: the folder then reads as `advanced-by-other` (`unseen`) and the first save needs the person's explicit confirmation.
  importPackage: (projectId: string, bytes: Uint8Array) => Promise<OpResult>
  // For the harness and the tests: what the controller holds
  inspect: (projectId: string) => { record: BindingRecord | null; plan: MigrationPlan | null; decision: BindingDecision | null; confirmation: AdvanceNotice | null }
}

interface Entry {
  // A new import destination with an existing binding: selection alone authorizes no disk writes.
  pendingImportRoot?: { root: DirHandle; active: Pick<BindingRecord, 'instanceId' | 'boundAt'> }
  state: FolderState
  record: BindingRecord | null
  // The `unifc/` folder in hand: the registered one, or the one just chosen
  dir: DirHandle | null
  decision: BindingDecision | null
  plan: MigrationPlan | null
  // The advance the person confirmed, tied to the exact commit
  confirmation: { commitId: string; generation: number; clientId: string | null; instanceId: string | null } | null
}

interface Token {
  projectId: string
  epoch: number
  operation: Operation
  controller: AbortController
}

const ok = (status: string, extra: Partial<OpResult> = {}): OpResult => ({ ok: true, status, stale: false, code: null, message: null, data: null, ...extra })
const no = (status: string, extra: Partial<OpResult> = {}): OpResult => ({ ok: false, status, stale: false, code: null, message: null, data: null, ...extra })

const errorName = (error: unknown): string => (error instanceof Error ? error.name : '')

// The registry says the binding this operation was working with is no longer the one in force
class BindingRevoked extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

// What the registry of THIS browser profile serializes between tabs: whoever changes which folder a project uses, and whoever records what was last seen in it.
// It is ordered AFTER the head lock of an instance (a save takes head, then this one; an adoption takes only this one), so the two cannot wait for each other.
// It reaches the tabs of one profile only: between profiles or computers there is no registry in common and no exclusion.
const bindingLockKey = (projectId: string) => `unifc:project:${projectId}:binding`

export function createFolderBinding(options: FolderBindingOptions): FolderBinding {
  const store = options.store
  const locks = options.locks ?? bestLocks()
  const createAdapter = options.createAdapter ?? ((dir: DirHandle) => createFsaAdapter(dir))
  const appVersion = options.appVersion ?? 'unifc-dev'
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BLOB_BYTES
  const now = options.now ?? (() => new Date().toISOString())
  const newInstanceId = options.newInstanceId ?? newIdentity
  const compareTimeoutMs = options.compareTimeoutMs

  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  // The witness: the epoch changes whenever the project on screen changes or the controller is reset
  let epoch = 0
  let current: string | null = null
  const busy = new Map<string, Token>()
  const inFlight = new Set<Token>()

  const entryOf = (projectId: string): Entry => {
    let entry = entries.get(projectId)
    if (!entry) {
      entry = { state: IDLE, record: null, dir: null, decision: null, plan: null, confirmation: null }
      entries.set(projectId, entry)
    }
    return entry
  }
  const notify = () => listeners.forEach(listener => listener())
  const alive = (token: Token) => token.epoch === epoch && current === token.projectId
  // The screen only changes if the witness is still valid
  function show(token: Token, entry: Entry, state: Partial<FolderState> & { phase: Phase }): boolean {
    if (!alive(token)) return false
    entry.state = { ...IDLE, folderName: entry.state.folderName, instanceId: entry.state.instanceId, ...state, operation: state.phase === 'working' ? (state.operation ?? token.operation) : null }
    notify()
    return true
  }
  const settle = (token: Token, result: OpResult): OpResult => ({ ...result, stale: !alive(token) })

  function switchProject(projectId: string | null) {
    if (current === projectId) return
    epoch++
    current = projectId
    // Everything running for the old project is invalidated: no new step starts and its `working` is not shown anywhere
    for (const token of inFlight) token.controller.abort()
    busy.clear()
    for (const entry of entries.values()) if (entry.state.phase === 'working') entry.state = { ...IDLE, folderName: entry.state.folderName, instanceId: entry.state.instanceId }
    notify()
  }
  const activate = (projectId: string) => {
    if (current !== projectId) switchProject(projectId)
  }

  // An operation that changes things: one per project at a time. Synchronous: nothing is awaited before the permission request of `reconnect`.
  function begin(projectId: string, operation: Operation): Token | null {
    activate(projectId)
    if (busy.has(projectId)) return null
    const token: Token = { projectId, epoch, operation, controller: new AbortController() }
    busy.set(projectId, token)
    inFlight.add(token)
    return token
  }
  function end(token: Token) {
    if (busy.get(token.projectId) === token) busy.delete(token.projectId)
    inFlight.delete(token)
  }

  // ---- Permission ------------------------------------------------------------------------------------------------------------------------

  // Never asks: `queryPermission` opens no dialog. A handle without the API (OPFS) is granted.
  async function queryWrite(dir: DirHandle): Promise<'granted' | 'prompt' | 'denied' | 'error'> {
    try {
      if (!dir.queryPermission) return 'granted'
      return await dir.queryPermission({ mode: 'readwrite' })
    } catch {
      return 'error'
    }
  }
  const permissionPhase = (permission: 'prompt' | 'denied' | 'error'): Phase => (permission === 'prompt' ? 'needs-permission' : permission === 'denied' ? 'denied' : 'unavailable')

  // ---- Reading what is in the folder (nothing here writes) ------------------------------------------------------------------------------------

  async function readManifest(adapter: StorageAdapter): Promise<{ ok: true; kind: ManifestKind } | { ok: false; code: 'unavailable' | 'denied' | 'io' }> {
    // The handle must answer before anything else is said about the folder
    const listed = await adapter.list('')
    if (!listed.ok) return { ok: false, code: listed.code === 'denied' ? 'denied' : listed.code === 'not-found' ? 'unavailable' : 'io' }
    const sized = await adapter.size(MANIFEST_PATH)
    if (!sized.ok) return sized.code === 'not-found' ? { ok: true, kind: { kind: 'absent' } } : { ok: false, code: sized.code === 'denied' ? 'denied' : 'io' }
    if (sized.value > MANIFEST_MAX_BYTES) return { ok: true, kind: classifyManifest(new Uint8Array(MANIFEST_MAX_BYTES + 1)) }
    const read = await adapter.read(MANIFEST_PATH, { maxBytes: MANIFEST_MAX_BYTES })
    if (!read.ok) return { ok: false, code: read.code === 'denied' ? 'denied' : 'io' }
    return { ok: true, kind: classifyManifest(read.value) }
  }

  // Anything in `unifc/` beyond an empty manifest (what an interrupted creation leaves) and the operating system's own litter is a sign of earlier use
  const IGNORABLE = new Set(['.DS_Store', 'desktop.ini', 'Thumbs.db'])
  async function signsOfUse(adapter: StorageAdapter): Promise<{ ok: true; names: string[] } | { ok: false }> {
    const listed = await adapter.list('')
    if (!listed.ok) return { ok: false }
    const names: string[] = []
    for (const entry of listed.value) {
      if (IGNORABLE.has(entry.name)) continue
      if (entry.name === MANIFEST_PATH && entry.kind === 'file') {
        // Only an EMPTY manifest is the leftover of an interrupted creation; one with content is a manifest (a format that is read elsewhere)
        const sized = await adapter.size(MANIFEST_PATH)
        if (sized.ok && sized.value === 0) continue
      }
      names.push(entry.name)
    }
    return { ok: true, names }
  }

  const headOf = (report: RecoverReport): HeadSummary | null => {
    if (report.head.state !== 'official' || report.head.commitId === null || report.head.generation === null) return null
    const version = report.versions.find(item => item.commitId === report.head.commitId)
    return { generation: report.head.generation, commitId: report.head.commitId, clientId: version?.clientId ?? null, instanceId: version?.instanceId ?? null }
  }

  // Did HEAD move by someone else since this browser last saw the folder? (§6.4)
  function assessAdvance(report: RecoverReport, record: BindingRecord, clientId: string | null): AdvanceNotice | null {
    const head = headOf(report)
    if (!head) return null
    const seen = record.lastSeen
    if (!seen) return { reason: 'unseen', head, writers: [], confirmed: false }
    if (head.commitId === seen.commitId) return null
    const byId = new Map(report.versions.map(version => [version.commitId, version]))
    const after: (string | null)[] = []
    let walk = byId.get(head.commitId)
    while (walk && walk.commitId !== seen.commitId) {
      after.push(walk.clientId)
      walk = walk.parent === null ? undefined : byId.get(walk.parent)
    }
    // What this browser last saw is not in the history of HEAD: the folder has diverged from it
    if (!walk) return { reason: 'diverged', head, writers: [...new Set(after)], confirmed: false }
    // Only this browser's own commits came after it (another tab): nothing to confirm
    if (clientId !== null && after.every(writer => writer === clientId)) return null
    return { reason: 'other-writer', head, writers: [...new Set(after)], confirmed: false }
  }

  // Is this binding still the one in force, and is its handle THIS folder? Anything that cannot be proven blocks (never "probably").
  async function bindingHolds(projectId: string, instanceId: string, dir: DirHandle): Promise<{ ok: true; record: BindingRecord } | { ok: false; code: string }> {
    const got = await store.get(projectId, instanceId)
    if (!got.ok) return { ok: false, code: `store-${got.code}` }
    const record = got.value
    if (!record) return { ok: false, code: 'binding-removed' }
    if (!record.active) return { ok: false, code: 'binding-replaced' }
    // Conservative: a handle that cannot be compared (unsupported, failed, or no answer in time) never authorizes anything
    const compared = await sameEntry(record.handle, dir as never, compareTimeoutMs)
    if (!compared.comparable) return { ok: false, code: 'handle-not-comparable' }
    if (!compared.same) return { ok: false, code: 'handle-replaced' }
    return { ok: true, record }
  }

  // What stops a write after a whole-chain diagnosis: incomplete, repair blockers, a HEAD that is not official, a pending commit of another writer
  function chainBlockers(report: RecoverReport, clientId: string | null): string[] {
    const blockers = [...report.repairBlockers]
    if (!report.complete && !blockers.includes('incomplete')) blockers.push('incomplete')
    // HEAD must be official (or none): a damaged or ambiguous HEAD is repaired by `repair`, not written over. The one exception is the interrupted first
    // save of THIS browser, which the same content finishes.
    if (report.head.state === 'unknown') {
      const own = report.head.reason === 'no-valid-head' && report.versions.length === 1 && report.versions[0].clientId !== null && report.versions[0].clientId === clientId
      if (!own) blockers.push(`head-${report.head.reason}`)
    }
    // A pending commit of ANOTHER writer is never continued (it may be in progress in another browser)
    for (const pending of report.head.pending) {
      const writer = report.versions.find(version => version.commitId === pending.id)?.clientId ?? null
      if (writer === null || writer !== clientId) {
        blockers.push('foreign-pending')
        break
      }
    }
    return blockers
  }

  // The checks of §6.2, in order, from the handle to HEAD. Returns the state it ends in; `connected` or `advanced-by-other` mean a save may follow.
  async function verify(token: Token, entry: Entry, dir: DirHandle, registered: BindingRecord, clientId: string | null, announce: boolean): Promise<{ state: FolderState; report: RecoverReport | null }> {
    const projectId = token.projectId
    // The registry is read FRESH, and the binding must still be the one in force for THIS folder: another tab of the profile may have replaced it, removed it or
    // pointed it at another physical copy since this record was loaded. A registry that cannot be read is not "the old record is fine": it blocks.
    const held = await bindingHolds(projectId, registered.instanceId, dir)
    // An operation that was invalidated while it waited (a permission query that answered late, a registry read) must not touch what a newer operation holds: `entry.record` and
    // `entry.decision` are shared by every operation of the project. Its answer is shown nowhere (`show` ignores it) and its caller reports it `stale`.
    if (!alive(token)) return { state: { ...IDLE, folderName: registered.folderName, instanceId: registered.instanceId }, report: null }
    if (!held.ok) return { state: { ...IDLE, folderName: registered.folderName, instanceId: registered.instanceId, phase: 'blocked', blockers: [held.code], reason: held.code }, report: null }
    const record = held.record
    entry.record = record
    const base = { folderName: record.folderName, instanceId: record.instanceId }
    const out = (state: Partial<FolderState> & { phase: Phase }, report: RecoverReport | null = null) => ({ state: { ...IDLE, ...base, ...state }, report })
    const adapter = createAdapter(dir)

    // 1-4: the handle answers, the manifest exists and is readable, its format is valid, it is this project's, 5: this instance
    const read = await readManifest(adapter)
    if (!read.ok) return out({ phase: read.code === 'unavailable' ? 'unavailable' : read.code === 'denied' ? 'denied' : 'unavailable', reason: read.code })
    const check = checkManifest(read.kind, { projectId, instanceId: record.instanceId })
    if (check.state === 'foreign-instance') {
      // The folder in hand says it is another instance of this project: it is adopted only if the person says so, and the decision is kept for that
      const listed = await store.listByProject(projectId)
      const decided = await decideBinding({ projectId, manifest: read.kind, registered: listed.ok ? listed.value : [], selected: dir as never, compareTimeoutMs })
      if (!alive(token)) return out({ phase: 'idle' })
      entry.decision = decided
    }
    if (check.state !== 'ok') {
      const phase: Phase =
        check.state === 'unmanaged' ? 'foreign' : check.state === 'foreign-instance' ? 'needs-adoption' : check.state
      return out({ phase, reason: check.state === 'read-only' ? check.reason : check.state === 'unmanaged' ? 'manifest-absent' : check.state })
    }
    if (!alive(token)) return out({ phase: 'idle' })

    // 6a: a quick observation of HEAD ('head' mode): shown, and never enough to write
    if (announce) {
      const quick = await recover(readOnly(adapter), { projectId, mode: 'head', signal: token.controller.signal })
      if (!quick.ok) return out({ phase: 'idle', reason: quick.code })
      show(token, entry, { ...IDLE, ...base, phase: 'observing', head: headOf(quick.report), message: 'HEAD observed; the chain is not verified yet' })
    }

    // 6b: the whole chain, complete, verified, without repair blockers
    const chain = await recover(readOnly(adapter), { projectId, mode: 'chain', signal: token.controller.signal })
    if (!chain.ok) return out({ phase: 'idle', reason: chain.code })
    const report = chain.report
    const blockers = chainBlockers(report, clientId)
    if (blockers.length > 0) return out({ phase: 'blocked', blockers, head: headOf(report), reason: blockers[0] }, report)

    // 7: HEAD against what this browser last saw
    const advance = assessAdvance(report, record, clientId)
    if (advance) {
      const confirmed = entry.confirmation !== null && entry.confirmation.commitId === advance.head.commitId
      return out({ phase: 'advanced-by-other', head: advance.head, advance: { ...advance, confirmed }, chainVerified: true, reason: advance.reason }, report)
    }
    return out({ phase: 'connected', head: headOf(report), chainVerified: true }, report)
  }

  // What must hold BEFORE a folder becomes the binding of the project, whoever asks (the person's confirmation, or the automatic adoption of an identity this very
  // operation generated), in this order: the manifest on disk is exactly what the decision was made from (same project, same instance); the permission; the whole
  // chain, complete and verified, with no repair blockers, no HEAD that is not official and no pending commit of another writer; the witness; the manifest once more.
  // It writes nothing. It says WHY it refuses, and whether the decision is now void.
  type Candidate = { ok: true } | { ok: false; status: string; code: string; message: string; phase?: Phase; blockers: string[]; stale: boolean; voidDecision: boolean }
  async function checkCandidate(token: Token, decision: BindingDecision, candidate: DirHandle, clientId: string | null): Promise<Candidate> {
    const adapter = createAdapter(candidate)
    const expected = JSON.stringify(decision.input.manifest)
    const sameManifest = async (): Promise<'same' | 'changed' | 'unreadable'> => {
      const read = await readManifest(adapter)
      if (!read.ok) return 'unreadable'
      return JSON.stringify(read.kind) === expected ? 'same' : 'changed'
    }
    const stale = (message = 'the project changed: nothing was adopted'): Candidate => ({ ok: false, status: 'stale', code: 'stale', message, blockers: [], stale: true, voidDecision: false })
    const first = await sameManifest()
    if (!alive(token)) return stale()
    if (first !== 'same') {
      const changed = first === 'changed'
      return { ok: false, status: changed ? 'stale-decision' : 'unavailable', code: changed ? 'manifest-changed' : 'manifest-unreadable', message: changed ? 'the manifest changed since it was chosen: nothing was adopted' : 'the manifest could not be read: nothing was adopted', phase: changed ? 'failed' : 'unavailable', blockers: [], stale: false, voidDecision: changed }
    }
    const permission = await queryWrite(candidate)
    if (!alive(token)) return stale()
    if (permission !== 'granted') return { ok: false, status: permission === 'denied' ? 'denied' : 'needs-permission', code: permission, message: 'the permission is not granted: nothing was adopted', phase: permissionPhase(permission), blockers: [], stale: false, voidDecision: false }
    const chain = await recover(readOnly(adapter), { projectId: token.projectId, mode: 'chain', signal: token.controller.signal })
    if (!alive(token)) return stale('the project changed during the diagnosis: nothing was adopted')
    if (!chain.ok) return { ok: false, status: 'blocked', code: chain.code, message: 'the folder could not be diagnosed: nothing was adopted', phase: 'blocked', blockers: [chain.code], stale: false, voidDecision: false }
    const blockers = chainBlockers(chain.report, clientId)
    if (blockers.length > 0) return { ok: false, status: 'blocked', code: blockers[0], message: `the folder cannot be adopted (${blockers.join(', ')}): nothing was adopted`, phase: 'blocked', blockers, stale: false, voidDecision: true }
    if ((await sameManifest()) !== 'same') return { ok: false, status: 'stale-decision', code: 'manifest-changed', message: 'the manifest changed during the checks: nothing was adopted', phase: 'failed', blockers: [], stale: false, voidDecision: true }
    if (!alive(token)) return stale()
    return { ok: true }
  }

  // Looks at a folder in hand (just chosen, just migrated, or registered) and decides what it is: a binding, an adoption, a migration, a refusal
  // `created`: the instance id of the manifest THIS operation wrote (a fresh identity of `choose`, or the one a migration planned); null when the manifest was not written
  // by this operation. Having created the `unifc/` DIRECTORY proves nothing about the manifest and is never passed here.
  async function evaluate(token: Token, entry: Entry, dir: DirHandle, created: string | null, clientId: string | null): Promise<void> {
    const projectId = token.projectId
    const adapter = createAdapter(dir)
    const read = await readManifest(adapter)
    if (!read.ok) {
      show(token, entry, { phase: read.code === 'denied' ? 'denied' : 'unavailable', reason: read.code, folderName: dir.name })
      return
    }
    const listed = await store.listByProject(projectId)
    const registered = listed.ok ? listed.value : []
    const decision = await decideBinding({ projectId, manifest: read.kind, registered, selected: dir as never, compareTimeoutMs })
    if (!alive(token)) return
    entry.decision = decision
    entry.dir = dir
    const folderName = dir.name

    if (decision.kind === 'blocked') {
      const check = decision.check
      const phase: Phase = check.state === 'unmanaged' ? 'foreign' : check.state === 'foreign-instance' ? 'needs-adoption' : check.state
      show(token, entry, { phase, folderName, reason: check.state === 'read-only' ? check.reason : check.state === 'unmanaged' ? 'manifest-absent' : check.state })
      return
    }
    if (decision.kind === 'already-bound') {
      entry.record = decision.record
      const verified = await verify(token, entry, dir, decision.record, clientId, true)
      show(token, entry, verified.state)
      return
    }
    // A manifest this very operation wrote (with an identity it generated or planned itself), and no other binding to replace: the person's choice of the folder is
    // the confirmation. Even so, nothing is bound before the folder is verified exactly as for any adoption, and the witness is checked again INSIDE the registry lock.
    if (created !== null && decision.kind === 'unknown-instance' && decision.manifest.instanceId === created) {
      const candidate = await checkCandidate(token, decision, dir, clientId)
      if (!candidate.ok) {
        if (candidate.stale || !alive(token)) return
        entry.decision = null
        show(token, entry, { phase: candidate.phase ?? 'failed', reason: candidate.code, blockers: candidate.blockers, folderName, message: candidate.message })
        return
      }
      const adopted = await locks.run(bindingLockKey(projectId), () => (alive(token) ? adoptBinding(store, decision, { confirmed: true, now, compareTimeoutMs }) : Promise.resolve(null)))
      if (adopted === null) return
      if (!adopted.ok) {
        show(token, entry, { phase: 'failed', folderName, reason: adopted.code })
        return
      }
      entry.record = adopted.record
      entry.decision = null
      const verified = await verify(token, entry, dir, adopted.record, clientId, true)
      show(token, entry, verified.state)
      return
    }
    // Everything else needs the person to say yes: another physical copy, another instance, a folder this browser does not know, a replacement
    // «identity-not-verifiable»: the folder could not be compared with the registered one (the browser did not answer): the person decides, nothing is inherited
    show(token, entry, { phase: 'needs-adoption', folderName, instanceId: decision.manifest.instanceId, reason: decision.kind === 'duplicate-instance' && !decision.comparable ? 'identity-not-verifiable' : decision.kind })
  }

  const clientIdOf = async (): Promise<string | null> => {
    const id = await store.getClientId()
    return id.ok ? id.value : null
  }

  // ---- open: after a reload or a restart -----------------------------------------------------------------------------------------------------

  async function open(projectId: string): Promise<OpResult> {
    activate(projectId)
    const entry = entryOf(projectId)
    if (!validProjectId(projectId)) {
      entry.state = { ...IDLE, phase: 'no-project' }
      notify()
      return no('no-project', { code: 'no-global-id', message: 'the project has no valid GlobalId: it cannot be bound' })
    }
    const token = begin(projectId, 'open')
    if (!token) return no('busy')
    try {
      show(token, entry, { phase: 'working', operation: 'open' })
      const listed = await store.listByProject(projectId)
      // Invalidated while the registry was read (the person moved on, or chose and bound another folder): `entry.record` and `entry.dir` now belong to the newer operation
      if (!alive(token)) return settle(token, no('stale'))
      if (!listed.ok) {
        show(token, entry, { phase: 'failed', reason: `store-${listed.code}` })
        return settle(token, no('store-unavailable', { code: listed.code }))
      }
      const active = listed.value.find(record => record.active) ?? null
      entry.pendingImportRoot = undefined
      if (!active) {
        entry.record = null
        entry.dir = null
        show(token, entry, options.canPick() ? { phase: 'idle' } : { phase: 'unsupported' })
        return settle(token, ok('unbound'))
      }
      entry.record = active
      entry.dir = active.handle as unknown as DirHandle
      const dir = entry.dir
      const folder = { folderName: active.folderName, instanceId: active.instanceId }

      // The permission is only QUERIED: a dialog needs a gesture, and the screen says "reconnect"
      const permission = await queryWrite(dir)
      if (!alive(token)) return settle(token, no('stale'))
      if (permission !== 'granted') {
        show(token, entry, { phase: permissionPhase(permission), ...folder, reason: permission })
        return settle(token, ok(permission === 'prompt' ? 'needs-permission' : permission === 'denied' ? 'denied' : 'unavailable'))
      }
      const clientId = await clientIdOf()
      const verified = await verify(token, entry, dir, active, clientId, true)
      show(token, entry, verified.state)
      return settle(token, ok(verified.state.phase, { data: { phase: verified.state.phase } }))
    } finally {
      end(token)
    }
  }

  // ---- choose: the folder dialog and the preparation of `unifc/` ----------------------------------------------------------------------------

  async function choose(projectId: string, opts: { deferReplacement?: boolean } = {}): Promise<OpResult> {
    activate(projectId)
    const entry = entryOf(projectId)
    if (!validProjectId(projectId)) {
      entry.state = { ...IDLE, phase: 'no-project' }
      notify()
      return no('no-project', { code: 'no-global-id', message: 'the project has no valid GlobalId: it cannot be bound' })
    }
    if (!options.canPick()) {
      entry.state = { ...IDLE, phase: 'unsupported' }
      notify()
      return no('unsupported', { code: 'no-picker', message: 'this browser cannot choose folders; the usual save stays' })
    }
    const token = begin(projectId, 'choose')
    if (!token) return no('busy')
    const before = entry.state
    try {
      show(token, entry, { phase: 'working', operation: 'choose', folderName: before.folderName, instanceId: before.instanceId })
      // The dialog cannot be cancelled: if the project changed while it was open, whatever it returns is discarded, and not even stored
      const picked = await options.pickFolder()
      if (!alive(token)) return settle(token, no('stale', { message: 'the project changed while the dialog was open: the folder was discarded' }))
      if (!picked.ok) {
        // Closing the dialog changes nothing
        if (picked.code === 'cancelled') {
          show(token, entry, { ...before, phase: before.phase === 'working' ? 'idle' : before.phase })
          return settle(token, no('cancelled'))
        }
        show(token, entry, { phase: picked.code === 'denied' ? 'denied' : 'failed', reason: picked.code })
        return settle(token, no(picked.code === 'denied' ? 'denied' : 'failed', { code: picked.code }))
      }

      entry.pendingImportRoot = undefined
      return await prepareChosenFolder(token, entry, picked.root, opts.deferReplacement === true)
    } finally {
      end(token)
    }
  }

  async function deferImportPreparation(token: Token, entry: Entry, root: DirHandle): Promise<OpResult> {
    const listed = await store.listByProject(token.projectId)
    if (!alive(token)) return settle(token, no('stale'))
    if (!listed.ok) {
      show(token, entry, { phase: 'failed', reason: 'store-unavailable', folderName: root.name })
      return settle(token, no('store-unavailable'))
    }
    const active = listed.value.find(record => record.active)
    if (!active) return prepareChosenFolder(token, entry, root, false)
    entry.pendingImportRoot = { root, active }
    entry.decision = null
    show(token, entry, { phase: 'needs-adoption', reason: 'import-destination', folderName: root.name })
    return settle(token, ok('needs-adoption'))
  }

  async function prepareChosenFolder(token: Token, entry: Entry, root: DirHandle, deferReplacement: boolean, requireFresh = false): Promise<OpResult> {
    const projectId = token.projectId
    // The permission is queried again before the first write
    const permission = await queryWrite(root)
    if (!alive(token)) return settle(token, no('stale'))
    if (permission !== 'granted') {
      show(token, entry, { phase: permissionPhase(permission), reason: permission, folderName: root.name })
      return settle(token, no(permission === 'denied' ? 'denied' : 'needs-permission'))
    }

    // `unifc/` inside the chosen folder: the first thing that can be written
    let dir: DirHandle
    let createdFolder = false
    try {
      try {
        dir = await root.getDirectoryHandle(PROJECT_FOLDER)
      } catch (error) {
        if (errorName(error) === 'TypeMismatchError') throw error
        if (errorName(error) !== 'NotFoundError') throw error
        if (!alive(token)) return settle(token, no('stale', { message: 'the project changed before anything was created' }))
        if (deferReplacement) return await deferImportPreparation(token, entry, root)
        dir = await root.getDirectoryHandle(PROJECT_FOLDER, { create: true })
        createdFolder = true
      }
    } catch (error) {
      const name = errorName(error)
      const phase: Phase = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed'
      show(token, entry, { phase, reason: name === 'TypeMismatchError' ? 'name-taken' : name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'write-failed', folderName: root.name })
      return settle(token, no(phase === 'denied' ? 'denied' : 'failed', { code: name }))
    }

    const adapter = createAdapter(dir)
    const read = await readManifest(adapter)
    if (!alive(token)) return settle(token, no('stale'))
    if (!read.ok) {
      show(token, entry, { phase: read.code === 'denied' ? 'denied' : 'unavailable', reason: read.code, folderName: dir.name })
      return settle(token, no(read.code === 'denied' ? 'denied' : 'unavailable'))
    }

    // A manifest-less (or empty, with no backups anywhere) `unifc/` is NOT proof of a new folder: HEAD, commits, blobs or backups beside it say it was used
    // (a lost or emptied manifest, an interrupted creation, a copy that lost it). A new identity is written ONLY over a folder with no sign of earlier use;
    // otherwise nothing is written, and the person is told why.
    if (requireFresh && read.kind.kind !== 'absent' && read.kind.kind !== 'empty') {
      show(token, entry, { phase: 'failed', reason: 'stale-decision', folderName: root.name })
      return settle(token, no('stale-decision'))
    }
    let createdIdentity: string | null = null
    if (read.kind.kind === 'absent' || read.kind.kind === 'empty') {
      const backups = read.kind.kind === 'empty' ? await scanManifestBackups(readOnly(adapter)) : null
      const restorable = backups !== null && (backups.candidates.length > 0 || backups.verdict !== 'none')
      if (!restorable) {
        const used = await signsOfUse(adapter)
        if (!alive(token)) return settle(token, no('stale'))
        if (!used.ok || used.names.length > 0) {
          const reason = used.ok ? 'existing-storage' : 'storage-unverified'
          show(token, entry, { phase: 'blocked', reason, blockers: [reason], folderName: dir.name, message: used.ok ? `unifc/ has data (${used.names.slice(0, 5).join(', ')}) but no usable manifest: no identity was created` : 'unifc/ could not be inspected: no identity was created' })
          return settle(token, no('blocked', { code: reason, message: 'the folder has signs of earlier use and no verifiable manifest: nothing was written', data: { entries: used.ok ? used.names : [] } }))
        }
        if (!alive(token)) return settle(token, no('stale', { message: 'the project changed before the manifest was written' }))
        if (deferReplacement) return await deferImportPreparation(token, entry, root)
        const generated = newInstanceId()
        const bytes = encodeManifestV2({ createdAt: now(), instanceId: generated, projectId })
        const written = read.kind.kind === 'absent' ? await adapter.createIfAbsent(MANIFEST_PATH, bytes) : await adapter.writeAtomic(MANIFEST_PATH, bytes)
        // Whatever the write reported, the read decides
        const back = await adapter.read(MANIFEST_PATH, { maxBytes: MANIFEST_MAX_BYTES })
        if (!back.ok || back.value.length !== bytes.length || back.value.some((byte, index) => byte !== bytes[index])) {
          show(token, entry, { phase: 'failed', reason: 'manifest-unverified', folderName: dir.name })
          return settle(token, no(written.ok ? 'not-created' : 'unknown', { code: written.ok ? null : written.code, message: 'the manifest could not be verified after writing it' }))
        }
        createdIdentity = generated
      }
    }

    if (requireFresh && createdIdentity === null) {
      show(token, entry, { phase: 'failed', reason: 'stale-decision', folderName: root.name })
      return settle(token, no('stale-decision'))
    }
    const clientId = await clientIdOf()
    if (!alive(token)) return settle(token, no('stale'))
    await evaluate(token, entry, dir, requireFresh ? null : createdIdentity, clientId)
    return settle(token, ok(entry.state.phase, { data: { phase: entry.state.phase, createdNow: createdIdentity !== null, createdFolder } }))
  }

  // ---- reconnect: the permission, asked for in the user's gesture ---------------------------------------------------------------------------------

  function reconnect(projectId: string): Promise<OpResult> {
    const entry = entries.get(projectId)
    const dir = entry?.dir ?? null
    if (!entry || !dir || typeof dir.requestPermission !== 'function') return Promise.resolve(no('not-loaded', { message: 'open the project first: there is no folder in hand to ask permission for' }))
    const token = begin(projectId, 'reconnect')
    if (!token) return Promise.resolve(no('busy'))
    // THE FIRST THING: ask, in this very turn, inside the gesture. Nothing is awaited before it.
    let asking: Promise<'granted' | 'prompt' | 'denied'>
    try {
      asking = dir.requestPermission({ mode: 'readwrite' })
    } catch {
      asking = Promise.reject(new Error('request failed'))
    }
    return (async (): Promise<OpResult> => {
      try {
        let answer: 'granted' | 'prompt' | 'denied' | 'error'
        try {
          answer = await asking
        } catch {
          answer = 'error'
        }
        if (answer !== 'granted') {
          // A refusal is final until the person asks again with another gesture: nothing is retried here
          show(token, entry, { phase: permissionPhase(answer), reason: answer, folderName: entry.state.folderName, instanceId: entry.state.instanceId })
          return settle(token, no(answer === 'denied' ? 'denied' : answer === 'prompt' ? 'needs-permission' : 'unavailable'))
        }
        const record = entry.record
        if (!record) {
          // A folder just chosen (not registered yet): evaluate it again with the permission it has now
          show(token, entry, { phase: 'working', operation: 'reconnect' })
          await evaluate(token, entry, dir, null, await clientIdOf())
          return settle(token, ok(entry.state.phase))
        }
        show(token, entry, { phase: 'working', operation: 'reconnect', folderName: record.folderName, instanceId: record.instanceId })
        const verified = await verify(token, entry, dir, record, await clientIdOf(), true)
        show(token, entry, verified.state)
        return settle(token, ok(verified.state.phase))
      } finally {
        end(token)
      }
    })()
  }

  // ---- adoption ---------------------------------------------------------------------------------------------------------------------------------

  // Nothing of the registry changes until the CANDIDATE folder has been checked, in this order: the person confirmed; the manifest on disk is still the one the
  // decision was made from (project and instance included); permission; the whole chain, complete and verified, with no repair blockers and no pending commit of
  // another writer; the witness is still valid; and only then, under the registry lock, the decision is evaluated again against the registry (`adoptBinding`)
  // and the binding changes. Whatever fails leaves the previous binding exactly as it was.
  async function confirmAdoption(projectId: string, opts: { confirmed: boolean }): Promise<OpResult> {
    if (busy.has(projectId)) return no('busy')
    const entry = entryOf(projectId)
    const pending = entry.pendingImportRoot
    if ((!entry.decision && !pending) || entry.state.phase !== 'needs-adoption') return no('nothing-to-adopt')
    if (opts.confirmed !== true) return no('not-confirmed', { code: 'not-confirmed' })
    const token = begin(projectId, 'adopt')
    if (!token) return no('busy')
    try {
      const matchesPendingBinding = async () => {
        if (!pending) return true
        const listed = await store.listByProject(projectId)
        const active = listed.ok ? listed.value.find(record => record.active) : undefined
        return active?.instanceId === pending.active.instanceId && active.boundAt === pending.active.boundAt
      }
      if (pending) {
        entry.pendingImportRoot = undefined
        if (!(await matchesPendingBinding()) || !alive(token)) {
          show(token, entry, { phase: 'failed', reason: 'stale-decision', folderName: pending.root.name })
          return settle(token, no('stale-decision'))
        }
        const prepared = await prepareChosenFolder(token, entry, pending.root, false, true)
        if (!prepared.ok || prepared.stale || prepared.status !== 'needs-adoption') return prepared
      }
      const decision = entry.decision
      if (!decision) return settle(token, no('nothing-to-adopt'))
      const candidate = decision.input.selected as unknown as DirHandle
      const folderName = candidate.name
      const refuse = (status: string, code: string, message: string, phase?: Phase, blockers: string[] = []): OpResult => {
        if (phase) {
          // The candidate is not bound: the controller keeps holding the folder of the binding that is still in force
          if (entry.record) entry.dir = entry.record.handle as unknown as DirHandle
          show(token, entry, { phase, reason: code, blockers, folderName, message })
        }
        return settle(token, no(status, { code, message }))
      }
      const clientId = await clientIdOf()
      // 1-4. The same checks as the automatic adoption, in the same order (`checkCandidate`): manifest, permission, whole chain, witness, manifest again
      const checked = await checkCandidate(token, decision, candidate, clientId)
      if (!checked.ok) {
        if (checked.stale) return settle(token, no('stale', { message: checked.message }))
        if (checked.voidDecision) entry.decision = null
        // A refused permission leaves the confirmation open (it can be repeated once the permission is there)
        const reshow = checked.code === 'prompt' || checked.code === 'denied' || checked.code === 'error' ? undefined : checked.phase
        return refuse(checked.status, checked.code, checked.message, reshow, checked.blockers)
      }
      // 5. Only now the binding changes, under the registry lock, if the decision still holds.
      const adopted = await locks.run(bindingLockKey(projectId), async () => {
        if (!(await matchesPendingBinding())) return { ok: false as const, code: 'stale-decision' as const }
        return alive(token) ? adoptBinding(store, decision, { confirmed: true, now, compareTimeoutMs }) : null
      })
      if (adopted === null) return settle(token, no('stale', { message: 'the project changed: nothing was adopted' }))
      if (!adopted.ok) {
        // Obsolete: the registry moved on; start again from `choose` or `open`.
        if (adopted.code === 'stale-decision') {
          entry.decision = null
          show(token, entry, { phase: 'failed', reason: 'stale-decision', folderName: entry.state.folderName })
        }
        return settle(token, no(adopted.code === 'stale-decision' ? 'stale-decision' : 'failed', { code: adopted.code }))
      }
      entry.record = adopted.record
      entry.decision = null
      entry.confirmation = null
      entry.dir = candidate
      const verified = await verify(token, entry, candidate, adopted.record, clientId, true)
      show(token, entry, verified.state)
      return settle(token, ok('adopted', { data: { phase: verified.state.phase } }))
    } finally {
      end(token)
    }
  }

  // ---- migration --------------------------------------------------------------------------------------------------------------------------------

  async function previewMigration(projectId: string): Promise<OpResult & { plan: MigrationPlan | null; refusals: MigrationRefusal[] }> {
    if (busy.has(projectId)) return { ...no('busy'), plan: null, refusals: [] }
    const entry = entryOf(projectId)
    const withPlan = (result: OpResult, plan: MigrationPlan | null = null, refusals: MigrationRefusal[] = []) => ({ ...result, plan, refusals })
    const dir = entry.dir
    if (!dir || (entry.state.phase !== 'needs-migration' && entry.state.phase !== 'manifest-empty')) return withPlan(no('not-applicable', { message: 'there is no format 1 or empty manifest to migrate here' }))
    const token = begin(projectId, 'plan-migration')
    if (!token) return withPlan(no('busy'))
    const before = entry.state
    try {
      show(token, entry, { phase: 'working', operation: 'plan-migration', folderName: before.folderName, instanceId: before.instanceId })
      // Reading only: no write, and no write permission is needed to plan
      const adapter = createAdapter(dir)
      const manifest = await adapter.read(MANIFEST_PATH, { maxBytes: MANIFEST_MAX_BYTES })
      const recovered = await recover(readOnly(adapter), { projectId, mode: 'chain', signal: token.controller.signal })
      const backups = await scanManifestBackups(readOnly(adapter))
      if (!alive(token)) return withPlan(settle(token, no('stale')))
      if (!manifest.ok || !recovered.ok) {
        show(token, entry, before)
        return withPlan(settle(token, no('unreadable', { code: manifest.ok ? (recovered.ok ? null : recovered.code) : manifest.code })))
      }
      const planned = await planMigration({ projectId, manifest: manifest.value, report: recovered.report, backups }, { newInstanceId })
      if (!planned.ok) {
        entry.plan = null
        show(token, entry, before)
        return withPlan(settle(token, no('refused', { message: planned.refusals.map(item => item.code).join(', ') })), null, planned.refusals)
      }
      entry.plan = planned.plan
      show(token, entry, { ...before, phase: before.phase, reason: 'plan-ready' })
      return withPlan(settle(token, ok('planned', { data: { migrationId: planned.plan.migrationId } })), planned.plan)
    } finally {
      end(token)
    }
  }

  async function confirmMigration(projectId: string, opts: { confirmed: string }): Promise<OpResult> {
    if (busy.has(projectId)) return no('busy')
    const entry = entryOf(projectId)
    const plan = entry.plan
    const dir = entry.dir
    if (!plan || !dir) return no('no-plan', { message: 'plan the migration first' })
    const token = begin(projectId, 'migrate')
    if (!token) return no('busy')
    const before = entry.state
    try {
      show(token, entry, { phase: 'working', operation: 'migrate', folderName: before.folderName, instanceId: before.instanceId })
      // The permission is queried again BEFORE anything is written: refused here means nothing began
      const permission = await queryWrite(dir)
      if (!alive(token)) return settle(token, no('stale'))
      if (permission !== 'granted') {
        show(token, entry, { phase: permissionPhase(permission), reason: permission, folderName: before.folderName })
        return settle(token, no(permission === 'denied' ? 'denied' : 'needs-permission', { code: permission }))
      }
      const result = await migrate(createAdapter(dir), plan, { confirmed: opts.confirmed, locks, lockKey: `unifc:project:${projectId}`, signal: token.controller.signal })
      const clientId = await clientIdOf()
      if (result.ok) {
        entry.plan = null
        // The migrated folder: bound with the migration's own confirmation if no other binding is in the way, otherwise it asks
        await evaluate(token, entry, dir, result.instanceId, clientId)
        return settle(token, ok(result.status, { data: { migrationId: result.migrationId, instanceId: result.instanceId, phase: entry.state.phase } }))
      }
      // A write may have begun in `unknown`, `conflict`, `not-migrated`: say what is known and look at the folder again instead of guessing
      const wrote = result.status === 'unknown' || result.status === 'conflict' || result.status === 'not-migrated' || result.status === 'backup-failed'
      if (wrote || result.status === 'stale-plan') entry.plan = null
      if (alive(token)) {
        const permissionNow = await queryWrite(dir)
        if (permissionNow !== 'granted') show(token, entry, { phase: permissionPhase(permissionNow), reason: permissionNow, folderName: before.folderName })
        else await evaluate(token, entry, dir, null, clientId)
      }
      return settle(token, no(result.status, { code: result.code, message: result.message, data: { refusals: result.refusals, resultJournal: result.resultJournal } }))
    } finally {
      end(token)
    }
  }

  // ---- advanced-by-other ---------------------------------------------------------------------------------------------------------------------

  async function confirmAdvance(projectId: string, opts: { confirmed: boolean }): Promise<OpResult> {
    activate(projectId)
    const entry = entryOf(projectId)
    const advance = entry.state.advance
    if (entry.state.phase !== 'advanced-by-other' || !advance) return no('nothing-to-confirm')
    if (opts.confirmed !== true) return no('not-confirmed')
    // Tied to the exact commit that was observed, with its generation, writer and instance
    entry.confirmation = { commitId: advance.head.commitId, generation: advance.head.generation, clientId: advance.head.clientId, instanceId: advance.head.instanceId }
    entry.state = { ...entry.state, advance: { ...advance, confirmed: true } }
    notify()
    return ok('confirmed', { data: { commitId: advance.head.commitId } })
  }

  // ---- diagnose (read-only) ----------------------------------------------------------------------------------------------------------------

  async function diagnose(projectId: string, opts: { mode?: RecoverMode } = {}) {
    const dir = entries.get(projectId)?.dir
    if (!dir) return { ok: false, status: 'no-folder', report: null }
    const recovered = await recover(readOnly(createAdapter(dir)), { projectId, mode: opts.mode ?? 'chain' })
    return recovered.ok ? { ok: true, status: 'diagnosed', report: recovered.report } : { ok: false, status: recovered.code, report: null }
  }

  // ---- save -------------------------------------------------------------------------------------------------------------------------------------

  async function save(projectId: string, bytes: Uint8Array): Promise<OpResult> {
    // One operation that changes things per project at a time: asked first, before anything is said about the state
    if (busy.has(projectId)) return no('busy')
    const entry = entryOf(projectId)
    const record = entry.record
    const dir = entry.dir
    // Only a folder that was verified (the chain, in full) can be written; the 'head' observation, a block or a missing permission cannot
    const phase = entry.state.phase
    if (!record || !dir || (phase !== 'connected' && phase !== 'advanced-by-other')) return no('not-ready', { code: phase, message: `nothing is written while the folder is "${phase}"` })
    if (phase === 'advanced-by-other' && entry.confirmation === null) return no('needs-confirmation', { message: 'HEAD moved by another writer: an explicit confirmation is needed before the first save' })
    if (bytes.length > maxBytes) return no('too-large', { message: `${bytes.length} bytes is over the limit of ${maxBytes}: the usual save stays` })
    const token = begin(projectId, 'save')
    if (!token) return no('busy')
    try {
      show(token, entry, { phase: 'working', operation: 'save', folderName: record.folderName, instanceId: record.instanceId })

      // 1. The permission, queried again: refused here means nothing began
      const permission = await queryWrite(dir)
      if (!alive(token)) return settle(token, no('stale'))
      if (permission !== 'granted') {
        show(token, entry, { phase: permissionPhase(permission), reason: permission, folderName: record.folderName, instanceId: record.instanceId })
        return settle(token, no(permission === 'denied' ? 'denied' : 'needs-permission', { code: permission, message: 'the permission was refused before anything was written' }))
      }

      // 2. Everything verified again, now, from the handle to the chain (not 'head' mode)
      const clientId = await clientIdOf()
      if (clientId === null) {
        show(token, entry, { phase: 'failed', reason: 'no-client-id' })
        return settle(token, no('failed', { code: 'no-client-id' }))
      }
      const verified = await verify(token, entry, dir, record, clientId, false)
      if (!alive(token)) return settle(token, no('stale', { message: 'the project changed during verification: nothing was written' }))
      // The binding verification just used (fresh from the registry, and proven to be this folder's): the write is only allowed while it is still the one in force
      const verifiedRecord = entry.record ?? record
      const phaseNow = verified.state.phase
      if (phaseNow !== 'connected' && phaseNow !== 'advanced-by-other') {
        show(token, entry, verified.state)
        return settle(token, no('blocked', { code: verified.state.reason, message: `the folder is "${phaseNow}": nothing was written`, data: { blockers: verified.state.blockers } }))
      }

      // 3. HEAD moved by another writer: the confirmation must be for THIS head
      const head = verified.state.head
      if (phaseNow === 'advanced-by-other') {
        const confirmation = entry.confirmation
        if (!confirmation || !head || confirmation.commitId !== head.commitId) {
          entry.confirmation = null
          show(token, entry, verified.state)
          return settle(token, no('needs-confirmation', { message: 'HEAD is not the version that was confirmed: the confirmation is void and nothing was written' }))
        }
      }

      // 4. The save. `expectedHead` makes the version store compare HEAD again, under its own lock, and stop if it moved.
      if (!alive(token)) return settle(token, no('stale', { message: 'the project changed: nothing was written' }))
      // Inside the head lock, and holding the registry lock for the whole write, the binding is checked ONE MORE TIME: if another tab of this profile replaced it
      // (another instance, or another physical copy of this one) or removed it, nothing is written. The adoption takes the same registry lock, so it waits for the write.
      const headKey = `unifc:${record.instanceId}:head`
      const guarded: LockProvider = {
        kind: locks.kind,
        run: <T>(key: string, work: () => Promise<T>): Promise<T> =>
          key !== headKey
            ? locks.run(key, work)
            : locks.run(key, () =>
                locks.run(bindingLockKey(projectId), async () => {
                  const held = await bindingHolds(projectId, record.instanceId, dir)
                  if (!held.ok) throw new BindingRevoked(held.code)
                  if (held.record.boundAt !== verifiedRecord.boundAt) throw new BindingRevoked('binding-replaced')
                  return work()
                })
              ),
      }
      const versions = createVersionStore(createAdapter(dir), {
        blobs: createBlobStore(createAdapter(dir), { locks, lockKey: `unifc:${record.instanceId}:blobs`, maxBytes }),
        locks: guarded,
        lockKey: `unifc:${record.instanceId}`,
        appVersion,
        identity: { instanceId: record.instanceId, clientId },
      })
      let saved: Awaited<ReturnType<typeof versions.save>>
      try {
        saved = await versions.save({ projectId, bytes, expectedHead: head ? head.commitId : null, signal: token.controller.signal })
      } catch (error) {
        if (!(error instanceof BindingRevoked)) throw error
        entry.confirmation = null
        show(token, entry, { phase: 'blocked', reason: error.code, blockers: [error.code], folderName: record.folderName, instanceId: record.instanceId, message: 'the binding of this folder is no longer the one in force: nothing was written' })
        return settle(token, no('blocked', { code: error.code, message: 'the binding changed before the write: nothing was written', data: { blockers: [error.code] } }))
      }

      // 5. What the version store says is believed exactly as far as it goes
      if (saved.ok) {
        // `saved` and `unchanged` are verified (HEAD, commit and blob read back): ONLY now does `lastSeen` move, and it is read fresh from the registry
        const writer = saved.status === 'saved' ? clientId : (head?.clientId ?? null)
        const seen = { generation: saved.generation, commitId: saved.commitId, clientId: writer }
        // The registry is changed under its lock and ONLY if the binding is still the one in force for this folder; its answer is believed exactly as far as it goes
        const persisted = await locks.run(bindingLockKey(projectId), async (): Promise<{ ok: true; record: BindingRecord } | { ok: false; code: string }> => {
          const held = await bindingHolds(projectId, record.instanceId, dir)
          if (!held.ok) return held
          const updated: BindingRecord = { ...held.record, lastSeen: seen }
          const put = await store.put(updated)
          return put.ok ? { ok: true, record: updated } : { ok: false, code: `store-${put.code}` }
        })
        entry.confirmation = null
        const data = { generation: saved.generation, commitId: saved.commitId, recoveredAfterError: saved.recoveredAfterError, lastSeenPersisted: persisted.ok }
        const newHead = { generation: saved.generation, commitId: saved.commitId, clientId: writer, instanceId: record.instanceId }
        if (persisted.ok) {
          entry.record = persisted.record
          show(token, entry, { phase: 'connected', folderName: record.folderName, instanceId: record.instanceId, head: newHead, chainVerified: true })
          return settle(token, ok(saved.status, { data }))
        }
        // The version IS saved (verified in the folder), but what this browser remembers of it was NOT updated: it is said, never presented as persisted
        show(token, entry, { phase: 'connected', folderName: record.folderName, instanceId: record.instanceId, head: newHead, chainVerified: true, message: `the version was saved but the registry was not updated (${persisted.code})` })
        return settle(token, ok(saved.status, { code: 'registry-not-updated', message: `the version is saved, but this browser could not record it (${persisted.code}); the next opening will compare HEAD again`, data: { ...data, registry: persisted.code } }))
      }

      // Not saved: `lastSeen` stays exactly as it was. Then the folder is looked at again, so the screen shows what is true.
      const status = saved.outcome === 'unknown' ? 'unknown' : saved.outcome === 'conflict' ? 'conflict' : saved.code === 'head-moved' ? 'head-moved' : saved.code === 'aborted' ? 'aborted' : saved.code === 'too-large' ? 'too-large' : saved.code === 'pending-commit' || saved.code === 'head-blocked' || saved.code === 'slot-damaged' ? 'blocked' : 'not-saved'
      if (status === 'head-moved') entry.confirmation = null
      if (alive(token)) {
        const after = await queryWrite(dir)
        if (after !== 'granted') show(token, entry, { phase: permissionPhase(after), reason: after, folderName: record.folderName, instanceId: record.instanceId })
        else {
          const again = await verify(token, entry, dir, entry.record ?? record, clientId, false)
          show(token, entry, again.state)
        }
      }
      return settle(token, no(status, { code: saved.code, message: saved.message ?? null, data: { outcome: saved.outcome, step: saved.step } }))
    } finally {
      end(token)
    }
  }

  // ---- P1-06c.2: reading the folder for a package, and putting a package into an empty folder -----------------------------------------------------

  function storageFor(projectId: string): ReadOnlyStorage | null {
    const entry = entries.get(projectId)
    if (!entry || !entry.dir || !entry.record) return null
    const phase = entry.state.phase
    return phase === 'connected' || phase === 'advanced-by-other' ? readOnly(createAdapter(entry.dir)) : null
  }

  async function importPackage(projectId: string, bytes: Uint8Array): Promise<OpResult> {
    if (busy.has(projectId)) return no('busy')
    const entry = entryOf(projectId)
    const record = entry.record
    const dir = entry.dir
    const phase = entry.state.phase
    // Only a folder this project is bound to and that was verified, and only while it is EMPTY: histories are never merged or written over. The one other state accepted is the
    // trace of an EARLIER, interrupted import: commits but no valid HEAD (`blocked` with exactly that blocker); the engine finishes it only if every commit in the folder belongs
    // to the package being imported, and refuses anything else with the folder untouched.
    const interrupted = phase === 'blocked' && entry.state.blockers.length === 1 && entry.state.blockers[0] === 'head-no-valid-head'
    if (!record || !dir || (phase !== 'connected' && !interrupted)) return no('not-ready', { code: phase, message: `nothing is imported while the folder is "${phase}"` })
    if (entry.state.head !== null) return no('not-empty', { code: 'has-versions', message: 'the folder already holds versions: a package is only imported into an empty folder' })
    // A binding that has already seen versions of this folder remembers them: after an import the folder could read as «nothing new» and be saved to without the explicit
    // confirmation. The destination of an import is a folder bound just now (nothing seen yet), or the one an earlier import of its own left unfinished.
    if (record.lastSeen !== null) return no('not-ready', { code: 'binding-has-history', message: 'this folder was already used by this browser: import into a new, empty folder' })
    if (!(bytes instanceof Uint8Array)) return no('invalid-input', { message: 'the package must be bytes' })
    const token = begin(projectId, 'import')
    if (!token) return no('busy')
    try {
      show(token, entry, { phase: 'working', operation: 'import', folderName: record.folderName, instanceId: record.instanceId })

      // 1. The permission, queried again: refused here means nothing began
      const permission = await queryWrite(dir)
      if (!alive(token)) return settle(token, no('stale'))
      if (permission !== 'granted') {
        show(token, entry, { phase: permissionPhase(permission), reason: permission, folderName: record.folderName, instanceId: record.instanceId })
        return settle(token, no(permission === 'denied' ? 'denied' : 'needs-permission', { code: permission, message: 'the permission was refused before anything was written' }))
      }

      // 2. The folder verified again, now, chain and all: still bound, still connected, still with no version
      const clientId = await clientIdOf()
      if (clientId === null) {
        show(token, entry, { phase: 'failed', reason: 'no-client-id' })
        return settle(token, no('failed', { code: 'no-client-id' }))
      }
      const verified = await verify(token, entry, dir, record, clientId, false)
      if (!alive(token)) return settle(token, no('stale', { message: 'the project changed during verification: nothing was written' }))
      const verifiedRecord = entry.record ?? record
      if (verifiedRecord.lastSeen !== null) {
        show(token, entry, verified.state)
        return settle(token, no('not-ready', { code: 'binding-has-history', message: 'this folder was already used by this browser: import into a new, empty folder' }))
      }
      const stillInterrupted = verified.state.phase === 'blocked' && verified.state.blockers.length === 1 && verified.state.blockers[0] === 'head-no-valid-head'
      if ((verified.state.phase !== 'connected' && !stillInterrupted) || verified.state.head !== null) {
        show(token, entry, verified.state)
        return settle(token, no(verified.state.head !== null ? 'not-empty' : 'blocked', { code: verified.state.reason, message: 'the folder is not an empty, verified, bound folder any more: nothing was written', data: { blockers: verified.state.blockers } }))
      }

      // 3. Verified and applied in ONE call, under the binding checks of a save (the head lock is taken inside the registry lock)
      if (!alive(token)) return settle(token, no('stale', { message: 'the project changed: nothing was written' }))
      const headKey = `unifc:${record.instanceId}:head`
      let revoked: string | null = null
      const guarded: LockProvider = {
        kind: locks.kind,
        run: <T>(key: string, work: () => Promise<T>): Promise<T> =>
          key !== headKey
            ? locks.run(key, work)
            : locks.run(key, () =>
                locks.run(bindingLockKey(projectId), async () => {
                  const held = await bindingHolds(projectId, record.instanceId, dir)
                  if (!held.ok) {
                    revoked = held.code
                    throw new BindingRevoked(held.code)
                  }
                  if (held.record.boundAt !== verifiedRecord.boundAt) {
                    revoked = 'binding-replaced'
                    throw new BindingRevoked('binding-replaced')
                  }
                  return work()
                })
              ),
      }
      const result = await importPackageBytes(createAdapter(dir), bytes, {
        locks: guarded,
        lockKey: `unifc:${record.instanceId}`,
        blobLockKey: `unifc:${record.instanceId}:blobs`,
        // The same ceiling a save of this folder is held to
        blobMaxBytes: maxBytes,
        limits: { maxEntryBytes: maxBytes },
        signal: token.controller.signal,
        // A package of another project, a partial recovery (read-only until a persistent mark exists) or a kind this code does not know: refused with the folder untouched
        precheck: pack => (pack.projectId !== projectId ? 'other-project' : policyOf(pack.kind).canImportToFolder ? null : (policyOf(pack.kind).blockedReason ?? 'not-allowed')),
      })

      const again = async (): Promise<void> => {
        if (!alive(token)) return
        const after = await queryWrite(dir)
        if (after !== 'granted') show(token, entry, { phase: permissionPhase(after), reason: after, folderName: record.folderName, instanceId: record.instanceId })
        else show(token, entry, (await verify(token, entry, dir, entry.record ?? record, clientId, false)).state)
      }

      if (revoked !== null) {
        // The binding of this folder was replaced or removed by another tab before the write: nothing was written, and it is said as it is
        entry.confirmation = null
        show(token, entry, { phase: 'blocked', reason: revoked, blockers: [revoked], folderName: record.folderName, instanceId: record.instanceId, message: 'the binding of this folder is no longer the one in force: nothing was imported' })
        return settle(token, no('blocked', { code: revoked, message: 'the binding changed before the write: nothing was imported', data: { blockers: [revoked] } }))
      }
      if (!result.ok) {
        if (result.phase === 'verify') {
          // Nothing was written: the screen goes back to what is true
          show(token, entry, verified.state)
          return settle(token, no('invalid-package', { code: result.cause, message: result.message, data: { stage: result.stage } }))
        }
        if (result.phase === 'refused') {
          show(token, entry, verified.state)
          return settle(token, no('refused', { code: result.cause, message: result.message }))
        }
        // Not published, or unknown: the folder is looked at again so the screen shows what is true
        await again()
        return settle(token, no(result.outcome === 'unknown' ? 'unknown' : 'not-imported', { code: result.cause, message: result.message, data: { outcome: result.outcome } }))
      }

      // Imported and read back by `importPackageBytes` (HEAD, every commit and every blob). The registry is NOT told this browser has seen it: the folder reads as
      // `advanced-by-other` (`unseen`), and no save happens until the person confirms.
      entry.confirmation = null
      await again()
      const summary = { generation: result.applied.generation, commitId: result.applied.commitId, kind: result.applied.kind, completeness: result.applied.completeness, resumed: result.applied.resumed, blobs: result.applied.blobs, commits: result.applied.commits, outsideChain: result.package.outsideChain === null ? null : { count: result.package.outsideChain.versions.length, truncated: result.package.outsideChain.truncated } }
      return settle(token, ok('imported', { data: summary }))
    } finally {
      end(token)
    }
  }

  return {
    storageFor,
    importPackage,
    getState: projectId => entries.get(projectId)?.state ?? IDLE,
    subscribe: listener => (listeners.add(listener), () => void listeners.delete(listener)),
    switchProject,
    open,
    choose,
    reconnect,
    confirmAdoption,
    previewMigration,
    confirmMigration,
    confirmAdvance,
    diagnose,
    save,
    inspect: projectId => {
      const entry = entries.get(projectId)
      return { record: entry?.record ?? null, plan: entry?.plan ?? null, decision: entry?.decision ?? null, confirmation: entry?.confirmation ? { reason: 'other-writer', head: { generation: entry.confirmation.generation, commitId: entry.confirmation.commitId, clientId: entry.confirmation.clientId, instanceId: entry.confirmation.instanceId }, writers: [], confirmed: true } : null }
    },
  }
}
