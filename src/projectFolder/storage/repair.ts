// P1-04d-2 — `planRepair()` and `repair()`: three controlled repairs of a HEAD slot, and nothing else.
//
//   R1  a HEAD slot that is damaged (or both slots empty/absent with several versions): rewrite THAT slot to point at the only recoverable version
//   R2  a commit that was written and never published (an interrupted save): publish it in the inactive slot. This can REPLACE the previous
//       valid HEAD, so it is backed up like any other replacement.
//   R3  a first save that was never published (one commit of generation 1, no valid slot): write the first slot
//
// What this module never does: resolve forks, delete, move or rename anything, touch a blob or a commit, write outside `recovery/<planId>/`
// and the one slot of the plan, or run without an explicit confirmation equal to the plan id. Everything it writes is a NEW file, except the
// slot, which is replaced atomically AFTER its original bytes were backed up and read back.
//
// `planRepair` is pure (no storage at all). `repair` re-runs `recover` under the lock, re-derives the plan from what it finds and writes only
// if that is exactly the confirmed plan; it reports success only when a second `recover` verifies HEAD, the commit, the blob and the whole chain.
//
// LIMITS, stated plainly: Web Locks (`bestLocks()`) serialize repairs and saves of ONE browser profile. Neither the lock nor the fingerprint
// give exclusion between different browsers or computers: another process can change the folder between the check and the write (the
// adapter has no compare-and-swap). A `repaired` is a logical confirmation (L1) at the moment of the second read; a later write by someone
// else can contradict it, and the bytes of a slot that someone else replaced after the backup are not preserved.

import { canonicalBytes } from './canonicalJson.ts'
import { SLOT_FILES, encodeSlot, type SlotName } from './commitFormat.ts'
import { toHex, type StorageAdapter, type StorageErrorCode } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { readOnly } from './readOnly.ts'
import { RECOVER_REPORT_FORMAT, SLOT_DIGEST_MAX_BYTES, recover, type RecoverReport, type SlotStatus } from './recover.ts'
import { sha256 } from './sha256.ts'

export const REPAIR_PLAN_FORMAT = 1
export const RECOVERY_ROOT = 'recovery'
// The largest slot file that is backed up
export const BACKUP_MAX_BYTES = SLOT_DIGEST_MAX_BYTES

export type RepairAction = 'R1' | 'R2' | 'R3'

export interface SlotObservation {
  status: SlotStatus
  size: number | null
  digest: string | null
  generation: number | null
  commit: string | null
}

export interface RepairPlan {
  format: typeof REPAIR_PLAN_FORMAT
  // SHA-256 of the canonical plan without this field: the confirmation must be equal to it
  planId: string
  mode: 'chain'
  projectId: string
  // The fingerprint of the `recover` report this plan was made from
  basedOn: string
  action: RepairAction
  // The version the plan makes official: the only recoverable one
  selection: string
  target: SlotName
  // What the plan assumes about HEAD and about both slots right now
  precondition: {
    head: { state: 'none' | 'official' | 'unknown'; reason: string | null; generation: number | null; commitId: string | null }
    slots: { a: SlotObservation; b: SlotObservation }
  }
  // What it will leave: the bytes of the slot to write are deterministic, so their digest is known
  expected: { slot: SlotName; generation: number; commitId: string; slotDigest: string; slotSize: number }
  // What is saved before the slot is touched: 'bytes' (a copy), 'empty' or 'absent' (nothing to copy; the journal records it)
  backup: { kind: 'bytes' | 'empty' | 'absent'; size: number | null; digest: string | null }
  // Structured, for whoever shows it to the person; part of the plan id
  preview: RepairPreview
}

export interface RepairPreview {
  action: RepairAction
  before: { headState: string; headReason: string | null; officialGeneration: number | null; slots: { a: PreviewSlot; b: PreviewSlot } }
  after: { officialGeneration: number; commitId: string; ref: { hash: string; size: number }; slots: { a: PreviewSlot; b: PreviewSlot } }
  writes: { path: string; effect: 'create' | 'replace'; bytes: number }[]
  // The files created before anything is replaced (`{planId}` and `{attempt}` are filled in at execution)
  backups: { path: string; copiesFrom: string | null }[]
  // What is never touched
  untouched: string[]
}
interface PreviewSlot {
  status: SlotStatus
  generation: number | null
  commit: string | null
}

