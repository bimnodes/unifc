// P1-06c.1 — EXPERIMENTAL zone. What may be done with each kind of package, in ONE place that the controller and the interface both ask (plan P1-06c §3.4; ADR-P1-06-04).
//
// A `recovery-partial` package is inspected and read, never put into a folder: nothing in a folder says afterwards that it came from a partial recovery (there is no persistent mark
// until ADR-P1-06-04 is accepted and authorised), so it could be saved to and reopened as if it were a whole project. `versions` and `project` packages can be imported into an empty folder.

import type { PackageKind, PackageManifest } from '../storage/packageFormat.ts'

export interface PackagePolicy {
  canInspect: true
  canImportToFolder: boolean
  canSaveVersionFromIt: boolean
  // What is shown whenever the package is shown
  label: PackageKind | 'unknown'
  // Why it cannot be imported, when it cannot
  blockedReason: 'partial-read-only' | 'unknown-kind' | null
}

// An ALLOW-LIST: only `versions` and `project` may go into a folder; the partial recovery, and anything this code does not know, is read-only
export function policyOf(kind: PackageKind | string): PackagePolicy {
  if (kind === 'versions' || kind === 'project') return { canInspect: true, canImportToFolder: true, canSaveVersionFromIt: true, label: kind, blockedReason: null }
  if (kind === 'recovery-partial') return { canInspect: true, canImportToFolder: false, canSaveVersionFromIt: false, label: 'recovery-partial', blockedReason: 'partial-read-only' }
  return { canInspect: true, canImportToFolder: false, canSaveVersionFromIt: false, label: 'unknown', blockedReason: 'unknown-kind' }
}

// The inspection of a package, as plain data for the interface: no claim stronger than the manifest's own
export interface Inspection {
  kind: PackageKind
  completeness: PackageManifest['completeness']
  scope: PackageManifest['scope']
  generations: number
  tip: { generation: number; commitId: string }
  // The source's HEAD when the package was made; for a partial recovery it was NOT verified
  origin: PackageManifest['origin']
  // Declared by the source: these versions are not in the package and nobody receiving it can check or recover them from it. null: format 1, which never said.
  declaredOutside: { count: number; truncated: boolean } | null
  policy: PackagePolicy
}

export function inspect(manifest: PackageManifest): Inspection {
  return {
    kind: manifest.kind,
    completeness: manifest.completeness,
    scope: manifest.scope,
    generations: manifest.versions.length,
    tip: manifest.tip,
    origin: manifest.origin,
    declaredOutside: manifest.outsideChain ? { count: manifest.outsideChain.versions.length, truncated: manifest.outsideChain.truncated } : null,
    policy: policyOf(manifest.kind),
  }
}
