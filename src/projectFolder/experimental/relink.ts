// P1-06c.1 — EXPERIMENTAL zone. Matching a file the person chose with a resource of a package that is pending or that the store lost (plan P1-06c §3.2).
//
// A NAME DOES NOT PROVE THE CONTENT. The verdict is about content, and it has three values, never two:
//   verified      the resource has a reliable reference hash (SHA-256 of the package, checked when it was imported) and the file reproduces it
//   mismatch      reliable hash, and the file does NOT reproduce it: this is not that file; it is never associated
//   unverifiable  there is NO reliable hash (every pending resource: it never had bytes in the package): the file is associated only after the person confirms, knowing that
//                 nothing can show it is the same content. It is never called «verified», and nothing is verified retrospectively.
// Associating a file never writes the IFC: page, scale, offset and the reference (`referenceId`, `identification`) are in the IFC and do not change; only the file goes to the
// browser store, under the name the editor looks for (the REFERENCE's name), with its provenance in the record.

import { MAX_LINKED_COPY, PLAN_PERSIST_BUDGET } from '../../newProject/underlay/planStore.ts'
import type { PackageResource } from '../storage/packageFormat.ts'
import { sha256 } from '../storage/sha256.ts'
import type { PlanStoreAccess } from './planStoreAccess.ts'
import { mimeTypeOf } from './planStoreAccess.ts'
import type { StoreTarget } from './restorePlan.ts'

export type RelinkReason = 'different-name' | 'empty-file' | 'no-reference-hash'
export interface RelinkVerdict {
  status: 'verified' | 'mismatch' | 'unverifiable'
  reasons: RelinkReason[]
  candidateSha256: string
  // The hash the reference promised; null when there is none
  expectedSha256: string | null
}

export async function judgeRelink(resource: PackageResource, candidate: { name: string; bytes: Uint8Array }): Promise<RelinkVerdict> {
  const candidateSha256 = await sha256(candidate.bytes)
  const expectedSha256 = resource.status === 'included' && resource.sha256 ? resource.sha256 : null
  const reasons: RelinkReason[] = []
  if (candidate.name !== resource.name) reasons.push('different-name')
  if (candidate.bytes.length === 0) reasons.push('empty-file')
  if (expectedSha256 === null) return { status: 'unverifiable', reasons: ['no-reference-hash', ...reasons], candidateSha256, expectedSha256 }
  return { status: expectedSha256 === candidateSha256 ? 'verified' : 'mismatch', reasons, candidateSha256, expectedSha256 }
}

export type RelinkRefusal = 'mismatch' | 'needs-confirmation' | 'empty-file' | 'name-shared' | 'no-browser-store' | 'store-has-different-file' | 'store-unavailable' | 'write-failed' | 'verify-failed'
export type RelinkResult = { ok: true; verification: 'verified' | 'user-confirmed'; status: 'written' | 'exists' } | { ok: false; refusal: RelinkRefusal; message: string }

// This path persists a full copy, so the existing copy budgets apply to the resource kind.
export async function readRelinkFile(resource: PackageResource, file: Pick<File, 'size' | 'arrayBuffer'>): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; cause: 'too-large' | 'unreadable'; maxMiB: string }> {
  const max = resource.kind === 'plan' ? PLAN_PERSIST_BUDGET : MAX_LINKED_COPY
  const maxMiB = String(max / (1024 * 1024))
  if (storeTargetOf(resource) === null || !Number.isSafeInteger(file.size) || file.size < 0) return { ok: false, cause: 'unreadable', maxMiB }
  if (file.size > max) return { ok: false, cause: 'too-large', maxMiB }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.length === file.size) return { ok: true, bytes }
  } catch {
    // Stale or inaccessible File snapshots cannot be associated.
  }
  return { ok: false, cause: 'unreadable', maxMiB }
}

export const storeTargetOf = (resource: PackageResource): StoreTarget | null => (resource.kind === 'plan' ? 'plan' : resource.kind === 'linked-model' ? 'linked-model' : null)

