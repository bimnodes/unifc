// Tells which of a project's document references is the linked model. The journey writes the mark
// `unifc:linked-model` in the description of that reference (see generateProjectIfc); attachments
// carry another mark. A reopened file has no way to know a path, only this name.

import { decodeForReading } from '../projectSetup/ifcSetup.ts'
import { readDocumentsFromText } from '../projectSetup/ifcStructure.ts'
import { LINKED_MODEL_MARK } from './generateProjectIfc.ts'

// File name of the linked IFC, or null when the file has none
export function readLinkedReference(bytes: Uint8Array): string | null {
  const documents = readDocumentsFromText(decodeForReading(bytes))

  // The mark must be the whole description, not a word inside someone else's
  const linked = documents.find(document => document.description === LINKED_MODEL_MARK)
  return linked ? linked.location || linked.name || null : null
}
