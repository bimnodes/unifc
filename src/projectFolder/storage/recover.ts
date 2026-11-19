// P1-04d-1 — `recover()`: a READ-ONLY diagnosis of a project folder, with the whole chain of commits verified back to the origin.
//
// It takes a `ReadOnlyStorage` (readOnly.ts): there is no way to write through it. It never decides for anyone: it reports what is
// there, what verifies, what does not and why; a corrupt file, a missing file, a denied permission and an unknown outcome are four
// different things, and a read that failed is never reported as corruption (the report is then `complete: false`).
//
// What it verifies, from the files only (never from names alone):
//  - the two HEAD slots (the same states `readHead` reports),
//  - every commit: canonical JSON, SHA-256 = the id in its directory name, generation = the one in the name, one project,
//  - every blob a commit points to: physical size, bounded read, length and SHA-256 (each distinct blob once),
//  - the chain: each commit's parent exists, verifies, is of the same project and is exactly one generation below; down to generation 1.
//
// Nothing is repaired, chosen or cleaned. Forks, pending commits and orphans are only reported. The report is deterministic (no clock, no
// randomness) and versioned, and carries a fingerprint of everything observed.

import { DEFAULT_MAX_BLOB_BYTES, BLOB_ROOT, blobDirectory, isBlobHash, type BlobRef } from './blobStore.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { COMMIT_MAX_BYTES, COMMIT_ROOT, SLOT_FILES, SLOT_MAX_BYTES, commitDirectory, parseCommit, parseCommitDirectory, parseSlot, type CommitV1, type SlotName } from './commitFormat.ts'
import { STORAGE_CONTRACT_VERSION } from './contract.ts'
import type { ReadOnlyStorage } from './readOnly.ts'
import { sha256 } from './sha256.ts'

export const RECOVER_REPORT_FORMAT = 1

// An oversized slot file up to this size is read once to digest it (never more); bigger ones are only sized
export const SLOT_DIGEST_MAX_BYTES = 64 * 1024

export type RecoverMode = 'head' | 'chain'

export interface RecoverOptions {
  // The project the caller expects. Without it, a folder with commits of several projects is reported as such and nothing is analysed.
  projectId?: string
  // 'chain' (default): every commit and blob down to the origin · 'head': the official commit and the pending ones only
  mode?: RecoverMode
  // Largest blob that is read (default: the blob store's 50 MiB). A reference over it is `blob-too-large`, without touching the disk.
  maxBlobBytes?: number
  signal?: AbortSignal
  onProgress?: (progress: RecoverProgress) => void
}

export interface RecoverProgress {
  phase: 'slots' | 'commits' | 'blobs' | 'orphans' | 'done'
  done: number
  total: number
}

// ---- The report ---------------------------------------------------------------------------------------------------------------

export type SlotStatus = 'absent' | 'empty' | 'valid' | 'invalid' | 'oversized' | 'future-format' | 'unreadable'
export interface SlotDiagnosis {
  name: SlotName
  status: SlotStatus
  size: number | null
  // SHA-256 of the bytes that were read (null when none were)
  digest: string | null
  generation: number | null
  commit: string | null
  projectId: string | null
  // For `unreadable`: the error of the adapter
  code: string | null
}

export type CommitStatus = 'valid' | 'missing' | 'corrupt' | 'unreadable'
export interface AttemptDiagnosis {
  name: string
  reason: string
}
export interface CommitDiagnosis {
  generation: number
  id: string
  status: CommitStatus
  projectId: string | null
  parent: string | null
  ifc: BlobRef | null
  // Who wrote it (P1-04e): the folder instance and the browser, null in commits made before that
  instanceId: string | null
  clientId: string | null
  // The files under this commit that do not verify, and why
  attempts: AttemptDiagnosis[]
  // Some attempt file could not be READ (denied, io). Not corruption. With status 'valid' it means: a valid attempt was found, and part of
  // what is there stayed unreadable.
  partial: boolean
}

export type BlobStatus = 'ok' | 'missing' | 'corrupt' | 'too-large' | 'unreadable' | 'not-checked'
export interface BlobDiagnosis {
  hash: string
  size: number
  status: BlobStatus
  attempts: AttemptDiagnosis[]
  // Some attempt file could not be READ (denied, io). With status 'ok' a valid copy was found and part of what is there stayed unreadable.
  partial: boolean
}

// Why a version cannot be recovered. The OLDEST cause in its ancestry is the one reported.
export type VersionProblem = 'blob-missing' | 'blob-corrupt' | 'blob-too-large' | 'parent-missing' | 'parent-corrupt' | 'generation-gap' | 'foreign-project' | 'unreadable'
export interface BrokenAt {
  generation: number
  commitId: string | null
  problem: VersionProblem
}

export interface VersionDiagnosis {
  generation: number
  commitId: string
  parent: string | null
  ifc: BlobRef
  // Who wrote it: null in commits made before P1-04e
  instanceId: string | null
  clientId: string | null
  // The commit's own blob
  blob: BlobStatus
  // intact: this commit and all its ancestors verify down to generation 1 · broken: something in that chain does not · not-verified: 'head' mode
  chain: 'intact' | 'broken' | 'not-verified'
  brokenAt: BrokenAt | null
}

