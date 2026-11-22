// P1-06b — `exportPackage()`: a project package from a store, READ-ONLY (plan addendum v0.3 §1, §2, §4; ADR-P1-06-02).
//
// Two operations that are never confused:
//  - `versions` (the normal export): only when the whole chain up to the official HEAD verifies in this call (`openVerified` with `verifyChain: true` says `opened`, the version
//    is official, the chain `verified`, and no read failed). Otherwise it is REFUSED with the cause and no file is produced. Nothing is offered or done for the caller.
//  - `recovery-partial` (D-3): a separate call, with the tip chosen expressly among versions whose chain verifies down to generation 1. Its manifest says `partial-recovery`, records
//    the source's HEAD as NOT verified and how many valid commits above the tip were left out. It is refused when nothing is missing (then the normal export applies), so the label
//    is never attached to a chain that was in fact complete.
//
// The package carries the original canonical bytes of each commit (re-encoded from the verified commit and compared with its id) and the IFC of each version. The source is
// only read; before it is returned, the package just built is read back with `verifyPackage` and must say the same chain.

import { canonicalBytes } from './canonicalJson.ts'
import { encodeCommit, validProjectId, type CommitV1 } from './commitFormat.ts'
import { createCommitStore } from './commitStore.ts'
import { blobReader, openVerified, refusingWrites } from './openVerified.ts'
import { MANIFEST_ENTRY, MANIFEST_MAX_BYTES, PACKAGE_FORMAT, PACKAGE_FORMAT_VERSION, commitEntryName, ifcEntryName, type PackageKind, type PackageManifest, type PackageVersion } from './packageFormat.ts'
import type { ReadOnlyStorage } from './readOnly.ts'
import { verifyPackage } from './importPackage.ts'
import { ZIP_CEILINGS, resolveLimits, writeStoredZip, type ZipLimits } from './zipStored.ts'

export type ExportCause = 'invalid-input' | 'not-verifiable' | 'tip-not-verified' | 'not-partial' | 'too-large' | 'unreadable' | 'aborted' | 'internal-check-failed'

export interface ExportOptions {
  projectId: string
  // The normal export is `versions` (the default) and always takes the official HEAD. `recovery-partial` needs `tip`.
  kind?: PackageKind
  tip?: { generation: number; commitId: string }
  limits?: Partial<ZipLimits>
  signal?: AbortSignal
}

export type ExportResult =
  | { ok: true; bytes: Uint8Array; manifest: PackageManifest; fileNameSuffix: string }
  // `detail`: the cause `openVerified` gave, when that is what stopped the export
  | { ok: false; cause: ExportCause; message: string; detail: string | null }

const fail = (cause: ExportCause, message: string, detail: string | null = null): ExportResult => ({ ok: false, cause, message, detail })

