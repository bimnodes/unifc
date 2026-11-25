import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { generateProjectIfc, type Reference } from '../../newProject/generateProjectIfc.ts'
import { build } from '../../newProject/levels.ts'
import { encodeText } from '../../projectSetup/ifcSetup.ts'
import { createMemoryBindingStore } from '../binding/bindingStore.ts'
import { createFolderBinding, type FolderBinding } from '../binding/folderBinding.ts'
import { createFakeIndexedDb } from '../binding/fakeIndexedDb.ts'
import { FakeDir, asDir, type Faults } from '../folderFakeFs.ts'
import type { DirHandle } from '../folderAccess.ts'
import { commitDirectory, encodeCommit, type CommitV1 } from '../storage/commitFormat.ts'
import type { StorageAdapter } from '../storage/contract.ts'
import { createFsaAdapter } from '../storage/fsaAdapter.ts'
import { memoryLocks } from '../storage/locks.ts'
import { exportPackage } from '../storage/exportPackage.ts'
import type { BrowserStores } from './browserResources.ts'
import { createPlanStoreAccess } from './planStoreAccess.ts'
import { maxContainerBytes, ZIP_DEFAULTS } from '../storage/zipStored.ts'
import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import { exportFlow, importFlow, importGate, inspectPackageFlow, listVersionsFlow, openVersionFlow, readPackageFile, restoreFlow, type FlowDeps } from './packagesFlow.ts'

// P1-06c.2 — the controller's `storageFor` / `importPackage` and the flow of the packages section: export from a bound folder, import into a NEW folder, the explicit adoption
// (`advanced-by-other`) before the first save, the identities of the original commits, a partial recovery that never goes into a folder, cuts and refusals. In memory: a fake
// folder system with permissions and faults, the real controller, the real engines and the REAL plan store over an in-memory IndexedDB.

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex')
const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const CREATED = '2026-11-22T10:00:00.000Z'
const WRITES = ['createIfAbsent', 'writeAtomic']
const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => new TextDecoder().decode(data)

function ids(seed: string) {
  let n = 0
  return () => `${seed}${(++n).toString(16).padStart(32 - seed.length, '0')}`
}

interface Op {
  name: string
  path: string
}
interface World {
  binding: FolderBinding
  root: FakeDir
  faults: Faults
  log: Op[]
  clientId: string
  store: ReturnType<typeof createMemoryBindingStore>
  // Runs inside the head lock, before the binding is checked (what another tab could do in that moment)
  hooks: { onHead: (() => Promise<void>) | null }
}

function world(clientSeed: string, instanceSeed: string, options: { maxBytes?: number } = {}): World {
  const faults: Faults = {}
  const root = new FakeDir('elegida', faults)
  const clientId = clientSeed.repeat(32 / clientSeed.length)
  const log: Op[] = []
  const createAdapter = (dir: DirHandle): StorageAdapter => {
    const inner = createFsaAdapter(dir)
    const wrap = (name: string) => async (...args: unknown[]) => {
      log.push({ name, path: String(args[0]) })
      return ((inner as never)[name] as (...a: unknown[]) => unknown)(...args)
    }
    return { capabilities: inner.capabilities, read: wrap('read'), size: wrap('size'), exists: wrap('exists'), list: wrap('list'), writeAtomic: wrap('writeAtomic'), createIfAbsent: wrap('createIfAbsent') } as StorageAdapter
  }
  const store = createMemoryBindingStore({ newId: () => clientId })
  const hooks: World['hooks'] = { onHead: null }
  const inner = memoryLocks()
  const locks = {
    kind: inner.kind,
    run: async <T>(key: string, work: () => Promise<T>): Promise<T> => {
      if (key.endsWith(':head') && hooks.onHead) {
        const hook = hooks.onHead
        return inner.run(key, async () => {
          await hook()
          return work()
        })
      }
      return inner.run(key, work)
    },
  }
  const binding = createFolderBinding({
    store,
    locks,
    ...(options.maxBytes ? { maxBytes: options.maxBytes } : {}),
    canPick: () => true,
    pickFolder: async () => ({ ok: true, root: asDir(root) }),
    createAdapter,
    now: () => CREATED,
    newInstanceId: ids(instanceSeed),
    appVersion: 'test',
  })
  return { binding, root, faults, log, clientId, store, hooks }
}
const writesSince = (w: World, from: number) => w.log.slice(from).filter(op => WRITES.includes(op.name))
const phase = (w: World) => w.binding.getState(PROJECT).phase
const unifc = (w: World) => w.root.children.get('unifc') as FakeDir

