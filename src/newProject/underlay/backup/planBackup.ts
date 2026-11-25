// D-C1 — the external backup of the LEGACY plan records of the browser store (`unifc-plans`, keys `<projectId>|<name>`), as a SET of ZIP volumes.
//
// What it is: pure code over two small interfaces (`RecordSource`, `RecordWriter`), so it is tested without a browser and used by the browser through `planBackupIdb.ts`.
// What it covers: ONLY legacy plan records. Linked models are out of scope (named so in the manifest) and the records of D-C1 itself need no backup (they are written once, never changed).
//
// The ZIP profile is the one that exists (`zipStored.ts`, STORED, default limits): no limit is raised. A volume holds at most `volumeBytes` of data (target 120 MiB, under the 128 MiB of the
// profile), every entry at most `chunkBytes` (32 MiB, under the 50 MiB of the profile) and at most `maxEntriesPerVolume` entries; a bigger plan is cut in parts, in order, with the hash of each
// part and of the whole in the manifest. Every volume carries the SAME canonical manifest and a small `volume.json`, so any volume says which set it belongs to, how many there are and what each
// holds; a missing, duplicated, extra, out-of-place, mixed-set or tampered volume is refused. One volume at a time is built, written and checked: only one volume and one record are in memory.
//
// What it cannot do: a file handle (permission and path) cannot be exported. A record only says it HAD a handle; restoring it asks for the file again (`relink`). A legacy record whose bytes
// cannot be read (no copy, an unreadable blob, an empty copy that has a handle) has no recoverable content: the inventory lists it and no backup of that set is produced.

