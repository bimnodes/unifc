// P1-06b / P1-06b′ — Reading a package (`verifyPackage`, pure) and putting a verified one into an EMPTY store (`applyPackage`, `importPackageBytes`). Plan addenda v0.3 and v0.4;
// ADR-P1-06-02.
//
// `verifyPackage` writes nothing and touches no store: it checks the container (strict ZIP profile), the manifest, and the whole lineage — the SHA-256 of every commit file is
// its id, each commit is canonical and valid, belongs to the package's project, has the generation of its entry and the previous commit as parent (null at generation 1), the
// list is contiguous from generation 1 up to the tip, and every IFC has exactly the size and hash its commit records. A package that merely LOOKS right but fails any of this is
// rejected with its cause and never reaches a store. Nothing here claims authenticity. For a `project` package it also checks the resources: the inventory is RECOMPUTED from
// the IFC of the tip and must be exactly the manifest's (a manifest that omits or invents a reference is rejected), and every included file is checked against its SHA-256.
//
// Trust boundary (addendum v0.4 §2): what `verifyPackage` returns is registered in a private set and frozen, and `applyPackage` refuses anything else (a hand-made object is
// never applied). The bytes inside are views of the input and cannot be frozen, so `applyPackage` also RE-CHECKS every commit and every IFC against the bytes it holds NOW,
// before the first write: changing them between the two calls is detected with the destination untouched. `importPackageBytes` does both in one call (what an interface uses).
//
// `applyPackage` writes only with operations the store already has, in an order that cannot publish anything unverified:
//   the IFC blobs (`BlobStore.put`, by content, idempotent) → the ORIGINAL commits (`CommitStore.put`, same ids) → HEAD LAST, under the store's own lock, only if the
//   destination was empty (or holds only an earlier, interrupted import of this same chain), built with `encodeSlot` — no HEAD file or path of the source is ever copied →
//   then everything is read back with `openVerified(verifyChain: true)`. A cut before HEAD leaves commits and blobs with no HEAD (the state of an interrupted first save: not
//   official, recoverable, and running the import again completes it). The commits keep their original `instanceId` and `clientId`; `unifc.json` is not written here.

import { createBlobStore } from './blobStore.ts'
import { SLOT_FILES, encodeSlot, parseCommit, type CommitV1 } from './commitFormat.ts'
import { createCommitStore } from './commitStore.ts'
import type { StorageAdapter } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { openVerified } from './openVerified.ts'
import { canonicalize } from './canonicalJson.ts'
import { MANIFEST_ENTRY, OUTSIDE_MAX, commitEntryName, ifcEntryName, parseManifest, resourceEntryName, type PackageKind, type PackageManifest, type PackageResource } from './packageFormat.ts'
import { inventoryResources } from './resourceInventory.ts'
import type { Recreatable } from './resources.ts'
import { readOnly } from './readOnly.ts'
import { sha256 } from './sha256.ts'
import { createVersionStore } from './versionStore.ts'
import { readStoredZip, type ZipLimits } from './zipStored.ts'

export interface VerifiedVersion {
  generation: number
  commitId: string
  commit: CommitV1
  // The canonical bytes of the commit exactly as the package carries them (and as the source stored them)
  commitBytes: Uint8Array
  // The IFC of this version (a view of the package bytes)
  ifc: Uint8Array
}

export interface VerifiedResource {
  resource: PackageResource
  // The file, a view of the package bytes, already checked against its SHA-256; null for a missing one
  bytes: Uint8Array | null
}

export interface VerifiedPackage {
  manifest: PackageManifest
  projectId: string
  kind: PackageKind
  completeness: PackageManifest['completeness']
  scope: PackageManifest['scope']
  tip: { generation: number; commitId: string }
  origin: PackageManifest['origin']
  // Valid versions of the source that the package does not carry; null: a format-1 package, which never said
  outsideChain: PackageManifest['outsideChain']
  // Generation 1 first
  versions: VerifiedVersion[]
  // `project` packages only
  resources: VerifiedResource[] | null
}

export type VerifyStage = 'container' | 'manifest' | 'lineage' | 'content' | 'resources'

