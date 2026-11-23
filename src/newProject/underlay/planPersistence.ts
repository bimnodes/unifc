// D-C1 — what becomes of each plan reference of the open project, and what may be said about it. No screen here: the editor draws these states.
//
// The three things that must never be confused:
//   memory          the file is used during this session only; nothing was stored (over the persistence budget, no room, the backup gate closed, an error). Reopening asks for it again.
//   bytes-verified  the bytes of this revision are stored in this browser and were read back and compared with their hash. The IFC may still not say so: it has to be SAVED.
//   ifc-saved       the bytes are verified AND the saved IFC declares their hash for the reference. Only this is «saved».
//
// A file is never associated with a reference because of its NAME (or its Identification alone): a reference expects a hash, and bytes are used only when they have it. A file that does not
// (a legacy candidate, a file chosen by hand, a file that changed after it was attached) is OFFERED and used only after the person confirms; confirming stores the bytes first and the IFC fix
// (`writePlanIdentity`) is the editor's next, explicit edit.

import { newGuid } from '../../ifcGuid.ts'
import type { GateStatus } from './backup/planGuarantee.ts'
import { recallLegacyPlan, recallPlanCandidates, recallPlanVersion, snapshotPlan, storePlan, type PlanSnapshot } from './planStore.ts'
import { newPlanKey } from './planKeys.ts'

export type PlanReason = 'over-budget' | 'quota' | 'gate-closed' | 'unreadable' | 'store-failed' | 'no-hash' | 'invalid-key' | 'ifc-fix-failed'

export type PlanState =
  | { kind: 'checking' }
  | { kind: 'verified'; file: File; sha256: string }
  | { kind: 'session'; file: File; reason: PlanReason; message?: string }
  | { kind: 'missing' }
  | { kind: 'damaged' }
  // `gateClosed`: the person confirmed it but the older plans are not backed up yet, so nothing was stored: the offer stays and the backup is asked for
  | { kind: 'legacy-candidate'; file: File; sha256: string; gateClosed?: true }
  | { kind: 'different'; file: File; sha256: string; expected: string; gateClosed?: true }

export type PersistLevel = 'memory' | 'bytes-verified' | 'ifc-saved'

export interface PersistDeps {
  projectId: string
  gate: { check: (options?: { deep?: boolean }) => Promise<GateStatus> }
  newIdentification?: () => string
}

export interface PlanRefLike {
  identification: string
  sha256: string
  name: string
  // Another reference of the same project has the same file name: the old record by name (one per name) cannot be attributed to this one, so it is not even offered
  sharedName?: boolean
}

// The file that can be shown: verified bytes, or a session file. Nothing that is only offered.
export const usableFile = (state: PlanState | undefined): File | undefined => (state && (state.kind === 'verified' || state.kind === 'session') ? state.file : undefined)

export function persistLevel(state: PlanState | undefined, ifcSaved: boolean): PersistLevel | null {
  if (!state) return null
  if (state.kind === 'session') return 'memory'
  if (state.kind === 'verified') return ifcSaved ? 'ifc-saved' : 'bytes-verified'
  return null
}

// The state of a file that could not be stored: the file is still used for the session, and the reason is kept to be told
function sessionOf(file: File, reason: PlanReason, message?: string): PlanState {
  return { kind: 'session', file, reason, message }
}

// Stores a snapshot under (project, Identification, hash) if the backup gate is open, and says what happened. NEVER throws and never says «stored» without the read-back.
export async function persistSnapshot(deps: PersistDeps, identification: string, snapshot: PlanSnapshot, file: File): Promise<PlanState> {
  if (!newPlanKey(deps.projectId, identification, snapshot.sha256)) return sessionOf(file, 'invalid-key')
  const gate = await deps.gate.check()
  if (!gate.open) return sessionOf(file, 'gate-closed', gate.reason)
  const stored = await storePlan(deps.projectId, identification, snapshot)
  if (!stored.ok) return sessionOf(file, stored.code === 'quota' ? 'quota' : 'store-failed', stored.message)
  return { kind: 'verified', file, sha256: snapshot.sha256 }
}

