import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc, type Reference } from '../../newProject/generateProjectIfc.ts'
import { build } from '../../newProject/levels.ts'
import { encodeText } from '../../projectSetup/ifcSetup.ts'
import { createFakeIndexedDb } from '../binding/fakeIndexedDb.ts'
import { createBlobStore } from '../storage/blobStore.ts'
import { exportProjectPackage } from '../storage/exportPackage.ts'
import { recreatableFiles, verifyPackage, type VerifiedPackage } from '../storage/importPackage.ts'
import { sharedMemoryLocks } from '../storage/locks.ts'
import type { PackageResource } from '../storage/packageFormat.ts'
import { readOnly } from '../storage/readOnly.ts'
import type { ResourceRef } from '../storage/resourceInventory.ts'
import { SimFs } from '../storage/simFs.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { createBrowserResourceSource } from './browserResources.ts'
import { inspect, policyOf } from './partialPolicy.ts'
import { exportProjectPackage as exportProject } from '../storage/exportPackage.ts'
import { createPlanStoreAccess, type PlanStoreAccess } from './planStoreAccess.ts'
import { applyRelink, judgeRelink } from './relink.ts'
import { applyRestore } from './restoreApply.ts'
import { planRestore, restoreKey } from './restorePlan.ts'

// P1-06c.1 — the pure and store-facing modules of the integration: restoring the files of a package without ever overwriting (ADR-P1-06-03), the three-state relink (plan §3.2), the
// read-only policy of a partial recovery (plan §3.4) and the browser's resource source. The plan store of the product is the REAL one (`planStore.ts`) over an in-memory IndexedDB.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => new TextDecoder().decode(data)
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

const PLAN = 'Grundriß Äußere Wände.pdf'
const TWIN = 'Grundriss.pdf'
const refs: Reference[] = [
  { name: PLAN, kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.01, offset: { x: 1, y: 2 } } },
  { name: TWIN, kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 0.02, offset: { x: 0, y: 0 } } },
  { name: TWIN, kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.03, offset: { x: 3, y: 3 } } },
  { name: 'Prüfbericht.docx', kind: 'attachment', levelName: 'Erdgeschoss' },
  { name: 'Modell.ifc', kind: 'linked-model' },
]

// A real project package over a real folder (simulated), and the files its source holds, keyed by «level|name»
async function projectPackage(files: Record<string, Uint8Array>, references: Reference[] = refs): Promise<VerifiedPackage> {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test' })
  const ifc = encodeText(generateProjectIfc({ name: 'P', language: 'de', levels: build(1, 2, 'de'), references, catalog: [] }))
  assert.ok((await store.save({ projectId: PROJECT, bytes: ifc })).ok)
  const result = await exportProjectPackage(
    readOnly(fs.adapter('x')),
    {
      read: async (request: ResourceRef) => {
        const file = files[`${request.levelName}|${request.name}`] ?? files[request.name]
        return file ? { status: 'ok', bytes: file } : { status: 'missing', reason: 'no-copy' }
      },
    },
    { projectId: PROJECT }
  )
  assert.ok(result.ok, JSON.stringify(result))
  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok, JSON.stringify(verified))
  return verified.package
}

