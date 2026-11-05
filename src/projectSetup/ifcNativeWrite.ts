// Writes the Project setup values into the IFC's standard places (project, building, site and
// postal address), so any IFC program shows them without knowing about Pset_UniFC_ProjectSetup.
// It is the counterpart of ifcNative.ts: what is written here is read back by the same rules.
// Only attributes whose value changed are touched; units and geometry are never involved.

import {
  decodeBytes,
  decodeStepString,
  encodeStepString,
  encodeText,
  type SetupValues,
} from './ifcSetup.ts'
import { findEntity, readNativeFromText, splitArgRanges, splitArgs } from './ifcNative.ts'

const step = (value: string) => `'${encodeStepString(value)}'`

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

// Replaces attributes of the first entity of a type; skips it when the entity is shorter than expected
function setAttributes(text: string, type: string, changes: Record<number, string>, id?: string): string {
  const found = findEntity(text, type, id)
  if (!found) return text

  const ranges = splitArgRanges(found.statement)
  const indexes = Object.keys(changes).map(Number)
  if (indexes.some(index => index >= ranges.length)) return text

  let statement = found.statement
  for (const index of indexes.sort((a, b) => b - a)) {
    const [start, end] = ranges[index]
    statement = statement.slice(0, start) + changes[index] + statement.slice(end)
  }

  return text.slice(0, found.start) + statement + text.slice(found.start + found.statement.length)
}

export function writeNative(bytes: Uint8Array, values: SetupValues): Uint8Array {
  let text = decodeBytes(bytes)

  try {
    text = applyNative(text, values)
  } catch {
    // never lose the file over a mapping problem: the saved Pset still carries every value
    return bytes
  }

  return encodeText(text)
}

function applyNative(original: string, values: SetupValues): string {
  const current = readNativeFromText(original)
  const filled = (id: string) => (values[id] ?? '').trim()
  const changed = (id: string) => filled(id) !== '' && filled(id) !== (current[id] ?? '')
  let text = original

  // Project: with a LongName (Revit style) it holds the name and Name the number
  const project = findEntity(text, 'IFCPROJECT')
  if (project) {
    const args = splitArgs(project.statement)
    const hasLongName = args[5]?.startsWith("'") ?? false
    const changes: Record<number, string> = {}

    if (changed('projectName')) changes[hasLongName ? 5 : 2] = step(filled('projectName'))
    if (changed('projectNumber') && hasLongName) changes[2] = step(filled('projectNumber'))
    if (changed('projectDescription')) changes[3] = step(filled('projectDescription'))

    if (Object.keys(changes).length) text = setAttributes(text, 'IFCPROJECT', changes)
  }

  if (changed('buildingName')) {
    const changes: Record<number, string> = { 2: step(filled('buildingName')) }

    // Revit repeats the name in LongName: keep both in step so programs showing either agree
    const found = findEntity(text, 'IFCBUILDING')
    if (found) {
      const args = splitArgs(found.statement)
      if (args[7] && args[7] === args[2]) changes[7] = changes[2]
    }

    text = setAttributes(text, 'IFCBUILDING', changes)
  }

  const siteChanges: Record<number, string> = {}
  if (changed('plotNumber')) siteChanges[12] = step(filled('plotNumber'))

  if (changed('coordinates')) {
    const parsed = parseCoordinates(filled('coordinates'))
    if (parsed) {
      siteChanges[9] = toAngle(parsed[0])
      siteChanges[10] = toAngle(parsed[1])
    }
  }

  if (Object.keys(siteChanges).length) text = setAttributes(text, 'IFCSITE', siteChanges)

  if (changed('street') || changed('postalCity') || changed('stateCountry')) text = writeAddress(text, values, current)

  return text
}

// Address: reuse the entity the file already points at (site first, then building), else create one.
// An existing address only gets the parts the user changed, so the rest keeps its original form.
function writeAddress(text: string, values: SetupValues, current: SetupValues): string {
  const changed = (id: string) => (values[id] ?? '').trim() !== '' && (values[id] ?? '').trim() !== (current[id] ?? '')
  const pick = (id: string) => (values[id] ?? '').trim() || current[id] || ''
  const opt = (value: string) => (value === '' ? '$' : step(value))

  const site = findEntity(text, 'IFCSITE')
  const building = findEntity(text, 'IFCBUILDING')
  const refOf = (statement: string | undefined, index: number) =>
    (statement ? splitArgs(statement)[index] ?? '' : '').match(/^#(\d+)$/)?.[1]

  const existing = refOf(site?.statement, 13) ?? refOf(building?.statement, 11)
  const entity = existing ? findEntity(text, 'IFCPOSTALADDRESS', existing) : null
  const slots = entity ? splitArgs(entity.statement) : []
  const slotText = (index: number) => (slots[index]?.match(/^'(.*)'$/s)?.[1] ?? '')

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

  if (entity && existing) {
    const changes: Record<number, string> = {}
    // Revit's layout: Town holds the street, Region the postal code and PostalCode the city
    const shifted = /^\d{4,5}$/.test(slotText(7)) && slotText(8) !== '' && !/^\d+$/.test(slotText(8))
    const all = shifted

    if (changed('street') || all) changes[4] = lines(pick('street'))

    if (changed('postalCity') || all) {
      const [postalCode, town] = splitCity(pick('postalCity'))
      changes[6] = opt(town)
      changes[8] = opt(postalCode)
    }

    if (changed('stateCountry') || all) {
      const [region, country] = splitState(pick('stateCountry'))
      changes[7] = opt(region)
      changes[9] = opt(country)
    }

    return setAttributes(text, 'IFCPOSTALADDRESS', changes, existing)
  }

  // No address yet: needs a site whose address slot is free
  if (!site || splitArgs(site.statement)[13] !== '$') return text

  let maxId = 0
  for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) maxId = Math.max(maxId, Number(match[1]))
  const id = maxId + 1

  const withLink = setAttributes(text, 'IFCSITE', { 13: `#${id}` })
  if (withLink === text) return text

  const end = withLink.lastIndexOf('ENDSEC;')
  if (end < 0) return text

  const [postalCode, town] = splitCity(pick('postalCity'))
  const [region, country] = splitState(pick('stateCountry'))
  const line = `#${id}=IFCPOSTALADDRESS($,$,$,$,${lines(pick('street'))},$,${opt(town)},${opt(region)},${opt(postalCode)},${opt(country)});
`
  return withLink.slice(0, end) + line + withLink.slice(end)
}
