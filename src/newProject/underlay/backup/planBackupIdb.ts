// D-C1 — the browser's `unifc-plans` database as a `RecordSource` / `RecordWriter` for the backup. It opens the very same database the product uses (version 1, object store `files`, the
// same schema) and does nothing else: it lists keys, reads rows, and writes with `add` (a key that exists is NEVER overwritten: `add` fails with ConstraintError and the row stays).
// It throws on a store that cannot be opened or read: the callers turn that into a visible, fail-closed answer.

import { sha256 } from '../../../projectFolder/storage/sha256.ts'
import { classifyKey } from '../planKeys.ts'
import type { RecordSource, RecordWriter, StoredLegacy } from './planBackup.ts'

const DATABASE = 'unifc-plans'
const STORE = 'files'

type Factory = IDBFactory | undefined

function open(factory: Factory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = factory ?? (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB
    if (!idb) return reject(new Error('IndexedDB is not available'))
    const request = idb.open(DATABASE, 1)
    // The schema the product creates: nothing else is ever created here
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

async function withDatabase<T>(factory: Factory, run: (database: IDBDatabase) => Promise<T>): Promise<T> {
  const database = await open(factory)
  try {
    return await run(database)
  } finally {
    database.close()
  }
}

async function shaOfCopy(copy: StoredLegacy['copy']): Promise<string | null> {
  if (copy === undefined || copy === null) return null
  const bytes = copy instanceof ArrayBuffer ? new Uint8Array(copy) : ArrayBuffer.isView(copy) ? new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength) : new Uint8Array(await (copy as Blob).arrayBuffer())
  return sha256(bytes)
}

export function createIdbSource(factory?: IDBFactory): RecordSource {
  return {
    async keys() {
      const keys = await withDatabase(factory, database => done(database.transaction(STORE).objectStore(STORE).getAllKeys()))
      return keys.map(String).filter(key => classifyKey(key).kind === 'plan-legacy').sort()
    },
    async read(key) {
      const row = await withDatabase(factory, database => done(database.transaction(STORE).objectStore(STORE).get(key)))
      return (row as StoredLegacy | undefined) ?? null
    },
  }
}

export function createIdbWriter(factory?: IDBFactory): RecordWriter {
  return {
    add(record) {
      return withDatabase(
        factory,
        database =>
          new Promise<'added' | 'exists'>((resolve, reject) => {
            const transaction = database.transaction(STORE, 'readwrite')
            let result: 'added' | 'exists' = 'added'
            transaction.oncomplete = () => resolve(result)
            transaction.onabort = () => (result === 'exists' ? resolve('exists') : reject(transaction.error))
            const request = transaction.objectStore(STORE).add({ key: record.key, name: record.name, copy: record.copy, type: record.type })
            request.onerror = event => {
              if ((request.error as { name?: string } | null)?.name === 'ConstraintError') {
                // The key is taken: it stays as it was
                result = 'exists'
                ;(event as Event | undefined)?.preventDefault?.()
              }
            }
          })
      )
    },
    async shaOf(key) {
      const row = (await withDatabase(factory, database => done(database.transaction(STORE).objectStore(STORE).get(key)))) as StoredLegacy | undefined
      return row ? shaOfCopy(row.copy) : null
    },
  }
}
