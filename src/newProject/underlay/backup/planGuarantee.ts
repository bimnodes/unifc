// D-C1 — what the person has actually backed up, and whether that is still true.
//
// The guarantee is a small note in `localStorage` (`unifc.plansBackup.v1`) that says: «this exact set of legacy plan records was written to external files and read back, and its
// inventory had this digest». It is AUXILIARY EVIDENCE, fail-closed: it is not the backup (the files are), it is not a lock, and nothing global is atomic between the external files,
// this note, IndexedDB and the IFC. What it does is make the gate close whenever the protected set is no longer the one that was backed up:
//   - a record was added or removed (cheap check, keys only, before any sensitive operation);
//   - a record changed, or its handle state or size (deep check: reading and hashing the legacy records, once per session and again when the page is activated after being hidden).
// Honest window: a build WITHOUT D-C1 can still write legacy keys at any moment, in another tab or later; the next check detects it and closes the gate, but a write that happens between a
// check and an operation of the new code is not prevented. The protected operation itself only ADDS new keys and never reads or changes legacy ones, so that window cannot damage them.

import { deepDigest, keysDigest, scanLegacy, unrecoverable, type InventoryEntry, type RecordSource } from './planBackup.ts'

export const GUARANTEE_KEY = 'unifc.plansBackup.v1'

export interface Guarantee {
  version: 1
  backupId: string
  deepDigest: string
  keysDigest: string
  count: number
  volumes: number
  // Legacy records the store cannot read and whose original file the person supplied for the backup: they stay unrecoverable in the store and are covered by the backup
  supplied: string[]
  verifiedAt: string
  // handle: the volumes were read back from where they were written · reselect: the person chose them again after downloading
  method: 'handle' | 'reselect'
}

export interface KeyValueStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export function readGuarantee(storage: KeyValueStorage | null): Guarantee | null {
  try {
    const raw = storage?.getItem(GUARANTEE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<Guarantee>
    if (value.version !== 1 || typeof value.backupId !== 'string' || typeof value.deepDigest !== 'string' || typeof value.keysDigest !== 'string') return null
    if (!Array.isArray(value.supplied) || value.supplied.some(key => typeof key !== 'string')) return null
    if (!Number.isSafeInteger(value.count) || !Number.isSafeInteger(value.volumes) || typeof value.verifiedAt !== 'string' || (value.method !== 'handle' && value.method !== 'reselect')) return null
    return value as Guarantee
  } catch {
    return null
  }
}

// false when it could not be stored: then there is NO guarantee and the gate stays closed
export function writeGuarantee(storage: KeyValueStorage | null, guarantee: Guarantee): boolean {
  try {
    if (!storage) return false
    storage.setItem(GUARANTEE_KEY, JSON.stringify(guarantee))
    return readGuarantee(storage)?.deepDigest === guarantee.deepDigest
  } catch {
    return false
  }
}

export const clearGuarantee = (storage: KeyValueStorage | null): void => {
  try {
    storage?.removeItem(GUARANTEE_KEY)
  } catch {
    // nothing to do
  }
}

export async function guaranteeFor(entries: InventoryEntry[], backupId: string, volumes: number, method: Guarantee['method'], now: string, supplied: string[] = []): Promise<Guarantee> {
  return { version: 1, backupId, deepDigest: await deepDigest(entries), keysDigest: await keysDigest(entries.map(entry => entry.key)), count: entries.length, volumes, supplied: [...supplied].sort(), verifiedAt: now, method }
}

export type GateStatus =
  | { open: true; reason: 'no-legacy' | 'guarantee-valid' }
  | { open: false; reason: 'backup-needed' | 'guarantee-revoked' | 'unrecoverable-legacy' | 'inventory-failed'; unrecoverable?: InventoryEntry[]; message?: string }

export interface BackupGate {
  // `deep: true` forces the full inventory; otherwise it is done once per session (and again after `markStale`) and the other checks look at the keys only
  check: (options?: { deep?: boolean }) => Promise<GateStatus>
  // The page was activated again (or something else says the protected set may have changed): the next check is deep
  markStale: () => void
}

export function createBackupGate(deps: { source: RecordSource; storage: KeyValueStorage | null }): BackupGate {
  let deepDone = false
  return {
    markStale: () => {
      deepDone = false
    },
    async check(options = {}) {
      try {
        const keys = await deps.source.keys()
        // Nothing legacy to protect: nothing to back up (the guarantee of the empty set)
        if (keys.length === 0) return { open: true, reason: 'no-legacy' }
        const guarantee = readGuarantee(deps.storage)
        if (!guarantee) return { open: false, reason: 'backup-needed' }
        if ((await keysDigest(keys)) !== guarantee.keysDigest) return { open: false, reason: 'guarantee-revoked' }
        if (options.deep || !deepDone) {
          const scanned = await scanLegacy(deps.source)
          if (!scanned.ok) return { open: false, reason: 'inventory-failed', message: scanned.message }
          // A record the store cannot read is covered only when its original was supplied for THIS backup
          const missing = unrecoverable(scanned.entries).filter(entry => !guarantee.supplied.includes(entry.key))
          if (missing.length > 0) return { open: false, reason: 'unrecoverable-legacy', unrecoverable: missing }
          if ((await deepDigest(scanned.entries)) !== guarantee.deepDigest) return { open: false, reason: 'guarantee-revoked' }
          deepDone = true
        }
        return { open: true, reason: 'guarantee-valid' }
      } catch (error) {
        // Whatever cannot be read is never taken for «fine»
        return { open: false, reason: 'inventory-failed', message: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}
