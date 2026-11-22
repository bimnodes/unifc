// Reads and writes the Project setup values inside an IFC (STEP) file.
//
// Values live in one IfcPropertySet named PSET_NAME, attached to the IfcProject, with one
// IfcPropertySingleValue(IfcText) per filled field. The file is edited as text instead of being
// re-serialised through web-ifc: every byte we do not touch stays exactly as the author wrote it,
// and the same lines are valid in IFC2x3 and IFC4.

import { SETUP_FIELD_IDS } from './fields.ts'
import { guidsOfOldSet, reuseGuids } from './psetIdentity.ts'
import { condenseFile, condenseStep } from './stepCondense.ts'
import { UNIT_PROPERTY, UNITS_PSET } from './units.ts'

// The set of the view settings (ifcViews.ts) and the start of its property names, kept when reading a huge file
const VIEWS_PSET_NAME = 'Pset_UniFC_ViewSettings'
import { AT_START, STATEMENT, findEntity, splitArgs, statementEnd } from './stepText.ts'

const UNIT_PROPERTY_NAMES = new Set(Object.values(UNIT_PROPERTY))

export const PSET_NAME = 'Pset_UniFC_ProjectSetup'

export type SetupValues = Record<string, string>

// Bytes <-> text one-to-one, so encodings we do not understand survive a round trip unchanged.
// The browser's 'windows-1252' decoder is native and fast (a 250 MB file in well under a second),
// but it maps bytes 0x80-0x9F to other characters ('€', '…'): those are mapped back afterwards.
const WINDOWS_1252 = new TextDecoder('windows-1252')
const REMAPPED = /[-Ā-￿]/

export function decodeBytes(bytes: Uint8Array): string {
  const text = WINDOWS_1252.decode(bytes)
  if (!REMAPPED.test(text)) return text

  const back = new Map<string, string>()
  for (let code = 0x80; code <= 0x9f; code++) {
    back.set(WINDOWS_1252.decode(Uint8Array.of(code)), String.fromCharCode(code))
  }

  return text.replace(/[-Ā-￿]/g, char => back.get(char) ?? char)
}

// Files up to this size are read whole; bigger ones would not fit in a JS string (limit ~512 MB)
export const WHOLE_FILE_LIMIT = 256 * 1024 * 1024

const READ_TYPES = new Set([
  'IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCSPACE', 'IFCPOSTALADDRESS',
  'IFCOWNERHISTORY', 'IFCRELAGGREGATES', 'IFCRELCONTAINEDINSPATIALSTRUCTURE',
  'IFCDOCUMENTINFORMATION', 'IFCDOCUMENTREFERENCE',
  // The length unit, to read a model's floor heights in metres
  'IFCUNITASSIGNMENT', 'IFCSIUNIT', 'IFCCONVERSIONBASEDUNIT', 'IFCMEASUREWITHUNIT',
])

// Statements the read-only panels (setup, structure, objects, documents) need; geometry is not one
function keepForReading(head: string): boolean {
  const match = /^\s*#\d+\s*=\s*([A-Za-z0-9_]+)/.exec(head)
  if (!match) return true // header, ENDSEC...

  const type = match[1].toUpperCase()
  if (READ_TYPES.has(type) || type.endsWith('TYPE') || type.endsWith('STYLE')) return true
  if (type === 'IFCPROPERTYSET') return head.includes(PSET_NAME) || head.includes(UNITS_PSET) || head.includes(VIEWS_PSET_NAME)

  if (type === 'IFCPROPERTYSINGLEVALUE') {
    const name = /\(\s*'((?:[^']|'')*)'/.exec(head.slice(match[0].length))
    return name !== null && (SETUP_FIELD_IDS.has(decodeStepString(name[1])) || UNIT_PROPERTY_NAMES.has(name[1]) || /^(Default|View)\./.test(name[1]))
  }

  return false
}

const readingCache = new WeakMap<Uint8Array, string>()

// Text for the read-only readers. Small files: the whole file. Big files: only the statements the
// readers use (never write this text back to disk: it is not the file). Cached per file.
export function decodeForReading(bytes: Uint8Array): string {
  if (bytes.length <= WHOLE_FILE_LIMIT) return decodeBytes(bytes)

  let text = readingCache.get(bytes)
  if (text === undefined) {
    text = condenseStep(bytes, decodeBytes, keepForReading)
    readingCache.set(bytes, text)
  }
  return text
}

// The readers' view of a file too big to open whole: only the statements they use, as bytes
// (readable by every read function; NEVER a file to save, it is not the whole file)
export async function condenseForReading(file: Blob): Promise<Uint8Array> {
  return encodeText(await condenseFile(file, decodeBytes, keepForReading))
}

export function encodeText(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)

  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff

  return bytes
}

