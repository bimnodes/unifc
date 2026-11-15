// What the files screen does with a file the user hands over: tell what kind it is, and for an IFC
// read its floors (a huge one is read through the condensed view, never whole into memory).

import { WHOLE_FILE_LIMIT, condenseForReading } from '../projectSetup/ifcSetup.ts'
import type { Level } from './levels.ts'
import { readLinkedLevels } from './linkedLevels.ts'

export type FileKind = 'ifc' | 'pdf' | 'dxf' | 'dwg' | 'other'

export const ACCEPTED_FILES = '.ifc,.pdf,.dxf,.dwg'

export function kindOfFile(name: string): FileKind {
  const extension = /\.([^.]+)$/.exec(name.trim().toLowerCase())?.[1]
  return extension === 'ifc' || extension === 'pdf' || extension === 'dxf' || extension === 'dwg' ? extension : 'other'
}

// The floors found in each IFC read so far, so the journey does not read a file twice
const found = new WeakMap<object, Level[] | null>()

export function levelsOfLinked(file: object): Level[] | null | undefined {
  return found.get(file)
}

// A real IFC starts with the STEP header; anything else is not one, whatever its name says
async function looksLikeIfc(file: Blob): Promise<boolean> {
  const head = await file.slice(0, 256).text()
  return head.includes('ISO-10303-21')
}

// The floors of an IFC file (null: it has none). Throws when the file cannot be read as an IFC.
export async function readLinkedFile(file: File): Promise<Level[] | null> {
  if (!(await looksLikeIfc(file))) throw new Error('Not an IFC file')

  const bytes = file.size > WHOLE_FILE_LIMIT ? await condenseForReading(file) : new Uint8Array(await file.arrayBuffer())
  const levels = readLinkedLevels(bytes)
  found.set(file, levels)
  return levels
}
