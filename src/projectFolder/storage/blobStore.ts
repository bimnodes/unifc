// P1-04b — Immutable blob store, addressed by SHA-256, over a storage adapter (contract v2).
//
// ARCHITECTURE NOTE (a conflict with plan P1-04 §4, solved here). The plan put a blob at `blobs/<aa>/<sha256>.bin`.
// With the contract of P1-04a that path is both the "work in progress" marker and the finished object: a NEW file exists, empty,
// from open() until close(), so a cut leaves an empty file at the final path, and the retry could only go on by writing over it.
// Overwriting at the final path is repair, and without rename or exclusive create it cannot be told apart from damaging someone
// else's bytes. So the layout is:
//
//     blobs/<aa>/<sha256>/<attempt>.bin        <attempt> = 32 random hex characters (128 bits), one file per attempt
//
// - A blob EXISTS when some attempt file under its hash verifies (length and SHA-256). Verification, never the name, decides.
// - Every attempt writes a NEW, uniquely named file (`createIfAbsent`). Nothing is ever overwritten, deleted, moved or repaired:
//   an empty file left by a cut, a corrupt file, an oversized one or any odd entry is IGNORED (and reported), and the retry writes
//   another attempt.
// - Two writers racing on the same content write two attempts that both verify. No overwrite is possible, unlike a race on one name.
// - 128 random bits make a name collision negligible. They do NOT make creation exclusive: `createIfAbsent` is "check, then create",
//   so two browsers or computers that drew the same name (or any writer that ignores the names) could still overwrite each other.
//   The design does not depend on exclusivity; it depends on verification.
// - The price: files that never verify (usually empty) accumulate until a later, explicit clean-up (out of scope; P1-04d reports them).
//
// MEMORY. The limit (`maxBytes`, 50 MiB by default) bounds every read, not only `put`: no attempt file is ever loaded without its
// physical size being known first (`adapter.size`, then `read(path, { maxBytes })`). A file whose physical size is over the limit is
// reported as `oversized` and never loaded; a file whose size differs from the reference is rejected without reading its content;
// only a file of exactly the referenced size is read and hashed. A REFERENCE bigger than the limit is `too-large`, a different thing
// from an attempt that is physically too big.
//
// The store keeps no state: everything it knows is in the folder. It has no commit, no HEAD and no recovery; those are P1-04c and d.

import { fail, toHex, type StorageAdapter, type StorageErrorCode } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { sha256 } from './sha256.ts'

export const BLOB_ROOT = 'blobs'

// Provisional limit of one blob (the whole content is in memory, twice, while it is written and verified). Fixed from the
// measurements of the benchmark (02-DOCS/wiki/sdd/evidence/p1-04b-almacen-blobs/); bigger files stay on the current save.
export const DEFAULT_MAX_BLOB_BYTES = 50 * 1024 * 1024

export interface BlobRef {
  // Lower-case hexadecimal SHA-256 of the content
  hash: string
  // Length in bytes
  size: number
}

// empty / size-mismatch: judged by the physical size alone, without reading · oversized: physically over the limit, never loaded
// hash-mismatch: right size, wrong bytes · unreadable: the size or the content could not be read · unexpected-entry: not an attempt
export type IgnoredReason = 'empty' | 'size-mismatch' | 'oversized' | 'hash-mismatch' | 'unreadable' | 'unexpected-entry'
export interface Ignored {
  name: string
  reason: IgnoredReason
}

// too-large: the REFERENCE (or the content to store) is over the limit. An attempt file that is physically too big is `oversized`.
export type BlobErrorCode = StorageErrorCode | 'invalid-input' | 'corrupt' | 'verify-failed'

// 'not-stored': nothing valid is there. 'unknown': the write may have been published and it could not be checked.
export type Outcome = 'not-stored' | 'unknown'

export type PutResult =
  | {
      ok: true
      ref: BlobRef
      // stored: this call wrote it · exists: a verified blob was already there
      status: 'stored' | 'exists'
      attempt: string
      // true when the write reported an error and the blob was found, verified, afterwards
      recoveredAfterError: boolean
      ignored: Ignored[]
    }
  | { ok: false; code: BlobErrorCode; outcome: Outcome; message?: string; attempt?: string; ignored: Ignored[] }

export type GetResult =
  | { ok: true; bytes: Uint8Array; attempt: string; ignored: Ignored[] }
  | { ok: false; code: BlobErrorCode; message?: string; ignored: Ignored[] }

export interface BlobStoreOptions {
  locks?: LockProvider
  // Prefix of the lock keys; use one per project
  lockKey?: string
  maxBytes?: number
  // Injectable for deterministic tests. Must give 32 lower-case hexadecimal characters.
  newAttemptId?: () => string
}

export interface AttemptReport {
  name: string
  status: 'valid' | IgnoredReason
  // Physical size in bytes, or -1 when it is not known
  size: number
}

