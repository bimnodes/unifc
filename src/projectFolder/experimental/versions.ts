// P1-04f-3 — EXPERIMENTAL zone: everything the card does beyond showing the controller's state — the version baselines (plan §5.5), the save attempts (§5.6), the registry
// policy (§5.7) and the revalidation before every call to the controller (§3 rule 3, §5.6 step 1 bis). Pure TypeScript, no React: it is tested alone against a real controller
// over a simulated folder (`versions.test.ts`).
//
// What this module NEVER does: touch a folder, the registry or the manifest (it only calls the controller), mark anything saved that the controller did not declare `ok`
// and not `stale`, or infer success from HEAD being valid. The controller repeats every verification before writing; the checks here only keep an operation that the person
// has already left (another project, another session, another binding) from reaching it.

import type { FolderBinding, FolderState, OpResult } from '../binding/folderBinding.ts'
import type { BindingRecord, BindingStore, ResilientBindingStore } from '../binding/bindingStore.ts'
import { DEFAULT_MAX_BLOB_BYTES } from '../storage/blobStore.ts'
import { validProjectId } from '../storage/commitFormat.ts'
import type { RecoverReport } from '../storage/recover.ts'
import { sha256 } from '../storage/sha256.ts'
import { cardView, type CardView } from './messages.ts'
import type { Snapshot, VersionSource } from '../../projectSetup/versionSource.ts'

export const MAX_VERSION_BYTES = DEFAULT_MAX_BLOB_BYTES

// I-2: how long the card waits for the browser's permission query (`open`) or request (`reconnect`) before it SAYS it does not answer. The time only changes what is shown: it never turns
// into a permission, a verification or a result.
export const STALL_OPEN_MS = 8000
export const STALL_ASK_MS = 20000

// The binding the controller holds in force for a project. NOT a unique identifier of a folder (physical copies can share `instanceId`): only «the one this browser had».
export interface EffectiveBinding {
  projectId: string
  instanceId: string
  boundAt: string
}

// The last version verified (`saved` / `unchanged`, not stale) or found published, tied to a session, an edition, a binding and a HEAD
export interface VersionBaseline {
  sessionId: string
  edition: number
  binding: EffectiveBinding
  generation: number
  commitId: string
}

// `finishable` (H1): the check found, in the folder, the commit THIS attempt wrote and never published, verified to be exactly its own (same bytes, same writer, same parent). The exact bytes are
// still held, so the SAME commit can be finished. It is NOT `not-published`: something was written, and nothing is said to be unpublished without that proof.
export type AttemptState = 'running' | 'saved' | 'unchanged' | 'unresolved' | 'published' | 'not-published' | 'finishable' | 'discarded'

export interface Attempt {
  attemptId: string
  sessionId: string
  projectId: string
  binding: EffectiveBinding
  expectedHeadCommitId: string | null
  snapshotHash: string
  snapshotSize: number
  // The exact bytes, kept ONLY while the attempt is not resolved (at most 50 MiB), never written anywhere
  bytes: Uint8Array | null
  edition: number
  native: boolean
  state: AttemptState
}

export type NoticeKey =
  | 'saved'
  | 'unchanged'
  | 'savedRegistry'
  | 'unknown'
  | 'advancedByOther'
  | 'permissionDenied'
  | 'permissionNeeded'
  | 'blocked'
  | 'tooLarge'
  | 'failed'
  | 'busy'
  | 'composeFailed'
  | 'noProject'
  | 'notReady'
  | 'published'
  | 'notPublished'
  | 'stillUnresolved'
  | 'pendingBlocked'
  | 'finishable'
  | 'retryUnchanged'
  | 'checked'
  | 'adopted'
  | 'migrated'
  | 'confirmedAdvance'

export interface Notice {
  key: NoticeKey
  tone: 'ok' | 'warn' | 'error' | 'info'
  values?: Record<string, string>
  // The standard IFC places could not be written: the same warning as «Save IFC» (D24)
  partial?: boolean
}

export interface PlanPreview {
  migrationId: string
  writes: string[]
}

export interface Entry {
  sessionId: string
  baseline: VersionBaseline | null
  attempt: Attempt | null
  notice: Notice | null
  plan: PlanPreview | null
  // «Guardar una versión nueva» asks for one more click, with its warning
  confirmingNew: boolean
  // A local, read-only check (open + diagnose) is running
  checking: boolean
  // I-2: `stalled` — the browser did not answer the permission query/request in time (nothing is known about the permission; saving is not offered); `asking` — «Reconectar» was pressed after that
  // and the request is waiting for the browser
  recovery: 'stalled' | 'asking' | null
}

const EMPTY: Entry = { sessionId: '', baseline: null, attempt: null, notice: null, plan: null, confirmingNew: false, checking: false, recovery: null }

export interface Durability {
  // null: the probe has not answered yet
  durable: boolean | null
  clientId: string | null
}

