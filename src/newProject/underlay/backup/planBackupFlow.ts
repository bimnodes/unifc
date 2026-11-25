// D-C1 — creating the external backup and completing its verification. No screen, no browser API: the browser-specific parts (a folder written through a handle, downloads, files chosen again)
// come in through `VolumeSink` and `VolumeFile`.
//
// The sequence, one volume at a time: plan (inventory of the legacy plan records, refusing the set when any has no recoverable content) → build the volume (the records are read again and must
// still be what was planned) → hand it to the sink → when the sink can read it back from where it was stored, check that copy right away → drop it from memory → next volume. At the end the
// WHOLE set is read back and every record reassembled (the check that a restoration would work), and the live inventory must still have the digest the backup was planned with. Only then is the
// guarantee written. A sink that cannot read back (a download) leaves the set «written, not verified»: the person chooses the files again and `completeReselect` does the same checks.

import { canonicalBytes } from '../../../shared/canonicalJson.ts'
import { sha256 } from '../../../shared/sha256.ts'
import { buildVolume, planBackup, scanLegacy, unrecoverable, verifyBackup, verifyVolume, withSupplied, type BackupLimits, type InventoryEntry, type Manifest, type RecordSource, type SuppliedOriginal, type VolumeFile } from './planBackup.ts'
import { guaranteeFor, writeGuarantee, type Guarantee, type KeyValueStorage } from './planGuarantee.ts'

export interface VolumeSink {
  // Called once before anything is written; the sink may refuse (a dialog that was cancelled)
  start: (info: { backupId: string; count: number; names: string[] }) => Promise<'ok' | 'cancelled'>
  write: (index: number, name: string, bytes: Uint8Array) => Promise<'ok' | 'cancelled' | { failed: string }>
  // Reads a volume back from where it was stored. Absent: this sink cannot (a download cannot be read by the page)
  readBack?: (index: number, name: string) => Promise<Uint8Array>
}

export const volumeFileName = (backupId: string, index: number, count: number): string => `unifc-plans-backup-${backupId.slice(0, 8)}-${index}of${count}.zip`

export interface PendingReselect {
  backupId: string
  count: number
  manifestSha256: string
  inventoryDigest: string
  names: string[]
}

export type BackupOutcome =
  | { status: 'verified'; guarantee: Guarantee }
  | { status: 'needs-reselect'; pending: PendingReselect }
  | { status: 'blocked'; reason: 'unrecoverable' | 'inventory-failed' | 'manifest-too-large' | 'not-representable'; message: string; unrecoverable?: InventoryEntry[] }
  | { status: 'cancelled' }
  | { status: 'failed'; code: string; message: string }

export interface BackupDeps {
  source: RecordSource
  storage: KeyValueStorage | null
  sink: VolumeSink
  signal?: AbortSignal
  limits?: Partial<BackupLimits>
  now?: () => string
  newBackupId?: () => string
  // The original files the person gave for legacy records the store cannot read (by key): they go into the backup, the store is not touched
  supplied?: ReadonlyMap<string, SuppliedOriginal>
}

const stamp = (deps: { now?: () => string }): string => (deps.now ?? (() => new Date().toISOString()))()