export interface Refusal {
  code: string
  message: string
}
export type PlanResult = { ok: true; plan: RepairPlan } | { ok: false; refusals: Refusal[] }

const other = (slot: SlotName): SlotName => (slot === 'a' ? 'b' : 'a')
const observe = (report: RecoverReport, name: SlotName): SlotObservation => {
  const slot = report.slots.find(item => item.name === name)
  return slot ? { status: slot.status, size: slot.size, digest: slot.digest, generation: slot.generation, commit: slot.commit } : { status: 'absent', size: null, digest: null, generation: null, commit: null }
}

// ---- planRepair: pure ----------------------------------------------------------------------------------------------------------

export async function planRepair(report: RecoverReport, selection: { commitId: string }): Promise<PlanResult> {
  const refusals: Refusal[] = []
  const refuse = (code: string, message: string) => {
    if (!refusals.some(item => item.code === code)) refusals.push({ code, message })
  }

  if (typeof report !== 'object' || report === null || report.format !== RECOVER_REPORT_FORMAT) return { ok: false, refusals: [{ code: 'invalid-report', message: 'not a recover report this version understands' }] }
  if (typeof selection !== 'object' || selection === null || typeof selection.commitId !== 'string') refuse('invalid-selection', 'the version to make official must be named')

  // Only a complete, verified, unambiguous diagnosis of the whole chain can be repaired. An observation made in 'head' mode never can.
  if (report.mode !== 'chain' || !report.chainVerified) refuse('not-chain-verified', "only a 'chain' diagnosis, with the chain verified down to the origin, can be repaired")
  if (!report.complete) refuse('incomplete', 'some of the folder could not be read')
  for (const blocker of report.repairBlockers) refuse(blocker, `repair is blocked: ${blocker}`)
  if (report.ambiguous) refuse('ambiguous', 'more than one branch or project')
  if (report.projectId === null) refuse('no-project', 'no single project was analysed')
  const candidate = report.candidate
  if (candidate === null) refuse('no-candidate', 'there is not exactly one recoverable version')
  if (candidate && typeof selection?.commitId === 'string' && selection.commitId !== candidate.commitId) refuse('selection-not-candidate', 'only the single recoverable version can be selected')
  if (refusals.length > 0 || candidate === null || report.projectId === null) return { ok: false, refusals }

  // Which of the three repairs, if any
  const head = report.head
  let action: RepairAction | null = null
  let target: SlotName = 'a'
  if (head.state === 'none') refuse('nothing-to-repair', 'no version has ever been saved here')
  else if (head.state === 'official') {
    if (head.pending.length === 0) refuse(candidate.isOfficial ? 'nothing-to-repair' : 'unsupported-situation', candidate.isOfficial ? 'HEAD is official and nothing is pending' : 'the only recoverable version is older than the official one: that would be a rollback, which is not a repair this version makes')
    else if (head.pending.length > 1) refuse('several-pending', 'more than one unpublished commit')
    else if (head.pending[0].id !== candidate.commitId || candidate.isOfficial) refuse('unsupported-situation', 'the recoverable version is not the unpublished commit of the official one')
    else {
      action = 'R2'
      target = other(head.slot as SlotName)
    }
  } else if (head.reason === 'damaged-slot') {
    const damaged = report.slots.filter(slot => slot.status === 'invalid' || slot.status === 'oversized')
    if (damaged.length !== 1) refuse('two-damaged-slots', 'both HEAD slots are damaged: not a repair this version makes')
    else {
      action = 'R1'
      target = damaged[0].name
    }
  } else if (head.reason === 'no-valid-head') {
    action = candidate.generation === 1 && report.versions.length === 1 ? 'R3' : 'R1'
    target = 'a'
  } else refuse('unsupported-head-state', `HEAD is ${head.reason}: not a state a repair of R1-R3 addresses`)
  if (action === null) return { ok: false, refusals }

  // After the write, HEAD must read as the selected version: the slot that stays must not outrank it, nor disagree with it
  const staying = observe(report, other(target))
  if (staying.status === 'valid') {
    if ((staying.generation as number) > candidate.generation) refuse('would-not-publish', 'the other slot points at a newer generation: the write would not make the selected version official')
    else if (staying.generation === candidate.generation && staying.commit !== candidate.commitId) refuse('would-not-publish', 'the other slot points at another commit of the same generation')
  } else if (staying.status !== 'absent' && staying.status !== 'empty') refuse('would-not-publish', `the other slot is ${staying.status}`)
  const before = observe(report, target)
  if (before.size !== null && before.size > BACKUP_MAX_BYTES) refuse('backup-too-large', `the slot to replace is ${before.size} bytes: it cannot be backed up`)
  if (before.size !== null && before.size > 0 && before.digest === null) refuse('backup-too-large', 'the bytes of the slot to replace could not be digested')
  if (refusals.length > 0) return { ok: false, refusals }

  const slot = await encodeSlot({ projectId: report.projectId, generation: candidate.generation, commit: candidate.commitId })
  const slotDigest = await sha256(slot.bytes)
  const backupKind: RepairPlan['backup']['kind'] = before.status === 'absent' ? 'absent' : before.size === 0 ? 'empty' : 'bytes'
  const preview = (name: SlotName): PreviewSlot => ({ status: name === target ? 'valid' : observe(report, name).status, generation: name === target ? candidate.generation : observe(report, name).generation, commit: name === target ? candidate.commitId : observe(report, name).commit })
  const previewBefore = (name: SlotName): PreviewSlot => ({ status: observe(report, name).status, generation: observe(report, name).generation, commit: observe(report, name).commit })

  const body = {
    format: REPAIR_PLAN_FORMAT,
    mode: 'chain' as const,
    projectId: report.projectId,
    basedOn: report.fingerprint,
    action,
    selection: candidate.commitId,
    target,
    precondition: { head: { state: head.state, reason: head.reason, generation: head.generation, commitId: head.commitId }, slots: { a: observe(report, 'a'), b: observe(report, 'b') } },
    expected: { slot: target, generation: candidate.generation, commitId: candidate.commitId, slotDigest, slotSize: slot.bytes.length },
    backup: { kind: backupKind, size: before.size, digest: before.digest },
    preview: {
      action,
      before: { headState: head.state, headReason: head.reason, officialGeneration: head.state === 'official' ? head.generation : null, slots: { a: previewBefore('a'), b: previewBefore('b') } },
      after: { officialGeneration: candidate.generation, commitId: candidate.commitId, ref: { hash: candidate.ref.hash, size: candidate.ref.size }, slots: { a: preview('a'), b: preview('b') } },
      writes: [{ path: SLOT_FILES[target], effect: backupKind === 'absent' ? ('create' as const) : ('replace' as const), bytes: slot.bytes.length }],
      backups: [{ path: `${RECOVERY_ROOT}/{planId}/plan.{attempt}.json`, copiesFrom: null }, ...(backupKind === 'bytes' ? [{ path: `${RECOVERY_ROOT}/{planId}/${SLOT_FILES[target]}.{attempt}.bak`, copiesFrom: SLOT_FILES[target] }] : [])],
      untouched: ['blobs', 'commits', SLOT_FILES[other(target)]],
    } satisfies RepairPreview,
  }
  const planId = await sha256(canonicalBytes(body))
  return { ok: true, plan: { ...body, planId } as RepairPlan }
}

