// P1-06a — `openVerified()`: open a project from its folder, READ-ONLY, and say exactly what was verified.
//
// It takes a `ReadOnlyStorage`: there is no way to write through it (and the blob reader built here refuses writes too). It never chooses for anyone: when the official
// version cannot be opened it OFFERS a verified older one and stops; opening that one is a second call the caller makes on purpose. Restoring is not done here (D-2 of the
// plan: restoring = opening an older version and, if the person decides, saving it as a NEW version; HEAD never moves back and history is never rewritten).
//
// What «verified» means here, and what it does not (spec §5.4: integrity is not authenticity):
//  - the bytes returned were read now, and their length and SHA-256 are exactly those the commit records (always, for the version that is opened);
//  - `chain` says what is known of its ancestry, and the three states are never mixed up:
//      'verified'      every commit and blob down to generation 1 was checked in this call (`verifyChain: true`)
//      'not-verified'  not checked (the cheap default): the version's own bytes are verified, its history is not claimed
//      'broken'        checked, and something in the ancestry does not verify (`brokenAt` says what and where)
//      'unknown'       a read failed during the check: nothing can be concluded either way
//  - nobody claims the file was not altered by someone who controls the storage and rewrote the hashes too.
//
// `openVerifiedWithoutBytes()` (MEM-4, stage 1) makes the same diagnosis and the same choice of version for callers that need the verdict and not the bytes (the export reads and verifies
// the IFC it packages by itself). It hands NO bytes over, so it never says `opened`: its own status is `verified-without-bytes`, which says only that the chain pass of this call read the
// stored blob of the version and found its length and SHA-256 equal to the commit's (`version.blob` is 'ok'). The version is NOT re-read, so nothing here is a statement about bytes at a
// later instant: whoever uses the bytes must verify them when it reads them. It requires `verifyChain: true` (the blob is only examined by the chain pass) and fails closed without it.

import { DEFAULT_MAX_BLOB_BYTES, createBlobStore, type BlobRef, type BlobStore } from './blobStore.ts'
import { fail, type StorageAdapter } from './contract.ts'
import { memoryLocks } from './locks.ts'
import type { ReadOnlyStorage } from './readOnly.ts'
import { recover, type BlobStatus, type BrokenAt, type Finding, type RecoverReport, type VersionDiagnosis } from './recover.ts'
import { sha256 } from './sha256.ts'

export type ChainState = 'verified' | 'not-verified' | 'broken' | 'unknown'

export interface VersionSummary {
  generation: number
  commitId: string
  ifc: BlobRef
  // Who wrote it (null in commits that predate the identities of P1-04e)
  instanceId: string | null
  clientId: string | null
  // What was checked about THIS version's own bytes in this call: 'ok' only when they were read and verified; 'not-checked' for the others in a listing
  blob: BlobStatus
  chain: 'intact' | 'broken' | 'not-verified'
  brokenAt: BrokenAt | null
  // The version the folder's HEAD points at
  isOfficial: boolean
}

export type OpenCause =
  | 'invalid-input'
  | 'unsupported-storage' // the storage does not offer bounded reads (contract v2)
  | 'aborted'
  | 'no-project' // nothing of UniFC in this folder
  | 'other-project' // the folder belongs to another project than the one asked for
  | 'foreign-data' // commits of another project share the folder
  | 'future-format' // written by a newer UniFC: not read, not touched
  | 'unreadable' // a read failed (permission, I/O): nothing can be concluded
  | 'damaged-head' // no valid HEAD slot, or a damaged one that may hide a newer version
  | 'head-unverifiable' // the newest version's commit or bytes are missing or corrupt (`problem` says which)
  | 'ambiguous' // more than one branch (fork, slots that disagree, a newer commit that is not a child)
  | 'blob-missing'
  | 'blob-corrupt'
  | 'blob-too-large'
  | 'version-not-found'

export interface OpenOptions {
  // The project the caller expects. Without it, a folder holding several projects is `ambiguous`.
  projectId?: string
  // Open this version instead of the official one (a generation and the id of its commit, both must match)
  version?: { generation: number; commitId: string }
  // Check the whole ancestry of the opened version (and of every version listed) instead of only its own bytes. Slower; the caller decides.
  verifyChain?: boolean
  // Largest version that is read (default 50 MiB, the blob store's). A larger one is `blob-too-large`, without being loaded.
  maxBytes?: number
  signal?: AbortSignal
}

