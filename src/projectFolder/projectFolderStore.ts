// What the screen knows about the project folder: one per browser tab, kept while the tab lives. The handle is not
// remembered between visits yet (that, and the permission the browser asks again, belong to a later step).
//
// Two rules keep the handle and what the screen shows from ever disagreeing:
//  - State and handle change together, in one step (`commit`): there is no moment with a handle and a "failed" or
//    "idle" screen, or the other way round.
//  - The folder belongs to the project it was chosen for (the GlobalId of the IfcProject, which survives saves and
//    reopening). Asked for under another project it answers nothing and is dropped, so a folder chosen for one project
//    can never be used by mistake for another one opened in the same tab. Binding it for good, inside unifc.json, is
//    the next phase.

import { useSyncExternalStore } from 'react'
import { canPickFolder, pickProjectFolder, prepareProjectFolder, type DirHandle, type FolderErrorCode, type PrepareReady } from './folderAccess.ts'

export type FolderState =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'ready'; folderName: string; created: boolean; existingEntries: number; existingProjectEntries: number }
  | { phase: 'failed'; code: FolderErrorCode }

interface Held {
  state: FolderState
  // The `unifc/` folder, only while the state is `ready`
  root: DirHandle | null
  // The project the state belongs to (a failure too); '' when none
  projectId: string
}

const IDLE: Held = { state: { phase: 'idle' }, root: null, projectId: '' }

let held: Held = IDLE
const listeners = new Set<() => void>()

function commit(next: Held) {
  held = next
  listeners.forEach(listener => listener())
}

// Anything chosen for another project is dropped, and the screen goes back to idle
export function dropForeignFolder(projectId: string): Held {
  if (held.projectId !== '' && held.projectId !== projectId) commit(IDLE)
  return held
}

export const getFolderState = (projectId: string): FolderState => (held.state.phase === 'working' || held.projectId === projectId ? held.state : IDLE.state)

// The `unifc/` folder of THIS project, or null
export const getProjectFolder = (projectId: string): DirHandle | null => (projectId !== '' && held.projectId === projectId ? held.root : null)

export function useFolderState(projectId: string): FolderState {
  return useSyncExternalStore(
    listener => (listeners.add(listener), () => void listeners.delete(listener)),
    () => getFolderState(projectId)
  )
}

// Forgets the folder (another project was opened, or the person is done with it)
export const resetProjectFolder = (): void => commit(IDLE)

export const folderSupported = canPickFolder

// Opens the browser's folder dialog and prepares `unifc/` in what the person chose, for the project `projectId`
export async function chooseProjectFolder(projectId: string): Promise<void> {
  if (held.state.phase === 'working') return
  if (projectId === '') return commit({ state: { phase: 'failed', code: 'no-project' }, root: null, projectId: '' })

  const before = dropForeignFolder(projectId)
  commit({ ...before, state: { phase: 'working' } })

  const picked = await pickProjectFolder()
  if (!picked.ok) {
    // Closing the dialog changes nothing: what was chosen before (state and handle) stays. Any other failure drops the
    // old handle too, so a folder the screen no longer shows can never be used.
    commit(picked.code === 'cancelled' ? before : { state: { phase: 'failed', code: picked.code }, root: null, projectId })
    return
  }

  const prepared = await prepareProjectFolder(picked.root)
  if (!prepared.ok) {
    commit({ state: { phase: 'failed', code: prepared.code }, root: null, projectId })
    return
  }

  commit({ state: ready(picked.root.name, prepared), root: prepared.projectDir, projectId })
}

const ready = (folderName: string, prepared: PrepareReady): FolderState => ({
  phase: 'ready',
  folderName,
  created: prepared.createdFolder,
  existingEntries: prepared.existingEntries,
  existingProjectEntries: prepared.existingProjectEntries,
})