const refs: Reference[] = [
  { name: 'Grundriß Erdgeschoß.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.01, offset: { x: 1, y: 2 }, sha256: hashOf('plan of the ground floor') } },
  { name: 'Grundriss.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 0.02, offset: { x: 0, y: 0 }, sha256: hashOf('twin EG') } },
  { name: 'Grundriss.pdf', kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.03, offset: { x: 3, y: 3 } } },
  { name: 'Modelo.ifc', kind: 'linked-model' },
]
const ifc = (label: string) => encodeText(generateProjectIfc({ name: label, language: 'de', levels: build(1, 2, 'de'), references: refs, catalog: [] }))

// The files the editor's browser holds (the real plan store), per project
// D-C1: the plans of the browser are kept by (Identification of their reference, hash): `plans` lists the files the browser holds, each for the Identification of one reference
async function deps(binding: FolderBinding, plans: { identification: string; content: string }[] = [], linked: Record<string, string> = {}): Promise<FlowDeps> {
  ;(globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = createFakeIndexedDb()
  const planStore = await import('../../newProject/underlay/planStore.ts')
  for (const { identification, content } of plans) {
    const shot = await planStore.snapshotPlan(new File([bytes(content)], 'plan.pdf', { type: 'application/pdf' }), { estimate: async () => undefined })
    assert.ok(shot.ok)
    if (shot.ok) assert.ok((await planStore.storePlan(PROJECT, identification, shot.snapshot)).ok)
  }
  for (const [name, content] of Object.entries(linked)) await planStore.rememberLinked(PROJECT, new File([bytes(content)], name))
  const stores: BrowserStores = { recallPlanCandidates: planStore.recallPlanCandidates, recallLinked: planStore.recallLinked, askLinked: planStore.askLinked }
  return { binding, stores, plans: createPlanStoreAccess() }
}

// A source folder with three versions saved through the controller, and the package exported from it
async function source() {
  const a = world('a1', 'a')
  assert.equal((await a.binding.choose(PROJECT)).ok, true)
  const ifcs = ['uno', 'dos', 'tres'].map(label => ifc(label))
  for (const bytesOfVersion of ifcs) {
    const saved = await a.binding.save(PROJECT, bytesOfVersion)
    assert.equal(saved.ok, true, JSON.stringify(saved))
  }
  // The browser holds the plan of the ground floor and ONE of the two «Grundriss.pdf» (the one of the ground floor), each under the Identification of ITS reference in the IFC of HEAD
  const tipRefs = readPlanRefs(ifcs[2])
  const identOf = (name: string, level: string) => tipRefs.find(item => item.name === name && item.levelName === level)!.identification
  const sourceDeps = await deps(
    a.binding,
    [
      { identification: identOf('Grundriß Erdgeschoß.pdf', 'Erdgeschoss'), content: 'plan of the ground floor' },
      { identification: identOf('Grundriss.pdf', 'Erdgeschoss'), content: 'twin EG' },
    ],
    { 'Modelo.ifc': 'linked model' }
  )
  const versions = await exportFlow(sourceDeps, PROJECT, 'versions')
  assert.ok(versions.ok, JSON.stringify(versions))
  const project = await exportFlow(sourceDeps, PROJECT, 'project')
  assert.ok(project.ok, JSON.stringify(project))
  return { a, versions, project }
}

// A NEW folder, chosen and prepared by the controller: bound, connected, no version yet
async function emptyDestination(clientSeed = 'b2', instanceSeed = 'b') {
  const b = world(clientSeed, instanceSeed)
  const chosen = await b.binding.choose(PROJECT)
  assert.equal(chosen.ok, true, JSON.stringify(chosen))
  assert.equal(phase(b), 'connected')
  assert.equal(b.binding.getState(PROJECT).head, null)
  return b
}

test('C6 · C7 · importar un paquete en una carpeta nueva: identidades originales intactas, la carpeta queda en advanced-by-other y NO se guarda hasta confirmar; después se guarda con la identidad del destino', async () => {
  const { a, versions } = await source()
  const b = await emptyDestination()
  const flow = await deps(b.binding)
  const before = b.log.length
  const imported = await importFlow(flow, PROJECT, versions.bytes)
  assert.equal(imported.ok, true, JSON.stringify(imported.ok ? imported.op : imported))
  // The copy has its OWN instance identity (the manifest the controller wrote), and the commits keep the origin's
  const manifest = JSON.parse(text(await (async () => (unifc(b).children.get('unifc.json') as { content: Uint8Array }).content)()))
  const origin = a.binding.getState(PROJECT).instanceId
  assert.notEqual(manifest.instanceId, origin, 'an imported copy never shares the instance id of its origin')
  assert.equal(manifest.projectId, PROJECT)

  // Adoption: the folder reads as advanced by another writer, unseen by this browser
  const state = b.binding.getState(PROJECT)
  assert.equal(state.phase, 'advanced-by-other')
  assert.equal(state.reason, 'unseen')
  assert.equal(state.head?.generation, 3)
  // Nothing is saved until the person confirms: refused, and not a single write reached the folder
  const mark = b.log.length
  const refused = await b.binding.save(PROJECT, ifc('cuatro'))
  assert.deepEqual([refused.ok, refused.status], [false, 'needs-confirmation'])
  assert.equal(writesSince(b, mark).length, 0)
  // Confirmed, it saves; the new commit carries the destination's identity and the imported history is untouched
  assert.equal((await b.binding.confirmAdvance(PROJECT, { confirmed: true })).ok, true)
  const saved = await b.binding.save(PROJECT, ifc('cuatro'))
  assert.equal(saved.ok, true, JSON.stringify(saved))
  const listed = await listVersionsFlow(flow, PROJECT, { verifyChain: true })
  assert.ok(listed && listed.status === 'opened')
  if (!listed || listed.status !== 'opened') return
  assert.equal(listed.chain, 'verified')
  assert.deepEqual(listed.versions.map(version => version.generation), [1, 2, 3, 4])
  const original = await listVersionsFlow(await deps(a.binding), PROJECT, { verifyChain: true })
  assert.ok(original && original.status === 'opened')
  if (original && original.status === 'opened') {
    assert.deepEqual(listed.versions.slice(0, 3).map(version => version.commitId), original.versions.map(version => version.commitId), 'the commit ids are the originals')
    assert.deepEqual(listed.versions.slice(0, 3).map(version => [version.instanceId, version.clientId]), original.versions.map(version => [version.instanceId, version.clientId]), 'the writers of the imported commits are not rewritten')
  }
  assert.equal(listed.versions[3].clientId, b.clientId)
  assert.equal(listed.versions[3].instanceId, manifest.instanceId)
  assert.notEqual(listed.versions[3].clientId, listed.versions[0].clientId)
  void before
})

test('C6 · se rechaza, con la carpeta intacta: destino con versiones, paquete de otro proyecto, paquete alterado, carpeta no vinculada, permiso denegado y concurrencia', async () => {
  const { versions } = await source()
  // Not bound yet
  const idle = world('c3', 'c')
  const notReady = await idle.binding.importPackage(PROJECT, versions.bytes)
  assert.deepEqual([notReady.ok, notReady.status], [false, 'not-ready'])
  assert.equal(writesSince(idle, 0).length, 0)

  const b = await emptyDestination()
  // A tampered package: a flipped byte in the container, and a valid container with another IFC
  const tampered = new Uint8Array(versions.bytes)
  tampered[300] ^= 1
  const mark = b.log.length
  const bad = await b.binding.importPackage(PROJECT, tampered)
  assert.deepEqual([bad.ok, bad.status], [false, 'invalid-package'])
  assert.equal(writesSince(b, mark).length, 0)
  assert.equal(phase(b), 'connected')
  assert.equal(b.binding.getState(PROJECT).head, null)

  // Another project's package
  const wrongProject = await b.binding.importPackage(OTHER, versions.bytes)
  assert.equal(wrongProject.ok, false)

  // Two at once: one runs, the other is told it is busy (and nothing is written twice)
  const [one, two] = await Promise.all([b.binding.importPackage(PROJECT, versions.bytes), b.binding.importPackage(PROJECT, versions.bytes)])
  assert.deepEqual([one.ok, two.ok].sort(), [false, true])
  assert.ok([one, two].some(result => result.status === 'busy'))

  // Not empty any more: a second import is refused and the folder is untouched
  const after = b.log.length
  const again = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.equal(again.ok, false)
  assert.ok(['not-ready', 'not-empty'].includes(again.status), again.status)
  assert.equal(writesSince(b, after).length, 0)
})

test('C10 · permiso denegado antes de importar: no se escribe nada y el estado lo dice', async () => {
  const { versions } = await source()
  const b = await emptyDestination()
  const mark = b.log.length
  unifc(b).setPermission('denied')
  const denied = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.deepEqual([denied.ok, denied.status], [false, 'denied'])
  assert.equal(writesSince(b, mark).length, 0)
  assert.notEqual(phase(b), 'advanced-by-other')
})

test('C9 · una recuperación parcial solo se inspecciona: no llega al controlador, el controlador la rechaza también por su cuenta, y la carpeta queda como estaba', async () => {
  const { a } = await source()
  const storage = a.binding.storageFor(PROJECT)
  assert.ok(storage)
  const listed = await listVersionsFlow(await deps(a.binding), PROJECT)
  assert.ok(listed && listed.status === 'opened')
  const first = (listed as { versions: { generation: number; commitId: string }[] }).versions[0]
  const partial = await exportPackage(storage, { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: first.generation, commitId: first.commitId } })
  assert.ok(partial.ok, JSON.stringify(partial))

  // Inspection works and says what it is
  const looked = await inspectPackageFlow(partial.bytes)
  assert.ok(looked.ok)
  if (looked.ok) {
    assert.equal(looked.inspection.kind, 'recovery-partial')
    assert.equal(looked.inspection.policy.canImportToFolder, false)
    assert.equal(looked.inspection.origin.headVerified, false)
    assert.equal(looked.inspection.scope, 'chain-to-tip')
  }

  const b = await emptyDestination()
  let calls = 0
  const spy = { storageFor: b.binding.storageFor, importPackage: async (...args: Parameters<FolderBinding['importPackage']>) => (calls++, b.binding.importPackage(...args)) }
  const flow = await deps(b.binding)
  const refused = await importFlow({ ...flow, binding: spy }, PROJECT, partial.bytes)
  assert.equal(refused.ok, false)
  assert.equal(!refused.ok && refused.cause, 'partial-read-only')
  assert.equal(calls, 0, 'the controller was never asked')
  // And the controller refuses it on its own, with nothing written
  const mark = b.log.length
  const direct = await b.binding.importPackage(PROJECT, partial.bytes)
  assert.deepEqual([direct.ok, direct.status, direct.code], [false, 'refused', 'partial-read-only'])
  assert.equal(writesSince(b, mark).length, 0)
  assert.equal(phase(b), 'connected')
  assert.equal(b.binding.getState(PROJECT).head, null, 'the folder is still empty')
})

test('C10 · un fallo al escribir HEAD: no se publica nada oficial; la carpeta lo dice (bloqueada, sin HEAD) y repetir la importación la completa sin duplicar nada', async () => {
  const { versions } = await source()
  const b = await emptyDestination()
  b.faults.failWrite = 'HEAD.a.json'
  const failed = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.equal(failed.ok, false)
  assert.deepEqual([failed.status, failed.code], ['unknown', 'verify-failed'], 'the write of HEAD failed: what is known is that it could not be confirmed')
  // Commits and blobs are there, HEAD is not: never shown as an imported project
  assert.equal(phase(b), 'blocked')
  assert.equal(b.binding.getState(PROJECT).head, null)
  assert.deepEqual(b.binding.getState(PROJECT).blockers, ['head-no-valid-head'])
  // Saving over that is refused
  assert.equal((await b.binding.save(PROJECT, ifc('x'))).ok, false)
  // The fault gone, the same import completes the same chain
  b.faults.failWrite = undefined
  const retried = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.equal(retried.ok, true, JSON.stringify(retried))
  assert.equal(retried.data?.resumed, true)
  assert.equal(phase(b), 'advanced-by-other')
  assert.equal(b.binding.getState(PROJECT).head?.generation, 3)
  const listed = await listVersionsFlow(await deps(b.binding), PROJECT, { verifyChain: true })
  assert.ok(listed && listed.status === 'opened' && listed.chain === 'verified')
  assert.deepEqual((listed as { versions: unknown[] }).versions.length, 3)
})

test('C10 · una carpeta con commits que NO son de este paquete (importación interrumpida de otro) no se completa con éste: se rechaza sin escribir', async () => {
  const { versions } = await source()
  // Another, different package
  const other = world('9f', '9')
  assert.equal((await other.binding.choose(PROJECT)).ok, true)
  assert.equal((await other.binding.save(PROJECT, ifc('otra historia'))).ok, true)
  const otherPackage = await exportPackage(other.binding.storageFor(PROJECT)!, { projectId: PROJECT })
  assert.ok(otherPackage.ok)
  const b = await emptyDestination()
  b.faults.failWrite = 'HEAD.a.json'
  await b.binding.importPackage(PROJECT, versions.bytes)
  b.faults.failWrite = undefined
  const mark = b.log.length
  const result = await b.binding.importPackage(PROJECT, otherPackage.bytes)
  assert.equal(result.ok, false)
  assert.equal(writesSince(b, mark).length, 0, 'nothing was written over the interrupted import of another package')
})

test('C7 · dos copias que divergen: un commit rival de otra instancia en la misma generación bloquea el guardado (bifurcación), sin escribir', async () => {
  const { versions } = await source()
  const b = await emptyDestination()
  assert.equal((await b.binding.importPackage(PROJECT, versions.bytes)).ok, true)
  assert.equal((await b.binding.confirmAdvance(PROJECT, { confirmed: true })).ok, true)
  assert.equal((await b.binding.save(PROJECT, ifc('cuatro'))).ok, true)
  // Another writer, on another copy of the same history, saved ANOTHER version 4: its commit ends up in this folder
  const adapter = createFsaAdapter(asDir(unifc(b)))
  const listed = await listVersionsFlow(await deps(b.binding), PROJECT)
  assert.ok(listed && listed.status === 'opened')
  const three = (listed as { versions: { generation: number; commitId: string; ifc: { hash: string; size: number } }[] }).versions[2]
  const rival: CommitV1 = { format: 1, projectId: PROJECT, generation: 4, parent: three.commitId, ifc: three.ifc, appVersion: 'rival', instanceId: 'e'.repeat(32), clientId: 'f'.repeat(32) }
  const encoded = await encodeCommit(rival)
  assert.equal((await adapter.createIfAbsent(`${commitDirectory(4, encoded.id)}/${'9'.repeat(32)}.json`, encoded.bytes)).ok, true)
  const mark = b.log.length
  await b.binding.open(PROJECT)
  assert.equal(phase(b), 'blocked', JSON.stringify(b.binding.getState(PROJECT)))
  const refused = await b.binding.save(PROJECT, ifc('cinco'))
  assert.equal(refused.ok, false)
  assert.equal(writesSince(b, mark).length, 0)
})

test('C8 · C11 · exportar desde la carpeta vinculada: rechazado si no está vinculada o la cadena no verifica; el paquete de proyecto declara scope, recursos pendientes (cada plano atribuido a su referencia, no a su nombre) y lo que no incluye', async () => {
  const idle = world('d4', 'd')
  const flow = await deps(idle.binding)
  const none = await exportFlow(flow, PROJECT, 'versions')
  assert.deepEqual(none.ok === false && none.cause, 'not-ready')

  const { project, versions } = await source()
  assert.equal(versions.manifest.completeness, 'chain-to-head')
  assert.equal(versions.manifest.scope, 'chain-to-head')
  assert.deepEqual(versions.outsideChain, { versions: [], truncated: false })
  assert.equal(project.manifest.kind, 'project')
  assert.equal(project.manifest.completeness, 'with-missing-resources')
  const by = (name: string, level?: string | null) => (project.manifest.resources ?? []).find(resource => resource.name === name && (level === undefined || resource.levelName === level))!
  // The plans that have a stored file are included, each by the Identification of its reference (two of the same name are two references); the one without is pending
  assert.equal(by('Grundriß Erdgeschoß.pdf').status, 'included')
  assert.equal(by('Grundriss.pdf', 'Erdgeschoss').status, 'included', 'each plan is attributed to ITS reference by Identification, whatever its name')
  assert.deepEqual([by('Grundriss.pdf', '1. Obergeschoss').status, by('Grundriss.pdf', '1. Obergeschoss').reason], ['missing', 'no-copy'], 'the other one has no stored file: pending, not mistaken for its namesake')
  assert.equal(project.manifest.historicalReferences, 'not-included')
})

test('C7 · restaurar los archivos del proyecto importado: lo que el paquete lleva se escribe bajo la referencia de cada plano, lo pendiente queda pendiente, y repetir no cambia nada', async () => {
  const { project } = await source()
  const b = await emptyDestination()
  const flow = await deps(b.binding)
  const imported = await importFlow(flow, PROJECT, project.bytes)
  assert.equal(imported.ok, true, JSON.stringify(imported.ok ? imported.op : imported))
  if (!imported.ok) return
  const first = await restoreFlow(flow, PROJECT, imported.package)
  assert.ok(first.ok)
  if (!first.ok) return
  const status = (name: string, level?: string | null) => first.outcomes.find(item => item.resource.name === name && (level === undefined || item.resource.levelName === level))
  assert.equal(status('Grundriß Erdgeschoß.pdf')?.status, 'restored')
  assert.equal(status('Modelo.ifc')?.status, 'restored')
  assert.equal(status('Grundriss.pdf', 'Erdgeschoss')?.status, 'restored', 'a plan of the same name as another is restored under ITS reference')
  const second = await restoreFlow(flow, PROJECT, imported.package)
  assert.ok(second.ok)
  if (second.ok) assert.ok(second.outcomes.every(item => item.status !== 'restored'), 'a second restore writes nothing')
  // A package that was not returned by verifyPackage is not restored from
  const forged = await restoreFlow(flow, PROJECT, { ...imported.package } as never)
  assert.equal(forged.ok, false)
})

test('abrir una versión: los bytes salen verificados contra su commit; sin vincular no hay nada que abrir', async () => {
  const { a } = await source()
  const flow = await deps(a.binding)
  const listed = await listVersionsFlow(flow, PROJECT)
  assert.ok(listed && listed.status === 'opened')
  const second = (listed as { versions: { generation: number; commitId: string }[] }).versions[1]
  const opened = await openVersionFlow(flow, PROJECT, second)
  assert.ok(opened && opened.status === 'opened')
  if (opened && opened.status === 'opened') {
    assert.equal(opened.version.generation, 2)
    assert.equal(opened.sha256, opened.version.ifc.hash)
  }
  const idle = world('e5', 'e')
  assert.equal(await openVersionFlow(await deps(idle.binding), PROJECT, second), null)
  assert.equal(await listVersionsFlow(await deps(idle.binding), PROJECT), null)
})

// ---- Review of the audit ----------------------------------------------------------------------------------------------------------------------

test('revisión · un registro que ya vio versiones de esa carpeta no puede ser destino de una importación: así el guardado siguiente siempre pasa por la confirmación', async () => {
  const { versions } = await source()
  const b = await emptyDestination()
  assert.equal((await b.binding.save(PROJECT, ifc('algo'))).ok, true)
  // The folder is emptied but its manifest stays: it still verifies as empty, and the registry remembers having seen version 1
  for (const name of ['commits', 'blobs', 'HEAD.a.json', 'HEAD.b.json']) unifc(b).children.delete(name)
  await b.binding.open(PROJECT)
  const mark = b.log.length
  const result = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.equal(result.ok, false)
  assert.deepEqual([result.status, result.code], ['not-ready', 'binding-has-history'])
  assert.equal(writesSince(b, mark).length, 0, 'nothing was written')
})

test('revisión · una carpeta vinculada se rechaza con un paquete de OTRO proyecto, en el controlador y en el flujo, sin escribir', async () => {
  const other = world('7a', '7')
  assert.equal((await other.binding.choose(OTHER)).ok, true)
  assert.equal((await other.binding.save(OTHER, ifc('otro proyecto'))).ok, true)
  const foreign = await exportPackage(other.binding.storageFor(OTHER)!, { projectId: OTHER })
  assert.ok(foreign.ok)
  const b = await emptyDestination()
  const mark = b.log.length
  const direct = await b.binding.importPackage(PROJECT, foreign.bytes)
  assert.deepEqual([direct.ok, direct.status, direct.code], [false, 'refused', 'other-project'])
  assert.equal(writesSince(b, mark).length, 0)
  const viaFlow = await importFlow(await deps(b.binding), PROJECT, foreign.bytes)
  assert.equal(viaFlow.ok, false)
  assert.equal(!viaFlow.ok && viaFlow.cause, 'other-project')
  assert.equal(phase(b), 'connected')
  assert.equal(b.binding.getState(PROJECT).head, null)
})

test('revisión · el binding revocado en mitad de la importación se dice como tal (blocked) y no se escribe nada', async () => {
  const { versions } = await source()
  const b = await emptyDestination()
  const mark = b.log.length
  // Another tab replaces the binding of this folder in the moment between the checks and the write
  b.hooks.onHead = async () => {
    const listed = await b.store.listByProject(PROJECT)
    assert.ok(listed.ok)
    for (const record of listed.value) await b.store.put({ ...record, boundAt: '2099-01-01T00:00:00.000Z' })
  }
  const result = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.deepEqual([result.ok, result.status, result.code], [false, 'blocked', 'binding-replaced'], JSON.stringify(result))
  assert.equal(writesSince(b, mark).length, 0, 'not a commit, not a blob, not HEAD')
  assert.equal(phase(b), 'blocked')
  b.hooks.onHead = null
  assert.equal((await b.binding.save(PROJECT, ifc('x'))).ok, false)
})

test('revisión · el controlador aplica el mismo techo de tamaño que un guardado: un paquete con un IFC mayor se rechaza sin escribir', async () => {
  const { versions } = await source()
  const small = world('8b', '8', { maxBytes: 1000 })
  assert.equal((await small.binding.choose(PROJECT)).ok, true)
  const mark = small.log.length
  const result = await small.binding.importPackage(PROJECT, versions.bytes)
  assert.equal(result.ok, false)
  assert.equal(result.status, 'invalid-package')
  assert.equal(writesSince(small, mark).length, 0)
  assert.equal(small.binding.getState(PROJECT).head, null)
})

test('revisión · no se restauran los archivos de un paquete de otro proyecto', async () => {
  const other = world('6a', '6')
  assert.equal((await other.binding.choose(OTHER)).ok, true)
  assert.equal((await other.binding.save(OTHER, ifc('otro'))).ok, true)
  const foreign = await exportFlow(await deps(other.binding), OTHER, 'project')
  assert.ok(foreign.ok)
  const looked = await inspectPackageFlow(foreign.bytes)
  assert.ok(looked.ok)
  const b = await emptyDestination()
  const result = await restoreFlow(await deps(b.binding), PROJECT, looked.package)
  assert.equal(result.ok, false)
  assert.equal(!result.ok && result.cause, 'other-project')
})

// ---- TD-P1-06d-02 — the section's door (`importGate`) and the resumption of an interrupted import ----------------------------------------------------------------

const cut = async (versions: { bytes: Uint8Array }) => {
  const b = await emptyDestination()
  b.faults.failWrite = 'HEAD.a.json'
  const failed = await b.binding.importPackage(PROJECT, versions.bytes)
  assert.equal(failed.ok, false)
  b.faults.failWrite = undefined
  const state = b.binding.getState(PROJECT)
  assert.deepEqual([state.phase, state.head, state.blockers], ['blocked', null, ['head-no-valid-head']])
  return b
}
const snapshot = (w: World) => JSON.stringify([...unifc(w).children.keys()].sort())

test('TD-02 · importGate: solo «connected» sin HEAD o el único estado recuperable (blocked/head-no-valid-head sin HEAD, con el diálogo de este clic resuelto) pasan; todo lo demás se rechaza', () => {
  const head = { generation: 1, commitId: 'a'.repeat(64), clientId: null, instanceId: null }
  const ok = { ok: true }
  assert.deepEqual(importGate({ phase: 'connected', head: null, blockers: [] }, ok), { ok: true, resume: false })
  assert.deepEqual(importGate({ phase: 'blocked', head: null, blockers: ['head-no-valid-head'] }, ok), { ok: true, resume: true })
  // The dialog of this click did not return a folder: the old state is not a choice, for the empty folder AND for the recoverable one
  assert.deepEqual(importGate({ phase: 'blocked', head: null, blockers: ['head-no-valid-head'] }, { ok: false }), { ok: false, cause: 'not-ready' })
  assert.deepEqual(importGate({ phase: 'connected', head: null, blockers: [] }, { ok: false }), { ok: false, cause: 'not-ready' })
  assert.deepEqual(importGate({ phase: 'connected', head: null, blockers: [] }, { ok: false, status: 'cancelled' }), { ok: false, cause: 'cancelled' })
  assert.deepEqual(importGate({ phase: 'blocked', head: null, blockers: ['head-no-valid-head'] }, { ok: false, status: 'cancelled' }), { ok: false, cause: 'cancelled' })
  for (const status of ['denied', 'failed', 'busy', 'stale', 'unsupported']) assert.deepEqual(importGate({ phase: 'connected', head: null, blockers: [] }, { ok: false, status }), { ok: false, cause: 'not-ready' }, status)
  // Never another reason, a second blocker, or an empty list
  for (const blockers of [[], ['fork'], ['head-no-valid-head', 'fork'], ['fork', 'head-no-valid-head'], ['pending-commit'], ['head-blocked'], ['head-no-valid-head-x']]) {
    assert.deepEqual(importGate({ phase: 'blocked', head: null, blockers }, ok), { ok: false, cause: 'not-ready' }, blockers.join())
  }
  // Never with a HEAD, whatever the phase
  for (const phase of ['connected', 'blocked', 'advanced-by-other'] as const) assert.deepEqual(importGate({ phase, head, blockers: ['head-no-valid-head'] }, ok), { ok: false, cause: 'not-empty' }, phase)
  // Never from any other phase, even with the same blocker in the list
  for (const phase of ['idle', 'working', 'needs-permission', 'denied', 'advanced-by-other', 'read-only', 'failed', 'observing', 'unsupported', 'no-project'] as const) {
    assert.deepEqual(importGate({ phase, head: null, blockers: ['head-no-valid-head'] }, ok), { ok: false, cause: 'not-ready' }, phase)
  }
})

test('P1-06f · a chosen folder requiring adoption is surfaced but cannot import yet', () => {
  const state = { phase: 'needs-adoption', head: null, blockers: [] } as const
  assert.deepEqual(importGate({ ...state, blockers: [] }, { ok: true }), { ok: false, cause: 'needs-adoption' })
  assert.deepEqual(importGate({ ...state, blockers: [] }, { ok: true, stale: true }), { ok: false, cause: 'not-ready' })
  assert.deepEqual(importGate({ ...state, blockers: [] }, { ok: false, status: 'cancelled' }), { ok: false, cause: 'not-ready' })
})

test('TD-02 · una importación interrumpida se reanuda con el MISMO paquete: commits originales, HEAD el último, historial verificado y sin duplicar nada', async () => {
  const { versions } = await source()
  const b = await cut(versions)
  const flow = await deps(b.binding)
  const gate = importGate(b.binding.getState(PROJECT), { ok: true })
  assert.deepEqual(gate, { ok: true, resume: true })
  const resumed = await importFlow(flow, PROJECT, versions.bytes)
  assert.equal(resumed.ok, true, JSON.stringify(resumed))
  assert.equal(resumed.ok && resumed.op.data?.resumed, true)
  assert.equal(phase(b), 'advanced-by-other')
  const listed = await listVersionsFlow(flow, PROJECT, { verifyChain: true })
  assert.ok(listed && listed.status === 'opened' && listed.chain === 'verified')
  assert.equal((listed as { versions: unknown[] }).versions.length, 3)
  // Still unseen by this browser: nothing is saved until the person confirms
  assert.equal((await b.binding.save(PROJECT, ifc('x'))).status, 'needs-confirmation')
})

test('TD-02 · reanudar con un paquete DISTINTO (otra historia) se rechaza sin escribir; la carpeta sigue recuperable y el paquete correcto la completa después', async () => {
  const { versions } = await source()
  const other = world('9f', '9')
  assert.equal((await other.binding.choose(PROJECT)).ok, true)
  assert.equal((await other.binding.save(PROJECT, ifc('otra historia'))).ok, true)
  const otherPackage = await exportPackage(other.binding.storageFor(PROJECT)!, { projectId: PROJECT })
  assert.ok(otherPackage.ok)
  const b = await cut(versions)
  const flow = await deps(b.binding)
  const mark = b.log.length
  const before = snapshot(b)
  const refused = await importFlow(flow, PROJECT, otherPackage.bytes)
  assert.equal(refused.ok, false)
  assert.equal(writesSince(b, mark).length, 0, 'nothing was written')
  assert.equal(snapshot(b), before)
  assert.deepEqual(importGate(b.binding.getState(PROJECT), { ok: true }), { ok: true, resume: true }, 'the folder is still recoverable')
  assert.equal((await importFlow(flow, PROJECT, versions.bytes)).ok, true)
  assert.equal(b.binding.getState(PROJECT).head?.generation, 3)
})

test('TD-02 · un paquete de otro proyecto o alterado no reanuda; una recuperación parcial NUNCA llega al controlador, tampoco en una carpeta interrumpida', async () => {
  const { a, versions } = await source()
  const b = await cut(versions)
  const flow = await deps(b.binding)
  const mark = b.log.length
  const tampered = new Uint8Array(versions.bytes)
  tampered[300] ^= 1
  const bad = await importFlow(flow, PROJECT, tampered)
  assert.equal(bad.ok, false)
  // Partial recovery: inspection only, the controller is never called
  const listed = await listVersionsFlow(await deps(a.binding), PROJECT)
  assert.ok(listed && listed.status === 'opened')
  const first = (listed as { versions: { generation: number; commitId: string }[] }).versions[0]
  const partial = await exportPackage(a.binding.storageFor(PROJECT)!, { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: first.generation, commitId: first.commitId } })
  assert.ok(partial.ok)
  let calls = 0
  const spy = { storageFor: b.binding.storageFor, importPackage: async (...args: Parameters<FolderBinding['importPackage']>) => (calls++, b.binding.importPackage(...args)) }
  const refused = await importFlow({ ...flow, binding: spy }, PROJECT, partial.bytes)
  assert.equal(!refused.ok && refused.cause, 'partial-read-only')
  assert.equal(calls, 0)
  // The controller refuses it on its own too
  const direct = await b.binding.importPackage(PROJECT, partial.bytes)
  assert.deepEqual([direct.ok, direct.code], [false, 'partial-read-only'])
  // Another project
  const foreign = await importFlow(flow, OTHER, versions.bytes)
  assert.equal(foreign.ok, false)
  assert.equal(writesSince(b, mark).length, 0, 'nothing was written by any of the refusals')
  assert.deepEqual(b.binding.getState(PROJECT).blockers, ['head-no-valid-head'])
})

