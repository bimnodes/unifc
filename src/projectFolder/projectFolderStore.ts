// What the screen knows about the project folder: one per browser tab, kept while the tab lives. The handle is not
// remembered between visits yet (that, and the permission the browser asks again, belong to a later step).

import { useSyncExternalStore } from 'react'
import { canPickFolder, pickProjectFolder, prepareProjectFolder, type DirHandle, type FolderErrorCode, type PrepareReady } from './folderAccess.ts'

export type FolderState =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'ready'; folderName: string; created: boolean; existingEntries: number; existingProjectEntries: number }
  | { phase: 'failed'; code: FolderErrorCode }

let state: FolderState = { phase: 'idle' }
let root: DirHandle | null = null
const listeners = new Set<() => void>()

function set(next: FolderState) {
  state = next
  listeners.forEach(listener => listener())
}

export const getFolderState = (): FolderState => state
export const getProjectFolder = (): DirHandle | null => root

export function useFolderState(): FolderState {
  return useSyncExternalStore(
    listener => (listeners.add(listener), () => void listeners.delete(listener)),
    getFolderState
  )
}

export const folderSupported = canPickFolder

// Opens the browser's folder dialog and prepares `unifc/` in what the person chose
export async function chooseProjectFolder(): Promise<void> {
  if (state.phase === 'working') return
  const before = state
  set({ phase: 'working' })

  const picked = await pickProjectFolder()
  if (!picked.ok) {
    // Closing the dialog changes nothing: the screen goes back to what it showed
    set(picked.code === 'cancelled' ? before : { phase: 'failed', code: picked.code })
    return
  }

  const prepared = await prepareProjectFolder(picked.root)
  if (!prepared.ok) {
    set({ phase: 'failed', code: prepared.code })
    return
  }

  root = prepared.projectDir
  set(ready(picked.root.name, prepared))
}

const ready = (folderName: string, prepared: PrepareReady): FolderState => ({
  phase: 'ready',
  folderName,
  created: prepared.createdFolder,
  existingEntries: prepared.existingEntries,
  existingProjectEntries: prepared.existingProjectEntries,
})
