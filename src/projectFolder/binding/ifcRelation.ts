// P1-04e-1 — How the IFC that is open relates to what a folder holds: evidence for the person who confirms a binding, never a decision.
//
// The IFC carries no folder identity (its bytes are kept exact), so the only link between it and a folder is its content: if its SHA-256 is that of a
// version in the folder's chain, it IS that version. This is a pure function of the IFC bytes and a `recover` report, called only on an explicit
// action (never in the background): it hashes the bytes it is given, up to the version store's limit, and reads nothing from any folder.

import { DEFAULT_MAX_BLOB_BYTES } from '../storage/blobStore.ts'
import type { RecoverReport } from '../storage/recover.ts'
import { sha256 } from '../storage/sha256.ts'

export type IfcRelation =
  // the open IFC is exactly the official version, whose chain is verified
  | { relation: 'is-head'; generation: number }
  // it is exactly an older version of a verified chain: the folder has newer ones
  | { relation: 'older-version'; generation: number; headGeneration: number | null }
  // its hash is that of a commit, but that version's chain is not verified (a 'head' diagnosis, or a broken chain): not evidence enough
  | { relation: 'in-folder-unverified'; generation: number }
  // not among the versions of the folder: another copy, a diverged one, or another project
  | { relation: 'not-in-folder' }
  // over the store's limit: it is neither hashed nor compared
  | { relation: 'too-large'; size: number; limit: number }

export async function relateIfc(ifc: Uint8Array, report: RecoverReport, limit: number = DEFAULT_MAX_BLOB_BYTES): Promise<IfcRelation> {
  if (ifc.length > limit) return { relation: 'too-large', size: ifc.length, limit }
  const hash = await sha256(ifc)
  const matches = report.versions.filter(version => version.ifc.hash === hash && version.ifc.size === ifc.length)
  if (matches.length === 0) return { relation: 'not-in-folder' }

  // The newest version with this content (the same bytes can be saved again later)
  const verified = matches.filter(version => version.chain === 'intact').sort((a, b) => b.generation - a.generation)[0]
  if (verified) {
    const headGeneration = report.head.state === 'official' ? report.head.generation : null
    const newest = report.recoverable.reduce((most, version) => Math.max(most, version.generation), 0)
    const top = headGeneration ?? (newest > 0 ? newest : null)
    return top !== null && verified.generation >= top ? { relation: 'is-head', generation: verified.generation } : { relation: 'older-version', generation: verified.generation, headGeneration: top }
  }
  return { relation: 'in-folder-unverified', generation: matches.sort((a, b) => b.generation - a.generation)[0].generation }
}
