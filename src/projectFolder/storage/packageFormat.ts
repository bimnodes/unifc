// P1-06b / P1-06b′ — The project package: its manifest and the names of its entries (plan addenda v0.3 §1 and v0.4; ADR-P1-06-02). Pure: no storage, no clock.
//
// A package carries, for a linear chain of versions from generation 1 up to a tip, the ORIGINAL canonical bytes of each commit and the IFC of each version; a `project`
// package also carries the files the HEAD IFC refers to, when they could be read. Entry names are generated, never taken from a real file name: `versions/<10 digits>/…`
// and `resources/<sha256>`; real names live only in the manifest, as UTF-8 JSON. The manifest is canonical JSON, so the same content always gives the same package.
//
// Formats: 1 is what P1-06b wrote (kinds `versions` and `recovery-partial`); it is still read. 2 adds the explicit scope, the inventory of valid commits outside the
// packaged chain, and the `project` kind. The writer produces 2.
//
// What a package does NOT say: that nobody altered it (integrity is not authenticity: whoever controls it can redo every hash); that it holds the documentary history
// (resources referenced only by older versions are not included); or that `chain-to-head` means «everything in the folder» (`outsideChain` lists what it leaves out).

import { isCanonical } from './canonicalJson.ts'
import { generationText, isHash, validProjectId } from './commitFormat.ts'

export const PACKAGE_FORMAT = 'unifc-package'
export const PACKAGE_FORMAT_VERSION = 2
export const MANIFEST_ENTRY = 'unifc-package.json'
export const MANIFEST_MAX_BYTES = 1024 * 1024

export type PackageKind = 'versions' | 'recovery-partial' | 'project'
// versions → chain-to-head · recovery-partial → partial-recovery · project → complete (every reference of HEAD included) or with-missing-resources.
// `complete` is only ever a statement about the RESOURCES of a project, and always comes with `scope`.
export type Completeness = 'chain-to-head' | 'partial-recovery' | 'complete' | 'with-missing-resources'
export type Scope = 'chain-to-head' | 'chain-to-tip'

export const commitEntryName = (generation: number): string => `versions/${generationText(generation)}/commit.json`
export const ifcEntryName = (generation: number): string => `versions/${generationText(generation)}/model.ifc`
export const resourceEntryName = (sha256: string): string => `resources/${sha256}`

export interface PackageVersion {
  generation: number
  commitId: string
  parent: string | null
  ifc: { hash: string; size: number }
}

// `above-tip`: newer than the tip of the package (a later or pending version, or one on another branch) · `not-in-chain`: not above the tip and not part of the chain
// (a parallel branch or an orphan). No claim is made about its ancestry.
export type OutsideRelation = 'above-tip' | 'not-in-chain'
export interface OutsideVersion {
  generation: number
  commitId: string
  relation: OutsideRelation
}
export const OUTSIDE_MAX = 256
// The most characters of a real name, identification or level the manifest records; a longer one makes the EXPORT fail with its cause (never a silent cut)
export const RESOURCE_TEXT_MAX = 16384
export const RESOURCES_MAX = 4096

export type ResourceKind = 'plan' | 'attachment' | 'linked-model'
// `name-collision`: the browser store keeps one file per NAME, and the project has several references with that name: a stored file cannot be attributed to any of them
export type MissingReason = 'no-copy' | 'handle-denied' | 'too-large' | 'over-budget' | 'unreadable' | 'not-found' | 'name-collision'
export const MISSING_REASONS: readonly MissingReason[] = ['no-copy', 'handle-denied', 'too-large', 'over-budget', 'unreadable', 'not-found', 'name-collision']

export interface Placement {
  page: number | null
  scale: number
  offset: { x: number; y: number }
}

export interface PackageResource {
  // The id of the document reference in the HEAD IFC («#» not included)
  referenceId: string
  identification: string
  // The REAL name, as it is in the IFC (any character): metadata only, never part of an entry name
  name: string
  kind: ResourceKind
  levelName: string | null
  // Only plans have one; it travels in the IFC, and is repeated here so a reader can check that nothing was lost
  placement: Placement | null
  status: 'included' | 'missing'
  // included: the SHA-256 and size of the file (the entry is `resources/<sha256>`)
  sha256?: string
  size?: number
  // missing: why
  reason?: MissingReason
}

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT
  formatVersion: 1 | 2
  kind: PackageKind
  completeness: Completeness
  scope: Scope
  projectId: string
  tip: { generation: number; commitId: string }
  origin: { headGeneration: number | null; headCommit: string | null; headVerified: boolean; unverifiedAbove: number }
  versions: PackageVersion[]
  // An inventory DECLARED BY THE SOURCE of the valid commits of the folder that did not travel: their bytes are not in the package, so whoever receives it cannot check them,
  // open them or recover them from it. null: a format-1 package, which never said (NOT «there were none»)
  outsideChain: { versions: OutsideVersion[]; truncated: boolean } | null
  // `project` only
  resources?: PackageResource[]
  resourceScope?: 'head-references-only'
  historicalReferences?: 'not-included'
  unmarkedDocumentReferences?: number
  integrity: 'content-hashes-only-not-authenticity'
  excludes: { externalFiles: 'not-included' | 'see-resources'; folderBinding: 'not-included' }
  // What the exporter used. Informative only: a reader never uses it to decide anything.
  limits: { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number }
}

