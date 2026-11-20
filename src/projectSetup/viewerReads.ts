// P1-04f-1b · E4 — What the viewer reads from the bytes of the main IFC every time their identity changes (a save adopted, a level added, the file reopened), from ONE decoding.
//
// Before E4 each reader decoded the whole file on its own (`readProjectId`, `readPlanRefs`, `readViews`, `readStructure` twice, `readCatalogSelection`, `readUnits`: eight decodings of
// up to 256 MiB right after every save). Here the bytes are decoded once, every reader takes that text through its `...FromText` function, and the text is dropped when the call
// returns: nothing here stores it (no cache, no state, no closure that outlives the call) and only the derived values come out. The public byte-based readers are unchanged and still
// answer when the decoding itself fails, so every individual outcome (a value, a fallback or an exception) is the one the viewer had before.

import { lengthUnitToMetre } from '../newProject/linkedLevels.ts'
import { readCatalogSelection, readCatalogSelectionFromText } from './ifcCatalog.ts'
import { readPlanRefs, readPlanRefsFromText, readProjectId, readProjectIdFromText, type PlanRef } from './ifcPlans.ts'
import { decodeForReading } from './ifcSetup.ts'
import { readStructure, readStructureFromText, type StructureNode } from './ifcStructure.ts'
import { levelsOf, type Level } from './planSets.ts'
import { DEFAULT_UNITS, type ProjectUnits } from './units.ts'
import { readUnits, readUnitsFromText } from './ifcUnits.ts'
import { readViews, readViewsFromText } from './ifcViews.ts'
import { EMPTY_VIEW_CONFIG, configKey, type ViewConfig } from './viewSettings.ts'

// The levels of a structure on show, in metres, lowest first: a level reaches up to the next one
export interface StructureSummary {
  unit: number
  elevations: number[]
}

export interface ViewerReads {
  projectId: string
  planRefs: PlanRef[]
  fileViews: ViewConfig
  levels: Level[]
  // The summary of THIS file's structure: used when the viewer shows its own structure (no linked model)
  structureLevels: StructureSummary
  fileCatalog: string[]
  fileUnits: ProjectUnits
}

// What turns the one decoded text into values; tests inject throwing ones to prove the individual fallbacks
export interface TextReaders {
  decode: (bytes: Uint8Array) => string
  projectId: (text: string) => string
  planRefs: (text: string) => PlanRef[]
  views: (text: string) => ViewConfig
  structure: (text: string) => StructureNode[]
  lengthUnit: (text: string) => number
  catalog: (text: string) => string[]
  units: (text: string) => ProjectUnits
}

export const TEXT_READERS: TextReaders = {
  decode: decodeForReading,
  projectId: readProjectIdFromText,
  planRefs: readPlanRefsFromText,
  views: readViewsFromText,
  structure: readStructureFromText,
  lengthUnit: lengthUnitToMetre,
  catalog: readCatalogSelectionFromText,
  units: readUnitsFromText,
}

export function summarizeStructure(structure: StructureNode[], unit: number): StructureSummary {
  const found: number[] = []
  const walk = (node: StructureNode) => {
    if (node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null) found.push(node.elevation * unit)
    node.children.forEach(walk)
  }
  structure.forEach(walk)
  return { unit, elevations: found.sort((a, b) => a - b) }
}

// A string cut out of a big text (a regex capture, a slice) is, in V8, a view that points at the WHOLE text: any value derived from it keeps the decoded file alive for as long as the
// value lives (before E4 the viewer held up to four decoded copies of the file this way). The derived values are small, so they are copied with the structured-clone algorithm, which
// writes every string out and builds new ones: nothing that comes out of this module refers to the text, and the text is free as soon as the call returns.
const detach = <T>(value: T): T => structuredClone(value)

// The decoding that failed leaves `null`: each value is then asked of its byte-based reader, which decodes (and fails or not) exactly as it did before E4
function decodeOnce(bytes: Uint8Array, readers: TextReaders): string | null {
  try {
    return readers.decode(bytes)
  } catch {
    return null
  }
}

// `hugeFile`: no project id and no plan references (the plans are not read for a file read in pieces); everything else is read as always
export function readViewerReads(bytes: Uint8Array, hugeFile: boolean, readers: TextReaders = TEXT_READERS): ViewerReads {
  const text = decodeOnce(bytes, readers)
  const via = <T>(fromText: (text: string) => T, fromBytes: () => T): T => (text === null ? fromBytes() : fromText(text))

  // The order the viewer evaluated them in: an exception in one stops the ones after it, as before
  const projectId = hugeFile ? '' : via(readers.projectId, () => readProjectId(bytes))
  const planRefs = hugeFile ? [] : via(readers.planRefs, () => readPlanRefs(bytes))
  // readViews / readUnits keep a fallback of their own: a value that cannot be read is the empty configuration / the default units, not a failure of the whole reading
  const fileViews = via(value => safeViews(value, readers), () => readViews(bytes))
  const structure = via(readers.structure, () => readStructure(bytes))
  const levels = levelsOf(structure)
  const unit = via(readers.lengthUnit, () => lengthUnitToMetre(decodeForReading(bytes)))
  const structureLevels = summarizeStructure(structure, unit)
  const fileCatalog = via(readers.catalog, () => readCatalogSelection(bytes))
  const fileUnits = via(value => safeUnits(value, readers), () => readUnits(bytes))

  return detach({ projectId, planRefs, fileViews, levels, structureLevels, fileCatalog, fileUnits })
}

// The structure of a linked model: its own bytes, decoded once for its length unit and its levels (it keeps its own identity and processing in the viewer)
export function readStructureSummary(bytes: Uint8Array, readers: TextReaders = TEXT_READERS): StructureSummary {
  const text = readers.decode(bytes)
  const unit = readers.lengthUnit(text)
  return detach(summarizeStructure(readers.structure(text), unit))
}

// What the origin baseline of a newly opened file holds (`freshSrc` in IFCViewer.tsx): the catalog, the units and the views, from one decoding
export function readFreshSrcInputs(bytes: Uint8Array, readers: TextReaders = TEXT_READERS): { catalog: string[]; units: ProjectUnits; viewsKey: string } {
  const text = decodeOnce(bytes, readers)
  const catalog = text === null ? readCatalogSelection(bytes) : readers.catalog(text)
  const units = text === null ? readUnits(bytes) : safeUnits(text, readers)
  const viewsKey = configKey(text === null ? readViews(bytes) : safeViews(text, readers))
  return detach({ catalog, units, viewsKey })
}

function safeUnits(text: string, readers: TextReaders): ProjectUnits {
  try {
    return readers.units(text)
  } catch {
    return { ...DEFAULT_UNITS }
  }
}

function safeViews(text: string, readers: TextReaders): ViewConfig {
  try {
    return readers.views(text)
  } catch {
    return { ...EMPTY_VIEW_CONFIG }
  }
}