interface Common {
  projectId: string | null
  // Every valid commit of the project, oldest first
  versions: VersionSummary[]
  findings: Finding[]
  // False when something could not be read: what is said about the rest is partial
  diagnosisComplete: boolean
}

type Opened = Common & {
  status: 'opened'
  version: VersionSummary
  bytes: Uint8Array
  // SHA-256 of `bytes`, computed here and equal to `version.ifc.hash`
  sha256: string
  chain: ChainState
  isOfficial: boolean
}
// The official version cannot be opened; this verified older one is OFFERED. Nothing was opened.
type AlternativeOffered = Common & { status: 'alternative-offered'; cause: OpenCause; problem: string | null; offer: VersionSummary; newerUnverifiable: number }
type CannotOpen = Common & { status: 'cannot-open'; cause: OpenCause; problem: string | null; message: string }

export type OpenResult = Opened | AlternativeOffered | CannotOpen

// ---- The variant that hands no bytes over (see the header). A different status, a different options type and a different result type: it can never be taken for an `opened`.
export interface VerifyOnlyOptions extends Omit<OpenOptions, 'verifyChain'> {
  // Required, and `true`: the stored blob of the version is only examined by the chain pass of the diagnosis
  verifyChain: true
}
export type VerifiedWithoutBytes = Common & {
  status: 'verified-without-bytes'
  // `blob` is 'ok': the chain pass read the stored blob and its length and SHA-256 are the commit's
  version: VersionSummary
  chain: ChainState
  isOfficial: boolean
}
export type VerifyWithoutBytesResult = VerifiedWithoutBytes | AlternativeOffered | CannotOpen

const noLocks = memoryLocks()

// A full-adapter-shaped view whose two write members refuse: what the read-only engines hand to stores that only read (a mistake could not write either)
export function refusingWrites(storage: ReadOnlyStorage): StorageAdapter {
  const refuse = async () => fail<never>('io-error', 'read-only view')
  return Object.freeze({
    capabilities: storage.capabilities,
    read: (path: string, options?: Parameters<ReadOnlyStorage['read']>[1]) => storage.read(path, options),
    size: (path: string) => storage.size(path),
    exists: (path: string) => storage.exists(path),
    list: (directory: string) => storage.list(directory),
    writeAtomic: refuse,
    createIfAbsent: refuse,
  })
}

// The blob store only needs reads here
export function blobReader(storage: ReadOnlyStorage, maxBytes: number): BlobStore {
  return createBlobStore(refusingWrites(storage), { locks: noLocks, maxBytes })
}

function summary(version: VersionDiagnosis, official: string | null, blob: BlobStatus = version.blob): VersionSummary {
  return {
    generation: version.generation,
    commitId: version.commitId,
    ifc: version.ifc,
    instanceId: version.instanceId,
    clientId: version.clientId,
    blob,
    chain: version.chain,
    brokenAt: version.brokenAt,
    isOfficial: version.commitId === official,
  }
}

const listing = (report: RecoverReport): VersionSummary[] => report.versions.map(version => summary(version, report.head.state === 'official' ? report.head.commitId : null))

function common(report: RecoverReport): Common {
  return { projectId: report.projectId, versions: listing(report), findings: report.findings, diagnosisComplete: report.complete }
}

function causeOfHead(report: RecoverReport): { cause: OpenCause; problem: string | null } {
  const { head } = report
  const problem = head.problem
  switch (head.reason) {
    case 'unreadable':
      return { cause: 'unreadable', problem }
    case 'future-format':
      return { cause: 'future-format', problem }
    case 'other-project':
    case 'mixed-projects':
      return { cause: 'other-project', problem }
    case 'foreign-commit':
      return { cause: 'foreign-data', problem }
    case 'fork':
    case 'slots-disagree':
    case 'unrelated-newer-commit':
      return { cause: 'ambiguous', problem }
    case 'newest-unverifiable':
      return { cause: 'head-unverifiable', problem }
    case 'damaged-slot':
    case 'no-valid-head':
    default:
      return { cause: 'damaged-head', problem }
  }
}

const chainOf = (version: VersionDiagnosis, complete: boolean): ChainState => (version.chain === 'intact' ? 'verified' : version.chain === 'not-verified' ? 'not-verified' : complete ? 'broken' : 'unknown')

