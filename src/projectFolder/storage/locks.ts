// P1-04a — Locks: the only source of exclusion the storage layer can offer, and its limit.
//
//  - `memoryLocks`: one JavaScript context (a tab). A chain of promises per key. A new provider has its own chains; the
//    context-wide one is `sharedMemoryLocks()`, which `bestLocks()` falls back to.
//  - `webLocks`: the Web Locks API (`navigator.locks`): every tab and worker of the same browser profile and origin.
//  - Neither reaches another browser, another computer, a sync client or another person. For those, writers can only
//    be detected afterwards (forks), never kept apart. That is why the adapter itself declares `exclusiveCreate: 'none'`.

import type { StorageAdapter } from './contract.ts'

export interface LockProvider {
  readonly kind: 'memory' | 'web-locks'
  // Runs `work` while holding the lock of `key`; the next caller of the same key waits for it to finish, even if it throws
  run: <T>(key: string, work: () => Promise<T>) => Promise<T>
}

export function memoryLocks(): LockProvider {
  const tails = new Map<string, Promise<unknown>>()
  return {
    kind: 'memory',
    run: <T>(key: string, work: () => Promise<T>): Promise<T> => {
      const previous = tails.get(key) ?? Promise.resolve()
      const result = previous.then(work, work)
      const tail = result.catch(() => undefined)
      tails.set(key, tail)
      // Do not keep every key forever
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key)
      })
      return result
    },
  }
}

interface LockManagerLike {
  request: <T>(name: string, callback: () => Promise<T>) => Promise<T>
}

export function webLocks(): LockProvider | null {
  const manager = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks
  if (!manager || typeof manager.request !== 'function') return null
  return { kind: 'web-locks', run: <T>(key: string, work: () => Promise<T>) => manager.request(`unifc:${key}`, work) }
}

// The one fallback of this JavaScript context. Every consumer that gets its locks from bestLocks() shares it, so two
// independent callers asking for the same key exclude each other. A provider made with memoryLocks() is independent on
// purpose (tests); never use it where two consumers must exclude one another.
let sharedFallback: LockProvider | null = null
export const sharedMemoryLocks = (): LockProvider => (sharedFallback ??= memoryLocks())

// Web Locks where the browser has them (exclusion across the tabs of the profile); otherwise the shared in-memory
// fallback (this tab only). Calling it twice never gives two independent fallbacks.
export const bestLocks = (): LockProvider => webLocks() ?? sharedMemoryLocks()

// create-if-absent inside the lock: exclusive among the holders of the same lock, and nowhere else
export const createIfAbsentLocked = (adapter: StorageAdapter, locks: LockProvider, key: string, path: string, bytes: Uint8Array) =>
  locks.run(key, () => adapter.createIfAbsent(path, bytes))
