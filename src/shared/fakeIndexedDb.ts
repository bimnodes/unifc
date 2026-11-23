// A small in-memory IndexedDB for the tests (Node has none): only what the binding store uses. Requests and transactions complete in later
// tasks, like the real thing, so the code under test meets the same ordering; values are kept by reference (a handle is not data to copy).
// Faults on demand: opening fails, opening is blocked, one kind of operation fails. Only tests and the Node conformance import it.

export interface FakeIdbFaults {
  failOpen?: boolean
  blockOpen?: boolean
  // 'get' | 'put' | 'add' | 'delete' | 'getAll' | 'getAllKeys': that operation fails
  failOp?: string
  // `add` fails like a full disk: QuotaExceededError (D-C1)
  quotaOnAdd?: boolean
}

class FakeRequest<T> {
  result!: T
  error: unknown = null
  onsuccess: (() => void) | null = null
  onerror: (() => void) | null = null
  onupgradeneeded: (() => void) | null = null
  onblocked: (() => void) | null = null
}

class FakeStore {
  readonly rows = new Map<string, Record<string, unknown> | unknown>()
  readonly indexes = new Map<string, string>()
  readonly keyPath: string | null
  constructor(keyPath: string | null) {
    this.keyPath = keyPath
  }
  createIndex(name: string, keyPath: string) {
    this.indexes.set(name, keyPath)
  }
}

class FakeTransaction {
  oncomplete: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  error: unknown = null
  private pending = 0
  private done = false
  private readonly stores: Map<string, FakeStore>
  private readonly faults: FakeIdbFaults
  // A read-write transaction does not start until the previous one is over (what a real database does): `ready` says when
  private readonly ready: Promise<void>
  private readonly release: () => void
  constructor(stores: Map<string, FakeStore>, faults: FakeIdbFaults, ready: Promise<void>, release: () => void) {
    this.stores = stores
    this.faults = faults
    this.ready = ready
    this.release = release
  }

  objectStore(name: string) {
    const store = this.stores.get(name)
    if (!store) throw new Error(`no store ${name}`)
    const schedule = <T>(op: string, work: () => T): FakeRequest<T> => {
      const req = new FakeRequest<T>()
      this.pending++
      void this.ready.then(() => setTimeout(() => {
        try {
          if (this.faults.failOp === op) throw new Error(`fake ${op} failure`)
          req.result = work()
          req.onsuccess?.()
        } catch (error) {
          req.error = error
          this.error = error
          req.onerror?.()
          this.onerror?.()
        } finally {
          this.pending--
          this.maybeComplete()
        }
      }, 0))
      return req
    }
    const copy = (value: unknown) => (typeof value === 'object' && value !== null ? { ...(value as Record<string, unknown>) } : value)
    return {
      get: (key: string) => schedule('get', () => copy(store.rows.get(key))),
      put: (value: unknown, key?: string) =>
        schedule('put', () => {
          const k = store.keyPath ? String((value as Record<string, unknown>)[store.keyPath]) : String(key)
          store.rows.set(k, copy(value))
          return k
        }),
      // `add` never replaces: a key that exists fails with ConstraintError, like the real thing (D-C1)
      add: (value: unknown, key?: string) =>
        schedule('add', () => {
          const k = store.keyPath ? String((value as Record<string, unknown>)[store.keyPath]) : String(key)
          if (this.faults.quotaOnAdd) throw new DOMException('no space left', 'QuotaExceededError')
          if (store.rows.has(k)) throw new DOMException('the key already exists', 'ConstraintError')
          store.rows.set(k, copy(value))
          return k
        }),
      getAllKeys: () => schedule('getAllKeys', () => [...store.rows.keys()]),
      delete: (key: string) => schedule('delete', () => void store.rows.delete(key)),
      getAll: () => schedule('getAll', () => [...store.rows.values()].map(copy)),
      index: (name: string) => ({
        getAll: (query: unknown) =>
          schedule('getAll', () => {
            const path = store.indexes.get(name) as string
            return [...store.rows.values()].filter(row => (row as Record<string, unknown>)[path] === query).map(copy)
          }),
      }),
    }
  }

  private maybeComplete() {
    if (this.pending > 0 || this.done) return
    setTimeout(() => {
      if (this.pending === 0 && !this.done) {
        this.done = true
        this.release()
        this.oncomplete?.()
      }
    }, 0)
  }
}

class FakeDatabase {
  readonly stores = new Map<string, FakeStore>()
  private readonly faults: FakeIdbFaults
  constructor(faults: FakeIdbFaults) {
    this.faults = faults
  }
  createObjectStore(name: string, options?: { keyPath?: string }) {
    const store = new FakeStore(options?.keyPath ?? null)
    this.stores.set(name, store)
    return store
  }
  // The end of the last read-write transaction
  private tail: Promise<void> = Promise.resolve()
  transaction(_names: string | string[], mode?: string) {
    if (mode !== 'readwrite') return new FakeTransaction(this.stores, this.faults, Promise.resolve(), () => {})
    const previous = this.tail
    let release: () => void = () => {}
    this.tail = new Promise<void>(resolve => (release = resolve))
    return new FakeTransaction(this.stores, this.faults, previous, release)
  }
  close() {}
}

export function createFakeIndexedDb(faults: FakeIdbFaults = {}): IDBFactory {
  const databases = new Map<string, FakeDatabase>()
  const factory = {
    open(name: string) {
      const req = new FakeRequest<FakeDatabase>()
      setTimeout(() => {
        if (faults.blockOpen) return void req.onblocked?.()
        if (faults.failOpen) {
          req.error = new Error('fake open failure')
          return void req.onerror?.()
        }
        let db = databases.get(name)
        if (!db) {
          db = new FakeDatabase(faults)
          databases.set(name, db)
          req.result = db
          req.onupgradeneeded?.()
        }
        req.result = db
        req.onsuccess?.()
      }, 0)
      return req
    },
  }
  return factory as unknown as IDBFactory
}
