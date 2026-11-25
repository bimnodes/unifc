// P1-06c.2 — EXPERIMENTAL zone. The operations the packages section of the card calls, with no React and no state of its own: each takes what it needs and returns plain data.
// It joins the engines of P1-06a/b/b′ (open, export, verify, import), the controller of P1-04e (`storageFor`, `importPackage`) and the modules of c.1 (restore, relink, policy).
//
// What it never does: write the IFC, write to a folder other than through the controller's `importPackage`, give a package a word stronger than its manifest has (the
// descriptions come from `inspect` and `describeProject`), or import a partial recovery (the policy is asked here AND the controller refuses it again).

import type { FolderBinding, FolderState, OpResult } from '../binding/folderBinding.ts'
import { exportPackage, exportProjectPackage, type ExportResult } from '../storage/exportPackage.ts'
import { recreatableFiles, verifyPackage, type VerifiedPackage, type VerifyStage } from '../storage/importPackage.ts'
import { openVerified, type OpenResult } from '../storage/openVerified.ts'
import { maxContainerBytes, ZIP_DEFAULTS } from '../storage/zipStored.ts'
import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import type { PackageResource } from '../storage/packageFormat.ts'
import { describeProject, type ProjectDescription } from '../storage/resources.ts'
import { createBrowserResourceSource, type BrowserStores } from './browserResources.ts'
import { inspect, policyOf, type Inspection } from './partialPolicy.ts'
import type { PlanStoreAccess } from './planStoreAccess.ts'
import { applyRestore, type RestoreOutcome } from './restoreApply.ts'
import { planRestore, type RestoreOptions } from './restorePlan.ts'

export interface FlowDeps {
  binding: Pick<FolderBinding, 'storageFor' | 'importPackage'>
  stores: BrowserStores
  plans: PlanStoreAccess
}

// ---- Looking at a package (read only; also what a partial recovery gets) --------------------------------------------------------------------------

export type InspectResult =
  | { ok: true; package: VerifiedPackage; inspection: Inspection; description: ProjectDescription }
  | { ok: false; stage: VerifyStage; cause: string; message: string }

// Verifies the package and describes it. No store, no folder, nothing written: this is the whole of what a `recovery-partial` package gets in P1-06c.
export async function inspectPackageFlow(bytes: Uint8Array): Promise<InspectResult> {
  const verified = await verifyPackage(bytes)
  if (!verified.ok) return { ok: false, stage: verified.stage, cause: verified.cause, message: verified.message }
  return { ok: true, package: verified.package, inspection: inspect(verified.package.manifest), description: describeProject(verified.package) }
}

// ---- Exporting from the folder this project is bound to --------------------------------------------------------------------------------------------

export type ExportFlowResult = ExportResult | { ok: false; cause: 'not-ready'; message: string; detail: null }

// `versions`: the verified chain up to HEAD. `project`: the same plus the files the editor's browser still has (through the browser source). A folder that is not bound and
// verified, or a chain that cannot be verified, gives no file.
export async function exportFlow(deps: FlowDeps, projectId: string, kind: 'versions' | 'project', options: { signal?: AbortSignal } = {}): Promise<ExportFlowResult> {
  const storage = deps.binding.storageFor(projectId)
  if (!storage) return { ok: false, cause: 'not-ready', message: 'the folder of this project is not bound and verified: nothing can be exported', detail: null }
  if (kind === 'versions') return exportPackage(storage, { projectId, signal: options.signal })
  return exportProjectPackage(storage, createBrowserResourceSource(projectId, deps.stores), { projectId, signal: options.signal })
}

// ---- The Identification of the plan references of a package (D-C1) -----------------------------------------------------------------------------------

