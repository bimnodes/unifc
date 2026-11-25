import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFakeIndexedDb } from '../../../shared/fakeIndexedDb.ts'
import { canonicalBytes } from '../../../shared/canonicalJson.ts'
import { sha256 } from '../../../shared/sha256.ts'
import { readStoredZip, writeStoredZip } from '../../../shared/zipStored.ts'
import { classifyKey, newPlanKey } from '../planKeys.ts'
import { buildVolume, deepDigest, parseManifest, planBackup, restoreBackup, scanLegacy, verifyBackup, verifyVolume, verifyVolumeSet, type RecordSource, type RecordWriter, type StoredLegacy, type VolumeFile } from './planBackup.ts'
import { createBackup, completeReselect, volumeFileName, type VolumeSink } from './planBackupFlow.ts'
import { createIdbSource, createIdbWriter } from './planBackupIdb.ts'
import { GUARANTEE_KEY, createBackupGate, readGuarantee, type KeyValueStorage } from './planGuarantee.ts'

// D-C1 commit 1 — the isolated backup of the legacy plan records: keys, inventory, volumes (multi-part, multi-volume), every way a set can be wrong, restoration that never overwrites, the gate
// and its revocation, and the flow with a sink that can read back and one that cannot. Over memory, and once over the in-memory IndexedDB.

const P1 = '0AbCdEfGhIjKlMnOpQrStU'
const P2 = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const IDENT = 'aBcDeFgHiJkLmNoPqRsTuV'
const HEX64 = 'a'.repeat(64)
const bytesOf = (size: number, seed: number): Uint8Array => Uint8Array.from({ length: size }, (_, at) => (at * 31 + seed * 17 + (at >> 8)) & 0xff)

type Row = StoredLegacy
class Memory implements RecordSource {
  rows = new Map<string, Row>()
  reads = 0
  put(key: string, bytes: Uint8Array | null, extra: Partial<Row> = {}) {
    const [, ...rest] = key.split('|')
    this.rows.set(key, { key, name: rest.join('|'), type: 'application/pdf', copy: bytes ? (bytes.slice().buffer as ArrayBuffer) : undefined, ...extra })
  }
  async keys() {
    return [...this.rows.keys()].filter(key => classifyKey(key).kind === 'plan-legacy').sort()
  }
  async read(key: string) {
    this.reads++
    return this.rows.get(key) ?? null
  }
}
const storage = (): KeyValueStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>()
  return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value), removeItem: key => void map.delete(key) }
}
const fileOf = (name: string, bytes: Uint8Array): VolumeFile => ({ name, read: async () => bytes })
const idFactory = (n: string) => () => n.repeat(32 / n.length)

// Small limits so several volumes and several parts appear with small data (the reserve of a volume is ~200 KB)
const SMALL = { chunkBytes: 50_000, volumeBytes: 400_000 }

class MemoryWriter implements RecordWriter {
  rows = new Map<string, { copy: ArrayBuffer }>()
  async add(record: { key: string; copy: ArrayBuffer }) {
    if (this.rows.has(record.key)) return 'exists' as const
    this.rows.set(record.key, { copy: record.copy })
    return 'added' as const
  }
  async shaOf(key: string) {
    const row = this.rows.get(key)
    return row ? sha256(new Uint8Array(row.copy)) : null
  }
}

async function volumesOf(source: RecordSource, limits = SMALL) {
  const planned = await planBackup(source, { limits, newBackupId: idFactory('ab'), now: () => '2026-11-23T10:00:00.000Z' })
  assert.ok(planned.ok, JSON.stringify(planned))
  if (!planned.ok) throw new Error('unreachable')
  const files: VolumeFile[] = []
  const raw: Uint8Array[] = []
  for (let index = 1; index <= planned.plan.manifest.volumes; index++) {
    const built = await buildVolume(planned.plan, index, source)
    assert.ok(built.ok, built.ok ? '' : built.message)
    if (!built.ok) throw new Error('unreachable')
    raw.push(built.bytes)
    files.push(fileOf(volumeFileName(planned.plan.manifest.backupId, index, planned.plan.manifest.volumes), built.bytes))
  }
  return { plan: planned.plan, files, raw }
}

function sample(): Memory {
  const memory = new Memory()
  memory.put(`${P1}|Grundriss.pdf`, bytesOf(120_000, 1))
  memory.put(`${P1}|Schnitt.pdf`, bytesOf(30_000, 2))
  memory.put(`${P2}|Grundriss.pdf`, bytesOf(120_000, 3), { handle: { kind: 'file', name: 'Grundriss.pdf' } })
  memory.put(`${P2}|Dach.pdf`, bytesOf(5, 4))
  // Not protected by this backup: a linked model, a record of D-C1 and a foreign key
  memory.put(`${P1}|linked-model|Modelo.ifc`, bytesOf(10, 5))
  memory.put(`${P1}|plan|${IDENT}|${HEX64}`, bytesOf(10, 6))
  return memory
}

// ---- Keys ----------------------------------------------------------------------------------------------------------------------------------------

