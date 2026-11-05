// Reads the values an IFC already carries in its standard places (project, site, postal address,
// building), so the Project setup panel opens pre-filled for files made by other programs.
// Read-only: the file is never modified here.

import {
  AT_START,
  STATEMENT,
  decodeBytes,
  decodeStepString,
  readSetupFromText,
  type SetupValues,
} from './ifcSetup.ts'

// Texts that mean "no data" in any field (German Revit writes 'Nicht definiert' everywhere)
const UNDEFINED = /^(nicht definiert|not defined|undefined|no definido)$/i

// Default names that mean "nobody filled this in" (ours and Revit's); applied to names only
const PLACEHOLDERS = new Set(['UniFC Project', 'Grundstück', 'Gebäude', 'Project Name'])

// Offsets of the top-level arguments of a STEP entity inside its statement (commas inside
// parentheses or strings stay); the untrimmed text lives between start and end
export function splitArgRanges(statement: string): Array<[number, number]> {
  const open = statement.indexOf('(')
  const close = statement.lastIndexOf(')')
  if (open < 0 || close < open) return []

  const ranges: Array<[number, number]> = []
  let depth = 0
  let inString = false
  let start = open + 1

  for (let i = open + 1; i < close; i++) {
    const char = statement[i]

    if (char === "'") {
      inString = !inString // a doubled '' toggles twice, which leaves the state unchanged
    } else if (!inString) {
      if (char === '(') depth++
      else if (char === ')') depth--
      else if (char === ',' && depth === 0) {
        ranges.push([start, i])
        start = i + 1
      }
    }
  }

  ranges.push([start, close])
  return ranges
}

// Splits the arguments of a STEP entity at top level
export function splitArgs(statement: string): string[] {
  return splitArgRanges(statement).map(([start, end]) => statement.slice(start, end).trim())
}

// The first entity of a type (or the one with a given id) with its position in the text
export function findEntity(text: string, type: string, id?: string): { start: number; statement: string } | null {
  const head = id ? `#${id}` : String.raw`#\d+`
  const pattern = new RegExp(AT_START + head + String.raw`\s*=\s*` + type + String.raw`\s*\(` + STATEMENT, 'i')
  const match = pattern.exec(text)
  return match ? { start: match.index, statement: match[0] } : null
}

function firstEntity(text: string, type: string): string[] | undefined {
  const found = findEntity(text, type)
  return found ? splitArgs(found.statement) : undefined
}

function entityById(text: string, id: string, type: string): string[] | null {
  const found = findEntity(text, type, id)
  return found ? splitArgs(found.statement) : null
}

// Some exporters write raw UTF-8 instead of \X2\ escapes. Bytes are kept one-to-one in our text,
// so a valid UTF-8 sequence is re-read as such; anything else is genuine Latin-1 and left alone.
function rawToText(value: string): string {
  if ([...value].every(char => char.charCodeAt(0) < 0x80)) return value

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value, char => char.charCodeAt(0)))
  } catch {
    return value
  }
}

// 'text' -> decoded text; $ , *, numbers and anything else -> ''
function str(arg: string | undefined): string {
  if (!arg || arg.length < 2 || arg[0] !== "'" || arg[arg.length - 1] !== "'") return ''

  const value = decodeStepString(rawToText(arg.slice(1, -1))).trim()
  return UNDEFINED.test(value) ? '' : value
}

function name(arg: string | undefined): string {
  const value = str(arg)
  return PLACEHOLDERS.has(value) ? '' : value
}

function strList(arg: string | undefined): string[] {
  if (!arg || arg[0] !== '(') return []

  return splitArgs(arg)
    .map(str)
    .filter(item => item !== '')
}