export type HeadReason =
  | 'unreadable'
  | 'future-format'
  | 'damaged-slot'
  | 'no-valid-head'
  | 'slots-disagree'
  | 'mixed-projects'
  | 'other-project'
  | 'newest-unverifiable'
  | 'foreign-commit'
  | 'fork'
  | 'unrelated-newer-commit'

export interface HeadDiagnosis {
  state: 'none' | 'official' | 'unknown'
  reason: HeadReason | null
  slot: SlotName | null
  generation: number | null
  commitId: string | null
  // For newest-unverifiable: commit-missing, commit-corrupt, blob-missing, blob-corrupt, blob-too-large
  problem: string | null
  // The older version a slot points at, as data only: it is never chosen
  previous: { generation: number; commit: string } | null
  // Valid children of the official commit that were never published (an interrupted save). Not a fork.
  pending: { generation: number; id: string }[]
  detail: string | null
}

export interface ForkDiagnosis {
  kind: 'same-generation' | 'same-parent'
  generation: number | null
  parent: string | null
  commits: string[]
}

export type Severity = 'info' | 'warn' | 'error'
export interface Finding {
  code: string
  severity: Severity
  path: string | null
  detail: string
}

export interface Candidate {
  generation: number
  commitId: string
  ref: BlobRef
  // Already what HEAD says is official
  isOfficial: boolean
  // Valid commits newer than this one that do NOT verify (it is not the newest version)
  newerUnverifiable: number
}

export interface RecoverReport {
  format: typeof RECOVER_REPORT_FORMAT
  mode: RecoverMode
  // The project analysed (requested, or the only one in the folder); null when none or several
  projectId: string | null
  // False when something could not be read: the diagnosis is partial and nothing is concluded from what is missing
  complete: boolean
  // 'head' mode does not verify the chain
  chainVerified: boolean
  head: HeadDiagnosis
  slots: SlotDiagnosis[]
  commits: CommitDiagnosis[]
  blobs: BlobDiagnosis[]
  // Every valid commit of the project, oldest first, with what is known of its chain
  versions: VersionDiagnosis[]
  // ONLY the versions whose whole chain was verified down to the origin: what can be recovered. Not a choice. Always empty in 'head' mode.
  recoverable: VersionDiagnosis[]
  // 'head' mode only: what was seen of the official version (its commit and its blob), WITHOUT its ancestors. A partial observation,
  // never a certificate of recoverability.
  headObservation: { generation: number; commitId: string; ref: BlobRef; blobVerified: true; chainVerified: false } | null
  // Projects other than the one analysed that have valid commits or HEAD slots in the folder
  foreignProjects: string[]
  // Why no executable repair may be planned from this report. Empty only when none of these conditions holds.
  //  incomplete, fork, foreign-projects, future-format, ambiguous
  repairBlockers: string[]
  forks: ForkDiagnosis[]
  // Several branches, a fork, or data of another project: nothing is offered as the candidate
  ambiguous: boolean
  // The only recoverable tip, when there is exactly one, the chain is verified and no repair blocker holds. Never chosen for anyone.
  candidate: Candidate | null
  orphans: {
    // Blob directories that no valid commit points at (listed by name, not read)
    blobs: string[]
    // Valid commits that are not in the history of the official commit and are not pending
    commits: { generation: number; id: string }[]
  }
  // Entries that are not what the layout expects, by path
  unexpected: string[]
  findings: Finding[]
  // SHA-256 of everything observed (slots, commits, blobs, listings), not of the clock or of the options that do not change the data
  fingerprint: string
}

export type RecoverResult = { ok: true; report: RecoverReport } | { ok: false; code: 'aborted' | 'invalid-input' | 'unsupported-contract'; message: string }

// ---- Implementation -----------------------------------------------------------------------------------------------------------

class Aborted extends Error {}

const ATTEMPT_BLOB = /^[0-9a-f]{32}\.bin$/
const ATTEMPT_COMMIT = /^[0-9a-f]{32}\.json$/

type Fs = ReadOnlyStorage

interface Resolved {
  status: CommitStatus
  commit: CommitV1 | null
  attempts: AttemptDiagnosis[]
  unreadable: boolean
}

export async function recover(storage: ReadOnlyStorage, options: RecoverOptions = {}): Promise<RecoverResult> {
  if (typeof storage !== 'object' || storage === null || typeof storage.list !== 'function') return { ok: false, code: 'invalid-input', message: 'a read-only storage is needed' }
  if (storage.capabilities.contractVersion < STORAGE_CONTRACT_VERSION) return { ok: false, code: 'unsupported-contract', message: 'recover needs storage contract v2 (bounded reads)' }
  if (options.projectId !== undefined && (typeof options.projectId !== 'string' || options.projectId === '')) return { ok: false, code: 'invalid-input', message: 'invalid project id' }
  try {
    return { ok: true, report: await analyse(storage, options) }
  } catch (error) {
    if (error instanceof Aborted) return { ok: false, code: 'aborted', message: 'recover was cancelled; nothing was written' }
    throw error
  }
}

