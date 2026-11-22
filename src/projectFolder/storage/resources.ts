// P1-06b′ — What an import knows about the resources of a project package, and how a file chosen by the person is matched with a pending one. Pure and without interface
// (plan addendum v0.4 §3). The inventory and the source types live in `resourceInventory.ts` and are re-exported here.

import { isVerifiedPackage } from './importPackage.ts'
import type { OutsideVersion, PackageManifest, PackageResource } from './packageFormat.ts'

export { inventoryResources, type ResourceRead, type ResourceRef, type ResourceSource } from './resourceInventory.ts'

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
  if (!isVerifiedPackage(pack)) throw new TypeError('describeProject needs a package returned by verifyPackage')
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
