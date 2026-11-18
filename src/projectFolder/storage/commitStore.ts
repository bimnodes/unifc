// P1-04c — Immutable commit objects over a storage adapter (contract v2), with the same non-destructive layout as the blob store:
//
//     commits/<generation, 10 digits>-<commit id>/<attempt>.json        <attempt> = 32 random hex characters
//
// A commit EXISTS when some attempt file under its directory verifies: it is the canonical JSON of a valid commit, its SHA-256 is the
// id in the directory name, and its generation is the one in the name. Verification, never the name, decides. A new attempt is a new
// file (`createIfAbsent`); an empty file left by a cut, a corrupt file, an oversized or foreign entry is ignored, reported and never
// overwritten, deleted or repaired. Names carry the generation and the id so that `list` finds every commit without reading any.
// 128 random bits make attempt-name collisions negligible; they do not make creation exclusive (see blobStore.ts).

import { fail, toHex, type StorageAdapter, type StorageErrorCode } from './contract.ts'
import { COMMIT_MAX_BYTES, COMMIT_ROOT, commitDirectory, encodeCommit, parseCommit, parseCommitDirectory, type CommitV1 } from './commitFormat.ts'

export type CommitIgnoredReason = 'empty' | 'oversized' | 'hash-mismatch' | 'wrong-generation' | 'invalid' | 'unreadable' | 'unexpected-entry'
export interface CommitIgnored {
  name: string
  reason: CommitIgnoredReason
  // For `invalid`: what is wrong with the commit
  problem?: string
}

export interface CommitKey {
  generation: number
  id: string
}

export type PutCommitResult =
  | { ok: true; key: CommitKey; status: 'stored' | 'exists'; attempt: string; recoveredAfterError: boolean; ignored: CommitIgnored[] }
  | { ok: false; code: StorageErrorCode | 'verify-failed'; outcome: 'not-stored' | 'unknown'; message?: string; ignored: CommitIgnored[] }

export type GetCommitResult =
  | { ok: true; commit: CommitV1; attempt: string; ignored: CommitIgnored[] }
  // missing: nothing under that name · corrupt: files are there and none verifies
  | { ok: false; code: 'not-found' | 'corrupt' | StorageErrorCode; ignored: CommitIgnored[] }

export type ListCommitsResult = { ok: true; commits: CommitKey[]; unexpected: string[] } | { ok: false; code: StorageErrorCode }

export interface CommitStoreOptions {
  newAttemptId?: () => string
}

export interface CommitStore {
  put: (commit: CommitV1) => Promise<PutCommitResult>
  get: (key: CommitKey) => Promise<GetCommitResult>
  // Every commit directory by its name, oldest generation first; reads no file
  list: () => Promise<ListCommitsResult>
}

const ATTEMPT = /^[0-9a-f]{32}\.json$/

function randomAttemptId(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return toHex(bytes)
}

interface Resolution {
  valid: { name: string; commit: CommitV1 } | null
  ignored: CommitIgnored[]
  unreadable: StorageErrorCode[]
  seen: number
  error?: { code: StorageErrorCode; message?: string }
}