async function analyse(storage: ReadOnlyStorage, options: RecoverOptions): Promise<RecoverReport> {
  const mode: RecoverMode = options.mode ?? 'chain'
  const maxBlob = options.maxBlobBytes ?? DEFAULT_MAX_BLOB_BYTES
  const stop = () => {
    if (options.signal?.aborted) throw new Aborted()
  }
  // Every adapter call checks the signal first
  const fs: Fs = {
    capabilities: storage.capabilities,
    read: async (path, readOptions) => (stop(), storage.read(path, readOptions)),
    size: async path => (stop(), storage.size(path)),
    exists: async path => (stop(), storage.exists(path)),
    list: async directory => (stop(), storage.list(directory)),
  }
  const progress = (phase: RecoverProgress['phase'], done: number, total: number) => options.onProgress?.({ phase, done, total })
  let complete = true
  const findings: Finding[] = []
  const find = (severity: Severity, code: string, detail: string, path: string | null = null) => findings.push({ code, severity, path, detail })
  const incomplete = (code: string, detail: string, path: string | null) => {
    complete = false
    find('error', code, detail, path)
  }

  // ---- HEAD slots
  progress('slots', 0, 2)
  const slots: SlotDiagnosis[] = []
  for (const name of ['a', 'b'] as const) slots.push(await readSlot(fs, name))
  progress('slots', 2, 2)
  for (const slot of slots) {
    if (slot.status === 'unreadable') incomplete('slot-unreadable', `${SLOT_FILES[slot.name]} could not be read (${slot.code})`, SLOT_FILES[slot.name])
    else if (slot.status === 'empty') find('warn', 'slot-empty', `${SLOT_FILES[slot.name]} is empty: what an interrupted write leaves`, SLOT_FILES[slot.name])
    else if (slot.status === 'invalid' || slot.status === 'oversized') find('error', 'slot-damaged', `${SLOT_FILES[slot.name]} holds something that is not a HEAD slot`, SLOT_FILES[slot.name])
    else if (slot.status === 'future-format') find('error', 'slot-future-format', `${SLOT_FILES[slot.name]} was written by a newer version`, SLOT_FILES[slot.name])
  }

  // ---- Commit directories, by name
  const unexpected: string[] = []
  const listedCommits = await fs.list(COMMIT_ROOT)
  let keys: { generation: number; id: string }[] = []
  let commitListUnreadable = false
  if (listedCommits.ok) {
    for (const entry of listedCommits.value) {
      const key = entry.kind === 'directory' ? parseCommitDirectory(entry.name) : null
      if (key) keys.push(key)
      else unexpected.push(`${COMMIT_ROOT}/${entry.name}`)
    }
    keys.sort((a, b) => a.generation - b.generation || (a.id < b.id ? -1 : 1))
  } else if (listedCommits.code !== 'not-found') {
    commitListUnreadable = true
    incomplete('commits-unreadable', `the commit directory could not be listed (${listedCommits.code})`, COMMIT_ROOT)
  }

  // ---- Every commit, verified
  const infos: CommitDiagnosis[] = []
  progress('commits', 0, keys.length)
  for (const key of keys) {
    const resolved = await resolveCommit(fs, key)
    infos.push({
      generation: key.generation,
      id: key.id,
      status: resolved.status,
      projectId: resolved.commit?.projectId ?? null,
      parent: resolved.commit ? resolved.commit.parent : null,
      ifc: resolved.commit ? { hash: resolved.commit.ifc.hash, size: resolved.commit.ifc.size } : null,
      instanceId: resolved.commit?.instanceId ?? null,
      clientId: resolved.commit?.clientId ?? null,
      attempts: resolved.attempts,
      partial: resolved.unreadable,
    })
    const where = commitDirectory(key.generation, key.id)
    if (resolved.status === 'unreadable') incomplete('commit-unreadable', `commit ${key.id} (generation ${key.generation}) could not be read`, where)
    else if (resolved.status === 'corrupt') find('error', 'commit-corrupt', `commit ${key.id} (generation ${key.generation}) has files and none verifies`, where)
    else if (resolved.status === 'valid' && resolved.unreadable) incomplete('commit-partially-unreadable', `commit ${key.id} (generation ${key.generation}) verifies, but another file under it could not be read`, where)
    else if (resolved.status === 'missing') find('warn', 'commit-empty-directory', `commit ${key.id} (generation ${key.generation}) has no attempt file`, where)
    for (const attempt of resolved.attempts) {
      if (attempt.reason === 'unexpected-entry') unexpected.push(`${where}/${attempt.name}`)
      else find('info', 'ignored-attempt', `${attempt.reason}`, `${where}/${attempt.name}`)
    }
    progress('commits', infos.length, keys.length)
  }
  const commitsByKey = new Map(infos.map(info => [`${info.generation}:${info.id}`, info]))
  const valid = infos.filter(info => info.status === 'valid')

  // ---- Which project
  const projects = [...new Set([...valid.map(info => info.projectId as string), ...slots.filter(slot => slot.status === 'valid').map(slot => slot.projectId as string)])].sort()
  let projectId: string | null = options.projectId ?? (projects.length === 1 ? projects[0] : null)
  const severalProjects = options.projectId === undefined && projects.length > 1
  if (severalProjects) {
    projectId = null
    find('error', 'multiple-projects', `the folder holds commits or HEAD slots of ${projects.length} projects and no project was asked for`)
  }
  const mine = valid.filter(info => info.projectId === projectId)
  for (const info of valid) if (projectId !== null && info.projectId !== projectId) find('error', 'foreign-project', `commit ${info.id} belongs to another project`, commitDirectory(info.generation, info.id))

  // ---- Blobs: verified once each
  const blobCache = new Map<string, BlobDiagnosis>()
  const verifyBlob = async (ref: BlobRef): Promise<BlobDiagnosis> => {
    const cacheKey = `${ref.hash}:${ref.size}`
    const cached = blobCache.get(cacheKey)
    if (cached) return cached
    const diagnosis = await examineBlob(fs, ref, maxBlob)
    blobCache.set(cacheKey, diagnosis)
    const where = blobDirectory(ref.hash)
    if (diagnosis.status === 'unreadable') incomplete('blob-unreadable', `the blob ${ref.hash} could not be read`, where)
    else if (diagnosis.status === 'ok' && diagnosis.partial) incomplete('blob-partially-unreadable', `the blob ${ref.hash} verifies, but another file under it could not be read`, where)
    else if (diagnosis.status === 'missing') find('error', 'blob-missing', `the blob ${ref.hash} is not there`, where)
    else if (diagnosis.status === 'corrupt') find('error', 'blob-corrupt', `the blob ${ref.hash} has files and none is exactly the referenced content`, where)
    else if (diagnosis.status === 'too-large') find('error', 'blob-too-large', `the blob ${ref.hash} is referenced with ${ref.size} bytes, over the limit of ${maxBlob}`, where)
    for (const attempt of diagnosis.attempts) if (attempt.reason !== 'unexpected-entry') find('info', 'ignored-attempt', attempt.reason, `${where}/${attempt.name}`)
    else unexpected.push(`${where}/${attempt.name}`)
    return diagnosis
  }

  // ---- HEAD, as `readHead` reads it (the same states and reasons), plus what the chain adds
  const slotOf = (name: SlotName) => slots.find(slot => slot.name === name) as SlotDiagnosis
  const head = await diagnoseHead()

  async function diagnoseHead(): Promise<HeadDiagnosis> {
    const base = { slot: null, generation: null, commitId: null, problem: null, previous: null, pending: [] as { generation: number; id: string }[], detail: null }
    const unknown = (reason: HeadReason, extra: Partial<HeadDiagnosis> = {}): HeadDiagnosis => ({ state: 'unknown', reason, ...base, ...extra })
    const [a, b] = [slotOf('a'), slotOf('b')]
    if (a.status === 'unreadable' || b.status === 'unreadable') return unknown('unreadable', { detail: 'a HEAD slot could not be read' })
    if (a.status === 'future-format' || b.status === 'future-format') return unknown('future-format')
    if (commitListUnreadable) return unknown('unreadable', { detail: 'the commit directory could not be listed' })

    const survivorOf = (): HeadDiagnosis['previous'] => {
      const survivor = [a, b].find(slot => slot.status === 'valid')
      return survivor ? { generation: survivor.generation as number, commit: survivor.commit as string } : null
    }
    const damaged = [a, b].filter(slot => slot.status === 'invalid' || slot.status === 'oversized')
    if (damaged.length > 0) return unknown('damaged-slot', { detail: `${SLOT_FILES[damaged[0].name]} holds something that is not a slot`, previous: survivorOf() })

    const validSlots = [a, b].filter(slot => slot.status === 'valid')
    if (validSlots.length === 0) {
      const anySlotFile = [a, b].some(slot => slot.status !== 'absent')
      if (!anySlotFile && keys.length === 0) return { state: 'none', reason: null, ...base }
      return unknown('no-valid-head', { detail: keys.length > 0 ? 'commits exist but no HEAD slot is valid' : 'a HEAD slot exists but none is valid' })
    }

    let top = validSlots[0]
    if (validSlots.length === 2) {
      if (a.generation === b.generation) {
        if (a.commit !== b.commit) return unknown('slots-disagree', { detail: `both slots are at generation ${a.generation} with different commits` })
      } else top = (a.generation as number) > (b.generation as number) ? a : b
    }
    const lowerSlot = validSlots.length === 2 && a.generation !== b.generation ? (top === a ? b : a) : null
    const lower = lowerSlot ? { generation: lowerSlot.generation as number, commit: lowerSlot.commit as string } : null
    const generation = top.generation as number
    const commitId = top.commit as string
    if (validSlots.length === 2 && a.projectId !== b.projectId) return unknown('mixed-projects', { detail: 'the two HEAD slots belong to different projects' })
    if (options.projectId !== undefined && top.projectId !== options.projectId) return unknown('other-project', { detail: 'HEAD belongs to another project' })

    const info = commitsByKey.get(`${generation}:${commitId}`)
    if (!info || info.status === 'missing') return unknown('newest-unverifiable', { problem: 'commit-missing', previous: lower })
    if (info.status === 'corrupt') return unknown('newest-unverifiable', { problem: 'commit-corrupt', previous: lower })
    if (info.status === 'unreadable') return unknown('unreadable', { detail: 'the official commit could not be read' })
    if (info.projectId !== top.projectId) return unknown('newest-unverifiable', { problem: 'commit-corrupt', previous: lower, detail: 'the commit belongs to another project than its slot' })

    const blob = await verifyBlob(info.ifc as BlobRef)
    if (blob.status === 'too-large') return unknown('newest-unverifiable', { problem: 'blob-too-large', previous: lower })
    if (blob.status === 'unreadable') return unknown('unreadable', { detail: 'the blob of the official commit could not be read' })
    if (blob.status === 'missing' || blob.status === 'corrupt') return unknown('newest-unverifiable', { problem: blob.status === 'missing' ? 'blob-missing' : 'blob-corrupt', previous: lower })

    const pending: { generation: number; id: string }[] = []
    for (const other of infos) {
      if (other.generation < generation || (other.generation === generation && other.id === commitId)) continue
      if (other.status === 'unreadable') return unknown('unreadable', { detail: 'a commit could not be read' })
      if (other.status !== 'valid') continue
      if (other.projectId !== info.projectId) return unknown('foreign-commit', { detail: `commit ${other.id} belongs to another project` })
      if (other.generation === generation) return unknown('fork', { detail: `two commits share generation ${generation}: ${commitId} and ${other.id}` })
      if (other.generation === generation + 1 && other.parent === commitId) pending.push({ generation: other.generation, id: other.id })
      else return unknown('unrelated-newer-commit', { detail: `commit ${other.id} (generation ${other.generation}) does not descend from the official one` })
    }
    return { state: 'official', reason: null, slot: top.name, generation, commitId, problem: null, previous: null, pending, detail: null }
  }

  // ---- The chain of every valid commit of the project, oldest first
  const versions: VersionDiagnosis[] = []
  const byId = new Map<string, VersionDiagnosis>()
  const anyId = new Map<string, CommitDiagnosis>()
  for (const info of infos) anyId.set(info.id, info)
  const refs = new Map<string, BlobRef>()
  if (mode === 'chain') for (const info of mine) refs.set(`${(info.ifc as BlobRef).hash}:${(info.ifc as BlobRef).size}`, info.ifc as BlobRef)
  progress('blobs', 0, refs.size)
  let blobsDone = 0
  const blobStatusOf = new Map<string, BlobStatus>()
  if (mode === 'chain') {
    for (const [cacheKey, ref] of refs) {
      blobStatusOf.set(cacheKey, (await verifyBlob(ref)).status)
      progress('blobs', ++blobsDone, refs.size)
    }
  }
  for (const info of mine) {
    const ifc = info.ifc as BlobRef
    const own: BlobStatus = mode === 'chain' ? (blobStatusOf.get(`${ifc.hash}:${ifc.size}`) as BlobStatus) : 'not-checked'
    let brokenAt: BrokenAt | null = null
    if (mode === 'chain') {
      if (info.generation > 1) {
        const parent = info.parent as string
        const parentVersion = byId.get(parent)
        const parentInfo = anyId.get(parent)
        if (parentVersion) {
          if (parentVersion.generation !== info.generation - 1) brokenAt = { generation: info.generation, commitId: info.id, problem: 'generation-gap' }
          else if (parentVersion.chain === 'broken') brokenAt = parentVersion.brokenAt
        } else if (!parentInfo || parentInfo.status === 'missing') brokenAt = { generation: info.generation - 1, commitId: parent, problem: 'parent-missing' }
        else if (parentInfo.status === 'unreadable') brokenAt = { generation: parentInfo.generation, commitId: parent, problem: 'unreadable' }
        else if (parentInfo.status === 'valid' && parentInfo.projectId !== projectId) brokenAt = { generation: parentInfo.generation, commitId: parent, problem: 'foreign-project' }
        else if (parentInfo.status === 'valid') brokenAt = { generation: info.generation, commitId: info.id, problem: 'generation-gap' }
        else brokenAt = { generation: parentInfo.generation, commitId: parent, problem: 'parent-corrupt' }
      }
      if (!brokenAt && own !== 'ok') brokenAt = { generation: info.generation, commitId: info.id, problem: own === 'missing' ? 'blob-missing' : own === 'corrupt' ? 'blob-corrupt' : own === 'too-large' ? 'blob-too-large' : 'unreadable' }
    }
    const version: VersionDiagnosis = { generation: info.generation, commitId: info.id, parent: info.parent, ifc, instanceId: info.instanceId, clientId: info.clientId, blob: own, chain: mode === 'chain' ? (brokenAt ? 'broken' : 'intact') : 'not-verified', brokenAt }
    versions.push(version)
    byId.set(info.id, version)
  }
  // A parent that exists but at a generation other than the one below is a gap even when it is intact on its own: covered above

  // ---- 'head' mode: only the official commit (and the pending ones) were looked at
  const chainVerified = mode === 'chain'
  let recoverable: VersionDiagnosis[] = []
  if (chainVerified) recoverable = versions.filter(version => version.chain === 'intact')
  // 'head' mode: nothing is certified as recoverable without its ancestors; what was seen is kept apart
  let headObservation: RecoverReport['headObservation'] = null
  if (!chainVerified && head.state === 'official') {
    const official = byId.get(head.commitId as string)
    if (official) headObservation = { generation: official.generation, commitId: official.commitId, ref: official.ifc, blobVerified: true, chainVerified: false }
  }

  // ---- Forks, anywhere in the history (HEAD only reports those at or above the official generation)
  const forks: ForkDiagnosis[] = []
  const byGeneration = new Map<number, string[]>()
  const byParent = new Map<string, string[]>()
  for (const version of versions) {
    byGeneration.set(version.generation, [...(byGeneration.get(version.generation) ?? []), version.commitId])
    if (version.parent !== null) byParent.set(version.parent, [...(byParent.get(version.parent) ?? []), version.commitId])
  }
  for (const [generation, commits] of [...byGeneration].sort((x, y) => x[0] - y[0])) if (commits.length > 1) forks.push({ kind: 'same-generation', generation, parent: null, commits: [...commits].sort() })
  for (const [parent, commits] of [...byParent].sort((x, y) => (x[0] < y[0] ? -1 : 1))) if (commits.length > 1) forks.push({ kind: 'same-parent', generation: null, parent, commits: [...commits].sort() })
  for (const fork of forks) find('error', 'fork', fork.kind === 'same-generation' ? `${fork.commits.length} commits share generation ${fork.generation}` : `${fork.commits.length} commits have the same parent ${fork.parent}`)

  // ---- Pending, unknown outcomes
  for (const item of head.pending) find('warn', 'pending-commit', `commit ${item.id} (generation ${item.generation}) was written but never published in HEAD: an interrupted save`, commitDirectory(item.generation, item.id))
  if (head.state === 'none') find('info', 'head-none', 'no version has ever been saved here')
  else if (head.state === 'official') find('info', 'head-official', `HEAD points at generation ${head.generation}`)
  else find('error', `head-${head.reason}`, head.detail ?? `HEAD is not official (${head.reason}${head.problem ? ': ' + head.problem : ''})`)
  if (head.state === 'unknown' && head.reason === 'no-valid-head' && mine.length === 1 && mine[0].generation === 1) find('warn', 'first-save-unpublished', 'one commit of generation 1 exists and HEAD does not point at it: an interrupted first save')
  for (const version of versions) if (version.chain === 'broken' && version.brokenAt) find('error', 'version-not-recoverable', `generation ${version.generation} (${version.commitId}) does not verify down to the origin: ${version.brokenAt.problem} at generation ${version.brokenAt.generation}`, commitDirectory(version.generation, version.commitId))

  // ---- Orphans
  const referenced = new Set(valid.map(info => (info.ifc as BlobRef).hash))
  const blobHashes: string[] = []
  progress('orphans', 0, 1)
  const rootList = await fs.list(BLOB_ROOT)
  if (rootList.ok) {
    for (const prefix of rootList.value) {
      if (prefix.kind !== 'directory' || !/^[0-9a-f]{2}$/.test(prefix.name)) {
        unexpected.push(`${BLOB_ROOT}/${prefix.name}`)
        continue
      }
      const inner = await fs.list(`${BLOB_ROOT}/${prefix.name}`)
      if (!inner.ok) {
        if (inner.code !== 'not-found') incomplete('blobs-unreadable', `${BLOB_ROOT}/${prefix.name} could not be listed (${inner.code})`, `${BLOB_ROOT}/${prefix.name}`)
        continue
      }
      for (const entry of inner.value) {
        if (entry.kind === 'directory' && isBlobHash(entry.name) && entry.name.startsWith(prefix.name)) blobHashes.push(entry.name)
        else unexpected.push(`${BLOB_ROOT}/${prefix.name}/${entry.name}`)
      }
    }
  } else if (rootList.code !== 'not-found') incomplete('blobs-unreadable', `${BLOB_ROOT} could not be listed (${rootList.code})`, BLOB_ROOT)
  blobHashes.sort()
  progress('orphans', 1, 1)
  // Only when the commits were all readable: a commit that could not be read may be the one that references a blob
  const orphanBlobs = complete ? blobHashes.filter(hash => !referenced.has(hash)) : []
  for (const hash of orphanBlobs) find('info', 'orphan-blob', `no commit points at blob ${hash}`, blobDirectory(hash))

  // Valid commits outside the history of the official one and not pending
  const orphanCommits: { generation: number; id: string }[] = []
  if (head.state === 'official' && complete) {
    const keep = new Set<string>(head.pending.map(item => item.id))
    let walk: CommitDiagnosis | undefined = anyId.get(head.commitId as string)
    while (walk && !keep.has(walk.id)) {
      keep.add(walk.id)
      walk = walk.parent === null ? undefined : anyId.get(walk.parent)
    }
    for (const info of mine) if (!keep.has(info.id)) orphanCommits.push({ generation: info.generation, id: info.id })
    for (const item of orphanCommits) find('warn', 'orphan-commit', `commit ${item.id} (generation ${item.generation}) is not in the history of the official version`, commitDirectory(item.generation, item.id))
  }
  for (const path of [...unexpected].sort()) find('info', 'unexpected-entry', 'not part of the layout', path)

  // ---- Ambiguity and candidate: nothing is chosen for anyone
  const intactTips = recoverable.filter(version => !recoverable.some(other => other.parent === version.commitId))
  const foreignProjects = projectId === null ? [] : projects.filter(project => project !== projectId)
  if (foreignProjects.length > 0) find('error', 'foreign-data', `the folder also holds valid data of ${foreignProjects.length} other project(s): no executable repair may be planned`)
  const ambiguous = severalProjects || foreignProjects.length > 0 || forks.length > 0 || intactTips.length > 1
  const futureFormat = slots.some(slot => slot.status === 'future-format')
  const repairBlockers = [...(complete ? [] : ['incomplete']), ...(forks.length > 0 ? ['fork'] : []), ...(foreignProjects.length > 0 || severalProjects ? ['foreign-projects'] : []), ...(futureFormat ? ['future-format'] : []), ...(ambiguous ? ['ambiguous'] : [])]
  let candidate: Candidate | null = null
  if (chainVerified && repairBlockers.length === 0 && intactTips.length === 1) {
    const tip = intactTips[0]
    const newer = versions.filter(version => version.generation > tip.generation).length
    candidate = { generation: tip.generation, commitId: tip.commitId, ref: tip.ifc, isOfficial: head.state === 'official' && head.commitId === tip.commitId, newerUnverifiable: newer }
  }
  if (ambiguous) find('error', 'ambiguous', 'more than one branch or project: no version is offered as the candidate')
  if (!complete) find('error', 'incomplete', 'some of the folder could not be read: the diagnosis is partial')

  // ---- Fingerprint: of everything observed
  const sortedBlobs = [...blobCache.values()].sort((x, y) => (x.hash === y.hash ? x.size - y.size : x.hash < y.hash ? -1 : 1))
  const fingerprint = await sha256(
    canonicalBytes({
      format: RECOVER_REPORT_FORMAT,
      mode,
      projectId,
      slots,
      commits: infos,
      blobs: sortedBlobs,
      blobDirectories: blobHashes,
      unexpected: [...unexpected].sort(),
    })
  )
  progress('done', 1, 1)

  return {
    format: RECOVER_REPORT_FORMAT,
    mode,
    projectId,
    complete,
    chainVerified,
    head,
    slots,
    commits: infos,
    blobs: sortedBlobs,
    versions,
    recoverable,
    headObservation,
    foreignProjects,
    repairBlockers,
    forks,
    ambiguous,
    candidate,
    orphans: { blobs: orphanBlobs, commits: orphanCommits },
    unexpected: [...unexpected].sort(),
    findings,
    fingerprint,
  }
}