// The manifest of a package carries `identification` '' for a plan that has a document record (the inventory reads it from the document, not from the reference), and the format does not
// change. The Identification IS written on the reference in the IFC of the package's tip: this reads it from there, by reference id. A plan with none (an IFC of before P1-02) has none here.
export function identificationsOf(pack: VerifiedPackage): Map<string, string> {
  const tip = pack.versions.find(version => version.generation === pack.tip.generation) ?? pack.versions[pack.versions.length - 1]
  return new Map(tip ? readPlanRefs(tip.ifc).map(plan => [plan.id, plan.identification]) : [])
}
export const withIdentification = (resource: PackageResource, identifications: ReadonlyMap<string, string>): PackageResource => ({ ...resource, identification: resource.identification || identifications.get(resource.referenceId) || '' })

// ---- Reading the file the person chose (TD-P1-06d-05) -----------------------------------------------------------------------------------------------

// What the section needs of a `File`: its size, and the one call that reads all of it
export interface PackageFile {
  size: number
  arrayBuffer: () => Promise<ArrayBuffer>
}

export type ReadPackageResult = { ok: true; bytes: Uint8Array } | { ok: false; stage: 'container'; cause: 'too-large' | 'invalid-size'; message: string }

// The size of the file is compared with the operating budget (the engine's default, 128 MiB of data plus what the headers of the allowed entries can take: the very first check of the
// ZIP reader) BEFORE the file is read: an oversized file is never given to `arrayBuffer()`, so nothing of it is reserved. `File.size` is a bound, not a verification: a file within it
// is still read whole by `verifyPackage`, which checks the container, every entry and every hash, and the ceilings of the FORMAT are not raised. A size that is not a non-negative
// integer is refused unread; an empty file is let through so the verification gives its usual answer.
export async function readPackageFile(file: PackageFile): Promise<ReadPackageResult> {
  const size = file.size
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return { ok: false, stage: 'container', cause: 'invalid-size', message: 'the size of the file is not valid: it was not read' }
  const limit = maxContainerBytes(ZIP_DEFAULTS)
  if (limit === null || size > limit) return { ok: false, stage: 'container', cause: 'too-large', message: `the file is ${size} bytes, over the ${limit ?? 0} bytes this version reads: it was not read` }
  return { ok: true, bytes: new Uint8Array(await file.arrayBuffer()) }
}

// ---- Which folder states let «import» go on (TD-P1-06d-02) --------------------------------------------------------------------------------------------

export type ImportGate = { ok: true; resume: boolean } | { ok: false; cause: 'not-empty' | 'not-ready' | 'cancelled' | 'needs-adoption' }

// The section only lets the click reach the controller from a folder that is bound and verified and still EMPTY (`connected`, no HEAD) or from the single recoverable state: the trace of
// an earlier, interrupted import (`blocked` with exactly the blocker `head-no-valid-head`, no HEAD). In BOTH cases the folder dialog of THIS click must have returned a folder: a
// cancelled or failed dialog leaves the old state in place and is not a choice, so no import starts from it. Any other `blocked` reason, a second blocker, a HEAD, or any other phase
// stays refused. This is only the door: the controller checks again the project, the binding, the permission, that no HEAD exists, and that every commit in the folder belongs to the
// package, and writes HEAD last.
export function importGate(state: Pick<FolderState, 'phase' | 'head' | 'blockers'>, picked: Pick<OpResult, 'ok'> & Partial<Pick<OpResult, 'status' | 'stale'>>): ImportGate {
  if (state.head !== null) return { ok: false, cause: 'not-empty' }
  if (state.phase === 'needs-adoption' && picked.ok && !picked.stale) return { ok: false, cause: 'needs-adoption' }
  const recoverable = state.phase === 'blocked' && state.blockers.length === 1 && state.blockers[0] === 'head-no-valid-head'
  if (state.phase !== 'connected' && !recoverable) return { ok: false, cause: 'not-ready' }
  if (!picked.ok || picked.stale) return { ok: false, cause: picked.status === 'cancelled' ? 'cancelled' : 'not-ready' }
  return { ok: true, resume: recoverable }
}

// ---- Importing into the empty folder this project was just bound to ---------------------------------------------------------------------------------

