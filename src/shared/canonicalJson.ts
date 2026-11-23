// P1-04a — Canonical JSON: the same value always gives the same bytes, so the same hash.
//
// Rules (a strict subset of RFC 8785 / JCS, with no surprises):
//  - Object keys sorted by UTF-16 code units, at every depth. Arrays keep their order.
//  - No whitespace. Strings and numbers are written as JSON.stringify writes them (JCS uses the same number format).
//  - Only plain data is accepted: null, booleans, finite numbers, strings, arrays, plain objects. Anything else
//    (undefined, NaN, Infinity, bigint, functions, symbols, Date, Map, class instances, cycles, sparse arrays) is an
//    error, never silently dropped or rewritten: a hash must not depend on what a serializer decided to forget.
//  - Lone surrogates in strings are refused (they have no UTF-8 form).

export class CanonicalJsonError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CanonicalJsonError'
  }
}

const isPlainObject = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value) as unknown
  return proto === Object.prototype || proto === null
}

const wellFormed = (text: string): boolean => {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false
      i++
    } else if (code >= 0xdc00 && code <= 0xdfff) return false
  }
  return true
}

function write(value: unknown, path: string, seen: object[]): string {
  if (value === null) return 'null'
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false'
    case 'number':
      if (!Number.isFinite(value)) throw new CanonicalJsonError(`${path}: ${String(value)} is not allowed`)
      return JSON.stringify(value)
    case 'string':
      if (!wellFormed(value)) throw new CanonicalJsonError(`${path}: the text has a lone surrogate`)
      return JSON.stringify(value)
    case 'object':
      break
    default:
      throw new CanonicalJsonError(`${path}: a ${typeof value} is not allowed`)
  }

  const object = value as object
  if (seen.includes(object)) throw new CanonicalJsonError(`${path}: circular reference`)
  seen.push(object)

  let text: string
  if (Array.isArray(object)) {
    const parts: string[] = []
    for (let i = 0; i < object.length; i++) {
      if (!(i in object)) throw new CanonicalJsonError(`${path}[${i}]: sparse array`)
      parts.push(write(object[i], `${path}[${i}]`, seen))
    }
    text = `[${parts.join(',')}]`
  } else {
    if (!isPlainObject(object)) throw new CanonicalJsonError(`${path}: only plain objects are allowed`)
    const record = object as Record<string, unknown>
    const keys = Object.keys(record).sort()
    for (const key of keys) {
      if (!wellFormed(key)) throw new CanonicalJsonError(`${path}: a key has a lone surrogate`)
    }
    text = `{${keys.map(key => `${JSON.stringify(key)}:${write(record[key], `${path}.${key}`, seen)}`).join(',')}}`
  }

  seen.pop()
  return text
}

export const canonicalize = (value: unknown): string => write(value, '$', [])

export const canonicalBytes = (value: unknown): Uint8Array => new TextEncoder().encode(canonicalize(value))

// Whether `text` is exactly the canonical form of what it says (used to refuse hand-edited or foreign files)
export function isCanonical(text: string): boolean {
  try {
    return canonicalize(JSON.parse(text)) === text
  } catch {
    return false
  }
}
