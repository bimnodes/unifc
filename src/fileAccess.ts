// Thin wrapper over the File System Access API (Chrome, Edge). Where it is missing (Firefox,
// Safari) callers fall back to <input type="file"> and a plain download.

export interface IfcFileHandle {
  name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<{ write: (data: BlobPart) => Promise<void>; close: () => Promise<void> }>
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

export async function writeToHandle(handle: IfcFileHandle, data: Uint8Array): Promise<void> {
  const writable = await handle.createWritable()
  await writable.write(data as BlobPart)
  await writable.close()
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
