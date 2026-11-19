// P1-04c — Versions of a project: immutable commits and the transactional HEAD pointer, over the blob store.
//
// WHAT IT PROMISES, AND WHAT IT DOES NOT
//  - A save is "saved and verified" (logical confirmation, level L1) only after the six steps below, the last of which reads HEAD back
//    and finds this very commit official. It is NOT durable against a crash of the operating system (no fsync in browsers).
//  - Between writing HEAD (step 5) and verifying it (step 6) the outcome is UNKNOWN. After any failure from step 5 on, the store reads
//    HEAD again to learn whether the commit was published BEFORE reporting anything.
//  - Locks (`bestLocks()`) keep two saves of this project apart inside one tab or one browser profile. They do NOT reach another browser,
//    another computer, a sync client or another person: two writers there can race on the same HEAD slot. That is detected afterwards
//    (a fork), not prevented.
//  - It never deletes, moves, or overwrites anything except the INACTIVE HEAD slot (atomically, per file). Blobs and commits are new
//    files. Orphans (blobs, commits, empty files) are never cleaned up.
//  - `readHead` never picks a side when it is ambiguous. Choosing, repairing and falling back are recovery (P1-04d).
//
// THE SIX STEPS of `save` (nothing official changes before step 5):
//   1 write the blob (new attempt file)        2 verify the blob (read back: length and SHA-256)
//   3 write the commit (new attempt file)      4 verify the commit (read back: canonical, hash, fields)
//   5 write the INACTIVE HEAD slot             6 read HEAD back and check that this commit is the official one
//
// Not here: recovery, clean-up, migration of the manifest, the identity of folder and browser (reserved in the commit), any UI.

import { type BlobRef, type BlobStore } from './blobStore.ts'
import { SLOT_FILES, SLOT_MAX_BYTES, encodeCommit, encodeSlot, parseSlot, validateCommit, type CommitV1, type SlotName } from './commitFormat.ts'
import { createCommitStore, type CommitKey } from './commitStore.ts'
import type { StorageAdapter, StorageErrorCode } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { sha256 } from './sha256.ts'

export type SlotStatus = 'absent' | 'empty' | 'oversized' | 'invalid' | 'future-format' | 'valid'

export interface SlotView {
  status: SlotStatus
  // Only when valid
  generation?: number
  commit?: string
  projectId?: string
}

export interface PendingCommit extends CommitKey {
  parent: string | null
}

export type UnknownReason =
  | 'unreadable' // a read failed (permission, I/O): nothing can be concluded
  | 'no-valid-head' // commits exist (or a slot does) but no slot is valid: an interrupted first save, or damage
  | 'damaged-slot' // a slot holds something that is not a valid slot (not empty): it may be hiding a newer official version
  | 'slots-disagree' // both slots are valid, same generation, different commits
  | 'fork' // another valid commit shares the official generation
  | 'unrelated-newer-commit' // a newer commit that is not the child of the official one
  | 'foreign-commit' // a commit of another project in this folder
  | 'newest-unverifiable' // the newest commit's own commit file or blob is missing, corrupt or unreadable: it is NOT accepted
  | 'mixed-projects' // the two HEAD slots are valid but belong to different projects: neither is overwritten
  | 'other-project' // the folder belongs to another project than the one asked for
  | 'future-format' // a slot written by a newer UniFC

export type VerifyProblem = 'commit-missing' | 'commit-corrupt' | 'blob-missing' | 'blob-corrupt' | 'blob-too-large'

export type HeadState =
  | { state: 'none'; slots: { a: SlotView; b: SlotView } }
  | {
      state: 'official'
      slot: SlotName
      generation: number
      commitId: string
      commit: CommitV1
      ref: BlobRef
      // false only when the caller asked not to read the blob again (the save just verified it)
      blobVerified: boolean
      // Valid commits that are the child of the official one but never published: an interrupted save. Not a fork.
      pending: PendingCommit[]
      slots: { a: SlotView; b: SlotView }
    }
  | {
      state: 'unknown'
      reason: UnknownReason
      message?: string
      code?: StorageErrorCode
      problem?: VerifyProblem
      // For `newest-unverifiable`: the older slot, NOT verified and NOT chosen
      previous?: { generation: number; commit: string }
      candidates: CommitKey[]
      slots: { a: SlotView; b: SlotView }
    }

