// P1-06c.3 — EXPERIMENTAL zone: what the packages section is wired to — the one controller of the experimental card, the editor's own plan store (read through the product's functions,
// written only through `planStoreAccess`, which never overwrites) and nothing else. Loaded with the card's chunk, so none of it is in the production build.

import { askLinked, recallLinked, recallPlanCandidates } from '../../newProject/underlay/planStore.ts'
import { controller } from './controller.ts'
import { createPlanStoreAccess } from './planStoreAccess.ts'
import type { FlowDeps } from './packagesFlow.ts'

export const flowDeps: FlowDeps = {
  binding: controller.binding,
  stores: { recallPlanCandidates, recallLinked, askLinked },
  plans: createPlanStoreAccess(),
}
