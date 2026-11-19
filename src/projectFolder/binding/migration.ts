// P1-04e-2 — Migration of the folder manifest, format 1 -> 2 (plan P1-04e v0.2, §8): `planMigration()`, `migrate()` and the conservative search for
// backups that recovers an EMPTY manifest.
//
// The manifest is the only existing file, other than a HEAD slot, that this code ever replaces. So it has its own protocol, with the same shape as
// `repair`: a pure plan with a structured preview, a confirmation equal to the plan's id, two backups verified BEFORE the manifest is touched, one
// write, and a success that is only said after everything was read back.
//
//   unifc.json                                       the manifest (replaced, atomically, once)
//   unifc.json.v1                                    a readable copy of the original bytes (created if absent; if it exists and differs: stop)
//   recovery/manifest/<migrationId>/plan.<attempt>.json       the journal of the plan
//   recovery/manifest/<migrationId>/manifest-v1.<attempt>.bak the original bytes, one NEW file per attempt (128 random bits in the name)
//   recovery/manifest/<migrationId>/result.<attempt>.json     how it ended (best effort: it never changes the outcome)
//
// Nothing is deleted, moved or renamed (the adapter cannot), no existing backup is modified, and no backup is chosen for the person: with copies that
// are incompatible, contradictory or that cannot be verified the answer is `ambiguous-backups`.
//
// WHAT IT DOES NOT PROMISE. `createIfAbsent` is not exclusive between processes, so nothing here depends on it: every attempt writes its own file and
// every file is read back. The lock (`bestLocks()`) serializes one browser profile; between different browsers or computers there is NO exclusion: two
// migrators can both pass every check, both write, and each can verify successfully something that the other one's later write contradicts (each
// generates its own `instanceId`). A `migrated` is a logical confirmation (L1) at the moment of the last read, not durability and not exclusion.

import { canonicalBytes } from '../storage/canonicalJson.ts'
import { validProjectId } from '../storage/commitFormat.ts'
import { toHex, type StorageAdapter, type StorageErrorCode } from '../storage/contract.ts'
import { bestLocks, type LockProvider } from '../storage/locks.ts'
import { readOnly, type ReadOnlyStorage } from '../storage/readOnly.ts'
import { RECOVER_REPORT_FORMAT, recover, type RecoverReport } from '../storage/recover.ts'
import { sha256 } from '../storage/sha256.ts'
import { isIdentity, newIdentity } from './identity.ts'
import { MANIFEST_MAX_BYTES, classifyManifest, encodeManifestV2 } from './manifest.ts'

export const MIGRATION_PLAN_FORMAT = 1
export const MANIFEST_PATH = 'unifc.json'
export const READABLE_COPY_PATH = 'unifc.json.v1'
export const MIGRATION_ROOT = 'recovery/manifest'
const JOURNAL_MAX_BYTES = 64 * 1024

const HASH = /^[0-9a-f]{64}$/
const BACKUP_FILE = /^manifest-v1\.[0-9a-f]{32}\.bak$/
const JOURNAL_FILE = /^plan\.[0-9a-f]{32}\.json$/

const same = (x: Uint8Array, y: Uint8Array): boolean => x.length === y.length && x.every((byte, index) => byte === y[index])
const isoDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(new Date(value).getTime()) && new Date(value).toISOString() === value

// ---- Looking for backups ------------------------------------------------------------------------------------------------------------

export interface BackupCandidate {
  path: string
  origin: 'readable-copy' | 'recovery-backup'
  migrationId: string | null
  size: number | null
  digest: string | null
  // compatible: a valid format 1 manifest (and, in recovery/, a journal that says the same) · incompatible: it is something else · unreadable: it could not be read
  verdict: 'compatible' | 'incompatible' | 'unreadable'
  reason: string | null
}

export interface BackupScan {
  // Everything that had to be listed and read could be
  complete: boolean
  candidates: BackupCandidate[]
  // none: no copy at all · unique: every copy is compatible and byte-identical · ambiguous: anything else (incompatible, contradictory or unverifiable)
  verdict: 'none' | 'unique' | 'ambiguous'
  // When unique: the original bytes, verified
  source: { digest: string; size: number; bytes: Uint8Array; createdAt: string | null } | null
  // What was ignored or what made it ambiguous, for the person
  notes: string[]
}