import { sha256 as incrementalSha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { canonicalBytes } from '../../../shared/canonicalJson.ts'
import { sha256, sha256Text } from '../../../shared/sha256.ts'
import { readStoredZip, writeStoredZip } from '../../../shared/zipStored.ts'
import { classifyKey, isSha256 } from '../planKeys.ts'

const MiB = 1024 * 1024

export interface BackupLimits {
  chunkBytes: number
  volumeBytes: number
  maxEntriesPerVolume: number
  manifestMaxBytes: number
}
export const BACKUP_LIMITS: Readonly<BackupLimits> = Object.freeze({ chunkBytes: 32 * MiB, volumeBytes: 120 * MiB, maxEntriesPerVolume: 1000, manifestMaxBytes: 8 * MiB })

export const MANIFEST_FORMAT = 'unifc-plans-backup'
export const VOLUME_FORMAT = 'unifc-plans-backup-volume'
export const MANIFEST_ENTRY = 'manifest.json'
export const VOLUME_ENTRY = 'volume.json'
const DATA_ENTRY = /^data\/([0-9a-f]{64})\.(\d{4})$/

// ---- What the store holds ----------------------------------------------------------------------------------------------------------------------------

export interface StoredLegacy {
  key: string
  name: string
  type: string
  copy?: Blob | ArrayBuffer | ArrayBufferView | null
  handle?: unknown
}
export interface RecordSource {
  // The keys of the LEGACY plan records only (sorted); linked models, records of D-C1 and anything foreign are not listed
  keys: () => Promise<string[]>
  // Throws when the store cannot be read: nothing is ever concluded from a failed read
  read: (key: string) => Promise<StoredLegacy | null>
}
export interface RecordWriter {
  // Writes only if the key is absent, in one transaction. `exists` leaves everything as it was.
  add: (record: { key: string; name: string; type: string; copy: ArrayBuffer }) => Promise<'added' | 'exists'>
  // The hash of what is stored under a key now (null: nothing, or no readable copy)
  shaOf: (key: string) => Promise<string | null>
}

export interface InventoryEntry {
  key: string
  name: string
  type: string
  size: number
  // null: no readable copy
  sha256: string | null
  // A handle cannot be exported: only its existence is recorded
  handle: 'none' | 'present'
  copy: 'present' | 'absent' | 'unreadable'
}

type CopyReader = { size: number; read: (offset: number, size: number) => Promise<Uint8Array> }
export type SuppliedOriginal = Blob | Uint8Array

function copyReader(copy: StoredLegacy['copy'] | Uint8Array): CopyReader | null {
  if (copy instanceof Blob) {
    return {
      size: copy.size,
      async read(offset, size) {
        const bytes = new Uint8Array(await copy.slice(offset, offset + size).arrayBuffer())
        if (bytes.length !== size) throw new Error('the file returned a shorter or longer slice than requested')
        return bytes
      },
    }
  }
  const bytes = copy instanceof ArrayBuffer
    ? new Uint8Array(copy)
    : ArrayBuffer.isView(copy) ? new Uint8Array(copy.buffer, copy.byteOffset, copy.byteLength) : null
  return bytes && { size: bytes.length, read: async (offset, size) => bytes.slice(offset, offset + size) }
}

export interface ScanPart {
  index: number
  offset: number
  size: number
  sha256: string
}
export interface ScanEntry extends InventoryEntry {
  parts: ScanPart[]
}

// A Blob is read one part at a time. The same SHA-256 is maintained over the complete sequence without keeping the file in memory.
export async function scanLegacy(source: RecordSource, options: { chunkBytes?: number } = {}): Promise<{ ok: true; entries: ScanEntry[] } | { ok: false; message: string }> {
  try {
    const keys = [...(await source.keys())].filter(key => classifyKey(key).kind === 'plan-legacy').sort()
    const chunk = options.chunkBytes ?? BACKUP_LIMITS.chunkBytes
    if (!Number.isSafeInteger(chunk) || chunk < 1 || chunk > BACKUP_LIMITS.chunkBytes) return { ok: false, message: 'invalid backup part size' }
    const entries: ScanEntry[] = []
    for (const key of keys) {
      const row = await source.read(key)
      if (!row) return { ok: false, message: `the record ${JSON.stringify(key)} disappeared while it was being read` }
      const content = copyReader(row.copy)
      const handle = row.handle ? ('present' as const) : ('none' as const)
      const base = { key: row.key, name: String(row.name ?? ''), type: String(row.type ?? ''), handle }
      const absent = row.copy == null || (content?.size === 0 && handle === 'present')
      if (!content || absent) {
        entries.push({ ...base, size: 0, sha256: null, copy: absent ? 'absent' : 'unreadable', parts: [] })
        continue
      }
      const whole = incrementalSha256.create()
      const parts: ScanPart[] = []
      try {
        for (let offset = 0, index = 0; offset < content.size; offset += chunk, index++) {
          const size = Math.min(chunk, content.size - offset)
          const bytes = await content.read(offset, size)
          whole.update(bytes)
          if (options.chunkBytes !== undefined) parts.push({ index, offset, size, sha256: await sha256(bytes) })
        }
        entries.push({ ...base, size: content.size, sha256: bytesToHex(whole.digest()), copy: 'present', parts })
      } catch {
        entries.push({ ...base, size: 0, sha256: null, copy: 'unreadable', parts: [] })
      }
    }
    return { ok: true, entries }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

export const unrecoverable = (entries: InventoryEntry[]): InventoryEntry[] => entries.filter(entry => entry.copy !== 'present')

// ---- Digests (what the guarantee is tied to) -----------------------------------------------------------------------------------------------------

const line = (entry: InventoryEntry): string => JSON.stringify([entry.key, entry.name, entry.type, entry.size, entry.sha256, entry.handle, entry.copy])
// The whole inventory: key, name, type, handle state, size and hash of the bytes (and a marker for «no readable copy»)
export const deepDigest = (entries: InventoryEntry[]): Promise<string> => sha256Text(`deep\n${[...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(line).join('\n')}`)
// Only WHICH records exist: cheap (no value is read), so it can be asked before an operation
export const keysDigest = (keys: string[]): Promise<string> => sha256Text(`keys\n${[...keys].sort().map(key => JSON.stringify(key)).join('\n')}`)

// ---- The plan of the volumes -----------------------------------------------------------------------------------------------------------------------

export interface ManifestPart {
  index: number
  size: number
  sha256: string
  volume: number
  entry: string
}
export interface ManifestRecord {
  key: string
  name: string
  type: string
  size: number
  sha256: string
  handle: 'none' | 'present'
  // store: the bytes of the record · supplied: the store had no readable copy and the person gave the original file for the backup (the record itself is not touched)
  origin: 'store' | 'supplied'
  parts: ManifestPart[]
}
export interface Manifest {
  format: typeof MANIFEST_FORMAT
  formatVersion: 1
  backupId: string
  createdAt: string
  volumes: number
  scope: 'legacy-plans'
  excluded: ['linked-model']
  inventoryDigest: string
  totalBytes: number
  records: ManifestRecord[]
}
export interface VolumeInfo {
  format: typeof VOLUME_FORMAT
  backupId: string
  index: number
  count: number
  manifestSha256: string
  entries: { name: string; size: number; sha256: string }[]
}

export interface BackupPlan {
  manifest: Manifest
  manifestBytes: Uint8Array
  manifestSha256: string
  // For each volume (1-based, index i-1): the unique data entries it holds, in order, and where their bytes come from
  volumes: { entries: { name: string; size: number; sha256: string; key: string; offset: number }[] }[]
  // The originals of the person that this plan really uses: ONLY for records the store cannot read (a file supplied for a record that reads fine is ignored: the store's bytes are the backup)
  supplied: ReadonlyMap<string, SuppliedOriginal>
}

export type PlanResult = { ok: true; plan: BackupPlan } | { ok: false; code: 'unrecoverable' | 'inventory-failed' | 'manifest-too-large' | 'not-representable'; message: string; unrecoverable?: InventoryEntry[] }

// A source in which the records the person supplied read as the file they gave (the store is never written)
export function withSupplied(source: RecordSource, supplied: ReadonlyMap<string, SuppliedOriginal>): RecordSource {
  return {
    keys: () => source.keys(),
    async read(key) {
      const original = supplied.get(key)
      const row = await source.read(key)
      return original && row ? { ...row, copy: original } : row
    },
  }
}

const newId = (): string => {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
const entryName = (sha: string, index: number): string => `data/${sha}.${String(index).padStart(4, '0')}`

export async function planBackup(
  source: RecordSource,
  options: { limits?: Partial<BackupLimits>; now?: () => string; newBackupId?: () => string; supplied?: ReadonlyMap<string, SuppliedOriginal> } = {}
): Promise<PlanResult> {
  const limits = { ...BACKUP_LIMITS, ...options.limits }
  const offered = options.supplied ?? new Map<string, SuppliedOriginal>()
  // The inventory of the STORE as it is (what the gate compares against later)
  const live = offered.size > 0 ? await scanLegacy(source) : null
  if (live && !live.ok) return { ok: false, code: 'inventory-failed', message: live.message }
  // A file the person supplied is used ONLY for a record the store cannot read; for a record that reads fine the store's own bytes are the backup
  const unreadable = new Set((live && live.ok ? live.entries : []).filter(entry => entry.copy !== 'present').map(entry => entry.key))
  const supplied = new Map([...offered].filter(([key]) => unreadable.has(key)))
  // With supplied originals the plan is made over what the backup will hold
  const scanned = await scanLegacy(supplied.size > 0 ? withSupplied(source, supplied) : source, { chunkBytes: limits.chunkBytes })
  if (!scanned.ok) return { ok: false, code: 'inventory-failed', message: scanned.message }
  const liveEntries = live && live.ok ? live.entries : scanned.entries
  // What the store cannot recover must have been supplied: anything else leaves the set incomplete
  const covered = new Set(scanned.entries.filter(entry => entry.copy === 'present' && entry.size > 0 && supplied.has(entry.key)).map(entry => entry.key))
  const missing = unrecoverable(liveEntries).filter(entry => !covered.has(entry.key))
  if (missing.length > 0) return { ok: false, code: 'unrecoverable', message: `${missing.length} legacy plan record(s) have no recoverable content; choose their original files again`, unrecoverable: missing }

  // Reserve for what every volume also holds: the manifest (bounded from the data) and volume.json
  let manifestEstimate = 2048
  let partCount = 0
  for (const entry of scanned.entries) {
    manifestEstimate += JSON.stringify(entry.key).length + JSON.stringify(entry.name).length + JSON.stringify(entry.type).length + 240
    partCount += entry.parts.length
  }
  manifestEstimate += partCount * 220
  if (manifestEstimate > limits.manifestMaxBytes) return { ok: false, code: 'manifest-too-large', message: 'the inventory is too big for the manifest of one volume' }
  const capacity = limits.volumeBytes - manifestEstimate - (limits.maxEntriesPerVolume * 200 + 400)
  if (capacity < limits.chunkBytes) return { ok: false, code: 'manifest-too-large', message: 'the manifest leaves no room for a part in a volume' }

  // Assign the unique contents (by hash) to volumes, in order, filling each up to the capacity and the entry limit
  const volumes: BackupPlan['volumes'] = [{ entries: [] }]
  let used = 0
  const placed = new Map<string, { volume: number; entry: string }>()
  const records: ManifestRecord[] = []
  for (const entry of scanned.entries) {
    const parts: ManifestPart[] = []
    for (const part of entry.parts) {
      const name = entryName(entry.sha256 as string, part.index)
      let where = placed.get(name)
      if (!where) {
        let current = volumes[volumes.length - 1]
        if (used + part.size > capacity || current.entries.length >= limits.maxEntriesPerVolume - 2) {
          current = { entries: [] }
          volumes.push(current)
          used = 0
        }
        current.entries.push({ name, size: part.size, sha256: part.sha256, key: entry.key, offset: part.offset })
        used += part.size
        where = { volume: volumes.length, entry: name }
        placed.set(name, where)
      }
      parts.push({ index: part.index, size: part.size, sha256: part.sha256, volume: where.volume, entry: name })
    }
    records.push({ key: entry.key, name: entry.name, type: entry.type, size: entry.size, sha256: entry.sha256 as string, handle: entry.handle, origin: covered.has(entry.key) ? 'supplied' : 'store', parts })
  }
  const manifest: Manifest = {
    format: MANIFEST_FORMAT,
    formatVersion: 1,
    backupId: (options.newBackupId ?? newId)(),
    createdAt: (options.now ?? (() => new Date().toISOString()))(),
    volumes: volumes.length,
    scope: 'legacy-plans',
    excluded: ['linked-model'],
    inventoryDigest: await deepDigest(liveEntries),
    totalBytes: scanned.entries.reduce((sum, entry) => sum + entry.size, 0),
    records,
  }
  let manifestBytes: Uint8Array
  try {
    manifestBytes = canonicalBytes(manifest)
  } catch (error) {
    return { ok: false, code: 'not-representable', message: `a name cannot be written in the manifest: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (manifestBytes.length > manifestEstimate) return { ok: false, code: 'manifest-too-large', message: 'the manifest is bigger than its reserve' }
  return { ok: true, plan: { manifest, manifestBytes, manifestSha256: await sha256(manifestBytes), volumes, supplied } }
}

// ---- Building and checking ONE volume ------------------------------------------------------------------------------------------------------------

export type BuildResult = { ok: true; bytes: Uint8Array; entries: number } | { ok: false; code: 'changed' | 'unavailable' | 'zip'; message: string }

// The bytes of volume `index` (1-based). The records are read again from the store: what is read must still be what the plan hashed, or the volume is refused.
export async function buildVolume(plan: BackupPlan, index: number, source: RecordSource): Promise<BuildResult> {
  const spec = plan.volumes[index - 1]
  if (!spec) return { ok: false, code: 'unavailable', message: `there is no volume ${index}` }
  try {
    const files: { name: string; data: Uint8Array }[] = []
    const owners = new Map(plan.manifest.records.map(record => [record.key, record]))
    const current: { key?: string; copy?: CopyReader } = {}
    for (const wanted of spec.entries) {
      if (current.key !== wanted.key || !current.copy) {
        const row = await source.read(wanted.key)
        const copy = row && copyReader(row.copy)
        const owner = owners.get(wanted.key)
        if (!copy || !owner || copy.size !== owner.size) return { ok: false, code: 'changed', message: `the record ${JSON.stringify(wanted.key)} changed or can no longer be read` }
        current.key = wanted.key
        current.copy = copy
      }
      // The planned part hash protects the actual bytes of this volume. Sealing also checks each whole record across volumes.
      const data = await current.copy.read(wanted.offset, wanted.size)
      if (data.length !== wanted.size || (await sha256(data)) !== wanted.sha256) return { ok: false, code: 'changed', message: `the record ${JSON.stringify(wanted.key)} changed since the backup was planned` }
      files.push({ name: wanted.name, data })
    }
    const info: VolumeInfo = {
      format: VOLUME_FORMAT,
      backupId: plan.manifest.backupId,
      index,
      count: plan.manifest.volumes,
      manifestSha256: plan.manifestSha256,
      entries: spec.entries.map(entry => ({ name: entry.name, size: entry.size, sha256: entry.sha256 })),
    }
    const zip = writeStoredZip([{ name: MANIFEST_ENTRY, data: plan.manifestBytes }, { name: VOLUME_ENTRY, data: canonicalBytes(info) }, ...files])
    if (!zip.ok) return { ok: false, code: 'zip', message: zip.message }
    return { ok: true, bytes: zip.bytes, entries: spec.entries.length }
  } catch (error) {
    return { ok: false, code: 'unavailable', message: error instanceof Error ? error.message : String(error) }
  }
}

export type VolumeCode =
  | 'not-a-volume'
  | 'bad-manifest'
  | 'bad-volume-info'
  | 'manifest-mismatch'
  | 'entries-mismatch'
  | 'hash-mismatch'
  | 'mixed-backups'
  | 'duplicate-volume'
  | 'missing-volume'
  | 'extra-volume'
  | 'out-of-order'
  | 'record-mismatch'
  | 'unavailable'

export type VolumeCheck = { ok: true; backupId: string; index: number; count: number; manifestSha256: string; manifest: Manifest } | { ok: false; code: VolumeCode; message: string }
const bad = (code: VolumeCode, message: string): { ok: false; code: VolumeCode; message: string } => ({ ok: false, code, message })

const isInt = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min
const isText = (value: unknown): value is string => typeof value === 'string'

// A strict reading of the manifest: nothing is trusted because it parsed
export function parseManifest(bytes: Uint8Array): { ok: true; manifest: Manifest } | { ok: false; message: string } {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    const again = canonicalBytes(value)
    if (again.length !== bytes.length || again.some((byte, at) => byte !== bytes[at])) return { ok: false, message: 'the manifest is not canonical' }
  } catch (error) {
    return { ok: false, message: `the manifest cannot be read: ${error instanceof Error ? error.message : String(error)}` }
  }
  const m = value as Partial<Manifest> | null
  if (!m || typeof m !== 'object' || m.format !== MANIFEST_FORMAT || m.formatVersion !== 1 || m.scope !== 'legacy-plans') return { ok: false, message: 'not a manifest of this format' }
  if (!isText(m.backupId) || !/^[0-9a-f]{32}$/.test(m.backupId) || !isText(m.createdAt) || !isInt(m.volumes, 1) || m.volumes > 100000 || !isSha256(m.inventoryDigest) || !isInt(m.totalBytes)) return { ok: false, message: 'the header of the manifest is not valid' }
  if (!Array.isArray(m.excluded) || m.excluded.length !== 1 || m.excluded[0] !== 'linked-model') return { ok: false, message: 'the exclusion of linked models is not declared' }
  if (!Array.isArray(m.records)) return { ok: false, message: 'the records are missing' }
  const seenKeys = new Set<string>()
  const entries = new Map<string, { size: number; sha256: string; volume: number }>()
  let total = 0
  for (const record of m.records as ManifestRecord[]) {
    if (!record || !isText(record.key) || !isText(record.name) || !isText(record.type) || !isInt(record.size) || !isSha256(record.sha256) || (record.handle !== 'none' && record.handle !== 'present') || (record.origin !== 'store' && record.origin !== 'supplied') || !Array.isArray(record.parts)) return { ok: false, message: 'a record is not valid' }
    if (classifyKey(record.key).kind !== 'plan-legacy' || seenKeys.has(record.key)) return { ok: false, message: `the key ${JSON.stringify(record.key)} is not a legacy plan key or is repeated` }
    seenKeys.add(record.key)
    total += record.size
    let sum = 0
    for (const [at, part] of record.parts.entries()) {
      const match = DATA_ENTRY.exec(part?.entry ?? '')
      if (!match || match[1] !== record.sha256 || Number(match[2]) !== at || part.index !== at || !isInt(part.size, 1) || !isSha256(part.sha256) || !isInt(part.volume, 1) || part.volume > (m.volumes as number)) return { ok: false, message: `a part of ${JSON.stringify(record.key)} is not valid` }
      sum += part.size
      const known = entries.get(part.entry)
      if (known && (known.size !== part.size || known.sha256 !== part.sha256 || known.volume !== part.volume)) return { ok: false, message: 'two records disagree about one part' }
      entries.set(part.entry, { size: part.size, sha256: part.sha256, volume: part.volume })
    }
    if (sum !== record.size || (record.size > 0) !== (record.parts.length > 0)) return { ok: false, message: `the parts of ${JSON.stringify(record.key)} do not add up to its size` }
  }
  if (total !== m.totalBytes) return { ok: false, message: 'the total does not add up' }
  return { ok: true, manifest: m as Manifest }
}

// What one volume must hold according to its manifest: the unique data entries assigned to it
const expectedEntries = (manifest: Manifest, index: number): Map<string, { size: number; sha256: string }> => {
  const out = new Map<string, { size: number; sha256: string }>()
  for (const record of manifest.records) for (const part of record.parts) if (part.volume === index) out.set(part.entry, { size: part.size, sha256: part.sha256 })
  return out
}

export async function verifyVolume(bytes: Uint8Array): Promise<VolumeCheck> {
  try {
    const zip = readStoredZip(bytes)
    if (!zip.ok) return bad('not-a-volume', zip.message)
    const byName = new Map<string, Uint8Array>()
    for (const entry of zip.entries) {
      if (byName.has(entry.name)) return bad('not-a-volume', 'a name is repeated in the volume')
      byName.set(entry.name, entry.data)
    }
    const manifestBytes = byName.get(MANIFEST_ENTRY)
    const infoBytes = byName.get(VOLUME_ENTRY)
    if (!manifestBytes || !infoBytes) return bad('not-a-volume', 'the manifest or the description of the volume is missing')
    const parsed = (() => {
      try {
        return parseManifest(manifestBytes)
      } catch (error) {
        return { ok: false as const, message: error instanceof Error ? error.message : String(error) }
      }
    })()
    if (!parsed.ok) return bad('bad-manifest', parsed.message)
    const manifestSha256 = await sha256(manifestBytes)
    let info: VolumeInfo
    try {
      info = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(infoBytes)) as VolumeInfo
      const again = canonicalBytes(info)
      if (again.length !== infoBytes.length || again.some((byte, at) => byte !== infoBytes[at])) return bad('bad-volume-info', 'the description of the volume is not canonical')
    } catch {
      return bad('bad-volume-info', 'the description of the volume cannot be read')
    }
    if (info?.format !== VOLUME_FORMAT || !isText(info.backupId) || !isInt(info.index, 1) || !isInt(info.count, 1) || !isText(info.manifestSha256) || !Array.isArray(info.entries)) return bad('bad-volume-info', 'the description of the volume is not valid')
    if (info.manifestSha256 !== manifestSha256 || info.backupId !== parsed.manifest.backupId || info.count !== parsed.manifest.volumes) return bad('manifest-mismatch', 'the volume and its manifest do not belong together')
    if (info.index > info.count) return bad('extra-volume', `volume ${info.index} is outside the set of ${info.count}`)
    // The entries of the zip are exactly: the manifest, the description and what the manifest assigns to this volume
    const wanted = expectedEntries(parsed.manifest, info.index)
    const listed = new Map(info.entries.map(entry => [entry.name, entry]))
    if (listed.size !== info.entries.length || listed.size !== wanted.size || byName.size !== wanted.size + 2) return bad('entries-mismatch', 'the entries of the volume are not the ones its manifest assigns to it')
    for (const [name, expected] of wanted) {
      const data = byName.get(name)
      const described = listed.get(name)
      if (!data || !described || described.size !== expected.size || described.sha256 !== expected.sha256) return bad('entries-mismatch', `the entry ${name} is missing or described differently`)
      if (data.length !== expected.size || (await sha256(data)) !== expected.sha256) return bad('hash-mismatch', `the entry ${name} does not have the hash its manifest declares`)
    }
    return { ok: true, backupId: info.backupId, index: info.index, count: info.count, manifestSha256, manifest: parsed.manifest }
  } catch (error) {
    return bad('unavailable', error instanceof Error ? error.message : String(error))
  }
}

// ---- A set of volumes chosen by the person (or read back from where they were written) --------------------------------------------------------

export interface VolumeFile {
  name: string
  read: () => Promise<Uint8Array>
}
export type SetCheck = { ok: true; manifest: Manifest; files: Map<number, VolumeFile> } | { ok: false; code: VolumeCode; message: string; missing?: number[] }

const FILE_INDEX = /-(\d+)of(\d+)\.zip$/i

// Every file is read and checked ONE AT A TIME (the bytes are dropped before the next). The set must be exactly the volumes of ONE backup, each once.
export async function verifyVolumeSet(files: VolumeFile[]): Promise<SetCheck> {
  if (files.length === 0) return bad('missing-volume', 'no volume was chosen')
  const byIndex = new Map<number, VolumeFile>()
  let first: Extract<VolumeCheck, { ok: true }> | null = null
  for (const file of files) {
    let bytes: Uint8Array
    try {
      bytes = await file.read()
    } catch (error) {
      return bad('unavailable', `${file.name} cannot be read: ${error instanceof Error ? error.message : String(error)}`)
    }
    const checked = await verifyVolume(bytes)
    if (!checked.ok) return bad(checked.code, `${file.name}: ${checked.message}`)
    if (!first) first = checked
    else if (checked.backupId !== first.backupId) return bad('mixed-backups', `${file.name} belongs to another backup`)
    else if (checked.manifestSha256 !== first.manifestSha256) return bad('manifest-mismatch', `${file.name} has another manifest`)
    if (byIndex.has(checked.index)) return bad('duplicate-volume', `volume ${checked.index} was chosen twice`)
    const named = FILE_INDEX.exec(file.name)
    if (named && (Number(named[1]) !== checked.index || Number(named[2]) !== checked.count)) return bad('out-of-order', `${file.name} says another volume than the one it holds (${checked.index} of ${checked.count})`)
    byIndex.set(checked.index, file)
  }
  const manifest = (first as Extract<VolumeCheck, { ok: true }>).manifest
  const missing: number[] = []
  for (let index = 1; index <= manifest.volumes; index++) if (!byIndex.has(index)) missing.push(index)
  if (missing.length > 0) return { ok: false, code: 'missing-volume', message: `volume(s) ${missing.join(', ')} of ${manifest.volumes} are missing`, missing }
  if (byIndex.size !== files.length) return bad('extra-volume', 'more files than volumes were chosen')
  return { ok: true, manifest, files: byIndex }
}

// The bytes of one record, put together from its parts in order, and checked against the size and the hash of the whole. At most one volume is kept at a time.
function createAssembler(files: Map<number, VolumeFile>) {
  let held: { volume: number; entries: Map<string, Uint8Array> } | null = null
  const load = async (volume: number) => {
    if (held?.volume === volume) return held.entries
    held = null
    const file = files.get(volume) as VolumeFile
    const zip = readStoredZip(await file.read())
    if (!zip.ok) throw new Error(`${file.name}: ${zip.message}`)
    held = { volume, entries: new Map(zip.entries.map(entry => [entry.name, entry.data])) }
    return held.entries
  }
  return async (record: ManifestRecord): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; message: string }> => {
    try {
      const out = new Uint8Array(record.size)
      let at = 0
      for (const part of record.parts) {
        const data = (await load(part.volume)).get(part.entry)
        if (!data || data.length !== part.size) return { ok: false, message: `${JSON.stringify(record.key)}: the part ${part.index} is missing or has another size` }
        out.set(data, at)
        at += data.length
      }
      if (at !== record.size || (await sha256(out)) !== record.sha256) return { ok: false, message: `${JSON.stringify(record.key)}: the parts do not make the content the manifest declares` }
      return { ok: true, bytes: out }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }
}

// The whole set read back and every record reassembled and checked, WITHOUT writing anything: the check that a restoration would work
export async function verifyBackup(files: VolumeFile[]): Promise<{ ok: true; manifest: Manifest; records: number; bytes: number } | { ok: false; code: VolumeCode; message: string; missing?: number[] }> {
  const set = await verifyVolumeSet(files)
  if (!set.ok) return set
  const assemble = createAssembler(set.files)
  for (const record of set.manifest.records) {
    const result = await assemble(record)
    if (!result.ok) return bad('record-mismatch', result.message)
  }
  return { ok: true, manifest: set.manifest, records: set.manifest.records.length, bytes: set.manifest.totalBytes }
}

export type RestoreOutcome = { key: string; status: 'restored' | 'exists-same' | 'conflict' | 'failed'; relink: boolean; message?: string }

// Restores the records of a verified set into a store, NEVER overwriting: an existing key stays as it is (and is reported as the same content or as a conflict). A record that had a
// handle comes back with its bytes and is listed as «needs the file again»: the handle itself cannot be exported.
export async function restoreBackup(files: VolumeFile[], writer: RecordWriter, options: { signal?: AbortSignal } = {}): Promise<{ ok: true; outcomes: RestoreOutcome[] } | { ok: false; code: VolumeCode | 'aborted'; message: string; outcomes: RestoreOutcome[] }> {
  const set = await verifyVolumeSet(files)
  if (!set.ok) return { ...set, outcomes: [] }
  const assemble = createAssembler(set.files)
  const outcomes: RestoreOutcome[] = []
  for (const record of set.manifest.records) {
    if (options.signal?.aborted) return { ok: false, code: 'aborted', message: 'the restoration was cancelled', outcomes }
    const relink = record.handle === 'present'
    const result = await assemble(record)
    if (!result.ok) {
      outcomes.push({ key: record.key, status: 'failed', relink, message: result.message })
      continue
    }
    try {
      const copy = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength) as ArrayBuffer
      const written = await writer.add({ key: record.key, name: record.name, type: record.type, copy })
      if (written === 'added') {
        // What was written is read back and compared: a write is not trusted because it did not throw
        const back = await writer.shaOf(record.key)
        outcomes.push(back === record.sha256 ? { key: record.key, status: 'restored', relink } : { key: record.key, status: 'failed', relink, message: 'the record read back is not the one written' })
      } else {
        const existing = await writer.shaOf(record.key)
        outcomes.push({ key: record.key, status: existing === record.sha256 ? 'exists-same' : 'conflict', relink })
      }
    } catch (error) {
      outcomes.push({ key: record.key, status: 'failed', relink, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return { ok: true, outcomes }
}