// Associates the chosen file with the resource, if the verdict allows it. `confirmed`: the person said yes after seeing the verdict (only an `unverifiable` verdict needs it).
// Never overwrites: if the store already holds a different file under the name (for example the other reference of a name that two floors share) the answer is a refusal that
// says so, and the file stays with the person.
export async function applyRelink(
  access: PlanStoreAccess,
  projectId: string,
  resource: PackageResource,
  candidate: { name: string; bytes: Uint8Array },
  verdict: RelinkVerdict,
  // `siblings`: EVERY resource of the package (so a name shared by several references is noticed) · `confirmed`: the person said yes after seeing the verdict ·
  // `acceptSharedName`: the person chose, expressly, to give this file to the name that several references share
  options: { siblings: readonly PackageResource[]; confirmed?: boolean; acceptSharedName?: boolean }
): Promise<RelinkResult> {
  const target = storeTargetOf(resource)
  if (!target) return { ok: false, refusal: 'no-browser-store', message: 'this kind of file has no store in the browser: keep the file where it is' }
  // The verdict is recomputed from the bytes in hand: a verdict made for other bytes is not honoured
  const fresh = await judgeRelink(resource, candidate)
  if (fresh.status !== verdict.status || fresh.candidateSha256 !== verdict.candidateSha256) return { ok: false, refusal: 'mismatch', message: 'the file is not the one the verdict was made for' }
  // An empty file is never taken on someone's say-so; the one case that is fine is an empty file that reproduces the reliable hash of an empty resource
  if (fresh.reasons.includes('empty-file') && fresh.status !== 'verified') return { ok: false, refusal: 'empty-file', message: 'an empty file is never associated' }
  if (fresh.status === 'mismatch') return { ok: false, refusal: 'mismatch', message: 'the file does not reproduce the SHA-256 of the resource: it is not that file' }
  if (fresh.status === 'unverifiable' && options.confirmed !== true) return { ok: false, refusal: 'needs-confirmation', message: 'nothing can show that this file is the same content: the person has to confirm it' }

  // The browser store keeps one file per NAME and the editor shows it for every reference with that name: a name shared by several references is only given to a file when the
  // person says so, expressly
  // (a PLAN is no longer kept by name: its record is (Identification, hash), so a name shared by several references is no obstacle for plans, only for the linked model)
  const sharing = target === 'plan' ? [] : options.siblings.filter(other => other.referenceId !== resource.referenceId && storeTargetOf(other) === target && other.name === resource.name)
  if (sharing.length > 0 && options.acceptSharedName !== true) {
    return { ok: false, refusal: 'name-shared', message: `${sharing.length + 1} references share this name and the store keeps one file per name: the editor would show this file for all of them; the person has to choose it expressly` }
  }

  const verification = fresh.status === 'verified' ? 'verified' : 'user-confirmed'
  const put = await access.putIfAbsent(projectId, {
    target,
    identification: resource.identification,
    // The name of the reference, not the name of the chosen file
    name: resource.name,
    bytes: candidate.bytes,
    type: mimeTypeOf(resource.name),
    provenance: { origin: 'relink', verification, sha256: fresh.candidateSha256, referenceId: resource.referenceId, identification: resource.identification, candidateName: candidate.name, expectedSha256: fresh.expectedSha256, ...(sharing.length > 0 ? { sharedNameWith: sharing.map(other => other.referenceId) } : {}) },
  })
  if (!put.ok) return { ok: false, refusal: put.code === 'unavailable' ? 'store-unavailable' : 'write-failed', message: put.message }
  const back = await access.read(projectId, target, resource.name, { identification: resource.identification, sha256: fresh.candidateSha256 })
  if (!back.ok || !back.found) return { ok: false, refusal: 'verify-failed', message: 'the file could not be read back from the store' }
  if (back.sha256 === fresh.candidateSha256) return { ok: true, verification, status: put.status }
  return { ok: false, refusal: 'store-has-different-file', message: 'the store already holds another file under that name (it is never overwritten): only one reference per name can be stored until the plan identity is fixed' }
}