// ---- Pure rules ----------------------------------------------------------------------------------------------------------------------------

export const effectiveOf = (record: BindingRecord | null): EffectiveBinding | null => (record && record.active ? { projectId: record.projectId, instanceId: record.instanceId, boundAt: record.boundAt } : null)
const sameBinding = (a: EffectiveBinding | null, b: EffectiveBinding | null) => a !== null && b !== null && a.projectId === b.projectId && a.instanceId === b.instanceId && a.boundAt === b.boundAt

// §5.5: a baseline is valid only when ALL FOUR hold: same session, same effective (and active) binding, same last verified HEAD, same edition. Anything else: a version is pending.
export function baselineValid(baseline: VersionBaseline | null, now: { sessionId: string; edition: number; record: BindingRecord | null; headCommitId: string | null }): boolean {
  if (!baseline) return false
  if (baseline.sessionId !== now.sessionId) return false
  if (!sameBinding(baseline.binding, effectiveOf(now.record))) return false
  if (now.headCommitId === null || now.headCommitId !== baseline.commitId) return false
  return baseline.edition === now.edition
}

export type Verdict = 'published' | 'not-published' | 'finishable' | 'unresolved'

// §5.6 step 3: was the attempt published? Only from a COMPLETE report whose chain was verified, over the OFFICIAL chain (the ancestors of the official HEAD). Anything doubtful: unresolved.
// H1: `finishable` is a THIRD answer, never a weaker `not-published`: it needs positive proof that the pending commit in the folder is THIS attempt's own (same bytes by hash and size,
// same browser and folder instance, the parent this attempt followed, an intact chain and blob) and that nothing else is pending, forked or ambiguous. `pendingFound` tells the card that
// a commit is waiting in the folder that this attempt could NOT be shown to own: the block is explained instead of guessed around.
export function judgeAttempt(
  report: RecoverReport | null,
  attempt: Pick<Attempt, 'snapshotHash' | 'snapshotSize' | 'expectedHeadCommitId' | 'binding'>,
  clientId: string | null
): { verdict: Verdict; found: { generation: number; commitId: string } | null; pendingFound?: boolean } {
  const unresolved = { verdict: 'unresolved' as Verdict, found: null }
  if (!report || !report.complete || !report.chainVerified || clientId === null) return unresolved
  const pendingFound = report.head.pending.length > 0 || (report.head.state === 'unknown' && report.head.reason === 'no-valid-head' && report.versions.length > 0)
  const blocked = { verdict: 'unresolved' as Verdict, found: null, pendingFound }
  if (report.ambiguous || report.forks.length > 0) return blocked
  const byId = new Map(report.versions.map(version => [version.commitId, version]))
  const sameBytes = (version: { ifc: { hash: string; size: number } }) => version.ifc.hash === attempt.snapshotHash && version.ifc.size === attempt.snapshotSize
  const ours = (version: { clientId: string | null; instanceId: string | null }) => version.clientId === clientId && version.instanceId === attempt.binding.instanceId
  const own = (version: { chain: string; blob: string; ifc: { hash: string; size: number }; clientId: string | null; instanceId: string | null }) => version.chain === 'intact' && version.blob === 'ok' && sameBytes(version) && ours(version)
  // The interrupted FIRST save: no valid HEAD, exactly one commit, generation 1, no parent
  if (report.head.state === 'unknown') {
    if (attempt.expectedHeadCommitId !== null || report.head.reason !== 'no-valid-head' || report.versions.length !== 1) return blocked
    const only = report.versions[0]
    if (only.generation === 1 && only.parent === null && own(only)) return { verdict: 'finishable', found: null, pendingFound: true }
    return blocked
  }
  // A later save: HEAD is still the version this attempt followed, and its ONE pending child is this attempt's own commit
  if (report.head.state === 'official' && report.head.commitId !== null && report.head.pending.length > 0) {
    if (report.head.pending.length !== 1 || attempt.expectedHeadCommitId === null || report.head.commitId !== attempt.expectedHeadCommitId) return blocked
    const pending = byId.get(report.head.pending[0].id)
    if (pending && report.head.generation !== null && pending.generation === report.head.generation + 1 && pending.parent === report.head.commitId && own(pending)) return { verdict: 'finishable', found: null, pendingFound: true }
    return blocked
  }
  if (report.head.state !== 'official' || report.head.commitId === null) return unresolved
  const official = new Set<string>()
  for (let id: string | null = report.head.commitId; id !== null; ) {
    const version = byId.get(id)
    if (!version || version.chain !== 'intact' || official.has(id)) return unresolved
    official.add(id)
    id = version.parent
  }
  const expected = attempt.expectedHeadCommitId === null ? null : byId.get(attempt.expectedHeadCommitId)
  if (attempt.expectedHeadCommitId !== null && (!expected || !official.has(expected.commitId))) return unresolved
  const after = expected ? expected.generation : 0
  const hit = report.versions.find(version => official.has(version.commitId) && version.generation > after && sameBytes(version) && ours(version))
  if (hit) return { verdict: 'published', found: { generation: hit.generation, commitId: hit.commitId } }
  // Same bytes in a valid commit that is NOT in the official chain: not «not published», it is unclear
  if (report.versions.some(version => !official.has(version.commitId) && sameBytes(version))) return unresolved
  return { verdict: 'not-published', found: null }
}

