import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFakeIndexedDb } from '../../projectFolder/binding/fakeIndexedDb.ts'
import { sha256 } from '../../projectFolder/storage/sha256.ts'
import { PLAN_PERSIST_BUDGET, recallLegacyPlan, recallPlan, recallPlanVersion, rememberPlan, snapshotPlan, storePlan } from './planStore.ts'
import { newPlanKey } from './planKeys.ts'

// D-C1 commit 3 — the immutable store: bytes of one revision of one plan reference under `<project>|plan|<Identification>|<sha256>`, written with `add`, verified by reading back, never replaced;
// legacy records only read; a build without D-C1 and this one on the same database.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const IDENT_1 = 'aBcDeFgHiJkLmNoPqRsTuV'
const IDENT_2 = 'wXyZ0123456789_$AbCdEf'
const bytesOf = (size: number, seed: number) => Uint8Array.from({ length: size }, (_, at) => (at * 13 + seed * 7) & 0xff)
const fileOf = (name: string, bytes: Uint8Array) => new File([bytes.slice().buffer], name, { type: 'application/pdf' })

const useDatabase = (options: Parameters<typeof createFakeIndexedDb>[0] = {}) => {
  const factory = createFakeIndexedDb(options)
  ;(globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = factory
  return factory
}
const rawRows = async (factory: IDBFactory): Promise<Record<string, { key: string; copy: ArrayBuffer }>> =>
  new Promise((resolve, reject) => {
    const request = factory.open('unifc-plans', 1)
    request.onsuccess = () => {
      const all = request.result.transaction('files').objectStore('files').getAll()
      all.onsuccess = () => {
        request.result.close()
        resolve(Object.fromEntries((all.result as { key: string; copy: ArrayBuffer }[]).map(row => [row.key, row])))
      }
      all.onerror = () => reject(all.error)
    }
    request.onerror = () => reject(request.error)
  })
const rawPut = async (factory: IDBFactory, row: Record<string, unknown>) =>
  new Promise<void>((resolve, reject) => {
    const request = factory.open('unifc-plans', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'key' })
    request.onsuccess = () => {
      const put = request.result.transaction('files', 'readwrite').objectStore('files').put(row)
      put.onsuccess = () => {
        request.result.close()
        resolve()
      }
      put.onerror = () => reject(put.error)
    }
    request.onerror = () => reject(request.error)
  })

async function snap(file: File) {
  const result = await snapshotPlan(file, { estimate: async () => undefined })
  assert.ok(result.ok, result.ok ? '' : result.message)
  if (!result.ok) throw new Error('unreachable')
  return result.snapshot
}

// ---- snapshot: budget, sizes, reading once --------------------------------------------------------------------------------------------------------

test('snapshot · the size is checked BEFORE reading: the exact budget is read once, one byte over is never read; invalid sizes are never read; a quota hint and a failing read are answered', async () => {
  const spy = (size: unknown) => {
    const calls = { read: 0 }
    return { calls, file: { size, name: 'p.pdf', type: 'application/pdf', arrayBuffer: async () => (calls.read++, new ArrayBuffer(typeof size === 'number' ? Math.min(size, 16) : 0)) } as unknown as File }
  }
  const budget = 1000
  const at = spy(budget)
  const ok = await snapshotPlan(at.file, { budget, estimate: async () => undefined })
  assert.equal(ok.ok, true)
  assert.equal(at.calls.read, 1, 'read once, not twice')
  for (const size of [budget + 1, PLAN_PERSIST_BUDGET + 1, 2 ** 40]) {
    const over = spy(size)
    const result = await snapshotPlan(over.file, { budget: Math.min(budget, size - 1), estimate: async () => undefined })
    assert.deepEqual([result.ok, !result.ok && result.code], [false, 'over-budget'], String(size))
    assert.equal(over.calls.read, 0, `${size} bytes: never read`)
  }
  assert.equal(PLAN_PERSIST_BUDGET, 64 * 1024 * 1024, 'the provisional budget of persistence is 64 MiB')
  const defaultBudget = spy(PLAN_PERSIST_BUDGET + 1)
  assert.equal((await snapshotPlan(defaultBudget.file, { estimate: async () => undefined })).ok, false)
  assert.equal(defaultBudget.calls.read, 0)
  for (const size of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, undefined, null, '10']) {
    const bad = spy(size)
    const result = await snapshotPlan(bad.file, { estimate: async () => undefined })
    assert.deepEqual([result.ok, !result.ok && result.code], [false, 'invalid-size'], String(size))
    assert.equal(bad.calls.read, 0)
  }
  const crowded = spy(500)
  const low = await snapshotPlan(crowded.file, { estimate: async () => ({ quota: 10_000, usage: 9_500 }) })
  assert.equal(!low.ok && low.code, 'quota-low')
  assert.equal(crowded.calls.read, 0)
  const room = await snapshotPlan(spy(500).file, { estimate: async () => ({ quota: 1_000_000, usage: 10 }) })
  assert.equal(room.ok, true)
  const broken = await snapshotPlan({ size: 10, name: 'x', type: '', arrayBuffer: async () => Promise.reject(new Error('NotReadableError')) } as unknown as File, { estimate: async () => undefined })
  assert.equal(!broken.ok && broken.code, 'unreadable')
  // the hash is of the bytes read, once
  const real = bytesOf(5000, 1)
  const shot = await snap(fileOf('a.pdf', real))
  assert.equal(shot.sha256, await sha256(real))
})

