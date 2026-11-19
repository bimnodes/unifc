// P1-04e-1 — Where a browser remembers which folder it bound to which project: the `BindingStore`.
//
//   memory     the page's own memory: lives as long as the tab; what the tests use and what the product falls back to
//   indexeddb  IndexedDB (`unifc-folder-bindings`, version 1): survives reloads and restarts; stores the folder handle itself (a
//              FileSystemDirectoryHandle can be stored there in Chromium and Edge)
//   resilient  IndexedDB when it works, memory when it does not (private window, blocked, no quota, no IndexedDB at all): it says so
//              (`status()`), nothing throws, and nothing that is lost this way is ever content of a folder, only the memory of a binding
//
// A record is `{projectId, instanceId, handle, folderName, boundAt, active, lastSeen}`, keyed by `projectId` + `instanceId`. Several records may
// exist for a project and exactly one is active; putting an active record demotes the others of that project in the same step. Everything here
// is local to this browser; the handle and `folderName` never leave it. This module never touches a folder.

import { validProjectId } from '../storage/commitFormat.ts'
import { isIdentity, newIdentity } from './identity.ts'

// Whatever a folder handle offers that the binding code uses: its name and, where the browser has it, the comparison of two entries
export interface HandleLike {
  readonly name: string
  isSameEntry?(other: HandleLike): Promise<boolean>
}

export interface LastSeen {
  generation: number
  commitId: string
  clientId: string | null
}

export interface BindingRecord {
  projectId: string
  instanceId: string
  handle: HandleLike
  folderName: string
  boundAt: string
  // At most one record per project
  active: boolean
  // The last official version this browser saw or wrote in that folder; null until a save is verified. Never advanced ahead of a result.
  lastSeen: LastSeen | null
}

// unavailable: IndexedDB cannot be used at all · failed: this one operation failed · invalid: the record is not one
export type StoreErrorCode = 'unavailable' | 'failed' | 'invalid'
export type StoreResult<T> = { ok: true; value: T } | { ok: false; code: StoreErrorCode }

export interface BindingStore {
  readonly kind: 'memory' | 'indexeddb' | 'resilient'
  // Whether what is stored survives this tab
  readonly durable: boolean
  // This browser's writer identity: created once, then always the same
  getClientId: () => Promise<StoreResult<string>>
  put: (record: BindingRecord) => Promise<StoreResult<void>>
  get: (projectId: string, instanceId: string) => Promise<StoreResult<BindingRecord | null>>
  listByProject: (projectId: string) => Promise<StoreResult<BindingRecord[]>>
  remove: (projectId: string, instanceId: string) => Promise<StoreResult<void>>
  // Closes the connection to the database, when there is one (IndexedDB): what a test does before deleting it. Never throws.
  close?: () => Promise<void>
}

const validLastSeen = (value: unknown): value is LastSeen | null => {
  if (value === null) return true
  if (typeof value !== 'object') return false
  const seen = value as Record<string, unknown>
  return Number.isSafeInteger(seen.generation) && (seen.generation as number) >= 1 && typeof seen.commitId === 'string' && /^[0-9a-f]{64}$/.test(seen.commitId) && (seen.clientId === null || isIdentity(seen.clientId))
}

export function validRecord(value: unknown): value is BindingRecord {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  const handle = record.handle as { name?: unknown } | null
  return (
    validProjectId(record.projectId) &&
    isIdentity(record.instanceId) &&
    typeof handle === 'object' &&
    handle !== null &&
    typeof handle.name === 'string' &&
    typeof record.folderName === 'string' &&
    typeof record.boundAt === 'string' &&
    typeof record.active === 'boolean' &&
    validLastSeen(record.lastSeen)
  )
}

const keyOf = (projectId: string, instanceId: string) => `${projectId}:${instanceId}`
const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value })
const fail = (code: StoreErrorCode): { ok: false; code: StoreErrorCode } => ({ ok: false, code })

