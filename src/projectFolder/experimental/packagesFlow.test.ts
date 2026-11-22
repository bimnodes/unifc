import assert from 'node:assert/strict'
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
import { exportFlow, importFlow, inspectPackageFlow, listVersionsFlow, openVersionFlow, restoreFlow, type FlowDeps } from './packagesFlow.ts'

// P1-06c.2 — the controller's `storageFor` / `importPackage` and the flow of the packages section: export from a bound folder, import into a NEW folder, the explicit adoption
// (`advanced-by-other`) before the first save, the identities of the original commits, a partial recovery that never goes into a folder, cuts and refusals. In memory: a fake
// folder system with permissions and faults, the real controller, the real engines and the REAL plan store over an in-memory IndexedDB.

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
  { name: 'Grundriß Erdgeschoß.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.01, offset: { x: 1, y: 2 } } },
  { name: 'Grundriss.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 0.02, offset: { x: 0, y: 0 } } },
  { name: 'Grundriss.pdf', kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.03, offset: { x: 3, y: 3 } } },
  { name: 'Modelo.ifc', kind: 'linked-model' },
]
const ifc = (label: string) => encodeText(generateProjectIfc({ name: label, language: 'de', levels: build(1, 2, 'de'), references: refs, catalog: [] }))

// The files the editor's browser holds (the real plan store), per project
async function deps(binding: FolderBinding, files: Record<string, string> = {}, linked: Record<string, string> = {}): Promise<FlowDeps> {
  ;(globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = createFakeIndexedDb()
  const planStore = await import('../../newProject/underlay/planStore.ts')
  for (const [name, content] of Object.entries(files)) await planStore.rememberPlan(PROJECT, new File([bytes(content)], name, { type: 'application/pdf' }))
  for (const [name, content] of Object.entries(linked)) await planStore.rememberLinked(PROJECT, new File([bytes(content)], name))
  const stores: BrowserStores = { recallPlan: planStore.recallPlan, recallLinked: planStore.recallLinked, askLinked: planStore.askLinked }
  return { binding, stores, plans: createPlanStoreAccess() }
}

// A source folder with three versions saved through the controller, and the package exported from it
async function source() {
  const a = world('a1', 'a')
  assert.equal((await a.binding.choose(PROJECT)).ok, true)
  for (const label of ['uno', 'dos', 'tres']) {
    const saved = await a.binding.save(PROJECT, ifc(label))
    assert.equal(saved.ok, true, JSON.stringify(saved))
  }
  const sourceDeps = await deps(a.binding, { 'Grundriß Erdgeschoß.pdf': 'plan of the ground floor' }, { 'Modelo.ifc': 'linked model' })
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

test('C8 · C11 · exportar desde la carpeta vinculada: rechazado si no está vinculada o la cadena no verifica; el paquete de proyecto declara scope, recursos pendientes por colisión de nombre y lo que no incluye', async () => {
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
  // The plan that has a stored file is included; the two with the SAME name are not attributed to any floor; the attachment has no store; the stored linked model is included
  assert.equal(by('Grundriß Erdgeschoß.pdf').status, 'included')
  assert.deepEqual([by('Grundriss.pdf', 'Erdgeschoss').reason, by('Grundriss.pdf', '1. Obergeschoss').reason], ['name-collision', 'name-collision'])
  assert.equal(project.manifest.historicalReferences, 'not-included')
})

test('C7 · restaurar los archivos del proyecto importado: lo seguro se escribe, la colisión queda pendiente con su causa, y repetir no cambia nada', async () => {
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
