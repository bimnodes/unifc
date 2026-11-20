// P1-04f-2 — EXPERIMENTAL zone: what the card reads from the controller, as a store subscription (`useSyncExternalStore`).
// The snapshot of a project the controller has not touched is its idle state; it is the same object every time, so React does not re-render without a reason.

import { useSyncExternalStore } from 'react'
import type { FolderState } from '../binding/folderBinding.ts'
import { controller } from './controller.ts'

export function useVersionedFolder(projectId: string): FolderState {
  const snapshot = () => controller.binding.getState(projectId)
  return useSyncExternalStore(controller.binding.subscribe, snapshot, snapshot)
}