// ---- store: immutable, verified, coexisting ------------------------------------------------------------------------------------------------------

test('store · C00 at the store: two plans with the SAME NAME and different bytes (two references) are two records and each is recalled as itself', async () => {
  const factory = useDatabase()
  const ground = await snap(fileOf('Grundriss.pdf', bytesOf(4000, 1)))
  const first = await snap(fileOf('Grundriss.pdf', bytesOf(4000, 2)))
  assert.equal((await storePlan(PROJECT, IDENT_1, ground)).ok, true)
  assert.equal((await storePlan(PROJECT, IDENT_2, first)).ok, true)
  const a = await recallPlanVersion(PROJECT, IDENT_1, ground.sha256)
  const b = await recallPlanVersion(PROJECT, IDENT_2, first.sha256)
  assert.equal(a.status, 'verified')
  assert.equal(b.status, 'verified')
  assert.equal(await sha256(new Uint8Array(await (a.status === 'verified' ? a.file : new File([], 'x')).arrayBuffer())), ground.sha256)
  assert.equal(await sha256(new Uint8Array(await (b.status === 'verified' ? b.file : new File([], 'x')).arrayBuffer())), first.sha256)
  assert.equal(Object.keys(await rawRows(factory)).length, 2)
  // a reference asks for bytes it does not have: absent, never «the other one»
  assert.equal((await recallPlanVersion(PROJECT, IDENT_1, first.sha256)).status, 'absent')
  assert.equal((await recallPlanVersion(OTHER, IDENT_1, ground.sha256)).status, 'absent')
})

test('store · two copies A and B (same project and Identification, different bytes) coexist without contamination; identical bytes share one record; a replaced file keeps the previous revision', async () => {
  const factory = useDatabase()
  const a = await snap(fileOf('plan.pdf', bytesOf(3000, 10)))
  const b = await snap(fileOf('plan.pdf', bytesOf(3000, 11)))
  assert.deepEqual([(await storePlan(PROJECT, IDENT_1, a)).ok, (await storePlan(PROJECT, IDENT_1, b)).ok], [true, true])
  const keys = Object.keys(await rawRows(factory)).sort()
  assert.deepEqual(keys, [newPlanKey(PROJECT, IDENT_1, a.sha256), newPlanKey(PROJECT, IDENT_1, b.sha256)].sort() as string[])
  // each IFC asks for its own hash and gets exactly its own bytes
  for (const shot of [a, b]) {
    const got = await recallPlanVersion(PROJECT, IDENT_1, shot.sha256)
    assert.equal(got.status, 'verified')
    assert.equal(got.status === 'verified' && (await sha256(new Uint8Array(await got.file.arrayBuffer()))), shot.sha256)
  }
  // identical bytes: the same record, «exists», still verified
  const again = await storePlan(PROJECT, IDENT_1, a)
  assert.deepEqual([again.ok, again.ok && again.status], [true, 'exists'])
  assert.equal(Object.keys(await rawRows(factory)).length, 2)
})

test('store · a key that exists is never replaced; a record whose bytes are not the hash of its key is «verify-failed» / «damaged» and is left as it is', async () => {
  const factory = useDatabase()
  const real = await snap(fileOf('plan.pdf', bytesOf(2000, 3)))
  const key = newPlanKey(PROJECT, IDENT_1, real.sha256) as string
  await rawPut(factory, { key, name: 'plan.pdf', copy: bytesOf(2000, 99).buffer, type: 'application/pdf' })
  const before = await rawRows(factory)
  const result = await storePlan(PROJECT, IDENT_1, real)
  assert.deepEqual([result.ok, !result.ok && result.code], [false, 'verify-failed'])
  const after = await rawRows(factory)
  assert.equal(await sha256(new Uint8Array(after[key].copy)), await sha256(new Uint8Array(before[key].copy)), 'the damaged record was not replaced')
  const recalled = await recallPlanVersion(PROJECT, IDENT_1, real.sha256)
  assert.equal(recalled.status, 'damaged')
})