// The plan id must be the digest of the rest: a plan that was edited is not a plan
async function planIsIntact(plan: unknown): Promise<boolean> {
  if (typeof plan !== 'object' || plan === null) return false
  const candidate = plan as Record<string, unknown>
  if (candidate.format !== REPAIR_PLAN_FORMAT || typeof candidate.planId !== 'string' || !/^[0-9a-f]{64}$/.test(candidate.planId)) return false
  if (candidate.mode !== 'chain' || typeof candidate.projectId !== 'string' || typeof candidate.basedOn !== 'string' || typeof candidate.selection !== 'string') return false
  if (candidate.action !== 'R1' && candidate.action !== 'R2' && candidate.action !== 'R3') return false
  if (candidate.target !== 'a' && candidate.target !== 'b') return false
  const expected = candidate.expected as Record<string, unknown> | undefined
  if (typeof expected !== 'object' || expected === null || expected.slot !== candidate.target || typeof expected.slotDigest !== 'string' || expected.commitId !== candidate.selection) return false
  const { planId, ...rest } = candidate
  try {
    return (await sha256(canonicalBytes(rest))) === planId
  } catch {
    return false
  }
}

// ---- repair ----------------------------------------------------------------------------------------------------------------------

export interface RepairOptions {
  // Must be equal to `plan.planId`
  confirmed?: string
  locks?: LockProvider
  // Same default as the version store, so that repairs and saves of one project share a lock
  lockKey?: string
  newAttemptId?: () => string
  signal?: AbortSignal
}

