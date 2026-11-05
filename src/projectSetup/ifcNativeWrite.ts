// Writes the Project setup values into the IFC's standard places (project, building, site and
// postal address), so any IFC program shows them without knowing about Pset_UniFC_ProjectSetup.
// It is the counterpart of ifcNative.ts: what is written here is read back by the same rules.
// Only attributes whose value changed are touched; units and geometry are never involved.

import {
  decodeBytes,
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
  const numbers = value.match(/-?\d+(?:\.\d+)?/g)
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
    const args = findEntity(text, 'IFCBUILDING')
    if (args) {
      const [name, longName] = [splitArgs(args.statement)[2], splitArgs(args.statement)[7]]
      if (longName && longName === name) changes[7] = changes[2]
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

// Address: reuse the entity the file already points at (site first, then building), else create one
function writeAddress(text: string, values: SetupValues, current: SetupValues): string {
  const pick = (id: string) => (values[id] ?? '').trim() || current[id] || ''
  const street = pick('street')
  const postalCity = pick('postalCity')
  const stateCountry = pick('stateCountry')

  // "21079 Hamburg": the first word with a digit is the postal code
  const city = postalCity.match(/^(\S*\d\S*)\s+(.+)$/)
  const postalCode = city ? city[1] : ''
  const town = city ? city[2] : postalCity

  // "Bayern, Deutschland": the last part is the country, a single one is the country
  const cut = stateCountry.lastIndexOf(',')
  const region = cut < 0 ? '' : stateCountry.slice(0, cut).trim()
  const country = cut < 0 ? stateCountry : stateCountry.slice(cut + 1).trim()

  const opt = (value: string) => (value === '' ? '$' : step(value))
  const lines = street === '' ? '$' : `(${step(street)})`

  const site = findEntity(text, 'IFCSITE')
  const building = findEntity(text, 'IFCBUILDING')
  const refOf = (statement: string | undefined, index: number) =>
    (statement ? splitArgs(statement)[index] ?? '' : '').match(/^#(\d+)$/)?.[1]

  const existing = refOf(site?.statement, 13) ?? refOf(building?.statement, 11)

  if (existing && findEntity(text, 'IFCPOSTALADDRESS', existing)) {
    return setAttributes(
      text,
      'IFCPOSTALADDRESS',
      { 4: lines, 6: opt(town), 7: opt(region), 8: opt(postalCode), 9: opt(country) },
      existing
    )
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

  const line = `#${id}=IFCPOSTALADDRESS($,$,$,$,${lines},$,${opt(town)},${opt(region)},${opt(postalCode)},${opt(country)});\n`
  return withLink.slice(0, end) + line + withLink.slice(end)
}