// Locates and verifies EVERY copy that could apply: the readable copy and each backup of every attempt under recovery/manifest/. Read-only. It never
// picks one: `unique` only when all of them agree; incompatible, contradictory or unverifiable copies make it `ambiguous`. An EMPTY file in recovery/
// (what a cut leaves when a new file is being created) is ignored and noted; a non-empty file that is not what it should be is not.
export async function scanManifestBackups(storage: ReadOnlyStorage): Promise<BackupScan> {
  const candidates: BackupCandidate[] = []
  const notes: string[] = []
  let complete = true
  const unread = (note: string) => {
    complete = false
    notes.push(note)
  }

  const readBounded = async (path: string, max: number): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; code: StorageErrorCode }> => {
    const read = await storage.read(path, { maxBytes: max })
    return read.ok ? { ok: true, bytes: read.value } : { ok: false, code: read.code }
  }

  // ---- The readable copy
  {
    const sized = await storage.size(READABLE_COPY_PATH)
    if (sized.ok && sized.value === 0) notes.push(`${READABLE_COPY_PATH}: empty, what an interrupted write leaves: ignored`)
    else if (sized.ok) {
      if (sized.value > MANIFEST_MAX_BYTES) candidates.push({ path: READABLE_COPY_PATH, origin: 'readable-copy', migrationId: null, size: sized.value, digest: null, verdict: 'incompatible', reason: 'oversized' })
      else {
        const read = await readBounded(READABLE_COPY_PATH, MANIFEST_MAX_BYTES)
        if (!read.ok) candidates.push({ path: READABLE_COPY_PATH, origin: 'readable-copy', migrationId: null, size: sized.value, digest: null, verdict: 'unreadable', reason: read.code })
        else {
          const digest = await sha256(read.bytes)
          const kind = classifyManifest(read.bytes)
          candidates.push({ path: READABLE_COPY_PATH, origin: 'readable-copy', migrationId: null, size: read.bytes.length, digest, verdict: kind.kind === 'v1' ? 'compatible' : 'incompatible', reason: kind.kind === 'v1' ? null : `not a format 1 manifest (${kind.kind})` })
        }
      }
    } else if (sized.code !== 'not-found') candidates.push({ path: READABLE_COPY_PATH, origin: 'readable-copy', migrationId: null, size: null, digest: null, verdict: 'unreadable', reason: sized.code })
  }

  // ---- The backups of every attempt, with their journals
  const root = await storage.list(MIGRATION_ROOT)
  if (!root.ok) {
    if (root.code !== 'not-found') unread(`${MIGRATION_ROOT} could not be listed (${root.code})`)
  } else {
    for (const directory of root.value) {
      if (directory.kind !== 'directory' || !HASH.test(directory.name)) {
        notes.push(`${MIGRATION_ROOT}/${directory.name}: not a migration directory, ignored`)
        continue
      }
      const base = `${MIGRATION_ROOT}/${directory.name}`
      const listed = await storage.list(base)
      if (!listed.ok) {
        unread(`${base} could not be listed (${listed.code})`)
        continue
      }

      // Journals that no backup of the same attempt belongs to (a cut between writing the journal and the backup, or an empty one) are
      // not evidence of anything: they neither validate a backup of ANOTHER attempt nor block this one. They are only noted.
      const files = new Set(listed.value.filter(entry => entry.kind === 'file').map(entry => entry.name))
      for (const name of files) {
        if (!JOURNAL_FILE.test(name)) continue
        if (!files.has(`manifest-v1.${name.slice('plan.'.length, -'.json'.length)}.bak`)) notes.push(`${base}/${name}: a journal without the backup of its attempt, ignored`)
      }

      for (const entry of listed.value) {
        if (entry.kind !== 'file' || !BACKUP_FILE.test(entry.name)) continue
        const path = `${base}/${entry.name}`
        const sized = await storage.size(path)
        const candidate = (extra: Partial<BackupCandidate>): BackupCandidate => ({ path, origin: 'recovery-backup', migrationId: directory.name, size: null, digest: null, verdict: 'incompatible', reason: null, ...extra })
        if (!sized.ok) {
          candidates.push(candidate({ verdict: 'unreadable', reason: sized.code }))
          complete = false
          continue
        }
        if (sized.value === 0) {
          notes.push(`${path}: empty, what an interrupted write leaves: ignored`)
          continue
        }
        if (sized.value > MANIFEST_MAX_BYTES) {
          candidates.push(candidate({ size: sized.value, reason: 'oversized' }))
          continue
        }
        const read = await readBounded(path, MANIFEST_MAX_BYTES)
        if (!read.ok) {
          candidates.push(candidate({ size: sized.value, verdict: 'unreadable', reason: read.code }))
          complete = false
          continue
        }
        const digest = await sha256(read.bytes)
        const kind = classifyManifest(read.bytes)
        let reason: string | null = null
        if (kind.kind !== 'v1') reason = `not a format 1 manifest (${kind.kind})`
        else {
          // The journal of THIS attempt (plan.<attempt>.json for manifest-v1.<attempt>.bak), and it must verify, not just exist
          const attempt = entry.name.slice('manifest-v1.'.length, -'.bak'.length)
          const journalName = `plan.${attempt}.json`
          if (!files.has(journalName)) reason = `there is no journal of this attempt (${journalName})`
          else {
            const journalSized = await storage.size(`${base}/${journalName}`)
            if (!journalSized.ok) {
              candidates.push(candidate({ size: read.bytes.length, digest, verdict: 'unreadable', reason: `its journal: ${journalSized.code}` }))
              complete = false
              continue
            }
            if (journalSized.value === 0) reason = 'the journal of this attempt is empty'
            else if (journalSized.value > JOURNAL_MAX_BYTES) reason = 'the journal of this attempt is too big'
            else {
              const journal = await readBounded(`${base}/${journalName}`, JOURNAL_MAX_BYTES)
              if (!journal.ok) {
                candidates.push(candidate({ size: read.bytes.length, digest, verdict: 'unreadable', reason: `its journal: ${journal.code}` }))
                complete = false
                continue
              }
              reason = await journalProblem(journal.bytes, directory.name, digest, read.bytes.length)
            }
          }
        }
        candidates.push(candidate({ size: read.bytes.length, digest, verdict: reason === null ? 'compatible' : 'incompatible', reason }))
      }
    }
  }

  // ---- The verdict: unique only if EVERYTHING agrees
  const sourceOf = async (candidate: BackupCandidate): Promise<BackupScan['source']> => {
    const read = await readBounded(candidate.path, MANIFEST_MAX_BYTES)
    if (!read.ok || (await sha256(read.bytes)) !== candidate.digest) return null
    const kind = classifyManifest(read.bytes)
    return kind.kind === 'v1' ? { digest: candidate.digest as string, size: read.bytes.length, bytes: read.bytes, createdAt: kind.createdAt } : null
  }
  if (candidates.length === 0) {
    return complete ? { complete, candidates, verdict: 'none', source: null, notes } : { complete, candidates, verdict: 'ambiguous', source: null, notes: [...notes, 'some of the places a backup could be were not readable'] }
  }
  const compatible = candidates.filter(candidate => candidate.verdict === 'compatible')
  const digests = new Set(compatible.map(candidate => candidate.digest))
  if (complete && compatible.length === candidates.length && digests.size === 1) {
    const source = await sourceOf(compatible[0])
    if (source) return { complete, candidates, verdict: 'unique', source, notes }
    notes.push(`${compatible[0].path} could not be verified again`)
  }
  if (digests.size > 1) notes.push('the compatible copies are not identical')
  for (const candidate of candidates) if (candidate.verdict !== 'compatible') notes.push(`${candidate.path}: ${candidate.verdict}${candidate.reason ? ` (${candidate.reason})` : ''}`)
  return { complete, candidates, verdict: 'ambiguous', source: null, notes }
}