// ---- The module ----------------------------------------------------------------------------------------------------------------------------

export interface VersionsOptions {
  binding: FolderBinding
  store: BindingStore | ResilientBindingStore
  // Tests: a slower hash, a fixed attempt id
  hash?: (bytes: Uint8Array) => Promise<string>
  newAttemptId?: () => string
  // Tests: the clock of the «the browser does not answer» notice (returns what cancels it)
  schedule?: (run: () => void, ms: number) => () => void
  stallMs?: { open: number; ask: number }
}

export interface VersionedFolder {
  view: CardView
  entry: Entry
}

export interface Versions {
  // Everything the card shows, derived NOW from the controller and from this module (the card keeps no state of its own)
  describe: (source: VersionSource, supported: boolean) => VersionedFolder
  subscribe: (listener: () => void) => () => void
  // Changes with anything a card reads from here (for `useSyncExternalStore`)
  tick: () => number
  entry: (projectId: string, sessionId: string) => Entry
  durability: () => Durability
  // The card mounted for this source: it becomes the current session and project; the controller's project changes only if it is another one
  activate: (source: Pick<VersionSource, 'sessionId' | 'projectId'>) => () => void
  isCurrent: (source: Pick<VersionSource, 'sessionId' | 'projectId'>) => boolean
  // The operations. `choose` and `reconnect` call the controller WITHOUT any await before it (the user's gesture)
  choose: (source: VersionSource, options?: { deferReplacement?: boolean }) => Promise<OpResult> | null
  reconnect: (source: VersionSource) => Promise<OpResult> | null
  check: (source: VersionSource) => Promise<OpResult> | null
  adopt: (source: VersionSource) => Promise<OpResult> | null
  planMigration: (source: VersionSource) => Promise<void> | null
  confirmMigration: (source: VersionSource) => Promise<OpResult> | null
  confirmAdvance: (source: VersionSource) => Promise<OpResult> | null
  saveVersion: (source: VersionSource) => Promise<void> | null
  checkAttempt: (source: VersionSource) => Promise<void> | null
  retrySame: (source: VersionSource) => Promise<void> | null
  askNew: (source: VersionSource, ask: boolean) => void
  saveNew: (source: VersionSource) => Promise<void> | null
}

