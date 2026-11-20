// P1-04f-2 — EXPERIMENTAL zone (plan P1-04f §4, D19, D25): the one instance of the folder controller (`createFolderBinding`, P1-04e) the experimental card talks to.
// Nothing outside `src/projectFolder/experimental/` may import this file statically: `ExportView.tsx` loads the card with ONE dynamic `import()` behind a build-time flag, so that
// the production build holds none of it (checked by `noIntegration.test.ts` on the sources and by `scripts/check-dist.mjs` on the build).
//
// The module creates the controller when it is loaded (that is, when the chunk arrives, before the first click: D31). Creating it touches nothing: no folder, no registry, no
// permission. The registry is the resilient one (IndexedDB, and memory if IndexedDB is not there); what that means for the card is P1-04f-3 (D35).

import { canPickFolder, pickProjectFolder } from '../folderAccess.ts'
import { createResilientBindingStore, type BindingStore, type ResilientBindingStore } from '../binding/bindingStore.ts'
import { createFolderBinding, type FolderBinding, type FolderBindingOptions } from '../binding/folderBinding.ts'
import { createVersions, type Versions } from './versions.ts'

export interface VersionedFolderController {
  binding: FolderBinding
  store: BindingStore | ResilientBindingStore
}

// `overrides` are for the tests (a registry in memory, a picker that answers with a fake folder)
export function createVersionedFolderController(overrides: Partial<FolderBindingOptions> = {}): VersionedFolderController {
  const store = overrides.store ?? createResilientBindingStore()
  const binding = createFolderBinding({
    store,
    canPick: canPickFolder,
    pickFolder: pickProjectFolder,
    appVersion: 'unifc-experimental-f2',
    ...overrides,
  })
  return { binding, store }
}

export const controller: VersionedFolderController = createVersionedFolderController()

// P1-04f-3: the version module over that same controller and registry (baselines, attempts, the registry policy). One for the whole page, like the controller, so what a card
// leaves behind (an attempt waiting for a decision) is found again if the card is mounted again.
export const versions: Versions = createVersions({ binding: controller.binding, store: controller.store })