export interface ReadHeadOptions {
  // The project the caller is working on: a folder of another project is `unknown` (other-project)
  projectId?: string
  // Read the blob of the official commit and verify it (default true). Official never means "unverified" unless this is false.
  verifyBlob?: boolean
}

export type SaveOutcome = 'not-saved' | 'unknown' | 'conflict'

export type SaveCode = StorageErrorCode | 'invalid-input' | 'corrupt' | 'verify-failed' | 'head-blocked' | 'pending-commit' | 'slot-damaged' | 'head-moved' | 'aborted'

export type SaveResult =
  | {
      ok: true
      // saved: a new version is official · unchanged: the official version already holds exactly these bytes, nothing was written
      status: 'saved' | 'unchanged'
      generation: number
      commitId: string
      ref: BlobRef
      // true when a step reported an error and the commit was found published afterwards
      recoveredAfterError: boolean
    }
  | {
      ok: false
      code: SaveCode
      // not-saved: nothing official changed · unknown: it could not be checked whether HEAD was published · conflict: another commit is official
      outcome: SaveOutcome
      message?: string
      // The step that failed, 1 to 6
      step: number
      head?: HeadState
    }

export interface VersionStoreOptions {
  blobs: BlobStore
  locks?: LockProvider
  // Prefix of the lock keys; use one per project
  lockKey?: string
  appVersion?: string
  // Who writes (P1-04e): the folder's `instanceId` and this browser's `clientId`, written in every new commit. Each is null or 32 hexadecimal
  // characters; omitted means null, as in every commit made before P1-04e (those stay valid, and their chains keep verifying).
  identity?: { instanceId?: string | null; clientId?: string | null }
  // Injectable for deterministic tests
  newAttemptId?: () => string
}

export interface VersionStore {
  readHead: (options?: ReadHeadOptions) => Promise<HeadState>
  // `expectedHead` (P1-04e-3): the commit this save must follow, checked UNDER THE LOCK against the official HEAD it reads (null: no official version
  // yet). If HEAD is anything else, nothing is written (`head-moved`): it is a compare-and-swap inside this browser profile, not between browsers.
  // `signal`: checked before each step that writes (the blob, the commit, the HEAD slot): once aborted, no new step starts (`aborted`, not-saved).
  // What was already written stays: orphan blobs or commits are possible, never a changed official HEAD.
  save: (input: { projectId: string; bytes: Uint8Array; appVersion?: string; expectedHead?: string | null; signal?: AbortSignal }) => Promise<SaveResult>
}

const other = (slot: SlotName): SlotName => (slot === 'a' ? 'b' : 'a')

