// The files the journey linked or attached to a project (PDF, DXF, DWG, the linked IFC...), read from the
// document references it wrote: they are marked in the description ("unifc:linked-model", "unifc:attachment...").
// They are objects of the project, so Objects lists them by type, and Documentation leaves them out.

import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'

const LINKED_MODEL = 'unifc:linked-model'
const MARKED = 'unifc:'

export interface ProjectFile {
  id: string
  name: string
  // File type in capitals: 'PDF', 'DXF', 'DWG', 'IFC'... ('' when the name has no extension)
  type: string
  // The floor it lies under; null for the linked model and for files of the project as a whole
  levelName: string | null
  linkedModel: boolean
}

// True for a document the journey wrote for a file it keeps track of (its description carries the mark)
export const isProjectFileMark = (description: string) => description.startsWith(MARKED)

export function fileType(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toUpperCase()
}

export function readProjectFiles(bytes: Uint8Array): ProjectFile[] {
  return readProjectFilesFromText(decodeForReading(bytes))
}

export function readProjectFilesFromText(text: string): ProjectFile[] {
  if (!text.includes(MARKED)) return []

  const storeys = new Map<string, string>()
  for (const { id, args } of entities(text, 'IFCBUILDINGSTOREY')) storeys.set(id, str(args[2]))

  const floorOf = new Map<string, string>()
  for (const { args } of entities(text, 'IFCRELASSOCIATESDOCUMENT')) {
    const document = ref(args[5])
    const floor = refs(args[4]).find(id => storeys.has(id))
    if (document && floor) floorOf.set(document, storeys.get(floor) ?? '')
  }

  const files: ProjectFile[] = []
  for (const { id, args } of entities(text, 'IFCDOCUMENTREFERENCE')) {
    const description = str(args[3])
    const name = str(args[2]) || str(args[0])
    if (!isProjectFileMark(description) || !name) continue

    files.push({ id, name, type: fileType(name), levelName: floorOf.get(id) ?? null, linkedModel: description === LINKED_MODEL })
  }

  return files
}