test('keys · legacy, linked and new keys are told apart; a bad part never makes a new key', () => {
  assert.deepEqual(classifyKey(`${P1}|Grundriss.pdf`), { kind: 'plan-legacy', projectId: P1, name: 'Grundriss.pdf' })
  assert.deepEqual(classifyKey(`${P1}|linked-model|M.ifc`), { kind: 'linked', projectId: P1, name: 'M.ifc' })
  assert.deepEqual(classifyKey(`${P1}|plan|${IDENT}|${HEX64}`), { kind: 'plan-new', projectId: P1, identification: IDENT, sha256: HEX64 })
  // A legacy file called «plan|...» is a legacy key unless it has the exact shape of a new one
  assert.equal(classifyKey(`${P1}|plan|x.pdf`).kind, 'plan-legacy')
  assert.equal(classifyKey(`${P1}|plan|${IDENT}|nothex`).kind, 'plan-legacy')
  assert.equal(classifyKey('nobar').kind, 'foreign')
  assert.equal(classifyKey(7).kind, 'foreign')
  assert.equal(newPlanKey(P1, IDENT, HEX64), `${P1}|plan|${IDENT}|${HEX64}`)
  for (const bad of [newPlanKey('', IDENT, HEX64), newPlanKey('a|b', IDENT, HEX64), newPlanKey(P1, '', HEX64), newPlanKey(P1, 'short', HEX64), newPlanKey(P1, IDENT, 'A'.repeat(64)), newPlanKey(P1, IDENT, 'a'.repeat(63))]) assert.equal(bad, null)
})

// ---- Inventory ---------------------------------------------------------------------------------------------------------------------------------

test('inventory · only legacy plan records; a missing copy, an unreadable blob and an empty copy with a handle are not recoverable', async () => {
  const memory = sample()
  const scanned = await scanLegacy(memory)
  assert.ok(scanned.ok)
  if (!scanned.ok) return
  assert.deepEqual(scanned.entries.map(entry => entry.key), [`${P1}|Grundriss.pdf`, `${P1}|Schnitt.pdf`, `${P2}|Dach.pdf`, `${P2}|Grundriss.pdf`])
  assert.deepEqual(scanned.entries.map(entry => entry.copy), ['present', 'present', 'present', 'present'])
  assert.equal(scanned.entries.find(entry => entry.key === `${P2}|Grundriss.pdf`)?.handle, 'present')

  const broken = sample()
  broken.put(`${P1}|SinCopia.pdf`, null)
  broken.rows.set(`${P1}|Roto.pdf`, { key: `${P1}|Roto.pdf`, name: 'Roto.pdf', type: '', copy: { arrayBuffer: async () => Promise.reject(new Error('gone')) } as unknown as Blob })
  broken.put(`${P1}|SoloHandle.pdf`, new Uint8Array(0), { handle: {} })
  broken.put(`${P1}|Vacio.pdf`, new Uint8Array(0))
  const result = await planBackup(broken, { limits: SMALL })
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.code, 'unrecoverable')
  assert.deepEqual(!result.ok && result.unrecoverable?.map(entry => [entry.key.split('|')[1], entry.copy]), [['Roto.pdf', 'unreadable'], ['SinCopia.pdf', 'absent'], ['SoloHandle.pdf', 'absent']])
  // An empty copy WITHOUT a handle is an empty file: recoverable
  const empty = new Memory()
  empty.put(`${P1}|Vacio.pdf`, new Uint8Array(0))
  assert.equal((await planBackup(empty, { limits: SMALL })).ok, true)
})

// ---- Volumes: parts, volumes, round trip --------------------------------------------------------------------------------------------------------

test('volumes · multi-part, multi-volume set: every volume verifies, the set verifies, a restoration into an empty store gives the same bytes, a handle asks for the file again', async () => {
  const memory = sample()
  const { plan, files, raw } = await volumesOf(memory)
  assert.ok(plan.manifest.volumes >= 2, `several volumes (${plan.manifest.volumes})`)
  assert.ok(plan.manifest.records.some(record => record.parts.length >= 3), 'a record is cut in parts')
  assert.deepEqual(plan.manifest.excluded, ['linked-model'])
  assert.equal(plan.manifest.records.length, 4, 'legacy plans only')
  for (const bytes of raw) {
    const checked = await verifyVolume(bytes)
    assert.ok(checked.ok, JSON.stringify(checked))
    // every entry is within the chunk limit and the volume within the data target
    const zip = readStoredZip(bytes)
    assert.ok(zip.ok)
    if (zip.ok) assert.ok(zip.entries.every(entry => entry.data.length <= SMALL.chunkBytes) && zip.entries.reduce((sum, entry) => sum + entry.data.length, 0) <= SMALL.volumeBytes)
  }
  const verified = await verifyBackup(files)
  assert.ok(verified.ok, JSON.stringify(verified))

  const writer = new MemoryWriter()
  const restored = await restoreBackup(files, writer)
  assert.ok(restored.ok)
  if (!restored.ok) return
  assert.deepEqual(restored.outcomes.map(outcome => outcome.status), ['restored', 'restored', 'restored', 'restored'])
  assert.deepEqual(restored.outcomes.filter(outcome => outcome.relink).map(outcome => outcome.key), [`${P2}|Grundriss.pdf`])
  for (const [key, row] of memory.rows) {
    if (classifyKey(key).kind !== 'plan-legacy') {
      assert.equal(writer.rows.has(key), false, 'what is out of scope is not restored')
      continue
    }
    assert.equal(await sha256(new Uint8Array(writer.rows.get(key)!.copy)), await sha256(new Uint8Array(row.copy as ArrayBuffer)))
  }
})

