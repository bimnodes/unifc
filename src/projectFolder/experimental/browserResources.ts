// P1-06c.1 — EXPERIMENTAL zone. The `ResourceSource` of the editor's browser: where the files of a project's plans and linked model really are (plan P1-06c §3).
//
// It asks the product's own store (`planStore.ts`) the way the product does, and adds the one thing the product cannot do: when several references of the project share a real name,
// the store cannot tell which file belongs to which of them (it keeps one per name), so NONE of them is answered with a file: each is `missing: name-collision`, and the person is told.
// Attachments have no store in the browser: `missing: no-copy`. A permission the browser asks for is asked once, in the gesture that started the export; a refusal is `handle-denied`.
// Nothing here writes to the store.

import type { PlanHandle } from '../../newProject/underlay/planStore.ts'
import type { ResourceRead, ResourceRef, ResourceSource } from '../storage/resourceInventory.ts'

export interface BrowserStores {
  recallPlan: (projectId: string, name: string) => Promise<File | null>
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
    async read(request: ResourceRef, { maxBytes }, { inventory }): Promise<ResourceRead> {
      if (request.kind === 'attachment') return { status: 'missing', reason: 'no-copy' }
      try {
        if (request.kind === 'plan') {
          // One stored file per name: if the name is shared, the stored file cannot be attributed to any one reference
          const sharing = inventory.filter(other => other.kind === 'plan' && other.name === request.name).length
          if (sharing > 1) return { status: 'missing', reason: 'name-collision' }
          const file = await stores.recallPlan(projectId, request.name)
          return file ? bytesOf(file, maxBytes) : { status: 'missing', reason: 'no-copy' }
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