test('store · failures are answered, never silent and never «stored»: no room, an operation that fails, a database that cannot be opened, a malformed key', async () => {
  const shot = await snap(fileOf('plan.pdf', bytesOf(500, 4)))
  useDatabase({ quotaOnAdd: true })
  const full = await storePlan(PROJECT, IDENT_1, shot)
  assert.deepEqual([full.ok, !full.ok && full.code], [false, 'quota'])
  assert.equal((await recallPlanVersion(PROJECT, IDENT_1, shot.sha256)).status, 'absent', 'nothing was stored')
  useDatabase({ failOp: 'add' })
  const failed = await storePlan(PROJECT, IDENT_1, shot)
  assert.deepEqual([failed.ok, !failed.ok && failed.code], [false, 'failed'])
  useDatabase({ failOpen: true })
  const closed = await storePlan(PROJECT, IDENT_1, shot)
  assert.deepEqual([closed.ok, !closed.ok && closed.code], [false, 'unavailable'])
  useDatabase()
  for (const [project, ident] of [['', IDENT_1], ['a|b', IDENT_1], [PROJECT, 'short'], [PROJECT, '']] as const) {
    const bad = await storePlan(project, ident, shot)
    assert.deepEqual([bad.ok, !bad.ok && bad.code], [false, 'invalid-key'])
  }
  assert.equal((await recallPlanVersion(PROJECT, 'short', shot.sha256)).status, 'absent')
  useDatabase({ failOp: 'get' })
  assert.equal((await recallPlanVersion(PROJECT, IDENT_1, shot.sha256)).status, 'unavailable')
})

test('store · two tabs storing the same revision at once: one «stored», one «exists», both verified, one record', async () => {
  const factory = useDatabase()
  const shot = await snap(fileOf('plan.pdf', bytesOf(1500, 5)))
  const [one, two] = await Promise.all([storePlan(PROJECT, IDENT_1, shot), storePlan(PROJECT, IDENT_1, shot)])
  assert.deepEqual([one.ok, two.ok], [true, true])
  assert.deepEqual([one.ok && one.status, two.ok && two.status].sort(), ['exists', 'stored'])
  assert.equal(Object.keys(await rawRows(factory)).length, 1)
})

// ---- legacy: read only, never an association, and a build without D-C1 alongside -----------------------------------------------------------------------

test('legacy · the old records are read as candidates and never changed; the new code writes none; a build without D-C1 does not see the new records and keeps writing its own', async () => {
  const factory = useDatabase()
  // what a build WITHOUT D-C1 wrote: two plans with one name replaced each other, the last one stays
  await rememberPlan(PROJECT, fileOf('Grundriss.pdf', bytesOf(3000, 20)))
  await rememberPlan(PROJECT, fileOf('Grundriss.pdf', bytesOf(3000, 21)))
  const legacyKey = `${PROJECT}|Grundriss.pdf`
  const before = await rawRows(factory)
  const beforeSha = await sha256(new Uint8Array(before[legacyKey].copy))

  const candidate = await recallLegacyPlan(PROJECT, 'Grundriss.pdf')
  assert.equal(candidate.status, 'found')
  assert.equal(candidate.status === 'found' && candidate.sha256, await sha256(bytesOf(3000, 21)), 'the last one is what is there; the first is gone and cannot be recovered by D-C1')
  assert.equal((await recallLegacyPlan(PROJECT, 'Otro.pdf')).status, 'absent')
  assert.equal((await recallLegacyPlan('', 'x.pdf')).status, 'absent')

  // new records are written; the legacy ones stay byte for byte
  const shot = await snap(fileOf('Grundriss.pdf', bytesOf(3000, 22)))
  assert.equal((await storePlan(PROJECT, IDENT_1, shot)).ok, true)
  const after = await rawRows(factory)
  assert.equal(await sha256(new Uint8Array(after[legacyKey].copy)), beforeSha, 'the legacy record is untouched')
  assert.deepEqual(Object.keys(after).sort(), [legacyKey, newPlanKey(PROJECT, IDENT_1, shot.sha256) as string].sort())
  // the build without D-C1 reads by name: it still gets ITS record, and never the new one (it asks again: the safe failure)
  const old = await recallPlan(PROJECT, 'Grundriss.pdf')
  assert.equal(old && (await sha256(new Uint8Array(await old.arrayBuffer()))), await sha256(bytesOf(3000, 21)))
  // (it asks by the file name of a reference, never by `plan|<Identification>|<hash>`: it cannot reach the new records, and with no legacy record for a name it finds nothing)
  assert.equal(await recallPlan(PROJECT, 'Dach.pdf'), null)
  // and it keeps writing its own key: the new code reads it only as a candidate again
  await rememberPlan(PROJECT, fileOf('Grundriss.pdf', bytesOf(3000, 23)))
  assert.equal((await recallLegacyPlan(PROJECT, 'Grundriss.pdf')).status, 'found')
  assert.equal(Object.keys(await rawRows(factory)).length, 2)
})

test('legacy · a record with no copy and a handle is not offered; linked-model keys are never plans', async () => {
  const factory = useDatabase()
  await rawPut(factory, { key: `${PROJECT}|SoloHandle.pdf`, name: 'SoloHandle.pdf', copy: new ArrayBuffer(0), type: '', handle: {} })
  assert.equal((await recallLegacyPlan(PROJECT, 'SoloHandle.pdf')).status, 'unreadable')
  await rawPut(factory, { key: `${PROJECT}|linked-model|Modelo.ifc`, name: 'Modelo.ifc', copy: bytesOf(10, 1).buffer, type: '' })
  assert.equal((await recallLegacyPlan(PROJECT, 'linked-model|Modelo.ifc')).status, 'absent')
})