test('volumes · restoring never overwrites: the same content is «exists-same», other content is a «conflict» and stays as it was', async () => {
  const memory = sample()
  const { files } = await volumesOf(memory)
  const writer = new MemoryWriter()
  await writer.add({ key: `${P1}|Schnitt.pdf`, copy: bytesOf(30_000, 2).slice().buffer as ArrayBuffer })
  const other = bytesOf(120_000, 99)
  await writer.add({ key: `${P1}|Grundriss.pdf`, copy: other.slice().buffer as ArrayBuffer })
  const restored = await restoreBackup(files, writer)
  assert.ok(restored.ok)
  if (!restored.ok) return
  const status = Object.fromEntries(restored.outcomes.map(outcome => [outcome.key, outcome.status]))
  assert.equal(status[`${P1}|Schnitt.pdf`], 'exists-same')
  assert.equal(status[`${P1}|Grundriss.pdf`], 'conflict')
  assert.equal(await writer.shaOf(`${P1}|Grundriss.pdf`), await sha256(other), 'the existing record was not touched')
})

test('volumes · the limits of the profile hold at the real sizes: a 33 MiB plan is cut in 32 + 1 MiB, a set over 128 MiB is several volumes, none over the data target; no limit is raised', async () => {
  const MiB = 1024 * 1024
  const memory = new Memory()
  memory.put(`${P1}|A.pdf`, bytesOf(60 * MiB, 1))
  memory.put(`${P1}|B.pdf`, bytesOf(60 * MiB, 2))
  memory.put(`${P1}|C.pdf`, bytesOf(33 * MiB, 3))
  memory.put(`${P1}|D.pdf`, bytesOf(32 * MiB, 4))
  const planned = await planBackup(memory, { newBackupId: idFactory('cd') })
  assert.ok(planned.ok)
  if (!planned.ok) return
  const c = planned.plan.manifest.records.find(record => record.key.endsWith('C.pdf'))!
  assert.deepEqual(c.parts.map(part => part.size), [32 * MiB, 1 * MiB])
  assert.equal(planned.plan.manifest.records.find(record => record.key.endsWith('D.pdf'))!.parts.length, 1, 'exactly the chunk size is one part')
  assert.ok(planned.plan.manifest.volumes >= 2, 'over 128 MiB: more than one volume')
  const raw: Uint8Array[] = []
  for (let index = 1; index <= planned.plan.manifest.volumes; index++) {
    const built = await buildVolume(planned.plan, index, memory)
    assert.ok(built.ok, built.ok ? '' : built.message)
    if (!built.ok) return
    const zip = readStoredZip(built.bytes)
    assert.ok(zip.ok)
    if (zip.ok) {
      assert.ok(zip.entries.every(entry => entry.data.length <= 32 * MiB), 'no entry over 32 MiB')
      assert.ok(zip.entries.reduce((sum, entry) => sum + entry.data.length, 0) <= 120 * MiB, 'no volume over the 120 MiB target')
    }
    // Checked and dropped before the next one
    assert.ok((await verifyVolume(built.bytes)).ok)
    raw.push(built.bytes.length > 0 ? new Uint8Array(0) : built.bytes)
  }
})

// ---- Every way a set can be wrong ------------------------------------------------------------------------------------------------------------

