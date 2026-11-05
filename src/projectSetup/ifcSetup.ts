// Reads and writes the Project setup values inside an IFC (STEP) file.
//
// Values live in one IfcPropertySet named PSET_NAME, attached to the IfcProject, with one
// IfcPropertySingleValue(IfcText) per filled field. The file is edited as text instead of being
// re-serialised through web-ifc: every byte we do not touch stays exactly as the author wrote it,
// and the same lines are valid in IFC2x3 and IFC4.

export const PSET_NAME = 'Pset_UniFC_ProjectSetup'

export type SetupValues = Record<string, string>

// A STEP statement up to its ';' (a ';' inside a quoted string does not end it)
const STATEMENT = String.raw`(?:[^;']|'(?:[^']|'')*')*;`

// Bytes <-> text one-to-one, so encodings we do not understand survive a round trip unchanged
const decodeBytes = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

function encodeText(text: string): Uint8Array {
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
    /\\X2\\((?:[0-9A-Fa-f]{4})+)\\X0\\|\\X\\([0-9A-Fa-f]{2})|''|\\\\/g,
    (match, wide: string | undefined, narrow: string | undefined) => {
      if (wide) {
        return wide
          .match(/.{4}/g)!
          .map(hex => String.fromCharCode(parseInt(hex, 16)))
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
  const pattern = new RegExp(String.raw`#(\d+)\s*=\s*IFCPROPERTYSET\s*\(` + STATEMENT, 'gi')

  for (const match of text.matchAll(pattern)) {
    if (match[0].includes(`'${PSET_NAME}'`)) return { id: match[1], statement: match[0] }
  }

  return null
}

export function readSetup(bytes: Uint8Array, allowedIds: ReadonlySet<string>): SetupValues {
  const result: SetupValues = {}

  try {
    const text = decodeBytes(bytes)
    const pset = findPset(text)
    if (!pset) return result

    const wanted = new Set(propertyIds(pset.statement))
    const pattern =
      /#(\d+)\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(\s*'((?:[^']|'')*)'\s*,\s*(?:\$|'(?:[^']|'')*')\s*,\s*IFCTEXT\s*\(\s*'((?:[^']|'')*)'\s*\)/gi

    for (const match of text.matchAll(pattern)) {
      if (!wanted.has(`#${match[1]}`)) continue

      const name = decodeStepString(match[2])
      if (allowedIds.has(name)) result[name] = decodeStepString(match[3])
    }
  } catch {
    // unreadable or foreign data: behave like a file without setup
    return {}
  }

  return result
}

export function writeSetup(
  bytes: Uint8Array,
  values: SetupValues,
  newGuid: () => string
): Uint8Array {
  let text = decodeBytes(bytes)

  const project = text.match(/#(\d+)\s*=\s*IFCPROJECT\s*\(\s*'[^']*'\s*,\s*(#\d+|\$)/i)

  if (!project || text.lastIndexOf('ENDSEC;') < 0) {
    throw new Error('No IfcProject found in the IFC file')
  }

  // Replace a previous set entirely: its properties, the set and the relation pointing at it
  const old = findPset(text)

  if (old) {
    for (const ref of propertyIds(old.statement)) {
      const property = new RegExp(
        String.raw`#${ref.slice(1)}\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(` + STATEMENT + String.raw`\s*`,
        'i'
      )
      text = text.replace(property, '')
    }

    text = text.replace(old.statement, '')

    const relation = new RegExp(String.raw`#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
    const pointsAtOld = new RegExp(`#${old.id}(?!\\d)`)
    text = text.replace(relation, rel => (pointsAtOld.test(rel) ? '' : rel))
  }

  const entries = Object.entries(values).filter(([, value]) => value.trim() !== '')
  if (entries.length === 0) return encodeText(text)

  let maxId = 0
  for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) maxId = Math.max(maxId, Number(match[1]))

  const owner = project[2]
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
    `#${++maxId}=IFCRELDEFINESBYPROPERTIES('${newGuid()}',${owner},$,$,(#${project[1]}),#${psetId});`
  )

  const end = text.lastIndexOf('ENDSEC;')
  text = `${text.slice(0, end)}${lines.join('\n')}\n${text.slice(end)}`

  return encodeText(text)
}