export function createCommitStore(adapter: StorageAdapter, options: CommitStoreOptions = {}): CommitStore {
  if (adapter.capabilities.contractVersion < 2) throw new Error('the commit store needs storage contract v2 (bounded reads)')
  const newAttemptId = options.newAttemptId ?? randomAttemptId

  // Looks at the attempts of one commit in name order; stops at the first that verifies. Read-only, and bounded: a file is read only
  // when its physical size is plausible for a commit.
  async function resolve(key: CommitKey): Promise<Resolution> {
    const result: Resolution = { valid: null, ignored: [], unreadable: [], seen: 0 }
    const directory = commitDirectory(key.generation, key.id)
    const listed = await adapter.list(directory)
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
      const path = `${directory}/${entry.name}`
      const sized = await adapter.size(path)
      if (!sized.ok) {
        result.ignored.push({ name: entry.name, reason: 'unreadable' })
        result.unreadable.push(sized.code)
        continue
      }
      if (sized.value === 0) {
        result.ignored.push({ name: entry.name, reason: 'empty' })
        continue
      }
      if (sized.value > COMMIT_MAX_BYTES) {
        result.ignored.push({ name: entry.name, reason: 'oversized' })
        continue
      }
      const read = await adapter.read(path, { maxBytes: COMMIT_MAX_BYTES })
      if (!read.ok) {
        if (read.code === 'too-large') result.ignored.push({ name: entry.name, reason: 'oversized' })
        else {
          result.ignored.push({ name: entry.name, reason: 'unreadable' })
          result.unreadable.push(read.code)
        }
        continue
      }
      const parsed = await parseCommit(read.value)
      if (!parsed.ok) {
        result.ignored.push({ name: entry.name, reason: 'invalid', problem: parsed.problem })
        continue
      }
      if (parsed.id !== key.id) {
        result.ignored.push({ name: entry.name, reason: 'hash-mismatch' })
        continue
      }
      if (parsed.commit.generation !== key.generation) {
        result.ignored.push({ name: entry.name, reason: 'wrong-generation' })
        continue
      }
      result.valid = { name: entry.name, commit: parsed.commit }
      return result
    }
    return result
  }

  async function put(commit: CommitV1): Promise<PutCommitResult> {
    const encoded = await encodeCommit(commit)
    const key: CommitKey = { generation: commit.generation, id: encoded.id }
    const directory = commitDirectory(key.generation, key.id)

    const found = await resolve(key)
    if (found.error) return { ok: false, code: found.error.code, outcome: 'not-stored', message: found.error.message, ignored: found.ignored }
    if (found.valid) return { ok: true, key, status: 'exists', attempt: found.valid.name, recoveredAfterError: false, ignored: found.ignored }

    let attempt = ''
    let written: Awaited<ReturnType<StorageAdapter['createIfAbsent']>> = fail('io-error', 'no attempt could be created')
    for (let tries = 0; tries < 3; tries++) {
      attempt = `${newAttemptId()}.json`
      written = await adapter.createIfAbsent(`${directory}/${attempt}`, encoded.bytes)
      if (written.ok && !written.value.created) continue
      break
    }

    if (!written.ok || !written.value.created) {
      // A fault after close() leaves the commit published: check before saying anything
      const after = await resolve(key)
      if (after.valid) return { ok: true, key, status: 'stored', attempt: after.valid.name, recoveredAfterError: true, ignored: after.ignored }
      const unknown = after.error !== undefined || after.unreadable.length > 0
      return { ok: false, code: written.ok ? 'io-error' : written.code, outcome: unknown ? 'unknown' : 'not-stored', message: written.ok ? 'every attempt name was taken' : written.message, ignored: after.ignored }
    }

    // Verify what was written, through the adapter (the same bounded reads)
    const back = await resolve(key)
    if (back.valid) return { ok: true, key, status: 'stored', attempt: back.valid.name, recoveredAfterError: false, ignored: back.ignored }
    const unknown = back.error !== undefined || back.unreadable.length > 0
    return { ok: false, code: unknown ? (back.error?.code ?? back.unreadable[0]) : 'verify-failed', outcome: unknown ? 'unknown' : 'not-stored', message: 'the commit written does not read back as itself', ignored: back.ignored }
  }

  async function get(key: CommitKey): Promise<GetCommitResult> {
    const found = await resolve(key)
    if (found.valid) return { ok: true, commit: found.valid.commit, attempt: found.valid.name, ignored: found.ignored }
    if (found.error) return { ok: false, code: found.error.code, ignored: found.ignored }
    if (found.unreadable.length > 0) return { ok: false, code: found.unreadable[0], ignored: found.ignored }
    return { ok: false, code: found.seen === 0 ? 'not-found' : 'corrupt', ignored: found.ignored }
  }

  async function list(): Promise<ListCommitsResult> {
    const listed = await adapter.list(COMMIT_ROOT)
    if (!listed.ok) return listed.code === 'not-found' ? { ok: true, commits: [], unexpected: [] } : { ok: false, code: listed.code }

    const commits: CommitKey[] = []
    const unexpected: string[] = []
    for (const entry of listed.value) {
      const key = entry.kind === 'directory' ? parseCommitDirectory(entry.name) : null
      if (key) commits.push(key)
      else unexpected.push(entry.name)
    }
    return { ok: true, commits: commits.sort((a, b) => a.generation - b.generation || (a.id < b.id ? -1 : 1)), unexpected }
  }

  return { put, get, list }
}