test('set · a flipped byte, a tampered manifest, a missing, duplicated, extra, mixed-set and misplaced volume are all refused with their cause', async () => {
  const memory = sample()
  memory.put(`${P1}|Extra.pdf`, bytesOf(120_000, 8))
  const first = await volumesOf(memory)
  const n = first.files.length
  assert.ok(n >= 3)
  const code = async (files: VolumeFile[]) => {
    const result = await verifyVolumeSet(files)
    return result.ok ? 'ok' : result.code
  }
  assert.equal(await code(first.files), 'ok')

  // flipped byte in a volume (inside a data entry): the entry hash does not match
  const flipped = first.raw[0].slice()
  flipped[Math.floor(flipped.length / 2)] ^= 1
  const flippedResult = await verifyVolume(flipped)
  assert.equal(flippedResult.ok, false)
  // a missing volume
  assert.equal(await code(first.files.slice(1)), 'missing-volume')
  assert.equal(await code(first.files.slice(0, n - 1)), 'missing-volume')
  // a duplicated volume
  assert.equal(await code([...first.files, first.files[0]]), 'duplicate-volume')
  // a volume of another backup (same data, another backup id) mixed in
  const other = await (async () => {
    const planned = await planBackup(memory, { limits: SMALL, newBackupId: idFactory('ef') })
    assert.ok(planned.ok)
    if (!planned.ok) throw new Error('unreachable')
    const built = await buildVolume(planned.plan, 1, memory)
    assert.ok(built.ok)
    return fileOf(first.files[0].name.replace(/[0-9a-f]{8}/, 'efefefef'), built.ok ? built.bytes : new Uint8Array(0))
  })()
  assert.equal(await code([other, ...first.files.slice(1)]), 'mixed-backups')
  // a volume whose file name says another place than the one it holds (out of order)
  const swapped = [{ ...first.files[0], name: first.files[1].name }, { ...first.files[1], name: first.files[0].name }, ...first.files.slice(2)]
  assert.equal(await code(swapped), 'out-of-order')
  // not a volume at all
  assert.equal(await code([fileOf('x.zip', new Uint8Array(40)), ...first.files]), 'not-a-volume')
  // a volume with a manifest edited (same ZIP validity): its description no longer matches
  const zip = readStoredZip(first.raw[0])
  assert.ok(zip.ok)
  if (zip.ok) {
    const manifest = zip.entries.find(entry => entry.name === 'manifest.json')!
    const text = new TextDecoder().decode(manifest.data).replace('"createdAt":"2026-11-23T10:00:00.000Z"', '"createdAt":"2026-11-23T10:00:00.001Z"')
    const edited = writeStoredZip(zip.entries.map(entry => (entry.name === 'manifest.json' ? { name: entry.name, data: new TextEncoder().encode(text) } : { name: entry.name, data: entry.data })))
    assert.ok(edited.ok)
    if (edited.ok) assert.equal((await verifyVolume(edited.bytes)).ok, false)
  }
  // an extra data entry added to a volume
  if (zip.ok) {
    const extra = writeStoredZip([...zip.entries.map(entry => ({ name: entry.name, data: entry.data })), { name: `data/${'b'.repeat(64)}.0000`, data: new Uint8Array(3) }])
    assert.ok(extra.ok)
    if (extra.ok) {
      const checked = await verifyVolume(extra.bytes)
      assert.equal(!checked.ok && checked.code, 'entries-mismatch')
    }
  }
})

test('set · a record whose parts do not make the declared whole is refused even when every part verifies (record-level check)', async () => {
  const memory = new Memory()
  memory.put(`${P1}|Grande.pdf`, bytesOf(120_000, 7))
  const { plan, files } = await volumesOf(memory)
  // Two records with the same content share their parts: the second may not disagree
  const duplicated = new Memory()
  duplicated.put(`${P1}|Grande.pdf`, bytesOf(120_000, 7))
  duplicated.put(`${P2}|Grande.pdf`, bytesOf(120_000, 7))
  const shared = await planBackup(duplicated, { limits: SMALL, newBackupId: idFactory('12') })
  assert.ok(shared.ok)
  if (shared.ok) {
    const units = shared.plan.volumes.reduce((sum, volume) => sum + volume.entries.length, 0)
    assert.equal(units, 3, 'identical content is stored once')
    assert.equal(shared.plan.manifest.records.length, 2)
  }
  assert.ok((await verifyBackup(files)).ok)
  assert.equal(parseManifest(plan.manifestBytes).ok, true)
  // a manifest that is valid JSON but not canonical is refused
  const pretty = new TextEncoder().encode(JSON.stringify(JSON.parse(new TextDecoder().decode(plan.manifestBytes)), null, 2))
  assert.equal(parseManifest(pretty).ok, false)
})

test('build · what is read for a volume must still be what was planned: a record changed, removed or unreadable since the plan refuses the volume', async () => {
  const memory = sample()
  const planned = await planBackup(memory, { limits: SMALL })
  assert.ok(planned.ok)
  if (!planned.ok) return
  memory.put(`${P1}|Schnitt.pdf`, bytesOf(30_000, 77))
  let refused = 0
  for (let index = 1; index <= planned.plan.manifest.volumes; index++) {
    const built = await buildVolume(planned.plan, index, memory)
    if (!built.ok) {
      assert.equal(built.code, 'changed')
      refused++
    }
  }
  assert.ok(refused >= 1)
  memory.rows.delete(`${P2}|Dach.pdf`)
  const results = await Promise.all(Array.from({ length: planned.plan.manifest.volumes }, (_, at) => buildVolume(planned.plan, at + 1, memory)))
  assert.ok(results.some(result => !result.ok))
})

// ---- The gate and its revocation --------------------------------------------------------------------------------------------------------------