test('TD-02 · reanudar con el permiso perdido no escribe; con un HEAD ya publicado o la carpeta en otro estado «blocked» no hay puerta; tras volver el permiso se completa', async () => {
  const { versions } = await source()
  const b = await cut(versions)
  const flow = await deps(b.binding)
  unifc(b).setPermission('denied')
  const mark = b.log.length
  const denied = await importFlow(flow, PROJECT, versions.bytes)
  assert.deepEqual([denied.ok, !denied.ok && denied.cause], [false, 'denied'])
  assert.equal(writesSince(b, mark).length, 0)
  assert.notEqual(phase(b), 'advanced-by-other')
  unifc(b).setPermission('granted')
  await b.binding.reconnect(PROJECT)
  // A published HEAD is never a destination
  const done = await emptyDestination('c3', 'c')
  assert.equal((await done.binding.importPackage(PROJECT, versions.bytes)).ok, true)
  assert.deepEqual(importGate(done.binding.getState(PROJECT), { ok: true }), { ok: false, cause: 'not-empty' })
  const again = await done.binding.importPackage(PROJECT, versions.bytes)
  assert.deepEqual([again.ok, again.status], [false, 'not-ready'], 'a folder that already has its HEAD is not a destination')
})

test('TD-02 · reintento tras «reiniciar» (nuevo controlador sobre la misma carpeta): sigue recuperable y se completa con el mismo paquete, sin saltarse el permiso', async () => {
  const { versions } = await source()
  const b = await cut(versions)
  // A new controller (a new tab / browser session) over the same folder and the same binding store
  const restarted = createFolderBinding({
    store: b.store,
    locks: memoryLocks(),
    canPick: () => true,
    pickFolder: async () => ({ ok: true, root: asDir(b.root) }),
    createAdapter: createFsaAdapter as never,
    now: () => CREATED,
    newInstanceId: ids('d'),
    appVersion: 'test',
  })
  const chosen = await restarted.choose(PROJECT)
  const state = restarted.getState(PROJECT)
  assert.ok(chosen.ok, JSON.stringify(chosen))
  assert.equal(importGate(state, chosen).ok, state.phase === 'connected' || (state.phase === 'blocked' && state.blockers[0] === 'head-no-valid-head'), JSON.stringify(state))
  if (state.phase === 'blocked') {
    unifc(b).setPermission('prompt')
    const asks = await restarted.importPackage(PROJECT, versions.bytes)
    assert.deepEqual([asks.ok, asks.status], [false, 'needs-permission'], 'a permission that is not granted is not asked for or skipped')
    // The card now asks for the permission (a gesture): until it is granted again nothing is imported, and when it is, the folder is recoverable again
    assert.equal(restarted.getState(PROJECT).phase, 'needs-permission')
    assert.deepEqual(importGate(restarted.getState(PROJECT), { ok: true }), { ok: false, cause: 'not-ready' })
    unifc(b).setPermission('granted')
    await restarted.reconnect(PROJECT)
    assert.deepEqual(importGate(restarted.getState(PROJECT), { ok: true }), { ok: true, resume: true }, JSON.stringify(restarted.getState(PROJECT)))
    const flow = await deps(restarted)
    const resumed = await importFlow(flow, PROJECT, versions.bytes)
    assert.equal(resumed.ok, true, JSON.stringify(resumed))
    assert.equal(restarted.getState(PROJECT).head?.generation, 3)
  }
})