export function createVersionStore(adapter: StorageAdapter, options: VersionStoreOptions): VersionStore {
  const { blobs } = options
  const commits = createCommitStore(adapter, { newAttemptId: options.newAttemptId })
  const locks = options.locks ?? bestLocks()
  const lockKey = options.lockKey ?? 'versionstore'
  const defaultAppVersion = options.appVersion ?? 'unifc-dev'
  const identity = { instanceId: options.identity?.instanceId ?? null, clientId: options.identity?.clientId ?? null }
  for (const [name, value] of Object.entries(identity)) if (value !== null && !/^[0-9a-f]{32}$/.test(value)) throw new Error(`invalid identity: ${name} must be null or 32 hexadecimal characters`)

  // ---- Reading ------------------------------------------------------------------------------------------------------------

  async function readSlot(name: SlotName): Promise<{ view: SlotView; error?: StorageErrorCode }> {
    const path = SLOT_FILES[name]
    const sized = await adapter.size(path)
    if (!sized.ok) return sized.code === 'not-found' ? { view: { status: 'absent' } } : { view: { status: 'invalid' }, error: sized.code }
    if (sized.value === 0) return { view: { status: 'empty' } }
    if (sized.value > SLOT_MAX_BYTES) return { view: { status: 'oversized' } }
    const read = await adapter.read(path, { maxBytes: SLOT_MAX_BYTES })
    if (!read.ok) return read.code === 'too-large' ? { view: { status: 'oversized' } } : { view: { status: 'invalid' }, error: read.code }
    const parsed = await parseSlot(read.value)
    if (parsed.ok) return { view: { status: 'valid', generation: parsed.slot.generation, commit: parsed.slot.commit, projectId: parsed.slot.projectId } }
    return { view: { status: parsed.problem === 'future-format' ? 'future-format' : 'invalid' } }
  }

  async function readHead(readOptions: ReadHeadOptions = {}): Promise<HeadState> {
    const verifyBlob = readOptions.verifyBlob ?? true
    const [a, b] = [await readSlot('a'), await readSlot('b')]
    const slots = { a: a.view, b: b.view }
    const unknown = (reason: UnknownReason, extra: Partial<Extract<HeadState, { state: 'unknown' }>> = {}): HeadState => ({ state: 'unknown', reason, candidates: [], slots, ...extra })

    const readError = a.error ?? b.error
    if (readError) return unknown('unreadable', { code: readError, message: 'a HEAD slot could not be read' })
    if (a.view.status === 'future-format' || b.view.status === 'future-format') return unknown('future-format')

    const listed = await commits.list()
    if (!listed.ok) return unknown('unreadable', { code: listed.code, message: 'the commit directory could not be listed' })
    const candidates = listed.commits

    // An EMPTY slot is what a cut leaves; a slot with content that is not a slot is damage, and it may be hiding a newer version:
    // never choose the other slot in its place
    const damaged = (['a', 'b'] as const).filter(name => slots[name].status === 'invalid' || slots[name].status === 'oversized')
    if (damaged.length > 0) {
      const survivor = (['a', 'b'] as const).find(name => slots[name].status === 'valid')
      return unknown('damaged-slot', { candidates, message: `HEAD.${damaged[0]}.json holds something that is not a slot`, previous: survivor ? { generation: slots[survivor].generation as number, commit: slots[survivor].commit as string } : undefined })
    }

    // The valid slot(s): the newest one is the candidate for official
    const valid = (['a', 'b'] as const).filter(name => slots[name].status === 'valid')
    if (valid.length === 0) {
      const anySlotFile = (['a', 'b'] as const).some(name => slots[name].status !== 'absent')
      if (!anySlotFile && candidates.length === 0) return { state: 'none', slots }
      return unknown('no-valid-head', { candidates, message: candidates.length > 0 ? 'commits exist but no HEAD slot is valid' : 'a HEAD slot exists but none is valid' })
    }

    let top: SlotName = valid[0]
    if (valid.length === 2) {
      const [x, y] = [slots.a, slots.b]
      if (x.generation === y.generation) {
        if (x.commit !== y.commit) return unknown('slots-disagree', { candidates, message: `both slots are at generation ${x.generation} with different commits` })
      } else top = (x.generation as number) > (y.generation as number) ? 'a' : 'b'
    }
    // Two valid slots of different projects: incoherent folder. Nothing is chosen and the older slot must never be overwritten.
    if (valid.length === 2 && slots.a.projectId !== slots.b.projectId) return unknown('mixed-projects', { candidates, message: 'the two HEAD slots belong to different projects' })
    const slot = slots[top]
    const generation = slot.generation as number
    const commitId = slot.commit as string
    const lower = valid.length === 2 && slots[other(top)].generation !== generation ? { generation: slots[other(top)].generation as number, commit: slots[other(top)].commit as string } : undefined

    if (readOptions.projectId !== undefined && slot.projectId !== readOptions.projectId) return unknown('other-project', { candidates, message: 'HEAD belongs to another project' })

    // The commit the slot points at must exist and verify
    const found = await commits.get({ generation, id: commitId })
    if (!found.ok) {
      if (found.code !== 'not-found' && found.code !== 'corrupt') return unknown('unreadable', { code: found.code, candidates, message: 'the official commit could not be read' })
      return unknown('newest-unverifiable', { problem: found.code === 'not-found' ? 'commit-missing' : 'commit-corrupt', previous: lower, candidates })
    }
    const commit = found.commit
    if (commit.projectId !== slot.projectId) return unknown('newest-unverifiable', { problem: 'commit-corrupt', previous: lower, candidates, message: 'the commit belongs to another project than its slot' })

    // The blob it points at must exist and verify: a commit whose blob is missing or corrupt is NOT accepted
    let blobVerified = false
    if (verifyBlob) {
      const has = await blobs.has(commit.ifc)
      if (!has.ok) {
        if (has.code === 'too-large') return unknown('newest-unverifiable', { problem: 'blob-too-large', previous: lower, candidates })
        return unknown('unreadable', { code: has.code as StorageErrorCode, candidates, message: 'the blob of the official commit could not be read' })
      }
      if (!has.value) {
        const report = await blobs.inspect(commit.ifc)
        const missing = report.ok && report.attempts.length === 0
        return unknown('newest-unverifiable', { problem: missing ? 'blob-missing' : 'blob-corrupt', previous: lower, candidates })
      }
      blobVerified = true
    }

    // Other commits that count: the same generation (a fork), a newer one, one of another project
    const pending: PendingCommit[] = []
    for (const key of candidates) {
      if (key.generation < generation || (key.generation === generation && key.id === commitId)) continue
      const read = await commits.get(key)
      if (!read.ok) {
        // A directory name that holds nothing valid says nothing: an empty or damaged attempt, ignored
        if (read.code === 'not-found' || read.code === 'corrupt') continue
        return unknown('unreadable', { code: read.code, candidates, message: 'a commit could not be read' })
      }
      if (read.commit.projectId !== commit.projectId) return unknown('foreign-commit', { candidates, message: `commit ${key.id} belongs to another project` })
      if (key.generation === generation) return unknown('fork', { candidates, message: `two commits share generation ${generation}: ${commitId} and ${key.id}` })
      if (key.generation === generation + 1 && read.commit.parent === commitId) pending.push({ ...key, parent: read.commit.parent })
      else return unknown('unrelated-newer-commit', { candidates, message: `commit ${key.id} (generation ${key.generation}) does not descend from the official one` })
    }

    return { state: 'official', slot: top, generation, commitId, commit, ref: commit.ifc, blobVerified, pending, slots }
  }

  // ---- Saving -------------------------------------------------------------------------------------------------------------

  async function save(input: { projectId: string; bytes: Uint8Array; appVersion?: string; expectedHead?: string | null; signal?: AbortSignal }): Promise<SaveResult> {
    const refuse = (code: SaveCode, step: number, message: string, outcome: SaveOutcome = 'not-saved', head?: HeadState): SaveResult => ({ ok: false, code, outcome, step, message, head })

    if (!(input.bytes instanceof Uint8Array)) return refuse('invalid-input', 0, 'bytes must be a Uint8Array')
    // projectId and appVersion are checked with the commit format's own rules before anything is written
    const probe = validateCommit({ format: 1, projectId: input.projectId, generation: 1, parent: null, ifc: { hash: '0'.repeat(64), size: 0 }, appVersion: input.appVersion ?? defaultAppVersion, instanceId: null, clientId: null })
    if (!probe.ok) return refuse('invalid-input', 0, probe.problem === 'project-id' ? 'invalid project id' : probe.problem === 'app-version' ? 'invalid app version' : `invalid input (${probe.problem})`)
    if (input.bytes.length > blobs.maxBytes) return refuse('too-large', 0, `${input.bytes.length} bytes is over the limit of ${blobs.maxBytes}`)

    return locks.run(`${lockKey}:head`, async (): Promise<SaveResult> => {
      const head = await readHead({ projectId: input.projectId })

      // Official: build on it. None: the first version. Anything ambiguous: do not build on it.
      let generation = 1
      let parent: string | null = null
      if (head.state === 'official') {
        generation = head.generation + 1
        parent = head.commitId
      } else if (head.state === 'unknown' && head.reason !== 'no-valid-head') return refuse('head-blocked', 0, `HEAD is not official (${head.reason}): nothing was written`, 'not-saved', head)

      // Compare-and-swap inside the lock: this save follows exactly the commit it was meant to follow, or it does not run
      if (input.expectedHead !== undefined && (head.state === 'official' ? head.commitId : null) !== input.expectedHead) return refuse('head-moved', 0, 'HEAD is not the version this save was meant to follow: nothing was written', 'not-saved', head)

      // What this save WOULD be, worked out before anything is written: the refusals up to here (step 0) happen with the disk untouched; a failure from step 1 on may leave orphan blobs or commits, though never a changed official HEAD
      const planned: BlobRef = { hash: await sha256(input.bytes), size: input.bytes.length }

      // Nothing to do: the official version already holds exactly these bytes
      if (head.state === 'official' && head.ref.hash === planned.hash) return { ok: true, status: 'unchanged', generation: head.generation, commitId: head.commitId, ref: planned, recoveredAfterError: false }

      const draft: CommitV1 = { format: 1, projectId: input.projectId, generation, parent, ifc: planned, appVersion: input.appVersion ?? defaultAppVersion, instanceId: identity.instanceId, clientId: identity.clientId }
      const plannedId = (await encodeCommit(draft)).id

      // An interrupted first save (commits but no valid HEAD) is finished only with the SAME commit; a different one would be a second branch
      if (head.state === 'unknown' && !head.candidates.some(key => key.generation === 1 && key.id === plannedId)) return refuse('head-blocked', 0, 'HEAD is not valid and the commits that exist are not this one: nothing was written (recovery is P1-04d)', 'not-saved', head)
      // A commit that is the child of the official one and was never published: only the SAME commit is finished
      if (head.state === 'official' && head.pending.some(key => key.id !== plannedId)) return refuse('pending-commit', 0, 'an interrupted save left another commit for the next generation: nothing was written (recovery is P1-04d)', 'not-saved', head)

      // Steps 1 and 2: the blob, written and verified by reading it back
      if (input.signal?.aborted) return refuse('aborted', 1, 'cancelled before the first write: nothing was written', 'not-saved')
      const putBlob = await blobs.put(input.bytes)
      if (!putBlob.ok) return refuse(putBlob.code, 1, putBlob.message ?? `the blob could not be stored (${putBlob.code})`, 'not-saved')
      const ref = putBlob.ref

      const commit: CommitV1 = { ...draft, ifc: ref }

      // Steps 3 and 4: the commit, written and verified by reading it back
      if (input.signal?.aborted) return refuse('aborted', 3, 'cancelled after the blob and before the commit: the blob stays, nothing official changed', 'not-saved')
      const putCommit = await commits.put(commit)
      if (!putCommit.ok) return refuse(putCommit.code, 3, putCommit.message ?? `the commit could not be stored (${putCommit.code})`, 'not-saved')

      // Which slot: never the current one, and never over a slot that holds something that is not ours to replace
      const target: SlotName = head.state === 'official' ? other(head.slot) : head.slots.a.status === 'absent' || head.slots.a.status === 'empty' ? 'a' : head.slots.b.status === 'absent' || head.slots.b.status === 'empty' ? 'b' : 'a'
      const targetStatus = head.slots[target].status
      if (targetStatus === 'invalid' || targetStatus === 'oversized' || targetStatus === 'future-format') return refuse('slot-damaged', 5, `HEAD.${target}.json holds something that is not a slot: it is not overwritten (recovery is P1-04d)`, 'not-saved', head)

      // Step 5: the INACTIVE slot. Whatever it reports, step 6 decides: a failure here may still have published it.
      const slotBytes = (await encodeSlot({ projectId: input.projectId, generation, commit: putCommit.key.id })).bytes
      if (input.signal?.aborted) return refuse('aborted', 5, 'cancelled before HEAD was written: the blob and the commit stay, nothing official changed', 'not-saved')
      const wrote = await adapter.writeAtomic(SLOT_FILES[target], slotBytes)

      // Step 6: read HEAD back. Only finding THIS commit official is "saved and verified".
      // Full verification: HEAD, commit AND blob (the blob could have changed since step 2). "saved" is logical confirmation (L1) only, not durability.
      const after = await readHead({ projectId: input.projectId })
      if (after.state === 'official' && after.commitId === putCommit.key.id && after.generation === generation) {
        return { ok: true, status: 'saved', generation, commitId: after.commitId, ref, recoveredAfterError: !wrote.ok || putBlob.recoveredAfterError || putCommit.recoveredAfterError }
      }
      if (after.state === 'official') {
        const previousStillOfficial = head.state === 'official' ? after.commitId === head.commitId : false
        if (previousStillOfficial) return { ok: false, code: wrote.ok ? 'verify-failed' : wrote.code, outcome: 'not-saved', step: wrote.ok ? 6 : 5, message: wrote.ok ? 'HEAD was written but reads back as the previous version' : wrote.message, head: after }
        return { ok: false, code: 'head-blocked', outcome: 'conflict', step: 6, message: `another commit is official now (${after.commitId}, generation ${after.generation})`, head: after }
      }
      return { ok: false, code: wrote.ok ? 'verify-failed' : wrote.code, outcome: 'unknown', step: wrote.ok ? 6 : 5, message: 'HEAD, commit and blob could not all be verified after writing: it may or may not have been published, and it is not confirmed', head: after }
    })
  }

  return { readHead, save }
}

