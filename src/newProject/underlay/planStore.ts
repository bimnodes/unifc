// Remembers the files of the background plans between sessions, so a reopened project draws its plans
// again by itself. A browser never hands out a file's path, so two things are kept, per project:
//  - the handle the browser gave when the user picked the file (Chrome, Edge): it reads the file as it
//    is now, as long as the browser still allows access to it
//  - a copy of the file, for when the handle no longer works (or the browser has no handles)
// Everything lives in this browser (IndexedDB); another computer asks for the plan once.

import type { IfcFileHandle } from '../../fileAccess.ts'

const DATABASE = 'unifc-plans'
const STORE = 'files'

export type PlanHandle = IfcFileHandle & {
  queryPermission?: (options: { mode: 'read' }) => Promise<string>
  requestPermission?: (options: { mode: 'read' }) => Promise<string>
}

interface Stored {
  key: string
  name: string
  copy: Blob | ArrayBuffer
  type: string
  handle?: PlanHandle
}

// Handles from the file picker, by the file they gave (the journey adds files one by one, the store is asked later)
const handles = new WeakMap<object, PlanHandle>()
export const noteHandle = (file: object, handle: PlanHandle) => handles.set(file, handle)

// The bytes of a file, to keep as they are: Safari cannot store in IndexedDB a file that still points at the
// user's disk (what a file box or a drop gives), and in a private window it takes no Blob at all, but it takes
// a plain buffer. (Records written before this hold a Blob: reading takes both.)
const snapshot = (file: Blob) => file.arrayBuffer()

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
    const copy = await snapshot(file)
    const database = await open()
    const record: Stored = { key: keyOf(projectId, file.name), name: file.name, copy, type: file.type, handle: handles.get(file) }
    await done(database.transaction(STORE, 'readwrite').objectStore(STORE).put(record))
    database.close()
    keepStorage()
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

// The linked IFC of a project is remembered like the plans, but a copy is only kept when the browser gave no
// handle (Safari, Firefox) and the file is not enormous: with a handle the file is read where it lies, always
// as it is now. A copy is the file as it was when it was linked. The key has a mark of its own so it never
// clashes with a plan of the same name.
const linkedKey = (projectId: string, name: string) => `${projectId}|linked-model|${name}`
// The copy goes through memory (see snapshot), so it is kept for files up to the size the app reads whole
const MAX_LINKED_COPY = 256 * 1024 * 1024

// Asks the browser not to clear what is kept here when space runs low (it may say no; nothing depends on it)
const keepStorage = () => void navigator.storage?.persist?.().catch(() => undefined)

export async function rememberLinked(projectId: string, file: File): Promise<void> {
  const handle = handles.get(file)
  if (!projectId || (!handle && file.size > MAX_LINKED_COPY)) return

  try {
    const copy = handle ? new ArrayBuffer(0) : await snapshot(file)
    const database = await open()
    const record: Stored = { key: linkedKey(projectId, file.name), name: file.name, copy, type: file.type, handle }
    await done(database.transaction(STORE, 'readwrite').objectStore(STORE).put(record))
    database.close()
    keepStorage()
  } catch (error) {
    console.warn('Could not remember the linked model:', error)
  }
}

// The linked IFC where it was left: `file` when it can be read right away (where it lies, or the copy),
// `handle` when the file is there but the browser wants the user's go-ahead first (see askLinked), nothing
// when it is gone and no copy was kept
export async function recallLinked(projectId: string, name: string): Promise<{ file?: File; handle?: PlanHandle }> {
  if (!projectId) return {}

  try {
    const database = await open()
    const record = (await done(database.transaction(STORE).objectStore(STORE).get(linkedKey(projectId, name)))) as Stored | undefined
    database.close()
    if (!record) return {}
    if (!record.handle) return { file: new File([record.copy], record.name, { type: record.type }) }

    const state = (await record.handle.queryPermission?.({ mode: 'read' })) ?? 'granted'
    if (state === 'granted') return { file: await readHandle(record.handle) }
    return state === 'prompt' ? { handle: record.handle } : {}
  } catch (error) {
    // moved, deleted or not allowed
    console.warn('Could not recall the linked model:', error)
    return {}
  }
}

async function readHandle(handle: PlanHandle): Promise<File> {
  const file = await handle.getFile()
  handles.set(file, handle)
  return file
}

// With the user's click: asks the browser for access to the remembered file and reads it
export async function askLinked(handle: PlanHandle): Promise<File | null> {
  try {
    if ((await handle.requestPermission?.({ mode: 'read' })) !== 'granted') return null
    return await readHandle(handle)
  } catch (error) {
    console.warn('Could not read the linked model:', error)
    return null
  }
}