// What `verifyPackage` returned. The set is module-private and nothing outside this module can add to it; but this is a guard against DATA and honest mistakes, not against code that
// runs in the same page: the defence that does not depend on it is `applyPackage`'s own re-check of every commit and every IFC against the bytes it holds, and `recreatableFiles`'s
// re-hash of every file.
const verified = new WeakSet<object>()
// Whether something was returned by `verifyPackage` (a question only: there is no way to mark an object from outside)
export const isVerifiedPackage = (value: unknown): boolean => typeof value === 'object' && value !== null && verified.has(value)

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value
  Object.freeze(value)
  for (const inner of Object.values(value as Record<string, unknown>)) deepFreeze(inner)
  return value
}
export type VerifyResult = { ok: true; package: VerifiedPackage } | { ok: false; stage: VerifyStage; cause: string; message: string }

const bad = (stage: VerifyStage, cause: string, message: string): VerifyResult => ({ ok: false, stage, cause, message })

export async function verifyPackage(bytes: Uint8Array, options: { limits?: Partial<ZipLimits> } = {}): Promise<VerifyResult> {
  try {
    return await verifyCore(bytes, options)
  } catch (error) {
    return bad('container', 'internal', `the package could not be read: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function verifyCore(bytes: Uint8Array, options: { limits?: Partial<ZipLimits> }): Promise<VerifyResult> {
  const zip = readStoredZip(bytes, options.limits)
  if (!zip.ok) return bad('container', zip.code, zip.message)
  const byName = new Map(zip.entries.map(entry => [entry.name, entry.data]))

  const manifestBytes = byName.get(MANIFEST_ENTRY)
  if (!manifestBytes) return bad('manifest', 'missing-manifest', `the package has no ${MANIFEST_ENTRY}`)
  const parsed = parseManifest(manifestBytes)
  if (!parsed.ok) return bad('manifest', parsed.problem, parsed.problem === 'future-format' ? 'the package was made by a newer UniFC and is not read' : `the manifest is not valid (${parsed.problem})`)
  const manifest = parsed.manifest

  // The entries are exactly the manifest plus two per version: nothing missing, nothing extra
  const expected = new Set<string>([MANIFEST_ENTRY])
  for (const version of manifest.versions) {
    expected.add(commitEntryName(version.generation))
    expected.add(ifcEntryName(version.generation))
  }
  if (expected.size !== 1 + 2 * manifest.versions.length) return bad('lineage', 'entries-mismatch', 'the manifest lists the same generation twice')
  const resourceHashes = new Set<string>()
  for (const resource of manifest.resources ?? []) if (resource.status === 'included') resourceHashes.add(resource.sha256 as string)
  for (const hash of resourceHashes) expected.add(resourceEntryName(hash))
  for (const name of byName.keys()) if (!expected.has(name)) return bad('lineage', 'entries-mismatch', `the package holds an entry the manifest does not list: ${name}`)
  for (const name of expected) if (!byName.has(name)) return bad('lineage', 'entries-mismatch', `the manifest lists an entry the package does not hold: ${name}`)

  const last = manifest.versions[manifest.versions.length - 1]
  if (manifest.tip.generation !== last.generation || manifest.tip.commitId !== last.commitId) return bad('lineage', 'tip-mismatch', 'the tip in the manifest is not the last version of its list')

  const versions: VerifiedVersion[] = []
  let previous: string | null = null
  for (let index = 0; index < manifest.versions.length; index++) {
    const entry = manifest.versions[index]
    if (entry.generation !== index + 1) return bad('lineage', 'generation-gap', `the versions are not contiguous from generation 1 (found ${entry.generation} at position ${index + 1})`)
    const commitBytes = byName.get(commitEntryName(entry.generation)) as Uint8Array
    const ifc = byName.get(ifcEntryName(entry.generation)) as Uint8Array
    // The id of a commit is the SHA-256 of its exact bytes
    const digest = await sha256(commitBytes)
    if (digest !== entry.commitId) return bad('lineage', 'commit-hash', `the commit of generation ${entry.generation} does not hash to the id the manifest gives it`)
    const commit = await parseCommit(commitBytes)
    if (!commit.ok) return bad('lineage', 'commit-invalid', `the commit of generation ${entry.generation} is not a canonical, valid commit (${commit.problem})`)
    if (commit.commit.projectId !== manifest.projectId) return bad('lineage', 'commit-project', `the commit of generation ${entry.generation} belongs to another project`)
    if (commit.commit.generation !== entry.generation) return bad('lineage', 'commit-generation', `the commit in the entry of generation ${entry.generation} says generation ${commit.commit.generation}`)
    if (commit.commit.parent !== previous || entry.parent !== previous) return bad('lineage', 'parent-mismatch', `generation ${entry.generation} does not descend from the previous version`)
    if (commit.commit.ifc.hash !== entry.ifc.hash || commit.commit.ifc.size !== entry.ifc.size) return bad('lineage', 'manifest-commit-mismatch', `the manifest and the commit disagree about the IFC of generation ${entry.generation}`)
    if (ifc.length !== commit.commit.ifc.size) return bad('content', 'ifc-size', `the IFC of generation ${entry.generation} is ${ifc.length} bytes, its commit records ${commit.commit.ifc.size}`)
    if ((await sha256(ifc)) !== commit.commit.ifc.hash) return bad('content', 'ifc-hash', `the IFC of generation ${entry.generation} does not match the hash its commit records`)
    versions.push({ generation: entry.generation, commitId: entry.commitId, commit: commit.commit, commitBytes, ifc })
    previous = entry.commitId
  }

  // ---- Resources (project packages): the inventory recomputed from the IFC of the tip, and every included file against its hash
  let resources: VerifiedResource[] | null = null
  if (manifest.kind === 'project') {
    const inventory = inventoryResources(versions[versions.length - 1].ifc)
    const listed = manifest.resources ?? []
    if (inventory.resources.length !== listed.length || inventory.unmarkedDocumentReferences !== manifest.unmarkedDocumentReferences) return bad('resources', 'resources-mismatch', 'the resources the manifest lists are not the references of the IFC of the tip (one is missing or invented)')
    for (let index = 0; index < listed.length; index++) {
      const found = inventory.resources[index]
      const claim = listed[index]
      const same = found.referenceId === claim.referenceId && found.identification === claim.identification && found.name === claim.name && found.kind === claim.kind && found.levelName === claim.levelName && canonicalize(found.placement) === canonicalize(claim.placement)
      if (!same) return bad('resources', 'resources-mismatch', `the manifest and the IFC of the tip disagree about the reference #${claim.referenceId}`)
    }
    const checked = new Set<string>()
    resources = []
    for (const claim of listed) {
      if (claim.status !== 'included') {
        resources.push({ resource: claim, bytes: null })
        continue
      }
      const data = byName.get(resourceEntryName(claim.sha256 as string)) as Uint8Array
      if (data.length !== claim.size) return bad('resources', 'resource-size', `the file of «${claim.name.slice(0, 60)}» is ${data.length} bytes, the manifest says ${claim.size}`)
      if (!checked.has(claim.sha256 as string)) {
        if ((await sha256(data)) !== claim.sha256) return bad('resources', 'resource-hash', `the file of «${claim.name.slice(0, 60)}» does not match its SHA-256`)
        checked.add(claim.sha256 as string)
      }
      resources.push({ resource: claim, bytes: data })
    }
  }

  const pack: VerifiedPackage = { manifest, projectId: manifest.projectId, kind: manifest.kind, completeness: manifest.completeness, scope: manifest.scope, tip: manifest.tip, origin: manifest.origin, outsideChain: manifest.outsideChain, versions, resources }
  // The list of what the folder holds outside the chain is only a list, but it must at least be coherent: no commit of the chain itself, no duplicate, labels that agree with the tip,
  // in the order the exporter writes, and `truncated` only when the list is full
  if (manifest.outsideChain) {
    const own = new Set(manifest.versions.map(version => version.commitId))
    const seen = new Set<string>()
    let last: { generation: number; commitId: string } | null = null
    for (const item of manifest.outsideChain.versions) {
      const ordered = !last || item.generation > last.generation || (item.generation === last.generation && item.commitId > last.commitId)
      if (own.has(item.commitId) || seen.has(item.commitId) || !ordered || (item.generation > manifest.tip.generation) !== (item.relation === 'above-tip')) return bad('manifest', 'outside', 'the list of versions outside the chain is not coherent with the chain')
      seen.add(item.commitId)
      last = item
    }
    if (manifest.outsideChain.truncated && manifest.outsideChain.versions.length !== OUTSIDE_MAX) return bad('manifest', 'outside', 'the list of versions outside the chain says it was cut but is not full')
  }

  deepFreeze(pack)
  verified.add(pack)
  return { ok: true, package: pack }
}