// ---- Reading, all of it bounded ------------------------------------------------------------------------------------------------

async function readSlot(fs: Fs, name: SlotName): Promise<SlotDiagnosis> {
  const path = SLOT_FILES[name]
  const make = (status: SlotStatus, extra: Partial<SlotDiagnosis> = {}): SlotDiagnosis => ({ name, status, size: null, digest: null, generation: null, commit: null, projectId: null, code: null, ...extra })
  const sized = await fs.size(path)
  if (!sized.ok) return sized.code === 'not-found' ? make('absent') : make('unreadable', { code: sized.code })
  if (sized.value === 0) return make('empty', { size: 0 })
  if (sized.value > SLOT_MAX_BYTES) {
    // Not a slot, but a plausible size: its bytes are digested so that a repair can tell exactly what it would replace and back up
    if (sized.value > SLOT_DIGEST_MAX_BYTES) return make('oversized', { size: sized.value })
    const big = await fs.read(path, { maxBytes: SLOT_DIGEST_MAX_BYTES })
    if (!big.ok) return big.code === 'too-large' ? make('oversized', { size: sized.value }) : make('unreadable', { size: sized.value, code: big.code })
    return make('oversized', { size: sized.value, digest: await sha256(big.value) })
  }
  const read = await fs.read(path, { maxBytes: SLOT_MAX_BYTES })
  if (!read.ok) return read.code === 'too-large' ? make('oversized', { size: sized.value }) : make('unreadable', { size: sized.value, code: read.code })
  const digest = await sha256(read.value)
  const parsed = await parseSlot(read.value)
  if (parsed.ok) return make('valid', { size: read.value.length, digest, generation: parsed.slot.generation, commit: parsed.slot.commit, projectId: parsed.slot.projectId })
  return make(parsed.problem === 'future-format' ? 'future-format' : 'invalid', { size: read.value.length, digest })
}