export async function createBackup(deps: BackupDeps): Promise<BackupOutcome> {
  const planned = await planBackup(deps.source, { limits: deps.limits, now: deps.now, newBackupId: deps.newBackupId, supplied: deps.supplied })
  if (!planned.ok) return { status: 'blocked', reason: planned.code, message: planned.message, unrecoverable: planned.unrecoverable }
  const plan = planned.plan
  // Volumes are built from what the PLAN decided to use (supplied files only for records the store cannot read)
  const readable = plan.supplied.size > 0 ? withSupplied(deps.source, plan.supplied) : deps.source
  const count = plan.manifest.volumes
  const names = Array.from({ length: count }, (_, at) => volumeFileName(plan.manifest.backupId, at + 1, count))
  const started = await deps.sink.start({ backupId: plan.manifest.backupId, count, names })
  if (started === 'cancelled') return { status: 'cancelled' }

  for (let index = 1; index <= count; index++) {
    if (deps.signal?.aborted) return { status: 'cancelled' }
    const built = await buildVolume(plan, index, readable)
    if (!built.ok) return { status: 'failed', code: built.code, message: built.message }
    const written = await deps.sink.write(index, names[index - 1], built.bytes)
    if (written === 'cancelled') return { status: 'cancelled' }
    if (written !== 'ok') return { status: 'failed', code: 'write', message: written.failed }
    if (deps.sink.readBack) {
      // The copy that is now in the external storage, not the one in memory
      let back: Uint8Array
      try {
        back = await deps.sink.readBack(index, names[index - 1])
      } catch (error) {
        return { status: 'failed', code: 'read-back', message: error instanceof Error ? error.message : String(error) }
      }
      const checked = await verifyVolume(back)
      if (!checked.ok || checked.index !== index || checked.manifestSha256 !== plan.manifestSha256) return { status: 'failed', code: 'read-back', message: checked.ok ? `the volume read back is not volume ${index} of this backup` : checked.message }
    }
  }

  const expected: PendingReselect = { backupId: plan.manifest.backupId, count, manifestSha256: plan.manifestSha256, inventoryDigest: plan.manifest.inventoryDigest, names }
  if (!deps.sink.readBack) return { status: 'needs-reselect', pending: expected }
  const readBack = deps.sink.readBack
  const files: VolumeFile[] = names.map((name, at) => ({ name, read: () => readBack(at + 1, name) }))
  return seal(deps, files, expected, 'handle')
}

// The person chose the written files again: the same checks, on what is really in their storage
export function completeReselect(deps: { source: RecordSource; storage: KeyValueStorage | null; now?: () => string }, pending: PendingReselect, files: VolumeFile[]): Promise<BackupOutcome> {
  return seal(deps, files, pending, 'reselect')
}

async function seal(deps: { source: RecordSource; storage: KeyValueStorage | null; now?: () => string }, files: VolumeFile[], expected: PendingReselect, method: Guarantee['method']): Promise<BackupOutcome> {
  const checked = await verifyBackup(files)
  if (!checked.ok) return { status: 'failed', code: checked.code, message: checked.message }
  const manifest: Manifest = checked.manifest
  if (manifest.backupId !== expected.backupId || manifest.inventoryDigest !== expected.inventoryDigest || manifest.volumes !== expected.count) return { status: 'failed', code: 'other-backup', message: 'these files are not the backup that was just made' }
  // The very manifest that was planned (byte for byte), not just one that says the same id and digest
  if ((await sha256(canonicalBytes(manifest))) !== expected.manifestSha256) return { status: 'failed', code: 'other-backup', message: 'the manifest of these files is not the one of the backup that was just made' }
  // The protected set must still be what was backed up
  const scanned = await scanLegacy(deps.source)
  if (!scanned.ok) return { status: 'failed', code: 'inventory-failed', message: scanned.message }
  // A record the store cannot read is acceptable only when this backup holds the original the person supplied for it
  const suppliedKeys = manifest.records.filter(record => record.origin === 'supplied').map(record => record.key)
  if (unrecoverable(scanned.entries).some(entry => !suppliedKeys.includes(entry.key))) return { status: 'failed', code: 'unrecoverable', message: 'a legacy record cannot be read any more' }
  const guarantee = await guaranteeFor(scanned.entries, manifest.backupId, manifest.volumes, method, stamp(deps), suppliedKeys)
  if (guarantee.deepDigest !== manifest.inventoryDigest) return { status: 'failed', code: 'changed', message: 'the legacy plan records changed while the backup was made: it does not cover them' }
  // And the records of the manifest must be EXACTLY the legacy records of the store now (key, size, hash): a set that leaves one out, or holds another, is not a backup of this store.
  // (A record whose original was supplied is not readable in the store: it is compared by key only.)
  const held = new Map(manifest.records.map(record => [record.key, record]))
  const live = scanned.entries.filter(entry => entry.copy === 'present')
  const covered = live.every(entry => {
    const record = held.get(entry.key)
    return record !== undefined && record.origin === 'store' && record.size === entry.size && record.sha256 === entry.sha256
  })
  if (!covered || manifest.records.length !== scanned.entries.length || scanned.entries.some(entry => !held.has(entry.key))) return { status: 'failed', code: 'incomplete', message: 'the records of these files are not the older plans the browser holds: they do not cover them' }
  if (!writeGuarantee(deps.storage, guarantee)) return { status: 'failed', code: 'guarantee-not-stored', message: 'the note that the backup exists could not be stored: new plans stay unsaved' }
  return { status: 'verified', guarantee }
}
