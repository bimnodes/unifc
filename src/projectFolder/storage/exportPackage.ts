// P1-06b / P1-06b′ — `exportPackage()` and `exportProjectPackage()`: a project package from a store, READ-ONLY (plan addenda v0.3 and v0.4; ADR-P1-06-02).
//
// Three operations that are never confused:
//  - `versions` (the normal export): only when the whole chain up to the official HEAD verifies in this call (`openVerifiedWithoutBytes` says `verified-without-bytes`, the version
//    is official, the chain `verified`, and no read failed). Otherwise it is REFUSED with the cause and no file is produced. Its words are `chain-to-head`: the verified chain from
//    generation 1 to HEAD and NOTHING ELSE; every valid commit of the folder that is not in it is listed in `outsideChain` (A of the architect's review), never silently dropped.
//  - `recovery-partial` (D-3): a separate call, with the tip chosen expressly among versions whose chain verifies down to generation 1. Its manifest says `partial-recovery`, records
//    the source's HEAD as NOT verified and how many valid commits above the tip were left out. It is refused when nothing is missing (then the normal export applies).
//  - `project` (`exportProjectPackage`): the same chain as `versions`, plus the files that the IFC of HEAD refers to, read through an injected `ResourceSource`. `complete` only when
//    every reference of HEAD went in; otherwise `with-missing-resources` and each missing one says why. Resources that only older versions refer to are not included, and the
//    manifest says so.
//
// The package carries the original canonical bytes of each commit (re-encoded from the verified commit and compared with its id) and the IFC of each version. The source is
// only read; before it is returned, the package just built is read back with `verifyPackage` and must say the same chain (and, for a project, the same resources).
//
// The verdict on the chain comes from `openVerifiedWithoutBytes`: the export never used the bytes `openVerified` hands over, because it reads and verifies the IFC of EVERY version
// itself, below (`reader.get`: length and SHA-256 against the commit, at the moment of reading). A blob that changes after the verdict is refused there, not trusted from before.

import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { encodeCommit, validProjectId, type CommitV1 } from './commitFormat.ts'
import { createCommitStore } from './commitStore.ts'
import { blobReader, openVerifiedWithoutBytes, refusingWrites } from './openVerified.ts'
import {
  MANIFEST_ENTRY,
  MANIFEST_MAX_BYTES,
  MISSING_REASONS,
  OUTSIDE_MAX,
  PACKAGE_FORMAT,
  RESOURCES_MAX,
  RESOURCE_TEXT_MAX,
  PACKAGE_FORMAT_VERSION,
  commitEntryName,
  ifcEntryName,
  resourceEntryName,
  type MissingReason,
  type OutsideVersion,
  type PackageKind,
  type PackageManifest,
  type PackageResource,
  type PackageVersion,
} from './packageFormat.ts'
import type { ReadOnlyStorage } from './readOnly.ts'
import { inventoryResources, type ResourceSource } from './resourceInventory.ts'
import { sha256 } from './sha256.ts'
import { verifyPackage } from './importPackage.ts'
import { ZIP_CEILINGS, resolveLimits, writeStoredZip, type ZipLimits } from './zipStored.ts'

export type ExportCause = 'invalid-input' | 'not-verifiable' | 'tip-not-verified' | 'not-partial' | 'too-large' | 'unreadable' | 'aborted' | 'internal-check-failed'

export interface ExportOptions {
  projectId: string
  // The normal export is `versions` (the default) and always takes the official HEAD. `recovery-partial` needs `tip`.
  kind?: Exclude<PackageKind, 'project'>
  tip?: { generation: number; commitId: string }
  limits?: Partial<ZipLimits>
  signal?: AbortSignal
}

export type ExportResult =
  | {
      ok: true
      bytes: Uint8Array
      manifest: PackageManifest
      fileNameSuffix: string
      // Valid commits of the source that are not in the package (never silently dropped)
      outsideChain: { versions: OutsideVersion[]; truncated: boolean }
      // `project` only
      resources?: { included: number; missing: number }
    }
  // `detail`: the cause `openVerified` gave, when that is what stopped the export
  | { ok: false; cause: ExportCause; message: string; detail: string | null }

const fail = (cause: ExportCause, message: string, detail: string | null = null): ExportResult => ({ ok: false, cause, message, detail })