export type RepairStatus = 'repaired' | 'already-applied' | 'not-confirmed' | 'invalid-plan' | 'stale-plan' | 'backup-failed' | 'not-repaired' | 'conflict' | 'unknown' | 'aborted'

export type RepairResult =
  | {
      ok: true
      status: 'repaired' | 'already-applied'
      planId: string
      generation: number
      commitId: string
      // The write reported an error and the second read still found the repair published
      recoveredAfterError: boolean
      // Where the copies were written (null: nothing to copy, the journal says why)
      journal: string | null
      backup: string | null
      resultJournal: 'written' | 'failed' | 'not-written'
    }
  | {
      ok: false
      // not-confirmed / invalid-plan / stale-plan / aborted: nothing was written ·
      // backup-failed / not-repaired: the slot was not replaced (journal or backup files may exist) ·
      // conflict: a second read verifiably shows another state · unknown: it could not be verified, the slot may or may not have been replaced
      status: Exclude<RepairStatus, 'repaired' | 'already-applied'>
      planId: string | null
      code: StorageErrorCode | 'refused' | null
      message: string
      refusals: Refusal[]
      resultJournal: 'written' | 'failed' | 'not-written'
    }

function randomAttemptId(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return toHex(bytes)
}

const same = (x: Uint8Array, y: Uint8Array): boolean => x.length === y.length && x.every((byte, index) => byte === y[index])

