// P1-06b′ — The resources a project refers to (plans, attachments, the linked model): their inventory, how a package gets their files, and what an import knows about them.
// Pure and without interface (plan addendum v0.4 §3). Nothing here reads IndexedDB, a file handle or the network: the files come from an injected `ResourceSource`.
//
// The inventory is read from the IFC of HEAD with the readers the product already has, so what a package lists cannot drift from what the editor shows:
//   `readProjectFiles` (every document reference UniFC marked `unifc:`: plans, attachments, the linked IFC), `readPlanRefs` (where each plan lies) and `readDocuments` (identification).
// It is NOT a document register (P4): no revisions, no change detection. The hashes only prove that a file is the one that was packaged.

import { readDocuments } from '../../projectSetup/ifcStructure.ts'
import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import { isProjectFileMark, readProjectFiles } from '../../projectSetup/projectFiles.ts'
import type { MissingReason, OutsideVersion, PackageManifest, PackageResource, Placement, ResourceKind } from './packageFormat.ts'
import { isIssued } from './verifiedBrand.ts'

export interface ResourceRef {
  referenceId: string
  identification: string
  name: string
  kind: ResourceKind
  levelName: string | null
  placement: Placement | null
}

// Every reference UniFC tracks in this IFC, in the order of their numbers, plus how many OTHER document references the file has (third parties': listed nowhere, only counted)
// A name read from an IFC can carry an unpaired UTF-16 surrogate (a bad \X2\ escape); JSON cannot hold one, so it is recorded as U+FFFD. The same function is used to
// recompute the inventory when a package is verified, so what the exporter wrote and what the verifier expects always agree.
const wellFormed = (value: string): string => value.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')

export function inventoryResources(ifc: Uint8Array): { resources: ResourceRef[]; unmarkedDocumentReferences: number } {
  const plans = new Map(readPlanRefs(ifc).map(plan => [plan.id, plan]))
  const documents = new Map(readDocuments(ifc).map(document => [document.id, document]))
  const resources: ResourceRef[] = readProjectFiles(ifc).map(file => {
    const plan = plans.get(file.id)
    return {
      referenceId: file.id,
      identification: wellFormed(documents.get(file.id)?.identification ?? ''),
      name: wellFormed(file.name),
      kind: file.linkedModel ? 'linked-model' : plan ? 'plan' : 'attachment',
      levelName: file.levelName === null ? null : wellFormed(file.levelName),
      placement: !file.linkedModel && plan ? { page: plan.page, scale: plan.scale, offset: { x: plan.offset.x, y: plan.offset.y } } : null,
    }
  })
  resources.sort((a, b) => Number(a.referenceId) - Number(b.referenceId))
  const unmarkedDocumentReferences = [...documents.values()].filter(document => !isProjectFileMark(document.description)).length
  return { resources, unmarkedDocumentReferences }
}

// ---- Where the files come from -------------------------------------------------------------------------------------------------------

export type ResourceRead = { status: 'ok'; bytes: Uint8Array } | { status: 'missing'; reason: MissingReason }
export interface ResourceSource {
  // `maxBytes`: the most the package can take of this file; a source that can tell it is bigger answers `too-large` without loading it
  read: (request: ResourceRef, limits: { maxBytes: number }) => Promise<ResourceRead>
}

// ---- What an import knows ------------------------------------------------------------------------------------------------------------

export interface ProjectDescription {
  kind: PackageManifest['kind']
  completeness: PackageManifest['completeness']
  scope: PackageManifest['scope']
  included: PackageResource[]
  // What has to be given again, with why: the placement of a plan is kept (it is in the IFC), only the file is missing
  pending: PackageResource[]
  // Valid versions of the source that the package does not carry; null: the package (format 1) never said
  outsideChain: { versions: OutsideVersion[]; truncated: boolean } | null
  // Always said: resources that only older versions refer to are not in the package
  historicalReferences: 'not-included' | 'not-applicable'
  unmarkedDocumentReferences: number
}

// A verified package, described for whoever shows it: nothing is called whole that is not. Only what `verifyPackage` returned is described: a description of anything
// else would be a claim nobody checked.
export function describeProject(pack: { manifest: PackageManifest }): ProjectDescription {
  if (!isIssued(pack)) throw new TypeError('describeProject needs a package returned by verifyPackage')
  const { manifest } = pack
  const resources = manifest.resources ?? []
  return {
    kind: manifest.kind,
    completeness: manifest.completeness,
    scope: manifest.scope,
    included: resources.filter(resource => resource.status === 'included'),
    pending: resources.filter(resource => resource.status === 'missing'),
    outsideChain: manifest.outsideChain,
    historicalReferences: manifest.kind === 'project' ? 'not-included' : 'not-applicable',
    unmarkedDocumentReferences: manifest.unmarkedDocumentReferences ?? 0,
  }
}

export interface Recreatable {
  resource: PackageResource
  // A view of the package's bytes, checked against its SHA-256 when this list was made (see `recreatableFiles` in importPackage.ts)
  bytes: Uint8Array
}

export type RelinkDecision = { status: 'accepted'; reasons: [] } | { status: 'needs-confirmation'; reasons: ('different-name' | 'empty-file' | 'not-pending')[] }

// A candidate file chosen by the person for a pending resource. The real name is compared exactly (no case folding, no normalisation): a match is accepted, anything else
// needs the person's confirmation, with the reasons. A file for a resource that is not pending is never «accepted».
export function matchRelink(pending: PackageResource, candidate: { name: string; bytes: Uint8Array }): RelinkDecision {
  const reasons: ('different-name' | 'empty-file' | 'not-pending')[] = []
  if (pending.status !== 'missing') reasons.push('not-pending')
  if (candidate.name !== pending.name) reasons.push('different-name')
  if (candidate.bytes.length === 0) reasons.push('empty-file')
  return reasons.length === 0 ? { status: 'accepted', reasons: [] } : { status: 'needs-confirmation', reasons }
}
