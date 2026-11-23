import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFakeIndexedDb } from '../../projectFolder/binding/fakeIndexedDb.ts'
import { sha256 } from '../../projectFolder/storage/sha256.ts'
import type { GateStatus } from './backup/planGuarantee.ts'
import { adoptOffered, offerFile, persistLevel, persistSnapshot, resolveReference, usableFile, type PersistDeps } from './planPersistence.ts'
import { newPlanKey } from './planKeys.ts'
import { PLAN_PERSIST_BUDGET, recallPlanVersion, rememberPlan, snapshotPlan } from './planStore.ts'

// D-C1 commit 5 (logic) — what becomes of each plan reference: memory / bytes-verified / ifc-saved, files that are only OFFERED until confirmed, and every reason a plan stays in memory.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const IDENT_1 = 'aBcDeFgHiJkLmNoPqRsTuV'
const IDENT_2 = 'wXyZ0123456789_$AbCdEf'
const bytesOf = (size: number, seed: number) => Uint8Array.from({ length: size }, (_, at) => (at * 13 + seed * 7) & 0xff)
const fileOf = (name: string, bytes: Uint8Array) => new File([bytes.slice().buffer], name, { type: 'application/pdf' })
const shaOf = (bytes: Uint8Array) => sha256(bytes)

const OPEN: GateStatus = { open: true, reason: 'no-legacy' }
const deps = (gate: GateStatus = OPEN): PersistDeps => ({ projectId: PROJECT, gate: { check: async () => gate }, newIdentification: () => IDENT_2 })
const useDatabase = (options: Parameters<typeof createFakeIndexedDb>[0] = {}) => {
  const factory = createFakeIndexedDb(options)
  ;(globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = factory
  return factory
}
const keysIn = (factory: IDBFactory): Promise<string[]> =>
  new Promise((resolve, reject) => {
    const request = factory.open('unifc-plans', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'key' })
    request.onsuccess = () => {
      const keys = request.result.transaction('files').objectStore('files').getAllKeys()
      keys.onsuccess = () => resolve((keys.result as string[]).slice().sort())
      keys.onerror = () => reject(keys.error)
    }
    request.onerror = () => reject(request.error)
  })
const bytesOfFile = async (file: File) => new Uint8Array(await file.arrayBuffer())

test('journey file · the declared hash and the bytes agree: stored and verified (memory → bytes-verified), and recalled later as itself', async () => {
  const factory = useDatabase()
  const bytes = bytesOf(4000, 1)
  const hash = await shaOf(bytes)
  const state = await resolveReference(deps(), { identification: IDENT_1, sha256: hash, name: 'Grundriss.pdf' }, fileOf('Grundriss.pdf', bytes))
  assert.equal(state.kind, 'verified')
  assert.deepEqual(await keysIn(factory), [newPlanKey(PROJECT, IDENT_1, hash) as string])
  assert.equal(persistLevel(state, false), 'bytes-verified')
  assert.equal(persistLevel(state, true), 'ifc-saved')
  // reopened later: no session file, the IFC declares (Identification, hash)
  const reopened = await resolveReference(deps(), { identification: IDENT_1, sha256: hash, name: 'Grundriss.pdf' })
  assert.equal(reopened.kind, 'verified')
  assert.equal(await shaOf(await bytesOfFile(usableFile(reopened) as File)), hash)
})

test('journey file · C00 and A/B: two plans with one name and different bytes, and two copies with the same Identification and different bytes, each get their own bytes back', async () => {
  useDatabase()
  const ground = bytesOf(3000, 1)
  const first = bytesOf(3000, 2)
  const refGround = { identification: IDENT_1, sha256: await shaOf(ground), name: 'Grundriss.pdf' }
  const refFirst = { identification: IDENT_2, sha256: await shaOf(first), name: 'Grundriss.pdf' }
  assert.equal((await resolveReference(deps(), refGround, fileOf('Grundriss.pdf', ground))).kind, 'verified')
  assert.equal((await resolveReference(deps(), refFirst, fileOf('Grundriss.pdf', first))).kind, 'verified')
  for (const [ref, bytes] of [[refGround, ground], [refFirst, first]] as const) {
    const back = await resolveReference(deps(), ref)
    assert.equal(back.kind, 'verified')
    assert.equal(await shaOf(await bytesOfFile(usableFile(back) as File)), await shaOf(bytes))
  }
  // copies A and B of one project: the same Identification, other bytes; each IFC asks for its own hash
  const a = bytesOf(2000, 10)
  const b = bytesOf(2000, 11)
  const refA = { identification: IDENT_1, sha256: await shaOf(a), name: 'p.pdf' }
  const refB = { identification: IDENT_1, sha256: await shaOf(b), name: 'p.pdf' }
  await resolveReference(deps(), refA, fileOf('p.pdf', a))
  await resolveReference(deps(), refB, fileOf('p.pdf', b))
  assert.equal(await shaOf(await bytesOfFile(usableFile(await resolveReference(deps(), refA)) as File)), refA.sha256)
  assert.equal(await shaOf(await bytesOfFile(usableFile(await resolveReference(deps(), refB)) as File)), refB.sha256)
})