// A fresh in-memory IndexedDB for each test: the product's `planStore` reads `globalThis.indexedDB`
async function freshStore(): Promise<{ access: PlanStoreAccess; planStore: typeof import('../../newProject/underlay/planStore.ts'); puts: () => number }> {
  ;(globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = createFakeIndexedDb()
  const planStore = await import('../../newProject/underlay/planStore.ts')
  const real = createPlanStoreAccess()
  let puts = 0
  const access: PlanStoreAccess = { ...real, putIfAbsent: (...args) => (puts++, real.putIfAbsent(...args)) }
  return { access, planStore, puts: () => puts }
}
const file = (name: string, content: string) => new File([bytes(content)], name, { type: 'application/pdf' })

const everyResource = (pack: VerifiedPackage): PackageResource[] => pack.manifest.resources as PackageResource[]

const ALL = (): Record<string, Uint8Array> => ({
  [PLAN]: bytes('plan eg'),
  'Erdgeschoss|Grundriss.pdf': bytes('twin EG'),
  '1. Obergeschoss|Grundriss.pdf': bytes('twin OG'),
  'Prüfbericht.docx': bytes('docx'),
  'Modell.ifc': bytes('ISO-10303-21;\nDATA;\nENDSEC;\n'),
})

// ---- Conformance with the product's plan store -----------------------------------------------------------------------------------------

test('C2 · lo que escribe el acceso experimental lo lee el almacén REAL del producto, y lo que escribe el producto lo ve el acceso; el esquema no cambia', async () => {
  const { access, planStore } = await freshStore()
  const written = await access.putIfAbsent(PROJECT, { target: 'plan', name: PLAN, bytes: bytes('plan eg'), type: 'application/pdf', provenance: { origin: 'package', verification: 'package-hash', sha256: 'a'.repeat(64), referenceId: '29', identification: 'id' } })
  assert.deepEqual(written.ok && written.status, 'written')
  const recalled = await planStore.recallPlan(PROJECT, PLAN)
  assert.ok(recalled)
  assert.equal(recalled.name, PLAN)
  assert.equal(text(new Uint8Array(await recalled.arrayBuffer())), 'plan eg')
  assert.equal(recalled.type, 'application/pdf')
  // The linked model the same way
  assert.ok((await access.putIfAbsent(PROJECT, { target: 'linked-model', name: 'Modell.ifc', bytes: bytes('ifc'), type: 'application/x-step', provenance: { origin: 'package', verification: 'package-hash', sha256: 'b'.repeat(64), referenceId: '30', identification: '' } })).ok)
  const linked = await planStore.recallLinked(PROJECT, 'Modell.ifc')
  assert.ok(linked.file)
  assert.equal(text(new Uint8Array(await linked.file.arrayBuffer())), 'ifc')
  // And the other way: what the product stores, the access sees, with its SHA-256
  await planStore.rememberPlan(PROJECT, file('Otro.pdf', 'otro'))
  const snapshot = await access.snapshot(PROJECT)
  assert.ok(snapshot.ok)
  assert.deepEqual(snapshot.records.map(record => [record.target, record.name]).sort(), [['linked-model', 'Modell.ifc'], ['plan', PLAN], ['plan', 'Otro.pdf']].sort())
  // Another project's records are not seen
  await planStore.rememberPlan('OTRO-PROYECTO', file('Ajeno.pdf', 'x'))
  const again = await access.snapshot(PROJECT)
  assert.ok(again.ok && again.records.length === 3)
  // The provenance is in the record and the product does not mind
  const raw = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const open = (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB.open('unifc-plans', 1)
    open.onsuccess = () => {
      const get = open.result.transaction('files').objectStore('files').get(`${PROJECT}|${PLAN}`)
      get.onsuccess = () => resolve(get.result as Record<string, unknown>)
      get.onerror = () => reject(get.error)
    }
  })
  assert.equal((raw.unifcProvenance as { origin: string }).origin, 'package')
})

