// Writes the Project setup values into the IFC's standard places (project, building, site and
// postal address), so any IFC program shows them without knowing about Pset_UniFC_ProjectSetup.
// It is the counterpart of ifcNative.ts: what is written here is read back by the same rules.
// Only attributes whose value changed are touched (a field the user emptied is emptied in the file
// too); units and geometry are never involved.
//
// All edits are collected against the original text and applied in a single pass, so a big file is
// copied once instead of once per attribute.

import {
  decodeBytes,
  decodeStepString,
  encodeStepString,
  encodeText,
  writeSetupText,
  type SetupValues,
} from './ifcSetup.ts'
import { readNativeFromText } from './ifcNative.ts'
import { findEntity, splitArgRanges, splitArgs, type Found } from './stepText.ts'

const step = (value: string) => `'${encodeStepString(value)}'`

interface Edit {
  start: number
  end: number
  text: string
}

// Decimal degrees -> IfcCompoundPlaneAngleMeasure (degrees, minutes, seconds, millionths of a second)
function toAngle(decimal: number): string {
  const sign = decimal < 0 ? -1 : 1
  let micro = Math.round(Math.abs(decimal) * 3600 * 1_000_000)

  const deg = Math.floor(micro / 3_600_000_000)
  micro -= deg * 3_600_000_000
  const min = Math.floor(micro / 60_000_000)
  micro -= min * 60_000_000
  const sec = Math.floor(micro / 1_000_000)
  micro -= sec * 1_000_000

  return `(${[deg, min, sec, micro].map(part => (part === 0 ? 0 : sign * part)).join(',')})`
}

// "52.520139, 13.405000" -> [lat, lon]; anything else is not written
function parseCoordinates(value: string): [number, number] | null {
  // "52,52; 13,40" (decimal comma) is told apart from "52.52, 13.40" by the semicolon
  const numbers = (value.includes(';') ? value.replaceAll(',', '.') : value).match(/-?\d+(?:\.\d+)?/g)
  if (!numbers || numbers.length !== 2) return null

  const [lat, lon] = numbers.map(Number)
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null
}

// Edits that replace attributes of an entity; none when the entity is shorter than expected
function attributeEdits(found: Found, changes: Record<number, string>): Edit[] {
  const ranges = splitArgRanges(found.statement)
  const indexes = Object.keys(changes).map(Number)
  if (indexes.some(index => index >= ranges.length)) return []

  return indexes.map(index => ({
    start: found.start + ranges[index][0],
    end: found.start + ranges[index][1],
    text: changes[index],
  }))
}

function applyEdits(text: string, edits: Edit[]): string {
  let out = ''
  let position = 0

  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    out += text.slice(position, edit.start) + edit.text
    position = edit.end
  }

  return out + text.slice(position)
}

export function writeNative(bytes: Uint8Array, values: SetupValues): Uint8Array {
  const text = decodeBytes(bytes)

  try {
    return encodeText(applyNative(text, values))
  } catch {
    // never lose the file over a mapping problem: the saved Pset still carries every value
    return bytes
  }
}

// The whole download: standard places first, then our own property set, decoding the file once
// `native` is false when the standard places could not be written (the own set still has everything)
export function writeProject(
  bytes: Uint8Array,
  values: SetupValues,
  newGuid: () => string
): { data: Uint8Array; native: boolean } {
  let text = decodeBytes(bytes)
  let native = true

  try {
    text = applyNative(text, values)
  } catch {
    native = false
  }

  return { data: encodeText(writeSetupText(text, values, newGuid)), native }
}

function applyNative(text: string, values: SetupValues): string {
  const current = readNativeFromText(text)
  const given = (id: string) => (values[id] ?? '').trim()
  // The user supplied a value that differs from the file's; an empty one means "emptied by the user"
  const touched = (id: string) => Object.hasOwn(values, id) && given(id) !== (current[id] ?? '')
  const value = (id: string) => (given(id) === '' ? '$' : step(given(id)))
  const edits: Edit[] = []

  // Project: with a LongName (Revit style) it holds the name and Name the number
  const project = findEntity(text, 'IFCPROJECT')
  if (project) {
    const args = splitArgs(project.statement)
    const hasLongName = args[5]?.startsWith("'") ?? false
    const changes: Record<number, string> = {}

    // An emptied LongName stays a string ('') so Name keeps being read as the number
    if (touched('projectName')) changes[hasLongName ? 5 : 2] = given('projectName') === '' && hasLongName ? "''" : value('projectName')
    if (touched('projectNumber') && hasLongName) changes[2] = value('projectNumber')
    if (touched('projectDescription')) changes[3] = value('projectDescription')

    edits.push(...attributeEdits(project, changes))
  }

  const building = findEntity(text, 'IFCBUILDING')
  if (building && touched('buildingName')) {
    const changes: Record<number, string> = { 2: value('buildingName') }

    // Revit repeats the name in LongName: keep both in step so programs showing either agree
    const args = splitArgs(building.statement)
    if (args[7] && args[7] === args[2]) changes[7] = changes[2]

    edits.push(...attributeEdits(building, changes))
  }

  const site = findEntity(text, 'IFCSITE')
  if (site) {
    const changes: Record<number, string> = {}
    if (touched('plotNumber')) changes[12] = value('plotNumber')

    if (touched('coordinates')) {
      if (given('coordinates') === '') {
        changes[9] = '$'
        changes[10] = '$'
      } else {
        const parsed = parseCoordinates(given('coordinates'))
        if (parsed) {
          changes[9] = toAngle(parsed[0])
          changes[10] = toAngle(parsed[1])
        }
      }
    }

    edits.push(...attributeEdits(site, changes))
  }

  if (touched('street') || touched('postalCity') || touched('stateCountry')) {
    edits.push(...addressEdits(text, values, current, site, building))
  }

  return edits.length === 0 ? text : applyEdits(text, edits)
}