export async function exportPackage(storage: ReadOnlyStorage, options: ExportOptions): Promise<ExportResult> {
  return guarded(() => exportCore(storage, options, null))
}

export async function exportProjectPackage(storage: ReadOnlyStorage, source: ResourceSource, options: Omit<ExportOptions, 'kind' | 'tip'>): Promise<ExportResult> {
  if (typeof source !== 'object' || source === null || typeof source.read !== 'function') return fail('invalid-input', 'a resource source is needed')
  return guarded(() => exportCore(storage, options as ExportOptions, source))
}

async function guarded(run: () => Promise<ExportResult>): Promise<ExportResult> {
  try {
    return await run()
  } catch (error) {
    return fail('unreadable', `the source failed while reading: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function exportCore(storage: ReadOnlyStorage, options: ExportOptions, source: ResourceSource | null): Promise<ExportResult> {
  if (typeof storage !== 'object' || storage === null || typeof options !== 'object' || options === null || !validProjectId(options.projectId)) return fail('invalid-input', 'a source and a project id are needed')
  const kind: PackageKind = source ? 'project' : (options.kind ?? 'versions')
  if (kind !== 'versions' && kind !== 'recovery-partial' && kind !== 'project') return fail('invalid-input', 'unknown package kind')
  if (kind !== 'recovery-partial' && options.tip !== undefined) return fail('invalid-input', 'the normal and project exports always take the official HEAD: a tip is only for recovery-partial')
  if (kind === 'recovery-partial' && !(options.tip && Number.isSafeInteger(options.tip.generation) && options.tip.generation >= 1 && typeof options.tip.commitId === 'string')) return fail('invalid-input', 'a recovery-partial export needs the tip, chosen expressly')
  const limits = resolveLimits(options.limits)
  if (!limits) return fail('invalid-input', 'limits must be non-negative integers')
  const { projectId, signal } = options

  // ---- What is being exported, verified in this call
  let tip: { generation: number; commitId: string }
  let origin: PackageManifest['origin']
  let known: { generation: number; commitId: string }[]
  if (kind !== 'recovery-partial') {
    const opened = await openVerifiedWithoutBytes(storage, { projectId, verifyChain: true, maxBytes: limits.maxEntryBytes, signal })
    if (opened.status === 'cannot-open' && opened.cause === 'aborted') return fail('aborted', 'the export was cancelled', 'aborted')
    if (opened.status !== 'verified-without-bytes') return fail('not-verifiable', `the chain up to the official version cannot be verified (${opened.cause}): nothing was exported`, opened.cause)
    if (!opened.isOfficial || opened.chain !== 'verified' || !opened.diagnosisComplete) return fail('not-verifiable', `the whole chain could not be verified (chain: ${opened.chain}${opened.diagnosisComplete ? '' : ', some reads failed'}): nothing was exported`, opened.chain)
    tip = { generation: opened.version.generation, commitId: opened.version.commitId }
    origin = { headGeneration: tip.generation, headCommit: tip.commitId, headVerified: true, unverifiedAbove: 0 }
    known = opened.versions
  } else {
    const wanted = options.tip as { generation: number; commitId: string }
    const opened = await openVerifiedWithoutBytes(storage, { projectId, verifyChain: true, maxBytes: limits.maxEntryBytes, version: wanted, signal })
    if (opened.status === 'cannot-open' && opened.cause === 'aborted') return fail('aborted', 'the export was cancelled', 'aborted')
    if (opened.status !== 'verified-without-bytes' || opened.chain !== 'verified') return fail('tip-not-verified', `the chosen version does not verify down to generation 1 (${opened.status === 'verified-without-bytes' ? `chain: ${opened.chain}` : opened.cause}): nothing was exported`, opened.status === 'verified-without-bytes' ? opened.chain : opened.cause)
    const official = opened.versions.find(version => version.isOfficial)
    if (official && official.generation === wanted.generation && official.commitId === wanted.commitId && opened.diagnosisComplete) return fail('not-partial', 'the chosen version is the verified official one and nothing is missing: use the normal export, a recovery export is only for a damaged chain')
    tip = wanted
    origin = { headGeneration: official ? official.generation : null, headCommit: official ? official.commitId : null, headVerified: false, unverifiedAbove: opened.versions.filter(version => version.generation > wanted.generation).length }
    known = opened.versions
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

  // ---- What the folder holds that the package does NOT: every other valid commit, listed (never silently dropped)
  const inChain = new Set(chain.map(item => item.id))
  const outside = known
    .filter(version => !inChain.has(version.commitId))
    .map((version): OutsideVersion => ({ generation: version.generation, commitId: version.commitId, relation: version.generation > tip.generation ? 'above-tip' : 'not-in-chain' }))
    .sort((a, b) => a.generation - b.generation || (a.commitId < b.commitId ? -1 : 1))
  // When there are more than fit, the NEWEST are kept (a pending or later version matters more than an old branch): `truncated` says the list was cut
  const outsideChain = { versions: outside.slice(-OUTSIDE_MAX), truncated: outside.length > OUTSIDE_MAX }

  // ---- Sizes of the versions, before a single IFC is read or any buffer is reserved
  const versionEntries = 1 + 2 * chain.length
  if (versionEntries > limits.maxEntries) return fail('too-large', `${chain.length} versions need ${versionEntries} entries, over the limit of ${limits.maxEntries}`)
  let versionsBytes = 0
  for (const item of chain) {
    if (item.bytes.length > limits.maxEntryBytes || item.commit.ifc.size > limits.maxEntryBytes) return fail('too-large', `generation ${item.commit.generation} has an entry over the limit of ${limits.maxEntryBytes} bytes`)
    versionsBytes += item.bytes.length + item.commit.ifc.size
  }
  // The manifest: a fixed part plus about 300 bytes per version, with margin (a project's resources are measured below); the writer then checks the exact total
  if (versionsBytes + 1024 + chain.length * 512 > limits.maxTotalBytes) return fail('too-large', `the package would need over ${versionsBytes} bytes, over the limit of ${limits.maxTotalBytes}`)

  // ---- The IFC of every version, read and verified one at a time
  const reader = blobReader(storage, limits.maxEntryBytes)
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
    completeness: kind === 'versions' ? 'chain-to-head' : kind === 'recovery-partial' ? 'partial-recovery' : 'complete',
    scope: kind === 'recovery-partial' ? 'chain-to-tip' : 'chain-to-head',
    projectId,
    tip,
    origin,
    versions,
    outsideChain,
    integrity: 'content-hashes-only-not-authenticity',
    excludes: { externalFiles: kind === 'project' ? 'see-resources' : 'not-included', folderBinding: 'not-included' },
    // Always the format's own ceilings, never the caller's options: the same chain gives the same package whatever limits were used to check it
    limits: { ...ZIP_CEILINGS },
  }
  const files: { name: string; data: Uint8Array }[] = []

  // ---- The files the IFC of HEAD refers to (project packages), through the injected source
  if (source) {
    const tipIfc = bodies[bodies.length - 1].data
    const inventory = inventoryResources(tipIfc)
    // What the manifest cannot hold fails the export with its cause (never a silent cut, never a misleading «internal check»)
    if (inventory.resources.length > RESOURCES_MAX) return fail('too-large', `the IFC of HEAD refers to ${inventory.resources.length} files, over the limit of ${RESOURCES_MAX}`)
    const tooLong = inventory.resources.find(resource => resource.name.length > RESOURCE_TEXT_MAX || resource.identification.length > RESOURCE_TEXT_MAX || (resource.levelName?.length ?? 0) > RESOURCE_TEXT_MAX)
    if (tooLong) return fail('too-large', `the reference #${tooLong.referenceId} has a name, identification or level over ${RESOURCE_TEXT_MAX} characters: it cannot be recorded in the manifest`)
    const entries = new Map<string, Uint8Array>()
    // The Identification written on each plan reference of HEAD's IFC (a closure over a map: the source cannot change it)
    const identifications = new Map(readPlanRefs(tipIfc).map(plan => [plan.id, plan.identification]))
    const identificationOf = (referenceId: string): string => identifications.get(referenceId) ?? ''
    const declared = new Map(readPlanRefs(tipIfc).map(plan => [plan.id, plan.sha256]))
    const declaredHashOf = (referenceId: string): string => declared.get(referenceId) ?? ''
    // What the source is shown is a frozen copy: it cannot change what the loop is about to ask for
    const shown = Object.freeze(inventory.resources.map(resource => Object.freeze({ ...resource, placement: resource.placement && Object.freeze({ ...resource.placement, offset: Object.freeze({ ...resource.placement.offset }) }) })))
    // The manifest at its largest (every resource «included»), so the room left for files can only be underestimated
    const probe = canonicalBytes({
      ...manifest,
      resources: inventory.resources.map(resource => ({ ...resource, status: 'included', sha256: '0'.repeat(64), size: 0 })),
      resourceScope: 'head-references-only',
      historicalReferences: 'not-included',
      unmarkedDocumentReferences: inventory.unmarkedDocumentReferences,
    }).length
    let remaining = limits.maxTotalBytes - versionsBytes - probe - inventory.resources.length * 16
    const resources: PackageResource[] = []
    for (const found of inventory.resources) {
      if (signal?.aborted) return fail('aborted', 'the export was cancelled', 'aborted')
      const missing = (reason: MissingReason): PackageResource => ({ ...found, status: 'missing', reason })
      const maxBytes = Math.max(0, Math.min(limits.maxEntryBytes, remaining))
      // Whatever the source does, a file that cannot be handled is `missing`, never an aborted export: its answer is read, judged and hashed inside one guard
      let judged: { data: Uint8Array; digest: string } | MissingReason
      try {
        const answer = await source.read({ ...found, placement: found.placement && { ...found.placement, offset: { ...found.placement.offset } } }, { maxBytes }, { inventory: shown, identificationOf, declaredHashOf })
        if (typeof answer !== 'object' || answer === null) judged = 'unreadable'
        else if (answer.status === 'missing') judged = (MISSING_REASONS as readonly string[]).includes(answer.reason) ? answer.reason : 'unreadable'
        else if (answer.status !== 'ok' || !(answer.bytes instanceof Uint8Array)) judged = 'unreadable'
        else if (answer.bytes.length > limits.maxEntryBytes) judged = 'too-large'
        else judged = { data: answer.bytes, digest: await sha256(answer.bytes) }
      } catch {
        judged = 'unreadable'
      }
      if (typeof judged === 'string') {
        resources.push(missing(judged))
        continue
      }
      const { data, digest } = judged
      const name = resourceEntryName(digest)
      // The same content again (a duplicate reference): one entry, two resources
      if (!entries.has(name)) {
        if (data.length > remaining || versionEntries + entries.size + 1 > limits.maxEntries) {
          resources.push(missing('over-budget'))
          continue
        }
        entries.set(name, data)
        remaining -= data.length
      }
      resources.push({ ...found, status: 'included', sha256: digest, size: data.length })
    }
    manifest.resources = resources
    manifest.resourceScope = 'head-references-only'
    manifest.historicalReferences = 'not-included'
    manifest.unmarkedDocumentReferences = inventory.unmarkedDocumentReferences
    manifest.completeness = resources.every(resource => resource.status === 'included') ? 'complete' : 'with-missing-resources'
    for (const [name, data] of entries) files.push({ name, data })
  }

  const manifestBytes = canonicalBytes(manifest)
  if (manifestBytes.length > MANIFEST_MAX_BYTES) return fail('too-large', 'the manifest is over its size limit')
  files.unshift({ name: MANIFEST_ENTRY, data: manifestBytes }, ...bodies)

  const zip = writeStoredZip(files, limits)
  if (!zip.ok) return fail(zip.code === 'invalid-input' || zip.code === 'bad-name' ? 'internal-check-failed' : 'too-large', zip.message, zip.code)

  // ---- What was built is read back: it must verify and say the same chain (and, for a project, the same resources)
  const check = await verifyPackage(zip.bytes, { limits })
  if (!check.ok || check.package.tip.commitId !== tip.commitId || check.package.versions.length !== chain.length || (manifest.resources?.length ?? 0) !== (check.package.resources?.length ?? 0)) {
    return fail('internal-check-failed', `the package just built does not verify (${check.ok ? 'different content' : check.cause}): nothing was exported`, check.ok ? null : check.cause)
  }
  const result: ExportResult = {
    ok: true,
    bytes: zip.bytes,
    manifest,
    fileNameSuffix: kind === 'versions' ? 'versions.unifc.zip' : kind === 'recovery-partial' ? 'recovery.unifc.zip' : 'unifc.zip',
    outsideChain,
  }
  if (manifest.resources) result.resources = { included: manifest.resources.filter(resource => resource.status === 'included').length, missing: manifest.resources.filter(resource => resource.status === 'missing').length }
  return result
}
