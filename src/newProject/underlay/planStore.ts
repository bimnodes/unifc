// Remembers the files of the background plans between sessions, so a reopened project draws its plans
// again by itself. A browser never hands out a file's path, so two things are kept, per project:
//  - the handle the browser gave when the user picked the file (Chrome, Edge): it reads the file as it
//    is now, as long as the browser still allows access to it
//  - a copy of the file, for when the handle no longer works (or the browser has no handles)
// Everything lives in this browser (IndexedDB); another computer asks for the plan once.

import type { IfcFileHandle } from '../../fileAccess.ts'
import { sha256 } from '../../shared/sha256.ts'
import { classifyKey, isIdentification, newPlanKey } from './planKeys.ts'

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

// LEGACY WRITER, no longer used by the product (D-C1): it keys a plan by project and file NAME, so two plans with one name replace each other. Kept only so the tests can write the way a build
// WITHOUT D-C1 does (coexistence, backup) and for the conformance test of the experimental store access. The code of D-C1 never calls it, and never writes, changes or deletes a legacy key.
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
export const MAX_LINKED_COPY = 256 * 1024 * 1024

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


// ---- D-C1: immutable records of the bytes of ONE revision of ONE plan reference ----------------------------------------------------------------------
//
// Key `<projectId>|plan|<Identification>|<sha256>` (see planKeys.ts). The record is written ONCE with `add` (a key that exists is never replaced), read back and compared with the hash before
// anyone is told it is stored, and never changed or deleted afterwards. A plan that changes gets a new record; the IFC says which one it means. The legacy keys are only READ here, and only
// through `recallLegacyPlan`, whose answer is never an association: the person must confirm it.
//
// Nothing here throws and nothing is silent: every function answers with a result that says what happened, and a failure is never the same as «stored».

// The budget of PERSISTENCE in the browser (desktop), not of viewing: a bigger plan is shown from memory for the session and is not stored. Provisional: to be confirmed by measurement.
export const PLAN_PERSIST_BUDGET = 64 * 1024 * 1024

export interface PlanSnapshot {
  bytes: Uint8Array
  sha256: string
  name: string
  type: string
  size: number
}

export type SnapshotResult =
  | { ok: true; snapshot: PlanSnapshot }
  | { ok: false; code: 'over-budget' | 'quota-low' | 'invalid-size' | 'unreadable'; message: string; size?: number }

type Estimate = () => Promise<{ quota?: number; usage?: number } | undefined>
const browserEstimate: Estimate = async () => (typeof navigator === 'undefined' ? undefined : await navigator.storage?.estimate?.())

// The file is read ONCE and its hash taken from those very bytes (what is hashed is what is stored). `File.size` is checked BEFORE reading: a file over the budget is never read here.
// `storage.estimate()` is a hint, not a guarantee of room: the write is verified afterwards anyway.
export async function snapshotPlan(file: Blob & { name?: string }, options: { budget?: number; estimate?: Estimate } = {}): Promise<SnapshotResult> {
  const size = file.size
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return { ok: false, code: 'invalid-size', message: 'the size of the file is not valid: it was not read' }
  const budget = options.budget ?? PLAN_PERSIST_BUDGET
  if (size > budget) return { ok: false, code: 'over-budget', size, message: `the file is ${size} bytes, over the ${budget} bytes kept in this browser: it is not stored` }
  try {
    const room = await (options.estimate ?? browserEstimate)()
    if (room && typeof room.quota === 'number' && typeof room.usage === 'number' && room.quota - room.usage < size * 2) return { ok: false, code: 'quota-low', size, message: 'this browser reports too little free space to keep the file' }
  } catch {
    // no estimate: the write decides
  }
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch (error) {
    return { ok: false, code: 'unreadable', size, message: `the file could not be read: ${error instanceof Error ? error.message : String(error)}` }
  }
  return { ok: true, snapshot: { bytes, sha256: await sha256(bytes), name: file.name ?? '', type: file.type, size: bytes.length } }
}

