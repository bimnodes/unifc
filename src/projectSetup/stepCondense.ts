// Reads a STEP (ISO 10303-21) file that is too big to hold as one JS string (browsers cap a string
// at about 512 MB) and keeps only the statements the readers need. A 1+ GB IFC is mostly geometry
// (points, loops, faces) that the project panels never look at, so the kept text stays small.
//
// The bytes are decoded in chunks. Every byte is one character (see decodeBytes), so a chunk can
// end anywhere: the unfinished statement at its end is carried over to the next chunk.

export const CHUNK_BYTES = 32 * 1024 * 1024

// Characters of a statement shown to `keep`: enough for "#12=IFCTYPE('guid',#5,'name'"
const HEAD = 200

export function condenseStep(
  bytes: Uint8Array,
  decode: (chunk: Uint8Array) => string,
  keep: (head: string) => boolean,
  chunkBytes = CHUNK_BYTES
): string {
  const kept: string[] = []
  let carry = ''

  for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
    const text = carry + decode(bytes.subarray(offset, Math.min(offset + chunkBytes, bytes.length)))
    let position = 0
    // Quotes are consumed once, front to back: searching again from every statement would rescan
    // the whole chunk when (as in geometry) there is no quote for megabytes
    let quote = text.indexOf("'")
    let inString = false

    for (;;) {
      let end = text.indexOf(';', position)

      // A ';' inside a quoted string does not end the statement
      while (end >= 0) {
        while (quote >= 0 && quote < end) {
          inString = !inString
          quote = text.indexOf("'", quote + 1)
        }
        if (!inString) break
        end = text.indexOf(';', end + 1)
      }
      if (end < 0) break

      if (keep(text.slice(position, Math.min(end + 1, position + HEAD)))) {
        kept.push(text.slice(position, end + 1).trim())
      }
      position = end + 1
    }

    carry = text.slice(position)
  }

  // Whatever follows the last ';' (normally just whitespace)
  if (carry.trim() !== '') kept.push(carry.trim())
  return kept.join('\n')
}
