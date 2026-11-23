// P1-06c.1 — EXPERIMENTAL zone. The `ResourceSource` of the editor's browser: where the files of a project's plans and linked model really are (plan P1-06c §3).
//
// It asks the product's own store (`planStore.ts`) the way the product does, and adds the one thing the product cannot do: when several references of the project share a real name,
// the store cannot tell which file belongs to which of them (it keeps one per name), so NONE of them is answered with a file: each is `missing: name-collision`, and the person is told.
// Attachments have no store in the browser: `missing: no-copy`. A permission the browser asks for is asked once, in the gesture that started the export; a refusal is `handle-denied`.
// Nothing here writes to the store.

import type { PlanHandle } from '../../newProject/underlay/planStore.ts'
import type { ResourceRead, ResourceRef, ResourceSource } from '../storage/resourceInventory.ts'

export interface BrowserStores {
  // The stored revisions of the plan reference with this Identification (D-C1): a plan is never looked up by its name
  recallPlanCandidates: (projectId: string, identification: string) => Promise<{ status: 'ok'; files: { sha256: string; file: File }[] } | { status: 'unavailable'; message: string }>
  recallLinked: (projectId: string, name: string) => Promise<{ file?: File; handle?: PlanHandle }>
  askLinked: (handle: PlanHandle) => Promise<File | null>
}

async function bytesOf(file: File, maxBytes: number): Promise<ResourceRead> {
  // The size is known without reading: a file over the limit is never loaded
  if (file.size > maxBytes) return { status: 'missing', reason: 'too-large' }
  try {
    return { status: 'ok', bytes: new Uint8Array(await file.arrayBuffer()) }
  } catch {
    return { status: 'missing', reason: 'unreadable' }
  }
}

export function createBrowserResourceSource(projectId: string, stores: BrowserStores): ResourceSource {
  return {
    async read(request: ResourceRef, { maxBytes }, { inventory, identificationOf, declaredHashOf }): Promise<ResourceRead> {
      if (request.kind === 'attachment') return { status: 'missing', reason: 'no-copy' }
      try {
        if (request.kind === 'plan') {
          // By the Identification of the reference AND the hash the IFC declares for it (D-C1): a file is this plan only if its bytes have that hash. An IFC that declares none (a file of before
          // D-C1) names no bytes, so nothing is attributed to the reference; several stored revisions (a replaced file, two copies) are told apart by the declared hash, never guessed.
          const declared = declaredHashOf?.(request.referenceId) ?? ''
          if (!declared) return { status: 'missing', reason: 'no-copy' }
          const found = await stores.recallPlanCandidates(projectId, identificationOf?.(request.referenceId) || request.identification)
          if (found.status !== 'ok') return { status: 'missing', reason: 'unreadable' }
          const match = found.files.filter(item => item.sha256 === declared)
          return match.length === 1 ? bytesOf(match[0].file, maxBytes) : { status: 'missing', reason: 'no-copy' }
        }
        // The same for the linked model: one stored file per name
        if (inventory.filter(other => other.kind === 'linked-model' && other.name === request.name).length > 1) return { status: 'missing', reason: 'name-collision' }
        const found = await stores.recallLinked(projectId, request.name)
        if (found.file) return bytesOf(found.file, maxBytes)
        if (found.handle) {
          const file = await stores.askLinked(found.handle)
          return file ? bytesOf(file, maxBytes) : { status: 'missing', reason: 'handle-denied' }
        }
        return { status: 'missing', reason: 'no-copy' }
      } catch {
        return { status: 'missing', reason: 'unreadable' }
      }
    },
  }
}