// ---- Memory ----------------------------------------------------------------------------------------------------------------------

export function createMemoryBindingStore(options: { newId?: () => string } = {}): BindingStore {
  const newId = options.newId ?? newIdentity
  const records = new Map<string, BindingRecord>()
  let clientId: string | null = null
  const copy = (record: BindingRecord): BindingRecord => ({ ...record, lastSeen: record.lastSeen ? { ...record.lastSeen } : null })

  return {
    kind: 'memory',
    durable: false,
    async getClientId() {
      clientId ??= newId()
      return ok(clientId)
    },
    async put(record) {
      if (!validRecord(record)) return fail('invalid')
      if (record.active) for (const [key, other] of records) if (other.projectId === record.projectId && other.instanceId !== record.instanceId && other.active) records.set(key, { ...other, active: false })
      records.set(keyOf(record.projectId, record.instanceId), copy(record))
      return ok(undefined)
    },
    async get(projectId, instanceId) {
      const found = records.get(keyOf(projectId, instanceId))
      return ok(found ? copy(found) : null)
    },
    async listByProject(projectId) {
      return ok([...records.values()].filter(record => record.projectId === projectId).map(copy))
    },
    async remove(projectId, instanceId) {
      records.delete(keyOf(projectId, instanceId))
      return ok(undefined)
    },
  }
}

// ---- IndexedDB -------------------------------------------------------------------------------------------------------------------

export const BINDING_DB_NAME = 'unifc-folder-bindings'
export const BINDING_DB_VERSION = 1

export interface IndexedDbOptions {
  factory?: IDBFactory | null
  name?: string
  newId?: () => string
}

const request = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
  })

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })

class Unavailable extends Error {}

export function createIndexedDbBindingStore(options: IndexedDbOptions = {}): BindingStore {
  const factory = options.factory === undefined ? (typeof indexedDB === 'undefined' ? null : indexedDB) : options.factory
  const name = options.name ?? BINDING_DB_NAME
  const newId = options.newId ?? newIdentity
  let opened: Promise<IDBDatabase> | null = null

  // Opening can fail for good reasons (private window, blocked storage): that is "unavailable", not a crash
  function open(): Promise<IDBDatabase> {
    if (!factory) return Promise.reject(new Unavailable('no IndexedDB'))
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const opening = factory.open(name, BINDING_DB_VERSION)
        opening.onupgradeneeded = () => {
          const db = opening.result
          const bindings = db.createObjectStore('bindings', { keyPath: 'key' })
          bindings.createIndex('projectId', 'projectId', { unique: false })
          db.createObjectStore('meta')
        }
        opening.onsuccess = () => resolve(opening.result)
        opening.onerror = () => reject(new Unavailable(String(opening.error)))
        opening.onblocked = () => reject(new Unavailable('IndexedDB is blocked'))
      } catch (error) {
        reject(new Unavailable(String(error)))
      }
    }).catch(error => {
      opened = null
      throw error
    })
    return opened
  }

  async function run<T>(work: (db: IDBDatabase) => Promise<T>): Promise<StoreResult<T>> {
    let db: IDBDatabase
    try {
      db = await open()
    } catch {
      return fail('unavailable')
    }
    try {
      return ok(await work(db))
    } catch (error) {
      return fail(error instanceof Unavailable ? 'unavailable' : 'failed')
    }
  }

  const toRecord = (stored: unknown): BindingRecord | null => {
    if (typeof stored !== 'object' || stored === null) return null
    const { key: _key, ...record } = stored as Record<string, unknown>
    return validRecord(record) ? record : null
  }

  return {
    kind: 'indexeddb',
    durable: true,
    getClientId: () =>
      run(async db => {
        // Read and write in ONE transaction: two tabs starting together cannot create two different identities
        const tx = db.transaction('meta', 'readwrite')
        const meta = tx.objectStore('meta')
        const existing = await request(meta.get('clientId'))
        let id: string
        if (isIdentity(existing)) id = existing
        else {
          id = newId()
          meta.put(id, 'clientId')
        }
        await finished(tx)
        return id
      }),
    async put(record) {
      if (!validRecord(record)) return fail('invalid')
      return run(async db => {
        const tx = db.transaction('bindings', 'readwrite')
        const store = tx.objectStore('bindings')
        if (record.active) {
          // One active record per project: demote the others in the same transaction
          const others = (await request(store.index('projectId').getAll(record.projectId))) as Record<string, unknown>[]
          for (const other of others) if (other.instanceId !== record.instanceId && other.active === true) store.put({ ...other, active: false })
        }
        store.put({ ...record, key: keyOf(record.projectId, record.instanceId) })
        await finished(tx)
      })
    },
    get: (projectId, instanceId) =>
      run(async db => {
        const tx = db.transaction('bindings', 'readonly')
        const stored = await request(tx.objectStore('bindings').get(keyOf(projectId, instanceId)))
        await finished(tx)
        return toRecord(stored)
      }),
    listByProject: projectId =>
      run(async db => {
        const tx = db.transaction('bindings', 'readonly')
        const stored = (await request(tx.objectStore('bindings').index('projectId').getAll(projectId))) as unknown[]
        await finished(tx)
        // A damaged record is not a record: it is left out, never repaired or thrown
        return stored.map(toRecord).filter((record): record is BindingRecord => record !== null)
      }),
    remove: (projectId, instanceId) =>
      run(async db => {
        const tx = db.transaction('bindings', 'readwrite')
        tx.objectStore('bindings').delete(keyOf(projectId, instanceId))
        await finished(tx)
      }),
    async close() {
      const pending = opened
      opened = null
      if (!pending) return
      try {
        ;(await pending).close()
      } catch {
        // it never opened: nothing to close
      }
    },
  }
}