export type ManifestProblem =
  | 'oversized'
  | 'not-utf8'
  | 'not-json'
  | 'not-canonical'
  | 'future-format'
  | 'format'
  | 'fields'
  | 'project-id'
  | 'versions'
  | 'tip'
  | 'origin'
  | 'kind'
  | 'excludes'
  | 'integrity'
  | 'outside'
  | 'resources'

const V1_KEYS = ['completeness', 'excludes', 'format', 'formatVersion', 'integrity', 'kind', 'limits', 'origin', 'projectId', 'tip', 'versions']
const V2_KEYS = [...V1_KEYS, 'outsideChain', 'scope']
const PROJECT_KEYS = ['historicalReferences', 'resourceScope', 'resources', 'unmarkedDocumentReferences']

const only = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).sort().join() === [...keys].sort().join()
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const generation = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= 9_999_999_999
const text = (value: unknown, max: number, min = 0): value is string => typeof value === 'string' && value.length >= min && value.length <= max
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function validPlacement(value: unknown): value is Placement {
  return only(value, ['offset', 'page', 'scale']) && (value.page === null || count(value.page)) && finite(value.scale) && only(value.offset, ['x', 'y']) && finite(value.offset.x) && finite(value.offset.y)
}

function validResource(item: unknown): item is PackageResource {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
  const record = item as Record<string, unknown>
  const included = record.status === 'included'
  if (!only(item, ['identification', 'kind', 'levelName', 'name', 'placement', 'referenceId', 'status', ...(included ? ['sha256', 'size'] : ['reason'])])) return false
  if (record.status !== 'included' && record.status !== 'missing') return false
  if (typeof record.referenceId !== 'string' || !/^\d{1,20}$/.test(record.referenceId)) return false
  if (!text(record.identification, RESOURCE_TEXT_MAX) || !text(record.name, RESOURCE_TEXT_MAX, 1)) return false
  if (record.kind !== 'plan' && record.kind !== 'attachment' && record.kind !== 'linked-model') return false
  if (!(record.levelName === null || text(record.levelName, RESOURCE_TEXT_MAX))) return false
  if (!(record.kind === 'plan' ? validPlacement(record.placement) : record.placement === null)) return false
  if (included) return isHash(record.sha256) && count(record.size)
  return typeof record.reason === 'string' && (MISSING_REASONS as readonly string[]).includes(record.reason)
}