async function resolveCommit(fs: Fs, key: { generation: number; id: string }): Promise<Resolved> {
  const result: Resolved = { status: 'missing', commit: null, attempts: [], unreadable: false }
  const directory = commitDirectory(key.generation, key.id)
  const listed = await fs.list(directory)
  if (!listed.ok) {
    if (listed.code !== 'not-found') {
      result.status = 'unreadable'
      result.unreadable = true
    }
    return result
  }
  let seen = 0
  for (const entry of listed.value) {
    if (entry.kind !== 'file' || !ATTEMPT_COMMIT.test(entry.name)) {
      result.attempts.push({ name: entry.name, reason: 'unexpected-entry' })
      continue
    }
    seen++
    const path = `${directory}/${entry.name}`
    const sized = await fs.size(path)
    if (!sized.ok) {
      result.attempts.push({ name: entry.name, reason: 'unreadable' })
      result.unreadable = true
      continue
    }
    if (sized.value === 0) {
      result.attempts.push({ name: entry.name, reason: 'empty' })
      continue
    }
    if (sized.value > COMMIT_MAX_BYTES) {
      result.attempts.push({ name: entry.name, reason: 'oversized' })
      continue
    }
    const read = await fs.read(path, { maxBytes: COMMIT_MAX_BYTES })
    if (!read.ok) {
      if (read.code === 'too-large') result.attempts.push({ name: entry.name, reason: 'oversized' })
      else {
        result.attempts.push({ name: entry.name, reason: 'unreadable' })
        result.unreadable = true
      }
      continue
    }
    const parsed = await parseCommit(read.value)
    if (!parsed.ok) result.attempts.push({ name: entry.name, reason: `invalid:${parsed.problem}` })
    else if (parsed.id !== key.id) result.attempts.push({ name: entry.name, reason: 'hash-mismatch' })
    else if (parsed.commit.generation !== key.generation) result.attempts.push({ name: entry.name, reason: 'wrong-generation' })
    else if (result.commit === null) result.commit = parsed.commit
    // A second valid attempt of the same commit is harmless: the first one stays
  }
  // Every attempt was examined, in any order: a valid one does not hide another that could not be read
  if (result.commit) {
    result.status = 'valid'
    return result
  }
  // Nothing valid: a read that failed is not proof of corruption
  result.status = result.unreadable ? 'unreadable' : seen === 0 ? 'missing' : 'corrupt'
  return result
}

