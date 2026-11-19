// P1-03 — Project folder on the user's own disk (File System Access API: Chrome, Edge and other Chromium browsers).
//
// Rules, all of them tested in folderAccess.test.ts:
//  - The folder is chosen by the person in the browser's own dialog; nothing is written before that, and the
//    permission is asked for read AND write.
//  - UniFC only adds a `unifc/` folder inside it (plus a tiny `unifc.json`). Whatever was there stays untouched.
//  - Nothing is ever deleted: this module never calls removeEntry. The manifest unifc.json cannot be overwritten by a save.
//  - An existing file is replaced only when the caller says so after the person confirmed it, and a failed write
//    leaves the old content in place (the browser publishes the new content only on close()).
//  - Every failure comes back as a code, never as an exception: the screen has a message for each one.
// Firefox and Safari have no folder picker: `pickProjectFolder` answers `unsupported` and the app keeps working with
// the ordinary open / download of IFC files.

export type FolderErrorCode = 'unsupported' | 'cancelled' | 'denied' | 'name-taken' | 'foreign-manifest' | 'invalid-name' | 'protected' | 'exists' | 'declined' | 'write-failed' | 'no-project'

export interface FileHandle {
  kind: 'file'
  name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<{ write: (data: BlobPart) => Promise<void>; close: () => Promise<void>; abort?: () => Promise<void> }>
}

export interface DirHandle {
  kind: 'directory'
  name: string
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<DirHandle>
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileHandle>
  entries: () => AsyncIterable<[string, { kind: string }]>
  queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
}

interface PickerWindow {
  showDirectoryPicker?: (options: { id: string; mode: 'readwrite' }) => Promise<DirHandle>
}

export const PROJECT_FOLDER = 'unifc'
export const MANIFEST_FILE = 'unifc.json'
export const MANIFEST_FORMAT = 1
// Names inside `unifc/` that belong to the manifest and to the version store (P1-04a..e): the generic save never writes them. Lower case.
export const RESERVED_NAMES: readonly string[] = ['unifc.json', 'unifc.json.v1', 'head.a.json', 'head.b.json', 'blobs', 'commits', 'recovery', 'lost+found']

export const canPickFolder = (): boolean => typeof window !== 'undefined' && typeof (window as unknown as PickerWindow).showDirectoryPicker === 'function'

// DOMException names are the only contract the browsers give
const errorName = (error: unknown): string => (error instanceof Error ? error.name : '')
const isDenied = (error: unknown) => ['NotAllowedError', 'SecurityError'].includes(errorName(error))

export type PickResult = { ok: true; root: DirHandle } | { ok: false; code: 'unsupported' | 'cancelled' | 'denied' | 'write-failed' }

// Opens the folder dialog and makes sure the permission to write is granted
export async function pickProjectFolder(): Promise<PickResult> {
  if (!canPickFolder()) return { ok: false, code: 'unsupported' }

  let root: DirHandle
  try {
    root = await (window as unknown as PickerWindow).showDirectoryPicker!({ id: 'unifc-project', mode: 'readwrite' })
  } catch (error) {
    if (errorName(error) === 'AbortError') return { ok: false, code: 'cancelled' }
    return { ok: false, code: isDenied(error) ? 'denied' : 'write-failed' }
  }

  return (await ensureWritePermission(root)) ? { ok: true, root } : { ok: false, code: 'denied' }
}

export async function ensureWritePermission(folder: DirHandle): Promise<boolean> {
  try {
    if (!folder.queryPermission || !folder.requestPermission) return true
    if ((await folder.queryPermission({ mode: 'readwrite' })) === 'granted') return true
    return (await folder.requestPermission({ mode: 'readwrite' })) === 'granted'
  } catch {
    return false
  }
}

export interface PrepareReady {
  ok: true
  projectDir: DirHandle
  createdFolder: boolean
  createdManifest: boolean
  // What was already there and stays as it is: entries of the chosen folder and of an existing unifc/
  existingEntries: number
  existingProjectEntries: number
}

export type PrepareResult = PrepareReady | { ok: false; code: Exclude<FolderErrorCode, 'unsupported' | 'cancelled' | 'exists' | 'declined' | 'invalid-name' | 'protected' | 'no-project'> }

async function countEntries(folder: DirHandle): Promise<number> {
  let count = 0
  for await (const _entry of folder.entries()) count++
  return count
}

const manifestText = () => `${JSON.stringify({ app: 'UniFC', format: MANIFEST_FORMAT, createdAt: new Date().toISOString() }, null, 2)}\n`

function isOurManifest(text: string): boolean {
  try {
    const value = JSON.parse(text) as { app?: unknown; format?: unknown }
    // The version must be a whole number this UniFC knows: 1.5, 0, -1, "1" or a newer one are not ours to touch
    return value.app === 'UniFC' && typeof value.format === 'number' && Number.isInteger(value.format) && value.format >= 1 && value.format <= MANIFEST_FORMAT
  } catch {
    return false
  }
}