// ---- Putting a verified package into an empty store -----------------------------------------------------------------------------

export type ApplyCause = 'invalid-input' | 'not-verified' | 'partial-not-accepted' | 'destination-not-empty' | 'destination-unreadable' | 'storage-failed' | 'aborted' | 'verify-failed'
export type ApplyResult =
  | { ok: true; published: true; generation: number; commitId: string; kind: PackageKind; completeness: PackageManifest['completeness']; resumed: boolean; blobs: { written: number; existing: number }; commits: { written: number; existing: number } }
  // not-published: HEAD was not written (blobs and commits may remain, never an official HEAD) · unknown: HEAD was written and the read-back did not confirm it
  | { ok: false; cause: ApplyCause; outcome: 'not-published' | 'unknown'; message: string }

export interface ApplyOptions {
  // A recovery-partial package is only put into a store when the caller says so, expressly
  acceptPartialRecovery?: boolean
  // Must be the lock provider and key the store's saves use, so an import and a save cannot interleave (defaults are the store's own)
  locks?: LockProvider
  lockKey?: string
  // The key of the blob store's locks (the same one the saves of the same folder use)
  blobLockKey?: string
  // The largest IFC the destination keeps (what a save of the same folder is held to)
  blobMaxBytes?: number
  signal?: AbortSignal
}