export async function repair(adapter: StorageAdapter, plan: RepairPlan, options: RepairOptions = {}): Promise<RepairResult> {
  const locks = options.locks ?? bestLocks()
  const lockKey = options.lockKey ?? 'versionstore'
  const newAttemptId = options.newAttemptId ?? randomAttemptId
  const stop = { resultJournal: 'not-written' as const }
  const failure = (status: Extract<RepairResult, { ok: false }>['status'], message: string, extra: Partial<Extract<RepairResult, { ok: false }>> = {}): RepairResult => ({
    ok: false,
    status,
    planId: typeof plan === 'object' && plan !== null && typeof plan.planId === 'string' ? plan.planId : null,
    code: null,
    refusals: [],
    ...stop,
    message,
    ...extra,
  })

  // Nothing is read or written before the plan is intact and the confirmation is the plan id
  if (!(await planIsIntact(plan))) return failure('invalid-plan', 'the plan is not intact (its id is not the digest of its content)')
  if (options.confirmed !== plan.planId) return failure('not-confirmed', 'an explicit confirmation equal to the plan id is required')
  const slotBytes = await encodeSlot({ projectId: plan.projectId, generation: plan.expected.generation, commit: plan.expected.commitId }).catch(() => null)
  if (!slotBytes || (await sha256(slotBytes.bytes)) !== plan.expected.slotDigest) return failure('invalid-plan', 'the slot the plan would write is not the one it describes')

  const target = SLOT_FILES[plan.target]
  const base = `${RECOVERY_ROOT}/${plan.planId}`

  // A file that is new, written and read back: or nothing
  async function createVerified(path: (attempt: string) => string, bytes: Uint8Array): Promise<{ ok: true; path: string } | { ok: false; code: StorageErrorCode }> {
    let code: StorageErrorCode = 'io-error'
    for (let tries = 0; tries < 3; tries++) {
      const where = path(newAttemptId())
      const created = await adapter.createIfAbsent(where, bytes)
      if (created.ok && !created.value.created) continue
      if (!created.ok) code = created.code
      // Whatever the write reported, the read decides
      const back = await adapter.read(where, { maxBytes: bytes.length + 1 })
      if (back.ok && same(back.value, bytes)) return { ok: true, path: where }
      // The error the write reported is the more informative one; a read that failed after a write that succeeded is the error otherwise
      if (created.ok) code = back.ok ? 'io-error' : back.code
      return { ok: false, code }
    }
    return { ok: false, code }
  }

  return locks.run(`${lockKey}:head`, async (): Promise<RepairResult> => {
    // ---- Step 3: look again, under the lock
    const first = await recover(readOnly(adapter), { projectId: plan.projectId, mode: 'chain', signal: options.signal })
    if (!first.ok) return failure(first.code === 'aborted' ? 'aborted' : 'unknown', first.message)
    const seen = first.report

    // Already applied and verified: nothing to write, whatever else changed since (the fingerprint is not asked)
    if (satisfies(seen, plan)) {
      return { ok: true, status: 'already-applied', planId: plan.planId, generation: plan.expected.generation, commitId: plan.expected.commitId, recoveredAfterError: false, journal: null, backup: null, resultJournal: 'not-written' }
    }
    // Not verifiable: neither ready nor stale
    if (!seen.complete) return failure('unknown', 'the folder could not be read completely: nothing was written and the state is not verified', { refusals: [{ code: 'incomplete', message: 'recover is incomplete' }] })
    // Ready only if the plan derived from what is there now IS this plan (same fingerprint, same project, same HEAD and slots)
    const again = await planRepair(seen, { commitId: plan.selection })
    if (!again.ok) return failure('stale-plan', 'the folder is no longer in the state the plan was made for: nothing was written', { refusals: again.refusals })
    if (again.plan.planId !== plan.planId) return failure('stale-plan', 'the folder is not in the state the plan was made for (the fingerprint, HEAD or the slots differ): nothing was written')

    // ---- Step 4: the journal and the backup, each written and read back BEFORE the slot is touched
    const journalBytes = canonicalBytes({ format: 1, kind: 'repair-plan', planId: plan.planId, plan })
    const journal = await createVerified(attempt => `${base}/plan.${attempt}.json`, journalBytes)
    if (!journal.ok) return failure('backup-failed', 'the journal could not be written and verified: the slot was not touched', { code: journal.code })

    let backupPath: string | null = null
    const current = await adapter.size(target)
    if (plan.backup.kind === 'bytes') {
      if (!current.ok) return failure('not-repaired', 'the slot to replace could not be sized: it was not touched', { code: current.code })
      if (current.value !== plan.backup.size) return failure('stale-plan', 'the slot changed after the check: it was not touched')
      const original = await adapter.read(target, { maxBytes: BACKUP_MAX_BYTES })
      if (!original.ok) return failure('backup-failed', 'the slot to replace could not be read for the backup: it was not touched', { code: original.code })
      if (original.value.length !== plan.backup.size || (plan.backup.digest !== null && (await sha256(original.value)) !== plan.backup.digest)) return failure('stale-plan', 'the slot changed after the check: it was not touched')
      const saved = await createVerified(attempt => `${base}/${target}.${attempt}.bak`, original.value)
      if (!saved.ok) return failure('backup-failed', 'the backup could not be written and verified: the slot was not touched', { code: saved.code })
      backupPath = saved.path
    } else if (plan.backup.kind === 'empty') {
      if (!current.ok) return failure('not-repaired', 'the slot to replace could not be sized: it was not touched', { code: current.code })
      if (current.value !== 0) return failure('stale-plan', 'the slot changed after the check: it was not touched')
    } else if (current.ok || current.code !== 'not-found') {
      return failure(current.ok ? 'stale-plan' : 'not-repaired', current.ok ? 'the slot appeared after the check: it was not touched' : 'the slot could not be checked: it was not touched', current.ok ? {} : { code: current.code })
    }

    // ---- Step 5: the one write
    const wrote = await adapter.writeAtomic(target, slotBytes.bytes)

    // ---- Step 6: read everything again. Only a verified HEAD, commit, blob and chain is "repaired".
    const second = await recover(readOnly(adapter), { projectId: plan.projectId, mode: 'chain' })
    let outcome: RepairResult
    if (!second.ok || !second.report.complete) {
      outcome = failure('unknown', 'the folder could not be verified after the write: the slot may or may not have been replaced', { code: wrote.ok ? null : wrote.code })
    } else if (satisfies(second.report, plan)) {
      outcome = { ok: true, status: 'repaired', planId: plan.planId, generation: plan.expected.generation, commitId: plan.expected.commitId, recoveredAfterError: !wrote.ok, journal: journal.path, backup: backupPath, resultJournal: 'not-written' }
    } else if (!wrote.ok && leftEmpty(second.report, plan)) {
      // A new slot file whose write was interrupted exists, empty: what the adapter documents. Nothing was published; plan again.
      outcome = failure('not-repaired', 'the slot could not be written and was left empty (what an interrupted write of a new file leaves): nothing was published, plan again', { code: wrote.code })
    } else if (unchanged(second.report, plan)) {
      outcome = failure('not-repaired', wrote.ok ? 'the slot was written but reads back as before' : 'the slot could not be written; the folder is as it was', { code: wrote.ok ? null : wrote.code })
    } else {
      outcome = failure('conflict', 'a second read shows a state that is neither the previous one nor the planned one: someone else changed the folder')
    }

    // The outcome is recorded, best effort: it never changes the outcome
    const record = canonicalBytes({ format: 1, kind: 'repair-result', planId: plan.planId, status: outcome.ok ? outcome.status : outcome.status, backup: backupPath, journal: journal.path })
    const written = await createVerified(attempt => `${base}/result.${attempt}.json`, record)
    return { ...outcome, resultJournal: written.ok ? 'written' : 'failed' }
  })
}

