// P1-04d-1 — The read-only view of a storage adapter (contract v2), used by `recover`.
//
// `ReadOnlyStorage` is the part of the v2 contract that cannot change a folder. `readOnly(adapter)` builds a NEW frozen object with
// exactly those five members: it is not a proxy and it does not inherit anything, so `writeAtomic` and `createIfAbsent` do not exist on
// it, neither in the types nor at run time. Whoever holds a `ReadOnlyStorage` cannot write, even by mistake.

import type { StorageAdapter } from './contract.ts'

export type ReadOnlyStorage = Pick<StorageAdapter, 'capabilities' | 'read' | 'size' | 'exists' | 'list'>

export const READ_ONLY_MEMBERS = ['capabilities', 'read', 'size', 'exists', 'list'] as const

export function readOnly(adapter: ReadOnlyStorage): ReadOnlyStorage {
  return Object.freeze({
    capabilities: adapter.capabilities,
    read: (path, options) => adapter.read(path, options),
    size: path => adapter.size(path),
    exists: path => adapter.exists(path),
    list: directory => adapter.list(directory),
  })
}