// Why a journal does NOT validate the backup of its attempt, or null if it does. It must be exactly {format, kind, migrationId, plan} in canonical JSON;
// its `plan` must be an INTACT plan (the same check `migrate` makes: the structure, and the id is the SHA-256 of the plan without it, and the manifest it
// describes is the one its digest states); the migration id must be the directory's; and the original it declares (digest and size) must be this very backup.
async function journalProblem(bytes: Uint8Array, migrationId: string, digest: string, size: number): Promise<string | null> {
  let value: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'the journal is not an object'
    value = parsed as Record<string, unknown>
    if (!same(canonicalBytes(value), bytes)) return 'the journal is not canonical JSON'
  } catch {
    return 'the journal is not readable JSON'
  }
  if (Object.keys(value).sort().join() !== 'format,kind,migrationId,plan') return 'the journal does not have exactly its fields'
  if (value.format !== 1 || value.kind !== 'manifest-migration-plan') return 'the journal is not a manifest migration journal'
  if (value.migrationId !== migrationId) return "the journal's migration id is not the directory's"
  const plan = value.plan as { migrationId?: unknown; source?: { digest?: unknown; size?: unknown } } | null
  if (!(await planIsIntact(plan))) return 'the plan in the journal is not intact (its id is not derived from its own content)'
  if (plan?.migrationId !== migrationId) return "the plan's migration id is not the journal's"
  if (plan?.source?.digest !== digest || plan?.source?.size !== size) return 'the journal declares another original than this backup'
  return null
}

// ---- The plan --------------------------------------------------------------------------------------------------------------------

export interface MigrationPlan {
  format: typeof MIGRATION_PLAN_FORMAT
  // SHA-256 of the canonical plan without this field: the confirmation must be equal to it
  migrationId: string
  projectId: string
  // The fingerprint of the `recover` report (mode 'chain') the plan was made from
  basedOn: string
  // What `unifc.json` holds now: the original (format 1) or an empty file (then the original comes from the backups)
  current: { state: 'v1' | 'empty'; digest: string; size: number }
  // The ORIGINAL bytes the backups must hold, byte for byte
  source: { origin: 'current' | 'backup'; digest: string; size: number }
  createdAt: string
  // Generated when the plan was made, so that the confirmation covers it. Copies of a folder share it: it identifies a manifest, not a place.
  instanceId: string
  // The bytes of the format 2 manifest are canonical and follow from (createdAt, instanceId, projectId): their digest is what is checked
  expected: { manifestDigest: string; manifestSize: number }
  preview: MigrationPreview
}

export interface MigrationPreview {
  before: { manifest: 'v1' | 'empty'; createdAt: string }
  after: { manifest: 'v2'; projectId: string; instanceId: string; createdAt: string }
  writes: { path: string; effect: 'replace' | 'create-if-absent' | 'create' }[]
  // Files created before the manifest is touched (`{attempt}` is filled in at execution)
  backups: { path: string; holds: string }[]
  untouched: string[]
}

export interface MigrationRefusal {
  code: string
  message: string
}
export type MigrationPlanResult = { ok: true; plan: MigrationPlan } | { ok: false; refusals: MigrationRefusal[] }

export interface PlanMigrationInput {
  // The GlobalId of the project that is open: the folder will be bound to it
  projectId: string
  // The exact bytes of `unifc/unifc.json` (null: there is no such file)
  manifest: Uint8Array | null
  // `recover(..., {projectId, mode: 'chain'})` of the folder
  report: RecoverReport
  // `scanManifestBackups` of the folder: it matters when the manifest is empty (the original is then in the backups) and to detect a conflicting copy
  backups: BackupScan
}