// ---- TD-P1-06d-05 — the size is checked before the file is read -----------------------------------------------------------------------------------------------

function fakeFile(size: unknown, content = new Uint8Array([1, 2, 3])) {
  const calls = { arrayBuffer: 0 }
  const file = { size: size as number, arrayBuffer: async () => (calls.arrayBuffer++, content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer) }
  return { file, calls }
}

test('TD-05 · readPackageFile: en el límite exacto lee; un byte por encima rechaza SIN leer (cero llamadas a arrayBuffer); coincide con la primera comprobación del lector ZIP', async () => {
  const bound = maxContainerBytes(ZIP_DEFAULTS)
  assert.ok(bound !== null && bound > 128 * 1024 * 1024 && bound < 129 * 1024 * 1024, `the effective budget is the 128 MiB of data plus headers (${bound})`)
  const at = fakeFile(bound)
  const admitted = await readPackageFile(at.file)
  assert.equal(admitted.ok, true)
  assert.equal(at.calls.arrayBuffer, 1)
  for (const size of [bound! + 1, bound! + 1024, 256 * 1024 * 1024, 2 ** 40, Number.MAX_SAFE_INTEGER]) {
    const over = fakeFile(size)
    const result = await readPackageFile(over.file)
    assert.deepEqual([result.ok, !result.ok && result.stage, !result.ok && result.cause], [false, 'container', 'too-large'], String(size))
    assert.equal(over.calls.arrayBuffer, 0, `a file of ${size} bytes was never read`)
  }
})

