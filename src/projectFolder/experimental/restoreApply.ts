// P1-06c.1 — EXPERIMENTAL zone. Doing what `planRestore` decided, and nothing else (ADR-P1-06-03). Only the `write` entries touch the store, each with «put if absent» and a read-back of
// its SHA-256; a file that turns out to be there already (another tab, a racing import) is compared, never overwritten; nothing is ever deleted. Whatever is not written is reported
// with its reason and stays in the package.

import type { PackageResource } from '../storage/packageFormat.ts'
import type { PlanStoreAccess } from './planStoreAccess.ts'
import { mimeTypeOf } from './planStoreAccess.ts'
import type { RestoreEntry, RestoreReason, StoreTarget } from './restorePlan.ts'

export type RestoreStatus = 'restored' | 'unchanged' | 'blocked' | 'no-store' | 'failed'
export interface RestoreOutcome {
  resource: PackageResource
  target: StoreTarget | null
  status: RestoreStatus
  reason?: RestoreReason | 'write-failed' | 'verify-failed' | 'store-unavailable'
}

export async function applyRestore(access: PlanStoreAccess, projectId: string, plan: readonly RestoreEntry[], options: { signal?: AbortSignal } = {}): Promise<RestoreOutcome[]> {
  const out: RestoreOutcome[] = []
  // What happened to the FIRST reference of each name: the others that carry the same file share its fate (a failed or blocked write is never reported as «unchanged»)
  const first = new Map<string, RestoreOutcome>()
  const remember = (entry: RestoreEntry, outcome: RestoreOutcome) => {
    if (entry.target && !entry.follows) first.set(`${entry.target}|${entry.resource.name}`, outcome)
    out.push(outcome)
  }
  for (const entry of plan) {
    const base = { resource: entry.resource, target: entry.target }
    if (entry.follows && entry.target) {
      const lead = first.get(`${entry.target}|${entry.resource.name}`)
      if (lead && lead.status !== 'restored' && lead.status !== 'unchanged') out.push({ ...base, status: lead.status, ...(lead.reason ? { reason: lead.reason } : {}) })
      else out.push({ ...base, status: 'unchanged' })
      continue
    }
    if (entry.action === 'no-store') out.push({ ...base, status: 'no-store' })
    else if (entry.action === 'unchanged') remember(entry, { ...base, status: 'unchanged' })
    else if (entry.action === 'blocked') remember(entry, { ...base, status: 'blocked', reason: entry.reason })
    else {
      const { resource } = entry
      if (options.signal?.aborted) {
        remember(entry, { ...base, status: 'failed', reason: 'write-failed' })
        continue
      }
      const put = await access.putIfAbsent(projectId, {
        target: entry.target as StoreTarget,
        name: resource.name,
        bytes: entry.bytes as Uint8Array,
        type: mimeTypeOf(resource.name),
        identification: resource.identification,
        provenance: { origin: 'package', verification: 'package-hash', sha256: resource.sha256 as string, referenceId: resource.referenceId, identification: resource.identification },
      })
      if (!put.ok) {
        remember(entry, { ...base, status: 'failed', reason: put.code === 'unavailable' ? 'store-unavailable' : 'write-failed' })
        continue
      }
      // Whatever the write said, the store decides: what is stored now must be exactly this file
      const back = await access.read(projectId, entry.target as StoreTarget, resource.name, { identification: resource.identification, sha256: resource.sha256 as string })
      if (!back.ok || !back.found) remember(entry, { ...base, status: 'failed', reason: 'verify-failed' })
      else if (back.sha256 === resource.sha256) remember(entry, { ...base, status: put.status === 'written' ? 'restored' : 'unchanged' })
      // Someone stored another file under that name between the plan and the write: it stays untouched and this one stays pending
      else remember(entry, { ...base, status: 'blocked', reason: put.status === 'exists' ? 'store-has-different-file' : 'verify-failed' })
    }
  }
  return out
}