export async function applyPackage(adapter: StorageAdapter, verified: VerifiedPackage, options: ApplyOptions = {}): Promise<ApplyResult> {
  try {
    return await applyCore(adapter, verified, options)
  } catch (error) {
    return { ok: false, cause: 'storage-failed', outcome: 'not-published', message: `the destination failed while writing: ${error instanceof Error ? error.message : String(error)}` }
  }
}

async function applyCore(adapter: StorageAdapter, verified: VerifiedPackage, options: ApplyOptions): Promise<ApplyResult> {
  const refuse = (cause: ApplyCause, message: string, outcome: 'not-published' | 'unknown' = 'not-published'): ApplyResult => ({ ok: false, cause, outcome, message })
  if (typeof adapter !== 'object' || adapter === null || typeof verified !== 'object' || verified === null || !Array.isArray(verified.versions) || verified.versions.length === 0) return refuse('invalid-input', 'a destination and a verified package are needed')
  // What was not issued by `verifyPackage` is never applied, however much it looks like it
  if (!isVerifiedPackage(verified)) return refuse('not-verified', 'this is not a package returned by verifyPackage: nothing was touched')
  // Checked before anything is looked at, let alone written
  if (verified.kind === 'recovery-partial' && options.acceptPartialRecovery !== true) return refuse('partial-not-accepted', 'this is a partial recovery export: it is only put into a store when that is asked for expressly')

  // The bytes as they are NOW, against the commits as they are NOW, before the first write (the views of the input could have been changed since `verifyPackage`)
  const stale = await revalidate(verified)
  if (stale) return refuse('not-verified', `${stale}: nothing was written`)

  const locks = options.locks ?? bestLocks()
  const lockKey = options.lockKey ?? 'versionstore'
  const blobs = createBlobStore(adapter, { locks, ...(options.blobLockKey ? { lockKey: options.blobLockKey } : {}), ...(options.blobMaxBytes !== undefined ? { maxBytes: options.blobMaxBytes } : {}) })
  const commits = createCommitStore(adapter)
  const store = createVersionStore(adapter, { blobs, locks, lockKey })
  const aborted = () => options.signal?.aborted === true

  return locks.run(`${lockKey}:head`, async (): Promise<ApplyResult> => {
    // ---- The destination: empty, or holding only an earlier interrupted import of this same chain
    const head = await store.readHead({ projectId: verified.projectId })
    let resumed = false
    if (head.state === 'unknown' && head.reason === 'unreadable') return refuse('destination-unreadable', 'the destination could not be read: nothing was written')
    if (head.state === 'unknown' && head.reason === 'no-valid-head') {
      const mine = new Set(verified.versions.map(version => `${version.generation}:${version.commitId}`))
      if (!head.candidates.every(key => mine.has(`${key.generation}:${key.id}`))) return refuse('destination-not-empty', 'the destination holds commits that are not part of this package: nothing was written')
      resumed = head.candidates.length > 0
    } else if (head.state !== 'none') return refuse('destination-not-empty', `the destination is not empty (${head.state === 'official' ? 'it has an official version' : `HEAD: ${head.reason}`}): packages are only put into an empty store, histories are never merged`)
    // Which slot HEAD goes to: an absent or empty one, never one that holds something else
    const slotName = (['a', 'b'] as const).find(name => head.slots[name].status === 'absent' || head.slots[name].status === 'empty')
    if (!slotName) return refuse('destination-not-empty', 'both HEAD slots hold something: nothing was written')

    // ---- Blobs and the original commits, in generation order. HEAD does not exist for the destination until the last step.
    const blobCount = { written: 0, existing: 0 }
    const commitCount = { written: 0, existing: 0 }
    for (const version of verified.versions) {
      if (aborted()) return refuse('aborted', 'cancelled before HEAD was written: nothing official changed')
      const blob = await blobs.put(version.ifc)
      if (!blob.ok) return refuse('storage-failed', `the IFC of generation ${version.generation} could not be stored (${blob.code}): HEAD was not written`)
      if (blob.ref.hash !== version.commit.ifc.hash || blob.ref.size !== version.commit.ifc.size) return refuse('storage-failed', `the stored IFC of generation ${version.generation} is not the one its commit records: HEAD was not written`)
      blobCount[blob.status === 'stored' ? 'written' : 'existing']++
      if (aborted()) return refuse('aborted', 'cancelled before HEAD was written: nothing official changed')
      const stored = await commits.put(version.commit)
      if (!stored.ok) return refuse('storage-failed', `the commit of generation ${version.generation} could not be stored (${stored.code}): HEAD was not written`)
      // The original identity, not a regenerated one
      if (stored.key.id !== version.commitId || stored.key.generation !== version.generation) return refuse('storage-failed', `the commit of generation ${version.generation} was stored under another id: HEAD was not written`)
      commitCount[stored.status === 'stored' ? 'written' : 'existing']++
    }

    // ---- HEAD, last. From here on a cancellation is not honoured: either HEAD is verified, or the result says it could not be.
    if (aborted()) return refuse('aborted', 'cancelled before HEAD was written: nothing official changed')
    const slot = await encodeSlot({ projectId: verified.projectId, generation: verified.tip.generation, commit: verified.tip.commitId })
    const wrote = await adapter.writeAtomic(SLOT_FILES[slotName], slot.bytes)

    // ---- Read everything back: HEAD, the chain from generation 1, and the bytes of the tip
    const after = await openVerified(readOnly(adapter), { projectId: verified.projectId, verifyChain: true })
    const tip = verified.versions[verified.versions.length - 1]
    if (after.status === 'opened' && after.isOfficial && after.chain === 'verified' && after.version.generation === tip.generation && after.version.commitId === tip.commitId && after.sha256 === tip.commit.ifc.hash) {
      return { ok: true, published: true, generation: tip.generation, commitId: tip.commitId, kind: verified.kind, completeness: verified.completeness, resumed, blobs: blobCount, commits: commitCount }
    }
    return refuse('verify-failed', wrote.ok ? 'HEAD was written but the destination does not read back as this package' : `HEAD could not be confirmed (${wrote.code})`, 'unknown')
  })
}