export interface BlobStore {
  readonly maxBytes: number
  put: (bytes: Uint8Array) => Promise<PutResult>
  get: (ref: BlobRef) => Promise<GetResult>
  // A verified copy exists
  has: (ref: BlobRef) => Promise<{ ok: true; value: boolean } | { ok: false; code: BlobErrorCode }>
  // Read-only report of what is stored under a hash, attempt by attempt (never writes, never loads an oversized file)
  inspect: (ref: BlobRef) => Promise<{ ok: true; attempts: AttemptReport[] } | { ok: false; code: BlobErrorCode }>
}

const HASH = /^[0-9a-f]{64}$/
const ATTEMPT = /^[0-9a-f]{32}\.bin$/

export const isBlobHash = (value: unknown): value is string => typeof value === 'string' && HASH.test(value)
export const blobDirectory = (hash: string): string => `${BLOB_ROOT}/${hash.slice(0, 2)}/${hash}`

function randomAttemptId(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return toHex(bytes)
}

const validRef = (ref: BlobRef): boolean => typeof ref === 'object' && ref !== null && isBlobHash(ref.hash) && Number.isSafeInteger(ref.size) && ref.size >= 0

interface Examined {
  // null when the attempt is exactly the blob; otherwise why not
  reason: IgnoredReason | null
  // Physical size, -1 when unknown
  size: number
  bytes?: Uint8Array
  // The size or the content could not be read at all
  readError?: StorageErrorCode
}

interface Resolution {
  valid: { name: string; bytes: Uint8Array } | null
  ignored: Ignored[]
  unreadable: { name: string; code: StorageErrorCode }[]
  // Count of attempt candidates seen (valid or not)
  seen: number
  error?: { code: StorageErrorCode; message?: string }
}

