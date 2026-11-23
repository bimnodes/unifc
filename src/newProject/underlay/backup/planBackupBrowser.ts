// D-C1 — the browser's side of the external backup: where the volumes are written and how they are read back.
//
//   folder (Chromium: File System Access): the person chooses a folder once; each volume is written there and READ BACK from the folder through the handle, so the check is on what the storage
//     really holds. A folder picker that is cancelled is a cancelled backup.
//   download (every other browser): the volumes are downloaded; a page cannot read a download, so nothing is verified yet. The person chooses the saved files again (`filesToVolumeFiles`) and the
//     same checks run on those. Until that is done the backup does NOT count.
//
// No other API is used and nothing is stored anywhere else.

import type { VolumeFile } from './planBackup.ts'
import type { KeyValueStorage } from './planGuarantee.ts'
import type { VolumeSink } from './planBackupFlow.ts'

interface WritableLike {
  write: (data: Uint8Array) => Promise<void>
  close: () => Promise<void>
}
interface FileHandleLike {
  createWritable: () => Promise<WritableLike>
  getFile: () => Promise<File>
}
interface DirectoryLike {
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileHandleLike>
}

export const canWriteFolder = (): boolean => typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'

const isAbort = (error: unknown): boolean => (error as { name?: string } | null)?.name === 'AbortError'

// The sink of a folder the person chose. `write` never replaces a file that is there: a name already taken is a failure the person sees.
export function folderSink(directory: DirectoryLike): VolumeSink {
  return {
    start: async () => 'ok',
    async write(_index, name, bytes) {
      try {
        let taken = true
        try {
          await directory.getFileHandle(name)
        } catch {
          taken = false
        }
        if (taken) return { failed: `${name} already exists in that folder: it was not replaced` }
        const handle = await directory.getFileHandle(name, { create: true })
        const writable = await handle.createWritable()
        await writable.write(bytes)
        await writable.close()
        return 'ok'
      } catch (error) {
        return isAbort(error) ? 'cancelled' : { failed: error instanceof Error ? error.message : String(error) }
      }
    },
    async readBack(_index, name) {
      const file = await (await directory.getFileHandle(name)).getFile()
      return new Uint8Array(await file.arrayBuffer())
    },
  }
}

// Asks for the folder (inside the person's click). null: cancelled.
export async function chooseFolderSink(): Promise<VolumeSink | null> {
  const picker = (globalThis as unknown as { showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<DirectoryLike> }).showDirectoryPicker
  if (!picker) return null
  try {
    return folderSink(await picker({ mode: 'readwrite' }))
  } catch (error) {
    if (isAbort(error)) return null
    throw error
  }
}

// Downloads each volume. It cannot read them back: the backup stays «written, not verified» until the files are chosen again.
export function downloadSink(): VolumeSink {
  return {
    start: async () => 'ok',
    async write(_index, name, bytes) {
      try {
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }))
        const link = document.createElement('a')
        link.href = url
        link.download = name
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 30_000)
        return 'ok'
      } catch (error) {
        return { failed: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}

// The files the person chose again: each is read only when it is checked, one at a time
export const filesToVolumeFiles = (files: ArrayLike<File>): VolumeFile[] => Array.from(files).map(file => ({ name: file.name, read: async () => new Uint8Array(await file.arrayBuffer()) }))

// The note of the guarantee lives in localStorage; with site data blocked even reading the property raises, so the access itself is guarded. null: there is nowhere to keep the note, and then there
// is no guarantee (the gate stays closed).
export function browserStorage(): KeyValueStorage | null {
  try {
    const storage = window.localStorage
    return { getItem: key => storage.getItem(key), setItem: (key, value) => storage.setItem(key, value), removeItem: key => storage.removeItem(key) }
  } catch {
    return null
  }
}
