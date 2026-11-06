// Low-level helpers to find and cut STEP (ISO 10303-21) statements inside the text of an IFC file.
//
// Real files are tens or hundreds of MB, so looking an entity up must not mean running a regex over
// the whole text. The fast path jumps straight to `=IFCTYPE(` with indexOf (native speed); the regex
// scan only runs when the file is formatted in an unusual way (spaces around '=' or '(').

// A STEP statement up to its ';' (a ';' inside a quoted string does not end it)
export const STATEMENT = String.raw`(?:[^;']|'(?:[^']|'')*')*;`

// Start of a statement: not glued to the end of another token
export const AT_START = String.raw`(?<![^;\s])`

export interface Found {
  start: number
  statement: string
}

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

// Index just after the ';' that ends the statement running through `from`; -1 when it never ends
export function statementEnd(text: string, from: number): number {
  let inString = false

  for (let i = from; i < text.length; i++) {
    const char = text.charCodeAt(i)

    if (char === 39) inString = !inString // '
    else if (char === 59 && !inString) return i + 1 // ;
  }

  return -1
}

// The first entity of a type (or the one with a given id), with its position in the text.
// `fromEnd` searches backwards: the lines this app appends sit just before ENDSEC.
export function findEntity(text: string, type: string, id?: string, fromEnd = false): Found | null {
  const needle = id ? `#${id}=${type}(` : `=${type}(`
  let at = fromEnd ? text.lastIndexOf(needle) : text.indexOf(needle)

  while (at >= 0) {
    let start = at

    if (!id) {
      while (start > 0 && text.charCodeAt(start - 1) >= 48 && text.charCodeAt(start - 1) <= 57) start--
      start = start < at && text[start - 1] === '#' ? start - 1 : -1
    }

    if (start >= 0 && (start === 0 || /[\s;]/.test(text[start - 1]))) {
      const end = statementEnd(text, at + needle.length)
      if (end > 0) return { start, statement: text.slice(start, end) }
    }

    if (at === 0) break
    at = fromEnd ? text.lastIndexOf(needle, at - 1) : text.indexOf(needle, at + 1)
  }

  // Unusual formatting (or lower case): one regex scan, but only if the type is in the file at all
  // (`IFCBUILDING(` / `IFCBUILDING (`, not `IFCBUILDINGSTOREY(`)
  const present = [type, type.toLowerCase()].some(name => text.includes(`${name}(`) || text.includes(`${name} `))
  if (!present) return null

  const head = id ? `#${id}` : String.raw`#\d+`
  const pattern = new RegExp(AT_START + head + String.raw`\s*=\s*` + type + String.raw`\s*\(` + STATEMENT, 'i')
  const match = pattern.exec(text)
  return match ? { start: match.index, statement: match[0] } : null
}