export function createBlobStore(adapter: StorageAdapter, options: BlobStoreOptions = {}): BlobStore {
  if (adapter.capabilities.contractVersion < 2) throw new Error('the blob store needs storage contract v2 (bounded reads)')

  const locks = options.locks ?? bestLocks()
  const lockKey = options.lockKey ?? 'blobstore'
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BLOB_BYTES
  const newAttemptId = options.newAttemptId ?? randomAttemptId

  // Judges one attempt file without ever loading more than the limit, and without loading at all unless its physical size is
  // exactly the referenced size. Read-only.
  async function examine(path: string, ref: BlobRef): Promise<Examined> {
    const sized = await adapter.size(path)
    if (!sized.ok) return { reason: 'unreadable', size: -1, readError: sized.code }
    const size = sized.value
    if (size > maxBytes) return { reason: 'oversized', size }
    if (size === 0 && ref.size > 0) return { reason: 'empty', size }
    if (size !== ref.size) return { reason: 'size-mismatch', size }

    // The same limit again on the read itself: the file may have grown since size() answered
    const read = await adapter.read(path, { maxBytes })
    if (!read.ok) return read.code === 'too-large' ? { reason: 'oversized', size } : { reason: 'unreadable', size, readError: read.code }
    return { reason: await judge(read.value, ref), size: read.value.length, bytes: read.value }
  }

  // Looks at every attempt of a blob in name order and stops at the first that verifies. Read-only.
  async function resolve(ref: BlobRef): Promise<Resolution> {
    const result: Resolution = { valid: null, ignored: [], unreadable: [], seen: 0 }
    const listed = await adapter.list(blobDirectory(ref.hash))
    if (!listed.ok) {
      if (listed.code !== 'not-found') result.error = { code: listed.code, message: listed.message }
      return result
    }

    for (const entry of listed.value) {
      if (entry.kind !== 'file' || !ATTEMPT.test(entry.name)) {
        result.ignored.push({ name: entry.name, reason: 'unexpected-entry' })
        continue
      }
      result.seen++
      const examined = await examine(`${blobDirectory(ref.hash)}/${entry.name}`, ref)
      if (examined.reason === null && examined.bytes) {
        result.valid = { name: entry.name, bytes: examined.bytes }
        return result
      }
      result.ignored.push({ name: entry.name, reason: examined.reason ?? 'unreadable' })
      if (examined.readError) result.unreadable.push({ name: entry.name, code: examined.readError })
    }
    return result
  }

  async function put(bytes: Uint8Array): Promise<PutResult> {
    if (!(bytes instanceof Uint8Array)) return { ok: false, code: 'invalid-input', outcome: 'not-stored', message: 'bytes must be a Uint8Array', ignored: [] }
    if (bytes.length > maxBytes) return { ok: false, code: 'too-large', outcome: 'not-stored', message: `${bytes.length} bytes is over the limit of ${maxBytes}`, ignored: [] }

    const ref: BlobRef = { hash: await sha256(bytes), size: bytes.length }

    return locks.run(`${lockKey}:${ref.hash}`, async (): Promise<PutResult> => {
      const found = await resolve(ref)
      if (found.error) return { ok: false, code: found.error.code, outcome: 'not-stored', message: found.error.message, ignored: found.ignored }
      if (found.valid) return { ok: true, ref, status: 'exists', attempt: found.valid.name, recoveredAfterError: false, ignored: found.ignored }

      // Nothing valid: a NEW attempt file. An existing file (empty, corrupt, oversized, or anything else) is never touched.
      let attempt = ''
      let written: Awaited<ReturnType<StorageAdapter['createIfAbsent']>> = fail('io-error', 'no attempt could be created')
      for (let tries = 0; tries < 3; tries++) {
        attempt = `${newAttemptId()}.bin`
        written = await adapter.createIfAbsent(`${blobDirectory(ref.hash)}/${attempt}`, bytes)
        // Someone else already has this name: take another, never write over it
        if (written.ok && !written.value.created) continue
        break
      }

      if (!written.ok || !written.value.created) {
        // The write reported a failure, but a cut or a fault after close() leaves the data published. Check before saying anything.
        const after = await resolve(ref)
        if (after.valid) return { ok: true, ref, status: 'stored', attempt: after.valid.name, recoveredAfterError: true, ignored: after.ignored }
        const unknown = after.error !== undefined || after.unreadable.length > 0
        const code = written.ok ? 'io-error' : written.code
        return { ok: false, code, outcome: unknown ? 'unknown' : 'not-stored', message: written.ok ? 'every attempt name was taken' : written.message, attempt, ignored: after.ignored }
      }

      // Verify what was written, by reading it back through the adapter (bounded like every other read)
      const checked = await examine(`${blobDirectory(ref.hash)}/${attempt}`, ref)
      if (checked.readError) return { ok: false, code: checked.readError, outcome: 'unknown', attempt, ignored: found.ignored }
      if (checked.reason !== null) return { ok: false, code: 'verify-failed', outcome: 'not-stored', message: `the file written reads back as ${checked.reason}`, attempt, ignored: found.ignored }

      return { ok: true, ref, status: 'stored', attempt, recoveredAfterError: false, ignored: found.ignored }
    })
  }

  const tooLarge = (ref: BlobRef): boolean => ref.size > maxBytes

  async function get(ref: BlobRef): Promise<GetResult> {
    if (!validRef(ref)) return { ok: false, code: 'invalid-input', message: 'a reference needs a SHA-256 hash and a size', ignored: [] }
    // The reference itself is over the limit: nothing is looked at, nothing is loaded
    if (tooLarge(ref)) return { ok: false, code: 'too-large', message: `the reference says ${ref.size} bytes, over the limit of ${maxBytes}`, ignored: [] }
    const found = await resolve(ref)
    if (found.valid) return { ok: true, bytes: found.valid.bytes, attempt: found.valid.name, ignored: found.ignored }
    if (found.error) return { ok: false, code: found.error.code, message: found.error.message, ignored: found.ignored }
    // Something could not be read: it is not proven corrupt, and the reason is the read error
    if (found.unreadable.length > 0) return { ok: false, code: found.unreadable[0].code, message: `${found.unreadable[0].name} could not be read`, ignored: found.ignored }
    // Files are there and none verifies: corrupt, left exactly as found
    return { ok: false, code: found.seen === 0 ? 'not-found' : 'corrupt', ignored: found.ignored }
  }

  return {
    maxBytes,
    put,
    get,

    async has(ref) {
      if (!validRef(ref)) return { ok: false, code: 'invalid-input' }
      if (tooLarge(ref)) return { ok: false, code: 'too-large' }
      const found = await resolve(ref)
      if (found.valid) return { ok: true, value: true }
      if (found.error) return { ok: false, code: found.error.code }
      return found.unreadable.length > 0 ? { ok: false, code: found.unreadable[0].code } : { ok: true, value: false }
    },

    async inspect(ref) {
      if (!validRef(ref)) return { ok: false, code: 'invalid-input' }
      if (tooLarge(ref)) return { ok: false, code: 'too-large' }
      const listed = await adapter.list(blobDirectory(ref.hash))
      if (!listed.ok) return listed.code === 'not-found' ? { ok: true, attempts: [] } : { ok: false, code: listed.code }

      const attempts: AttemptReport[] = []
      for (const entry of listed.value) {
        if (entry.kind !== 'file' || !ATTEMPT.test(entry.name)) {
          attempts.push({ name: entry.name, status: 'unexpected-entry', size: -1 })
          continue
        }
        const examined = await examine(`${blobDirectory(ref.hash)}/${entry.name}`, ref)
        attempts.push({ name: entry.name, status: examined.reason ?? 'valid', size: examined.size })
      }
      return { ok: true, attempts }
    },
  }
}

// null when the bytes are exactly what the reference says; otherwise why not
async function judge(bytes: Uint8Array, ref: BlobRef): Promise<IgnoredReason | null> {
  if (bytes.length === 0 && ref.size > 0) return 'empty'
  if (bytes.length !== ref.size) return 'size-mismatch'
  return (await sha256(bytes)) === ref.hash ? null : 'hash-mismatch'
}
