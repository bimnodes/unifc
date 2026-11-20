// P1-04f-2 — EXPERIMENTAL zone: from what the controller says to the text key the card shows. Pure (no React, no controller): it is tested alone.
//
// This delivery (the gate) shows the initial state only: there are no buttons and no save flow yet (P1-04f-3). The controller stays in `idle` until something calls it, so
// the only things the card can say are: this browser cannot open folders, this project has no stable identifier, or «choose the folder» (read-only text for now). Any other
// phase is shown as a neutral «state» line with the phase's own code: never as a success.

import type { Phase } from '../binding/folderBinding.ts'

export type MessageKey = 'folderStore.unsupported' | 'folderStore.noProject' | 'folderStore.idle' | 'folderStore.other'

export interface CardModel {
  key: MessageKey
  // The phase shown in `data-folder-store-phase` (for the tests of the page): `unsupported` and `no-project` come from the browser and the project, not from the controller
  phase: Phase
}

export function cardModel(input: { supported: boolean; projectId: string; phase: Phase }): CardModel {
  if (!input.supported) return { key: 'folderStore.unsupported', phase: 'unsupported' }
  if (input.projectId === '') return { key: 'folderStore.noProject', phase: 'no-project' }
  return { key: input.phase === 'idle' ? 'folderStore.idle' : 'folderStore.other', phase: input.phase }
}