// HEAD, the commit, the blob and the whole chain of the planned version verify; THE slot of the plan holds exactly the planned bytes; and the
// diagnosis shows no safety blocker (another project, a fork, a future format, an ambiguity): a version that is still intact does not make a
// folder that is no longer safe to repair a successful repair
function satisfies(report: RecoverReport, plan: RepairPlan): boolean {
  if (!report.complete || !report.chainVerified || report.projectId !== plan.projectId) return false
  if (report.repairBlockers.length > 0) return false
  const head = report.head
  if (head.state !== 'official' || head.commitId !== plan.expected.commitId || head.generation !== plan.expected.generation) return false
  if (!report.versions.some(version => version.commitId === plan.expected.commitId && version.chain === 'intact' && version.blob === 'ok')) return false
  // Not "some slot": the one the plan wrote. Another slot holding the same version does not stand in for it.
  const written = observe(report, plan.target)
  return written.status === 'valid' && written.digest === plan.expected.slotDigest && written.commit === plan.expected.commitId
}

// Both slots and HEAD are exactly as the plan found them
function unchanged(report: RecoverReport, plan: RepairPlan): boolean {
  const slotsSame = (['a', 'b'] as const).every(name => {
    const was = plan.precondition.slots[name]
    const now = observe(report, name)
    return was.status === now.status && was.digest === now.digest && was.size === now.size
  })
  const was = plan.precondition.head
  return slotsSame && report.head.state === was.state && report.head.reason === was.reason && report.head.commitId === was.commitId && report.head.generation === was.generation
}

// The slot did not exist, our write failed, and an empty file is there now; the other slot and HEAD are as they were
function leftEmpty(report: RecoverReport, plan: RepairPlan): boolean {
  if (plan.precondition.slots[plan.target].status !== 'absent' || observe(report, plan.target).status !== 'empty') return false
  const staying = other(plan.target)
  const was = plan.precondition.slots[staying]
  const now = observe(report, staying)
  return was.status === now.status && was.digest === now.digest && was.size === now.size
}
