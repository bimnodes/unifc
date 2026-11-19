// P1-04e-1 — How the IFC that is open relates to what a folder holds: evidence for the person who confirms a binding, never a decision.
//
// The IFC carries no folder identity (its bytes are kept exact), so the only link between it and a folder is its content: if its SHA-256 is that of a
// version in the folder's chain, it IS that version. This is a pure function of the IFC bytes and a `recover` report, called only on an explicit
// action (never in the background): it hashes the bytes it is given, up to the version store's limit, and reads nothing from any folder.
//
// It is conservative. It only says "this is HEAD" or "this is a version of the official history" when ALL of this holds: the diagnosis is complete,
// the chain is verified, HEAD is official, and the version is that very commit (or one of its ancestors) with its own chain intact. Anything else is
// reported as what it is, never as HEAD or as official history:
//
//   is-head                  the OFFICIAL commit itself
//   older-version            an ancestor of the official commit: the folder has newer versions
//   unpublished-commit       a commit that was written and is NOT official: `pending` (the child of the official commit that a cut save left; HEAD
//                            does not point at it) or `no-official-head` (HEAD is not official at all: the interrupted first save, or any state
//                            where no version is published). Whatever its generation, it is not HEAD and not part of the official history.
//   outside-official-history a valid commit with an intact chain that is neither the official one, nor an ancestor of it, nor pending (another
//                            branch, an orphan)
//   in-folder-unverified     its hash is that of a commit, but the diagnosis is incomplete, the chain was not verified ('head' mode) or that
//                            version's chain is broken: not evidence enough to say anything else
//   not-in-folder            not among the versions of the folder
//   too-large                over the store's limit: neither hashed nor compared

import { DEFAULT_MAX_BLOB_BYTES } from '../storage/blobStore.ts'
import type { RecoverReport, VersionDiagnosis } from '../storage/recover.ts'
import { sha256 } from '../storage/sha256.ts'

export type IfcRelation =
  | { relation: 'is-head'; generation: number }
  | { relation: 'older-version'; generation: number; headGeneration: number }
  | { relation: 'unpublished-commit'; generation: number; reason: 'pending' | 'no-official-head' }
  | { relation: 'outside-official-history'; generation: number }
  | { relation: 'in-folder-unverified'; generation: number }
  | { relation: 'not-in-folder' }
  | { relation: 'too-large'; size: number; limit: number }

const newest = (versions: VersionDiagnosis[]) => [...versions].sort((a, b) => b.generation - a.generation)[0]

export async function relateIfc(ifc: Uint8Array, report: RecoverReport, limit: number = DEFAULT_MAX_BLOB_BYTES): Promise<IfcRelation> {
  if (ifc.length > limit) return { relation: 'too-large', size: ifc.length, limit }
  const hash = await sha256(ifc)
  const matches = report.versions.filter(version => version.ifc.hash === hash && version.ifc.size === ifc.length)
  if (matches.length === 0) return { relation: 'not-in-folder' }

  // Without a complete diagnosis and a verified chain nothing is claimed
  const trusted = report.complete && report.chainVerified
  const intact = trusted ? matches.filter(version => version.chain === 'intact') : []
  if (intact.length === 0) return { relation: 'in-folder-unverified', generation: newest(matches).generation }

  const head = report.head
  if (head.state !== 'official' || head.commitId === null || head.generation === null) {
    // Nothing is official: whatever was written is not published
    return { relation: 'unpublished-commit', generation: newest(intact).generation, reason: 'no-official-head' }
  }

  // The official commit and its ancestors, by parent
  const byId = new Map(report.versions.map(version => [version.commitId, version]))
  const history = new Set<string>()
  for (let id: string | null = head.commitId; id !== null && !history.has(id); id = byId.get(id)?.parent ?? null) history.add(id)
  const pending = new Set(head.pending.map(item => item.id))

  const official = intact.find(version => version.commitId === head.commitId)
  if (official) return { relation: 'is-head', generation: official.generation }
  const ancestors = intact.filter(version => history.has(version.commitId))
  if (ancestors.length > 0) return { relation: 'older-version', generation: newest(ancestors).generation, headGeneration: head.generation }
  const unpublished = intact.filter(version => pending.has(version.commitId))
  if (unpublished.length > 0) return { relation: 'unpublished-commit', generation: newest(unpublished).generation, reason: 'pending' }
  return { relation: 'outside-official-history', generation: newest(intact).generation }
}
