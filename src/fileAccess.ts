// Thin wrapper over the File System Access API (Chrome, Edge). Where it is missing (Firefox,
// Safari) callers fall back to <input type="file"> and a plain download.

export interface IfcWritable {
  write: (data: BlobPart) => Promise<void>
  close: () => Promise<void>
  // Discards what was written and not yet closed (the browser publishes the new content only on close())
  abort?: () => Promise<void>
}

export interface IfcFileHandle {
  name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<IfcWritable>
  // Tells whether two handles are the same file: the only identity the browser gives (a name is not one)
  isSameEntry?: (other: IfcFileHandle) => Promise<boolean>
}

// Where a physical write stopped (P1-04f-1b §4.2). `writerExisted`: a writer was created, so the destination may have been touched.
//  create: createWritable() failed, nothing was opened · write: write() failed, the writer was aborted when the browser allows it, nothing was closed
//  close: close() failed or was not confirmed: the content MAY have been published, nobody can tell from here
export class WriteStageError extends Error {
  readonly stage: 'create' | 'write' | 'close'
  readonly writerExisted: boolean
  readonly original: unknown
  constructor(stage: 'create' | 'write' | 'close', original: unknown) {
    super(`write failed at ${stage}: ${original instanceof Error ? original.message : String(original)}`)
    this.stage = stage
    this.writerExisted = stage !== 'create'
    this.original = original
  }
}

interface PickerWindow {
  showOpenFilePicker?: (options: unknown) => Promise<IfcFileHandle[]>
  showSaveFilePicker?: (options: unknown) => Promise<IfcFileHandle>
}

const IFC_TYPES = [{ description: 'IFC', accept: { 'application/x-step': ['.ifc'] } }]

const picker = () => window as unknown as PickerWindow

export const canUsePickers = () =>
  typeof picker().showOpenFilePicker === 'function' && typeof picker().showSaveFilePicker === 'function'

// The user closing a picker is not an error
function ignoreAbort(error: unknown): null {
  if (error instanceof DOMException && error.name === 'AbortError') return null
  throw error
}

export async function pickIfcFile(): Promise<{ file: File; handle: IfcFileHandle } | null> {
  try {
    const [handle] = await picker().showOpenFilePicker!({ types: IFC_TYPES })
    return { file: await handle.getFile(), handle }
  } catch (error) {
    return ignoreAbort(error)
  }
}

// "Save as" dialog, opened in the folder of startIn when given
export async function pickSaveTarget(suggestedName: string, startIn?: IfcFileHandle): Promise<IfcFileHandle | null> {
  try {
    return await picker().showSaveFilePicker!({
      suggestedName,
      types: IFC_TYPES,
      ...(startIn ? { startIn } : {})
    })
  } catch (error) {
    return ignoreAbort(error)
  }
}

// Writes the whole file. A close() that resolves is the browser's confirmation of success: nothing here reads the file back, and a confirmed close is not a
// promise about durability. Failures say WHERE they happened (WriteStageError). When write() fails the writer is aborted (best effort, when the browser has
// abort()) so that no half-written swap file is left open: that does not undo anything already published, and abort() is never called once close() started.
export async function writeToHandle(handle: IfcFileHandle, data: Uint8Array): Promise<void> {
  let writable: IfcWritable
  try {
    writable = await handle.createWritable()
  } catch (error) {
    throw new WriteStageError('create', error)
  }
  try {
    await writable.write(data as BlobPart)
  } catch (error) {
    try {
      await writable.abort?.()
    } catch {
      // nothing more can be done for a writer that cannot even abort
    }
    throw new WriteStageError('write', error)
  }
  try {
    await writable.close()
  } catch (error) {
    throw new WriteStageError('close', error)
  }
}

// Several files at once through the browser's own dialog, each with its handle (so it can be found again later)
export async function pickFiles(types: unknown, multiple = true): Promise<{ file: File; handle: IfcFileHandle }[] | null> {
  try {
    const handles = await picker().showOpenFilePicker!({ multiple, types })
    return await Promise.all(handles.map(async handle => ({ file: await handle.getFile(), handle })))
  } catch (error) {
    return ignoreAbort(error)
  }
}
