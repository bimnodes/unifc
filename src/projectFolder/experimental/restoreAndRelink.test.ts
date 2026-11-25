import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
import { identificationsOf, withIdentification } from './packagesFlow.ts'
import { sha256 } from '../storage/sha256.ts'
import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import { applyRelink, judgeRelink, readRelinkFile } from './relink.ts'
import { applyRestore } from './restoreApply.ts'
import { planRestore } from './restorePlan.ts'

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

test('C2 · sin IndexedDB el acceso no lanza: dice que no está disponible', async () => {
  ;(globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB = undefined
  const access = createPlanStoreAccess()
  const snapshot = await access.snapshot(PROJECT)
  assert.equal(snapshot.ok, false)
  const put = await access.putIfAbsent(PROJECT, { target: 'plan', name: 'x.pdf', bytes: bytes('x'), type: '', provenance: { origin: 'package', verification: 'package-hash', sha256: 'c'.repeat(64), referenceId: '1', identification: '' } })
  assert.equal(put.ok, false)
})

// ---- C1 · the collision -----------------------------------------------------------------------------------------------------------------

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

// ---- C3 · relink -----------------------------------------------------------------------------------------------------------------------

test('D-C1 · C3 · revinculación: tres veredictos; el nombre no acredita el contenido; sin huella nunca «verified»; mismatch y vacío no se asocian; sin confirmación no se asocia', async () => {
  const { access, planStore } = await freshStore()
  const pack = await projectPackage({ [PLAN]: bytes('plan eg') })
  const idents = identificationsOf(pack)
  const pending = withIdentification((pack.manifest.resources as PackageResource[]).find(resource => resource.name === TWIN && resource.levelName === '1. Obergeschoss')!, idents)
  assert.equal(pending.status, 'missing')
  assert.ok(pending.identification, 'the Identification of the reference is read from the IFC of the package')
  const included = withIdentification((pack.manifest.resources as PackageResource[]).find(resource => resource.name === PLAN)!, idents)
  assert.equal(included.status, 'included')

  // unverifiable: a pending resource has no hash, and the same name changes nothing
  const candidate = { name: TWIN, bytes: bytes('some file') }
  const verdict = await judgeRelink(pending, candidate)
  assert.deepEqual([verdict.status, verdict.reasons, verdict.expectedSha256], ['unverifiable', ['no-reference-hash'], null])
  const refused = await applyRelink(access, PROJECT, pending, candidate, verdict, { siblings: everyResource(pack) })
  assert.deepEqual(refused.ok === false && refused.refusal, 'needs-confirmation')
  assert.deepEqual(await planStore.recallPlanCandidates(PROJECT, pending.identification), { status: 'ok', files: [] }, 'nothing was stored without the confirmation')
  const done = await applyRelink(access, PROJECT, pending, candidate, verdict, { confirmed: true, siblings: everyResource(pack) })
  assert.ok(done.ok)
  assert.equal(done.verification, 'user-confirmed', 'never «verified»')
  const stored = await planStore.recallPlanCandidates(PROJECT, pending.identification)
  assert.ok(stored.status === 'ok' && stored.files.length === 1)
  assert.equal(stored.status === 'ok' && text(new Uint8Array(await stored.files[0].file.arrayBuffer())), 'some file')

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
  const stale = await applyRelink(access, PROJECT, pending, { name: TWIN, bytes: bytes('other bytes') }, verdict, { confirmed: true, siblings: everyResource(pack) })
  assert.deepEqual(stale.ok === false && stale.refusal, 'mismatch', 'a verdict made for other bytes is not honoured')
})

// ---- The browser source ----------------------------------------------------------------------------------------------------------------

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

test('revisión · la política es una lista permitida: lo desconocido, mal escrito o falsificado es de solo lectura', () => {
  for (const kind of ['Recovery-Partial', 'recovery-partial ', '', 'versions ', 'PROJECT', undefined, null, 3, {}] as unknown[]) {
    const policy = policyOf(kind as never)
    assert.deepEqual([policy.canImportToFolder, policy.canSaveVersionFromIt], [false, false], String(kind))
  }
  assert.equal(policyOf('recovery-partial').blockedReason, 'partial-read-only')
  assert.equal(policyOf('weird').blockedReason, 'unknown-kind')
  assert.equal(policyOf('versions').canImportToFolder, true)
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
  const source = createBrowserResourceSource(PROJECT, { recallPlanCandidates: planStore.recallPlanCandidates, recallLinked: async () => ({ file: new File(['x'], 'm.ifc') }), askLinked: async () => null })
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



// ---- D-C1 · plans are kept by (Identification, hash), never by name ------------------------------------------------------------------------------

const IDENT = 'aBcDeFgHiJkLmNoPqRsTuV'
const enrich = (pack: VerifiedPackage, files: Awaited<ReturnType<typeof recreatableFiles>> extends infer R ? (R extends { ok: true; files: infer F } ? F : never) : never) => (files as { resource: PackageResource }[]).map(item => ({ ...item, resource: withIdentification(item.resource, identificationsOf(pack)) })) as never
const provenance = (sha: string, identification = IDENT) => ({ origin: 'package' as const, verification: 'package-hash' as const, sha256: sha, referenceId: '1', identification })
const verifiedText = async (planStore: typeof import('../../newProject/underlay/planStore.ts'), identification: string, sha: string) => {
  const found = await planStore.recallPlanVersion(PROJECT, identification, sha)
  return found.status === 'verified' ? text(new Uint8Array(await found.file.arrayBuffer())) : found.status
}
const planEntriesOf = (pack: VerifiedPackage, name: string) => everyResource(pack).filter(resource => resource.name === name).map(resource => withIdentification(resource, identificationsOf(pack)))

test('D-C1 · C2 · lo que escribe el acceso experimental lo lee el almacén REAL del producto por Identification y hash; el acceso no lista ni toca las claves antiguas; sin Identification no escribe', async () => {
  const { access, planStore } = await freshStore()
  const planBytes = bytes('plan eg')
  const sha = await sha256(planBytes)
  const written = await access.putIfAbsent(PROJECT, { target: 'plan', name: PLAN, bytes: planBytes, type: 'application/pdf', identification: IDENT, provenance: provenance(sha) })
  assert.deepEqual(written.ok && written.status, 'written')
  assert.equal(await verifiedText(planStore, IDENT, sha), 'plan eg')
  // never under a name: no Identification, no write
  const refused = await access.putIfAbsent(PROJECT, { target: 'plan', name: 'x.pdf', bytes: bytes('x'), type: '', provenance: provenance(await sha256(bytes('x'))) })
  assert.equal(refused.ok, false)
  const badIdent = await access.putIfAbsent(PROJECT, { target: 'plan', name: 'x.pdf', bytes: bytes('x'), type: '', identification: 'short', provenance: provenance(await sha256(bytes('x'))) })
  assert.equal(badIdent.ok, false)
  // the linked model stays as it was (by name, outside D-C1)
  assert.ok((await access.putIfAbsent(PROJECT, { target: 'linked-model', name: 'Modell.ifc', bytes: bytes('ifc'), type: 'application/x-step', provenance: provenance('b'.repeat(64)) })).ok)
  const linked = await planStore.recallLinked(PROJECT, 'Modell.ifc')
  assert.equal(text(new Uint8Array(await (linked.file as File).arrayBuffer())), 'ifc')
  // a build WITHOUT D-C1 writes by name: the access does not list it as a plan (it is not touched either)
  await planStore.rememberPlan(PROJECT, file('Otro.pdf', 'otro'))
  const snapshot = await access.snapshot(PROJECT)
  assert.ok(snapshot.ok)
  assert.deepEqual(snapshot.records.map(record => [record.target, record.name, record.identification ?? null]).sort(), [['linked-model', 'Modell.ifc', null], ['plan', PLAN, IDENT]].sort())
  assert.ok(await planStore.recallPlan(PROJECT, 'Otro.pdf'), 'the legacy record is still there')
  // read back by (Identification, hash): found with the right hash, not found with another
  const back = await access.read(PROJECT, 'plan', PLAN, { identification: IDENT, sha256: sha })
  assert.deepEqual(back.ok && [back.found, back.sha256], [true, sha])
  assert.deepEqual((await access.read(PROJECT, 'plan', PLAN, { identification: IDENT, sha256: 'c'.repeat(64) })) as { found: boolean }, { ok: true, found: false, sha256: null })
  // another project's records are not seen
  await access.putIfAbsent('OTRO-PROYECTO', { target: 'plan', name: 'Ajeno.pdf', bytes: bytes('x'), type: '', identification: IDENT, provenance: provenance(await sha256(bytes('x'))) })
  assert.equal(((await access.snapshot(PROJECT)) as { records: unknown[] }).records.length, 2)
})

test('D-C1 · C1 · dos «Grundriss.pdf» de plantas distintas con bytes distintos: los DOS se guardan, cada uno con SU referencia; nada se sobrescribe; repetir la importación no escribe nada', async () => {
  const { access, planStore, puts } = await freshStore()
  const pack = await projectPackage(ALL())
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(enrich(pack, listed.files), ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  const twins = plan.filter(entry => entry.resource.name === TWIN)
  assert.deepEqual(twins.map(entry => entry.action), ['write', 'write'], 'no name collision for plans any more')
  assert.equal(plan.find(entry => entry.resource.name === 'Prüfbericht.docx')?.action, 'no-store')
  const outcome = await applyRestore(access, PROJECT, plan)
  assert.deepEqual(outcome.filter(item => item.resource.name === TWIN).map(item => item.status), ['restored', 'restored'])
  assert.equal(puts(), 4, 'the plan, both twins and the linked model')
  const [eg, og] = [planEntriesOf(pack, TWIN).find(resource => resource.levelName === 'Erdgeschoss')!, planEntriesOf(pack, TWIN).find(resource => resource.levelName === '1. Obergeschoss')!]
  assert.notEqual(eg.identification, og.identification)
  assert.equal(await verifiedText(planStore, eg.identification, eg.sha256 as string), 'twin EG')
  assert.equal(await verifiedText(planStore, og.identification, og.sha256 as string), 'twin OG')
  // the package still holds both, byte for byte
  assert.deepEqual((pack.resources ?? []).filter(item => item.resource.name === TWIN).map(item => text(item.bytes as Uint8Array)).sort(), ['twin EG', 'twin OG'])
  // a repeated import writes nothing
  const before = puts()
  const again = planRestore(enrich(pack, listed.files), ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.ok(again.filter(entry => entry.target === 'plan').every(entry => entry.action === 'unchanged'))
  const second = await applyRestore(access, PROJECT, again)
  assert.equal(puts(), before)
  assert.ok(second.every(item => item.status !== 'restored' || item.target === 'linked-model'))
})

test('D-C1 · C1 · el almacén ya guarda OTRA revisión de la misma referencia: coexisten y la otra no se toca; los mismos bytes son idempotentes; una carrera con los mismos bytes se resuelve como «unchanged»', async () => {
  const { access, planStore, puts } = await freshStore()
  const pack = await projectPackage(ALL())
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const resource = planEntriesOf(pack, PLAN)[0]
  const other = bytes('another revision of the same reference')
  const otherSha = await sha256(other)
  await access.putIfAbsent(PROJECT, { target: 'plan', name: PLAN, bytes: other, type: '', identification: resource.identification, provenance: provenance(otherSha, resource.identification) })
  const plan = planRestore(enrich(pack, listed.files), ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.equal(plan.find(entry => entry.resource.name === PLAN)?.action, 'write', 'another revision is another record: this one is not blocked')
  await applyRestore(access, PROJECT, plan)
  assert.equal(await verifiedText(planStore, resource.identification, otherSha), 'another revision of the same reference', 'the other revision was not touched')
  assert.equal(await verifiedText(planStore, resource.identification, resource.sha256 as string), 'plan eg')
  // the same bytes again: nothing to write
  const again = planRestore(enrich(pack, listed.files), ((await access.snapshot(PROJECT)) as { records: never[] }).records)
  assert.equal(again.find(entry => entry.resource.name === PLAN)?.action, 'unchanged')
  const before = puts()
  await applyRestore(access, PROJECT, again)
  assert.equal(puts() - before, 0, 'nothing is written again')
  // a race: planned on an empty store, and another tab stores THE SAME bytes first: verified and «unchanged», never overwritten
  const raced = await freshStore()
  const empty = planRestore(enrich(pack, listed.files), [])
  await raced.access.putIfAbsent(PROJECT, { target: 'plan', name: PLAN, bytes: bytes('plan eg'), type: '', identification: resource.identification, provenance: provenance(resource.sha256 as string, resource.identification) })
  const result = await applyRestore(raced.access, PROJECT, empty)
  assert.equal(result.find(item => item.resource.name === PLAN)?.status, 'unchanged')
})

test('D-C1 · C1 · el mismo contenido en dos referencias son dos registros, uno por referencia; un recurso sin Identification bien formada NO se guarda y queda en el paquete', async () => {
  const { access, planStore, puts } = await freshStore()
  const files = ALL()
  files['Erdgeschoss|Grundriss.pdf'] = bytes('identical')
  files['1. Obergeschoss|Grundriss.pdf'] = bytes('identical')
  const pack = await projectPackage(files)
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(enrich(pack, listed.files), [])
  assert.deepEqual(plan.filter(entry => entry.resource.name === TWIN).map(entry => entry.action), ['write', 'write'])
  await applyRestore(access, PROJECT, plan)
  assert.equal(puts(), 4)
  for (const resource of planEntriesOf(pack, TWIN)) assert.equal(await verifiedText(planStore, resource.identification, resource.sha256 as string), 'identical')
  // no well-formed Identification: nothing can be stored for it
  const broken = enrich(pack, listed.files).map(item => (item.resource.name === TWIN && item.resource.levelName === 'Erdgeschoss' ? { ...item, resource: { ...item.resource, identification: '' } } : item))
  const planned = planRestore(broken, [])
  assert.deepEqual(planned.filter(entry => entry.resource.name === TWIN).map(entry => [entry.action, entry.reason]), [['blocked', 'no-identification'], ['write', undefined]])
  const fresh = await freshStore()
  const outcome = await applyRestore(fresh.access, PROJECT, planned)
  assert.deepEqual(outcome.filter(item => item.resource.name === TWIN).map(item => [item.status, item.reason]), [['blocked', 'no-identification'], ['restored', undefined]])
})

test('D-C1 · revisión · si la escritura falla, cada referencia responde por sí misma: nunca «unchanged» por el fallo de otra', async () => {
  const files = ALL()
  files['Erdgeschoss|Grundriss.pdf'] = bytes('identical')
  files['1. Obergeschoss|Grundriss.pdf'] = bytes('identical')
  const pack = await projectPackage(files)
  const listed = await recreatableFiles(pack)
  assert.ok(listed.ok)
  const plan = planRestore(enrich(pack, listed.files), [])
  const statuses = (outcome: Awaited<ReturnType<typeof applyRestore>>) => outcome.filter(item => item.resource.name === TWIN).map(item => [item.status, item.reason])
  const failing = await freshStore()
  assert.deepEqual(statuses(await applyRestore({ ...failing.access, putIfAbsent: async () => ({ ok: false, code: 'failed', message: 'disk full' }) }, PROJECT, plan)), [['failed', 'write-failed'], ['failed', 'write-failed']])
  assert.deepEqual(statuses(await applyRestore({ ...failing.access, putIfAbsent: async () => ({ ok: false, code: 'unavailable', message: 'no db' }) }, PROJECT, plan)), [['failed', 'store-unavailable'], ['failed', 'store-unavailable']])
  const controller = new AbortController()
  controller.abort()
  assert.deepEqual(statuses(await applyRestore((await freshStore()).access, PROJECT, plan, { signal: controller.signal })), [['failed', 'write-failed'], ['failed', 'write-failed']])
  assert.deepEqual(statuses(await applyRestore((await freshStore()).access, PROJECT, plan)), [['restored', undefined], ['restored', undefined]])
})

test('D-C1 · C3 · revincular los DOS planos del mismo nombre: cada uno queda con su archivo bajo su referencia; el nombre compartido ya no impide nada', async () => {
  const { access, planStore } = await freshStore()
  const pack = await projectPackage({ [PLAN]: bytes('x') })
  const [eg, og] = [planEntriesOf(pack, TWIN).find(resource => resource.levelName === 'Erdgeschoss')!, planEntriesOf(pack, TWIN).find(resource => resource.levelName === '1. Obergeschoss')!]
  const a = { name: TWIN, bytes: bytes('plan of the ground floor') }
  const b = { name: TWIN, bytes: bytes('plan of the first floor') }
  assert.ok((await applyRelink(access, PROJECT, eg, a, await judgeRelink(eg, a), { confirmed: true, siblings: everyResource(pack) })).ok)
  assert.ok((await applyRelink(access, PROJECT, og, b, await judgeRelink(og, b), { confirmed: true, siblings: everyResource(pack) })).ok)
  assert.equal(await verifiedText(planStore, eg.identification, await sha256(a.bytes)), 'plan of the ground floor')
  assert.equal(await verifiedText(planStore, og.identification, await sha256(b.bytes)), 'plan of the first floor')
})

test('D-C1 · el origen de recursos del navegador atribuye cada plano a SU referencia por Identification: uno guardado se incluye, varias revisiones no se adivinan, ausente, enorme, lectura que falla y adjuntos con su causa', async () => {
  const { planStore } = await freshStore()
  const source = createBrowserResourceSource(PROJECT, { recallPlanCandidates: planStore.recallPlanCandidates, recallLinked: planStore.recallLinked, askLinked: planStore.askLinked })
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test' })
  // The IFC of HEAD DECLARES which bytes each plan reference means (D-C1): a stored file is attributed to a reference only if it has that hash
  const hashOf = (content: string) => createHash('sha256').update(content).digest('hex')
  const declaredRefs: Reference[] = [
    { name: PLAN, kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.01, offset: { x: 1, y: 2 }, sha256: hashOf('plan eg') } },
    { name: TWIN, kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 0.02, offset: { x: 0, y: 0 }, sha256: hashOf('twin EG') } },
    { name: TWIN, kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.03, offset: { x: 3, y: 3 }, sha256: hashOf('twin OG, second revision') } },
    { name: 'Dach.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 0.04, offset: { x: 0, y: 0 }, sha256: hashOf('a roof the browser does not hold') } },
    { name: 'Alt.pdf', kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.05, offset: { x: 0, y: 0 } } },
    { name: 'Prüfbericht.docx', kind: 'attachment', levelName: 'Erdgeschoss' },
    { name: 'Modell.ifc', kind: 'linked-model' },
  ]
  const tip = encodeText(generateProjectIfc({ name: 'P', language: 'de', levels: build(1, 2, 'de'), references: declaredRefs, catalog: [] }))
  assert.ok((await store.save({ projectId: PROJECT, bytes: tip })).ok)
  // what the browser holds: the plan, ONE revision for the ground-floor twin, and TWO revisions for the first-floor twin
  const planRefs = readPlanRefs(tip)
  const refOf = (name: string, level: string) => planRefs.find(item => item.name === name && item.levelName === level)!
  const keep = async (identification: string, content: string) => {
    const shot = await planStore.snapshotPlan(file('x.pdf', content), { estimate: async () => undefined })
    assert.ok(shot.ok)
    if (shot.ok) assert.ok((await planStore.storePlan(PROJECT, identification, shot.snapshot)).ok)
  }
  await keep(refOf(PLAN, 'Erdgeschoss').identification, 'plan eg')
  await keep(refOf(TWIN, 'Erdgeschoss').identification, 'twin EG')
  await keep(refOf(TWIN, '1. Obergeschoss').identification, 'twin OG, first revision')
  await keep(refOf(TWIN, '1. Obergeschoss').identification, 'twin OG, second revision')
  const result = await exportProjectPackage(readOnly(fs.adapter('x')), source, { projectId: PROJECT })
  assert.ok(result.ok, JSON.stringify(result))
  const by = (name: string, level?: string | null) => (result.manifest.resources as PackageResource[]).find(resource => resource.name === name && (level === undefined || resource.levelName === level))!
  assert.equal(by(PLAN).status, 'included')
  assert.equal(by(TWIN, 'Erdgeschoss').status, 'included', 'each twin is its own reference: this one has one stored revision, the one it declares')
  // two revisions are stored for the first-floor twin: the one the IFC declares is exported, the other is not
  assert.deepEqual([by(TWIN, '1. Obergeschoss').status, by(TWIN, '1. Obergeschoss').sha256], ['included', hashOf('twin OG, second revision')], 'the declared revision, not a guess')
  assert.deepEqual([by('Dach.pdf').status, by('Dach.pdf').reason], ['missing', 'no-copy'], 'a declared hash the browser does not hold: no copy')
  assert.deepEqual([by('Alt.pdf').status, by('Alt.pdf').reason], ['missing', 'no-copy'], 'an IFC that declares no hash names no bytes: nothing is attributed to the reference')
  assert.equal(by('Prüfbericht.docx').reason, 'no-copy')
  assert.equal(by('Modell.ifc').reason, 'no-copy')
  assert.equal(result.manifest.completeness, 'with-missing-resources')

  // The edges, one by one
  const request = (name: string, kind: ResourceRef['kind'] = 'plan'): ResourceRef => ({ referenceId: '1', identification: IDENT, name, kind, levelName: null, placement: null })
  const limits = { maxBytes: 100 }
  const none = { inventory: [] as ResourceRef[], declaredHashOf: () => 'a'.repeat(64) }
  const one = (file: File) => async () => ({ status: 'ok' as const, files: [{ sha256: 'a'.repeat(64), file }] })
  const big = createBrowserResourceSource(PROJECT, { recallPlanCandidates: one(new File([new Uint8Array(1000)], 'a.pdf')), recallLinked: async () => ({}), askLinked: async () => null })
  assert.deepEqual(await big.read(request('a.pdf'), limits, none), { status: 'missing', reason: 'too-large' })
  const throwing = createBrowserResourceSource(PROJECT, { recallPlanCandidates: async () => { throw new Error('boom') }, recallLinked: async () => { throw new Error('boom') }, askLinked: async () => null })
  assert.deepEqual(await throwing.read(request('a.pdf'), limits, none), { status: 'missing', reason: 'unreadable' })
  const down = createBrowserResourceSource(PROJECT, { recallPlanCandidates: async () => ({ status: 'unavailable' as const, message: 'x' }), recallLinked: async () => ({}), askLinked: async () => null })
  assert.deepEqual(await down.read(request('a.pdf'), limits, none), { status: 'missing', reason: 'unreadable' })
  const unreadableFile = new File(['x'], 'b.pdf')
  Object.defineProperty(unreadableFile, 'arrayBuffer', { value: async () => { throw new Error('denied') } })
  const unreadable = createBrowserResourceSource(PROJECT, { recallPlanCandidates: one(unreadableFile), recallLinked: async () => ({}), askLinked: async () => null })
  assert.deepEqual(await unreadable.read(request('b.pdf'), limits, none), { status: 'missing', reason: 'unreadable' })
  const handle = createBrowserResourceSource(PROJECT, { recallPlanCandidates: async () => ({ status: 'ok' as const, files: [] }), recallLinked: async () => ({ handle: { name: 'm.ifc' } as never }), askLinked: async () => null })
  assert.deepEqual(await handle.read(request('m.ifc', 'linked-model'), limits, none), { status: 'missing', reason: 'handle-denied' })
  const granted = createBrowserResourceSource(PROJECT, { recallPlanCandidates: async () => ({ status: 'ok' as const, files: [] }), recallLinked: async () => ({ handle: { name: 'm.ifc' } as never }), askLinked: async () => new File(['ok'], 'm.ifc') })
  const answer = await granted.read(request('m.ifc', 'linked-model'), limits, none)
  assert.ok(answer.status === 'ok' && same(answer.bytes, bytes('ok')))
})

test('P1-06f · relink preflights the existing resource copy budgets with zero reads for oversize and invalid size', async () => {
  const { MAX_LINKED_COPY, PLAN_PERSIST_BUDGET } = await import('../../newProject/underlay/planStore.ts')
  for (const [kind, budget] of [['plan', PLAN_PERSIST_BUDGET], ['linked-model', MAX_LINKED_COPY]] as const) {
    const resource = { kind } as import('../storage/packageFormat.ts').PackageResource
    let reads = 0
    const arrayBuffer = async () => { reads++; return new ArrayBuffer(2) }
    assert.equal((await readRelinkFile(resource, { size: budget + 1, arrayBuffer })).ok, false)
    assert.equal((await readRelinkFile(resource, { size: Number.NaN, arrayBuffer })).ok, false)
    assert.equal(reads, 0)
    const exact = await readRelinkFile(resource, { size: budget, arrayBuffer })
    assert.equal(reads, 1, 'the exact limit is admitted to reading')
    assert.equal(exact.ok, false, 'a short read is refused')
    const valid = await readRelinkFile(resource, { size: 2, arrayBuffer })
    assert.deepEqual(valid, { ok: true, bytes: new Uint8Array(2) })
    assert.equal((await readRelinkFile(resource, { size: 2, arrayBuffer: async () => { throw new Error('file changed') } })).ok, false)
  }
})