test('memory · every reason a plan stays in the session is told and nothing is stored: over the budget (never read), no hash, a closed backup gate, no room, a failing store', async () => {
  const factory = useDatabase()
  const bytes = bytesOf(1500, 3)
  const hash = await shaOf(bytes)
  const ref = { identification: IDENT_1, sha256: hash, name: 'p.pdf' }
  // over the persistence budget: the file is never read
  let reads = 0
  const huge = { size: PLAN_PERSIST_BUDGET + 1, name: 'huge.pdf', type: 'application/pdf', arrayBuffer: async () => (reads++, new ArrayBuffer(1)) } as unknown as File
  const over = await resolveReference(deps(), { identification: IDENT_1, sha256: '', name: 'huge.pdf' }, huge)
  assert.deepEqual([over.kind, over.kind === 'session' && over.reason], ['session', 'over-budget'])
  assert.equal(reads, 0)
  assert.equal(usableFile(over), huge, 'it is still shown')
  // no hash declared by the IFC
  const noHash = await resolveReference(deps(), { identification: IDENT_1, sha256: '', name: 'p.pdf' }, fileOf('p.pdf', bytes))
  assert.deepEqual([noHash.kind, noHash.kind === 'session' && noHash.reason], ['session', 'no-hash'])
  // the backup gate is closed
  for (const reason of ['backup-needed', 'guarantee-revoked', 'unrecoverable-legacy', 'inventory-failed'] as const) {
    const closed = await resolveReference(deps({ open: false, reason }), ref, fileOf('p.pdf', bytes))
    assert.deepEqual([closed.kind, closed.kind === 'session' && closed.reason, closed.kind === 'session' && closed.message], ['session', 'gate-closed', reason])
  }
  assert.deepEqual(await keysIn(factory), [], 'nothing was stored by any of them')
  // no room / failing store: told, never «verified»
  useDatabase({ quotaOnAdd: true })
  const full = await resolveReference(deps(), ref, fileOf('p.pdf', bytes))
  assert.deepEqual([full.kind, full.kind === 'session' && full.reason], ['session', 'quota'])
  useDatabase({ failOp: 'add' })
  const failing = await resolveReference(deps(), ref, fileOf('p.pdf', bytes))
  assert.deepEqual([failing.kind, failing.kind === 'session' && failing.reason], ['session', 'store-failed'])
  assert.equal(persistLevel(failing, true), 'memory', 'a session file is never «saved», whatever the IFC says')
  // a malformed Identification can never name a record
  useDatabase()
  const invalid = await resolveReference(deps(), { identification: 'short', sha256: hash, name: 'p.pdf' }, fileOf('p.pdf', bytes))
  assert.deepEqual([invalid.kind, invalid.kind === 'session' && invalid.reason], ['session', 'invalid-key'])
})

test('changed · a file that is not the bytes the IFC declares (changed after it was attached, or chosen by hand) is OFFERED, not used and not stored, until the person confirms', async () => {
  const factory = useDatabase()
  const attached = bytesOf(2500, 4)
  const changed = bytesOf(2500, 5)
  const ref = { identification: IDENT_1, sha256: await shaOf(attached), name: 'p.pdf' }
  const afterEdit = await resolveReference(deps(), ref, fileOf('p.pdf', changed))
  assert.equal(afterEdit.kind, 'different')
  assert.equal(usableFile(afterEdit), undefined, 'not shown')
  assert.equal(afterEdit.kind === 'different' && afterEdit.expected, ref.sha256)
  assert.deepEqual(await keysIn(factory), [])
  // chosen by hand: the same hash is the plan; another is offered
  assert.equal((await offerFile(deps(), ref, fileOf('p.pdf', attached))).kind, 'verified')
  const other = await offerFile(deps(), ref, fileOf('p.pdf', changed))
  assert.equal(other.kind, 'different')
  // confirmed: stored first; the fix for the IFC carries the new hash and keeps the Identification
  const adopted = await adoptOffered(deps(), ref, { kind: 'different', file: (other as { file: File }).file, sha256: (other as { sha256: string }).sha256 })
  assert.equal(adopted.ok, true)
  assert.deepEqual(adopted.ok && adopted.fix, { sha256: await shaOf(changed) })
  assert.deepEqual(await keysIn(factory), [newPlanKey(PROJECT, IDENT_1, ref.sha256) as string, newPlanKey(PROJECT, IDENT_1, await shaOf(changed)) as string].sort())
  assert.equal((await recallPlanVersion(PROJECT, IDENT_1, ref.sha256)).status, 'verified', 'the previous revision is kept')
  // the file changes AGAIN between the offer and the confirmation: not adopted
  const wobbling = await adoptOffered(deps(), ref, { kind: 'different', file: fileOf('p.pdf', bytesOf(2500, 6)), sha256: await shaOf(changed) })
  assert.equal(wobbling.ok, false)
  assert.equal(wobbling.state.kind, 'different')
})