// The same checks as `verifyPackage` makes on commits and IFC, on the bytes held now. Returns why they no longer hold, or null.
async function revalidate(verified: VerifiedPackage): Promise<string | null> {
  let previous: string | null = null
  for (let index = 0; index < verified.versions.length; index++) {
    const version = verified.versions[index]
    if (version.generation !== index + 1) return `the versions are not contiguous at ${version.generation}`
    if ((await sha256(version.commitBytes)) !== version.commitId) return `the commit of generation ${version.generation} changed after it was verified`
    const parsed = await parseCommit(version.commitBytes)
    if (!parsed.ok || parsed.id !== version.commitId) return `the commit of generation ${version.generation} is no longer a valid commit`
    if (parsed.commit.projectId !== verified.projectId || parsed.commit.generation !== version.generation || parsed.commit.parent !== previous) return `the lineage at generation ${version.generation} changed after it was verified`
    // `CommitStore.put` receives the parsed object, not the bytes: it must be exactly what the bytes say (it is frozen, and this keeps it safe if that ever stops being true)
    if (canonicalize(parsed.commit) !== canonicalize(version.commit)) return `the commit object of generation ${version.generation} is not what its bytes say`
    if (version.ifc.length !== parsed.commit.ifc.size || (await sha256(version.ifc)) !== parsed.commit.ifc.hash) return `the IFC of generation ${version.generation} changed after it was verified`
    previous = version.commitId
  }
  const tip = verified.versions[verified.versions.length - 1]
  if (!tip || tip.generation !== verified.tip.generation || tip.commitId !== verified.tip.commitId) return 'the tip changed after it was verified'
  return null
}