export type ImportFlowResult = { ok: true; op: OpResult; package: VerifiedPackage; inspection: Inspection } | { ok: false; cause: string; message: string; op: OpResult | null; stage?: VerifyStage }

// The policy is asked FIRST (a partial recovery never reaches the controller) and again by the controller; the package is verified here to be shown, and verified again inside the
// controller's `importPackage` (`importPackageBytes`), which is the boundary that publishes.
export async function importFlow(deps: FlowDeps, projectId: string, bytes: Uint8Array): Promise<ImportFlowResult> {
  const looked = await inspectPackageFlow(bytes)
  if (!looked.ok) return { ok: false, cause: looked.cause, message: looked.message, op: null, stage: looked.stage }
  const policy = looked.inspection.policy
  if (!policy.canImportToFolder) return { ok: false, cause: policy.blockedReason ?? 'not-allowed', message: 'this package is inspected and read, never put into a folder', op: null }
  if (looked.package.projectId !== projectId) return { ok: false, cause: 'other-project', message: 'this package belongs to another project', op: null }
  const op = await deps.binding.importPackage(projectId, bytes)
  if (!op.ok) return { ok: false, cause: op.code ?? op.status, message: op.message ?? op.status, op }
  return { ok: true, op, package: looked.package, inspection: looked.inspection }
}

// ---- Restoring the files of an imported project package (never overwriting) -----------------------------------------------------------------------

export type RestoreFlowResult = { ok: true; outcomes: RestoreOutcome[] } | { ok: false; cause: 'not-verified' | 'changed' | 'store-unavailable' | 'other-project'; message: string }

// Plans against what the browser store holds NOW, then writes only what is safe; whatever is blocked stays pending with its reason and its bytes stay in the package.
export async function restoreFlow(deps: FlowDeps, projectId: string, pack: VerifiedPackage, options: RestoreOptions & { signal?: AbortSignal } = {}): Promise<RestoreFlowResult> {
  const listed = await recreatableFiles(pack)
  if (!listed.ok) return { ok: false, cause: listed.cause, message: listed.message }
  // Every plan is stored under the Identification of ITS reference (read from the IFC of the package), never under its name
  const identifications = identificationsOf(pack)
  const files = { ok: true as const, files: listed.files.map(item => ({ ...item, resource: withIdentification(item.resource, identifications) })) }
  // The files of a package are stored under the project they belong to, never under another
  if (pack.projectId !== projectId) return { ok: false, cause: 'other-project', message: 'this package belongs to another project: nothing was stored' }
  const snapshot = await deps.plans.snapshot(projectId)
  if (!snapshot.ok) return { ok: false, cause: 'store-unavailable', message: snapshot.message }
  const plan = planRestore(files.files, snapshot.records, { choose: options.choose })
  return { ok: true, outcomes: await applyRestore(deps.plans, projectId, plan, { signal: options.signal }) }
}

// ---- Reading the folder: versions and their verification ---------------------------------------------------------------------------------------------

// The versions of the bound folder, read only. `verifyChain` checks the whole ancestry now; without it each version's own bytes are verified when it is opened and the history
// is NOT claimed (`chain: 'not-verified'`).
export async function listVersionsFlow(deps: FlowDeps, projectId: string, options: { verifyChain?: boolean; signal?: AbortSignal } = {}): Promise<OpenResult | null> {
  const storage = deps.binding.storageFor(projectId)
  if (!storage) return null
  return openVerified(storage, { projectId, verifyChain: options.verifyChain, signal: options.signal })
}

// One version, opened read only and verified against its commit now (what the person downloads)
export async function openVersionFlow(deps: FlowDeps, projectId: string, version: { generation: number; commitId: string }, options: { verifyChain?: boolean } = {}): Promise<OpenResult | null> {
  const storage = deps.binding.storageFor(projectId)
  if (!storage) return null
  return openVerified(storage, { projectId, version, verifyChain: options.verifyChain })
}

export { policyOf }