// IfcCompoundPlaneAngleMeasure (degrees, minutes, seconds, millionths of a second) -> decimal degrees
function angle(arg: string | undefined): number | null {
  if (!arg || arg[0] !== '(') return null

  const parts = splitArgs(arg).map(Number)
  if (parts.length < 3 || parts.some(Number.isNaN)) return null

  const [deg, min, sec, micro = 0] = parts
  const sign = [deg, min, sec, micro].find(part => part !== 0)! < 0 ? -1 : 1
  const value = Math.abs(deg) + Math.abs(min) / 60 + Math.abs(sec) / 3600 + Math.abs(micro) / 3_600_000_000

  return sign * value
}

function put(result: SetupValues, id: string, value: string) {
  if (value !== '') result[id] = value
}

export function readNative(bytes: Uint8Array): SetupValues {
  return readNativeFromText(decodeBytes(bytes))
}

export function readNativeFromText(text: string): SetupValues {
  const result: SetupValues = {}

  try {

    // IfcProject(GlobalId, OwnerHistory, Name, Description, ObjectType, LongName, Phase, ...)
    const project = firstEntity(text, 'IFCPROJECT')
    if (project) {
      // Revit-style files fill LongName with the project name and Name with the project number;
      // without a LongName, Name is the project name.
      if (project[5]?.startsWith("'")) {
        put(result, 'projectName', name(project[5]))
        put(result, 'projectNumber', name(project[2]))
      } else {
        put(result, 'projectName', name(project[2]))
      }
      put(result, 'projectDescription', str(project[3]))
    }

    // IfcBuilding(..., Name at 2, ...)
    const building = firstEntity(text, 'IFCBUILDING')
    if (building) put(result, 'buildingName', name(building[2]))

    // IfcSite(..., RefLatitude 9, RefLongitude 10, RefElevation 11, LandTitleNumber 12, SiteAddress 13)
    const site = firstEntity(text, 'IFCSITE')
    if (site) {
      put(result, 'plotNumber', str(site[12]))

      const lat = angle(site[9])
      const lon = angle(site[10])
      if (lat !== null && lon !== null) {
        put(result, 'coordinates', `${lat.toFixed(6)}, ${lon.toFixed(6)}`)
      }
    }

    // IfcPostalAddress(Purpose, Description, UserDefinedPurpose, InternalLocation,
    //                  AddressLines 4, PostalBox, Town 6, Region 7, PostalCode 8, Country 9)
    // Exporters attach it to the site (SiteAddress 13) or to the building (BuildingAddress 11)
    const ref = (site?.[13] ?? '').match(/^#(\d+)$/) ?? (building?.[11] ?? '').match(/^#(\d+)$/)
    const address = ref ? entityById(text, ref[1], 'IFCPOSTALADDRESS') : null
    if (address) {
      const lines = strList(address[4])
      let town = str(address[6])
      let region = str(address[7])
      let postalCode = str(address[8])

      // Revit writes street, postal code and city one slot to the side: Town holds the street,
      // Region the postal code (digits only) and PostalCode the city. The state is then unknown.
      if (/^\d{4,5}$/.test(region) && postalCode !== '' && !/^\d+$/.test(postalCode)) {
        if (lines.length === 0 && town !== '') lines.push(town)
        ;[town, region, postalCode] = [postalCode, '', region]
      }

      put(result, 'street', lines.join(', '))
      put(result, 'postalCity', [postalCode, town].filter(Boolean).join(' '))
      put(result, 'stateCountry', [region, str(address[9])].filter(Boolean).join(', '))
    }
  } catch {
    // unreadable or foreign data: nothing to pre-fill
    return {}
  }

  return result
}

// Values the file carries in standard places fill the panel; our own saved set always wins
export function readProjectValues(bytes: Uint8Array, allowedIds: ReadonlySet<string>): SetupValues {
  const text = decodeBytes(bytes) // decoded once for both readers
  const native = readNativeFromText(text)
  const own = readSetupFromText(text, allowedIds)
  const result: SetupValues = {}

  for (const [id, value] of Object.entries(native)) {
    if (allowedIds.has(id)) result[id] = value
  }

  return { ...result, ...own }
}