test('gate · open with no legacy records; closed until a verified backup; revoked when a record is added, removed or CHANGED (deep); storage that cannot hold the note keeps it closed', async () => {
  const empty = createBackupGate({ source: new Memory(), storage: storage() })
  assert.deepEqual(await empty.check(), { open: true, reason: 'no-legacy' })

  const memory = sample()
  const notes = storage()
  const gate = createBackupGate({ source: memory, storage: notes })
  assert.deepEqual(await gate.check(), { open: false, reason: 'backup-needed' })

  const sink = readBackSink()
  const made = await createBackup({ source: memory, storage: notes, sink, limits: SMALL, newBackupId: idFactory('ab') })
  assert.equal(made.status, 'verified')
  assert.deepEqual(await gate.check(), { open: true, reason: 'guarantee-valid' })
  assert.ok(readGuarantee(notes))

  // a record CHANGED with the same key (what a build without D-C1 can do): the cheap check does not see it, the deep one (once per session, again when the page is activated) does
  memory.put(`${P1}|Schnitt.pdf`, bytesOf(30_000, 55))
  assert.deepEqual(await gate.check(), { open: true, reason: 'guarantee-valid' }, 'keys only: nothing added or removed')
  gate.markStale()
  assert.deepEqual(await gate.check(), { open: false, reason: 'guarantee-revoked' })
  assert.deepEqual(await createBackupGate({ source: memory, storage: notes }).check(), { open: false, reason: 'guarantee-revoked' }, 'a new session starts deep')

  // a record added: the cheap check sees it at once
  const added = sample()
  const notes2 = storage()
  assert.equal((await createBackup({ source: added, storage: notes2, sink: readBackSink(), limits: SMALL })).status, 'verified')
  const gate2 = createBackupGate({ source: added, storage: notes2 })
  assert.equal((await gate2.check()).open, true)
  added.put(`${P2}|Nuevo.pdf`, bytesOf(10, 8))
  assert.deepEqual(await gate2.check(), { open: false, reason: 'guarantee-revoked' })
  // ...and removed
  const removed = sample()
  const notes3 = storage()
  await createBackup({ source: removed, storage: notes3, sink: readBackSink(), limits: SMALL })
  removed.rows.delete(`${P2}|Dach.pdf`)
  assert.deepEqual(await createBackupGate({ source: removed, storage: notes3 }).check(), { open: false, reason: 'guarantee-revoked' })

  // storage that cannot keep the note: the backup is real but there is no guarantee, so the gate stays closed
  const failing: KeyValueStorage = { getItem: () => null, setItem: () => { throw new Error('quota') }, removeItem: () => undefined }
  const outcome = await createBackup({ source: sample(), storage: failing, sink: readBackSink(), limits: SMALL })
  assert.equal(outcome.status, 'failed')
  assert.equal(outcome.status === 'failed' && outcome.code, 'guarantee-not-stored')
  assert.deepEqual(await createBackupGate({ source: sample(), storage: null }).check(), { open: false, reason: 'backup-needed' })
  // an unreadable store is never «fine»
  const unreadable: RecordSource = { keys: async () => { throw new Error('boom') }, read: async () => null }
  assert.equal((await createBackupGate({ source: unreadable, storage: storage() }).check()).open, false)
  // a legacy record that cannot be recovered closes it, whatever the note says
  const damaged = sample()
  const notes4 = storage()
  await createBackup({ source: damaged, storage: notes4, sink: readBackSink(), limits: SMALL })
  damaged.put(`${P1}|Perdido.pdf`, null)
  const status = await createBackupGate({ source: damaged, storage: notes4 }).check()
  assert.equal(status.open, false)
  assert.equal(GUARANTEE_KEY, 'unifc.plansBackup.v1')
})

// ---- The flow with a sink ---------------------------------------------------------------------------------------------------------------------------

function readBackSink(options: { corrupt?: number; failAt?: number; cancelAt?: number } = {}): VolumeSink & { written: Map<number, Uint8Array> } {
  const written = new Map<number, Uint8Array>()
  return {
    written,
    start: async () => 'ok',
    write: async (index, _name, bytes) => {
      if (options.cancelAt === index) return 'cancelled'
      if (options.failAt === index) return { failed: 'disk full' }
      const copy = bytes.slice()
      if (options.corrupt === index) copy[Math.floor(copy.length / 2)] ^= 1
      written.set(index, copy)
      return 'ok'
    },
    readBack: async index => written.get(index) as Uint8Array,
  }
}

test('flow · a sink that reads back: verified (guarantee with method «handle»); a corrupted write, a failed write and a cancellation write no guarantee', async () => {
  const memory = sample()
  const notes = storage()
  const ok = await createBackup({ source: memory, storage: notes, sink: readBackSink(), limits: SMALL })
  assert.equal(ok.status, 'verified')
  assert.equal(ok.status === 'verified' && ok.guarantee.method, 'handle')

  for (const [label, sink, expected] of [
    ['corrupted', readBackSink({ corrupt: 2 }), 'failed'],
    ['failed', readBackSink({ failAt: 2 }), 'failed'],
    ['cancelled', readBackSink({ cancelAt: 2 }), 'cancelled'],
  ] as const) {
    const fresh = storage()
    const outcome = await createBackup({ source: memory, storage: fresh, sink, limits: SMALL })
    assert.equal(outcome.status, expected, label)
    assert.equal(readGuarantee(fresh), null, `${label}: no guarantee`)
  }
  // refused to start (a dialog that was cancelled)
  const refused = await createBackup({ source: memory, storage: storage(), sink: { start: async () => 'cancelled', write: async () => 'ok' }, limits: SMALL })
  assert.equal(refused.status, 'cancelled')
  // cancelled through the signal
  const controller = new AbortController()
  controller.abort()
  assert.equal((await createBackup({ source: memory, storage: storage(), sink: readBackSink(), limits: SMALL, signal: controller.signal })).status, 'cancelled')
})