test('legacy · an old record is a CANDIDATE: never shown on its own; confirmed, it is stored under a new key (with a new Identification when the reference had none) and the old record is untouched', async () => {
  const factory = useDatabase()
  await rememberPlan(PROJECT, fileOf('Grundriss.pdf', bytesOf(3000, 20)))
  const legacyBefore = await keysIn(factory)
  assert.deepEqual(legacyBefore, [`${PROJECT}|Grundriss.pdf`])
  // an IFC of before D-C1: no hash (and here, no Identification either)
  const ref = { identification: '', sha256: '', name: 'Grundriss.pdf' }
  const state = await resolveReference(deps(), ref)
  assert.equal(state.kind, 'legacy-candidate')
  assert.equal(usableFile(state), undefined)
  // another name has no candidate
  assert.equal((await resolveReference(deps(), { ...ref, name: 'Otro.pdf' })).kind, 'missing')
  const offered = state as { file: File; sha256: string }
  const adopted = await adoptOffered(deps(), ref, { kind: 'legacy-candidate', ...offered })
  assert.equal(adopted.ok, true)
  assert.deepEqual(adopted.ok && adopted.fix, { sha256: offered.sha256, identification: IDENT_2 }, 'the Identification is made once and written with the hash')
  assert.deepEqual(await keysIn(factory), [`${PROJECT}|Grundriss.pdf`, newPlanKey(PROJECT, IDENT_2, offered.sha256) as string].sort())
  // with the gate closed nothing is stored and the IFC fix is NOT returned
  const factory2 = useDatabase()
  await rememberPlan(PROJECT, fileOf('Grundriss.pdf', bytesOf(3000, 20)))
  const candidate = (await resolveReference(deps(), ref)) as { file: File; sha256: string }
  const blocked = await adoptOffered(deps({ open: false, reason: 'backup-needed' }), ref, { kind: 'legacy-candidate', ...candidate })
  assert.equal(blocked.ok, false)
  assert.deepEqual([blocked.state.kind, blocked.state.kind === 'legacy-candidate' && blocked.state.gateClosed], ['legacy-candidate', true], 'the offer is not lost: it stays, waiting for the backup')
  assert.deepEqual(await keysIn(factory2), [`${PROJECT}|Grundriss.pdf`])
})

test('reopened · a reference with a hash is found, missing or damaged — never replaced by another file', async () => {
  const factory = useDatabase()
  const bytes = bytesOf(1000, 7)
  const hash = await shaOf(bytes)
  const ref = { identification: IDENT_1, sha256: hash, name: 'p.pdf' }
  assert.equal((await resolveReference(deps(), ref)).kind, 'missing')
  // another file under the same Identification does not answer for this hash
  await persistSnapshot(deps(), IDENT_1, (await snapshotPlan(fileOf('p.pdf', bytesOf(1000, 8)), { estimate: async () => undefined }) as { snapshot: never }).snapshot, fileOf('p.pdf', bytesOf(1000, 8)))
  assert.equal((await resolveReference(deps(), ref)).kind, 'missing')
  // a record damaged under the key of this hash
  await new Promise<void>((resolve, reject) => {
    const request = factory.open('unifc-plans', 1)
    request.onsuccess = () => {
      const put = request.result.transaction('files', 'readwrite').objectStore('files').put({ key: newPlanKey(PROJECT, IDENT_1, hash), name: 'p.pdf', copy: bytesOf(1000, 99).buffer, type: '' })
      put.onsuccess = () => resolve()
      put.onerror = () => reject(put.error)
    }
  })
  assert.equal((await resolveReference(deps(), ref)).kind, 'damaged')
})

test('legacy · when other references share the file name, the old record by name is NOT even offered (it cannot be attributed to any one); a unique stored revision by Identification still is', async () => {
  useDatabase()
  await rememberPlan(PROJECT, fileOf('Grundriss.pdf', bytesOf(3000, 30)))
  const ref = { identification: IDENT_1, sha256: '', name: 'Grundriss.pdf', sharedName: true }
  assert.equal((await resolveReference(deps(), ref)).kind, 'missing')
  assert.equal((await resolveReference(deps(), { ...ref, sharedName: false })).kind, 'legacy-candidate')
  // exactly one stored revision for the Identification (a plan restored from a package): offered; two: not guessed between
  const one = await snapshotPlan(fileOf('x.pdf', bytesOf(1000, 31)), { estimate: async () => undefined })
  assert.ok(one.ok)
  if (!one.ok) return
  assert.equal((await persistSnapshot(deps(), IDENT_2, one.snapshot, fileOf('x.pdf', bytesOf(1000, 31)))).kind, 'verified')
  const byIdentification = await resolveReference(deps(), { identification: IDENT_2, sha256: '', name: 'Otro.pdf', sharedName: true })
  assert.equal(byIdentification.kind, 'legacy-candidate')
  const two = await snapshotPlan(fileOf('y.pdf', bytesOf(1000, 32)), { estimate: async () => undefined })
  if (two.ok) await persistSnapshot(deps(), IDENT_2, two.snapshot, fileOf('y.pdf', bytesOf(1000, 32)))
  assert.equal((await resolveReference(deps(), { identification: IDENT_2, sha256: '', name: 'Otro.pdf', sharedName: true })).kind, 'missing')
})
