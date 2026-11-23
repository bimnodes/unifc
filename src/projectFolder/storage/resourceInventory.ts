// P1-06b′ — The inventory of the resources an IFC refers to (plans, attachments, the linked model) and the injected source of their files. Pure; its own module so that the
// package reader and the description of a package can both use it without importing each other.
//
// The inventory is read from the IFC of HEAD with the readers the product already has, so what a package lists cannot drift from what the editor shows:
//   `readProjectFiles` (every document reference UniFC marked `unifc:`: plans, attachments, the linked IFC), `readPlanRefs` (where each plan lies) and `readDocuments` (identification).
// It is NOT a document register (P4): no revisions, no change detection. The hashes only prove that a file is the one that was packaged.

import { readDocuments } from '../../projectSetup/ifcStructure.ts'
import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import { isProjectFileMark, readProjectFiles } from '../../projectSetup/projectFiles.ts'
import type { MissingReason, Placement, ResourceKind } from './packageFormat.ts'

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
  // `context.inventory`: every reference of the IFC of HEAD, so a source can tell that a name is shared by several of them
  // `context.identificationOf`: the permanent Identification of a plan reference (written on the reference itself, which the inventory does not carry for plans that have a document record), read
  // from the IFC of HEAD by reference id; '' when there is none. A source may use it to find the plan's file; it is not part of the manifest.
  // `context.declaredHashOf`: the SHA-256 the IFC of HEAD declares for the reference's bytes ('' when it declares none): a file is the plan of a reference only if it has that hash.
  read: (request: ResourceRef, limits: { maxBytes: number }, context: { inventory: readonly ResourceRef[]; identificationOf?: (referenceId: string) => string; declaredHashOf?: (referenceId: string) => string }) => Promise<ResourceRead>
}