export type ImportResult =
  | { ok: true; package: VerifiedPackage; applied: Extract<ApplyResult, { ok: true }> }
  | { ok: false; phase: 'verify'; stage: VerifyStage; cause: string; message: string }
  // The caller's `precheck` said no, after the package verified and before anything was written
  | { ok: false; phase: 'refused'; cause: string; message: string }
  | { ok: false; phase: 'apply'; cause: ApplyCause; outcome: 'not-published' | 'unknown'; message: string }

// Verify and apply in ONE call, on the same bytes: what an interface should use. Nothing is written unless the whole package verifies, and what is applied is exactly what was
// verified. (`applyPackage` is still exported for whoever already holds a verified package.)
export async function importPackageBytes(adapter: StorageAdapter, bytes: Uint8Array, options: ApplyOptions & { limits?: Partial<ZipLimits>; precheck?: (pack: VerifiedPackage) => string | null } = {}): Promise<ImportResult> {
  const verified = await verifyPackage(bytes, { limits: options.limits })
  if (!verified.ok) return { ok: false, phase: 'verify', stage: verified.stage, cause: verified.cause, message: verified.message }
  // What the caller needs to know about a package that verified (is it this project's? may its kind go into a folder?), asked on the VERIFIED package, before the first write
  const refusal = options.precheck ? options.precheck(verified.package) : null
  if (refusal) return { ok: false, phase: 'refused', cause: refusal, message: `the package was refused before anything was written (${refusal})` }
  const applied = await applyPackage(adapter, verified.package, options)
  if (!applied.ok) return { ok: false, phase: 'apply', cause: applied.cause, outcome: applied.outcome, message: applied.message }
  return { ok: true, package: verified.package, applied }
}

export type RecreatableResult = { ok: true; files: Recreatable[] } | { ok: false; cause: 'not-verified' | 'changed'; message: string }

// The files a browser store has to be given back (the interface writes them where plans are remembered; the placement needs nothing: it is in the IFC). Only from a package
// that `verifyPackage` returned, and every file is checked against its SHA-256 AGAIN now: what is handed over is what is promised, even if the bytes were changed since.
export async function recreatableFiles(pack: VerifiedPackage): Promise<RecreatableResult> {
  if (!isVerifiedPackage(pack)) return { ok: false, cause: 'not-verified', message: 'this is not a package returned by verifyPackage' }
  const files: Recreatable[] = []
  for (const item of pack.resources ?? []) {
    if (item.resource.status !== 'included' || !item.bytes) continue
    if (item.bytes.length !== item.resource.size || (await sha256(item.bytes)) !== item.resource.sha256) return { ok: false, cause: 'changed', message: `the file of «${item.resource.name.slice(0, 60)}» changed after it was verified` }
    files.push({ resource: item.resource, bytes: item.bytes })
  }
  return { ok: true, files }
}