// The hash of a file's bytes, taken when it is attached (the bytes are not kept: one file at a time passes through memory). null: no hash was taken (over the budget, unreadable): the plan is
// for the session only. The size is checked before anything is read.
export async function fingerprintPlan(file: Blob & { name?: string }, options: { budget?: number; timeoutMs?: number } = {}): Promise<string | null> {
  // The attempt ALWAYS ends (the journey waits for it): a read that never settles is «no hash», and the plan is then used for the session only
  const gone = new Promise<null>(resolve => setTimeout(() => resolve(null), options.timeoutMs ?? 30_000))
  const shot = await Promise.race([snapshotPlan(file, { budget: options.budget, estimate: async () => undefined }), gone])
  return shot && shot.ok ? shot.snapshot.sha256 : null
}

export type StorePlanResult =
  | { ok: true; status: 'stored' | 'exists'; key: string }
  | { ok: false; code: 'invalid-key' | 'quota' | 'unavailable' | 'failed' | 'verify-failed'; message: string }

const errorName = (error: unknown): string => (error as { name?: string } | null)?.name ?? ''

async function copyBytes(copy: Blob | ArrayBuffer | ArrayBufferView): Promise<Uint8Array> {
  if (copy instanceof ArrayBuffer) return new Uint8Array(copy)
  if (ArrayBuffer.isView(copy)) return new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength)
  return new Uint8Array(await (copy as Blob).arrayBuffer())
}

// Stores the bytes of one revision and verifies them by reading the record back. `exists` is fine ONLY if what is there has the hash of the key (a record that does not is damaged, and is
// reported as such: it is not replaced). Never throws.
export async function storePlan(projectId: string, identification: string, snapshot: PlanSnapshot): Promise<StorePlanResult> {
  const key = newPlanKey(projectId, identification, snapshot.sha256)
  if (!key) return { ok: false, code: 'invalid-key', message: 'the project, the Identification or the hash is not well-formed: nothing was stored' }
  let database: IDBDatabase
  try {
    database = await open()
  } catch (error) {
    return { ok: false, code: 'unavailable', message: error instanceof Error ? error.message : String(error) }
  }
  try {
    // The snapshot owns its buffer (it was read for this purpose and nothing else holds it), so it is stored as it is: no second copy of a file that can be tens of MiB
    const owned = snapshot.bytes.byteOffset === 0 && snapshot.bytes.byteLength === snapshot.bytes.buffer.byteLength
    const record = { key, name: snapshot.name, copy: owned ? snapshot.bytes.buffer : snapshot.bytes.slice().buffer, type: snapshot.type, unifcPlan: { schema: 1, identification, sha256: snapshot.sha256 } }
    const status = await new Promise<'stored' | 'exists'>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite')
      let result: 'stored' | 'exists' = 'stored'
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => (result === 'exists' ? resolve('exists') : reject(transaction.error))
      const request = transaction.objectStore(STORE).add(record)
      request.onerror = event => {
        if (errorName(request.error) === 'ConstraintError') {
          // The key is taken: it stays as it is, and what is there is compared below
          result = 'exists'
          ;(event as Event | undefined)?.preventDefault?.()
        } else reject(request.error)
      }
    })
    const back = (await done(database.transaction(STORE).objectStore(STORE).get(key))) as Stored | undefined
    const bytes = back ? await copyBytes(back.copy) : null
    if (!bytes || bytes.length !== snapshot.size || (await sha256(bytes)) !== snapshot.sha256) return { ok: false, code: 'verify-failed', message: 'what the browser holds under this key is not the file: it is not counted as stored' }
    keepStorage()
    return { ok: true, status, key }
  } catch (error) {
    return { ok: false, code: errorName(error) === 'QuotaExceededError' ? 'quota' : 'failed', message: error instanceof Error ? error.message : String(error) }
  } finally {
    database.close()
  }
}

export type RecallVersionResult =
  | { status: 'verified'; file: File; sha256: string }
  | { status: 'absent' }
  | { status: 'damaged'; message: string }
  | { status: 'unavailable'; message: string }