const cannot = (report: RecoverReport, cause: OpenCause, message: string, problem: string | null = null): CannotOpen => ({ status: 'cannot-open', cause, problem, message, ...common(report) })
// Nothing was diagnosed, or what was must not be shown: the verdict alone
const nothing = (options: { projectId?: string }, cause: OpenCause, message: string): CannotOpen => ({ status: 'cannot-open', cause, problem: null, message, projectId: options.projectId ?? null, versions: [], findings: [], diagnosisComplete: false })
const storageFailed = (options: { projectId?: string }, error: unknown): CannotOpen => nothing(options, 'unreadable', `the storage failed while reading: ${error instanceof Error ? error.message : String(error)}`)

// A storage that throws instead of answering with a result is an unreadable storage: nothing is concluded, and nothing is opened
export async function openVerified(storage: ReadOnlyStorage, options: OpenOptions = {}): Promise<OpenResult> {
  try {
    return await openCore(storage, options)
  } catch (error) {
    return storageFailed(options, error)
  }
}

// The same, for a caller that does not need the bytes. A throwing storage is the same `unreadable`; nothing is concluded.
export async function openVerifiedWithoutBytes(storage: ReadOnlyStorage, options: VerifyOnlyOptions): Promise<VerifyWithoutBytesResult> {
  try {
    return await verifyCore(storage, options)
  } catch (error) {
    return storageFailed(options, error)
  }
}

// The diagnosis and the choice of the version: everything up to (and not including) reading any bytes. Shared by both variants, so that they choose, offer and refuse in exactly the same way.
interface Selected {
  wanted: VersionDiagnosis
  report: RecoverReport
  maxBytes: number
}
async function select(storage: ReadOnlyStorage, options: OpenOptions): Promise<Selected | AlternativeOffered | CannotOpen> {
  const empty = (cause: OpenCause, message: string): CannotOpen => nothing(options, cause, message)
  if (typeof storage !== 'object' || storage === null) return empty('invalid-input', 'no storage was given')
  if (options.version !== undefined && !(Number.isSafeInteger(options.version.generation) && typeof options.version.commitId === 'string')) return empty('invalid-input', 'a version needs a generation and a commit id')
  // Not a number, not an integer, or negative: refused (NaN would make every size comparison false, that is, no limit at all)
  if (options.maxBytes !== undefined && !(Number.isSafeInteger(options.maxBytes) && options.maxBytes >= 0)) return empty('invalid-input', 'maxBytes must be a non-negative integer')
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BLOB_BYTES

  // The cheap diagnosis first (the official commit and its bytes); the whole ancestry only when the caller asks, or when it is needed to OFFER something
  const first = await recover(storage, { projectId: options.projectId, mode: options.verifyChain ? 'chain' : 'head', maxBlobBytes: maxBytes, signal: options.signal })
  if (!first.ok) {
    if (first.code === 'aborted') return empty('aborted', first.message)
    return empty(first.code === 'unsupported-contract' ? 'unsupported-storage' : 'invalid-input', first.message)
  }
  let report = first.report

  // ---- Which version is wanted
  let wanted: VersionDiagnosis | undefined
  // Written by a newer UniFC: not read and not opened, not even a version chosen by hand (its meaning may have changed)
  if (report.head.state === 'unknown' && report.head.reason === 'future-format') return cannot(report, 'future-format', report.head.detail ?? 'the folder was written by a newer UniFC')
  // Two projects in the folder and none asked for: not guessed
  if (report.head.state === 'unknown' && report.head.reason === 'mixed-projects' && options.projectId === undefined) return cannot(report, 'ambiguous', report.head.detail ?? 'the folder holds several projects and none was asked for')
  if (options.version !== undefined) {
    wanted = report.versions.find(version => version.generation === options.version!.generation && version.commitId === options.version!.commitId)
    if (!wanted) return cannot(report, 'version-not-found', `no valid version with generation ${options.version.generation} and that commit id exists in this project`)
  } else {
    if (report.head.state === 'none') return cannot(report, 'no-project', 'this folder holds no version of any project')
    if (report.head.state === 'official') wanted = report.versions.find(version => version.commitId === report.head.commitId)
  }

  // ---- The official version cannot be taken as it is: say why, and offer a verified older one only when exactly one is certain
  if (!wanted) {
    if (report.mode !== 'chain') {
      const deep = await recover(storage, { projectId: options.projectId, mode: 'chain', maxBlobBytes: maxBytes, signal: options.signal })
      if (!deep.ok && deep.code === 'aborted') return empty('aborted', deep.message)
      if (deep.ok) report = deep.report
    }
    // The cause is read from the report that the offer comes from (the folder may have changed between the two readings)
    const { cause, problem } = causeOfHead(report)
    const candidate = report.candidate
    const offered = candidate && !candidate.isOfficial ? report.versions.find(version => version.commitId === candidate.commitId) : undefined
    if (offered && !report.ambiguous) return { status: 'alternative-offered', cause, problem, offer: summary(offered, null), newerUnverifiable: candidate!.newerUnverifiable, ...common(report) }
    return cannot(report, cause, report.head.detail ?? `HEAD cannot be taken as the official version (${report.head.reason ?? 'unknown'}) and no single verified version can be offered`, problem)
  }

  // ---- A version over the limit is refused without being read; a cancelled call does not go on
  if (wanted.ifc.size > maxBytes) return cannot(report, 'blob-too-large', `the version holds ${wanted.ifc.size} bytes, over the limit of ${maxBytes}`)
  if (options.signal?.aborted) return empty('aborted', 'the operation was aborted')
  return { wanted, report, maxBytes }
}