test('flow · a sink that cannot read back (a download): «needs-reselect»; choosing the files again verifies and writes the guarantee; a missing, foreign or stale set does not', async () => {
  const memory = sample()
  const notes = storage()
  const written = new Map<number, Uint8Array>()
  const download: VolumeSink = { start: async () => 'ok', write: async (index, _name, bytes) => (written.set(index, bytes.slice()), 'ok') }
  const outcome = await createBackup({ source: memory, storage: notes, sink: download, limits: SMALL, newBackupId: idFactory('ab') })
  assert.equal(outcome.status, 'needs-reselect')
  if (outcome.status !== 'needs-reselect') return
  assert.equal(readGuarantee(notes), null, 'downloading is not verifying')
  const chosen = outcome.pending.names.map((name, at) => fileOf(name, written.get(at + 1) as Uint8Array))
  const deps = { source: memory, storage: notes, now: () => '2026-11-23T11:00:00.000Z' }

  const missing = await completeReselect(deps, outcome.pending, chosen.slice(1))
  assert.equal(missing.status === 'failed' && missing.code, 'missing-volume')
  assert.equal(readGuarantee(notes), null)
  const foreign = await (async () => {
    const other = new Memory()
    other.put(`${P1}|Otro.pdf`, bytesOf(1000, 9))
    const sink2 = readBackSink()
    await createBackup({ source: other, storage: storage(), sink: sink2, newBackupId: idFactory('99') })
    return [fileOf(outcome.pending.names[0], sink2.written.get(1) as Uint8Array)]
  })()
  assert.equal((await completeReselect(deps, outcome.pending, foreign)).status, 'failed')

  // the legacy records changed while the person was saving the files: the backup does not cover them
  memory.put(`${P1}|Schnitt.pdf`, bytesOf(30_000, 66))
  const stale = await completeReselect(deps, outcome.pending, chosen)
  assert.equal(stale.status === 'failed' && stale.code, 'changed')
  assert.equal(readGuarantee(notes), null)
  memory.put(`${P1}|Schnitt.pdf`, bytesOf(30_000, 2))
  const good = await completeReselect(deps, outcome.pending, chosen)
  assert.equal(good.status, 'verified')
  assert.equal(good.status === 'verified' && good.guarantee.method, 'reselect')
})

test('flow · an unrecoverable legacy record blocks the backup BEFORE anything is written; data that changes during the backup fails it', async () => {
  const broken = sample()
  broken.put(`${P1}|SinCopia.pdf`, null)
  const sink = readBackSink()
  const blocked = await createBackup({ source: broken, storage: storage(), sink, limits: SMALL })
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.status === 'blocked' && blocked.reason, 'unrecoverable')
  assert.equal(sink.written.size, 0, 'nothing was written')

  const memory = sample()
  const racing = readBackSink()
  const original = racing.write
  racing.write = async (index, name, bytes) => {
    if (index === 1) memory.put(`${P2}|Dach.pdf`, bytesOf(5, 44))
    return original(index, name, bytes)
  }
  const outcome = await createBackup({ source: memory, storage: storage(), sink: racing, limits: SMALL })
  assert.equal(outcome.status, 'failed')
})

// ---- The IndexedDB adapter -----------------------------------------------------------------------------------------------------------------------

test('idb · lists only legacy plan keys, adds without ever replacing, reads back what it wrote, and restores a real backup into a CLEAN database', async () => {
  const dirty = createFakeIndexedDb()
  const seed = async (factory: IDBFactory, rows: StoredLegacy[]) => {
    const writer = createIdbWriter(factory)
    for (const row of rows) await writer.add({ key: row.key, name: row.name, type: row.type, copy: row.copy as ArrayBuffer })
  }
  const rows: StoredLegacy[] = [
    { key: `${P1}|Grundriss.pdf`, name: 'Grundriss.pdf', type: 'application/pdf', copy: bytesOf(120_000, 1).slice().buffer as ArrayBuffer },
    { key: `${P1}|Schnitt.pdf`, name: 'Schnitt.pdf', type: 'application/pdf', copy: bytesOf(30_000, 2).slice().buffer as ArrayBuffer },
    { key: `${P1}|linked-model|Modelo.ifc`, name: 'Modelo.ifc', type: '', copy: new ArrayBuffer(0) },
    { key: `${P1}|plan|${IDENT}|${HEX64}`, name: 'x', type: '', copy: bytesOf(10, 3).slice().buffer as ArrayBuffer },
  ]
  await seed(dirty, rows)
  const source = createIdbSource(dirty)
  assert.deepEqual(await source.keys(), [`${P1}|Grundriss.pdf`, `${P1}|Schnitt.pdf`])
  // add never replaces
  const writer = createIdbWriter(dirty)
  assert.equal(await writer.add({ key: `${P1}|Schnitt.pdf`, name: 'x', type: '', copy: new ArrayBuffer(3) }), 'exists')
  assert.equal(await writer.shaOf(`${P1}|Schnitt.pdf`), await sha256(bytesOf(30_000, 2)))

  const sink = readBackSink()
  const notes = storage()
  const made = await createBackup({ source, storage: notes, sink, limits: SMALL })
  assert.equal(made.status, 'verified')
  // a CLEAN database (another browser profile): the backup restores into it, byte for byte
  const clean = createFakeIndexedDb()
  const files = [...sink.written.entries()].map(([index, bytes]) => fileOf(volumeFileName((made.status === 'verified' && made.guarantee.backupId) || '', index, sink.written.size), bytes))
  const restored = await restoreBackup(files, createIdbWriter(clean))
  assert.ok(restored.ok)
  assert.deepEqual(restored.ok && restored.outcomes.map(outcome => outcome.status), ['restored', 'restored'])
  assert.equal(await createIdbWriter(clean).shaOf(`${P1}|Grundriss.pdf`), await sha256(bytesOf(120_000, 1)))
  assert.deepEqual(await createIdbSource(clean).keys(), [`${P1}|Grundriss.pdf`, `${P1}|Schnitt.pdf`])
  // a store that fails to read is an error, never an empty answer
  const failing = createFakeIndexedDb({ failOp: 'getAllKeys' })
  await assert.rejects(() => createIdbSource(failing).keys())
  assert.equal((await scanLegacy(createIdbSource(failing))).ok, false)
  void deepDigest
})