// Address: reuse the entity the file already points at (site first, then building), else create one.
// An existing address only gets the parts the user changed, so the rest keeps its original form.
function addressEdits(
  text: string,
  values: SetupValues,
  current: SetupValues,
  site: Found | null,
  building: Found | null
): Edit[] {
  const given = (id: string) => (values[id] ?? '').trim()
  const touched = (id: string) => Object.hasOwn(values, id) && given(id) !== (current[id] ?? '')
  // What the address should say after this save: the user's value, or what the file already says
  const pick = (id: string) => (Object.hasOwn(values, id) ? given(id) : current[id] ?? '')
  const opt = (part: string) => (part === '' ? '$' : step(part))

  const refOf = (found: Found | null, index: number) =>
    (found ? splitArgs(found.statement)[index] ?? '' : '').match(/^#(\d+)$/)?.[1]

  const existing = refOf(site, 13) ?? refOf(building, 11)
  const entity = existing ? findEntity(text, 'IFCPOSTALADDRESS', existing) : null
  const slots = entity ? splitArgs(entity.statement) : []
  const slotText = (index: number) => slots[index]?.match(/^'(.*)'$/s)?.[1] ?? ''

  // "21079 Hamburg": the existing postal code if the text starts with it, else the first word with a digit
  const splitCity = (value: string): [string, string] => {
    const known = decodeStepString(slotText(8))
    if (known && value.startsWith(known + ' ')) return [known, value.slice(known.length + 1).trim()]

    const city = value.match(/^(\S*\d\S*)\s+(.+)$/)
    return city ? [city[1], city[2]] : ['', value]
  }

  // "Bayern, Deutschland": the last part is the country; a single part goes where the file keeps one
  const splitState = (value: string): [string, string] => {
    const cut = value.lastIndexOf(',')
    if (cut >= 0) return [value.slice(0, cut).trim(), value.slice(cut + 1).trim()]

    return slots[7] && slots[7] !== '$' && (!slots[9] || slots[9] === '$') ? [value, ''] : ['', value]
  }

  const lines = (street: string) => (street === '' ? '$' : `(${step(street)})`)

  if (entity) {
    const changes: Record<number, string> = {}
    // Revit's layout: Town holds the street, Region the postal code and PostalCode the city
    const shifted = /^\d{4,5}$/.test(slotText(7)) && slotText(8) !== '' && !/^\d+$/.test(slotText(8))

    if (touched('street') || shifted) changes[4] = lines(pick('street'))

    if (touched('postalCity') || shifted) {
      const [postalCode, town] = splitCity(pick('postalCity'))
      changes[6] = opt(town)
      changes[8] = opt(postalCode)
    }

    if (touched('stateCountry') || shifted) {
      const [region, country] = splitState(pick('stateCountry'))
      changes[7] = opt(region)
      changes[9] = opt(country)
    }

    return attributeEdits(entity, changes)
  }

  // No address yet: needs something to write and a site whose address slot is free
  if (!site || splitArgs(site.statement)[13] !== '$') return []
  if (pick('street') === '' && pick('postalCity') === '' && pick('stateCountry') === '') return []

  let maxId = 0
  for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) maxId = Math.max(maxId, Number(match[1]))
  const id = maxId + 1

  const link = attributeEdits(site, { 13: `#${id}` })
  const end = text.lastIndexOf('ENDSEC;')
  if (link.length === 0 || end < 0) return []

  const [postalCode, town] = splitCity(pick('postalCity'))
  const [region, country] = splitState(pick('stateCountry'))
  const line = `#${id}=IFCPOSTALADDRESS($,$,$,$,${lines(pick('street'))},$,${opt(town)},${opt(region)},${opt(postalCode)},${opt(country)});\n`

  return [...link, { start: end, end, text: line }]
}
