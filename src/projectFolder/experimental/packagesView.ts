// P1-06c.3 — EXPERIMENTAL zone. From what the flows return to what the packages section shows: lines of text (a key and its values), nothing else. Pure (no React, no controller): it
// is where the rules about WORDS live and where the tests check them. A line only says what the data says:
//  - `chain-to-head` is explained, never shortened to «complete» or «portable»;
//  - `outsideChain` is an inventory DECLARED BY THE SOURCE: those versions did not travel and nobody who receives the package can check or recover them from it;
//  - a pending resource is listed with its reason; «every file included» appears only when nothing is pending;
//  - a relink verdict never says «verified» without a reliable hash, and a confirmation is never shown as verification;
//  - integrity is never called authenticity.

import type { ExportFlowResult, InspectResult, RestoreFlowResult } from './packagesFlow.ts'
import type { ProjectDescription } from '../storage/resources.ts'
import type { Inspection } from './partialPolicy.ts'
import type { PackageManifest, PackageResource } from '../storage/packageFormat.ts'
import type { OpenResult } from '../storage/openVerified.ts'
import type { RelinkRefusal, RelinkResult, RelinkVerdict } from './relink.ts'
import type { RestoreOutcome } from './restoreApply.ts'

export interface Line {
  key: string
  values?: Record<string, string>
  // The names of the values that are keys of a text to translate (the reasons). Every other value is data and is never looked up as a key.
  translate?: string[]
  alert?: boolean
}

const line = (key: string, values?: Record<string, string>, alert = false, translate?: string[]): Line => ({ key, ...(values ? { values } : {}), ...(translate ? { translate } : {}), ...(alert ? { alert } : {}) })
const short = (id: string) => id.slice(0, 8)
// The key of the text of a reason (always one of this module's own keys, never a value from a package)
const REASONS = ['no-copy', 'handle-denied', 'too-large', 'over-budget', 'unreadable', 'not-found', 'name-collision', 'store-has-different-file', 'store-content-unknown', 'no-identification', 'write-failed', 'verify-failed', 'store-unavailable']
const reasonOf = (reason: string | undefined): string => `packages.reason.${reason && REASONS.includes(reason) ? reason : 'unreadable'}`

// ---- A package, as it is read (inspection) ---------------------------------------------------------------------------------------------------------

export function describePackage(inspection: Inspection, description: ProjectDescription): Line[] {
  const lines: Line[] = [line(`packages.kind.${inspection.kind}`), line(`packages.completeness.${inspection.completeness}`), line(`packages.scope.${inspection.scope}`, { generations: String(inspection.generations), tip: String(inspection.tip.generation) })]
  // The source's own HEAD: only stated as verified when it was
  lines.push(line(inspection.origin.headVerified ? 'packages.origin.verified' : 'packages.origin.notVerified'))
  if (inspection.kind === 'recovery-partial') lines.push(line('packages.partial.readOnly', undefined, true))
  lines.push(...outsideLines(inspection.declaredOutside))
  if (inspection.kind === 'project') lines.push(...resourceLines(description.included.length, description.pending))
  lines.push(line('packages.note.integrity'))
  return lines
}

function outsideLines(outside: { count: number; truncated: boolean } | null): Line[] {
  if (outside === null) return [line('packages.outside.unknown')]
  if (outside.count === 0) return [line('packages.outside.none')]
  return [line('packages.outside.declared', { count: String(outside.count) + (outside.truncated ? '+' : '') })]
}

function resourceLines(included: number, pending: readonly PackageResource[]): Line[] {
  const out: Line[] = [line('packages.resources.counts', { included: String(included), missing: String(pending.length) })]
  // «Every file included» is said only when nothing is pending
  out.push(line(pending.length === 0 ? 'packages.resources.allIncluded' : 'packages.resources.someMissing', undefined, pending.length > 0))
  for (const resource of pending) out.push(line('packages.resources.pendingLine', { name: resource.name, level: resource.levelName ?? '—', reason: reasonOf(resource.reason) }, false, ['reason']))
  out.push(line('packages.resources.history'))
  return out
}

export const inspectFailure = (result: Extract<InspectResult, { ok: false }>): Line => line('packages.fail.invalid', { stage: result.stage, cause: result.cause }, true)

// ---- Exporting ----------------------------------------------------------------------------------------------------------------------------------------------

export function describeExport(result: ExportFlowResult): Line[] {
  if (!result.ok) return [line(`packages.fail.export.${result.cause}`, { detail: result.detail ?? '' }, true)]
  const manifest: PackageManifest = result.manifest
  const lines: Line[] = [line('packages.export.ready', { kind: manifest.kind }), line(`packages.completeness.${manifest.completeness}`), line(`packages.scope.${manifest.scope}`, { generations: String(manifest.versions.length), tip: String(manifest.tip.generation) })]
  lines.push(...outsideLines(manifest.outsideChain ? { count: manifest.outsideChain.versions.length, truncated: manifest.outsideChain.truncated } : null))
  if (manifest.kind === 'project') lines.push(...resourceLines(result.resources?.included ?? 0, (manifest.resources ?? []).filter(resource => resource.status === 'missing')))
  lines.push(line('packages.note.integrity'))
  return lines
}

