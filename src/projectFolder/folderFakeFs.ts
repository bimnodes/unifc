// In-memory file system with the same contract as the browser's handles, and failures on demand. Only tests import it.

import type { DirHandle, FileHandle } from './folderAccess.ts'

export class DomError extends Error {
  constructor(name: string) {
    super(name)
    this.name = name
  }
}

export interface Faults {
  // Name of the file whose write fails at write() or at close()
  failWrite?: string
  failClose?: string
  // Every access to the folder is denied
  denyAccess?: boolean
}

export class FakeFile {
  content: Uint8Array<ArrayBufferLike>
  constructor(content: Uint8Array<ArrayBufferLike> = new Uint8Array()) {
    this.content = content
  }
}

export class FakeDir {
  readonly kind = 'directory' as const
  readonly children = new Map<string, FakeFile | FakeDir>()
  readonly aborted: string[] = []
  readonly name: string
  private readonly faults: Faults
  private permission: PermissionState
  private readonly onRequest: PermissionState

  constructor(name: string, faults: Faults = {}, permission: PermissionState = 'granted', onRequest: PermissionState = 'granted') {
    this.name = name
    this.faults = faults
    this.permission = permission
    this.onRequest = onRequest
  }

  private guard() {
    if (this.faults.denyAccess) throw new DomError('NotAllowedError')
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandle> {
    this.guard()
    const found = this.children.get(name)
    if (found instanceof FakeDir) return found as unknown as DirHandle
    if (found) throw new DomError('TypeMismatchError')
    if (!options?.create) throw new DomError('NotFoundError')
    const created = new FakeDir(name, this.faults)
    this.children.set(name, created)
    return created as unknown as DirHandle
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle> {
    this.guard()
    let found = this.children.get(name)
    if (found instanceof FakeDir) throw new DomError('TypeMismatchError')
    if (!found) {
      if (!options?.create) throw new DomError('NotFoundError')
      found = new FakeFile()
      this.children.set(name, found)
    }
    const file = found
    const faults = this.faults
    const aborted = this.aborted
    return {
      kind: 'file',
      name,
      getFile: async () => new File([file.content as BlobPart], name),
      createWritable: async () => {
        let pending: Uint8Array<ArrayBufferLike> = new Uint8Array()
        return {
          write: async (data: BlobPart) => {
            if (faults.failWrite === name) throw new DomError('QuotaExceededError')
            pending = data as Uint8Array
          },
          close: async () => {
            if (faults.failClose === name) throw new DomError('InvalidStateError')
            file.content = pending
          },
          abort: async () => void aborted.push(name),
        }
      },
    }
  }

  async *entries(): AsyncIterable<[string, { kind: string }]> {
    this.guard()
    for (const [name, child] of this.children) yield [name, { kind: child instanceof FakeDir ? 'directory' : 'file' }]
  }

  // The same folder is the same object; a folder that was copied is another one (what the browser's own comparison says)
  async isSameEntry(other: unknown): Promise<boolean> {
    return other === this
  }

  async queryPermission(): Promise<PermissionState> {
    return this.permission
  }

  async requestPermission(): Promise<PermissionState> {
    this.permission = this.onRequest
    return this.permission
  }

  put(name: string, text: string) {
    this.children.set(name, new FakeFile(new TextEncoder().encode(text)))
  }

  text(name: string): string {
    const file = this.children.get(name)
    return file instanceof FakeFile ? new TextDecoder().decode(file.content) : '<no file>'
  }
}

export const asDir = (dir: FakeDir) => dir as unknown as DirHandle
export const bytes = (text: string) => new TextEncoder().encode(text)