export async function exportPackage(storage: ReadOnlyStorage, options: ExportOptions): Promise<ExportResult> {
  try {
    return await exportCore(storage, options)
  } catch (error) {
    return fail('unreadable', `the source failed while reading: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function exportCore(storage: ReadOnlyStorage, options: ExportOptions): Promise<ExportResult> {
  if (typeof storage !== 'object' || storage === null || typeof options !== 'object' || options === null || !validProjectId(options.projectId)) return fail('invalid-input', 'a source and a project id are needed')
  const kind: PackageKind = options.kind ?? 'versions'
  if (kind !== 'versions' && kind !== 'recovery-partial') return fail('invalid-input', 'unknown package kind')
  if (kind === 'versions' && options.tip !== undefined) return fail('invalid-input', 'the normal export always takes the official HEAD: a tip is only for recovery-partial')
  if (kind === 'recovery-partial' && !(options.tip && Number.isSafeInteger(options.tip.generation) && options.tip.generation >= 1 && typeof options.tip.commitId === 'string')) return fail('invalid-input', 'a recovery-partial export needs the tip, chosen expressly')
  const limits = resolveLimits(options.limits)
  if (!limits) return fail('invalid-input', 'limits must be non-negative integers')
  const { projectId, signal } = options

  // ---- What is being exported, verified in this call
  let tip: { generation: number; commitId: string }
  let origin: PackageManifest['origin']
  if (kind === 'versions') {
    const opened = await openVerified(storage, { projectId, verifyChain: true, maxBytes: limits.maxEntryBytes, signal })
    if (opened.status === 'cannot-open' && opened.cause === 'aborted') return fail('aborted', 'the export was cancelled', 'aborted')
    if (opened.status !== 'opened') return fail('not-verifiable', `the chain up to the official version cannot be verified (${opened.cause}): nothing was exported`, opened.cause)
    if (!opened.isOfficial || opened.chain !== 'verified' || !opened.diagnosisComplete) return fail('not-verifiable', `the whole chain could not be verified (chain: ${opened.chain}${opened.diagnosisComplete ? '' : ', some reads failed'}): nothing was exported`, opened.chain)
    tip = { generation: opened.version.generation, commitId: opened.version.commitId }
    origin = { headGeneration: tip.generation, headCommit: tip.commitId, headVerified: true, unverifiedAbove: 0 }
  } else {
    const wanted = options.tip as { generation: number; commitId: string }
    const opened = await openVerified(storage, { projectId, verifyChain: true, maxBytes: limits.maxEntryBytes, version: wanted, signal })
    if (opened.status === 'cannot-open' && opened.cause === 'aborted') return fail('aborted', 'the export was cancelled', 'aborted')
    if (opened.status !== 'opened' || opened.chain !== 'verified') return fail('tip-not-verified', `the chosen version does not verify down to generation 1 (${opened.status === 'opened' ? `chain: ${opened.chain}` : opened.cause}): nothing was exported`, opened.status === 'opened' ? opened.chain : opened.cause)
    const official = opened.versions.find(version => version.isOfficial)
    if (official && official.generation === wanted.generation && official.commitId === wanted.commitId && opened.diagnosisComplete) return fail('not-partial', 'the chosen version is the verified official one and nothing is missing: use the normal export, a recovery export is only for a damaged chain')
    tip = wanted
    origin = { headGeneration: official ? official.generation : null, headCommit: official ? official.commitId : null, headVerified: false, unverifiedAbove: opened.versions.filter(version => version.generation > wanted.generation).length }
  }
  if (signal?.aborted) return fail('aborted', 'the export was cancelled', 'aborted')

  // ---- The chain, newest to oldest, each commit read and re-encoded: its canonical bytes must hash to its id
  const commitStore = createCommitStore(refusingWrites(storage))
  const chain: { commit: CommitV1; bytes: Uint8Array; id: string }[] = []
  let key: { generation: number; id: string } = { generation: tip.generation, id: tip.commitId }
  for (let generation = tip.generation; generation >= 1; generation--) {
    const read = await commitStore.get(key)
    if (!read.ok) return fail('not-verifiable', `the commit of generation ${generation} could not be read (${read.code}): nothing was exported`, read.code)
    const commit = read.commit
    const encoded = await encodeCommit(commit)
    if (encoded.id !== key.id || commit.generation !== generation || commit.projectId !== projectId) return fail('not-verifiable', `the commit of generation ${generation} is not the one its id says: nothing was exported`, 'commit-mismatch')
    chain.push({ commit, bytes: encoded.bytes, id: encoded.id })
    if (generation === 1) {
      if (commit.parent !== null) return fail('not-verifiable', 'generation 1 has a parent: nothing was exported', 'commit-mismatch')
    } else key = { generation: generation - 1, id: commit.parent as string }
  }
  chain.reverse()

  // ---- Sizes, before a single IFC is read or any buffer is reserved
  const entries = 1 + 2 * chain.length
  if (entries > limits.maxEntries) return fail('too-large', `${chain.length} versions need ${entries} entries, over the limit of ${limits.maxEntries}`)
  let total = 0
  for (const item of chain) {
    if (item.bytes.length > limits.maxEntryBytes || item.commit.ifc.size > limits.maxEntryBytes) return fail('too-large', `generation ${item.commit.generation} has an entry over the limit of ${limits.maxEntryBytes} bytes`)
    total += item.bytes.length + item.commit.ifc.size
  }
  // The manifest: a fixed part plus about 300 bytes per version; counted with margin (the writer then checks the exact total)
  total += 1024 + chain.length * 512
  if (total > limits.maxTotalBytes) return fail('too-large', `the package would need up to ${total} bytes, over the limit of ${limits.maxTotalBytes}`)

  // ---- The IFC of every version, read and verified one at a time
  const reader = blobReader(storage, limits.maxEntryBytes)
  const files: { name: string; data: Uint8Array }[] = []
  const versions: PackageVersion[] = []
  const bodies: { name: string; data: Uint8Array }[] = []
  for (const item of chain) {
    if (signal?.aborted) return fail('aborted', 'the export was cancelled', 'aborted')
    const read = await reader.get(item.commit.ifc)
    if (!read.ok) return fail('not-verifiable', `the IFC of generation ${item.commit.generation} could not be verified (${read.code}): nothing was exported`, read.code)
    versions.push({ generation: item.commit.generation, commitId: item.id, parent: item.commit.parent, ifc: { hash: item.commit.ifc.hash, size: item.commit.ifc.size } })
    bodies.push({ name: commitEntryName(item.commit.generation), data: item.bytes }, { name: ifcEntryName(item.commit.generation), data: read.bytes })
  }
  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    kind,
    completeness: kind === 'versions' ? 'complete' : 'partial-recovery',
    projectId,
    tip,
    origin,
    versions,
    integrity: 'content-hashes-only-not-authenticity',
    excludes: { externalFiles: 'not-included', folderBinding: 'not-included' },
    // Always the format's own ceilings, never the caller's options: the same chain gives the same package whatever limits were used to check it
    limits: { ...ZIP_CEILINGS },
  }
  const manifestBytes = canonicalBytes(manifest)
  if (manifestBytes.length > MANIFEST_MAX_BYTES) return fail('too-large', 'the manifest is over its size limit')
  files.push({ name: MANIFEST_ENTRY, data: manifestBytes }, ...bodies)

  const zip = writeStoredZip(files, limits)
  if (!zip.ok) return fail(zip.code === 'invalid-input' || zip.code === 'bad-name' ? 'internal-check-failed' : 'too-large', zip.message, zip.code)

  // ---- What was built is read back: it must verify and say the same chain
  const check = await verifyPackage(zip.bytes, { limits })
  if (!check.ok || check.package.tip.commitId !== tip.commitId || check.package.versions.length !== chain.length) return fail('internal-check-failed', `the package just built does not verify (${check.ok ? 'different chain' : check.cause}): nothing was exported`, check.ok ? null : check.cause)
  return { ok: true, bytes: zip.bytes, manifest, fileNameSuffix: kind === 'versions' ? 'versions.unifc.zip' : 'recovery.unifc.zip' }
}
