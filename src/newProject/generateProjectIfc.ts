// The IFC of a new project: the spatial structure only (project > site > building > floors), with no
// geometry, plus one document reference per file the user linked or attached. Pure text generation.

import type { Language } from '../hooks/useLanguage'
import { newGuid } from '../ifcGuid.ts'
import { encodeStepString, safeFileName } from '../projectSetup/ifcSetup.ts'
import type { Level } from './levels.ts'

// Set in the description of a document reference so the editor can tell the linked model from the rest
export const LINKED_MODEL_MARK = 'unifc:linked-model'
export const ATTACHMENT_MARK = 'unifc:attachment'

export interface Reference {
  name: string
  kind: 'linked-model' | 'attachment'
}

export interface ProjectIfcInput {
  name: string
  language: Language
  levels: Level[]
  references: Reference[]
}

const SITE_NAME: Record<Language, string> = { de: 'Grundstück', en: 'Site', es: 'Parcela' }
const BUILDING_NAME: Record<Language, string> = { de: 'Gebäude', en: 'Building', es: 'Edificio' }

const text = (value: string) => `'${encodeStepString(value)}'`
// A STEP real: always with a decimal point, no exponent, up to 4 decimals (0.1 mm); NaN and Infinity become 0
const real = (value: number): string => {
  const rounded = String(Number((Number.isFinite(value) ? value : 0).toFixed(4)))
  return rounded.includes('.') ? rounded : `${rounded}.`
}

export function generateProjectIfc({ name, language, levels, references }: ProjectIfcInput): string {
  const entities: string[] = []
  let id = 0

  const add = (entity: string): number => {
    id++
    entities.push(`#${id}=${entity};`)
    return id
  }

  const unitLength = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')
  const unitArea = add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')
  const unitVolume = add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')
  const units = add(`IFCUNITASSIGNMENT((#${unitLength},#${unitArea},#${unitVolume}))`)

  const origin = add('IFCCARTESIANPOINT((0.,0.,0.))')
  const axis = add(`IFCAXIS2PLACEMENT3D(#${origin},$,$)`)
  const context = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${axis},$)`)

  const project = add(`IFCPROJECT('${newGuid()}',$,${text(name)},$,$,$,$,(#${context}),#${units})`)
  const sitePlacement = add(`IFCLOCALPLACEMENT($,#${axis})`)
  const site = add(`IFCSITE('${newGuid()}',$,${text(SITE_NAME[language])},$,$,#${sitePlacement},$,$,.ELEMENT.,$,$,$,$,$)`)
  const buildingPlacement = add(`IFCLOCALPLACEMENT(#${sitePlacement},#${axis})`)
  const building = add(`IFCBUILDING('${newGuid()}',$,${text(BUILDING_NAME[language])},$,$,#${buildingPlacement},$,$,.ELEMENT.,$,$,$)`)

  const storeys: number[] = []

  // Bottom to top, the order the structure is read back in
  for (const level of [...levels].sort((a, b) => a.elevation - b.elevation)) {
    const point = add(`IFCCARTESIANPOINT((0.,0.,${real(level.elevation)}))`)
    const position = add(`IFCAXIS2PLACEMENT3D(#${point},$,$)`)
    const placement = add(`IFCLOCALPLACEMENT(#${buildingPlacement},#${position})`)

    storeys.push(
      add(`IFCBUILDINGSTOREY('${newGuid()}',$,${text(level.name)},$,$,#${placement},$,$,.ELEMENT.,${real(level.elevation)})`)
    )
  }

  add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,#${project},(#${site}))`)
  add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,#${site},(#${building}))`)
  if (storeys.length > 0) {
    add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,#${building},(${storeys.map(n => `#${n}`).join(',')}))`)
  }

  // Location is the file name: the browser never gives a real path
  for (const reference of references) {
    const document = add(
      `IFCDOCUMENTREFERENCE(${text(reference.name)},$,${text(reference.name)},${text(
        reference.kind === 'linked-model' ? LINKED_MODEL_MARK : ATTACHMENT_MARK
      )},$)`
    )
    add(`IFCRELASSOCIATESDOCUMENT('${newGuid()}',$,$,$,(#${project}),#${document})`)
  }

  const date = new Date().toISOString().slice(0, 19)

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('UniFC Open BIM Project'),'2;1');
FILE_NAME('${encodeStepString(safeFileName(name))}.ifc','${date}',('UniFC'),('UniFC'),'UniFC','UniFC',$);
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${entities.join('\n')}
ENDSEC;
END-ISO-10303-21;
`
}
