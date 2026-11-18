// P1-04a — The storage contract over a directory handle: a folder chosen by the person, or OPFS (same handles).
// Written only with what the File System Access API gives: it cannot create exclusively, cannot lock and cannot sync.

import type { DirHandle, FileHandle } from '../folderAccess.ts'
import { HONEST_CAPABILITIES, fail, ok, splitPath, type DirEntry, type StorageAdapter, type StorageErrorCode, type StorageResult } from './contract.ts'

const errorName = (error: unknown): string => (error instanceof Error ? error.name : '')

function classify(error: unknown): { code: StorageErrorCode; message: string } {
  const name = errorName(error)
  const message = error instanceof Error ? `${name}: ${error.message}` : String(error)
  if (name === 'NotFoundError') return { code: 'not-found', message }
  if (name === 'TypeMismatchError') return { code: 'type-mismatch', message }
  if (name === 'NotAllowedError' || name === 'SecurityError') return { code: 'denied', message }
  return { code: 'io-error', message }
}

const failure = <T>(error: unknown): StorageResult<T> => {
  const { code, message } = classify(error)
  return fail<T>(code, message)
}

export function createFsaAdapter(root: DirHandle): StorageAdapter {
  // Walks to a directory; with `create` it makes the missing ones. Never touches a file.
  async function directory(segments: string[], create: boolean): Promise<DirHandle> {
    let current = root
    for (const segment of segments) current = await current.getDirectoryHandle(segment, create ? { create: true } : undefined)
    return current
  }

  async function fileHandle(segments: string[]): Promise<FileHandle> {
    return (await directory(segments.slice(0, -1), false)).getFileHandle(segments.at(-1)!)
  }

  async function kindOf(segments: string[]): Promise<'file' | 'directory' | 'none'> {
    const parent = await directory(segments.slice(0, -1), false).catch((error: unknown) => {
      if (['NotFoundError', 'TypeMismatchError'].includes(errorName(error))) return null
      throw error
    })
    if (!parent) return 'none'
    const name = segments.at(-1)!
    try {
      await parent.getFileHandle(name)
      return 'file'
    } catch (error) {
      if (errorName(error) === 'NotFoundError') return 'none'
      if (errorName(error) !== 'TypeMismatchError') throw error
    }
    try {
      await parent.getDirectoryHandle(name)
      return 'directory'
    } catch (error) {
      if (errorName(error) === 'NotFoundError') return 'none'
      throw error
    }
  }

  // New content becomes the file only when close() succeeds; on any failure it is aborted and the old content stays
  async function writeFile(segments: string[], bytes: Uint8Array): Promise<StorageResult<void>> {
    let writable: Awaited<ReturnType<FileHandle['createWritable']>> | undefined
    try {
      const parent = await directory(segments.slice(0, -1), true)
      const handle = await parent.getFileHandle(segments.at(-1)!, { create: true })
      writable = await handle.createWritable()
      await writable.write(bytes as BlobPart)
      await writable.close()
      return ok(undefined)
    } catch (error) {
      try {
        await writable?.abort?.()
      } catch {
        // the browser drops a stream that was never closed
      }
      return failure(error)
    }
  }

  return {
    capabilities: HONEST_CAPABILITIES,

    async read(path, options) {
      const segments = splitPath(path)
      if (!segments) return fail('invalid-path', path)
      try {
        const file = await (await fileHandle(segments)).getFile()
        // getFile() only describes the file: the size is known before a single byte is loaded
        if (options?.maxBytes !== undefined && file.size > options.maxBytes) return fail('too-large', `${file.size} bytes is over the limit of ${options.maxBytes}`)
        return ok(new Uint8Array(await file.arrayBuffer()))
      } catch (error) {
        return failure(error)
      }
    },

    async size(path) {
      const segments = splitPath(path)
      if (!segments) return fail('invalid-path', path)
      try {
        return ok((await (await fileHandle(segments)).getFile()).size)
      } catch (error) {
        return failure(error)
      }
    },

    async exists(path) {
      const segments = splitPath(path)
      if (!segments) return fail('invalid-path', path)
      try {
        return ok(await kindOf(segments))
      } catch (error) {
        return failure(error)
      }
    },

    async list(path) {
      const segments = splitPath(path, { allowRoot: true })
      if (!segments) return fail('invalid-path', path)
      try {
        const entries: DirEntry[] = []
        for await (const [name, handle] of (await directory(segments, false)).entries()) {
          entries.push({ name, kind: handle.kind === 'directory' ? 'directory' : 'file' })
        }
        return ok(entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)))
      } catch (error) {
        return failure(error)
      }
    },

    async writeAtomic(path, bytes) {
      const segments = splitPath(path)
      if (!segments) return fail('invalid-path', path)
      return writeFile(segments, bytes)
    },

    async createIfAbsent(path, bytes) {
      const segments = splitPath(path)
      if (!segments) return fail('invalid-path', path)
      try {
        const kind = await kindOf(segments)
        if (kind === 'directory') return fail('type-mismatch', path)
        // The check and the creation are two steps: another writer can get in between (see contract.ts)
        if (kind === 'file') return ok({ created: false })
      } catch (error) {
        return failure(error)
      }
      const written = await writeFile(segments, bytes)
      return written.ok ? ok({ created: true }) : written
    },
  }
}