test('C2 · sin IndexedDB el acceso no lanza: dice que no está disponible', async () => {
  ;(globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB = undefined
  const access = createPlanStoreAccess()
  const snapshot = await access.snapshot(PROJECT)
  assert.equal(snapshot.ok, false)
  const put = await access.putIfAbsent(PROJECT, { target: 'plan', name: 'x.pdf', bytes: bytes('x'), type: '', provenance: { origin: 'package', verification: 'package-hash', sha256: 'c'.repeat(64), referenceId: '1', identification: '' } })
  assert.equal(put.ok, false)
})

// ---- C1 · the collision -----------------------------------------------------------------------------------------------------------------

test('C1 · dos «Grundriss.pdf» de plantas distintas con bytes distintos: no se escribe ninguno, el almacén queda intacto, el paquete conserva los dos y se explica', async () => {
  const { access, puts } = await freshStore()
  const pack = await projectPackage(ALL())
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const snapshot = await access.snapshot(PROJECT)
  assert.ok(snapshot.ok)
  const plan = planRestore(listed.files, snapshot.records)
  const twins = plan.filter(entry => entry.resource.name === TWIN)
  assert.equal(twins.length, 2)
  assert.ok(twins.every(entry => entry.action === 'blocked' && entry.reason === 'name-collision'), JSON.stringify(twins.map(entry => [entry.action, entry.reason])))
  // The ones with a unique name go, the attachment has no store
  assert.equal(plan.find(entry => entry.resource.name === PLAN)?.action, 'write')
  assert.equal(plan.find(entry => entry.resource.name === 'Modell.ifc')?.action, 'write')
  assert.equal(plan.find(entry => entry.resource.name === 'Prüfbericht.docx')?.action, 'no-store')

  const outcome = await applyRestore(access, PROJECT, plan)
  assert.deepEqual(outcome.filter(item => item.resource.name === TWIN).map(item => [item.status, item.reason]), [['blocked', 'name-collision'], ['blocked', 'name-collision']])
  const after = await access.snapshot(PROJECT)
  assert.ok(after.ok)
  assert.deepEqual(after.records.map(record => record.name).sort(), ['Modell.ifc', PLAN].sort(), 'nothing was stored under the shared name')
  assert.equal(puts(), 2, 'exactly the two files with a unique name were written')
  // Nothing was lost: both twins are still in the package, byte for byte
  const stillThere = (pack.resources ?? []).filter(item => item.resource.name === TWIN)
  assert.deepEqual(stillThere.map(item => text(item.bytes as Uint8Array)).sort(), ['twin EG', 'twin OG'])
})

test('C1 · con una elección expresa se guarda UNA de las dos (la que la persona decide) y la otra sigue pendiente; recarga e importación repetida dan el mismo estado', async () => {
  const { access, planStore, puts } = await freshStore()
  const pack = await projectPackage(ALL())
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const og = (pack.manifest.resources as PackageResource[]).find(resource => resource.name === TWIN && resource.levelName === '1. Obergeschoss')!
  const choose = { [restoreKey('plan', TWIN)]: og.referenceId }
  const first = planRestore(listed.files, (await access.snapshot(PROJECT)).ok ? ((await access.snapshot(PROJECT)) as { records: never[] }).records : [], { choose })
  assert.deepEqual(first.filter(entry => entry.resource.name === TWIN).map(entry => [entry.resource.levelName, entry.action, entry.reason]), [['Erdgeschoss', 'blocked', 'name-collision'], ['1. Obergeschoss', 'write', undefined]])
  await applyRestore(access, PROJECT, first)
  const recalled = await planStore.recallPlan(PROJECT, TWIN)
  assert.equal(text(new Uint8Array(await (recalled as File).arrayBuffer())), 'twin OG', 'the chosen one is what the store holds')

  // A reload (a new access over the same database) sees the same, and importing again changes nothing
  const reloaded = createPlanStoreAccess()
  const before = await reloaded.snapshot(PROJECT)
  assert.ok(before.ok)
  const putsBefore = puts()
  const second = planRestore(listed.files, before.records, { choose })
  assert.deepEqual(second.filter(entry => entry.resource.name === TWIN).map(entry => entry.action), ['blocked', 'unchanged'])
  assert.deepEqual(second.filter(entry => entry.resource.name === PLAN).map(entry => entry.action), ['unchanged'])
  const outcome = await applyRestore(access, PROJECT, second)
  assert.equal(puts(), putsBefore, 'a repeated import writes nothing')
  assert.ok(outcome.every(item => item.status !== 'restored'))
  assert.deepEqual((await reloaded.snapshot(PROJECT) as { records: unknown[] }).records, before.records)
})

test('C1 · el almacén ya tiene OTRO archivo con ese nombre: nunca se sobrescribe; con los mismos bytes es idempotente; una carrera entre plan y escritura tampoco pisa', async () => {
  const { access, planStore, puts } = await freshStore()
  await planStore.rememberPlan(PROJECT, file(PLAN, 'a DIFFERENT file the person already had'))
  const pack = await projectPackage(ALL())
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(listed.files, ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.deepEqual([plan.find(entry => entry.resource.name === PLAN)?.action, plan.find(entry => entry.resource.name === PLAN)?.reason], ['blocked', 'store-has-different-file'])
  const outcome = await applyRestore(access, PROJECT, plan)
  assert.equal(outcome.find(item => item.resource.name === PLAN)?.status, 'blocked')
  const kept = await planStore.recallPlan(PROJECT, PLAN)
  assert.equal(text(new Uint8Array(await (kept as File).arrayBuffer())), 'a DIFFERENT file the person already had')

  // Same bytes already there: unchanged, and no write is attempted for it
  const second = await freshStore()
  await second.planStore.rememberPlan(PROJECT, file(PLAN, 'plan eg'))
  const again = planRestore(listed.files, ((await second.access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.equal(again.find(entry => entry.resource.name === PLAN)?.action, 'unchanged')
  await applyRestore(second.access, PROJECT, again)
  assert.equal(second.puts(), 1, 'only the linked model, which was not there, was written')

  // A race: planned on an empty store, and somebody stores another file before the write
  const raced = await freshStore()
  const empty = planRestore(listed.files, [])
  await raced.planStore.rememberPlan(PROJECT, file(PLAN, 'the other tab got there first'))
  const result = await applyRestore(raced.access, PROJECT, empty)
  assert.deepEqual([result.find(item => item.resource.name === PLAN)?.status, result.find(item => item.resource.name === PLAN)?.reason], ['blocked', 'store-has-different-file'])
  const winner = await raced.planStore.recallPlan(PROJECT, PLAN)
  assert.equal(text(new Uint8Array(await (winner as File).arrayBuffer())), 'the other tab got there first')
  void puts
})

test('C1 · un registro con asa y copia vacía (modelo enlazado que se lee donde está) no se pisa: su contenido es desconocido', async () => {
  const { access } = await freshStore()
  await new Promise<void>((resolve, reject) => {
    const open = (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB.open('unifc-plans', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'key' })
    open.onsuccess = () => {
      const tx = open.result.transaction('files', 'readwrite')
      tx.objectStore('files').put({ key: `${PROJECT}|linked-model|Modell.ifc`, name: 'Modell.ifc', copy: new ArrayBuffer(0), type: '', handle: { name: 'Modell.ifc' } })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    }
  })
  const pack = await projectPackage(ALL())
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(listed.files, ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.deepEqual([plan.find(entry => entry.resource.name === 'Modell.ifc')?.action, plan.find(entry => entry.resource.name === 'Modell.ifc')?.reason], ['blocked', 'store-content-unknown'])
})

test('C1 · el mismo contenido para dos referencias se guarda una vez y las dos quedan resueltas; los bloqueos se propagan a las referencias con el mismo contenido', async () => {
  const { access, planStore, puts } = await freshStore()
  const files = ALL()
  files['Erdgeschoss|Grundriss.pdf'] = bytes('identical')
  files['1. Obergeschoss|Grundriss.pdf'] = bytes('identical')
  const pack = await projectPackage(files)
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(listed.files, [])
  assert.deepEqual(plan.filter(entry => entry.resource.name === TWIN).map(entry => entry.action), ['write', 'unchanged'])
  await applyRestore(access, PROJECT, plan)
  assert.equal(puts(), 3, 'the plan, the twin once and the linked model')
  assert.ok(await planStore.recallPlan(PROJECT, TWIN))
  // Blocked by the store: both references of that content are blocked, with the same reason
  const blocked = planRestore(listed.files, [{ target: 'plan', name: TWIN, sha256: 'f'.repeat(64) }])
  assert.deepEqual(blocked.filter(entry => entry.resource.name === TWIN).map(entry => [entry.action, entry.reason]), [['blocked', 'store-has-different-file'], ['blocked', 'store-has-different-file']])
})

// ---- C3 · relink -----------------------------------------------------------------------------------------------------------------------

test('C3 · revinculación: tres veredictos; el nombre no acredita el contenido; sin huella nunca «verified»; mismatch y vacío no se asocian; sin confirmación no se asocia', async () => {
  const { access, planStore } = await freshStore()
  const pack = await projectPackage({ [PLAN]: bytes('plan eg') })
  const pending = (pack.manifest.resources as PackageResource[]).find(resource => resource.name === TWIN && resource.levelName === '1. Obergeschoss')!
  assert.equal(pending.status, 'missing')
  const included = (pack.manifest.resources as PackageResource[]).find(resource => resource.name === PLAN)!
  assert.equal(included.status, 'included')

  // unverifiable: a pending resource has no hash, and the same name changes nothing
  const candidate = { name: TWIN, bytes: bytes('some file') }
  const verdict = await judgeRelink(pending, candidate)
  assert.deepEqual([verdict.status, verdict.reasons, verdict.expectedSha256], ['unverifiable', ['no-reference-hash'], null])
  const refused = await applyRelink(access, PROJECT, pending, candidate, verdict, { siblings: everyResource(pack) })
  assert.deepEqual(refused.ok === false && refused.refusal, 'needs-confirmation')
  assert.equal(await planStore.recallPlan(PROJECT, TWIN), null, 'nothing was stored without the confirmation')
  const done = await applyRelink(access, PROJECT, pending, candidate, verdict, { confirmed: true, siblings: everyResource(pack), acceptSharedName: true })
  assert.ok(done.ok)
  assert.equal(done.verification, 'user-confirmed', 'never «verified»')
  const stored = await planStore.recallPlan(PROJECT, TWIN)
  assert.equal(text(new Uint8Array(await (stored as File).arrayBuffer())), 'some file')

  // A different name is stored under the REFERENCE's name, with the original name in the provenance
  const other = await applyRelink(access, PROJECT, (pack.manifest.resources as PackageResource[]).find(resource => resource.name === 'Modell.ifc')!, { name: 'copia de modelo.ifc', bytes: bytes('ifc') }, await judgeRelink((pack.manifest.resources as PackageResource[]).find(resource => resource.name === 'Modell.ifc')!, { name: 'copia de modelo.ifc', bytes: bytes('ifc') }), { confirmed: true, siblings: everyResource(pack) })
  assert.ok(other.ok)
  assert.ok((await planStore.recallLinked(PROJECT, 'Modell.ifc')).file)

  // verified / mismatch for a resource with a reliable hash
  const good = await judgeRelink(included, { name: 'renamed.pdf', bytes: bytes('plan eg') })
  assert.deepEqual([good.status, good.reasons], ['verified', ['different-name']])
  const bad = await judgeRelink(included, { name: PLAN, bytes: bytes('plan eg!') })
  assert.equal(bad.status, 'mismatch')
  const badApplied = await applyRelink(access, PROJECT, included, { name: PLAN, bytes: bytes('plan eg!') }, bad, { confirmed: true, siblings: everyResource(pack) })
  assert.equal(badApplied.ok === false && badApplied.refusal, 'mismatch', 'a confirmation does not turn a mismatch into a match')
  const goodApplied = await applyRelink(access, PROJECT, included, { name: 'renamed.pdf', bytes: bytes('plan eg') }, good, { siblings: everyResource(pack) })
  assert.ok(goodApplied.ok && goodApplied.verification === 'verified')

  // Empty files, files of another kind, a verdict made for other bytes
  const empty = { name: TWIN, bytes: new Uint8Array(0) }
  const emptyVerdict = await judgeRelink(pending, empty)
  assert.ok(emptyVerdict.reasons.includes('empty-file'))
  assert.equal((await applyRelink(access, PROJECT, pending, empty, emptyVerdict, { confirmed: true, siblings: everyResource(pack) })).ok, false)
  const docx = (pack.manifest.resources as PackageResource[]).find(resource => resource.name === 'Prüfbericht.docx')!
  const docxResult = await applyRelink(access, PROJECT, docx, { name: docx.name, bytes: bytes('x') }, await judgeRelink(docx, { name: docx.name, bytes: bytes('x') }), { confirmed: true, siblings: everyResource(pack) })
  assert.equal(docxResult.ok === false && docxResult.refusal, 'no-browser-store')
  const stale = await applyRelink(access, PROJECT, pending, { name: TWIN, bytes: bytes('other bytes') }, verdict, { confirmed: true, siblings: everyResource(pack), acceptSharedName: true })
  assert.deepEqual(stale.ok === false && stale.refusal, 'mismatch', 'a verdict made for other bytes is not honoured')
})

test('C3 · revincular el segundo de dos planos con el mismo nombre: la tienda ya guarda otro archivo con ese nombre y NO se pisa; se explica', async () => {
  const { access, planStore } = await freshStore()
  const pack = await projectPackage({ [PLAN]: bytes('x') })
  const [eg, og] = [(pack.manifest.resources as PackageResource[]).find(resource => resource.name === TWIN && resource.levelName === 'Erdgeschoss')!, (pack.manifest.resources as PackageResource[]).find(resource => resource.name === TWIN && resource.levelName === '1. Obergeschoss')!]
  const a = { name: TWIN, bytes: bytes('plan of the ground floor') }
  const b = { name: TWIN, bytes: bytes('plan of the first floor') }
  assert.ok((await applyRelink(access, PROJECT, eg, a, await judgeRelink(eg, a), { confirmed: true, siblings: everyResource(pack), acceptSharedName: true })).ok)
  const second = await applyRelink(access, PROJECT, og, b, await judgeRelink(og, b), { confirmed: true, siblings: everyResource(pack), acceptSharedName: true })
  assert.equal(second.ok === false && second.refusal, 'store-has-different-file')
  const kept = await planStore.recallPlan(PROJECT, TWIN)
  assert.equal(text(new Uint8Array(await (kept as File).arrayBuffer())), 'plan of the ground floor')
})

// ---- The browser source ----------------------------------------------------------------------------------------------------------------

test('el origen de recursos del navegador: nombre compartido → name-collision en TODAS; único → el archivo; ausente, enorme, asa denegada, lectura que falla y adjuntos con su causa', async () => {
  const { access, planStore } = await freshStore()
  void access
  await planStore.rememberPlan(PROJECT, file(PLAN, 'plan eg'))
  await planStore.rememberPlan(PROJECT, file(TWIN, 'the last twin written'))
  const source = createBrowserResourceSource(PROJECT, { recallPlan: planStore.recallPlan, recallLinked: planStore.recallLinked, askLinked: planStore.askLinked })
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test' })
  assert.ok((await store.save({ projectId: PROJECT, bytes: encodeText(generateProjectIfc({ name: 'P', language: 'de', levels: build(1, 2, 'de'), references: refs, catalog: [] })) })).ok)
  const result = await exportProjectPackage(readOnly(fs.adapter('x')), source, { projectId: PROJECT })
  assert.ok(result.ok, JSON.stringify(result))
  const by = (name: string, level?: string | null) => (result.manifest.resources as PackageResource[]).find(resource => resource.name === name && (level === undefined || resource.levelName === level))!
  assert.equal(by(PLAN).status, 'included')
  assert.deepEqual([by(TWIN, 'Erdgeschoss').reason, by(TWIN, '1. Obergeschoss').reason], ['name-collision', 'name-collision'], 'the stored file is attributed to neither floor')
  assert.equal(by('Prüfbericht.docx').reason, 'no-copy')
  assert.equal(by('Modell.ifc').reason, 'no-copy')
  assert.equal(result.manifest.completeness, 'with-missing-resources')

  // The edges, one by one
  const request = (name: string, kind: ResourceRef['kind'] = 'plan'): ResourceRef => ({ referenceId: '1', identification: '', name, kind, levelName: null, placement: null })
  const limits = { maxBytes: 100 }
  const none = { inventory: [] as ResourceRef[] }
  const big = createBrowserResourceSource(PROJECT, { recallPlan: async () => new File([new Uint8Array(1000)], 'a.pdf'), recallLinked: async () => ({}), askLinked: async () => null })
  assert.deepEqual(await big.read(request('a.pdf'), limits, none), { status: 'missing', reason: 'too-large' })
  const throwing = createBrowserResourceSource(PROJECT, { recallPlan: async () => { throw new Error('boom') }, recallLinked: async () => { throw new Error('boom') }, askLinked: async () => null })
  assert.deepEqual(await throwing.read(request('a.pdf'), limits, none), { status: 'missing', reason: 'unreadable' })
  const unreadableFile = new File(['x'], 'b.pdf')
  Object.defineProperty(unreadableFile, 'arrayBuffer', { value: async () => { throw new Error('denied') } })
  const unreadable = createBrowserResourceSource(PROJECT, { recallPlan: async () => unreadableFile, recallLinked: async () => ({}), askLinked: async () => null })
  assert.deepEqual(await unreadable.read(request('b.pdf'), limits, none), { status: 'missing', reason: 'unreadable' })
  const handle = createBrowserResourceSource(PROJECT, { recallPlan: async () => null, recallLinked: async () => ({ handle: { name: 'm.ifc' } as never }), askLinked: async () => null })
  assert.deepEqual(await handle.read(request('m.ifc', 'linked-model'), limits, none), { status: 'missing', reason: 'handle-denied' })
  const granted = createBrowserResourceSource(PROJECT, { recallPlan: async () => null, recallLinked: async () => ({ handle: { name: 'm.ifc' } as never }), askLinked: async () => new File(['ok'], 'm.ifc') })
  const answer = await granted.read(request('m.ifc', 'linked-model'), limits, none)
  assert.ok(answer.status === 'ok' && same(answer.bytes, bytes('ok')))
})

// ---- C4 · the read-only policy of a partial recovery -----------------------------------------------------------------------------------

test('C4 · una recuperación parcial solo se inspecciona: no se importa a carpeta ni se guarda versión; versions y project sí se importan; la inspección no dice más que el manifiesto', async () => {
  assert.deepEqual(policyOf('recovery-partial'), { canInspect: true, canImportToFolder: false, canSaveVersionFromIt: false, label: 'recovery-partial', blockedReason: 'partial-read-only' })
  for (const kind of ['versions', 'project'] as const) {
    const policy = policyOf(kind)
    assert.deepEqual([policy.canImportToFolder, policy.canSaveVersionFromIt, policy.blockedReason], [true, true, null])
  }
  const pack = await projectPackage(ALL())
  const inspection = inspect(pack.manifest)
  assert.equal(inspection.kind, 'project')
  assert.equal(inspection.scope, 'chain-to-head')
  assert.equal(inspection.origin.headVerified, true)
  assert.deepEqual(inspection.declaredOutside, { count: 0, truncated: false })
  // A format-1 package never said what it left out: unknown, not zero
  assert.equal(inspect({ ...pack.manifest, outsideChain: null }).declaredOutside, null)
  // A partial one: the origin is not verified
  const partial = inspect({ ...pack.manifest, kind: 'recovery-partial', completeness: 'partial-recovery', scope: 'chain-to-tip', origin: { headGeneration: null, headCommit: null, headVerified: false, unverifiedAbove: 2 } })
  assert.equal(partial.origin.headVerified, false)
  assert.equal(partial.policy.canImportToFolder, false)
})

// ---- Review of the audit ----------------------------------------------------------------------------------------------------------------------

test('revisión · una referencia con el MISMO archivo que otra comparte su destino: si la primera falla, se bloquea o se aborta, la segunda NUNCA figura como «unchanged»', async () => {
  const files = ALL()
  files['Erdgeschoss|Grundriss.pdf'] = bytes('identical')
  files['1. Obergeschoss|Grundriss.pdf'] = bytes('identical')
  const pack = await projectPackage(files)
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(listed.files, [])
  const statuses = (outcome: Awaited<ReturnType<typeof applyRestore>>) => outcome.filter(item => item.resource.name === TWIN).map(item => [item.status, item.reason])

  // The write fails
  const failing = await freshStore()
  const failed = await applyRestore({ ...failing.access, putIfAbsent: async () => ({ ok: false, code: 'failed', message: 'disk full' }) }, PROJECT, plan)
  assert.deepEqual(statuses(failed), [['failed', 'write-failed'], ['failed', 'write-failed']])
  // The store is unavailable
  const gone = await applyRestore({ ...failing.access, putIfAbsent: async () => ({ ok: false, code: 'unavailable', message: 'no db' }) }, PROJECT, plan)
  assert.deepEqual(statuses(gone), [['failed', 'store-unavailable'], ['failed', 'store-unavailable']])
  // Another tab got there first with another file
  const raced = await freshStore()
  await raced.planStore.rememberPlan(PROJECT, file(TWIN, 'somebody else'))
  const blocked = await applyRestore(raced.access, PROJECT, plan)
  assert.deepEqual(statuses(blocked), [['blocked', 'store-has-different-file'], ['blocked', 'store-has-different-file']])
  // Aborted before the first write
  const controller = new AbortController()
  controller.abort()
  const aborted = await applyRestore((await freshStore()).access, PROJECT, plan, { signal: controller.signal })
  assert.deepEqual(statuses(aborted), [['failed', 'write-failed'], ['failed', 'write-failed']])
  // And when all goes well the second is «unchanged»
  const fine = await applyRestore((await freshStore()).access, PROJECT, plan)
  assert.deepEqual(statuses(fine), [['restored', undefined], ['unchanged', undefined]])
})

test('revisión · la política es una lista permitida: lo desconocido, mal escrito o falsificado es de solo lectura', () => {
  for (const kind of ['Recovery-Partial', 'recovery-partial ', '', 'versions ', 'PROJECT', undefined, null, 3, {}] as unknown[]) {
    const policy = policyOf(kind as never)
    assert.deepEqual([policy.canImportToFolder, policy.canSaveVersionFromIt], [false, false], String(kind))
  }
  assert.equal(policyOf('recovery-partial').blockedReason, 'partial-read-only')
  assert.equal(policyOf('weird').blockedReason, 'unknown-kind')
  assert.equal(policyOf('versions').canImportToFolder, true)
})

test('revisión · revincular un archivo para un nombre que comparten varias referencias exige elegirlo expresamente; un archivo vacío que reproduce el hash de un recurso vacío sí se acepta', async () => {
  const { access, planStore } = await freshStore()
  const files = ALL()
  files['Prüfbericht.docx'] = new Uint8Array(0)
  const pack = await projectPackage({ [PLAN]: bytes('x'), ...{ 'Modell.ifc': new Uint8Array(0) } })
  const resources = everyResource(pack)
  const eg = resources.find(resource => resource.name === TWIN && resource.levelName === 'Erdgeschoss')!
  const candidate = { name: TWIN, bytes: bytes('plan of one of the floors') }
  const verdict = await judgeRelink(eg, candidate)
  const refused = await applyRelink(access, PROJECT, eg, candidate, verdict, { confirmed: true, siblings: resources })
  assert.equal(refused.ok === false && refused.refusal, 'name-shared')
  assert.equal(await planStore.recallPlan(PROJECT, TWIN), null, 'nothing was stored')
  const accepted = await applyRelink(access, PROJECT, eg, candidate, verdict, { confirmed: true, siblings: resources, acceptSharedName: true })
  assert.ok(accepted.ok)
  // The provenance says which other references share the name
  const raw = await new Promise<Record<string, any>>((resolve, reject) => {
    const open = (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB.open('unifc-plans', 1)
    open.onsuccess = () => {
      const get = open.result.transaction('files').objectStore('files').get(`${PROJECT}|${TWIN}`)
      get.onsuccess = () => resolve(get.result as Record<string, any>)
      get.onerror = () => reject(get.error)
    }
  })
  assert.equal(raw.unifcProvenance.sharedNameWith.length, 1)
  // An empty file that reproduces the reliable hash of an empty included resource
  const emptyModel = resources.find(resource => resource.name === 'Modell.ifc')!
  assert.equal(emptyModel.status, 'included')
  const empty = { name: 'Modell.ifc', bytes: new Uint8Array(0) }
  const emptyVerdict = await judgeRelink(emptyModel, empty)
  assert.equal(emptyVerdict.status, 'verified')
  assert.ok((await applyRelink(access, PROJECT, emptyModel, empty, emptyVerdict, { siblings: resources })).ok)
  // …but never an empty file for a resource whose content is unknown
  const pending = resources.find(resource => resource.status === 'missing')!
  const emptyPending = { name: pending.name, bytes: new Uint8Array(0) }
  const refusedEmpty = await applyRelink(access, PROJECT, pending, emptyPending, await judgeRelink(pending, emptyPending), { confirmed: true, siblings: resources, acceptSharedName: true })
  assert.equal(refusedEmpty.ok === false && refusedEmpty.refusal, 'empty-file')
  void files
})

test('revisión · un identificador de proyecto con «|» no comparte claves con otros proyectos: el acceso lo rechaza', async () => {
  const { access } = await freshStore()
  const entry = { target: 'plan' as const, name: 'x.pdf', bytes: bytes('x'), type: '', provenance: { origin: 'package' as const, verification: 'package-hash' as const, sha256: 'd'.repeat(64), referenceId: '1', identification: '' } }
  for (const operation of [() => access.snapshot('AB|CD'), () => access.putIfAbsent('AB|CD', entry), () => access.read('AB|CD', 'plan', 'x.pdf')]) {
    const answer = await operation()
    assert.equal(answer.ok, false)
  }
})

test('revisión · dos referencias al modelo enlazado con el mismo nombre también son name-collision; y la fuente no puede cambiar el inventario que se le enseña', async () => {
  const { planStore } = await freshStore()
  const source = createBrowserResourceSource(PROJECT, { recallPlan: planStore.recallPlan, recallLinked: async () => ({ file: new File(['x'], 'm.ifc') }), askLinked: async () => null })
  const twin = (id: string): ResourceRef => ({ referenceId: id, identification: '', name: 'm.ifc', kind: 'linked-model', levelName: null, placement: null })
  assert.deepEqual(await source.read(twin('1'), { maxBytes: 100 }, { inventory: [twin('1'), twin('2')] }), { status: 'missing', reason: 'name-collision' })
  assert.equal((await source.read(twin('1'), { maxBytes: 100 }, { inventory: [twin('1')] })).status, 'ok')

  // A source that tries to rewrite the inventory it is shown: frozen, so it throws (and the resource is «unreadable»); the manifest still says what the IFC says
  const pack = await projectPackage({ [PLAN]: bytes('x') })
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test' })
  assert.ok((await store.save({ projectId: PROJECT, bytes: pack.versions[0].ifc })).ok)
  const hostile = await exportProject(readOnly(fs.adapter('x')), {
    read: async (request, _limits, { inventory }) => {
      ;(inventory as ResourceRef[])[inventory.length - 1].name = 'tampered.pdf'
      ;(inventory as ResourceRef[]).pop()
      return { status: 'ok', bytes: bytes(`file of ${request.name}`) }
    },
  }, { projectId: PROJECT })
  assert.ok(hostile.ok, JSON.stringify(hostile))
  assert.ok((hostile.manifest.resources as PackageResource[]).every(resource => resource.status === 'missing' && resource.reason === 'unreadable'))
  assert.equal((hostile.manifest.resources as PackageResource[]).length, everyResource(pack).length)
  assert.ok((hostile.manifest.resources as PackageResource[]).every(resource => resource.name !== 'tampered.pdf'))
})

test('revisión · planificar otra vez tras una elección: lo que el almacén ya guarda no vuelve a figurar como «bloqueado», y solo las otras referencias del nombre siguen pendientes', async () => {
  const { access } = await freshStore()
  const files = ALL()
  const pack = await projectPackage(files)
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const og = (pack.manifest.resources as PackageResource[]).find(resource => resource.name === TWIN && resource.levelName === '1. Obergeschoss')!
  // The choice was made and written
  await applyRestore(access, PROJECT, planRestore(listed.files, [], { choose: { [restoreKey('plan', TWIN)]: og.referenceId } }))
  // Planned again with NO choice at all (a second click, a reload): the stored one is what it is, the other stays pending
  const again = planRestore(listed.files, ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.deepEqual(again.filter(entry => entry.resource.name === TWIN).map(entry => [entry.resource.levelName, entry.action, entry.reason]), [['Erdgeschoss', 'blocked', 'name-collision'], ['1. Obergeschoss', 'unchanged', undefined]])
})