// ---- IndexedDB when it works, memory when it does not -------------------------------------------------------------------------------------

export interface ResilientStatus {
  kind: 'indexeddb' | 'memory'
  // Whether what is stored survives this tab right now
  durable: boolean
  // IndexedDB could not be used and the memory fallback took over
  degraded: boolean
  reason: 'no-indexeddb' | 'unavailable' | null
}

export interface ResilientBindingStore extends BindingStore {
  readonly kind: 'resilient'
  status: () => ResilientStatus
}

export function createResilientBindingStore(options: IndexedDbOptions = {}): ResilientBindingStore {
  const primary = createIndexedDbBindingStore(options)
  const fallback = createMemoryBindingStore({ newId: options.newId })
  const hasIndexedDb = (options.factory === undefined ? typeof indexedDB !== 'undefined' : options.factory !== null) as boolean
  let reason: ResilientStatus['reason'] = hasIndexedDb ? null : 'no-indexeddb'

  const degraded = () => reason !== null
  // Runs on IndexedDB; the first time it is unavailable, and from then on, everything goes to memory
  async function through<T>(op: (store: BindingStore) => Promise<StoreResult<T>>): Promise<StoreResult<T>> {
    if (degraded()) return op(fallback)
    const result = await op(primary)
    if (!result.ok && result.code === 'unavailable') {
      reason = 'unavailable'
      return op(fallback)
    }
    return result
  }

  return {
    kind: 'resilient',
    get durable() {
      return !degraded()
    },
    status: () => ({ kind: degraded() ? 'memory' : 'indexeddb', durable: !degraded(), degraded: degraded(), reason }),
    getClientId: () => through(store => store.getClientId()),
    put: record => through(store => store.put(record)),
    get: (projectId, instanceId) => through(store => store.get(projectId, instanceId)),
    listByProject: projectId => through(store => store.listByProject(projectId)),
    remove: (projectId, instanceId) => through(store => store.remove(projectId, instanceId)),
    close: () => primary.close?.() ?? Promise.resolve(),
  }
}