// Creates `unifc/` (and its unifc.json) inside the chosen folder. Safe to run again on a prepared folder.
export async function prepareProjectFolder(root: DirHandle): Promise<PrepareResult> {
  try {
    const existingEntries = await countEntries(root)

    let projectDir: DirHandle
    let createdFolder = false
    try {
      projectDir = await root.getDirectoryHandle(PROJECT_FOLDER)
    } catch (error) {
      if (errorName(error) === 'TypeMismatchError') return { ok: false, code: 'name-taken' } // a FILE called unifc
      if (errorName(error) !== 'NotFoundError') throw error
      projectDir = await root.getDirectoryHandle(PROJECT_FOLDER, { create: true })
      createdFolder = true
    }

    const existingProjectEntries = await countEntries(projectDir)
    let createdManifest = false

    let manifest: FileHandle | null = null
    try {
      manifest = await projectDir.getFileHandle(MANIFEST_FILE)
    } catch (error) {
      if (errorName(error) === 'TypeMismatchError') return { ok: false, code: 'foreign-manifest' }
      if (errorName(error) !== 'NotFoundError') throw error
    }

    // An empty unifc.json is what a write that was cut leaves behind: nothing to lose, so it is written again.
    // Anything else must be ours, or it is left alone and reported.
    const content = manifest ? await (await manifest.getFile()).text() : ''
    if (manifest && content.trim() !== '' && !isOurManifest(content)) return { ok: false, code: 'foreign-manifest' }

    if (content.trim() === '') {
      const handle = manifest ?? (await projectDir.getFileHandle(MANIFEST_FILE, { create: true }))
      const written = await writeWhole(handle, new TextEncoder().encode(manifestText()))
      if (!written) return { ok: false, code: 'write-failed' }
      createdManifest = true
    }

    return { ok: true, projectDir, createdFolder, createdManifest, existingEntries, existingProjectEntries }
  } catch (error) {
    return { ok: false, code: isDenied(error) ? 'denied' : 'write-failed' }
  }
}

// The new content becomes the file only when close() succeeds; on any failure the old content stays
async function writeWhole(handle: FileHandle, data: Uint8Array): Promise<boolean> {
  let writable: Awaited<ReturnType<FileHandle['createWritable']>> | undefined
  try {
    writable = await handle.createWritable()
    await writable.write(data as BlobPart)
    await writable.close()
    return true
  } catch {
    try {
      await writable?.abort?.()
    } catch {
      // nothing else to do: the browser drops an unclosed stream
    }
    return false
  }
}

export type SavePolicy = 'create-only' | 'replace'

export type SaveResult = { ok: true; replaced: boolean } | { ok: false; code: 'invalid-name' | 'protected' | 'exists' | 'declined' | 'denied' | 'write-failed' }

// A plain file name: no folders, no `..`, nothing the file system could read as a path
export const isPlainFileName = (name: string): boolean =>
  name.trim() !== '' && name === name.trim() && !/[\\/:*?"<>|]/.test(name) && ![...name].some(char => char.charCodeAt(0) < 32) && name !== '.' && name !== '..'

// Writes a file inside the project folder without ever deleting anything.
//  - 'create-only': an existing file is never touched (`exists`).
//  - 'replace': an existing file is replaced only if `confirmReplace` answers true (`declined` otherwise).
export async function saveInProjectFolder(
  folder: DirHandle,
  name: string,
  data: Uint8Array,
  policy: SavePolicy,
  confirmReplace?: (name: string) => Promise<boolean> | boolean
): Promise<SaveResult> {
  if (!isPlainFileName(name)) return { ok: false, code: 'invalid-name' }
  // The manifest and everything the version store keeps in this folder are written only by their own code: never through the generic save,
  // whatever the policy. Compared without case: Windows and macOS folders treat UNIFC.JSON and unifc.json as the same file.
  if (RESERVED_NAMES.includes(name.toLowerCase())) return { ok: false, code: 'protected' }

  try {
    let existing: FileHandle | null = null
    try {
      existing = await folder.getFileHandle(name)
    } catch (error) {
      if (errorName(error) === 'TypeMismatchError') return { ok: false, code: 'exists' } // a folder with that name
      if (errorName(error) !== 'NotFoundError') throw error
    }

    if (existing) {
      if (policy === 'create-only') return { ok: false, code: 'exists' }
      if (!confirmReplace || !(await confirmReplace(name))) return { ok: false, code: 'declined' }
    }

    const handle = existing ?? (await folder.getFileHandle(name, { create: true }))
    return (await writeWhole(handle, data)) ? { ok: true, replaced: existing !== null } : { ok: false, code: 'write-failed' }
  } catch (error) {
    return { ok: false, code: isDenied(error) ? 'denied' : 'write-failed' }
  }
}