test('TD-05 · readPackageFile: tamaños inválidos (NaN, negativo, decimal, infinito, no numérico, inseguro) se rechazan sin leer; 0 pasa a la verificación, que lo rechaza como siempre', async () => {
  for (const size of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, null, '10', 2 ** 53]) {
    const f = fakeFile(size)
    const result = await readPackageFile(f.file)
    assert.deepEqual([result.ok, !result.ok && result.cause], [false, 'invalid-size'], String(size))
    assert.equal(f.calls.arrayBuffer, 0)
  }
  const empty = fakeFile(0, new Uint8Array(0))
  const read = await readPackageFile(empty.file)
  assert.equal(read.ok, true)
  const looked = await inspectPackageFlow(read.ok ? read.bytes : new Uint8Array(0))
  assert.equal(!looked.ok && looked.cause, 'too-short', 'the verification still answers for an empty file')
})

test('TD-05 · un archivo admitido por tamaño se verifica por completo: File.size no sustituye la comprobación interna (un paquete alterado o con tamaño declarado falso se rechaza igual)', async () => {
  const { versions } = await source()
  const good = await readPackageFile(fakeFile(versions.bytes.length, versions.bytes).file)
  assert.ok(good.ok)
  assert.equal((await inspectPackageFlow(good.ok ? good.bytes : new Uint8Array(0))).ok, true)
  // The declared size says «small», the content is damaged: size admitted, verification refuses
  const damaged = new Uint8Array(versions.bytes)
  damaged[300] ^= 1
  const admitted = await readPackageFile(fakeFile(damaged.length, damaged).file)
  assert.ok(admitted.ok)
  assert.equal((await inspectPackageFlow(admitted.ok ? admitted.bytes : new Uint8Array(0))).ok, false)
  // A file that LIES about its size (declares little, delivers a lot) is read as delivered and the engine's own bound still refuses it
  const bound = maxContainerBytes(ZIP_DEFAULTS)!
  const lying = await readPackageFile(fakeFile(10, new Uint8Array(bound + 1)).file)
  assert.ok(lying.ok)
  const refused = await inspectPackageFlow(lying.ok ? lying.bytes : new Uint8Array(0))
  assert.deepEqual([refused.ok, !refused.ok && refused.cause], [false, 'too-large'])
})
