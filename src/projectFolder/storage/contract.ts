// P1-04a — Storage adapter contract. Version 2 (P1-04b): ADDITIVE over v1. `read` takes an optional `maxBytes` and `size` is new;
// nothing of what v1 promised changed, and an adapter that only knows v1 cannot be used by the blob store.
//
// What an adapter over a folder (File System Access API, OPFS, or the simulated file system of the tests) may promise,
// written down as honestly as the browsers allow (plan P1-04, §4.1). Nothing here is used by the product yet: the blob
// store, the commits and the HEAD pointer (P1-04b..c) are built on top of it.
//
//  - There is NO delete, move or rename in the contract. Whoever needs them later has to ask for a new contract version.
//  - `writeAtomic` is atomic PER FILE: the new content appears when close() succeeds; on any failure the old content
//    stays. A NEW file, however, exists (empty) from the moment it is opened until it is closed.
//  - `createIfAbsent` is "check, then create": it is NOT exclusive. Between the check and the creation another writer
//    (another tab without a lock, another browser, a sync client, another person) can create the same name, and the
//    later close() wins. Inside one JavaScript context or one browser profile, callers get exclusion by holding a lock
//    (`locks.ts`), not from the adapter.
//  - No operation is durable against a crash of the operating system (no fsync in browsers), and `list` is not a snapshot.

export const STORAGE_CONTRACT_VERSION = 2

export interface StorageCapabilities {
  contractVersion: typeof STORAGE_CONTRACT_VERSION
  // Per file only; never across files
  atomicWrite: 'per-file'
  // The adapter alone never guarantees exclusive creation; see the header and locks.ts
  exclusiveCreate: 'none'
  // No fsync of files or directories is reachable from a browser
  durability: 'none'
  listIsSnapshot: false
  crossFileAtomicity: false
  // The contract has no operation that removes, moves or renames
  hasDelete: false
  // The physical size of a file can be asked, and read() can refuse a file over a limit, before anything is loaded into memory
  boundedRead: true
}

// The only capabilities any adapter of this version may declare. A test checks that none claims more.
export const HONEST_CAPABILITIES: StorageCapabilities = {
  contractVersion: STORAGE_CONTRACT_VERSION,
  atomicWrite: 'per-file',
  exclusiveCreate: 'none',
  durability: 'none',
  listIsSnapshot: false,
  crossFileAtomicity: false,
  hasDelete: false,
  boundedRead: true,
}

export type StorageErrorCode =
  | 'invalid-path' // refused before touching anything
  | 'not-found'
  | 'type-mismatch' // a folder where a file was expected, or the other way round
  | 'denied' // permission missing or revoked
  | 'too-large' // read() was given a limit and the file is bigger; nothing was loaded
  | 'io-error' // disk full, read-only, folder gone, anything else

export type StorageResult<T> = { ok: true; value: T } | { ok: false; code: StorageErrorCode; message?: string }

export const ok = <T>(value: T): StorageResult<T> => ({ ok: true, value })
export const fail = <T = never>(code: StorageErrorCode, message?: string): StorageResult<T> => ({ ok: false, code, message })

export type EntryKind = 'file' | 'directory'
export interface DirEntry {
  name: string
  kind: EntryKind
}

export interface ReadOptions {
  // Refuse (`too-large`) a file whose physical size is over this many bytes, BEFORE loading it
  maxBytes?: number
}

export interface StorageAdapter {
  readonly capabilities: StorageCapabilities
  // Whole content of a file; with `maxBytes`, never more than that is loaded
  read: (path: string, options?: ReadOptions) => Promise<StorageResult<Uint8Array>>
  // Physical size in bytes of a file, without reading its content
  size: (path: string) => Promise<StorageResult<number>>
  // 'none' when nothing is there
  exists: (path: string) => Promise<StorageResult<EntryKind | 'none'>>
  // Direct children, sorted by name (code units). Not a snapshot.
  list: (directory: string) => Promise<StorageResult<DirEntry[]>>
  // Creates folders in between. Replaces an existing file (all or nothing). The caller is told ok only after close().
  writeAtomic: (path: string, bytes: Uint8Array) => Promise<StorageResult<void>>
  // `created: false` and nothing written if the file was there at the moment of the check. `created: true` does NOT prove
  // that nobody else created it meanwhile (see the header).
  createIfAbsent: (path: string, bytes: Uint8Array) => Promise<StorageResult<{ created: boolean }>>
}

// ---- Paths -------------------------------------------------------------------------------------------------------------
// Relative, with `/`, no empty parts, no `.` or `..`, nothing that Windows, macOS or Linux would read differently.

const FORBIDDEN = /[\\:*?"<>|]/
const MAX_SEGMENT = 200
const MAX_PATH = 1024

function validSegment(segment: string): boolean {
  if (segment === '' || segment === '.' || segment === '..') return false
  if (segment.length > MAX_SEGMENT || FORBIDDEN.test(segment)) return false
  if ([...segment].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return false
  // Windows drops trailing dots and spaces, and would then see another name
  return !/[. ]$/.test(segment) && segment === segment.normalize('NFC')
}

// The parts of a valid path, or null. The empty string is the root and is valid only where a directory is asked for.
export function splitPath(path: string, { allowRoot = false }: { allowRoot?: boolean } = {}): string[] | null {
  if (path === '') return allowRoot ? [] : null
  if (path.length > MAX_PATH) return null
  const segments = path.split('/')
  return segments.every(validSegment) ? segments : null
}

export const isValidPath = (path: string): boolean => splitPath(path) !== null

// ---- Bytes -------------------------------------------------------------------------------------------------------------

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export const toHex = (bytes: Uint8Array): string => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