export function parseManifest(bytes: Uint8Array): { ok: true; manifest: PackageManifest } | { ok: false; problem: ManifestProblem } {
  if (bytes.length > MANIFEST_MAX_BYTES) return { ok: false, problem: 'oversized' }
  let source: string
  let value: unknown
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, problem: 'not-utf8' }
  }
  try {
    value = JSON.parse(source)
  } catch {
    return { ok: false, problem: 'not-json' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problem: 'fields' }
  const record = value as Record<string, unknown>
  // A newer format is never guessed at
  if (typeof record.formatVersion === 'number' && record.formatVersion > PACKAGE_FORMAT_VERSION) return { ok: false, problem: 'future-format' }
  if (!isCanonical(source)) return { ok: false, problem: 'not-canonical' }
  const version = record.formatVersion
  if (record.format !== PACKAGE_FORMAT || (version !== 1 && version !== 2)) return { ok: false, problem: 'format' }
  const kind = record.kind
  if (kind !== 'versions' && kind !== 'recovery-partial' && kind !== 'project') return { ok: false, problem: 'kind' }
  // Format 1 has no project kind
  if (version === 1 && kind === 'project') return { ok: false, problem: 'kind' }
  const keys = version === 1 ? V1_KEYS : kind === 'project' ? [...V2_KEYS, ...PROJECT_KEYS] : V2_KEYS
  if (!only(record, keys)) return { ok: false, problem: 'fields' }

  // The words: what each kind may call itself
  const allowed = version === 1 ? (kind === 'versions' ? ['complete'] : ['partial-recovery']) : kind === 'versions' ? ['chain-to-head'] : kind === 'recovery-partial' ? ['partial-recovery'] : ['complete', 'with-missing-resources']
  if (typeof record.completeness !== 'string' || !allowed.includes(record.completeness)) return { ok: false, problem: 'kind' }
  if (version === 2 && record.scope !== (kind === 'recovery-partial' ? 'chain-to-tip' : 'chain-to-head')) return { ok: false, problem: 'kind' }
  if (!validProjectId(record.projectId)) return { ok: false, problem: 'project-id' }
  if (record.integrity !== 'content-hashes-only-not-authenticity') return { ok: false, problem: 'integrity' }
  if (!only(record.excludes, ['externalFiles', 'folderBinding']) || record.excludes.folderBinding !== 'not-included' || record.excludes.externalFiles !== (kind === 'project' ? 'see-resources' : 'not-included')) return { ok: false, problem: 'excludes' }
  if (!only(record.limits, ['maxEntries', 'maxEntryBytes', 'maxTotalBytes']) || !count(record.limits.maxEntries) || !count(record.limits.maxEntryBytes) || !count(record.limits.maxTotalBytes)) return { ok: false, problem: 'fields' }

  if (!only(record.tip, ['commitId', 'generation']) || !generation(record.tip.generation) || !isHash(record.tip.commitId)) return { ok: false, problem: 'tip' }
  const origin = record.origin
  if (!only(origin, ['headCommit', 'headGeneration', 'headVerified', 'unverifiedAbove']) || typeof origin.headVerified !== 'boolean' || !count(origin.unverifiedAbove)) return { ok: false, problem: 'origin' }
  if (!(origin.headGeneration === null ? origin.headCommit === null : generation(origin.headGeneration) && isHash(origin.headCommit))) return { ok: false, problem: 'origin' }

  if (!Array.isArray(record.versions) || record.versions.length === 0 || record.versions.length > 4096) return { ok: false, problem: 'versions' }
  for (const item of record.versions as unknown[]) {
    if (!only(item, ['commitId', 'generation', 'ifc', 'parent'])) return { ok: false, problem: 'versions' }
    if (!isHash(item.commitId) || !generation(item.generation) || !(item.parent === null || isHash(item.parent))) return { ok: false, problem: 'versions' }
    if (!only(item.ifc, ['hash', 'size']) || !isHash(item.ifc.hash) || !count(item.ifc.size)) return { ok: false, problem: 'versions' }
  }

  // Format 1 never listed what it left out: that is «unknown», not «nothing»
  let outsideChain: PackageManifest['outsideChain'] = null
  if (version === 2) {
    const outside = record.outsideChain
    if (!only(outside, ['truncated', 'versions']) || typeof outside.truncated !== 'boolean' || !Array.isArray(outside.versions) || outside.versions.length > OUTSIDE_MAX) return { ok: false, problem: 'outside' }
    for (const item of outside.versions as unknown[]) {
      if (!only(item, ['commitId', 'generation', 'relation']) || !isHash(item.commitId) || !generation(item.generation) || (item.relation !== 'above-tip' && item.relation !== 'not-in-chain')) return { ok: false, problem: 'outside' }
    }
    outsideChain = { versions: outside.versions as OutsideVersion[], truncated: outside.truncated }
  }

  if (kind === 'project') {
    if (record.resourceScope !== 'head-references-only' || record.historicalReferences !== 'not-included' || !count(record.unmarkedDocumentReferences)) return { ok: false, problem: 'resources' }
    if (!Array.isArray(record.resources) || record.resources.length > RESOURCES_MAX || !(record.resources as unknown[]).every(validResource)) return { ok: false, problem: 'resources' }
    const resources = record.resources as PackageResource[]
    // The same content under one hash has one size; and `complete` is exactly «nothing missing»
    const sizes = new Map<string, number>()
    for (const resource of resources) {
      if (resource.status !== 'included') continue
      const known = sizes.get(resource.sha256 as string)
      if (known !== undefined && known !== resource.size) return { ok: false, problem: 'resources' }
      sizes.set(resource.sha256 as string, resource.size as number)
    }
    if ((record.completeness === 'complete') !== resources.every(resource => resource.status === 'included')) return { ok: false, problem: 'resources' }
  }

  const manifest = {
    ...(record as unknown as PackageManifest),
    // Normalised: what P1-06b called «complete» is the chain to HEAD, nothing more
    ...(version === 1 ? { completeness: kind === 'versions' ? ('chain-to-head' as const) : ('partial-recovery' as const), scope: kind === 'versions' ? ('chain-to-head' as const) : ('chain-to-tip' as const) } : {}),
    outsideChain,
  } as PackageManifest

  // The kind and the origin must agree with each other
  const o = manifest.origin
  if (kind === 'recovery-partial') {
    // A recovery export never claims the source's HEAD was verified; HEAD may even sit BELOW the tip (rolled back while newer valid commits exist)
    if (o.headVerified) return { ok: false, problem: 'origin' }
  } else if (!o.headVerified || o.unverifiedAbove !== 0 || o.headGeneration !== manifest.tip.generation || o.headCommit !== manifest.tip.commitId) return { ok: false, problem: 'origin' }
  return { ok: true, manifest }
}