export async function planMigration(input: PlanMigrationInput, options: { newInstanceId?: () => string } = {}): Promise<MigrationPlanResult> {
  const refusals: MigrationRefusal[] = []
  const refuse = (code: string, message: string) => {
    if (!refusals.some(item => item.code === code)) refusals.push({ code, message })
  }
  const { report, backups } = input

  if (!validProjectId(input.projectId)) refuse('invalid-project', 'the project has no valid GlobalId: a folder is bound only to a project that has one')
  if (typeof report !== 'object' || report === null || report.format !== RECOVER_REPORT_FORMAT) return { ok: false, refusals: [{ code: 'invalid-report', message: 'not a recover report this version understands' }] }

  // The folder must be completely and safely readable: nothing is migrated on a guess
  if (report.mode !== 'chain' || !report.chainVerified) refuse('not-chain-verified', "only a 'chain' diagnosis, with the chain verified down to the origin, can be the base of a migration")
  if (!report.complete) refuse('incomplete', 'some of the folder could not be read')
  for (const blocker of report.repairBlockers) refuse(blocker, `the folder is blocked: ${blocker}`)
  if (report.ambiguous) refuse('ambiguous', 'more than one branch or project')
  if (validProjectId(input.projectId) && report.projectId !== input.projectId) refuse('project-mismatch', 'the diagnosis was not made for this project')

  // The commits that exist must be this project's, and a folder that is still on format 1 cannot already carry an identity
  for (const commit of report.commits) {
    if (commit.status !== 'valid') continue
    if (commit.projectId !== input.projectId) refuse('foreign-commit', `commit ${commit.id} belongs to another project`)
    if (commit.instanceId !== null) refuse('commits-already-identified', `commit ${commit.id} already carries an instanceId: a folder with a format 1 manifest should have none, and this would be a second identity`)
  }

  // What the manifest is
  const kind = input.manifest === null ? ({ kind: 'absent' } as const) : classifyManifest(input.manifest)
  let current: MigrationPlan['current'] | null = null
  let source: { origin: 'current' | 'backup'; bytes: Uint8Array } | null = null
  if (kind.kind === 'v1' && input.manifest) {
    current = { state: 'v1', digest: await sha256(input.manifest), size: input.manifest.length }
    source = { origin: 'current', bytes: input.manifest }
    // A copy of ANOTHER original already in place is not ours to overwrite: stop before anything is written
    for (const candidate of backups.candidates) if (candidate.verdict === 'compatible' && candidate.digest !== current.digest) refuse('backup-conflict', `${candidate.path} holds a different original than the manifest`)
    // Backups that already exist and cannot be verified or are incompatible (not empty: an empty file is what a cut leaves) mean that, if the manifest were
    // lost later, it could not be restored: that is known NOW, so the migration is not done. Nothing is chosen, changed or removed; a person has to look.
    if (!refusals.some(item => item.code === 'backup-conflict') && backups.verdict === 'ambiguous') refuse('ambiguous-backups', `there are earlier backups that are incompatible, contradictory or unverifiable, so a lost manifest could not be restored: migrating is refused until a person looks at them (${backups.notes.join('; ')})`)
  } else if (kind.kind === 'empty' && input.manifest) {
    current = { state: 'empty', digest: await sha256(input.manifest), size: input.manifest.length }
    if (backups.verdict === 'none') refuse('no-backup', 'the manifest is empty and there is no backup to restore it from')
    else if (backups.verdict === 'ambiguous') refuse('ambiguous-backups', `the manifest is empty and the backups are incompatible, contradictory or unverifiable: none is chosen (${backups.notes.join('; ')})`)
    else if (backups.source) source = { origin: 'backup', bytes: backups.source.bytes }
  } else if (kind.kind === 'v2') refuse('already-format-2', 'the manifest is already format 2')
  else if (kind.kind === 'absent') refuse('manifest-absent', 'there is no manifest: a new folder is created in format 2 by other code')
  else if (kind.kind === 'future-format') refuse('future-format', `the manifest is format ${kind.format}, newer than this version`)
  else refuse(kind.kind === 'invalid' ? 'invalid-manifest' : 'foreign-manifest', 'the manifest is not a UniFC manifest this version can migrate')

  if (refusals.length > 0 || current === null || source === null) return { ok: false, refusals }

  // The creation date is the original's: it is not made up
  const original = classifyManifest(source.bytes)
  const createdAt = original.kind === 'v1' ? original.createdAt : null
  if (!isoDate(createdAt)) return { ok: false, refusals: [{ code: 'created-at', message: 'the original manifest has no valid creation date to keep, and one is not invented' }] }

  const instanceId = (options.newInstanceId ?? newIdentity)()
  if (!isIdentity(instanceId)) return { ok: false, refusals: [{ code: 'invalid-instance-id', message: 'the instance id is not 128 random bits as 32 hexadecimal characters' }] }
  const manifest = encodeManifestV2({ createdAt, instanceId, projectId: input.projectId })
  const sourceDigest = await sha256(source.bytes)

  const body = {
    format: MIGRATION_PLAN_FORMAT,
    projectId: input.projectId,
    basedOn: report.fingerprint,
    current,
    source: { origin: source.origin, digest: sourceDigest, size: source.bytes.length },
    createdAt,
    instanceId,
    expected: { manifestDigest: await sha256(manifest), manifestSize: manifest.length },
    preview: {
      before: { manifest: current.state, createdAt },
      after: { manifest: 'v2' as const, projectId: input.projectId, instanceId, createdAt },
      writes: [
        { path: MANIFEST_PATH, effect: 'replace' as const },
        { path: READABLE_COPY_PATH, effect: 'create-if-absent' as const },
      ],
      backups: [
        { path: `${MIGRATION_ROOT}/{migrationId}/plan.{attempt}.json`, holds: 'the plan (journal)' },
        { path: `${MIGRATION_ROOT}/{migrationId}/manifest-v1.{attempt}.bak`, holds: 'the original manifest, byte for byte' },
      ],
      untouched: ['blobs', 'commits', 'HEAD.a.json', 'HEAD.b.json'],
    } satisfies MigrationPreview,
  }
  const migrationId = await sha256(canonicalBytes(body))
  return { ok: true, plan: { ...body, migrationId } as MigrationPlan }
}