// The bytes an IFC reference expects (Identification + hash): the record is read, its bytes are hashed, and only a record whose bytes have exactly the hash of its key is returned — as a file
// made from those verified bytes. A handle is never consulted: the bytes of the revision are the ones stored, whatever the file on the disk says today.
export async function recallPlanVersion(projectId: string, identification: string, sha: string): Promise<RecallVersionResult> {
  const key = newPlanKey(projectId, identification, sha)
  if (!key) return { status: 'absent' }
  try {
    const database = await open()
    let record: Stored | undefined
    try {
      record = (await done(database.transaction(STORE).objectStore(STORE).get(key))) as Stored | undefined
    } finally {
      database.close()
    }
    if (!record) return { status: 'absent' }
    const bytes = await copyBytes(record.copy)
    if ((await sha256(bytes)) !== sha) return { status: 'damaged', message: 'the stored bytes do not have the hash of their key' }
    return { status: 'verified', file: new File([bytes as BlobPart], record.name, { type: record.type }), sha256: sha }
  } catch (error) {
    return { status: 'unavailable', message: error instanceof Error ? error.message : String(error) }
  }
}

export type CandidatesResult = { status: 'ok'; files: { sha256: string; file: File }[] } | { status: 'unavailable'; message: string }

// The stored revisions of ONE plan reference (project + Identification), each with bytes that have exactly the hash of their key (a damaged record is left out). More than one is normal
// (a replaced file, two copies of a project): which one a reference means is said by the hash its IFC declares, never guessed from this list.
export async function recallPlanCandidates(projectId: string, identification: string): Promise<CandidatesResult> {
  if (!projectId || !isIdentification(identification)) return { status: 'ok', files: [] }
  try {
    const database = await open()
    const files: { sha256: string; file: File }[] = []
    try {
      const keys = (await done(database.transaction(STORE).objectStore(STORE).getAllKeys())) as unknown[]
      for (const key of keys.map(String)) {
        const classified = classifyKey(key)
        if (classified.kind !== 'plan-new' || classified.projectId !== projectId || classified.identification !== identification) continue
        const record = (await done(database.transaction(STORE).objectStore(STORE).get(key))) as Stored | undefined
        if (!record) continue
        const bytes = await copyBytes(record.copy)
        if ((await sha256(bytes)) === classified.sha256) files.push({ sha256: classified.sha256, file: new File([bytes as BlobPart], record.name, { type: record.type }) })
      }
    } finally {
      database.close()
    }
    return { status: 'ok', files }
  } catch (error) {
    return { status: 'unavailable', message: error instanceof Error ? error.message : String(error) }
  }
}

export type LegacyPlanResult =
  | { status: 'found'; file: File; sha256: string; fromHandle: boolean }
  | { status: 'absent' }
  | { status: 'unreadable'; message: string }
  | { status: 'unavailable'; message: string }

// READ ONLY. The record the product wrote before D-C1 under `<projectId>|<name>`, as bytes with their hash. It is a CANDIDATE: the key only says a name, and two plans with one name could
// have replaced each other, so it is never taken for the plan of a reference on its own; the person confirms it. Nothing is written, changed or deleted.
export async function recallLegacyPlan(projectId: string, name: string): Promise<LegacyPlanResult> {
  if (!projectId || classifyKey(`${projectId}|${name}`).kind !== 'plan-legacy') return { status: 'absent' }
  try {
    const database = await open()
    let record: Stored | undefined
    try {
      record = (await done(database.transaction(STORE).objectStore(STORE).get(keyOf(projectId, name)))) as Stored | undefined
    } finally {
      database.close()
    }
    if (!record) return { status: 'absent' }
    let bytes: Uint8Array
    try {
      bytes = await copyBytes(record.copy)
    } catch (error) {
      return { status: 'unreadable', message: error instanceof Error ? error.message : String(error) }
    }
    // A copy that is empty next to a handle may mean the copy is what is missing: not a file to offer
    if (bytes.length === 0 && record.handle) return { status: 'unreadable', message: 'the record has no copy of the file, only a link to it' }
    return { status: 'found', file: new File([bytes as BlobPart], record.name, { type: record.type }), sha256: await sha256(bytes), fromHandle: Boolean(record.handle) }
  } catch (error) {
    return { status: 'unavailable', message: error instanceof Error ? error.message : String(error) }
  }
}
