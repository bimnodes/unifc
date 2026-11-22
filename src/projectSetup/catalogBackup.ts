// P1-05c — the copy of the original that is offered before an old file is rewritten in place (decision D-5 b, spec M-01, AC-04).
//
// A file written before P1-05 carries catalog groups without a stable identity. The first time its catalog is rewritten in place, the person is offered a copy of the file as it is
// on disk, with its fingerprint, and the write waits for the answer. Nothing here touches a file or the screen: the editor asks and downloads, these functions only decide and name.
// «Save as» and «download» never overwrite the original, so they need no copy.

import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { entities } from './ifcStructure.ts'

// What the new writer leaves in Description (P1-05a/b): the stable id. A file written before holds the position of the node instead («410.0.3»).
const STABLE_ID = /^hlsk\.\d+$/

// True when this write would rewrite catalog groups that carry no stable identity: the file is an old one and its original is worth keeping.
export function needsOriginalCopy(diskBytes: Uint8Array, willRewriteCatalog: boolean): boolean {
  if (!willRewriteCatalog) return false
  const text = decodeForReading(diskBytes)
  if (!text.includes('unifc:hlsk')) return false
  return entities(text, 'IFCGROUP').some(({ args }) => str(args[4]) === 'unifc:hlsk' && !STABLE_ID.test(str(args[3])))
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

// `<name>.original-<yyyymmdd>-<first 8 of the fingerprint>.ifc`: the name alone says which file it is a copy of, when, and which bytes
export function originalCopyName(fileName: string, hash: string, now: Date): string {
  const base = fileName.replace(/[.]ifc$/i, '')
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  return `${base}.original-${day}-${hash.slice(0, 8)}.ifc`
}