// A reference, when the project is opened or a plan was just attached. `sessionFile` is a file the journey (or the person) has in hand for it.
export async function resolveReference(deps: PersistDeps, ref: PlanRefLike, sessionFile?: File): Promise<PlanState> {
  if (sessionFile) {
    const shot = await snapshotPlan(sessionFile)
    if (!shot.ok) return sessionOf(sessionFile, shot.code === 'over-budget' ? 'over-budget' : shot.code === 'quota-low' ? 'quota' : 'unreadable', shot.message)
    // No hash declared: this IFC does not say which bytes it means, so nothing is stored under a reference that cannot name them
    if (!ref.sha256) return sessionOf(sessionFile, 'no-hash')
    // The file changed after it was attached: it is not what the IFC declares, and it is not adopted on its own
    if (shot.snapshot.sha256 !== ref.sha256) return { kind: 'different', file: sessionFile, sha256: shot.snapshot.sha256, expected: ref.sha256 }
    return persistSnapshot(deps, ref.identification, shot.snapshot, sessionFile)
  }
  if (ref.sha256 && ref.identification) {
    const recalled = await recallPlanVersion(deps.projectId, ref.identification, ref.sha256)
    if (recalled.status === 'verified') return { kind: 'verified', file: recalled.file, sha256: recalled.sha256 }
    if (recalled.status === 'damaged') return { kind: 'damaged' }
    return { kind: 'missing' }
  }
  // No hash (a file of before D-C1, or one whose plan was never hashed). If the browser holds EXACTLY ONE stored revision for the Identification (a plan restored from a package, say) it is a
  // candidate; several are not guessed between. Otherwise the old record by name, if any, is a candidate. A candidate is only offered, never used until the person confirms.
  if (ref.identification) {
    const stored = await recallPlanCandidates(deps.projectId, ref.identification)
    if (stored.status === 'ok' && stored.files.length === 1) return { kind: 'legacy-candidate', file: stored.files[0].file, sha256: stored.files[0].sha256 }
  }
  if (ref.sharedName) return { kind: 'missing' }
  const legacy = await recallLegacyPlan(deps.projectId, ref.name)
  if (legacy.status === 'found') return { kind: 'legacy-candidate', file: legacy.file, sha256: legacy.sha256 }
  return { kind: 'missing' }
}

// A file the person chose for a reference. The same hash as declared: it is the plan (and is stored). Another: it is offered, not adopted. Over the budget: used for the session, the IFC unchanged.
export async function offerFile(deps: PersistDeps, ref: PlanRefLike, file: File): Promise<PlanState> {
  const shot = await snapshotPlan(file)
  if (!shot.ok) return sessionOf(file, shot.code === 'over-budget' ? 'over-budget' : shot.code === 'quota-low' ? 'quota' : 'unreadable', shot.message)
  if (ref.sha256 && ref.identification && shot.snapshot.sha256 === ref.sha256) return persistSnapshot(deps, ref.identification, shot.snapshot, file)
  return { kind: 'different', file, sha256: shot.snapshot.sha256, expected: ref.sha256 }
}

export interface IdentityFix {
  sha256: string
  identification?: string
}

export type AdoptResult = { ok: true; state: PlanState; fix: IdentityFix } | { ok: false; state: PlanState }

// The person confirmed an offered file (a legacy candidate, another revision, a file that changed). The bytes are read AGAIN and must still be the ones that were offered; they are stored first
// (backup gate permitting) and only then is the IFC fix returned for the editor to apply. If they cannot be stored, nothing about the IFC changes and the file is used for the session.
export async function adoptOffered(deps: PersistDeps, ref: PlanRefLike, offeredState: { kind: 'legacy-candidate' | 'different'; file: File; sha256: string }): Promise<AdoptResult> {
  // What it was before (so it can be offered again): a legacy candidate, or another revision of a reference that declares a hash
  const offered = {
    file: offeredState.file,
    sha256: offeredState.sha256,
    kind: (sha256: string, reference: PlanRefLike): Extract<PlanState, { kind: 'legacy-candidate' | 'different' }> => (offeredState.kind === 'legacy-candidate' ? { kind: 'legacy-candidate', file: offeredState.file, sha256 } : { kind: 'different', file: offeredState.file, sha256, expected: reference.sha256 }),
  }
  const shot = await snapshotPlan(offered.file)
  if (!shot.ok) return { ok: false, state: sessionOf(offered.file, shot.code === 'over-budget' ? 'over-budget' : shot.code === 'quota-low' ? 'quota' : 'unreadable', shot.message) }
  if (shot.snapshot.sha256 !== offered.sha256) return { ok: false, state: { kind: 'different', file: offered.file, sha256: shot.snapshot.sha256, expected: offered.sha256 } }
  // A reference of an older file has no Identification: one is made now, once, and written with the hash
  const identification = ref.identification || (deps.newIdentification ?? newGuid)()
  const state = await persistSnapshot(deps, identification, shot.snapshot, offered.file)
  if (state.kind !== 'verified') {
    // The backup gate is closed: the offer is NOT lost (the person asked for it and will confirm again once the backup is done); anything else leaves the file in the session
    if (state.kind === 'session' && state.reason === 'gate-closed') return { ok: false, state: { ...offered.kind(shot.snapshot.sha256, ref), gateClosed: true } }
    return { ok: false, state }
  }
  return { ok: true, state, fix: { sha256: shot.snapshot.sha256, ...(ref.identification ? {} : { identification }) } }
}