// ISO 10303-21 strings are ASCII: everything else is written as \X2\<UTF-16 hex>\X0\
export function encodeStepString(value: string): string {
  let out = ''
  let run = ''

  const flush = () => {
    if (run) out += '\\X2\\' + run + '\\X0\\'
    run = ''
  }

  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)

    if (code >= 32 && code <= 126) {
      flush()
      const char = value[i]
      out += char === "'" ? "''" : char === '\\' ? '\\\\' : char
    } else {
      run += code.toString(16).toUpperCase().padStart(4, '0')
    }
  }

  flush()
  return out
}

export function decodeStepString(value: string): string {
  return value.replace(
    /\\X2\\((?:[0-9A-Fa-f]{4})+)\\X0\\|\\X4\\((?:[0-9A-Fa-f]{8})+)\\X0\\|\\X\\([0-9A-Fa-f]{2})|''|\\\\/g,
    (match, wide: string | undefined, astral: string | undefined, narrow: string | undefined) => {
      if (wide) {
        return wide
          .match(/.{4}/g)!
          .map(hex => String.fromCharCode(parseInt(hex, 16)))
          .join('')
      }
      if (astral) {
        return astral
          .match(/.{8}/g)!
          .map(hex => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
          .join('')
      }
      if (narrow) return String.fromCharCode(parseInt(narrow, 16))
      return match === "''" ? "'" : '\\'
    }
  )
}

function propertyIds(psetStatement: string): string[] {
  const list = psetStatement.match(/\(((?:\s*#\d+\s*,?)+)\s*\)\s*\)\s*;\s*$/)
  if (!list) return []

  return list[1].match(/#\d+/g) ?? []
}

function findPset(text: string): { id: string; statement: string } | null {
  const mark = `'${PSET_NAME}'`
  const at = text.lastIndexOf(mark)
  if (at < 0) return null // the file never had our set: no scan needed

  // Fast path: the set this app wrote sits at the end of the file
  const type = text.lastIndexOf('IFCPROPERTYSET(', at)
  if (type >= 0) {
    const head = /#(\d+)\s*=\s*$/.exec(text.slice(Math.max(0, type - 24), type))
    const end = head ? statementEnd(text, type + 15) : -1

    if (head && end > at) {
      return { id: head[1], statement: text.slice(type - head[0].length, end) }
    }
  }

  const pattern = new RegExp(AT_START + String.raw`#(\d+)\s*=\s*IFCPROPERTYSET\s*\(` + STATEMENT, 'gi')

  for (const match of text.matchAll(pattern)) {
    if (match[0].includes(mark)) return { id: match[1], statement: match[0] }
  }

  return null
}

export function readSetup(bytes: Uint8Array, allowedIds: ReadonlySet<string>): SetupValues {
  return readSetupFromText(decodeForReading(bytes), allowedIds)
}

const PROPERTY =
  /#(\d+)\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(\s*'((?:[^']|'')*)'\s*,\s*(?:\$|'(?:[^']|'')*')\s*,\s*IFCTEXT\s*\(\s*'((?:[^']|'')*)'\s*\)/i

export function readSetupFromText(text: string, allowedIds: ReadonlySet<string>): SetupValues {
  const result: SetupValues = {}

  try {
    const pset = findPset(text)
    if (!pset) return result

    const wanted = propertyIds(pset.statement)
    const found: RegExpExecArray[] = []

    // Fast path: look each property up by id, from the end of the file
    for (const ref of wanted) {
      const entity = findEntity(text, 'IFCPROPERTYSINGLEVALUE', ref.slice(1), true)
      const match = entity ? PROPERTY.exec(entity.statement) : null
      if (!match) break
      found.push(match)
    }

    // Unusual formatting: one scan over the whole file
    if (found.length < wanted.length) {
      found.length = 0
      const ids = new Set(wanted)
      for (const match of text.matchAll(new RegExp(PROPERTY.source, 'gi'))) {
        if (ids.has(`#${match[1]}`)) found.push(match)
      }
    }

    for (const match of found) {
      const name = decodeStepString(match[2])
      if (allowedIds.has(name)) result[name] = decodeStepString(match[3])
    }
  } catch {
    // unreadable or foreign data: behave like a file without setup
    return {}
  }

  return result
}

// O1 — Removing an earlier set used to be a chain of `text.replace(...)`, each one a full copy of the (up to hundreds of MB) text. `Cuts` collects the ranges to remove
// from the ORIGINAL text and `apply()` builds the result once. A search that ran on the already-shortened text of the old chain gives the same answer on the original
// text as long as nothing it looks at touches a range already cut; every place where that cannot be promised throws `Irregular` and the caller runs the old chain
// unchanged (kept below as `...Stepwise`), so the bytes are the same either way. What is checked, per range added:
//  - it does not overlap a range already cut (a second look at something already removed: shared entities, duplicate sets);
//  - the text before it, white space aside, ends with ';' (or it is the start of the file): it begins a statement, so cutting it cannot join the two halves of another one
//    and no later `(?<![^;\s])` test changes its answer once the range is gone;
//  - it holds an even number of quotes, so the string state of any later scan across that point does not change;
//  - it does not end where a chain of touching ranges begins that is followed by white space (a `\s*` that kept going in the shortened text).
export class Irregular extends Error {}

export class Cuts {
  private readonly ranges: Array<[number, number]> = []
  private readonly source: string

  constructor(source: string) {
    this.source = source
  }

  // The range [start, end) of the original text must not touch anything already cut
  free(start: number, end: number): void {
    for (const [from, to] of this.ranges) {
      if (start < to && from < end) throw new Irregular()
    }
  }

  add(start: number, end: number): void {
    this.free(start, end)
    // The text before the range, white space aside, must end a statement (';') or be the start of the file: a range that begins in the middle of a statement would join
    // its two halves once cut (`#104 ` + `=IFCSIUNIT(...)` is a new statement), and a search of the old chain on the shortened text would find what the original does not have
    let before = start
    while (before > 0 && /\s/.test(this.source[before - 1])) before--
    if (before > 0 && this.source[before - 1] !== ';') throw new Irregular()

    let quotes = 0
    for (let at = this.source.indexOf("'", start); at >= 0 && at < end; at = this.source.indexOf("'", at + 1)) quotes++
    if (quotes % 2 !== 0) throw new Irregular()

    // A `\s*` that ended where cut ranges begin would have run on through them in the shortened text: follow the ranges that touch one after another
    let reach = end
    for (let next = this.ranges.find(([from]) => from === reach); next; next = this.ranges.find(([from]) => from === reach)) reach = next[1]
    if (reach !== end && reach < this.source.length && /\s/.test(this.source[reach])) throw new Irregular()
    this.ranges.push([start, end])
  }

  apply(): string {
    if (this.ranges.length === 0) return this.source

    const parts: string[] = []
    let at = 0
    for (const [from, to] of [...this.ranges].sort((a, b) => a[0] - b[0])) {
      parts.push(this.source.slice(at, from))
      at = to
    }
    parts.push(this.source.slice(at))
    return parts.join('')
  }
}

// The same removal as `removeRelationStepwise`, as ranges of the original text added to `cuts`
function cutRelation(source: string, cuts: Cuts, psetId: string): void {
  const needle = `,#${psetId});`
  let broke = false

  for (let limit = source.length; limit >= 0; ) {
    const at = source.lastIndexOf(needle, limit)
    if (at < 0) break
    cuts.free(at, at + needle.length)

    const type = source.lastIndexOf('IFCRELDEFINESBYPROPERTIES(', at)
    const head = type < 0 ? null : /#\d+\s*=\s*$/.exec(source.slice(Math.max(0, type - 24), type))
    const end = head ? statementEnd(source, type + 26) : -1

    if (!head || end !== at + needle.length) {
      if (head) cuts.free(type - head[0].length, end < 0 ? source.length : Math.max(end, at + needle.length))
      broke = true
      break
    }

    let next = at + needle.length
    while (next < source.length && /\s/.test(source[next])) next++
    cuts.add(type - head[0].length, next)
    limit = at - 1
  }

  if (!broke) return

  // Unusual formatting: scan every relation
  const relation = new RegExp(AT_START + String.raw`#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
  const pointsAtOld = new RegExp(`#${psetId}(?![0-9])`)
  for (const match of source.matchAll(relation)) {
    cuts.free(match.index, match.index + match[0].length)
    if (pointsAtOld.test(match[0])) cuts.add(match.index, match.index + match[0].length)
  }
}

// Removes every IFCRELDEFINESBYPROPERTIES that ends with `,#<psetId>);` (our relation)
function removeRelationStepwise(text: string, psetId: string): string {
  const needle = `,#${psetId});`
  let out = text

  while (out.includes(needle)) {
    const at = out.lastIndexOf(needle)
    const type = out.lastIndexOf('IFCRELDEFINESBYPROPERTIES(', at)
    const head = type < 0 ? null : /#\d+\s*=\s*$/.exec(out.slice(Math.max(0, type - 24), type))

    if (!head || statementEnd(out, type + 26) !== at + needle.length) break

    let end = at + needle.length
    while (end < out.length && /\s/.test(out[end])) end++
    out = out.slice(0, type - head[0].length) + out.slice(end)
  }

  if (!out.includes(needle)) return out

  // Unusual formatting: scan every relation
  const relation = new RegExp(AT_START + String.raw`#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
  const pointsAtOld = new RegExp(`#${psetId}(?![0-9])`)
  return out.replace(relation, rel => (pointsAtOld.test(rel) ? '' : rel))
}

type OldSet = { id: string; statement: string }

// The previous set of the project setup: its properties, the set and the relation pointing at it (the old chain of replacements, unchanged)
function removeSetupStepwise(source: string, old: OldSet): string {
  let text = source
  const ids = propertyIds(old.statement).map(ref => ref.slice(1))

  // One scan removes every property (a scan per property would be hundreds of passes)
  if (ids.length > 0) {
    const properties = new RegExp(String.raw`#(?:${ids.join('|')})\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
    const whole = text
    text = whole.replace(properties, (match, offset: number) =>
      offset === 0 || /[\s;]/.test(whole[offset - 1]) ? '' : match
    )
  }

  text = text.replace(old.statement, '')
  return removeRelationStepwise(text, old.id)
}

// O1: the same removal, with the result built once from ranges of the original text
function removeSetupCut(source: string, old: OldSet): string {
  const cuts = new Cuts(source)
  const ids = propertyIds(old.statement).map(ref => ref.slice(1))

  if (ids.length > 0) {
    const properties = new RegExp(String.raw`#(?:${ids.join('|')})\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
    for (const match of source.matchAll(properties)) {
      if (match.index === 0 || /[\s;]/.test(source[match.index - 1])) cuts.add(match.index, match.index + match[0].length)
    }
  }

  const at = source.indexOf(old.statement)
  if (at < 0) throw new Irregular()
  cuts.add(at, at + old.statement.length)
  cutRelation(source, cuts, old.id)
  return cuts.apply()
}

function removeSetup(source: string, old: OldSet): string {
  try {
    return removeSetupCut(source, old)
  } catch (error) {
    if (error instanceof Irregular) return removeSetupStepwise(source, old)
    throw error
  }
}

export function writeSetup(
  bytes: Uint8Array,
  values: SetupValues,
  newGuid: () => string
): Uint8Array {
  return encodeText(writeSetupText(decodeBytes(bytes), values, newGuid))
}

// Same as writeSetup on the decoded text (so callers chaining several edits decode only once)
export function writeSetupText(source: string, values: SetupValues, fresh: () => string): string {
  let text = source

  const project = findEntity(text, 'IFCPROJECT')
  const projectId = project?.statement.match(/^#(\d+)/)?.[1]
  const projectOwner = project ? splitArgs(project.statement)[1] : undefined

  if (!project || !projectId || !/^(#\d+|\$)$/.test(projectOwner ?? '') || text.lastIndexOf('ENDSEC;') < 0) {
    throw new Error('No IfcProject found in the IFC file')
  }

  // Replace a previous set entirely: its properties, the set and the relation pointing at it
  const old = findPset(text)
  // P1-05b′: the new set and its relation keep the GlobalId of the ones they replace
  const newGuid = old ? reuseGuids(guidsOfOldSet(text, old.statement, old.id), fresh) : fresh

  if (old) text = removeSetup(text, old)

  const entries = Object.entries(values).filter(([, value]) => value.trim() !== '')
  if (entries.length === 0) return text

  let maxId = 0
  for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) maxId = Math.max(maxId, Number(match[1]))

  // IFC2x3 requires an OwnerHistory on every rooted entity: borrow one if the project has none
  const fallbackOwner = findEntity(text, 'IFCOWNERHISTORY')?.statement.match(/^#(\d+)/)?.[1]
  const owner = projectOwner === '$' && fallbackOwner ? `#${fallbackOwner}` : projectOwner
  const lines: string[] = []
  const props: string[] = []

  for (const [name, value] of entries) {
    const id = ++maxId
    props.push(`#${id}`)
    lines.push(
      `#${id}=IFCPROPERTYSINGLEVALUE('${encodeStepString(name)}',$,IFCTEXT('${encodeStepString(value)}'),$);`
    )
  }

  const psetId = ++maxId
  lines.push(`#${psetId}=IFCPROPERTYSET('${newGuid()}',${owner},'${PSET_NAME}',$,(${props.join(',')}));`)
  lines.push(
    `#${++maxId}=IFCRELDEFINESBYPROPERTIES('${newGuid()}',${owner},$,$,(#${projectId}),#${psetId});`
  )

  const end = text.lastIndexOf('ENDSEC;')
  return `${text.slice(0, end)}${lines.join('\n')}\n${text.slice(end)}`
}

const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

// A title typed by the user, made safe to use as a file name on any OS
export function safeFileName(title: string, fallback = 'UniFC_Project'): string {
  const cleaned = [...title]
    .map(char => (char.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(char) ? '-' : char))
    .join('')
    .trim()
    .replace(/[. ]+$/, '')

  return cleaned === '' || RESERVED_NAMES.test(cleaned) ? fallback : cleaned
}
