// The IFC of a new project: the spatial structure only (project > site > building > floors), with no
// geometry, plus one document reference per file the user linked or attached. Pure text generation.

import type { Language } from '../hooks/useLanguage'
import { newGuid } from '../ifcGuid.ts'
import { encodeStepString, safeFileName } from '../projectSetup/ifcSetup.ts'
import { CATALOG_MARK, addCatalogGroups } from './catalog/catalogIfc.ts'
import type { Level } from './levels.ts'
import type { Contact, TeamRole } from './journeyState.ts'
import { planDescription } from '../projectSetup/ifcPlans.ts'

// Set in the description of a document reference so the editor can tell the linked model from the rest
export const LINKED_MODEL_MARK = 'unifc:linked-model'
export const ATTACHMENT_MARK = 'unifc:attachment'

export { CATALOG_MARK }

export interface Reference {
  name: string
  kind: 'linked-model' | 'attachment'
  // An attachment of a floor: IfcDocumentInformation + IfcDocumentReference, tied to that floor
  // with IfcRelAssociatesDocument. Without a floor (or a floor that does not exist) it hangs on the project.
  levelName?: string
  // A PDF or DXF drawn behind its floor: how it lies there, so a reopened project can place it again
  plan?: {
    page: number | null
    scale: number
    offset: { x: number; y: number }
    // D-C1: the permanent Identification the journey gave the plan when it was attached (kept, never regenerated here) and the SHA-256 of its bytes. Without them (older callers) a new
    // Identification is made and no hash is declared.
    identification?: string
    sha256?: string
  }
}

// One person of the project: an organisation with the role it plays and its contact details
export interface TeamMember extends Contact {
  role: TeamRole
  // Name to use when only the details were filled in
  roleLabel: string
}

export interface ProjectIfcInput {
  name: string
  language: Language
  levels: Level[]
  references: Reference[]
  team?: TeamMember[]
  // Ticked nodes of the HLSK catalog
  catalog?: string[]
}

// IfcRoleEnum value of each role; the lab planner has none of its own, so it is a user-defined role
const ROLE: Record<TeamRole, { role: string; userDefined?: string }> = {
  client: { role: 'CLIENT' },
  architect: { role: 'ARCHITECT' },
  planner: { role: 'ENGINEER' },
  structural: { role: 'STRUCTURALENGINEER' },
  electrical: { role: 'ELECTRICALENGINEER' },
  lab: { role: 'USERDEFINED', userDefined: 'Laborplanung' },
}

const SITE_NAME: Record<Language, string> = { de: 'Grundstück', en: 'Site', es: 'Parcela' }
const BUILDING_NAME: Record<Language, string> = { de: 'Gebäude', en: 'Building', es: 'Edificio' }

const text = (value: string) => `'${encodeStepString(value)}'`
// A STEP real: always with a decimal point, no exponent, up to 4 decimals (0.1 mm); NaN and Infinity become 0
const real = (value: number): string => {
  const rounded = String(Number((Number.isFinite(value) ? value : 0).toFixed(4)))
  return rounded.includes('.') ? rounded : `${rounded}.`
}

