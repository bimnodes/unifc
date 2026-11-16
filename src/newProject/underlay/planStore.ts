// Remembers the files of the background plans between sessions, so a reopened project draws its plans
// again by itself. A browser never hands out a file's path, so two things are kept, per project:
//  - the handle the browser gave when the user picked the file (Chrome, Edge): it reads the file as it
//    is now, as long as the browser still allows access to it
//  - a copy of the file, for when the handle no longer works (or the browser has no handles)
// Everything lives in this browser (IndexedDB); another computer asks for the plan once.

import type { IfcFileHandle } from '../../fileAccess.ts'

const DATABASE = 'unifc-plans'
const STORE = 'files'

type PlanHandle = IfcFileHandle & {
  queryPermission?: (options: { mode: 'read' }) => Promise<string>
}

interface Stored {
  key: string
  name: string
  copy: Blob
  type: string
  handle?: PlanHandle
}

// Handles from the file picker, by the file they gave (the journey adds files one by one, the store is asked later)
const handles = new WeakMap<object, PlanHandle>()
export const noteHandle = (file: object, handle: PlanHandle) => handles.set(file, handle)

const keyOf = (projectId: string, name: string) => `${projectId}|${name}`

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const done = (request: IDBRequest) =>
  new Promise<unknown>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

// Never throws: with no storage (private window, blocked data) the plan is simply not remembered
export async function rememberPlan(projectId: string, file: File): Promise<void> {
  if (!projectId) return

  try {
    const database = await open()
    const record: Stored = { key: keyOf(projectId, file.name), name: file.name, copy: file, type: file.type, handle: handles.get(file) }
    await done(database.transaction(STORE, 'readwrite').objectStore(STORE).put(record))
    database.close()
  } catch (error) {
    console.warn('Could not remember the plan:', error)
  }
}

export async function recallPlan(projectId: string, name: string): Promise<File | null> {
  if (!projectId) return null

  try {
    const database = await open()
    const record = (await done(database.transaction(STORE).objectStore(STORE).get(keyOf(projectId, name)))) as Stored | undefined
    database.close()
    if (!record) return null

    // The file where it was, if the browser still lets us read it; otherwise the copy
    if (record.handle) {
      try {
        const state = (await record.handle.queryPermission?.({ mode: 'read' })) ?? 'granted'
        if (state === 'granted') {
          const file = await record.handle.getFile()
          handles.set(file, record.handle)
          return file
        }
      } catch {
        // moved, deleted or not allowed: the copy below
      }
    }

    const file = new File([record.copy], record.name, { type: record.type })
    if (record.handle) handles.set(file, record.handle)
    return file
  } catch (error) {
    console.warn('Could not recall the plan:', error)
    return null
  }
}