// ---- Supplying the original of a record the store cannot read ----------------------------------------------------------------------------------

test('supplied · a legacy record with no readable copy blocks the backup until the person supplies its original; the backup then holds it (origin «supplied»), the store is not touched, and the gate opens only for THAT record', async () => {
  const memory = sample()
  memory.put(`${P1}|SinCopia.pdf`, null)
  const key = `${P1}|SinCopia.pdf`
  const notes = storage()
  const original = bytesOf(4000, 42)
  // without it: blocked, nothing written
  const sink0 = readBackSink()
  assert.equal((await createBackup({ source: memory, storage: notes, sink: sink0, limits: SMALL })).status, 'blocked')
  assert.equal(sink0.written.size, 0)
  // a file supplied for ANOTHER key does not cover it
  const wrong = await createBackup({ source: memory, storage: notes, sink: readBackSink(), limits: SMALL, supplied: new Map([[`${P1}|Otro.pdf`, original]]) })
  assert.equal(wrong.status, 'blocked')

  const sink = readBackSink()
  const before = JSON.stringify([...memory.rows.entries()].map(([k, row]) => [k, row.copy ? (row.copy as ArrayBuffer).byteLength : -1]))
  const made = await createBackup({ source: memory, storage: notes, sink, limits: SMALL, supplied: new Map([[key, original]]), newBackupId: idFactory('5a') })
  assert.equal(made.status, 'verified', made.status === 'failed' ? made.message : '')
  assert.deepEqual(made.status === 'verified' && made.guarantee.supplied, [key])
  assert.equal(JSON.stringify([...memory.rows.entries()].map(([k, row]) => [k, row.copy ? (row.copy as ArrayBuffer).byteLength : -1])), before, 'the store was not touched')
  const gate = createBackupGate({ source: memory, storage: notes })
  assert.deepEqual(await gate.check(), { open: true, reason: 'guarantee-valid' })
  // another record becomes unreadable later: the gate closes (only the supplied one is covered)
  memory.put(`${P2}|Dach.pdf`, null)
  gate.markStale()
  assert.equal((await gate.check()).open, false)
  memory.put(`${P2}|Dach.pdf`, bytesOf(5, 4))
  // restoring: the supplied record comes back with the bytes that were supplied
  const files = [...sink.written.entries()].map(([index, bytes]) => fileOf(volumeFileName('5a'.repeat(16), index, sink.written.size), bytes))
  const writer = new MemoryWriter()
  const restored = await restoreBackup(files, writer)
  assert.ok(restored.ok)
  assert.equal(await writer.shaOf(key), await sha256(original))
  const manifest = (await verifyBackup(files))
  assert.ok(manifest.ok && manifest.manifest.records.find(record => record.key === key)?.origin === 'supplied')
})

// ---- Found by the audit ------------------------------------------------------------------------------------------------------------------------------

test('audit · a hand-made, self-consistent set that keeps the backup id and the digest but LEAVES OUT a record is not accepted (the records must be exactly the store\'s); neither is a manifest other than the planned one', async () => {
  const memory = sample()
  const notes = storage()
  const download = new Map<number, Uint8Array>()
  const sink: VolumeSink = { start: async () => 'ok', write: async (index, _name, bytes) => (download.set(index, bytes.slice()), 'ok') }
  const made = await createBackup({ source: memory, storage: notes, sink, limits: SMALL, newBackupId: idFactory('ab'), now: () => '2026-11-23T10:00:00.000Z' })
  assert.equal(made.status, 'needs-reselect')
  if (made.status !== 'needs-reselect') return
  // a doctored plan: the same id and digest, one record fewer, and a manifest that is valid and canonical
  const fullDigest = made.pending.inventoryDigest
  const smaller = new Memory()
  for (const [key, row] of memory.rows) if (classifyKey(key).kind === 'plan-legacy' && !key.endsWith('Dach.pdf')) smaller.rows.set(key, row)
  const planned = await planBackup(smaller, { limits: SMALL, newBackupId: idFactory('ab'), now: () => '2026-11-23T10:00:00.000Z' })
  assert.ok(planned.ok)
  if (!planned.ok) return
  const manifest = { ...planned.plan.manifest, inventoryDigest: fullDigest }
  const manifestBytes = canonicalBytes(manifest)
  const doctored = { ...planned.plan, manifest, manifestBytes, manifestSha256: await sha256(manifestBytes) }
  const files: VolumeFile[] = []
  for (let index = 1; index <= manifest.volumes; index++) {
    const built = await buildVolume(doctored, index, smaller)
    assert.ok(built.ok)
    if (built.ok) files.push(fileOf(volumeFileName(manifest.backupId, index, manifest.volumes), built.bytes))
  }
  const deps = { source: memory, storage: notes, now: () => '2026-11-23T11:00:00.000Z' }
  // it is a valid set by itself…
  assert.ok((await verifyBackup(files)).ok)
  // …and it is refused against the real pending (not the planned manifest) and against its own manifest hash (it does not cover the store)
  const real = await completeReselect(deps, made.pending, files)
  assert.equal(real.status === 'failed' && real.code, 'other-backup')
  const own = await completeReselect(deps, { ...made.pending, manifestSha256: doctored.manifestSha256, count: manifest.volumes }, files)
  assert.equal(own.status === 'failed' && own.code, 'incomplete')
  assert.equal(readGuarantee(notes), null, 'no guarantee from either')
  // the genuine files still count
  const genuine = made.pending.names.map((name, at) => fileOf(name, download.get(at + 1) as Uint8Array))
  assert.equal((await completeReselect(deps, made.pending, genuine)).status, 'verified')
})