async function openCore(storage: ReadOnlyStorage, options: OpenOptions): Promise<OpenResult> {
  const selected = await select(storage, options)
  if ('status' in selected) return selected
  const { wanted, report, maxBytes } = selected

  // ---- Read the bytes of the chosen version and verify them against the commit, now
  const read = await blobReader(storage, maxBytes).get(wanted.ifc)
  // Aborted while reading: whatever was read is not handed over
  if (options.signal?.aborted) return nothing(options, 'aborted', 'the operation was aborted')
  if (!read.ok) {
    const cause: OpenCause = read.code === 'not-found' ? 'blob-missing' : read.code === 'corrupt' ? 'blob-corrupt' : read.code === 'too-large' ? 'blob-too-large' : 'unreadable'
    return cannot(report, cause, `the bytes of generation ${wanted.generation} could not be verified (${read.code})`, read.code)
  }
  // The blob store already compared length and hash; this comparison is the one the result promises, made on the exact bytes handed over
  const digest = await sha256(read.bytes)
  if (digest !== wanted.ifc.hash || read.bytes.length !== wanted.ifc.size) return cannot(report, 'blob-corrupt', `the bytes of generation ${wanted.generation} do not match the commit`, 'hash-mismatch')

  const official = report.head.state === 'official' ? report.head.commitId : null
  const version = summary(wanted, official, 'ok')
  return {
    status: 'opened',
    version,
    bytes: read.bytes,
    sha256: digest,
    chain: chainOf(wanted, report.complete),
    isOfficial: version.isOfficial,
    ...common(report),
    // The entry of the opened version in the list says what was checked about it
    versions: listing(report).map(entry => (entry.commitId === version.commitId ? version : entry)),
  }
}

// What the chain pass found about the stored blob, as the cause (and `problem`) that a read of it would have given for the same fault
const faultOfBlob = (status: BlobStatus): { cause: OpenCause; problem: string } =>
  status === 'missing' ? { cause: 'blob-missing', problem: 'not-found' } : status === 'corrupt' ? { cause: 'blob-corrupt', problem: 'corrupt' } : status === 'too-large' ? { cause: 'blob-too-large', problem: 'too-large' } : { cause: 'unreadable', problem: status }

async function verifyCore(storage: ReadOnlyStorage, options: VerifyOnlyOptions): Promise<VerifyWithoutBytesResult> {
  // The blob of the version is only examined by the chain pass: without it nothing could be said, so nothing is (a caller that gets around the type still gets a refusal)
  if (options.verifyChain !== true) return nothing(options, 'invalid-input', 'verification without bytes needs verifyChain: true')
  const selected = await select(storage, options)
  if ('status' in selected) return selected
  const { wanted, report } = selected

  // Nothing is read here. A blob that the chain pass did not find 'ok' is not verified, whatever the reason ('not-checked' included: it fails closed)
  if (wanted.blob !== 'ok') {
    const { cause, problem } = faultOfBlob(wanted.blob)
    return cannot(report, cause, `the bytes of generation ${wanted.generation} could not be verified (${problem})`, problem)
  }
  // A cancelled call does not return a verdict
  if (options.signal?.aborted) return nothing(options, 'aborted', 'the operation was aborted')

  const official = report.head.state === 'official' ? report.head.commitId : null
  const version = summary(wanted, official, 'ok')
  return {
    status: 'verified-without-bytes',
    version,
    chain: chainOf(wanted, report.complete),
    isOfficial: version.isOfficial,
    ...common(report),
    // The entry of the verified version in the list says what was checked about it
    versions: listing(report).map(entry => (entry.commitId === version.commitId ? version : entry)),
  }
}