async function examineBlob(fs: Fs, ref: BlobRef, maxBlob: number): Promise<BlobDiagnosis> {
  const done = (status: BlobStatus, attempts: AttemptDiagnosis[] = [], partial = false): BlobDiagnosis => ({ hash: ref.hash, size: ref.size, status, attempts, partial })
  // A reference over the limit is never looked at
  if (ref.size > maxBlob) return done('too-large')
  const directory = blobDirectory(ref.hash)
  const listed = await fs.list(directory)
  if (!listed.ok) return listed.code === 'not-found' ? done('missing') : done('unreadable', [], true)
  const attempts: AttemptDiagnosis[] = []
  let unreadable = false
  let verified = false
  for (const entry of listed.value) {
    if (entry.kind !== 'file' || !ATTEMPT_BLOB.test(entry.name)) {
      attempts.push({ name: entry.name, reason: 'unexpected-entry' })
      continue
    }
    const path = `${directory}/${entry.name}`
    const sized = await fs.size(path)
    if (!sized.ok) {
      attempts.push({ name: entry.name, reason: 'unreadable' })
      unreadable = true
      continue
    }
    if (sized.value > maxBlob) attempts.push({ name: entry.name, reason: 'oversized' })
    else if (sized.value === 0 && ref.size > 0) attempts.push({ name: entry.name, reason: 'empty' })
    else if (sized.value !== ref.size) attempts.push({ name: entry.name, reason: 'size-mismatch' })
    else {
      const read = await fs.read(path, { maxBytes: maxBlob })
      if (!read.ok) {
        attempts.push({ name: entry.name, reason: read.code === 'too-large' ? 'oversized' : 'unreadable' })
        if (read.code !== 'too-large') unreadable = true
      } else if (read.value.length !== ref.size) attempts.push({ name: entry.name, reason: 'size-mismatch' })
      else if ((await sha256(read.value)) !== ref.hash) attempts.push({ name: entry.name, reason: 'hash-mismatch' })
      else verified = true
    }
  }
  // Every attempt is examined, in any order: a valid copy does not hide an attempt that could not be read
  if (verified) return done('ok', attempts, unreadable)
  if (unreadable) return done('unreadable', attempts, true)
  // `readHead` says missing only when the directory holds nothing at all
  return done(listed.value.length === 0 ? 'missing' : 'corrupt', attempts)
}