export function generateProjectIfc({ name, language, levels, references, team = [], catalog = [] }: ProjectIfcInput): string {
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
  const storeyByName = new Map<string, number>()

  // Bottom to top, the order the structure is read back in
  for (const level of [...levels].sort((a, b) => a.elevation - b.elevation)) {
    const point = add(`IFCCARTESIANPOINT((0.,0.,${real(level.elevation)}))`)
    const position = add(`IFCAXIS2PLACEMENT3D(#${point},$,$)`)
    const placement = add(`IFCLOCALPLACEMENT(#${buildingPlacement},#${position})`)

    const storey = add(`IFCBUILDINGSTOREY('${newGuid()}',$,${text(level.name)},$,$,#${placement},$,$,.ELEMENT.,${real(level.elevation)})`)
    storeys.push(storey)
    if (!storeyByName.has(level.name)) storeyByName.set(level.name, storey)
  }

  add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,#${project},(#${site}))`)
  add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,#${site},(#${building}))`)
  if (storeys.length > 0) {
    add(`IFCRELAGGREGATES('${newGuid()}',$,$,$,#${building},(${storeys.map(n => `#${n}`).join(',')}))`)
  }

  // Location is the file name: the browser never gives a real path
  for (const reference of references) {
    const floor = reference.levelName === undefined ? undefined : storeyByName.get(reference.levelName)
    const mark = reference.kind === 'linked-model' ? LINKED_MODEL_MARK : ATTACHMENT_MARK

    if (reference.kind === 'attachment' && floor !== undefined) {
      // A file of a floor: the document record, the reference to the file, and the tie to the floor
      const info = add(
        `IFCDOCUMENTINFORMATION(${text(reference.name)},${text(reference.name)},${text(mark)},${text(reference.name)},$,$,$,$,$,$,$,$,$,$,$,$,$)`
      )
      const description = reference.plan ? planDescription(reference.plan, reference.plan.sha256) : mark
      // A plan gets a permanent Identification: a document reference has no GlobalId, and its #number changes if another tool renumbers the file. The one the journey gave is kept.
      const identification = reference.plan ? text(reference.plan.identification && /^[0-9A-Za-z_$]{22}$/.test(reference.plan.identification) ? reference.plan.identification : newGuid()) : '$'
      const file = add(`IFCDOCUMENTREFERENCE(${text(reference.name)},${identification},${text(reference.name)},${text(description)},#${info})`)
      add(`IFCRELASSOCIATESDOCUMENT('${newGuid()}',$,$,$,(#${floor}),#${file})`)
      continue
    }

    const document = add(`IFCDOCUMENTREFERENCE(${text(reference.name)},$,${text(reference.name)},${text(mark)},$)`)
    add(`IFCRELASSOCIATESDOCUMENT('${newGuid()}',$,$,$,(#${project}),#${document})`)
  }

  // The people of the project: organisation + role + postal and telecom address, assigned to the project
  const list = (value: string) => (value.trim() === '' ? '$' : `(${text(value.trim())})`)
  const orNull = (value: string) => (value.trim() === '' ? '$' : text(value.trim()))
  for (const member of team) {
    const postal = [member.street, member.houseNumber, member.postalCode, member.city, member.region, member.country]
    const telecom = [member.phone, member.email, member.web]
    const filled = [member.name, member.department, ...postal, ...telecom].some(value => value.trim() !== '')
    if (!filled) continue

    const { role, userDefined } = ROLE[member.role]
    const actorRole = add(`IFCACTORROLE(.${role}.,${userDefined ? text(userDefined) : '$'},$)`)
    const addresses: number[] = []

    if (postal.some(value => value.trim() !== '')) {
      // IfcPostalAddress: purpose, description, user-defined purpose, internal location (the department),
      // address lines (street and number), postal box, town, region, postal code, country
      const lines = [member.street.trim(), member.houseNumber.trim()].filter(part => part !== '').join(' ')
      addresses.push(
        add(`IFCPOSTALADDRESS(.OFFICE.,$,$,${orNull(member.department)},${list(lines)},$,${orNull(member.city)},${orNull(member.region)},${orNull(member.postalCode)},${orNull(member.country)})`)
      )
    }
    if (telecom.some(value => value.trim() !== '')) {
      addresses.push(add(`IFCTELECOMADDRESS(.OFFICE.,$,$,${list(member.phone)},$,$,${list(member.email)},${orNull(member.web)},$)`))
    }

    const organization = add(
      `IFCORGANIZATION($,${text(member.name.trim() || member.roleLabel)},${orNull(member.department)},(#${actorRole}),${addresses.length > 0 ? `(${addresses.map(n => `#${n}`).join(',')})` : '$'})`
    )
    const actor = add(`IFCACTOR('${newGuid()}',$,${text(member.name.trim() || member.roleLabel)},$,$,#${organization})`)
    add(`IFCRELASSIGNSTOACTOR('${newGuid()}',$,$,$,(#${project}),$,#${actor},#${actorRole})`)
  }

  // The HLSK catalog the user ticked: one IfcGroup per node, each assigned to its parent group
  addCatalogGroups(add, catalog)

  const date = new Date().toISOString().slice(0, 19)

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('UniFC Open BIM Project'),'2;1');
FILE_NAME('${encodeStepString(safeFileName(name))}.ifc','${date}',('UniFC'),('UniFC'),'UniFC','UniFC','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${entities.join('\n')}
ENDSEC;
END-ISO-10303-21;
`
}