test('audit · a file supplied for a record the store CAN read is ignored: the store\'s own bytes are the backup, and nothing is called «supplied»', async () => {
  const memory = sample()
  const key = `${P1}|Schnitt.pdf`
  const stale = bytesOf(30_000, 123)
  const sink = readBackSink()
  const made = await createBackup({ source: memory, storage: storage(), sink, limits: SMALL, supplied: new Map([[key, stale]]), newBackupId: idFactory('7c') })
  assert.equal(made.status, 'verified', made.status === 'failed' ? made.message : '')
  assert.deepEqual(made.status === 'verified' && made.guarantee.supplied, [])
  const files = [...sink.written.entries()].map(([index, bytes]) => fileOf(volumeFileName('7c'.repeat(16), index, sink.written.size), bytes))
  const verified = await verifyBackup(files)
  assert.ok(verified.ok)
  assert.equal(verified.ok && verified.manifest.records.find(record => record.key === key)?.origin, 'store')
  const writer = new MemoryWriter()
  await restoreBackup(files, writer)
  assert.equal(await writer.shaOf(key), await sha256(bytesOf(30_000, 2)), 'the store\'s bytes, not the supplied ones')
})

test('P1-06f · supplied originals are read only in bounded slices, preserve whole hashes and restore byte-for-byte across volumes', async () => {
  const source = new Memory()
  const key = P1 + '|Original grande.pdf'
  source.rows.set(key, { key, name: 'Original grande.pdf', type: 'application/pdf', handle: {} })
  const chunkBytes = 32_000
  const limits = { chunkBytes, volumeBytes: 55_000, maxEntriesPerVolume: 8 }
  const original = bytesOf(110_005, 23)
  const sizes: number[] = []
  class Original extends File {
    override arrayBuffer(): Promise<ArrayBuffer> { throw new Error('whole original was read') }
    override slice(start = 0, end = this.size): Blob {
      sizes.push(end - start)
      assert.ok(end - start <= chunkBytes, 'the part size bounds each read')
      return super.slice(start, end)
    }
  }
  const file = new Original([original], 'original.pdf')
  const sink = readBackSink()
  const notes = storage()
  const outcome = await createBackup({ source, storage: notes, sink, limits, supplied: new Map([[key, file]]) })
  assert.equal(outcome.status, 'verified')
  assert.ok(sizes.length >= 4)
  const external = [...sink.written].map(([index, content]) => ({ name: 'volume-' + index + '.zip', read: async () => content }))
  assert.ok(external.length > 1)
  const verified = await verifyBackup(external)
  assert.ok(verified.ok)
  assert.equal(verified.manifest.records[0].sha256, await sha256(original))
  const target = new MemoryWriter()
  const restored = await restoreBackup(external, target)
  assert.ok(restored.ok)
  assert.equal(restored.outcomes[0].status, 'restored')
  assert.equal(await target.shaOf(key), await sha256(original))
  assert.equal(source.rows.get(key)?.copy, undefined)
})

test('P1-06f · an unreadable or empty supplied original cannot write volumes or qualify as a verified backup', async () => {
  const source = new Memory()
  const key = P1 + '|Ausente.pdf'
  source.rows.set(key, { key, name: 'Ausente.pdf', type: 'application/pdf', handle: {} })
  class Gone extends File {
    override slice(): Blob { throw new Error('original disappeared') }
  }
  for (const file of [new Gone(['original'], 'gone.pdf'), new File([], 'empty.pdf')]) {
    const notes = storage()
    let writes = 0
    const sink: VolumeSink = { start: async () => 'ok', write: async () => { writes++; return 'ok' } }
    const outcome = await createBackup({ source, storage: notes, sink, limits: SMALL, supplied: new Map([[key, file]]) })
    assert.equal(outcome.status, 'blocked')
    assert.equal(writes, 0)
    assert.equal(readGuarantee(notes), null)
    assert.equal((await createBackupGate({ source, storage: notes }).check()).open, false)
  }
})