// A plan is intact when it has exactly the structure of a plan, its id is the SHA-256 of the rest, and the manifest it would write is the one whose digest
// it states. Used by `migrate` on the plan it is given and by the scan on the plan inside a journal: the same check, so a journal cannot vouch for a
// backup with a plan that `migrate` itself would refuse.
async function planIsIntact(plan: unknown): Promise<boolean> {
  if (typeof plan !== 'object' || plan === null || Array.isArray(plan)) return false
  const candidate = plan as Record<string, unknown>
  if (Object.keys(candidate).sort().join() !== 'basedOn,createdAt,current,expected,format,instanceId,migrationId,preview,projectId,source') return false
  const hash = (value: unknown): value is string => typeof value === 'string' && HASH.test(value)
  const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
  if (candidate.format !== MIGRATION_PLAN_FORMAT || !hash(candidate.migrationId) || !hash(candidate.basedOn)) return false
  if (typeof candidate.projectId !== 'string' || !validProjectId(candidate.projectId) || !isIdentity(candidate.instanceId) || !isoDate(candidate.createdAt)) return false
  const current = candidate.current as { state?: unknown; digest?: unknown; size?: unknown } | null
  const source = candidate.source as { origin?: unknown; digest?: unknown; size?: unknown } | null
  const expected = candidate.expected as { manifestDigest?: unknown; manifestSize?: unknown } | null
  if (!current || (current.state !== 'v1' && current.state !== 'empty') || !hash(current.digest) || !count(current.size)) return false
  if (!source || (source.origin !== 'current' && source.origin !== 'backup') || !hash(source.digest) || !count(source.size)) return false
  if (!expected || !hash(expected.manifestDigest) || !count(expected.manifestSize)) return false
  if (typeof candidate.preview !== 'object' || candidate.preview === null) return false
  const { migrationId, ...rest } = candidate
  try {
    if ((await sha256(canonicalBytes(rest))) !== migrationId) return false
    // The bytes of the manifest it would write are the ones whose digest and size it states
    const manifest = encodeManifestV2({ createdAt: candidate.createdAt, instanceId: candidate.instanceId, projectId: candidate.projectId })
    return (await sha256(manifest)) === expected.manifestDigest && manifest.length === expected.manifestSize
  } catch {
    return false
  }
}

// ---- migrate ------------------------------------------------------------------------------------------------------------------------

export interface MigrateOptions {
  // Must be equal to `plan.migrationId`
  confirmed?: string
  locks?: LockProvider
  // Prefix of the lock key (`<lockKey>:manifest`)
  lockKey?: string
  newAttemptId?: () => string
  signal?: AbortSignal
}

export type MigrateStatus =
  | 'migrated'
  | 'already-applied'
  | 'not-confirmed'
  | 'invalid-plan'
  | 'stale-plan'
  | 'backup-conflict'
  | 'backup-failed'
  | 'ambiguous-backups'
  | 'not-migrated'
  | 'conflict'
  | 'unknown'
  | 'aborted'

export type MigrateResult =
  | {
      ok: true
      status: 'migrated' | 'already-applied'
      migrationId: string
      instanceId: string
      // The write reported an error and the verification still found the manifest published
      recoveredAfterError: boolean
      resultJournal: 'written' | 'failed' | 'not-written'
    }
  | {
      ok: false
      // not-confirmed / invalid-plan / stale-plan / backup-conflict / ambiguous-backups / aborted: the manifest was not touched ·
      // backup-failed / not-migrated: the manifest was not replaced (journal or backup files may exist) ·
      // conflict: a read verifiably shows another state · unknown: it could not be verified, the manifest may or may not have been replaced
      status: Exclude<MigrateStatus, 'migrated' | 'already-applied'>
      migrationId: string | null
      code: StorageErrorCode | null
      message: string
      refusals: MigrationRefusal[]
      resultJournal: 'written' | 'failed' | 'not-written'
    }

function randomAttemptId(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return toHex(bytes)
}