// ---- Versions of the bound folder --------------------------------------------------------------------------------------------------------------------

export function describeVersions(result: OpenResult | null): Line[] {
  if (result === null) return [line('packages.versions.notReady', undefined, true)]
  if (result.status === 'cannot-open') return [line('packages.versions.cannot', { cause: result.cause }, true)]
  if (result.status === 'alternative-offered') return [line('packages.versions.offer', { cause: result.cause, generation: String(result.offer.generation) }, true)]
  const lines: Line[] = [line(`packages.chain.${result.chain}`, { generation: String(result.version.generation) })]
  if (!result.diagnosisComplete) lines.push(line('packages.versions.incomplete', undefined, true))
  return lines
}

export function versionRow(version: { generation: number; commitId: string; ifc: { size: number }; instanceId: string | null; isOfficial: boolean }): Line {
  return line('packages.versions.row', { generation: String(version.generation), id: short(version.commitId), size: String(version.ifc.size), writer: version.instanceId ? short(version.instanceId) : '—', head: version.isOfficial ? '●' : '' })
}

// ---- Importing -------------------------------------------------------------------------------------------------------------------------------------------------

export function describeImport(result: { ok: boolean; cause?: string; message?: string }, generations = 0): Line[] {
  if (result.ok) return [line('packages.import.done', { generations: String(generations) }), line('packages.import.confirmBeforeSave')]
  return [line(`packages.fail.import.${knownImportCause(result.cause)}`, { cause: result.cause ?? '' }, true)]
}

const IMPORT_CAUSES = ['partial-read-only', 'unknown-kind', 'other-project', 'invalid-package', 'refused', 'not-empty', 'not-ready', 'needs-adoption', 'denied', 'needs-permission', 'unknown', 'not-imported', 'busy', 'stale', 'cancelled', 'destination-not-empty', 'has-versions']
const knownImportCause = (cause: string | undefined): string => (cause && IMPORT_CAUSES.includes(cause) ? cause : 'generic')

// ---- Restoring files -----------------------------------------------------------------------------------------------------------------------------------------

export function describeRestore(result: RestoreFlowResult): Line[] {
  if (!result.ok) return [line(`packages.fail.restore.${result.cause}`, undefined, true)]
  const lines: Line[] = []
  for (const outcome of result.outcomes) lines.push(restoreLine(outcome))
  if (result.outcomes.some(outcome => outcome.status === 'blocked' || outcome.status === 'failed')) lines.push(line('packages.restore.stayInPackage'))
  return lines
}

function restoreLine(outcome: RestoreOutcome): Line {
  const values = { name: outcome.resource.name, level: outcome.resource.levelName ?? '—', reason: reasonOf(outcome.reason) }
  if (outcome.status === 'restored' || outcome.status === 'unchanged' || outcome.status === 'no-store') return line(`packages.restore.${outcome.status}`, values, false, ['reason'])
  return line(`packages.restore.${outcome.status}`, values, true, ['reason'])
}

// ---- Relink --------------------------------------------------------------------------------------------------------------------------------------------------

// What the person sees after choosing a file for a pending resource: the verdict, why, and what is needed to go on. «verified» only with a reliable hash.
export function describeVerdict(verdict: RelinkVerdict): Line[] {
  const lines: Line[] = [line(`packages.relink.verdict.${verdict.status}`, undefined, verdict.status !== 'verified')]
  for (const reason of verdict.reasons) lines.push(line(`packages.relink.reason.${reason}`))
  if (verdict.status === 'unverifiable') lines.push(line('packages.relink.needsConfirmation', undefined, true))
  return lines
}

export function describeRelink(result: RelinkResult): Line[] {
  if (result.ok) return [line(result.verification === 'verified' ? 'packages.relink.done.verified' : 'packages.relink.done.userConfirmed')]
  return [line(`packages.relink.refusal.${result.refusal satisfies RelinkRefusal}`, undefined, true)]
}

// The buttons a relink needs, as data: what is offered depends only on the verdict
export function relinkActions(verdict: RelinkVerdict, sharedName: boolean): { associate: boolean; needsConfirmation: boolean; needsSharedNameChoice: boolean } {
  const emptyOrMismatch = verdict.status === 'mismatch' || (verdict.reasons.includes('empty-file') && verdict.status !== 'verified')
  return { associate: !emptyOrMismatch, needsConfirmation: verdict.status === 'unverifiable', needsSharedNameChoice: sharedName }
}
