// P1-06b — The project package, version 1: its manifest and the names of its entries (plan P1-06 addendum v0.3 §1; ADR-P1-06-02). Pure: no storage, no clock.
//
// A package carries, for a linear chain of versions from generation 1 up to a tip, the ORIGINAL canonical bytes of each commit and the IFC of each version. Entry names are
// derived from the generation (`versions/<10 digits>/commit.json` and `…/model.ifc`), never taken from the manifest, and say nothing about how a folder stores them
// (no `commits/`, `blobs/` or `HEAD.*`). The manifest is canonical JSON, so the same chain always gives the same package, byte for byte.
//
// What it does NOT say: that nobody altered the package (integrity is not authenticity: whoever controls it can redo every hash), nor that it is a whole project (plans and
// linked models are outside it; `excludes` says so).

import { isCanonical } from './canonicalJson.ts'
import { generationText, isHash, validProjectId } from './commitFormat.ts'

export const PACKAGE_FORMAT = 'unifc-package'
export const PACKAGE_FORMAT_VERSION = 1
export const MANIFEST_ENTRY = 'unifc-package.json'
export const MANIFEST_MAX_BYTES = 512 * 1024

export type PackageKind = 'versions' | 'recovery-partial'
export type Completeness = 'complete' | 'partial-recovery'

export const commitEntryName = (generation: number): string => `versions/${generationText(generation)}/commit.json`
export const ifcEntryName = (generation: number): string => `versions/${generationText(generation)}/model.ifc`

export interface PackageVersion {
  generation: number
  commitId: string
  parent: string | null
  ifc: { hash: string; size: number }
}

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT
  formatVersion: typeof PACKAGE_FORMAT_VERSION
  kind: PackageKind
  completeness: Completeness
  projectId: string
  // The tip of the chain in the package: the last version. In `versions` it is the official HEAD of the source, verified.
  tip: { generation: number; commitId: string }
  // What the source's HEAD was when the package was made, as information that can be checked against the list. In `recovery-partial` it is NOT verified
  // (`headVerified: false`) and may be null (no official HEAD could be read); `unverifiedAbove` counts the valid commits above the tip that were not carried.
  origin: { headGeneration: number | null; headCommit: string | null; headVerified: boolean; unverifiedAbove: number }
  versions: PackageVersion[]
  // Always the same words: the hashes detect accidents, not authorship
  integrity: 'content-hashes-only-not-authenticity'
  // What the package does not hold, said every time
  excludes: { externalFiles: 'not-included'; folderBinding: 'not-included' }
  // What the exporter used. Informative only: a reader never uses it to decide anything.
  limits: { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number }
}

export type ManifestProblem = 'oversized' | 'not-utf8' | 'not-json' | 'not-canonical' | 'future-format' | 'format' | 'fields' | 'project-id' | 'versions' | 'tip' | 'origin' | 'kind' | 'excludes' | 'integrity'

const KEYS = ['completeness', 'excludes', 'format', 'formatVersion', 'integrity', 'kind', 'limits', 'origin', 'projectId', 'tip', 'versions']
const only = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).sort().join() === [...keys].sort().join()
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const generation = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= 9_999_999_999

export function parseManifest(bytes: Uint8Array): { ok: true; manifest: PackageManifest } | { ok: false; problem: ManifestProblem } {
  if (bytes.length > MANIFEST_MAX_BYTES) return { ok: false, problem: 'oversized' }
  let text: string
  let value: unknown
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, problem: 'not-utf8' }
  }
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, problem: 'not-json' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problem: 'fields' }
  const record = value as Record<string, unknown>
  // A newer format is never guessed at
  if (typeof record.formatVersion === 'number' && record.formatVersion > PACKAGE_FORMAT_VERSION) return { ok: false, problem: 'future-format' }
  if (!isCanonical(text)) return { ok: false, problem: 'not-canonical' }
  if (!only(record, KEYS)) return { ok: false, problem: 'fields' }
  if (record.format !== PACKAGE_FORMAT || record.formatVersion !== PACKAGE_FORMAT_VERSION) return { ok: false, problem: 'format' }
  if (record.kind !== 'versions' && record.kind !== 'recovery-partial') return { ok: false, problem: 'kind' }
  if (record.completeness !== (record.kind === 'versions' ? 'complete' : 'partial-recovery')) return { ok: false, problem: 'kind' }
  if (!validProjectId(record.projectId)) return { ok: false, problem: 'project-id' }
  if (record.integrity !== 'content-hashes-only-not-authenticity') return { ok: false, problem: 'integrity' }
  if (!only(record.excludes, ['externalFiles', 'folderBinding']) || record.excludes.externalFiles !== 'not-included' || record.excludes.folderBinding !== 'not-included') return { ok: false, problem: 'excludes' }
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

  const manifest = record as unknown as PackageManifest
  // The kind and the origin must agree with each other
  const o = manifest.origin
  if (manifest.kind === 'versions') {
    if (!o.headVerified || o.unverifiedAbove !== 0 || o.headGeneration !== manifest.tip.generation || o.headCommit !== manifest.tip.commitId) return { ok: false, problem: 'origin' }
  } else if (o.headVerified) return { ok: false, problem: 'origin' }  // a recovery export never claims the source's HEAD was verified; HEAD may even sit BELOW the tip (rolled back while newer valid commits exist)
  return { ok: true, manifest }
}