export function createVersions(options: VersionsOptions): Versions {
  const { binding, store } = options
  const hash = options.hash ?? sha256
  const schedule =
    options.schedule ??
    ((run: () => void, ms: number) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    })
  const stallMs = options.stallMs ?? { open: STALL_OPEN_MS, ask: STALL_ASK_MS }
  let counter = 0
  const newAttemptId = options.newAttemptId ?? (() => `attempt-${++counter}`)
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  let tick = 0
  let current: { sessionId: string; projectId: string; token: number } | null = null
  let tokens = 0
  // The project the controller has as current (what `switchProject` was last told)
  let controllerProject: string | null = null
  const durability: Durability = { durable: null, clientId: null }
  let probing = false
  // Mounted (session, project) pairs whose registered binding was already looked for in this page (see `recover`)
  const recovered = new Set<string>()
  // I-2: the permission query (`open`) or request (`reconnect`) this module started for a project and that has not answered yet. The browser gives no way to cancel it: «released»
  // means the controller was freed through its public API (`switchProject`) and the module no longer treats the promise as the project's operation. Whatever such a promise
  // answers later is forced `stale`, so it can show nothing, clear nothing and start nothing.
  interface Waiting {
    id: number
    kind: 'open' | 'reconnect'
    cancels: Set<() => void>
  }
  const waiting = new Map<string, Waiting>()
  let operations = 0

  const notify = () => {
    tick++
    for (const listener of listeners) listener()
  }
  const keyOf = (projectId: string) => projectId
  const read = (projectId: string, sessionId: string): Entry => {
    const entry = entries.get(keyOf(projectId))
    return entry && entry.sessionId === sessionId ? entry : { ...EMPTY, sessionId }
  }
  // The session that was last activated for each project. `entries` is keyed by project only, so a continuation of an OLDER session of the same project must never write: it would
  // replace the entry (baseline, attempt, notice) of the session that is in force now. A write for any other session than the latest one is dropped.
  const latestSession = new Map<string, string>()
  const write = (projectId: string, sessionId: string, patch: Partial<Entry>): boolean => {
    const latest = latestSession.get(keyOf(projectId))
    if (latest !== undefined && latest !== sessionId) return false
    const next = { ...read(projectId, sessionId), ...patch, sessionId }
    entries.set(keyOf(projectId), next)
    notify()
    return true
  }
  const durableNow = (): boolean => ('status' in store ? store.status().durable : store.durable)
  const isDurable = () => durability.durable === true && durableNow()

  // §5.7: the probe really touches IndexedDB (`getClientId`), because `status()` only degrades after a real failure
  let probed: Promise<void> | null = null
  const probe = (): Promise<void> => (probed ??= probeOnce())
  async function probeOnce(): Promise<void> {
    if (probing || durability.durable !== null) return
    probing = true
    try {
      const id = await store.getClientId()
      durability.clientId = id.ok ? id.value : null
      durability.durable = id.ok && durableNow()
    } catch {
      durability.durable = false
    }
    probing = false
    notify()
  }

  function activate(source: Pick<VersionSource, 'sessionId' | 'projectId'>): () => void {
    const token = ++tokens
    current = { sessionId: source.sessionId, projectId: source.projectId, token }
    latestSession.set(keyOf(source.projectId), source.sessionId)
    // Nothing of another session is reused: the entry (and its bytes) is dropped
    const existing = entries.get(keyOf(source.projectId))
    if (existing && existing.sessionId !== source.sessionId) entries.delete(keyOf(source.projectId))
    // `switchProject` only when this is ANOTHER project than the controller's current one, never on unmount
    const wanted = source.projectId === '' ? null : source.projectId
    if (wanted !== controllerProject) {
      controllerProject = wanted
      binding.switchProject(wanted)
    }
    void recover(token, source)
    notify()
    return () => {
      // Not at once: a remount (React strict mode, a section that remounts) must find the state and the attempt as they were. Leaving the editor leaves nobody current.
      setTimeout(() => {
        if (current?.token === token) {
          current = null
          notify()
        }
      }, 0)
    }
  }

  // After a reload or a restart: the binding the registry holds for this project is looked for, ONCE per mounted (session, project). `binding.open` reads the registry and only QUERIES the
  // permission (never asks, never opens the folder dialog): «prompt» → the card says «Reconectar» and the request waits for the person's click; «granted» → the folder is verified and shown.
  // It runs only when the registry is durable (D35: otherwise the controller is not called at all), when this activation is still the current one after the probe (another session,
  // project or remount supersedes it), and when nothing has been done for the project yet (a click on «choose» during the probe wins). No binding registered: the initial state stays.
  async function recover(token: number, source: Pick<VersionSource, 'sessionId' | 'projectId'>): Promise<void> {
    await probe()
    if (current?.token !== token || !isDurable()) return
    if (source.projectId === '' || !validProjectId(source.projectId)) return
    const key = `${source.sessionId}\u0000${source.projectId}`
    if (recovered.has(key)) return
    const phase = binding.getState(source.projectId).phase
    if (phase !== 'idle') {
      // Another session of this project found the earlier `open` still waiting for the browser: this session watches the same wait, it starts nothing
      const earlier = waiting.get(source.projectId)
      if (phase === 'working' && earlier?.kind === 'open') {
        recovered.add(key)
        armStall(source.projectId, source.sessionId, earlier)
      }
      return
    }
    recovered.add(key)
    try {
      await watch(source, 'open', () => binding.open(source.projectId))
    } catch (error) {
      console.error('Could not look for the linked folder:', error)
    }
  }

  // ---- I-2: a permission query that never answers ----

  // After `ms` without an answer the card says so. It decides NOTHING: the permission stays unknown (not granted, not denied, not connected) and nothing is written.
  function armStall(projectId: string, sessionId: string, wait: Waiting): void {
    const cancel = schedule(
      () => {
        if (waiting.get(projectId) !== wait || !isCurrent({ sessionId, projectId })) return
        write(projectId, sessionId, { recovery: 'stalled' })
      },
      wait.kind === 'open' ? stallMs.open : stallMs.ask
    )
    wait.cancels.add(cancel)
  }
  // Starts the controller call and watches it. `run` is called HERE, synchronously (the user's gesture reaches `requestPermission`).
  function watch(source: Pick<VersionSource, 'sessionId' | 'projectId'>, kind: Waiting['kind'], run: () => Promise<OpResult>): Promise<OpResult> {
    const wait: Waiting = { id: ++operations, kind, cancels: new Set() }
    waiting.set(source.projectId, wait)
    armStall(source.projectId, source.sessionId, wait)
    return run()
      .then(result => (waiting.get(source.projectId) === wait ? result : { ...result, stale: true }))
      .finally(() => {
        for (const cancel of wait.cancels) cancel()
        wait.cancels.clear()
        // Only the operation that still owns the project clears the notice: a released one (or one that was replaced) changes nothing
        if (waiting.get(source.projectId) !== wait) return
        waiting.delete(source.projectId)
        const entry = entries.get(keyOf(source.projectId))
        if (entry?.recovery) write(source.projectId, entry.sessionId, { recovery: null })
      })
  }
  // Frees the controller of the wait that did not answer, through its PUBLIC API only (`switchProject` away and back: the project's epoch changes, so every late answer of the old
  // operation is `stale`, and its `busy` mark is cleared). It never waits for the promise that does not settle. Refused while a save or a check of this module is running: a write
  // that may have started is never cancelled nor declared failed (`switchProject` aborts every in-flight token).
  function release(source: VersionSource): boolean {
    const entry = read(source.projectId, source.sessionId)
    if (entry.checking || entry.attempt?.state === 'running') return false
    const wait = waiting.get(source.projectId)
    if (wait) {
      waiting.delete(source.projectId)
      for (const cancel of wait.cancels) cancel()
      wait.cancels.clear()
    }
    binding.switchProject(null)
    controllerProject = null
    binding.switchProject(source.projectId)
    controllerProject = source.projectId
    return true
  }
  const isCurrent = (source: Pick<VersionSource, 'sessionId' | 'projectId'>) => current !== null && current.sessionId === source.sessionId && current.projectId === source.projectId
  const recordOf = (projectId: string) => binding.inspect(projectId).record

  // The synchronous gate every operation passes: the registry is durable, the project is valid, this card's session and project are the current ones
  function gate(source: VersionSource): NoticeKey | null {
    if (!isDurable()) return 'notReady'
    if (source.projectId === '' || !validProjectId(source.projectId) || !source.canCompose) return 'noProject'
    if (!isCurrent(source)) return 'notReady'
    return null
  }
  const refuse = (source: VersionSource, key: NoticeKey) => {
    write(source.projectId, source.sessionId, { notice: { key, tone: key === 'busy' || key === 'notReady' ? 'info' : 'warn' } })
    return null
  }

  // ---- Operations that only call the controller ----

  // Shows the result of an operation of the controller to the person; a `stale` result shows nothing (§5.2, rule S) and a cancelled dialog is not an error
  function show(source: VersionSource, result: OpResult, success?: NoticeKey): OpResult {
    if (result.stale || result.status === 'cancelled') return result
    if (result.ok) write(source.projectId, source.sessionId, { notice: success ? { key: success, tone: 'ok' } : null, plan: null })
    else write(source.projectId, source.sessionId, { notice: noticeOfFailure(result), plan: null })
    return result
  }

  // «Reconectar» and «Elegir otra carpeta» are the two ways out of a permission wait that did not answer. Each frees the controller first (synchronously, in the same click) and then calls
  // `requestPermission` / the folder dialog, so the gesture is still the person's.
  function reconnect(source: VersionSource): Promise<OpResult> | null {
    const blocked = gate(source)
    if (blocked) return refuse(source, blocked)
    if (read(source.projectId, source.sessionId).recovery !== null) {
      if (!release(source)) return refuse(source, 'busy')
      write(source.projectId, source.sessionId, { recovery: 'asking', notice: null })
    }
    return watch(source, 'reconnect', () => binding.reconnect(source.projectId)).then(result => show(source, result))
  }
  function choose(source: VersionSource, options?: { deferReplacement?: boolean }): Promise<OpResult> | null {
    const blocked = gate(source)
    if (blocked) return refuse(source, blocked)
    if (read(source.projectId, source.sessionId).recovery !== null) {
      if (!release(source)) return refuse(source, 'busy')
      write(source.projectId, source.sessionId, { recovery: null, notice: null })
    }
    return binding.choose(source.projectId, options).then(result => show(source, result))
  }
  function check(source: VersionSource): Promise<OpResult> | null {
    const blocked = gate(source)
    if (blocked) return refuse(source, blocked)
    return watch(source, 'open', () => binding.open(source.projectId)).then(result => show(source, result, 'checked'))
  }

  function simple(run: (projectId: string) => Promise<OpResult>, success?: NoticeKey) {
    return (source: VersionSource): Promise<OpResult> | null => {
      const blocked = gate(source)
      if (blocked) return refuse(source, blocked)
      // The controller is called here, synchronously from the click: no await before it
      return run(source.projectId).then(result => show(source, result, success))
    }
  }

  // ---- Migration ----
  function planMigration(source: VersionSource): Promise<void> | null {
    const blocked = gate(source)
    if (blocked) return refuse(source, blocked)
    return binding.previewMigration(source.projectId).then(result => {
      if (result.stale) return
      if (!result.ok || !result.plan) {
        write(source.projectId, source.sessionId, { notice: noticeOfFailure(result), plan: null })
        return
      }
      write(source.projectId, source.sessionId, { notice: null, plan: { migrationId: result.plan.migrationId, writes: result.plan.preview.writes.map(item => `${item.effect}: ${item.path}`) } })
    })
  }
  function confirmMigration(source: VersionSource): Promise<OpResult> | null {
    const blocked = gate(source)
    if (blocked) return refuse(source, blocked)
    const plan = read(source.projectId, source.sessionId).plan
    if (!plan) return refuse(source, 'notReady')
    // The identifier SHOWN to the person is the one confirmed: the controller refuses any other
    return binding.confirmMigration(source.projectId, { confirmed: plan.migrationId }).then(result => show(source, result, 'migrated'))
  }

  // ---- Attempts ----

  const sameContext = (attempt: Attempt): boolean => {
    if (current === null || current.sessionId !== attempt.sessionId || current.projectId !== attempt.projectId) return false
    return sameBinding(attempt.binding, effectiveOf(recordOf(attempt.projectId)))
  }
  const setAttempt = (attempt: Attempt, patch: Partial<Attempt>, entryPatch: Partial<Entry> = {}) => {
    const live = read(attempt.projectId, attempt.sessionId)
    // Only the attempt this entry holds is changed: a sibling that was replaced changes nothing
    if (live.attempt?.attemptId !== attempt.attemptId) {
      if (Object.keys(entryPatch).length > 0) write(attempt.projectId, attempt.sessionId, entryPatch)
      return
    }
    const next = { ...live.attempt, ...patch }
    // The bytes are released as soon as the attempt is not waiting for a reply or for a decision
    if (next.state === 'saved' || next.state === 'unchanged' || next.state === 'published' || next.state === 'discarded') next.bytes = null
    write(attempt.projectId, attempt.sessionId, { attempt: next, ...entryPatch })
  }

  const attemptIsLive = (attempt: Attempt): boolean => {
    const live = read(attempt.projectId, attempt.sessionId).attempt
    return live !== null && live.attemptId === attempt.attemptId && live.state === 'running' && sameContext(attempt)
  }

  // After the controller answered `ok` for `saved`/`unchanged`: the baseline moves to the SNAPSHOT's edition, with the binding read AFTER the save
  function settle(attempt: Attempt, result: OpResult): void {
    const holds = sameContext(attempt)
    if (result.stale) {
      // Not shown and nothing moves; what happened in the folder is found out with the check (§5.6), never inferred
      if (holds) setAttempt(attempt, { state: 'unresolved' })
      else setAttempt(attempt, { state: 'discarded' })
      return
    }
    if (result.ok && (result.status === 'saved' || result.status === 'unchanged')) {
      const data = result.data ?? {}
      const generation = typeof data.generation === 'number' ? data.generation : null
      const commitId = typeof data.commitId === 'string' ? data.commitId : null
      const binding_ = effectiveOf(recordOf(attempt.projectId))
      if (!holds || generation === null || commitId === null || binding_ === null) {
        // The person left (another session, project or binding) or the answer is incomplete: no baseline is moved
        setAttempt(attempt, { state: holds ? 'unresolved' : 'discarded' })
        return
      }
      const baseline: VersionBaseline = { sessionId: attempt.sessionId, edition: attempt.edition, binding: binding_, generation, commitId }
      const key: NoticeKey = result.code === 'registry-not-updated' ? 'savedRegistry' : result.status === 'saved' ? 'saved' : 'unchanged'
      setAttempt(attempt, { state: result.status === 'saved' ? 'saved' : 'unchanged' }, { baseline, notice: { key, tone: key === 'savedRegistry' ? 'warn' : 'ok', values: { generation: String(generation) }, partial: !attempt.native }, confirmingNew: false })
      return
    }
    if (!holds) {
      setAttempt(attempt, { state: 'discarded' })
      return
    }
    const status = result.status
    if (status === 'unknown') {
      setAttempt(attempt, { state: 'unresolved' }, { notice: { key: 'unknown', tone: 'error' } })
      return
    }
    // The controller asserts nothing was published before its HEAD step: the attempt is over
    const nothingPublished = ['conflict', 'head-moved', 'needs-confirmation', 'denied', 'needs-permission', 'blocked', 'not-ready', 'too-large', 'busy', 'not-saved'].includes(status)
    setAttempt(attempt, { state: nothingPublished ? 'discarded' : 'unresolved' }, { notice: noticeOfFailure(result) })
  }

  // Revalidation, then the call: NO await between the last check and `binding.save()` (§5.6 step 1 bis)
  function launch(attempt: Attempt): Promise<void> {
    if (!attemptIsLive(attempt) || attempt.bytes === null) {
      setAttempt(attempt, { state: 'discarded' })
      return Promise.resolve()
    }
    return binding.save(attempt.projectId, attempt.bytes).then(result => settle(attempt, result))
  }

  const startable = (source: VersionSource, allowAttempt: boolean): NoticeKey | null => {
    const blocked = gate(source)
    if (blocked) return blocked
    // I-2: nothing is saved while the browser has not answered the permission
    if (read(source.projectId, source.sessionId).recovery !== null) return 'notReady'
    const state: FolderState = binding.getState(source.projectId)
    if (state.phase === 'working') return 'busy'
    if (state.phase !== 'connected' && state.phase !== 'advanced-by-other') return 'notReady'
    if (state.phase === 'advanced-by-other' && binding.inspect(source.projectId).confirmation === null) return 'advancedByOther'
    const attempt = read(source.projectId, source.sessionId).attempt
    if (attempt?.state === 'running') return 'busy'
    if (!allowAttempt && attempt && (attempt.state === 'unresolved' || attempt.state === 'not-published' || attempt.state === 'finishable')) return 'stillUnresolved'
    if (effectiveOf(recordOf(source.projectId)) === null) return 'notReady'
    return null
  }

  function saveFresh(source: VersionSource, allowAttempt: boolean): Promise<void> | null {
    const blocked = startable(source, allowAttempt)
    if (blocked) return refuse(source, blocked)
    // D28: a source IFC over the limit is refused BEFORE composing (its real byte length, no composition, no condensed view). Only versioned storage is limited, never «Save IFC».
    if (source.sourceSize() > MAX_VERSION_BYTES) return refuse(source, 'tooLarge')
    // ONE composition per click, taken now, synchronously
    let snapshot: Snapshot | null
    try {
      snapshot = source.compose()
    } catch (error) {
      console.error('Could not compose the version:', error)
      return refuse(source, 'composeFailed')
    }
    if (snapshot === null) return refuse(source, 'noProject')
    if (snapshot.data.length > MAX_VERSION_BYTES) return refuse(source, 'tooLarge')
    const effective = effectiveOf(recordOf(source.projectId))
    if (effective === null) return refuse(source, 'notReady')
    const head = binding.getState(source.projectId).head
    const first: Attempt = {
      attemptId: newAttemptId(),
      sessionId: source.sessionId,
      projectId: source.projectId,
      binding: effective,
      expectedHeadCommitId: head ? head.commitId : null,
      snapshotHash: '',
      snapshotSize: snapshot.data.length,
      bytes: snapshot.data,
      edition: snapshot.edition,
      native: snapshot.native,
      state: 'running',
    }
    // The attempt replaces any earlier one of this project (its bytes are released with it); a double click finds it `running` and is refused
    write(source.projectId, source.sessionId, { attempt: first, notice: null, confirmingNew: false })
    return hash(first.bytes as Uint8Array).then(
      digest => {
        const attempt: Attempt = { ...first, snapshotHash: digest }
        const live = read(source.projectId, source.sessionId).attempt
        // The attempt may have been dropped while the hash was computed (another session, project or binding): nothing is called
        if (live?.attemptId !== first.attemptId) return
        write(source.projectId, source.sessionId, { attempt })
        return launch(attempt)
      },
      error => {
        console.error('Could not hash the version:', error)
        setAttempt(first, { state: 'discarded' }, { notice: { key: 'composeFailed', tone: 'error' } })
      }
    )
  }

  function saveVersion(source: VersionSource): Promise<void> | null {
    return saveFresh(source, false)
  }
  function saveNew(source: VersionSource): Promise<void> | null {
    return saveFresh(source, true)
  }
  function retrySame(source: VersionSource): Promise<void> | null {
    const blocked = startable(source, true)
    if (blocked) return refuse(source, blocked)
    const entry = read(source.projectId, source.sessionId)
    const old = entry.attempt
    if (!old || (old.state !== 'not-published' && old.state !== 'finishable') || old.bytes === null) return refuse(source, 'notReady')
    if (old.state === 'finishable') {
      // H1: the proof came from a check. Finishing is offered only while HEAD is still exactly what the attempt followed (none yet for a first save); otherwise nothing is written and
      // the attempt goes back to «not confirmed». The controller and the version store repeat their own checks: only the SAME commit is ever finished.
      const head = binding.getState(source.projectId).head
      if ((head ? head.commitId : null) !== old.expectedHeadCommitId) {
        setAttempt(old, { state: 'unresolved' }, { notice: { key: 'stillUnresolved', tone: 'warn' } })
        return null
      }
    }
    const attempt: Attempt = { ...old, state: 'running' }
    write(source.projectId, source.sessionId, { attempt, notice: null, confirmingNew: false })
    // The same bytes, the same hash: idempotent in the version store (`unchanged` if it was already there)
    return launch(attempt)
  }
  function askNew(source: VersionSource, ask: boolean): void {
    write(source.projectId, source.sessionId, { confirmingNew: ask })
  }

  // §5.6 step 3: check, read-only, whether the attempt was published
  function checkAttempt(source: VersionSource): Promise<void> | null {
    const blocked = gate(source)
    if (blocked) return refuse(source, blocked)
    const entry = read(source.projectId, source.sessionId)
    const attempt = entry.attempt
    if (!attempt || (attempt.state !== 'unresolved' && attempt.state !== 'not-published' && attempt.state !== 'finishable') || attempt.bytes === null) return refuse(source, 'notReady')
    if (entry.checking) return refuse(source, 'busy')
    write(source.projectId, source.sessionId, { checking: true, notice: null })
    return (async () => {
      try {
        const opened = await binding.open(source.projectId)
        if (!sameContext(attempt)) {
          setAttempt(attempt, { state: 'discarded' }, { checking: false })
          return
        }
        const diagnosed = await binding.diagnose(source.projectId, { mode: 'chain' })
        if (!sameContext(attempt)) {
          setAttempt(attempt, { state: 'discarded' }, { checking: false })
          return
        }
        // `open` refused or stale, or the diagnosis could not be made: nothing is concluded
        const judged: ReturnType<typeof judgeAttempt> = opened.ok && !opened.stale && diagnosed.ok ? judgeAttempt(diagnosed.report, attempt, durability.clientId) : { verdict: 'unresolved', found: null }
        if (judged.verdict === 'finishable') {
          setAttempt(attempt, { state: 'finishable' }, { checking: false, notice: { key: 'finishable', tone: 'warn' } })
          return
        }
        if (judged.verdict === 'published' && judged.found) {
          const binding_ = effectiveOf(recordOf(attempt.projectId))
          if (binding_) {
            const baseline: VersionBaseline = { sessionId: attempt.sessionId, edition: attempt.edition, binding: binding_, generation: judged.found.generation, commitId: judged.found.commitId }
            setAttempt(attempt, { state: 'published' }, { baseline, checking: false, notice: { key: 'published', tone: 'ok', values: { generation: String(judged.found.generation) } } })
            return
          }
        }
        if (judged.verdict === 'not-published') {
          setAttempt(attempt, { state: 'not-published' }, { checking: false, notice: { key: 'notPublished', tone: 'warn' } })
          return
        }
        setAttempt(attempt, { state: 'unresolved' }, { checking: false, notice: { key: judged.pendingFound ? 'pendingBlocked' : 'stillUnresolved', tone: 'warn' } })
      } catch (error) {
        console.error('Could not check the folder:', error)
        setAttempt(attempt, { state: 'unresolved' }, { checking: false, notice: { key: 'stillUnresolved', tone: 'warn' } })
      }
    })()
  }

  function describe(source: VersionSource, supported: boolean): VersionedFolder {
    const state = binding.getState(source.projectId)
    const entry = read(source.projectId, source.sessionId)
    const inspected = binding.inspect(source.projectId)
    const baselineOk = baselineValid(entry.baseline, { sessionId: source.sessionId, edition: source.edition, record: inspected.record, headCommitId: state.head?.commitId ?? null })
    // HEAD newer than what this browser last saw, written by this browser, with no attempt of this session to explain it (§5.6 point 5)
    const lastSeen = inspected.record?.lastSeen ?? null
    const interrupted = state.head !== null && durability.clientId !== null && state.head.clientId === durability.clientId && state.head.generation > (lastSeen?.generation ?? 0)
    // The registry's durability RIGHT NOW: it can turn false in the middle of a session (§5.7 b)
    const durable = durability.durable === true ? durableNow() : durability.durable
    const view = cardView({ supported, projectId: source.projectId, canCompose: source.canCompose, durable, state, hasConfirmation: inspected.confirmation !== null, baselineOk, entry, interrupted })
    return { view, entry }
  }

  return {
    describe,
    subscribe: listener => (listeners.add(listener), () => void listeners.delete(listener)),
    tick: () => tick,
    entry: read,
    durability: () => durability,
    activate,
    isCurrent,
    choose,
    reconnect,
    check,
    adopt: simple(projectId => binding.confirmAdoption(projectId, { confirmed: true }), 'adopted'),
    planMigration,
    confirmMigration,
    confirmAdvance: simple(projectId => binding.confirmAdvance(projectId, { confirmed: true }), 'confirmedAdvance'),
    saveVersion,
    checkAttempt,
    retrySame,
    askNew,
    saveNew,
  }
}

// What a refusal or a failure of the controller says to the person (§5.2). Prudent: «nothing was saved» is not claimed from a plain failure.
export function noticeOfFailure(result: Pick<OpResult, 'status' | 'code'>): Notice {
  const code = result.code ?? ''
  switch (result.status) {
    case 'unknown':
      return { key: 'unknown', tone: 'error' }
    case 'conflict':
    case 'head-moved':
    case 'needs-confirmation':
      return { key: 'advancedByOther', tone: 'warn' }
    case 'denied':
      return { key: 'permissionDenied', tone: 'warn' }
    case 'needs-permission':
      return { key: 'permissionNeeded', tone: 'warn' }
    case 'blocked':
    case 'not-ready':
      return { key: 'blocked', tone: 'warn', values: { code } }
    case 'too-large':
      return { key: 'tooLarge', tone: 'warn' }
    case 'busy':
      return { key: 'busy', tone: 'info' }
    default:
      return { key: 'failed', tone: 'error', values: { code: code || result.status } }
  }
}