export async function migrate(adapter: StorageAdapter, plan: MigrationPlan, options: MigrateOptions = {}): Promise<MigrateResult> {
  const locks = options.locks ?? bestLocks()
  const lockKey = options.lockKey ?? 'versionstore'
  const newAttemptId = options.newAttemptId ?? randomAttemptId
  const failure = (status: Extract<MigrateResult, { ok: false }>['status'], message: string, extra: Partial<Extract<MigrateResult, { ok: false }>> = {}): MigrateResult => ({
    ok: false,
    status,
    migrationId: typeof plan === 'object' && plan !== null && typeof plan.migrationId === 'string' ? plan.migrationId : null,
    code: null,
    refusals: [],
    resultJournal: 'not-written',
    message,
    ...extra,
  })

  // Nothing is read or written before the plan is intact and the confirmation is exactly its id
  if (!(await planIsIntact(plan))) return failure('invalid-plan', 'the plan is not intact (its id is not the digest of its content)')
  if (options.confirmed !== plan.migrationId) return failure('not-confirmed', 'an explicit confirmation equal to the migration id is required')
  const expectedBytes = encodeManifestV2({ createdAt: plan.createdAt, instanceId: plan.instanceId, projectId: plan.projectId })
  const base = `${MIGRATION_ROOT}/${plan.migrationId}`

  // A new file, written and read back: or nothing. Whatever the write reports, the read decides; a name that exists is never written over.
  async function createOne(where: string, bytes: Uint8Array): Promise<{ ok: true } | { ok: false; code: StorageErrorCode; taken: boolean }> {
    const created = await adapter.createIfAbsent(where, bytes)
    if (created.ok && !created.value.created) return { ok: false, code: 'io-error', taken: true }
    const back = await adapter.read(where, { maxBytes: bytes.length + 1 })
    if (back.ok && same(back.value, bytes)) return { ok: true }
    return { ok: false, code: !created.ok ? created.code : back.ok ? 'io-error' : back.code, taken: false }
  }
  // One identity (128 random bits) for an attempt: `plan.<attempt>.json` and `manifest-v1.<attempt>.bak` are a PAIR, and the scan will ask the
  // journal of the very attempt to vouch for its backup. A name that is taken is never written over: another identity is drawn, for both.
  async function createPair(journal: Uint8Array, original: Uint8Array): Promise<{ ok: true; journal: string; backup: string; attempt: string } | { ok: false; code: StorageErrorCode; step: 'journal' | 'backup' | 'aborted'; journalKept?: string }> {
    let failure: { code: StorageErrorCode; step: 'journal' | 'backup' } = { code: 'io-error', step: 'journal' }
    for (let tries = 0; tries < 3; tries++) {
      // A NEW attempt (a name was taken) is a new write: after a cancellation it does not begin
      if (tries > 0 && options.signal?.aborted) return { ok: false, code: 'io-error', step: 'aborted' }
      const attempt = newAttemptId()
      const journalPath = `${base}/plan.${attempt}.json`
      const backupPath = `${base}/manifest-v1.${attempt}.bak`
      const first = await createOne(journalPath, journal)
      if (!first.ok) {
        failure = { code: first.code, step: 'journal' }
        if (first.taken) continue
        return { ok: false, ...failure }
      }
      // The journal exists and is verified; the backup is the NEXT write. After a cancellation it does not begin, and the journal stays (it is evidence).
      if (options.signal?.aborted) return { ok: false, code: 'io-error', step: 'aborted', journalKept: journalPath }
      const second = await createOne(backupPath, original)
      if (!second.ok) {
        failure = { code: second.code, step: 'backup' }
        if (second.taken) continue
        return { ok: false, ...failure }
      }
      return { ok: true, journal: journalPath, backup: backupPath, attempt }
    }
    return { ok: false, ...failure }
  }

  // The manifest as it is: its bytes, none (absent), or why it could not be read
  async function readManifest(): Promise<{ ok: true; bytes: Uint8Array | null } | { ok: false; code: StorageErrorCode }> {
    const sized = await adapter.size(MANIFEST_PATH)
    if (!sized.ok) return sized.code === 'not-found' ? { ok: true, bytes: null } : { ok: false, code: sized.code }
    if (sized.value > MANIFEST_MAX_BYTES) return { ok: true, bytes: new Uint8Array(MANIFEST_MAX_BYTES + 1) }
    const read = await adapter.read(MANIFEST_PATH, { maxBytes: MANIFEST_MAX_BYTES })
    return read.ok ? { ok: true, bytes: read.value } : { ok: false, code: read.code }
  }

  const look = async (): Promise<{ report: RecoverReport; scan: BackupScan; manifest: Uint8Array | null } | MigrateResult> => {
    const manifest = await readManifest()
    if (!manifest.ok) return failure('unknown', 'the manifest could not be read: nothing was written', { code: manifest.code })
    const scan = await scanManifestBackups(readOnly(adapter))
    const recovered = await recover(readOnly(adapter), { projectId: plan.projectId, mode: 'chain', signal: options.signal })
    if (!recovered.ok) return failure(recovered.code === 'aborted' ? 'aborted' : 'unknown', recovered.message)
    return { report: recovered.report, scan, manifest: manifest.bytes }
  }
  const isResult = (value: unknown): value is MigrateResult => typeof value === 'object' && value !== null && 'ok' in value

  return locks.run(`${lockKey}:manifest`, async (): Promise<MigrateResult> => {
    // ---- Look again, under the lock
    const seen = await look()
    if (isResult(seen)) return seen

    // Already applied and verified: the manifest is exactly the planned one, BOTH backups are verified, and the folder is still safe. Nothing is written,
    // whatever harmless thing changed since (the fingerprint is not asked).
    if (seen.manifest !== null && same(seen.manifest, expectedBytes)) {
      const verified = await verifyApplied(seen.report, seen.scan, seen.manifest)
      if (verified === 'applied') return { ok: true, status: 'already-applied', migrationId: plan.migrationId, instanceId: plan.instanceId, recoveredAfterError: false, resultJournal: 'not-written' }
      if (verified === 'unverifiable') return failure('unknown', 'the manifest is the planned one but the folder or the backups could not be verified: nothing was written')
      if (verified === 'ambiguous') return failure('ambiguous-backups', 'the manifest is the planned one but the backups are not all verified and in agreement, so it could not be restored: it is not reported as applied, and nothing was written')
      return failure('conflict', 'the manifest is the planned one but the backups are missing or differ, or the folder is no longer safe: nothing was written')
    }
    if (!seen.report.complete || !seen.scan.complete) return failure('unknown', 'the folder could not be read completely: nothing was written and the state is not verified')

    // Ready only if the plan derived from what is there now IS this plan (same fingerprint, same original, same backups; same instance id)
    const again = await planMigration({ projectId: plan.projectId, manifest: seen.manifest, report: seen.report, backups: seen.scan }, { newInstanceId: () => plan.instanceId })
    if (!again.ok) {
      if (again.refusals.some(item => item.code === 'ambiguous-backups')) return failure('ambiguous-backups', 'the backups are incompatible, contradictory or unverifiable: none is chosen and nothing was written', { refusals: again.refusals })
      if (again.refusals.some(item => item.code === 'backup-conflict')) return failure('backup-conflict', 'a copy of another original is in place: nothing was written', { refusals: again.refusals })
      return failure('stale-plan', 'the folder is no longer in the state the plan was made for: nothing was written', { refusals: again.refusals })
    }
    if (again.plan.migrationId !== plan.migrationId) return failure('stale-plan', 'the folder is not in the state the plan was made for (the manifest, the fingerprint or the backups differ): nothing was written')

    // The original bytes the backups must hold: the manifest itself, or (empty manifest) the one backup every copy agrees on
    let original: Uint8Array
    if (plan.source.origin === 'current') original = seen.manifest as Uint8Array
    else if (seen.scan.source) original = seen.scan.source.bytes
    else return failure('ambiguous-backups', 'there is no single verified backup to restore from: nothing was written')
    if ((await sha256(original)) !== plan.source.digest) return failure('stale-plan', 'the original is not the one the plan was made for: nothing was written')

    // ---- The readable copy: if it exists and differs, STOP (before anything is written)
    // An EMPTY file there is what an interrupted creation of it leaves (the adapter documents that a new file exists, empty, until it is closed): it holds
    // nothing to lose, so it is filled in below. Anything with content must be the original, byte for byte.
    const copy = await adapter.size(READABLE_COPY_PATH)
    let copyExists = false
    let copyEmpty = false
    if (copy.ok) {
      copyExists = true
      const read = await adapter.read(READABLE_COPY_PATH, { maxBytes: MANIFEST_MAX_BYTES })
      if (!read.ok) return failure('unknown', 'the readable copy exists and could not be read: nothing was written', { code: read.code })
      copyEmpty = read.value.length === 0
      if (!copyEmpty && !same(read.value, original)) return failure('backup-conflict', `${READABLE_COPY_PATH} exists and holds something else: nothing was written`)
    } else if (copy.code !== 'not-found') return failure('unknown', 'the readable copy could not be checked: nothing was written', { code: copy.code })

    // ---- The two backups, each written and read back BEFORE the manifest is touched
    const journalBytes = canonicalBytes({ format: 1, kind: 'manifest-migration-plan', migrationId: plan.migrationId, plan })
    if (options.signal?.aborted) return failure('aborted', 'cancelled before anything was written: the manifest was not touched')
    const pair = await createPair(journalBytes, original)
    if (!pair.ok && pair.step === 'aborted') return failure('aborted', pair.journalKept ? 'cancelled after the journal and before the backup: no backup was started, the journal stays and the manifest was not touched' : 'cancelled before a new attempt began: the manifest was not touched')
    if (!pair.ok) return failure('backup-failed', pair.step === 'journal' ? 'the journal could not be written and verified: the manifest was not touched' : 'the backup could not be written and verified: the manifest was not touched', { code: pair.code })
    const journal = { path: pair.journal }
    const immutable = { path: pair.backup }
    if (options.signal?.aborted) return failure('aborted', 'cancelled after the backups: the manifest was not touched (the backups stay)')
    if (!copyExists || copyEmpty) {
      // Absent: created. Empty (a cut): filled, which replaces nothing but an empty file.
      if (copyEmpty) await adapter.writeAtomic(READABLE_COPY_PATH, original)
      else await adapter.createIfAbsent(READABLE_COPY_PATH, original)
      const back = await adapter.read(READABLE_COPY_PATH, { maxBytes: MANIFEST_MAX_BYTES })
      if (!back.ok) return failure('backup-failed', 'the readable copy could not be verified: the manifest was not touched', { code: back.code })
      // Whatever is there now, it must be the original: if somebody else created it first with something else, stop
      if (!same(back.value, original)) return failure('backup-conflict', `${READABLE_COPY_PATH} holds something else: the manifest was not touched`)
    }

    // ---- The manifest must still be what the plan saw, right before it is replaced
    const last = await readManifest()
    if (!last.ok) return failure('unknown', 'the manifest could not be read before replacing it: it was not touched', { code: last.code })
    if (last.bytes === null || (await sha256(last.bytes)) !== plan.current.digest) return failure('stale-plan', 'the manifest changed after the check: it was not touched')

    // ---- The one write: the point of no return. After a cancellation no new write starts; the backups already made stay.
    if (options.signal?.aborted) return failure('aborted', 'cancelled before the manifest was replaced: it was not touched')
    const wrote = await adapter.writeAtomic(MANIFEST_PATH, expectedBytes)

    // ---- Read everything again. Only a manifest with exactly the planned bytes, both backups, and a folder that is still safe is "migrated".
    const after = await readManifest()
    let outcome: MigrateResult
    if (!after.ok) outcome = failure('unknown', 'the manifest could not be read after the write: it may or may not have been replaced', { code: wrote.ok ? null : wrote.code })
    else if (after.bytes !== null && same(after.bytes, expectedBytes)) {
      const verdict = await verifyApplied(...(await refresh()), after.bytes)
      if (verdict === 'applied') outcome = { ok: true, status: 'migrated', migrationId: plan.migrationId, instanceId: plan.instanceId, recoveredAfterError: !wrote.ok, resultJournal: 'not-written' }
      else if (verdict === 'unverifiable') outcome = failure('unknown', 'the manifest reads as the planned one but the backups or the folder could not be verified', { code: wrote.ok ? null : wrote.code })
      else if (verdict === 'ambiguous') outcome = failure('ambiguous-backups', 'the manifest reads as the planned one but the backups are not all verified and in agreement, so it could not be restored: it is not reported as migrated')
      else outcome = failure('conflict', 'the manifest reads as the planned one but a backup differs or the folder is no longer safe')
    } else if (after.bytes !== null && (await sha256(after.bytes)) === plan.current.digest) {
      outcome = failure('not-migrated', wrote.ok ? 'the manifest was written but reads back as before' : 'the manifest could not be written; it is as it was', { code: wrote.ok ? null : wrote.code })
    } else if (after.bytes !== null && classifyManifest(after.bytes).kind === 'empty') {
      outcome = failure('not-migrated', 'the manifest is empty after the write (what an interrupted write leaves): both backups exist; plan again', { code: wrote.ok ? null : wrote.code })
    } else outcome = failure('conflict', 'the manifest reads as something that is neither the previous one nor the planned one: someone else changed it')

    // The outcome is recorded, best effort: it never changes the outcome
    const record = canonicalBytes({ format: 1, kind: 'manifest-migration-result', migrationId: plan.migrationId, status: outcome.ok ? outcome.status : outcome.status, backup: immutable.path, journal: journal.path })
    // The result is the third file of the same attempt; if its name is taken it is simply not recorded (it never changes the outcome)
    const written = await createOne(`${base}/result.${pair.attempt}.json`, record)
    return { ...outcome, resultJournal: written.ok ? 'written' : 'failed' }

    async function refresh(): Promise<[RecoverReport | null, BackupScan | null]> {
      const scan = await scanManifestBackups(readOnly(adapter))
      const recovered = await recover(readOnly(adapter), { projectId: plan.projectId, mode: 'chain' })
      return [recovered.ok ? recovered.report : null, scan]
    }
  })

  // The planned manifest is in place; are the backups there and the folder still safe?
  //  applied: yes · unverifiable: something could not be read · otherwise: a backup is missing or differs, or the folder is blocked
  async function verifyApplied(report: RecoverReport | null, scan: BackupScan | null, manifest: Uint8Array): Promise<'applied' | 'unverifiable' | 'differs' | 'ambiguous'> {
    if (report === null || scan === null || !report.complete || !scan.complete) return 'unverifiable'
    const kind = classifyManifest(manifest)
    if (kind.kind !== 'v2' || kind.manifest.instanceId !== plan.instanceId || kind.manifest.projectId !== plan.projectId) return 'differs'
    if (report.projectId !== plan.projectId || report.repairBlockers.length > 0) return 'differs'
    // The readable copy and a recovery backup of THIS migration hold the original, byte for byte
    // A folder whose backups are not all verified and in agreement is not a migration that could be restored: not applied, whatever else is true
    if (scan.verdict !== 'unique') return 'ambiguous'
    const copy = scan.candidates.find(candidate => candidate.origin === 'readable-copy')
    const own = scan.candidates.filter(candidate => candidate.origin === 'recovery-backup' && candidate.migrationId === plan.migrationId)
    if (!copy || copy.verdict !== 'compatible' || copy.digest !== plan.source.digest) return 'differs'
    if (!own.some(candidate => candidate.verdict === 'compatible' && candidate.digest === plan.source.digest)) return 'differs'
    return 'applied'
  }
}
