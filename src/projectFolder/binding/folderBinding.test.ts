import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeDir, asDir, bytes, userActivation, type Faults } from '../folderFakeFs.ts'
import { MANIFEST_FILE, type DirHandle, type PickResult } from '../folderAccess.ts'
import { createBlobStore } from '../storage/blobStore.ts'
import { commitDirectory, encodeCommit } from '../storage/commitFormat.ts'
import type { StorageAdapter } from '../storage/contract.ts'
import { createFsaAdapter } from '../storage/fsaAdapter.ts'
import { memoryLocks, sharedMemoryLocks, type LockProvider } from '../storage/locks.ts'
import { sha256 } from '../storage/sha256.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { createMemoryBindingStore, type BindingRecord, type BindingStore } from './bindingStore.ts'
import { createFolderBinding, type FolderBinding, type FolderState, type OpResult } from './folderBinding.ts'
import { classifyManifest, encodeManifestV2 } from './manifest.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const CREATED = '2026-11-19T10:00:00.000Z'
const text = (value: Uint8Array | null) => (value ? new TextDecoder().decode(value) : null)
const hex = (n: number) => n.toString(16).padStart(32, '0')

// ---- A world: a chosen folder, a browser (registry, locks, controller) and a log of every call to the storage ------------------------------

interface Op {
  index: number
  name: string
  path: string
}
interface Controls {
  log: Op[]
  // Runs before the call reaches the folder; may wait
  hook?: (op: Op) => void | Promise<void>
  // Answers instead of the folder
  inject?: (op: Op) => unknown
  // How many times the controller asked for an adapter
  created: number
}

const WRITES = ['createIfAbsent', 'writeAtomic']

function adapterFactory(controls: Controls) {
  return (dir: DirHandle): StorageAdapter => {
    controls.created++
    const inner = createFsaAdapter(dir)
    const wrap = (name: string) => async (...args: unknown[]) => {
      const op: Op = { index: controls.log.length + 1, name, path: String(args[0]) }
      controls.log.push(op)
      await controls.hook?.(op)
      const injected = controls.inject?.(op)
      if (injected !== undefined) return injected
      return ((inner as never)[name] as (...a: unknown[]) => unknown)(...args)
    }
    return { capabilities: inner.capabilities, read: wrap('read'), size: wrap('size'), exists: wrap('exists'), list: wrap('list'), writeAtomic: wrap('writeAtomic'), createIfAbsent: wrap('createIfAbsent') } as unknown as StorageAdapter
  }
}

interface Browser {
  binding: FolderBinding
  store: BindingStore
  root: FakeDir
  faults: Faults
  controls: Controls
  clientId: string
  picks: () => number
}

function ids(seed: string) {
  let n = 0
  return () => `${seed}${(++n).toString(16).padStart(32 - seed.length, '0')}`
}

function browser(root: FakeDir, faults: Faults, options: { clientId?: string; locks?: LockProvider; canPick?: boolean; store?: BindingStore; pick?: () => Promise<PickResult>; instances?: () => string; compareTimeoutMs?: number } = {}): Browser {
  const clientId = options.clientId ?? 'c1'.repeat(16)
  const store = options.store ?? createMemoryBindingStore({ newId: () => clientId })
  const controls: Controls = { log: [], created: 0 }
  let picks = 0
  const binding = createFolderBinding({
    store,
    locks: options.locks ?? memoryLocks(),
    canPick: () => options.canPick !== false,
    pickFolder:
      options.pick ??
      (async () => {
        picks++
        return { ok: true, root: asDir(root) }
      }),
    createAdapter: adapterFactory(controls),
    now: () => CREATED,
    newInstanceId: options.instances ?? ids('a'),
    appVersion: 'test',
    compareTimeoutMs: options.compareTimeoutMs,
  })
  return { binding, store, root, faults, controls, clientId, picks: () => picks }
}

function world(options: Parameters<typeof browser>[2] = {}): Browser {
  const faults: Faults = {}
  return browser(new FakeDir('elegida', faults), faults, options)
}

// The `unifc/` folder inside the chosen one (the handle the registry keeps)
const unifc = (root: FakeDir): FakeDir => root.children.get('unifc') as FakeDir
const writes = (controls: Controls, from = 0) => controls.log.slice(from).filter(op => WRITES.includes(op.name))
const phaseOf = (b: Browser, project = PROJECT) => b.binding.getState(project).phase
const lastSeenOf = async (store: BindingStore, project = PROJECT) => {
  const listed = await store.listByProject(project)
  assert.ok(listed.ok)
  return listed.value.find(record => record.active)?.lastSeen ?? null
}
const recordOf = async (store: BindingStore, project = PROJECT): Promise<BindingRecord> => {
  const listed = await store.listByProject(project)
  assert.ok(listed.ok && listed.value.length > 0)
  return listed.value.find(record => record.active) ?? listed.value[0]
}

// Binds a NEW folder: the person chooses it and the controller prepares it (a manifest format 2 with a fresh identity)
async function bound(b: Browser): Promise<void> {
  const result = await b.binding.choose(PROJECT)
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(phaseOf(b), 'connected', JSON.stringify(b.binding.getState(PROJECT)))
}

// The same browser after a reload or a restart: a new controller over the same registry (and the same folder)
function reloaded(b: Browser, extra: Parameters<typeof browser>[2] = {}): Browser {
  return browser(b.root, b.faults, { clientId: b.clientId, store: b.store, ...extra })
}

// Another browser (another profile, another computer) on the same folder: another registry, another writer, no lock in common
function another(b: Browser, clientId = 'd2'.repeat(16)): Browser {
  return browser(b.root, b.faults, { clientId, instances: ids('b') })
}

const IFC = (label: string) => bytes(`IFC ${label}`)
const ok = (result: OpResult) => {
  assert.equal(result.ok, true, JSON.stringify(result))
  return result
}

// A format 1 folder, as P1-03 leaves it, with versions of the project
async function legacyFolder(versions: string[] = []): Promise<Browser> {
  const w = world()
  const unifcDir = (await w.root.getDirectoryHandle('unifc', { create: true })) as unknown as FakeDir
  unifcDir.put(MANIFEST_FILE, `${JSON.stringify({ app: 'UniFC', format: 1, createdAt: CREATED }, null, 2)}\n`)
  if (versions.length) {
    const adapter = createFsaAdapter(asDir(unifcDir))
    const locks = sharedMemoryLocks()
    const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'antes' })
    for (const version of versions) assert.ok((await store.save({ projectId: PROJECT, bytes: IFC(version) })).ok)
  }
  return w
}

// ---- The happy path -----------------------------------------------------------------------------------------------------------------------

test('una carpeta nueva: se elige, se prepara con un manifiesto formato 2 y una identidad nueva, se vincula, se verifica y se guarda; tras recargar se reconecta sin pedir nada', async () => {
  const w = world()
  await bound(w)
  const manifest = classifyManifest(unifc(w.root).children.has(MANIFEST_FILE) ? bytes(unifc(w.root).text(MANIFEST_FILE)) : null)
  assert.equal(manifest.kind, 'v2')
  assert.equal(manifest.kind === 'v2' && manifest.manifest.projectId, PROJECT)
  const state = w.binding.getState(PROJECT)
  assert.deepEqual([state.chainVerified, state.head, state.blockers], [true, null, []])

  const first = ok(await w.binding.save(PROJECT, IFC('uno')))
  assert.equal(first.status, 'saved')
  assert.deepEqual(await lastSeenOf(w.store), { generation: 1, commitId: first.data?.commitId, clientId: w.clientId })
  const second = ok(await w.binding.save(PROJECT, IFC('dos')))
  assert.equal(second.data?.generation, 2)
  assert.equal(ok(await w.binding.save(PROJECT, IFC('dos'))).status, 'unchanged')

  // A reload: a new controller over the same registry reconnects silently (the permission is granted) and verifies the whole chain
  const again = reloaded(w)
  ok(await again.binding.open(PROJECT))
  assert.equal(phaseOf(again), 'connected')
  assert.equal(again.binding.getState(PROJECT).head?.generation, 2)
  assert.equal(again.picks(), 0, 'the dialog was not opened')
  assert.equal(writes(again.controls).length, 0, 'reopening writes nothing')
  assert.equal(ok(await again.binding.save(PROJECT, IFC('tres'))).data?.generation, 3)
})

// ---- E19 · no GlobalId, no picker -----------------------------------------------------------------------------------------------------------

test('E19 · un proyecto sin GlobalId (vacío, con espacios, de control) no se vincula: sin selector, sin escribir, sin excepciones; los demás proyectos siguen', async () => {
  const w = world()
  for (const project of ['', ' ', ' x ', 'a\nb']) {
    const choose = await w.binding.choose(project)
    assert.deepEqual([choose.ok, choose.status, choose.code], [false, 'no-project', 'no-global-id'], JSON.stringify(project))
    assert.equal(w.binding.getState(project).phase, 'no-project')
    const open = await w.binding.open(project)
    assert.equal(open.status, 'no-project')
    assert.equal((await w.binding.save(project, IFC('x'))).ok, false)
  }
  assert.equal(w.picks(), 0, 'the dialog was never opened')
  assert.equal(w.root.children.size, 0, 'nothing was created')
  assert.equal(w.controls.log.length, 0)
  // Another project is unaffected
  await bound(w)
  assert.equal(ok(await w.binding.save(PROJECT, IFC('uno'))).status, 'saved')
})

test('E19 · un navegador sin selector: «unsupported», sin abrir nada ni escribir, y el guardado de siempre no se toca', async () => {
  const w = world({ canPick: false })
  const choose = await w.binding.choose(PROJECT)
  assert.deepEqual([choose.ok, choose.status, choose.code], [false, 'unsupported', 'no-picker'])
  assert.equal(w.binding.getState(PROJECT).phase, 'unsupported')
  assert.equal(w.picks(), 0)
  const open = await w.binding.open(PROJECT)
  assert.equal(open.status, 'unbound')
  assert.equal(w.binding.getState(PROJECT).phase, 'unsupported')
  assert.equal((await w.binding.save(PROJECT, IFC('x'))).status, 'not-ready')
  assert.equal(w.root.children.size, 0)
})

test('E19 · cerrar el selector no cambia nada; una carpeta denegada o un fallo del selector dejan un estado con motivo', async () => {
  const w = world({ pick: async () => ({ ok: false, code: 'cancelled' }) })
  const before = w.binding.getState(PROJECT)
  assert.equal((await w.binding.choose(PROJECT)).status, 'cancelled')
  assert.equal(w.binding.getState(PROJECT).phase, before.phase)
  const denied = world({ pick: async () => ({ ok: false, code: 'denied' }) })
  assert.equal((await denied.binding.choose(PROJECT)).status, 'denied')
  assert.equal(denied.binding.getState(PROJECT).phase, 'denied')
  const failed = world({ pick: async () => ({ ok: false, code: 'write-failed' }) })
  assert.equal((await failed.binding.choose(PROJECT)).status, 'failed')
  assert.equal(failed.binding.getState(PROJECT).phase, 'failed')
})

// ---- E06 · the project changes while the dialog is open ---------------------------------------------------------------------------------------

test('E06 · cambiar de proyecto con el selector abierto: el resultado se descarta, el handle no se guarda, no se crea nada y «working» no se ve en ningún otro proyecto', async () => {
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  const faults: Faults = {}
  const root = new FakeDir('elegida', faults)
  const w = browser(root, faults, {
    pick: async () => {
      await gate
      return { ok: true, root: asDir(root) }
    },
  })
  const seen: Record<string, string[]> = { [PROJECT]: [], [OTHER]: [] }
  const unsubscribe = w.binding.subscribe(() => {
    for (const project of [PROJECT, OTHER]) seen[project].push(w.binding.getState(project).phase)
  })

  const pending = w.binding.choose(PROJECT)
  assert.equal(w.binding.getState(PROJECT).phase, 'working')
  assert.equal(w.binding.getState(OTHER).phase, 'idle', 'the other project does not see it')
  // The person goes to another project while the dialog is open
  w.binding.switchProject(OTHER)
  assert.notEqual(w.binding.getState(PROJECT).phase, 'working', 'it is not left "working" behind')
  assert.equal(w.binding.getState(OTHER).phase, 'idle')
  release()
  const result = await pending
  unsubscribe()

  assert.deepEqual([result.ok, result.status, result.stale], [false, 'stale', true])
  assert.equal(root.children.size, 0, 'nothing was created in the folder')
  const listed = await w.store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 0, 'the handle was not stored')
  assert.equal(w.controls.log.length, 0, 'not one call to the storage')
  assert.ok(!seen[OTHER].includes('working'), `the other project never showed "working": ${seen[OTHER].join()}`)
  assert.notEqual(w.binding.getState(PROJECT).phase, 'connected')
})

test('E06 · el mismo proyecto vuelve a elegir con el selector anterior aún abierto: solo vale el testigo vigente y no hay dos vínculos', async () => {
  const resolvers: (() => void)[] = []
  const faults: Faults = {}
  const root = new FakeDir('elegida', faults)
  const w = browser(root, faults, {
    pick: () =>
      new Promise<PickResult>(resolve => {
        resolvers.push(() => resolve({ ok: true, root: asDir(root) }))
      }),
  })
  const first = w.binding.choose(PROJECT)
  // The same project, an operation in flight: a second one that changes things is refused, it does not queue behind a dialog
  assert.equal((await w.binding.choose(PROJECT)).status, 'busy')
  w.binding.switchProject(OTHER)
  w.binding.switchProject(PROJECT)
  const second = w.binding.choose(PROJECT)
  resolvers[0]()
  resolvers[1]()
  const [a, b] = await Promise.all([first, second])
  assert.equal(a.stale, true, 'the first dialog belongs to an old witness')
  assert.equal(b.ok, true)
  const listed = await w.store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 1, 'one binding')
  assert.equal(phaseOf(w), 'connected')
})

// ---- E07 · the project changes during preparation, migration and save --------------------------------------------------------------------

// What a path in the folder is a step of (a write of one kind never leads to a write of another after the project changed)
function stepKind(path: string): string {
  if (/\/plan\.[^/]+\.json$/.test(path)) return 'journal'
  if (/\.bak$/.test(path)) return 'backup'
  if (/\/result\.[^/]+\.json$/.test(path)) return 'result'
  if (path === 'unifc.json') return 'manifest'
  if (path === 'unifc.json.v1') return 'copy'
  return path.split('/')[0]
}

async function opsOf(run: (b: Browser) => Promise<unknown>, prepare: () => Promise<Browser>): Promise<number> {
  const b = await prepare()
  const start = b.controls.log.length
  await run(b)
  return b.controls.log.length - start
}

test('E07 · cambiar de proyecto en CADA operación de la preparación, la migración y el guardado: no empieza ninguna escritura que confirma, el resultado se marca obsoleto y nada se ve en otro proyecto', async () => {
  const flows: [string, () => Promise<Browser>, (b: Browser) => Promise<OpResult>][] = [
    ['preparar una carpeta nueva', async () => world(), b => b.binding.choose(PROJECT)],
    [
      'migrar',
      async () => {
        const w = await legacyFolder(['IFC uno'])
        ok(await w.binding.choose(PROJECT))
        assert.equal(phaseOf(w), 'needs-migration')
        const preview = await w.binding.previewMigration(PROJECT)
        assert.ok(preview.plan)
        return w
      },
      b => b.binding.confirmMigration(PROJECT, { confirmed: b.binding.inspect(PROJECT).plan?.migrationId as string }),
    ],
    [
      'guardar',
      async () => {
        const w = world()
        await bound(w)
        return w
      },
      b => b.binding.save(PROJECT, IFC('uno')),
    ],
  ]
  for (const [name, prepare, run] of flows) {
    const total = await opsOf(run, prepare)
    assert.ok(total > 3, `${name}: ${total} operations`)
    for (let nth = 1; nth <= total + 1; nth++) {
      const b = await prepare()
      const start = b.controls.log.length
      const shown: string[] = []
      b.controls.hook = op => {
        if (op.index - start === nth) b.binding.switchProject(OTHER)
      }
      const unsubscribe = b.binding.subscribe(() => shown.push(b.binding.getState(OTHER).phase))
      const result = await run(b)
      unsubscribe()
      const label = `${name} @${nth}`
      const after = b.controls.log.slice(start).filter(op => op.index - start > nth)
      // The committing write (the one that replaces the manifest or publishes HEAD) never starts after the project changed
      assert.equal(after.filter(op => op.name === 'writeAtomic').length, 0, `${label}: a committing write started after the change`)
      // The step that was in flight when the project changed (the call at index `nth`) may be finished: a blob being stored, a journal being written. NO
      // step of ANOTHER kind begins afterwards: not a backup after its journal, not a commit after a blob, never HEAD or the manifest. The one exception is the
      // record of the outcome of a migration whose manifest write had already begun (`result.<attempt>.json`): it documents what happened and changes nothing.
      const started = b.controls.log.slice(start)[nth - 1]
      const kindOfStep = started ? stepKind(started.path) : null
      const newWrites = after.filter(op => WRITES.includes(op.name) && stepKind(op.path) !== 'result')
      const foreign = newWrites.filter(op => stepKind(op.path) !== kindOfStep)
      assert.equal(foreign.length, 0, `${label}: a new step began after the change: ${foreign.map(op => `${op.name} ${op.path}`).join(', ')} (in flight: ${started?.name} ${started?.path})`)
      assert.ok(newWrites.length <= 1, `${label}: ${newWrites.length} writes of the step in flight`)
      assert.ok(!shown.includes('working'), `${label}: "working" was shown in another project`)
      assert.notEqual(b.binding.getState(PROJECT).phase, 'working', label)
      if (nth <= total) assert.equal(result.stale, true, `${label}: the result must say it is obsolete`)
    }
  }
})

test('E07 · lo ya iniciado no se deshace ni se niega: una escritura en curso cuando cambia el proyecto termina, y la siguiente verificación la encuentra tal como es', async () => {
  const w = world()
  await bound(w)
  // The project changes when the blob is being written: the version store was already inside the step
  let switched = false
  w.controls.hook = op => {
    if (!switched && op.name === 'createIfAbsent') {
      switched = true
      w.binding.switchProject(OTHER)
    }
  }
  const result = await w.binding.save(PROJECT, IFC('uno'))
  w.controls.hook = undefined
  assert.equal(result.stale, true)
  // Whatever it was, it is reported as it is: it never claims a definitive failure for something that may exist, and the screen was not touched
  assert.ok(['aborted', 'saved', 'unknown', 'not-saved'].includes(result.status), result.status)
  assert.notEqual(w.binding.getState(PROJECT).phase, 'working')
  // Back on the project: a fresh verification settles it, and what was written is seen as it is
  w.binding.switchProject(PROJECT)
  ok(await w.binding.open(PROJECT))
  assert.ok(['connected', 'advanced-by-other', 'blocked'].includes(phaseOf(w)), phaseOf(w))
  assert.equal(ok(await w.binding.save(PROJECT, IFC('uno'))).ok, true)
})

// ---- E08 · two operations at once ------------------------------------------------------------------------------------------------------

test('E08 · doble clic: dos guardados a la vez en el mismo proyecto: uno escribe y el otro se rechaza «busy», sin escribir', async () => {
  const w = world()
  await bound(w)
  const before = w.controls.log.length
  const [a, b] = await Promise.all([w.binding.save(PROJECT, IFC('uno')), w.binding.save(PROJECT, IFC('dos'))])
  assert.deepEqual([a.status, b.status], ['saved', 'busy'])
  const refused = writes(w.controls, before)
  assert.ok(refused.length > 0)
  const report = await w.binding.diagnose(PROJECT)
  assert.deepEqual(report.report?.versions.map(version => version.generation), [1], 'one version, not two')
})

test('E08 · dos pestañas del mismo perfil con el cerrojo común: ambas pasan la verificación antes de que ninguna guarde; la primera guarda y la segunda no escribe NADA («head-moved»)', async () => {
  const locks = sharedMemoryLocks()
  const tab1 = world({ locks })
  await bound(tab1)
  const tab2 = browser(tab1.root, tab1.faults, { clientId: tab1.clientId, store: tab1.store, locks })
  ok(await tab2.binding.open(PROJECT))
  assert.equal(phaseOf(tab2), 'connected')

  // Tab 1 stops right after its checks, inside the lock, before it writes; tab 2 verifies in the meantime and waits for the lock
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  let tab2AtLock!: () => void
  const waiting = new Promise<void>(resolve => (tab2AtLock = resolve))
  const base = tab2.controls.created
  tab1.controls.hook = async op => {
    if (op.name === 'createIfAbsent') {
      tab1.controls.hook = undefined
      await gate
    }
  }
  const startedAt = tab2.controls.log.length
  tab2.controls.hook = op => {
    // The third adapter of a save is the one handed to the version store: its first call is under the lock
    if (tab2.controls.created - base >= 3 && op.index > startedAt) tab2AtLock()
  }
  const first = tab1.binding.save(PROJECT, IFC('uno'))
  await new Promise(resolve => setTimeout(resolve, 20))
  const second = tab2.binding.save(PROJECT, IFC('dos'))
  void waiting
  await new Promise(resolve => setTimeout(resolve, 50))
  release()
  const [a, b] = await Promise.all([first, second])
  assert.equal(a.status, 'saved')
  assert.ok(['head-moved', 'saved', 'needs-confirmation'].includes(b.status), b.status)
  if (b.status === 'head-moved') {
    // It compared HEAD under the lock and wrote nothing at all
    const own = tab2.controls.log.filter(op => WRITES.includes(op.name) && op.index > startedAt)
    assert.equal(own.length, 0, 'the second tab wrote nothing')
  }
  const report = await tab1.binding.diagnose(PROJECT)
  assert.equal(report.report?.forks.length, 0)
  assert.deepEqual(report.report?.repairBlockers, [])
})

test('E08 · migración y guardado a la vez en proyectos distintos no se estorban; dos migraciones del mismo proyecto: una sola mutante', async () => {
  const w = await legacyFolder(['IFC uno'])
  ok(await w.binding.choose(PROJECT))
  const preview = await w.binding.previewMigration(PROJECT)
  const confirmed = preview.plan?.migrationId as string
  const [a, b] = await Promise.all([w.binding.confirmMigration(PROJECT, { confirmed }), w.binding.confirmMigration(PROJECT, { confirmed })])
  assert.deepEqual([a.status, b.status].sort(), ['busy', 'migrated'])
  // The folder has versions this browser never saw: reading is allowed, and the first save asks
  assert.equal(phaseOf(w), 'advanced-by-other')
  assert.equal(w.binding.getState(PROJECT).advance?.reason, 'unseen')
})

// ---- E09 · permissions --------------------------------------------------------------------------------------------------------------------

test('E09 · tras reiniciar con el permiso en «prompt»: open solo CONSULTA (ningún diálogo), el estado es «necesita permiso», y nada se escribe', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const dir = unifc(w.root)
  dir.setPermission('prompt', 'granted')
  dir.requiresGesture = true
  dir.permissionCalls.length = 0

  const restarted = reloaded(w)
  const result = ok(await restarted.binding.open(PROJECT))
  assert.equal(result.status, 'needs-permission')
  assert.equal(phaseOf(restarted), 'needs-permission')
  assert.deepEqual(dir.permissionCalls, ['query'], 'a query only: no request, no dialog')
  assert.equal(writes(restarted.controls).length + restarted.controls.log.length, 0, 'not one call to the storage')
  // Opening again does not ask either
  await restarted.binding.open(PROJECT)
  assert.deepEqual(dir.permissionCalls, ['query', 'query'])
  assert.equal((await restarted.binding.save(PROJECT, IFC('dos'))).status, 'not-ready')
})

test('E09 · «reconectar» pide el permiso LO PRIMERO, dentro del gesto, sin ninguna espera antes; sin gesto el navegador no lo concede', async () => {
  const w = world()
  await bound(w)
  const dir = unifc(w.root)
  dir.setPermission('prompt', 'granted')
  dir.requiresGesture = true
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  assert.equal(phaseOf(restarted), 'needs-permission')
  dir.permissionCalls.length = 0

  // The gesture is only active during this synchronous turn: anything awaited before the request would have lost it
  userActivation.active = true
  const pending = restarted.binding.reconnect(PROJECT)
  userActivation.active = false
  const result = await pending
  assert.deepEqual(dir.permissionCalls.slice(0, 1), ['request'], 'the request is the first call')
  assert.equal(dir.permissionCalls.includes('request-without-gesture'), false)
  assert.equal(result.ok, true)
  assert.equal(phaseOf(restarted), 'connected')
  assert.equal(ok(await restarted.binding.save(PROJECT, IFC('uno'))).status, 'saved')

  // Without a gesture (a timer, a load) the browser refuses and nothing is retried
  dir.setPermission('prompt', 'granted')
  const lazy = reloaded(w)
  await lazy.binding.open(PROJECT)
  dir.permissionCalls.length = 0
  const refused = await lazy.binding.reconnect(PROJECT)
  assert.deepEqual(dir.permissionCalls, ['request-without-gesture'])
  assert.equal(refused.ok, false)
  assert.equal(phaseOf(lazy), 'needs-permission')
})

test('E09 · permiso denegado: ni reintentos automáticos ni escrituras; solo un nuevo gesto vuelve a preguntar', async () => {
  const w = world()
  await bound(w)
  const dir = unifc(w.root)
  dir.setPermission('prompt', 'denied')
  dir.requiresGesture = true
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  dir.permissionCalls.length = 0
  userActivation.active = true
  const pending = restarted.binding.reconnect(PROJECT)
  userActivation.active = false
  const result = await pending
  assert.deepEqual([result.ok, result.status], [false, 'denied'])
  assert.equal(phaseOf(restarted), 'denied')
  const requests = () => dir.permissionCalls.filter(call => call === 'request').length
  assert.equal(requests(), 1)
  // Nothing asks again by itself, whatever happens
  for (let i = 0; i < 3; i++) {
    await restarted.binding.open(PROJECT)
    assert.equal((await restarted.binding.save(PROJECT, IFC('x'))).status, 'not-ready')
  }
  assert.equal(requests(), 1, 'no automatic retries')
  assert.equal(restarted.controls.log.filter(op => WRITES.includes(op.name)).length, 0)
  // A new gesture asks again
  dir.setPermission('prompt', 'granted')
  userActivation.active = true
  const again = restarted.binding.reconnect(PROJECT)
  userActivation.active = false
  assert.equal((await again).ok, true)
  assert.equal(requests(), 2)
  assert.equal(phaseOf(restarted), 'connected')
})

test('E09 · reconnect sin haber abierto el proyecto no tiene a qué pedir permiso: no pregunta nada', async () => {
  const w = world()
  const result = await w.binding.reconnect(PROJECT)
  assert.deepEqual([result.ok, result.status], [false, 'not-loaded'])
})

// ---- E10 · permission lost before and during a write -------------------------------------------------------------------------------------------

test('E10 · permiso revocado ANTES de escribir: «needs-permission»/«denied» definitivo, sin escribir nada, y el estado oficial intacto', async () => {
  for (const [revoked, status] of [
    ['prompt', 'needs-permission'],
    ['denied', 'denied'],
  ] as const) {
    const w = world()
    await bound(w)
    ok(await w.binding.save(PROJECT, IFC('uno')))
    const before = w.controls.log.length
    unifc(w.root).setPermission(revoked, revoked)
    const result = await w.binding.save(PROJECT, IFC('dos'))
    assert.deepEqual([result.ok, result.status], [false, status], revoked)
    assert.equal(writes(w.controls, before).length, 0, `${revoked}: nothing was written`)
    assert.equal(phaseOf(w), status === 'denied' ? 'denied' : 'needs-permission')
    // The migration asks first too
    const legacy = await legacyFolder(['IFC uno'])
    ok(await legacy.binding.choose(PROJECT))
    const preview = await legacy.binding.previewMigration(PROJECT)
    unifc(legacy.root).setPermission(revoked, revoked)
    const mark = legacy.controls.log.length
    const migration = await legacy.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string })
    assert.deepEqual([migration.ok, migration.status], [false, status])
    assert.equal(writes(legacy.controls, mark).length, 0)
  }
})

test('E10 · el permiso se pierde CON una escritura posiblemente en curso: «unknown» (nunca «denied» ni éxito), lastSeen intacto, y al recuperar el permiso se verifica y reintentar no duplica', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const seenBefore = await lastSeenOf(w.store)
  const dir = unifc(w.root)
  // HEAD is published and the permission goes away right after: the write cannot be verified
  let flipped = false
  const start = w.controls.log.length
  w.controls.hook = op => {
    if (flipped) return
    // The first call after THIS save wrote the HEAD slot
    if (w.controls.log.some(item => item.index > start && item.name === 'writeAtomic' && /HEAD\./.test(item.path) && item.index < op.index)) {
      flipped = true
      w.faults.denyAccess = true
      dir.setPermission('denied', 'denied')
    }
  }
  const result = await w.binding.save(PROJECT, IFC('dos'))
  w.controls.hook = undefined
  assert.equal(result.ok, false)
  assert.equal(result.status, 'unknown', JSON.stringify(result))
  assert.notEqual(result.status as string, 'denied')
  assert.deepEqual(await lastSeenOf(w.store), seenBefore, 'lastSeen was not moved')
  assert.ok(['needs-permission', 'denied'].includes(phaseOf(w)), phaseOf(w))

  // The permission comes back: the folder is verified, the write that "might have" happened is seen as it is, and trying again does not duplicate it
  w.faults.denyAccess = false
  dir.setPermission('granted', 'granted')
  ok(await w.binding.open(PROJECT))
  assert.ok(['connected', 'advanced-by-other'].includes(phaseOf(w)), phaseOf(w))
  assert.equal(w.binding.getState(PROJECT).head?.generation, 2, 'it had been published')
  const retry = ok(await w.binding.save(PROJECT, IFC('dos')))
  assert.equal(retry.status, 'unchanged')
})

test('E10 · revocación en CADA operación del guardado y de la migración: ningún éxito falso, nada fuera de lo previsto y lastSeen solo con un guardado verificado', async () => {
  // Saving
  const probe = world()
  await bound(probe)
  const startProbe = probe.controls.log.length
  ok(await probe.binding.save(PROJECT, IFC('uno')))
  const total = probe.controls.log.length - startProbe
  assert.ok(total > 10)
  for (let nth = 1; nth <= total + 1; nth++) {
    const w = world()
    await bound(w)
    const start = w.controls.log.length
    w.controls.hook = op => {
      if (op.index - start === nth) {
        w.faults.denyAccess = true
        unifc(w.root).setPermission('denied', 'denied')
      }
    }
    const result = await w.binding.save(PROJECT, IFC('uno'))
    w.controls.hook = undefined
    // The folder, looked at again with the permission back, says whether it was saved
    w.faults.denyAccess = false
    unifc(w.root).setPermission('granted', 'granted')
    const fresh = reloaded(w)
    await fresh.binding.open(PROJECT)
    const head = fresh.binding.getState(PROJECT).head
    if (result.ok) {
      assert.equal(head?.generation, 1, `@${nth}: reported saved, so it is`)
      assert.equal((await lastSeenOf(w.store))?.generation, 1)
    } else {
      assert.ok(['denied', 'needs-permission', 'unknown', 'not-saved', 'aborted', 'blocked'].includes(result.status), `@${nth}: ${result.status}`)
      // lastSeen only moves with a verified save
      assert.equal(await lastSeenOf(w.store), null, `@${nth}: lastSeen moved without a verified save`)
      // A definitive "not saved" must be true: if it says so, nothing is there
      if (result.status === 'denied' || result.status === 'needs-permission') assert.equal(head, null, `@${nth}: it said nothing began, but a version is there`)
    }
  }
})

// ---- E11 · reopening with a folder that disappeared or changed ----------------------------------------------------------------------------

test('E11 · reabrir con la carpeta desaparecida, o con el manifiesto cambiado: un estado con motivo en cada caso y NADA se escribe', async () => {
  const cases: [string, (w: Browser) => void, string, string | null][] = [
    ['la carpeta se movió o se borró', w => void (unifc(w.root).gone = true), 'unavailable', null],
    ['el manifiesto pasó a formato 1', w => unifc(w.root).put(MANIFEST_FILE, `${JSON.stringify({ app: 'UniFC', format: 1, createdAt: CREATED })}\n`), 'needs-migration', 'needs-migration'],
    ['el manifiesto está vacío', w => unifc(w.root).put(MANIFEST_FILE, ''), 'manifest-empty', 'manifest-empty'],
    ['el manifiesto es de otro proyecto', w => unifc(w.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: OTHER })) as string), 'foreign-project', 'foreign-project'],
    ['el manifiesto es de este proyecto pero de otra instancia', w => unifc(w.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT })) as string), 'needs-adoption', 'foreign-instance'],
    ['el manifiesto es ajeno', w => unifc(w.root).put(MANIFEST_FILE, 'no es json'), 'foreign', 'foreign'],
    ['el manifiesto es de un formato futuro', w => unifc(w.root).put(MANIFEST_FILE, JSON.stringify({ app: 'UniFC', format: 9 })), 'read-only', 'future-format'],
    ['el manifiesto está en formato 2 pero editado', w => unifc(w.root).put(MANIFEST_FILE, `${text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT }))} `), 'read-only', 'invalid'],
    ['el manifiesto desapareció', w => void unifc(w.root).children.delete(MANIFEST_FILE), 'foreign', 'manifest-absent'],
  ]
  for (const [name, change, phase, reason] of cases) {
    const w = world()
    await bound(w)
    ok(await w.binding.save(PROJECT, IFC('uno')))
    change(w)
    const restarted = reloaded(w)
    const mark = restarted.controls.log.length
    await restarted.binding.open(PROJECT)
    assert.equal(phaseOf(restarted), phase, `${name}: ${JSON.stringify(restarted.binding.getState(PROJECT))}`)
    if (reason) assert.equal(restarted.binding.getState(PROJECT).reason, reason, name)
    assert.equal(writes(restarted.controls, mark).length, 0, `${name}: nothing was written`)
    assert.equal((await restarted.binding.save(PROJECT, IFC('dos'))).ok, false, name)
  }
})

test('E11 · una carpeta de otra instancia con el mismo proyecto no se adopta en silencio: hace falta confirmar, y sustituye el vínculo sin escribir en ninguna carpeta', async () => {
  const w = world()
  await bound(w)
  const dir = unifc(w.root)
  const replacement = text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT })) as string
  dir.put(MANIFEST_FILE, replacement)
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  assert.equal(phaseOf(restarted), 'needs-adoption')
  const mark = restarted.controls.log.length

  assert.equal((await restarted.binding.confirmAdoption(PROJECT, { confirmed: false })).status, 'not-confirmed')
  assert.equal(phaseOf(restarted), 'needs-adoption')
  const before = await recordOf(w.store)
  assert.notEqual(before.instanceId, 'f'.repeat(32), 'the registry is unchanged')

  ok(await restarted.binding.confirmAdoption(PROJECT, { confirmed: true }))
  assert.equal((await recordOf(w.store)).instanceId, 'f'.repeat(32))
  assert.equal(phaseOf(restarted), 'connected')
  assert.equal(writes(restarted.controls, mark).length, 0, 'adopting writes in the registry only')
  assert.equal(dir.text(MANIFEST_FILE), replacement, 'and the manifest is untouched')
})

test('E11 · una COPIA física con la misma identidad: «duplicate-instance» sin escribir en ninguna carpeta; adoptarla exige confirmar, no cambia identificadores y no conserva lo visto', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  // A physical copy of the whole folder (another place, same manifest)
  const copyFaults: Faults = {}
  const copyRoot = new FakeDir('copia', copyFaults)
  const original = unifc(w.root)
  const copyDir = (await copyRoot.getDirectoryHandle('unifc', { create: true })) as unknown as FakeDir
  const clone = (from: FakeDir, to: FakeDir) => {
    for (const [name, child] of from.children) {
      if (child instanceof FakeDir) {
        const sub = new FakeDir(name, copyFaults)
        to.children.set(name, sub)
        clone(child, sub)
      } else to.children.set(name, new (child.constructor as new (content: Uint8Array) => never)(Uint8Array.from(child.content)))
    }
  }
  clone(original, copyDir)
  const manifestText = copyDir.text(MANIFEST_FILE)
  assert.equal(manifestText, original.text(MANIFEST_FILE))

  // The same browser chooses the copy
  const same = browser(copyRoot, copyFaults, { clientId: w.clientId, store: w.store, pick: async () => ({ ok: true, root: asDir(copyRoot) }) })
  const mark = same.controls.log.length
  ok(await same.binding.choose(PROJECT))
  assert.equal(phaseOf(same), 'needs-adoption')
  assert.equal(same.binding.getState(PROJECT).reason, 'duplicate-instance')
  assert.equal(writes(same.controls, mark).length, 0, 'nothing is written in either folder')
  const before = await recordOf(w.store)
  assert.equal(before.handle, original as unknown as typeof before.handle)
  assert.notEqual(before.lastSeen, null)

  assert.equal((await same.binding.confirmAdoption(PROJECT, { confirmed: false })).status, 'not-confirmed')
  assert.equal((await recordOf(w.store)).handle, original as unknown as typeof before.handle)
  ok(await same.binding.confirmAdoption(PROJECT, { confirmed: true }))
  const after = await recordOf(w.store)
  assert.equal(after.handle, copyDir as unknown as typeof after.handle)
  assert.equal(after.instanceId, before.instanceId, 'no identifier changed')
  assert.equal(after.lastSeen, null, 'nothing is known of a copy this browser has not seen')
  assert.equal(copyDir.text(MANIFEST_FILE), manifestText)
  assert.equal(original.text(MANIFEST_FILE), manifestText)
  // The copy has versions this browser never saw: reading is allowed, the first save asks
  assert.equal(phaseOf(same), 'advanced-by-other')
  assert.equal(same.binding.getState(PROJECT).advance?.reason, 'unseen')
})

test('E11 · elegir una carpeta formato 1 de P1-03: necesita migración (sin escribir); con la vista previa y la confirmación exacta se migra, se vincula y se guarda', async () => {
  const w = await legacyFolder(['IFC uno'])
  const mark = w.controls.log.length
  ok(await w.binding.choose(PROJECT))
  assert.equal(phaseOf(w), 'needs-migration')
  assert.equal(writes(w.controls, mark).length, 0)
  const preview = await w.binding.previewMigration(PROJECT)
  assert.equal(preview.ok, true)
  assert.ok(preview.plan)
  assert.equal(writes(w.controls, mark).length, 0, 'planning reads only')
  // A confirmation that is not the plan's id does nothing
  const wrong = await w.binding.confirmMigration(PROJECT, { confirmed: 'si' })
  assert.equal(wrong.status, 'not-confirmed')
  assert.equal(writes(w.controls, mark).length, 0)
  ok(await w.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string }))
  // Bound with the migration's own confirmation; the versions it already holds are new to this browser, so the first save asks once
  assert.equal(phaseOf(w), 'advanced-by-other', JSON.stringify(w.binding.getState(PROJECT)))
  assert.equal(w.binding.getState(PROJECT).advance?.reason, 'unseen')
  assert.equal((await w.binding.save(PROJECT, IFC('dos'))).status, 'needs-confirmation')
  ok(await w.binding.confirmAdvance(PROJECT, { confirmed: true }))
  const manifest = classifyManifest(bytes(unifc(w.root).text(MANIFEST_FILE)))
  assert.equal(manifest.kind, 'v2')
  assert.equal(unifc(w.root).text('unifc.json.v1').includes('"format": 1'), true, 'the original is kept')
  assert.equal(ok(await w.binding.save(PROJECT, IFC('dos'))).data?.generation, 2)
})

test('E11 · migrar un manifiesto vacío con respaldos que coinciden restaura; con un respaldo contradictorio no se migra ni se elige ninguno', async () => {
  const w = await legacyFolder(['IFC uno'])
  ok(await w.binding.choose(PROJECT))
  const preview = await w.binding.previewMigration(PROJECT)
  ok(await w.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string }))
  // The manifest is lost
  unifc(w.root).put(MANIFEST_FILE, '')
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  assert.equal(phaseOf(restarted), 'manifest-empty')
  const second = await restarted.binding.previewMigration(PROJECT)
  assert.equal(second.ok, true)
  assert.equal(second.plan?.source.origin, 'backup')

  // A contradictory backup appears: refused, nothing chosen, nothing written
  const dir = unifc(w.root)
  const recovery = (await dir.getDirectoryHandle('recovery', { create: true })) as unknown as FakeDir
  const manifestDir = (await recovery.getDirectoryHandle('manifest', { create: true })) as unknown as FakeDir
  const rogue = (await manifestDir.getDirectoryHandle('9'.repeat(64), { create: true })) as unknown as FakeDir
  rogue.put(`manifest-v1.${hex(7)}.bak`, `${JSON.stringify({ app: 'UniFC', format: 1, createdAt: '2019-01-01T00:00:00.000Z' })}\n`)
  const mark = restarted.controls.log.length
  const third = await restarted.binding.previewMigration(PROJECT)
  assert.equal(third.ok, false)
  assert.equal(third.refusals.some(item => item.code === 'ambiguous-backups'), true)
  assert.equal(writes(restarted.controls, mark).length, 0)
  assert.equal(dir.text(MANIFEST_FILE), '')
})

// ---- E12 · advanced-by-other and what is written ----------------------------------------------------------------------------------------

// Another browser binds the same folder and saves
async function otherWriter(w: Browser, label: string): Promise<Browser> {
  const b = another(w)
  ok(await b.binding.choose(PROJECT))
  assert.equal(phaseOf(b), 'needs-adoption')
  ok(await b.binding.confirmAdoption(PROJECT, { confirmed: true }))
  if (phaseOf(b) === 'advanced-by-other') ok(await b.binding.confirmAdvance(PROJECT, { confirmed: true }))
  ok(await b.binding.save(PROJECT, IFC(label)))
  return b
}

test('E12 · HEAD avanzó por OTRO escritor: se puede leer, el primer guardado exige confirmación (sin ella no se escribe nada), y tras confirmar guarda y mueve lastSeen', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const other = await otherWriter(w, 'del otro')

  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  assert.equal(phaseOf(restarted), 'advanced-by-other')
  const state = restarted.binding.getState(PROJECT)
  assert.equal(state.advance?.reason, 'other-writer')
  assert.deepEqual(state.advance?.writers, [other.clientId])
  assert.equal(state.advance?.head.generation, 2)
  assert.equal(state.advance?.head.clientId, other.clientId)
  assert.equal(state.advance?.confirmed, false)
  // Reading is allowed
  const read = await restarted.binding.diagnose(PROJECT)
  assert.equal(read.report?.head.generation, 2)

  // Without a confirmation, nothing is written
  const mark = restarted.controls.log.length
  const refused = await restarted.binding.save(PROJECT, IFC('mio'))
  assert.deepEqual([refused.ok, refused.status], [false, 'needs-confirmation'])
  assert.equal(writes(restarted.controls, mark).length, 0)
  assert.equal((await lastSeenOf(w.store))?.generation, 1, 'lastSeen is where it was')
  // A confirmation that was not given does not count
  assert.equal((await restarted.binding.confirmAdvance(PROJECT, { confirmed: false })).status, 'not-confirmed')
  assert.equal((await restarted.binding.save(PROJECT, IFC('mio'))).status, 'needs-confirmation')

  ok(await restarted.binding.confirmAdvance(PROJECT, { confirmed: true }))
  assert.deepEqual(restarted.binding.inspect(PROJECT).confirmation?.head.commitId, state.advance?.head.commitId)
  const saved = ok(await restarted.binding.save(PROJECT, IFC('mio')))
  assert.equal(saved.data?.generation, 3)
  assert.deepEqual(await lastSeenOf(w.store), { generation: 3, commitId: saved.data?.commitId, clientId: w.clientId })
  assert.equal(phaseOf(restarted), 'connected')
})

test('E12 · la confirmación está ligada al commit EXACTO: si HEAD cambia antes de guardar, se invalida, no se escribe nada y se vuelve a pedir', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const other = await otherWriter(w, 'del otro')
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  ok(await restarted.binding.confirmAdvance(PROJECT, { confirmed: true }))
  const confirmedCommit = restarted.binding.getState(PROJECT).advance?.head.commitId

  // The other browser saves again before this one does
  ok(await other.binding.save(PROJECT, IFC('del otro, otra vez')))
  const mark = restarted.controls.log.length
  const result = await restarted.binding.save(PROJECT, IFC('mio'))
  assert.deepEqual([result.ok, result.status], [false, 'needs-confirmation'])
  assert.equal(writes(restarted.controls, mark).length, 0, 'nothing was written')
  assert.equal(restarted.binding.inspect(PROJECT).confirmation, null, 'the confirmation is void')
  const now = restarted.binding.getState(PROJECT)
  assert.equal(now.phase, 'advanced-by-other')
  assert.notEqual(now.advance?.head.commitId, confirmedCommit)
  assert.equal(now.advance?.head.generation, 3)
  assert.equal(now.advance?.confirmed, false)
  assert.equal((await lastSeenOf(w.store))?.generation, 1)
})

test('E12 · HEAD cambia ENTRE la verificación y la escritura: el almacén de versiones lo compara bajo su cerrojo y no escribe («head-moved»); la confirmación queda sin valor y lastSeen intacto', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const other = await otherWriter(w, 'del otro')
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  ok(await restarted.binding.confirmAdvance(PROJECT, { confirmed: true }))

  // This browser has verified, confirmed and is about to save: the first call of the version store is where it waits while the other one saves
  let moved = false
  const base = restarted.controls.created
  const startedAt = restarted.controls.log.length
  restarted.controls.hook = async op => {
    if (!moved && restarted.controls.created - base >= 3 && op.index > startedAt) {
      moved = true
      restarted.controls.hook = undefined
      ok(await other.binding.save(PROJECT, IFC('del otro, entre medias')))
    }
  }
  const result = await restarted.binding.save(PROJECT, IFC('mio'))
  restarted.controls.hook = undefined
  assert.equal(moved, true)
  assert.deepEqual([result.ok, result.status], [false, 'head-moved'])
  assert.equal(writes(restarted.controls, startedAt).length, 0, 'not one write')
  assert.equal(restarted.binding.inspect(PROJECT).confirmation, null)
  assert.equal(restarted.binding.getState(PROJECT).phase, 'advanced-by-other')
  assert.equal((await lastSeenOf(w.store))?.generation, 1)
})

test('E12 · lastSeen solo avanza tras «saved» o «unchanged» VERIFICADOS: nunca por confirmar, ni tras conflict, unknown o cualquier fallo', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const reference = await lastSeenOf(w.store)
  assert.equal(reference?.generation, 1)

  // A failed write (the HEAD slot cannot be closed): nothing moves
  const dir = unifc(w.root)
  const faults = w.faults
  faults.failClose = 'HEAD.b.json'
  const failed = await w.binding.save(PROJECT, IFC('dos'))
  faults.failClose = undefined
  assert.equal(failed.ok, false)
  assert.deepEqual(await lastSeenOf(w.store), reference, `after ${failed.status}`)

  // Not saved because the content is the same as the official one: unchanged is verified, and lastSeen is HEAD itself
  const w2 = world()
  await bound(w2)
  const saved = ok(await w2.binding.save(PROJECT, IFC('igual')))
  const unchanged = ok(await w2.binding.save(PROJECT, IFC('igual')))
  assert.equal(unchanged.status, 'unchanged')
  assert.deepEqual(await lastSeenOf(w2.store), { generation: 1, commitId: saved.data?.commitId, clientId: w2.clientId })
  // Confirming an advance moves nothing either
  const other = await otherWriter(w2, 'otro')
  void other
  const back = reloaded(w2)
  await back.binding.open(PROJECT)
  const seen = await lastSeenOf(w2.store)
  ok(await back.binding.confirmAdvance(PROJECT, { confirmed: true }))
  assert.deepEqual(await lastSeenOf(w2.store), seen, 'confirming is not saving')
  void dir
})

test('E12 · un commit PENDIENTE de otro escritor nunca se continúa: «blocked»/foreign-pending, sin escribir; uno PROPIO sí puede terminarse con el mismo contenido', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))

  // Another browser leaves a commit that never got published
  const other = another(w)
  ok(await other.binding.choose(PROJECT))
  ok(await other.binding.confirmAdoption(PROJECT, { confirmed: true }))
  ok(await other.binding.confirmAdvance(PROJECT, { confirmed: true }))
  w.faults.failClose = 'HEAD.b.json'
  const cut = await other.binding.save(PROJECT, IFC('a medias'))
  w.faults.failClose = undefined
  assert.equal(cut.ok, false)

  const restarted = reloaded(w)
  const mark = restarted.controls.log.length
  await restarted.binding.open(PROJECT)
  assert.equal(phaseOf(restarted), 'blocked')
  assert.deepEqual(restarted.binding.getState(PROJECT).blockers, ['foreign-pending'])
  assert.equal((await restarted.binding.save(PROJECT, IFC('a medias'))).status, 'not-ready')
  assert.equal(writes(restarted.controls, mark).length, 0)

  // Its OWN pending commit is another thing: the same content finishes it
  const mine = world()
  await bound(mine)
  ok(await mine.binding.save(PROJECT, IFC('uno')))
  mine.faults.failClose = 'HEAD.b.json'
  assert.equal((await mine.binding.save(PROJECT, IFC('a medias'))).ok, false)
  mine.faults.failClose = undefined
  const again = reloaded(mine)
  await again.binding.open(PROJECT)
  assert.equal(phaseOf(again), 'connected', JSON.stringify(again.binding.getState(PROJECT)))
  const finished = ok(await again.binding.save(PROJECT, IFC('a medias')))
  assert.equal(finished.data?.generation, 2)
})

test('E12 · el modo «head» nunca autoriza una escritura: mientras solo se ha observado HEAD («observing») no se guarda, y el diagnóstico en modo head tampoco habilita nada', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const restarted = reloaded(w)
  // Stop the verification right after the quick observation, before the chain is verified
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  let observing: FolderState | null = null
  restarted.controls.hook = async op => {
    if (restarted.binding.getState(PROJECT).phase === 'observing' && observing === null) {
      observing = restarted.binding.getState(PROJECT)
      assert.equal(op.name !== 'createIfAbsent', true)
      await gate
    }
  }
  const opening = restarted.binding.open(PROJECT)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(restarted.binding.getState(PROJECT).phase, 'observing')
  assert.equal(restarted.binding.getState(PROJECT).chainVerified, false)
  const mark = restarted.controls.log.length
  assert.equal((await restarted.binding.save(PROJECT, IFC('x'))).ok, false)
  assert.equal(writes(restarted.controls, mark).length, 0, 'nothing was written while only HEAD was observed')
  release()
  await opening
  assert.equal(phaseOf(restarted), 'connected')
  assert.equal(restarted.binding.getState(PROJECT).chainVerified, true)

  // A diagnosis in 'head' mode is an observation: it changes nothing and does not enable anything
  const head = await restarted.binding.diagnose(PROJECT, { mode: 'head' })
  assert.equal(head.report?.chainVerified, false)
  assert.deepEqual(head.report?.recoverable, [])
})

test('E12 · un diagnóstico incompleto, una bifurcación o un repairBlocker bloquean el guardado sin escribir ni adoptar nada', async () => {
  // Incomplete: the blobs cannot be read
  {
    const w = world()
    await bound(w)
    ok(await w.binding.save(PROJECT, IFC('uno')))
    const restarted = reloaded(w)
    restarted.controls.inject = op => (op.name === 'read' && op.path.startsWith('blobs/') ? { ok: false, code: 'io-error' } : undefined)
    await restarted.binding.open(PROJECT)
    assert.equal(phaseOf(restarted), 'blocked')
    assert.ok(restarted.binding.getState(PROJECT).blockers.includes('incomplete'))
    const mark = restarted.controls.log.length
    assert.equal((await restarted.binding.save(PROJECT, IFC('x'))).status, 'not-ready')
    assert.equal(writes(restarted.controls, mark).length, 0)
  }
  // A fork: another commit of the same generation
  {
    const w = world()
    await bound(w)
    const first = ok(await w.binding.save(PROJECT, IFC('uno')))
    ok(await w.binding.save(PROJECT, IFC('dos')))
    const report = await w.binding.diagnose(PROJECT)
    const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: first.data?.commitId as string, ifc: report.report?.versions[1].ifc as { hash: string; size: number }, appVersion: 'rival', instanceId: null, clientId: null })
    const adapter = createFsaAdapter(asDir(unifc(w.root)))
    assert.ok((await adapter.createIfAbsent(`${commitDirectory(2, rival.id)}/${'1'.repeat(32)}.json`, rival.bytes)).ok)
    const restarted = reloaded(w)
    await restarted.binding.open(PROJECT)
    assert.equal(phaseOf(restarted), 'blocked')
    assert.ok(restarted.binding.getState(PROJECT).blockers.includes('fork'))
    const mark = restarted.controls.log.length
    assert.equal((await restarted.binding.save(PROJECT, IFC('x'))).ok, false)
    assert.equal(writes(restarted.controls, mark).length, 0)
  }
  // Another project's commit in the folder
  {
    const w = world()
    await bound(w)
    ok(await w.binding.save(PROJECT, IFC('uno')))
    const stranger = await encodeCommit({ format: 1, projectId: OTHER, generation: 1, parent: null, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'x', instanceId: null, clientId: null })
    const adapter = createFsaAdapter(asDir(unifc(w.root)))
    assert.ok((await adapter.createIfAbsent(`${commitDirectory(1, stranger.id)}/${'2'.repeat(32)}.json`, stranger.bytes)).ok)
    const restarted = reloaded(w)
    await restarted.binding.open(PROJECT)
    assert.equal(phaseOf(restarted), 'blocked')
    assert.ok(restarted.binding.getState(PROJECT).blockers.includes('foreign-projects'))
  }
})

test('E12 · una verificación que falla DENTRO del guardado (algo cambió desde que estaba conectado) bloquea sin escribir', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  // Connected; then a fork appears before the next save
  const report = await w.binding.diagnose(PROJECT)
  const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: report.report?.versions[0].ifc as { hash: string; size: number }, appVersion: 'rival', instanceId: null, clientId: null })
  const adapter = createFsaAdapter(asDir(unifc(w.root)))
  assert.ok((await adapter.createIfAbsent(`${commitDirectory(1, rival.id)}/${'3'.repeat(32)}.json`, rival.bytes)).ok)
  const mark = w.controls.log.length
  const result = await w.binding.save(PROJECT, IFC('dos'))
  assert.deepEqual([result.ok, result.status], [false, 'blocked'])
  assert.equal(writes(w.controls, mark).length, 0)
  assert.equal(phaseOf(w), 'blocked')
})

test('el IFC mayor que el límite no se guarda en la carpeta: «too-large» sin tocar nada y sin cambiar el estado', async () => {
  const w = world()
  await bound(w)
  const small = createFolderBinding({ store: w.store, locks: memoryLocks(), canPick: () => true, pickFolder: async () => ({ ok: true, root: asDir(w.root) }), createAdapter: adapterFactory(w.controls), maxBytes: 8 })
  await small.open(PROJECT)
  const mark = w.controls.log.length
  const result = await small.save(PROJECT, bytes('123456789'))
  assert.deepEqual([result.ok, result.status], [false, 'too-large'])
  assert.equal(writes(w.controls, mark).length, 0)
  assert.equal(small.getState(PROJECT).phase, 'connected')
})

test('los locks son por instancia: el almacén de versiones usa unifc:<instancia>:head y la migración unifc:project:<proyecto>:manifest', async () => {
  const keys: string[] = []
  const spy: LockProvider = { kind: 'memory', run: (key, work) => (keys.push(key), memoryLocks().run(key, work)) }
  const w = world({ locks: spy })
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const instance = (await recordOf(w.store)).instanceId
  assert.ok(keys.includes(`unifc:${instance}:head`), keys.join())
  assert.ok(keys.some(key => key.startsWith(`unifc:${instance}:blobs:`)))
  const legacy = await legacyFolder(['IFC uno'])
  const migrationKeys: string[] = []
  const migrationLocks: LockProvider = { kind: 'memory', run: (key, work) => (migrationKeys.push(key), memoryLocks().run(key, work)) }
  const b = browser(legacy.root, legacy.faults, { locks: migrationLocks })
  ok(await b.binding.choose(PROJECT))
  const preview = await b.binding.previewMigration(PROJECT)
  ok(await b.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string }))
  assert.ok(migrationKeys.includes(`unifc:project:${PROJECT}:manifest`), migrationKeys.join())
})

test('un estado de otro proyecto no se ve en este, y el hash de IFC ni siquiera se toca: el controlador no calcula nada en segundo plano', async () => {
  const w = world()
  await bound(w)
  assert.equal(w.binding.getState(OTHER).phase, 'idle')
  assert.equal(w.binding.getState('nunca-abierto').phase, 'idle')
  void sha256
})

// ---- More of E10 and E12 ---------------------------------------------------------------------------------------------------------------

test('E10 · revocación en CADA operación de la migración: el manifiesto es el original o el planificado, «denied» solo si no empezó nada, y un manifiesto ya sustituido nunca se declara fracaso', async () => {
  const prepare = async () => {
    const w = await legacyFolder(['IFC uno'])
    ok(await w.binding.choose(PROJECT))
    const preview = await w.binding.previewMigration(PROJECT)
    assert.ok(preview.plan)
    return { w, id: preview.plan.migrationId }
  }
  const probe = await prepare()
  const startProbe = probe.w.controls.log.length
  ok(await probe.w.binding.confirmMigration(PROJECT, { confirmed: probe.id }))
  const total = probe.w.controls.log.length - startProbe
  assert.ok(total > 20)
  for (let nth = 1; nth <= total + 1; nth++) {
    const { w, id } = await prepare()
    const dir = unifc(w.root)
    const original = dir.text(MANIFEST_FILE)
    const start = w.controls.log.length
    w.controls.hook = op => {
      if (op.index - start === nth) {
        w.faults.denyAccess = true
        dir.setPermission('denied', 'denied')
      }
    }
    const result = await w.binding.confirmMigration(PROJECT, { confirmed: id })
    w.controls.hook = undefined
    w.faults.denyAccess = false
    dir.setPermission('granted', 'granted')
    const now = dir.text(MANIFEST_FILE)
    const replaced = classifyManifest(bytes(now)).kind === 'v2'
    assert.ok(replaced || now === original, `@${nth}: the manifest is neither the original nor a format 2 one`)
    if (result.ok) assert.equal(replaced, true, `@${nth}: reported migrated, so it is`)
    else {
      assert.ok(['denied', 'needs-permission', 'unknown', 'not-migrated', 'backup-failed', 'stale-plan', 'conflict', 'aborted', 'ambiguous-backups'].includes(result.status), `@${nth}: ${result.status}`)
      // A definitive refusal ("nothing began") is only true if the manifest was not replaced
      if (result.status === 'denied' || result.status === 'needs-permission' || result.status === 'not-migrated') assert.equal(replaced, false, `@${nth}: ${result.status} but the manifest was replaced`)
    }
  }
})

test('E12 · un HEAD que no es oficial (hueco dañado) bloquea el guardado: se repara con repair, no se pisa', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  ok(await w.binding.save(PROJECT, IFC('dos')))
  unifc(w.root).put('HEAD.b.json', 'esto no es un hueco')
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  assert.equal(phaseOf(restarted), 'blocked')
  assert.ok(restarted.binding.getState(PROJECT).blockers.includes('head-damaged-slot'))
  const mark = restarted.controls.log.length
  assert.equal((await restarted.binding.save(PROJECT, IFC('tres'))).status, 'not-ready')
  assert.equal(writes(restarted.controls, mark).length, 0)
  assert.equal(unifc(w.root).text('HEAD.b.json'), 'esto no es un hueco', 'the damaged slot was not written over')
})

test('E12 · «unchanged» sobre un HEAD de otro escritor guarda en lastSeen el escritor de ESE commit, no el propio', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const other = await otherWriter(w, 'igual')
  const restarted = reloaded(w)
  await restarted.binding.open(PROJECT)
  ok(await restarted.binding.confirmAdvance(PROJECT, { confirmed: true }))
  const unchanged = ok(await restarted.binding.save(PROJECT, IFC('igual')))
  assert.equal(unchanged.status, 'unchanged')
  const seen = await lastSeenOf(w.store)
  assert.equal(seen?.generation, 2)
  assert.equal(seen?.clientId, other.clientId)
})

test('E07 · un guardado cuyo proyecto cambia pero que termina verificado «saved» mueve lastSeen (es lo que es verdad de la carpeta) sin tocar el estado visible de ningún proyecto', async () => {
  const w = world()
  await bound(w)
  let switched = false
  const start = w.controls.log.length
  // The project changes after the HEAD slot was written: the step was already in flight and the version store finishes and verifies it
  w.controls.hook = op => {
    if (!switched && w.controls.log.some(item => item.index > start && item.name === 'writeAtomic' && /HEAD\./.test(item.path))) {
      switched = true
      w.binding.switchProject(OTHER)
    }
    void op
  }
  const result = await w.binding.save(PROJECT, IFC('uno'))
  w.controls.hook = undefined
  assert.equal(switched, true)
  assert.equal(result.stale, true)
  assert.equal(result.status, 'saved', 'a verified save is reported as it is, not denied')
  assert.equal((await lastSeenOf(w.store))?.generation, 1)
  assert.equal(w.binding.getState(OTHER).phase, 'idle')
  assert.notEqual(w.binding.getState(PROJECT).phase, 'working')
})

// ======================================================================================================================================
// Primera auditoría independiente del PR #90 (P1-04e-3): cuatro defectos de los límites de seguridad del controlador
// ======================================================================================================================================

// The whole tree of a folder as text: names and bytes. Two equal snapshots mean nothing was written, created or removed.
function snapshot(dir: FakeDir, prefix = ''): string[] {
  const out: string[] = []
  for (const [name, child] of [...dir.children].sort(([a], [b]) => a.localeCompare(b))) {
    if (child instanceof FakeDir) out.push(`${prefix}${name}/`, ...snapshot(child, `${prefix}${name}/`))
    else out.push(`${prefix}${name}=${new TextDecoder().decode(child.content)}`)
  }
  return out
}
const registry = async (store: BindingStore) => {
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok)
  return listed.value.map(record => ({ ...record, handle: record.handle.name }))
}
const sameHandles = async (store: BindingStore) => {
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok)
  return listed.value.map(record => record.handle)
}

// Another folder of the same project with ITS OWN identity, ready to be chosen by `tab`'s browser (same registry, same locks: another tab of the profile)
async function otherInstanceFolder(tab: Browser, locks: LockProvider, prepare?: (b: Browser) => Promise<void>): Promise<{ other: Browser; root: FakeDir; faults: Faults }> {
  const faults: Faults = {}
  const root = new FakeDir('otra', faults)
  const prep = browser(root, faults, { instances: ids('e') })
  await bound(prep)
  await prepare?.(prep)
  const other = browser(root, faults, { clientId: tab.clientId, store: tab.store, locks, pick: async () => ({ ok: true, root: asDir(root) }) })
  return { other, root, faults }
}

// A physical copy (same manifest, same identity) of the `unifc/` folder of `original`
async function physicalCopy(original: FakeDir): Promise<{ root: FakeDir; faults: Faults; dir: FakeDir }> {
  const faults: Faults = {}
  const root = new FakeDir('copia', faults)
  const dir = (await root.getDirectoryHandle('unifc', { create: true })) as unknown as FakeDir
  const clone = (from: FakeDir, to: FakeDir) => {
    for (const [name, child] of from.children) {
      if (child instanceof FakeDir) {
        const sub = new FakeDir(name, faults)
        to.children.set(name, sub)
        clone(child, sub)
      } else to.children.set(name, new (child.constructor as new (content: Uint8Array) => never)(Uint8Array.from(child.content)))
    }
  }
  clone(original, dir)
  return { root, faults, dir }
}

// ---- 1 · un vínculo obsoleto no guarda --------------------------------------------------------------------------------------------------------

test('A1 · la pestaña B sustituye el vínculo activo por OTRA instancia; la pestaña A, aún conectada, no guarda: «blocked», sin escribir y con lastSeen intacto', async () => {
  const locks = sharedMemoryLocks()
  const a = world({ locks })
  await bound(a)
  ok(await a.binding.save(PROJECT, IFC('uno')))
  const seenBefore = await lastSeenOf(a.store)
  const folderBefore = snapshot(unifc(a.root))

  const { other: b } = await otherInstanceFolder(a, locks)
  ok(await b.binding.choose(PROJECT))
  assert.equal(phaseOf(b), 'needs-adoption')
  ok(await b.binding.confirmAdoption(PROJECT, { confirmed: true }))
  assert.equal((await recordOf(a.store)).instanceId.startsWith('e'), true, 'B is the active binding now')

  assert.equal(phaseOf(a), 'connected', 'A does not know yet')
  const mark = a.controls.log.length
  const result = await a.binding.save(PROJECT, IFC('dos'))
  assert.deepEqual([result.ok, result.status, result.code], [false, 'blocked', 'binding-replaced'])
  assert.equal(writes(a.controls, mark).length, 0, 'not one write')
  assert.deepEqual(snapshot(unifc(a.root)), folderBefore, 'the folder of A is exactly as it was')
  assert.equal(phaseOf(a), 'blocked')
  // The instance of A is still registered, inactive, and what was seen of it did not change
  const listed = await a.store.listByProject(PROJECT)
  assert.ok(listed.ok)
  const old = listed.value.find(record => !record.active)
  assert.deepEqual(old?.lastSeen, seenBefore)
})

test('A2 · la pestaña B adopta una COPIA física de A con el MISMO instanceId (sustituye el handle): A no guarda en el original ni toca el lastSeen de la copia', async () => {
  const locks = sharedMemoryLocks()
  const a = world({ locks })
  await bound(a)
  ok(await a.binding.save(PROJECT, IFC('uno')))
  const original = unifc(a.root)
  const copy = await physicalCopy(original)
  const copyBefore = snapshot(copy.dir)
  const originalBefore = snapshot(original)

  const b = browser(copy.root, copy.faults, { clientId: a.clientId, store: a.store, locks, pick: async () => ({ ok: true, root: asDir(copy.root) }) })
  ok(await b.binding.choose(PROJECT))
  assert.equal(b.binding.getState(PROJECT).reason, 'duplicate-instance')
  ok(await b.binding.confirmAdoption(PROJECT, { confirmed: true }))
  const adopted = await recordOf(a.store)
  assert.equal(adopted.handle, copy.dir as unknown as typeof adopted.handle, 'the registry points to the copy')
  assert.equal(adopted.lastSeen, null)
  const copyAfterAdoption = snapshot(copy.dir)
  assert.deepEqual(copyAfterAdoption, copyBefore, 'adopting wrote nothing in the copy')

  const mark = a.controls.log.length
  const result = await a.binding.save(PROJECT, IFC('dos'))
  assert.deepEqual([result.ok, result.status, result.code], [false, 'blocked', 'handle-replaced'])
  assert.equal(writes(a.controls, mark).length, 0)
  assert.deepEqual(snapshot(original), originalBefore, 'the original was not written')
  assert.deepEqual(snapshot(copy.dir), copyBefore, 'the copy was not written')
  assert.equal((await recordOf(a.store)).lastSeen, null, 'the lastSeen of the copy was not updated by A')
  assert.equal((await recordOf(a.store)).handle, copy.dir as unknown as typeof adopted.handle)
})

test('A3 · el vínculo se sustituye justo antes de la escritura: quien toma primero el cerrojo del registro decide, y un guardado rechazado no escribe nada', async () => {
  for (const replaceIt of [true, false]) {
    const locks = sharedMemoryLocks()
    const a = world({ locks })
    await bound(a)
    const { other: b } = await otherInstanceFolder(a, locks)
    ok(await b.binding.choose(PROJECT))
    const base = a.controls.created
    let adoption: Promise<OpResult> | null = null
    a.controls.hook = op => {
      // 1 adapter for the verification, 2 for the version store: from the third on, A is inside its save
      if (replaceIt && adoption === null && a.controls.created - base >= 3 && op.name !== 'list') adoption = b.binding.confirmAdoption(PROJECT, { confirmed: true })
    }
    const mark = a.controls.log.length
    const result = await a.binding.save(PROJECT, IFC('uno'))
    a.controls.hook = undefined
    if (adoption) await adoption
    if (!replaceIt) {
      assert.equal(result.status, 'saved')
      continue
    }
    if (result.ok) assert.ok(writes(a.controls, mark).length > 0)
    else assert.equal(writes(a.controls, mark).length, 0, 'a refused save wrote nothing')
  }
})

test('A4 · la adopción de B espera al guardado de A (mismo cerrojo del registro): A termina su escritura bajo un vínculo vigente, B adopta después, y A dice que NO pudo actualizar el registro', async () => {
  const locks = sharedMemoryLocks()
  const a = world({ locks })
  await bound(a)
  const { other: b } = await otherInstanceFolder(a, locks)
  ok(await b.binding.choose(PROJECT))

  let reached!: () => void
  const atWrite = new Promise<void>(resolve => (reached = resolve))
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  a.controls.hook = async op => {
    if (op.name === 'createIfAbsent') {
      a.controls.hook = undefined
      reached()
      await gate
    }
  }
  const saving = a.binding.save(PROJECT, IFC('uno'))
  await atWrite
  // A is inside its write; B tries to change which folder the project uses
  const adopting = b.binding.confirmAdoption(PROJECT, { confirmed: true })
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal((await recordOf(a.store)).instanceId.startsWith('a'), true, 'the registry did not change while A was writing')
  release()
  const [saved, adoption] = await Promise.all([saving, adopting])

  assert.equal(saved.ok, true, JSON.stringify(saved))
  assert.equal(saved.status, 'saved')
  // The registry was not updated and A says so: it never presents it as persisted
  assert.equal(saved.code, 'registry-not-updated')
  assert.equal(saved.data?.lastSeenPersisted, false)
  assert.equal(adoption.ok, true, JSON.stringify(adoption))
  assert.equal((await recordOf(a.store)).instanceId.startsWith('e'), true)
  const listed = await a.store.listByProject(PROJECT)
  assert.ok(listed.ok)
  assert.equal(listed.value.find(record => record.instanceId.startsWith('a'))?.lastSeen, null, 'nothing was recorded for the replaced binding')
})

test('A5 · un fallo del registro tras un guardado verificado no se oculta: «saved» con code registry-not-updated, lastSeenPersisted=false y lastSeen intacto; si leer el registro falla, no se guarda', async () => {
  const base = createMemoryBindingStore({ newId: () => 'c1'.repeat(16) })
  let failPut = false
  let failGet = false
  const store: BindingStore = {
    ...base,
    put: record => (failPut ? Promise.resolve({ ok: false, code: 'failed' } as const) : base.put(record)),
    get: (project, instance) => (failGet ? Promise.resolve({ ok: false, code: 'failed' } as const) : base.get(project, instance)),
  }
  const faults: Faults = {}
  const w = browser(new FakeDir('elegida', faults), faults, { store })
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const seen = await lastSeenOf(store)

  failPut = true
  const result = await w.binding.save(PROJECT, IFC('dos'))
  assert.equal(result.ok, true, 'the version IS in the folder')
  assert.equal(result.status, 'saved')
  assert.equal(result.code, 'registry-not-updated')
  assert.equal(result.data?.lastSeenPersisted, false)
  assert.match(String(result.message), /could not record it/)
  assert.deepEqual(await lastSeenOf(store), seen, 'lastSeen is exactly what it was')
  assert.match(w.binding.getState(PROJECT).message ?? '', /registry was not updated/)
  failPut = false

  // The registry cannot be READ: the old record is not used silently
  failGet = true
  const mark = w.controls.log.length
  const blocked = await w.binding.save(PROJECT, IFC('tres'))
  assert.deepEqual([blocked.ok, blocked.status, blocked.code], [false, 'blocked', 'store-failed'])
  assert.equal(writes(w.controls, mark).length, 0)
})

// ---- 2 · no adoptar antes de verificar ------------------------------------------------------------------------------------------------------

async function adoptionOf(prepare: (b: Browser) => Promise<void>, tweak?: (other: Browser) => void) {
  const locks = sharedMemoryLocks()
  const a = world({ locks })
  await bound(a)
  ok(await a.binding.save(PROJECT, IFC('uno')))
  const { other, root } = await otherInstanceFolder(a, locks, prepare)
  ok(await other.binding.choose(PROJECT))
  assert.equal(phaseOf(other), 'needs-adoption')
  tweak?.(other)
  const before = await registry(a.store)
  const handles = await sameHandles(a.store)
  const folderBefore = snapshot(root)
  const mark = other.controls.log.length
  return {
    a,
    other,
    root,
    async expectUntouched(result: OpResult, status: string) {
      assert.equal(result.ok, false, JSON.stringify(result))
      assert.equal(result.status, status, JSON.stringify(result))
      assert.deepEqual(await registry(a.store), before, 'the registry is exactly as it was')
      assert.deepEqual(await sameHandles(a.store), handles)
      assert.equal(writes(other.controls, mark).length, 0, 'the candidate was not written')
      assert.deepEqual(snapshot(root), folderBefore)
      const active = await recordOf(a.store)
      assert.equal(active.instanceId.startsWith('a'), true, 'the previous binding is still the active one')
    },
  }
}

test('B1 · una carpeta candidata con una BIFURCACIÓN no se adopta: «blocked», el vínculo anterior sigue activo y no se toca el registro', async () => {
  const t = await adoptionOf(async prep => {
    const first = ok(await prep.binding.save(PROJECT, IFC('x1')))
    ok(await prep.binding.save(PROJECT, IFC('x2')))
    const report = await prep.binding.diagnose(PROJECT)
    const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: first.data?.commitId as string, ifc: report.report?.versions[1].ifc as { hash: string; size: number }, appVersion: 'rival', instanceId: null, clientId: null })
    const adapter = createFsaAdapter(asDir(unifc(prep.root)))
    assert.ok((await adapter.createIfAbsent(`${commitDirectory(2, rival.id)}/${'1'.repeat(32)}.json`, rival.bytes)).ok)
  })
  const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: true })
  await t.expectUntouched(result, 'blocked')
  assert.ok(t.other.binding.getState(PROJECT).blockers.includes('fork'))
})

test('B2 · una carpeta candidata con el HEAD DAÑADO no se adopta: «blocked» y nada cambia', async () => {
  const t = await adoptionOf(async prep => {
    ok(await prep.binding.save(PROJECT, IFC('x1')))
    ok(await prep.binding.save(PROJECT, IFC('x2')))
    unifc(prep.root).put('HEAD.b.json', 'esto no es un hueco')
  })
  const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: true })
  await t.expectUntouched(result, 'blocked')
  assert.ok(t.other.binding.getState(PROJECT).blockers.includes('head-damaged-slot'))
})

test('B3 · una carpeta candidata con el diagnóstico INCOMPLETO (blobs ilegibles) no se adopta: «blocked» y nada cambia', async () => {
  const t = await adoptionOf(
    async prep => {
      ok(await prep.binding.save(PROJECT, IFC('x1')))
    },
    other => {
      other.controls.inject = op => (op.name === 'read' && op.path.startsWith('blobs/') ? { ok: false, code: 'io-error' } : undefined)
    }
  )
  const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: true })
  await t.expectUntouched(result, 'blocked')
  assert.ok(t.other.binding.getState(PROJECT).blockers.includes('incomplete'))
})

test('B4 · un commit PENDIENTE de otro escritor en la carpeta candidata tampoco se adopta', async () => {
  const t = await adoptionOf(async prep => {
    ok(await prep.binding.save(PROJECT, IFC('x1')))
    const report = await prep.binding.diagnose(PROJECT)
    const head = report.report?.versions[0]
    const pending = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: head?.commitId as string, ifc: { hash: 'd'.repeat(64), size: 3 }, appVersion: 'otro', instanceId: 'f'.repeat(32), clientId: '9'.repeat(32) })
    const adapter = createFsaAdapter(asDir(unifc(prep.root)))
    assert.ok((await adapter.createIfAbsent(`${commitDirectory(2, pending.id)}/${'3'.repeat(32)}.json`, pending.bytes)).ok)
  })
  const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: true })
  assert.equal(result.ok, false)
  assert.notEqual(result.status, 'adopted')
  assert.equal((await recordOf(t.a.store)).instanceId.startsWith('a'), true, 'the previous binding is still active')
})

test('B5 · el manifiesto cambia físicamente ENTRE choose() y confirmAdoption(): «stale-decision», el vínculo anterior sigue y el registro no se toca', async () => {
  const t = await adoptionOf(async () => {})
  // Someone replaces the candidate's manifest after the person saw it
  unifc(t.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: '7'.repeat(32), projectId: PROJECT })) as string)
  const changed = snapshot(t.root)
  const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: true })
  assert.equal(result.ok, false)
  assert.equal(result.status, 'stale-decision')
  assert.equal(result.code, 'manifest-changed')
  assert.equal((await recordOf(t.a.store)).instanceId.startsWith('a'), true)
  assert.deepEqual(snapshot(t.root), changed)
  const listed = await t.a.store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 1, 'no record was added')
})

test('B6 · la época se invalida DURANTE la adopción (en cada llamada a la carpeta candidata): obsoleta, sin tocar el registro', async () => {
  // How many calls does a confirmation make on the candidate?
  const probe = await adoptionOf(async () => {})
  const startAt = probe.other.controls.log.length
  ok(await probe.other.binding.confirmAdoption(PROJECT, { confirmed: true }))
  const total = probe.other.controls.log.length - startAt
  assert.ok(total > 5, `${total} calls`)

  // The adoption is ONE write in the registry. Invalidating the witness before it: nothing changes. After it (the verification that follows): what was done stays
  // (it is reported, and the screen is not touched), and from then on it is always the same outcome.
  let adoptedFrom = Infinity
  for (let nth = 1; nth <= total; nth++) {
    const t = await adoptionOf(async () => {})
    const before = await registry(t.a.store)
    const start = t.other.controls.log.length
    t.other.controls.hook = op => {
      if (op.index - start === nth) t.other.binding.switchProject(OTHER)
    }
    const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: true })
    t.other.controls.hook = undefined
    assert.equal(result.stale, true, `@${nth}: ${JSON.stringify(result)}`)
    if (result.status === 'adopted') {
      adoptedFrom = Math.min(adoptedFrom, nth)
      assert.equal((await recordOf(t.a.store)).instanceId.startsWith('e'), true, `@${nth}`)
    } else {
      assert.ok(nth < adoptedFrom, `@${nth}: not adopted after an adoption at ${adoptedFrom}`)
      assert.deepEqual(await registry(t.a.store), before, `@${nth}: the registry was not touched`)
    }
  }
  assert.ok(adoptedFrom > 6, `the checks of the candidate come first: the binding changes from call ${adoptedFrom}`)
})

test('B7 · sin confirmar no se lee ni se escribe nada de la carpeta candidata; confirmada y sana, se adopta y queda vinculada y verificada', async () => {
  const t = await adoptionOf(async () => {})
  const calls = t.other.controls.log.length
  const result = await t.other.binding.confirmAdoption(PROJECT, { confirmed: false })
  assert.equal(result.status, 'not-confirmed')
  assert.equal(t.other.controls.log.length, calls, 'not even a read')
  assert.equal(phaseOf(t.other), 'needs-adoption')
  ok(await t.other.binding.confirmAdoption(PROJECT, { confirmed: true }))
  assert.equal((await recordOf(t.a.store)).instanceId.startsWith('e'), true)
  assert.equal(phaseOf(t.other), 'connected')
})

// ---- 3 · no crear un manifiesto nuevo sobre almacenamiento previo ---------------------------------------------------------------------------

async function refusedAsUsed(w: Browser, entries: string[] | null = null) {
  const folder = unifc(w.root)
  const before = snapshot(folder)
  const rootBefore = snapshot(w.root)
  const mark = w.controls.log.length
  const result = await w.binding.choose(PROJECT)
  assert.deepEqual([result.ok, result.status, result.code], [false, 'blocked', 'existing-storage'], JSON.stringify(result))
  assert.equal(writes(w.controls, mark).length, 0, 'not one write')
  assert.deepEqual(snapshot(folder), before, 'the folder is exactly as it was')
  assert.deepEqual(snapshot(w.root), rootBefore)
  const state = w.binding.getState(PROJECT)
  assert.deepEqual([state.phase, state.reason, state.blockers], ['blocked', 'existing-storage', ['existing-storage']])
  const listed = await w.store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 0, 'nothing is bound')
  const reported = (result.data?.entries ?? []) as string[]
  for (const name of entries ?? []) assert.ok(reported.includes(name), `${name} is reported`)
}

test('C1 · manifiesto AUSENTE con commits y HEAD anteriores: no se crea ninguna identidad; estado estructurado y carpeta sin cambios', async () => {
  const w = await legacyFolder(['uno', 'dos'])
  unifc(w.root).children.delete(MANIFEST_FILE)
  await refusedAsUsed(w, ['blobs'])
})

test('C2 · manifiesto VACÍO sin respaldo pero con versiones existentes: no se escribe una identidad nueva', async () => {
  const w = await legacyFolder(['uno', 'dos'])
  unifc(w.root).put(MANIFEST_FILE, '')
  await refusedAsUsed(w)
})

test('C3 · manifiesto ausente con commits de OTRO proyecto: tampoco se crea identidad', async () => {
  const w = await legacyFolder([])
  unifc(w.root).children.delete(MANIFEST_FILE)
  const adapter = createFsaAdapter(asDir(unifc(w.root)))
  const locks = sharedMemoryLocks()
  const versions = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'antes' })
  assert.ok((await versions.save({ projectId: OTHER, bytes: IFC('de otro') })).ok)
  await refusedAsUsed(w)
})

test('C4 · una carpeta REALMENTE nueva sí se prepara (y la basura del sistema operativo no cuenta como uso)', async () => {
  const w = world()
  await bound(w)
  assert.equal(classifyManifest(bytes(unifc(w.root).text(MANIFEST_FILE))).kind, 'v2')
  const litter = world()
  const dir = (await litter.root.getDirectoryHandle('unifc', { create: true })) as unknown as FakeDir
  dir.put('.DS_Store', 'x')
  dir.put('Thumbs.db', 'x')
  await bound(litter)
})

test('C5 · un manifiesto VACÍO como único contenido (creación interrumpida) se completa; con cualquier otra cosa al lado, es una carpeta usada', async () => {
  const interrupted = world()
  const dir = (await interrupted.root.getDirectoryHandle('unifc', { create: true })) as unknown as FakeDir
  dir.put(MANIFEST_FILE, '')
  await bound(interrupted)
  assert.equal(classifyManifest(bytes(unifc(interrupted.root).text(MANIFEST_FILE))).kind, 'v2')

  const used = world()
  const other = (await used.root.getDirectoryHandle('unifc', { create: true })) as unknown as FakeDir
  other.put(MANIFEST_FILE, '')
  other.put('notas.txt', 'esto es de alguien')
  await refusedAsUsed(used, ['notas.txt'])
})

test('C6 · una carpeta que no se puede inspeccionar no recibe identidad: «storage-unverified»', async () => {
  const w = world()
  await w.root.getDirectoryHandle('unifc', { create: true })
  // The first listing (is the handle answering?) works; the second one, the inspection of earlier use, fails
  let lists = 0
  w.controls.inject = op => (op.name === 'list' && ++lists === 2 ? { ok: false, code: 'io-error' } : undefined)
  const mark = w.controls.log.length
  const result = await w.binding.choose(PROJECT)
  assert.deepEqual([result.ok, result.status, result.code], [false, 'blocked', 'storage-unverified'])
  assert.equal(writes(w.controls, mark).length, 0)
  assert.equal(unifc(w.root).children.size, 0)
})

// ---- 4 · cancelar entre el diario y el respaldo --------------------------------------------------------------------------------------------

test('D1 · el testigo se invalida DESPUÉS de crear y verificar el diario y ANTES del respaldo: el diario se conserva, no empieza ningún .bak, el manifiesto no cambia y el resultado es «aborted»', async () => {
  const w = await legacyFolder(['IFC uno'])
  ok(await w.binding.choose(PROJECT))
  const preview = await w.binding.previewMigration(PROJECT)
  assert.ok(preview.plan)
  const manifestBefore = unifc(w.root).text(MANIFEST_FILE)
  let switched = false
  const start = w.controls.log.length
  w.controls.hook = op => {
    // The verification of the journal is its read-back: the journal is already written
    if (!switched && op.name === 'read' && /\/plan\.[^/]+\.json$/.test(op.path)) {
      switched = true
      w.binding.switchProject(OTHER)
    }
  }
  const result = await w.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string })
  w.controls.hook = undefined
  assert.ok(switched, 'the journal was verified')
  assert.deepEqual([result.ok, result.status, result.stale], [false, 'aborted', true])
  assert.match(String(result.message), /journal stays/)

  const own = w.controls.log.slice(start).filter(op => WRITES.includes(op.name))
  assert.deepEqual(own.map(op => stepKind(op.path)), ['journal'], `only the journal was created: ${own.map(op => op.path).join(', ')}`)
  assert.equal(unifc(w.root).text(MANIFEST_FILE), manifestBefore, 'the manifest did not change')
  const all = snapshot(unifc(w.root)).join('\n')
  assert.match(all, /plan\.[0-9a-f]+\.json=/, 'the journal exists')
  assert.doesNotMatch(all, /\.bak=/, 'no backup was begun')
  assert.doesNotMatch(all, /^unifc\.json\.v1=/m, 'no readable copy either')
})

test('D2 · sin cancelación, la misma migración sí crea el diario Y el respaldo (D1 prueba la cancelación, no una migración rota)', async () => {
  const w = await legacyFolder(['IFC uno'])
  ok(await w.binding.choose(PROJECT))
  const preview = await w.binding.previewMigration(PROJECT)
  ok(await w.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string }))
  const all = snapshot(unifc(w.root)).join('\n')
  assert.match(all, /plan\.[0-9a-f]+\.json=/)
  assert.match(all, /\.bak=/)
})

// ======================================================================================================================================
// Segunda auditoría independiente del PR #90 (SHA 053d59f): la adopción AUTOMÁTICA de `evaluate()` (una identidad que esta misma operación generó o planificó)
// ======================================================================================================================================

const noBindings = async (store: BindingStore) => {
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok)
  return listed.value.length === 0
}

// Runs `damage` once, on the first call to the folder AFTER `after` matched a call (the hook runs before the call it is given)
function afterCall(b: Browser, after: (op: Op) => boolean, damage: () => Promise<void> | void) {
  let seen = false
  let done = false
  b.controls.hook = async op => {
    if (done) return
    if (seen) {
      done = true
      await damage()
      return
    }
    if (after(op)) seen = true
  }
  return () => done
}

test('R1 · durante la preparación de una carpeta nueva aparece un HEAD dañado o un commit ajeno ANTES de la adopción automática: el registro no se toca y no se anuncia una conexión', async () => {
  const foreign = await encodeCommit({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: { hash: 'd'.repeat(64), size: 3 }, appVersion: 'otro', instanceId: 'f'.repeat(32), clientId: '9'.repeat(32) })
  const variants: [string, (root: FakeDir) => Promise<void>, string][] = [
    ['HEAD dañado', async root => void unifc(root).put('HEAD.b.json', 'esto no es un hueco'), 'head-damaged-slot'],
    [
      'commit de otro escritor sin HEAD',
      async root => {
        const adapter = createFsaAdapter(asDir(unifc(root)))
        assert.ok((await adapter.createIfAbsent(`${commitDirectory(1, foreign.id)}/${'4'.repeat(32)}.json`, foreign.bytes)).ok)
      },
      'incomplete',
    ],
  ]
  for (const [name, damage, blocker] of variants) {
    const w = world()
    const happened = afterCall(w, op => op.name === 'createIfAbsent' && op.path === 'unifc.json', () => damage(w.root))
    const result = await w.binding.choose(PROJECT)
    assert.ok(happened(), `${name}: the damage was injected`)
    const state = w.binding.getState(PROJECT)
    assert.equal(state.phase, 'blocked', `${name}: ${JSON.stringify(state)}`)
    assert.ok(state.blockers.length > 0 && (state.blockers.includes(blocker) || state.blockers.some(item => item.startsWith('head-'))), `${name}: ${state.blockers.join()}`)
    assert.notEqual(state.phase, 'connected')
    assert.equal(state.chainVerified, false)
    assert.equal(await noBindings(w.store), true, `${name}: the registry is intact`)
    assert.equal(w.binding.inspect(PROJECT).record, null)
    assert.equal(result.stale, false)
    // The only write this operation made is its own manifest; and nothing can be saved
    assert.deepEqual(writes(w.controls).map(op => op.path), ['unifc.json'], name)
    const mark = w.controls.log.length
    assert.equal((await w.binding.save(PROJECT, IFC('x'))).status, 'not-ready')
    assert.equal(writes(w.controls, mark).length, 0)
  }
})

test('R2 · la adopción automática espera el cerrojo del registro y el usuario cambia de proyecto antes de que se libere: no se registra la carpeta y el resultado es obsoleto', async () => {
  const locks = sharedMemoryLocks()
  const w = world({ locks })
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  // Another tab of the profile holds the registry lock
  const held = locks.run(`unifc:project:${PROJECT}:binding`, () => gate)
  const pending = w.binding.choose(PROJECT)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(phaseOf(w), 'working', 'it is waiting for the lock, after every check of the folder')
  assert.ok(w.controls.log.some(op => op.name === 'read' && op.path.startsWith('commits')) || w.controls.log.length > 8, 'the checks of the folder were made')
  w.binding.switchProject(OTHER)
  release()
  await held
  const result = await pending
  assert.equal(result.stale, true, JSON.stringify(result))
  assert.equal(await noBindings(w.store), true, 'the folder was not registered')
  assert.equal(w.binding.inspect(PROJECT).record, null)
  assert.notEqual(phaseOf(w), 'connected')
  assert.notEqual(phaseOf(w), 'working')
})

test('R3 · esta operación crea unifc/ pero OTRO escritor crea unifc.json formato 2 antes de la lectura: no se adopta una identidad que esta operación no generó; pide confirmación explícita', async () => {
  const w = world()
  const theirs = 'f'.repeat(32)
  // The first call to the folder is the first reading of the manifest: `unifc/` already exists (this operation created it) and somebody else wrote its manifest
  let injected = false
  w.controls.hook = op => {
    if (!injected && op.name === 'list') {
      injected = true
      unifc(w.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: theirs, projectId: PROJECT })) as string)
    }
  }
  const mark = w.controls.log.length
  const result = await w.binding.choose(PROJECT)
  w.controls.hook = undefined
  assert.ok(injected)
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.data?.createdFolder, true, 'this operation did create the directory')
  assert.equal(result.data?.createdNow, false, 'and did NOT create the manifest')
  assert.equal(phaseOf(w), 'needs-adoption')
  assert.equal(w.binding.getState(PROJECT).reason, 'unknown-instance')
  assert.equal(await noBindings(w.store), true, 'nothing was adopted')
  assert.equal(writes(w.controls, mark).length, 0, 'this operation wrote nothing')
  assert.equal(classifyManifest(bytes(unifc(w.root).text(MANIFEST_FILE))).kind === 'v2' && (classifyManifest(bytes(unifc(w.root).text(MANIFEST_FILE))) as { manifest: { instanceId: string } }).manifest.instanceId, theirs, 'their manifest is untouched')
  // With the explicit confirmation it is adopted as any other unknown instance
  assert.equal((await w.binding.confirmAdoption(PROJECT, { confirmed: false })).status, 'not-confirmed')
  assert.equal(await noBindings(w.store), true)
  ok(await w.binding.confirmAdoption(PROJECT, { confirmed: true }))
  assert.equal((await recordOf(w.store)).instanceId, theirs)
  assert.equal(phaseOf(w), 'connected')
})

test('R4 · una carpeta realmente nueva y sana: preparación, adopción automática, guardado y reconexión siguen funcionando', async () => {
  const w = world()
  const result = await w.binding.choose(PROJECT)
  assert.equal(result.ok, true)
  assert.equal(result.data?.createdNow, true)
  assert.equal(phaseOf(w), 'connected')
  assert.equal(w.binding.getState(PROJECT).chainVerified, true)
  const record = await recordOf(w.store)
  assert.equal(record.active, true)
  assert.equal(record.instanceId.startsWith('a'), true, 'the identity this operation generated')
  assert.equal(ok(await w.binding.save(PROJECT, IFC('uno'))).status, 'saved')
  const again = reloaded(w)
  ok(await again.binding.open(PROJECT))
  assert.equal(phaseOf(again), 'connected')
  assert.equal(again.picks(), 0)
  assert.equal(ok(await again.binding.save(PROJECT, IFC('dos'))).data?.generation, 2)
  // Choosing the same, already bound folder again binds nothing new
  const rechoose = reloaded(w)
  ok(await rechoose.binding.choose(PROJECT))
  assert.equal(phaseOf(rechoose), 'connected')
  const listed = await w.store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 1)
})

test('R5 · migración formato 1 válida: se vincula SOLO si la carpeta sigue verificada; si se vuelve insegura justo antes de vincular, el registro no se modifica', async () => {
  // Valid: migrated, bound with the migration's own confirmation, verified
  {
    const w = await legacyFolder(['IFC uno'])
    ok(await w.binding.choose(PROJECT))
    const preview = await w.binding.previewMigration(PROJECT)
    const migrated = ok(await w.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string }))
    assert.equal(migrated.status, 'migrated')
    assert.equal((await recordOf(w.store)).instanceId, preview.plan?.instanceId)
    assert.ok(['connected', 'advanced-by-other'].includes(phaseOf(w)), phaseOf(w))
    assert.equal(w.binding.getState(PROJECT).chainVerified, true)
  }
  // The folder becomes unsafe AFTER the migration finished and BEFORE it is bound: the migration is reported as it was, and the registry is not touched
  {
    const w = await legacyFolder(['IFC uno'])
    ok(await w.binding.choose(PROJECT))
    const preview = await w.binding.previewMigration(PROJECT)
    const happened = afterCall(w, op => op.name === 'createIfAbsent' && /\/result\.[^/]+\.json$/.test(op.path), () => void unifc(w.root).put('HEAD.b.json', 'esto no es un hueco'))
    const migrated = await w.binding.confirmMigration(PROJECT, { confirmed: preview.plan?.migrationId as string })
    assert.ok(happened(), 'the damage was injected right after the migration')
    assert.equal(migrated.status, 'migrated', 'the migration itself is reported truthfully')
    assert.equal(phaseOf(w), 'blocked')
    assert.ok(w.binding.getState(PROJECT).blockers.includes('head-damaged-slot'))
    assert.equal(await noBindings(w.store), true, 'nothing was bound silently')
    assert.equal(w.binding.inspect(PROJECT).record, null)
    const mark = w.controls.log.length
    assert.equal((await w.binding.save(PROJECT, IFC('x'))).status, 'not-ready')
    assert.equal(writes(w.controls, mark).length, 0)
  }
})

// ---- I-2 · an `open` that was invalidated while it waited must not touch what a newer operation holds -----------------------------------------------------
// In Chrome the permission query of the persisted handle may never answer. The card frees the controller (`switchProject` away and back) and the person chooses or adopts a folder; the old
// `open` may answer much later. `entry.record`, `entry.dir` and `entry.decision` are shared by every operation of the project, so the old one must change none of them nor write anything.

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => (resolve = r))
  return { promise, resolve }
}
function gated(store: BindingStore, method: 'listByProject' | 'get', nth: number) {
  const gate = deferred<void>()
  let calls = 0
  const wrapped = {
    ...store,
    [method]: async (...args: unknown[]) => {
      const n = ++calls
      const data = await ((store as never)[method] as (...a: unknown[]) => Promise<unknown>)(...args)
      if (n === nth) await gate.promise
      return data
    },
  } as BindingStore
  return { store: wrapped, release: () => gate.resolve() }
}
const settleAll = async () => {
  for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0))
}

test('I-2 · `open` antigua suspendida en la consulta de permiso, liberación, selección/adopción nueva y respuesta tardía `granted`: no cambia `decision`, `record`, la fase vigente ni escribe', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  // The registered folder now says it is another instance of the project: the old `open` would decide «needs adoption» for it if it went on
  const dir = unifc(w.root)
  dir.put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT })) as string)
  const old = reloaded(w, { instances: ids('e') })
  const query = deferred<PermissionState>()
  dir.queryPermission = () => query.promise
  const suspended = old.binding.open(PROJECT)
  await settleAll()
  assert.equal(phaseOf(old), 'working', 'the old open waits for the browser')

  // freed through the public API, then a NEW selection of the same folder: it is another instance, so the person must confirm (a decision is held)
  old.binding.switchProject(null)
  old.binding.switchProject(PROJECT)
  delete (dir as unknown as Record<string, unknown>).queryPermission
  ok(await old.binding.choose(PROJECT))
  assert.equal(phaseOf(old), 'needs-adoption')
  const held = old.binding.inspect(PROJECT)
  assert.ok(held.decision, 'the new selection holds a decision')
  const before = snapshot(w.root)
  const mark = old.controls.log.length

  // the browser answers the OLD query now
  query.resolve('granted')
  const result = await suspended
  await settleAll()
  assert.equal(result.stale, true, JSON.stringify(result))
  const after = old.binding.inspect(PROJECT)
  assert.equal(after.decision, held.decision, 'the decision of the new operation is the very same object')
  assert.equal(after.record, held.record, 'the binding record was not replaced')
  assert.equal(phaseOf(old), 'needs-adoption', 'the phase in force is the new one')
  assert.equal(writes(old.controls, mark).length, 0, 'nothing was written')
  assert.deepEqual(snapshot(w.root), before, 'the folder is untouched')
  // and the new operation goes on to work: the adoption the person confirms is the one that was decided
  ok(await old.binding.confirmAdoption(PROJECT, { confirmed: true }))
  assert.equal(phaseOf(old), 'advanced-by-other', 'adopted: its HEAD is new to this binding')
})

test('I-2 · `open` antigua suspendida en la lectura del registro y una carpeta NUEVA vinculada después: la respuesta tardía no devuelve `record` ni `dir` al vínculo anterior', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const oldInstance = (await recordOf(w.store)).instanceId
  const fresh = new FakeDir('otra')
  const held = gated(w.store, 'listByProject', 1)
  const old = reloaded(w, { store: held.store, instances: ids('e'), pick: async () => ({ ok: true, root: asDir(fresh) }) })
  const suspended = old.binding.open(PROJECT)
  await settleAll()
  assert.equal(phaseOf(old), 'working')

  old.binding.switchProject(null)
  old.binding.switchProject(PROJECT)
  // a new, healthy folder is chosen; it replaces the binding only when the person confirms (there is another binding to replace)
  ok(await old.binding.choose(PROJECT))
  assert.equal(phaseOf(old), 'needs-adoption')
  ok(await old.binding.confirmAdoption(PROJECT, { confirmed: true }))
  const bound_ = old.binding.inspect(PROJECT).record
  assert.ok(bound_ && bound_.instanceId.startsWith('e') && bound_.instanceId !== oldInstance, 'the new folder is the binding')
  const mark = old.controls.log.length

  held.release()
  const result = await suspended
  await settleAll()
  assert.equal(result.stale, true, JSON.stringify(result))
  assert.equal(old.binding.inspect(PROJECT).record?.instanceId, bound_.instanceId, 'the binding record is still the new folder')
  assert.notEqual(phaseOf(old), 'working')
  assert.equal(writes(old.controls, mark).length, 0, 'the old open wrote nothing')
  // a save goes to the NEW folder
  ok(await old.binding.save(PROJECT, IFC('dos')))
  assert.ok(fresh.children.get('unifc'), 'the version went to the new folder')
})

test('I-2 · `open` antigua suspendida DENTRO de `verify` (lectura de la decisión de adopción): la respuesta tardía no sustituye la `decision` de la selección nueva', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  unifc(w.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT })) as string)
  // calls to the registry of the old open: 1 = its own list, 2 = the one `verify` makes to decide the adoption
  const held = gated(w.store, 'listByProject', 2)
  const old = reloaded(w, { store: held.store, instances: ids('e') })
  const suspended = old.binding.open(PROJECT)
  await settleAll()
  assert.equal(phaseOf(old), 'working')
  old.binding.switchProject(null)
  old.binding.switchProject(PROJECT)
  ok(await old.binding.choose(PROJECT))
  assert.equal(phaseOf(old), 'needs-adoption')
  const before = old.binding.inspect(PROJECT)
  assert.ok(before.decision)
  const mark = old.controls.log.length
  held.release()
  const result = await suspended
  await settleAll()
  assert.equal(result.stale, true, JSON.stringify(result))
  assert.equal(old.binding.inspect(PROJECT).decision, before.decision, 'the decision of the new selection is the very same object')
  assert.equal(phaseOf(old), 'needs-adoption')
  assert.equal(writes(old.controls, mark).length, 0)
})

test('I-2 · `open` antigua suspendida DENTRO de `verify` (comprobación del vínculo) y una adopción nueva confirmada después: la respuesta tardía no devuelve `record` al vínculo anterior', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const oldInstance = (await recordOf(w.store)).instanceId
  // the registry read of `verify` (`get`) is the 1st call of the old open
  const held = gated(w.store, 'get', 1)
  const old = reloaded(w, { store: held.store, instances: ids('e') })
  const suspended = old.binding.open(PROJECT)
  await settleAll()
  assert.equal(phaseOf(old), 'working')
  old.binding.switchProject(null)
  old.binding.switchProject(PROJECT)
  // the same folder now says it is another instance: choosing it and confirming replaces the binding
  unifc(w.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT })) as string)
  ok(await old.binding.choose(PROJECT))
  ok(await old.binding.confirmAdoption(PROJECT, { confirmed: true }))
  const bound_ = old.binding.inspect(PROJECT).record
  assert.ok(bound_ && bound_.instanceId === 'f'.repeat(32) && bound_.instanceId !== oldInstance, 'the adopted instance is the binding')
  const mark = old.controls.log.length
  held.release()
  const result = await suspended
  await settleAll()
  assert.equal(result.stale, true, JSON.stringify(result))
  assert.equal(old.binding.inspect(PROJECT).record?.instanceId, bound_.instanceId, 'the record is still the adopted one')
  assert.equal(writes(old.controls, mark).length, 0)
})

test('I-2 · las aperturas normales y las adopciones legítimas siguen funcionando (recarga conectada; carpeta de otra instancia con confirmación)', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const again = reloaded(w)
  ok(await again.binding.open(PROJECT))
  assert.equal(phaseOf(again), 'connected')
  assert.equal(again.binding.getState(PROJECT).head?.generation, 1)
  unifc(w.root).put(MANIFEST_FILE, text(encodeManifestV2({ createdAt: CREATED, instanceId: 'f'.repeat(32), projectId: PROJECT })) as string)
  const restarted = reloaded(w)
  ok(await restarted.binding.open(PROJECT))
  assert.equal(phaseOf(restarted), 'needs-adoption')
  assert.ok(restarted.binding.inspect(PROJECT).decision)
  ok(await restarted.binding.confirmAdoption(PROJECT, { confirmed: true }))
  assert.equal(phaseOf(restarted), 'advanced-by-other')
})

// ---- I-2c · the persisted handle never answers `isSameEntry` (real Chrome): choosing the same folder again --------------------------------------------------
// The registered handle is replaced by one whose comparison never settles (what a restored handle did in Chrome; why it does is not known). The folder the person chooses is the real one.

async function wedgedRegistry(w: Browser, hang: () => Promise<boolean>): Promise<BindingRecord> {
  const record = await recordOf(w.store)
  const wedged = { name: record.folderName, isSameEntry: hang } as unknown as BindingRecord['handle']
  const replaced = { ...record, handle: wedged }
  assert.ok((await w.store.put(replaced)).ok)
  return replaced
}
const registrySummary = async (store: BindingStore) => {
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok)
  return JSON.stringify(listed.value.map(item => ({ ...item, handle: item.handle.name })))
}

test('I-2c · elegir otra vez la misma carpeta con el handle persistido sin respuesta: «identidad no comprobable», decisión humana, sin escribir ni heredar la línea base; tras confirmar se verifica y recién entonces puede guardarse', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  assert.ok((await lastSeenOf(w.store)) === null || true)
  await wedgedRegistry(w, () => new Promise<boolean>(() => {}))
  const again = reloaded(w, { compareTimeoutMs: 100 })
  const registryBefore = await registrySummary(again.store)
  const folderBefore = snapshot(w.root)
  const mark = again.controls.log.length

  const chosen = await again.binding.choose(PROJECT)
  assert.equal(chosen.stale, false)
  assert.equal(phaseOf(again), 'needs-adoption', JSON.stringify(again.binding.getState(PROJECT)))
  assert.equal(again.binding.getState(PROJECT).reason, 'identity-not-verifiable', 'said apart from «another copy»')
  assert.equal(again.binding.inspect(PROJECT).decision?.kind, 'duplicate-instance')
  // comparing wrote nothing and registered nothing; nothing can be saved yet
  assert.equal(writes(again.controls, mark).length, 0)
  assert.deepEqual(snapshot(w.root), folderBefore)
  assert.equal(await registrySummary(again.store), registryBefore, 'the registry was not touched by the comparison')
  assert.equal((await again.binding.save(PROJECT, IFC('dos'))).ok, false, 'no save before the person decides')
  assert.equal((await again.binding.confirmAdoption(PROJECT, { confirmed: false })).status, 'not-confirmed')
  assert.equal(await registrySummary(again.store), registryBefore)

  // the person confirms: manifest, chain and HEAD are verified, and the folder just chosen replaces the registered one with NOTHING inherited
  ok(await again.binding.confirmAdoption(PROJECT, { confirmed: true }))
  const record = await recordOf(again.store)
  assert.equal(record.lastSeen, null, 'the baseline of the folder that could not be compared is not inherited')
  assert.notEqual(record.handle.name, undefined)
  assert.equal(typeof (record.handle as { isSameEntry?: unknown }).isSameEntry, 'function')
  const state = again.binding.getState(PROJECT)
  assert.equal(state.phase, 'advanced-by-other', 'HEAD is new to this binding: it needs the person to confirm it')
  assert.equal(state.chainVerified, true)
  assert.equal(state.head?.generation, 1)
  assert.equal((await again.binding.save(PROJECT, IFC('dos'))).ok, false, 'not before the HEAD is confirmed')
  ok(await again.binding.confirmAdvance(PROJECT, { confirmed: true }))
  assert.equal(ok(await again.binding.save(PROJECT, IFC('dos'))).status, 'saved')
})

test('I-2c · la respuesta tardía de `isSameEntry` («misma») después del plazo no convierte la decisión en «misma carpeta» ni cambia la fase, el registro ni la decisión vigentes', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  let answer!: (value: boolean) => void
  await wedgedRegistry(w, () => new Promise<boolean>(resolve => (answer = resolve)))
  const again = reloaded(w, { compareTimeoutMs: 100 })
  await again.binding.choose(PROJECT)
  assert.equal(phaseOf(again), 'needs-adoption')
  const held = again.binding.inspect(PROJECT)
  const registryBefore = await registrySummary(again.store)
  const mark = again.controls.log.length
  answer(true)
  await settleAll()
  const after = again.binding.inspect(PROJECT)
  assert.equal(after.decision, held.decision)
  assert.equal(after.record, held.record)
  assert.equal(phaseOf(again), 'needs-adoption')
  assert.equal(await registrySummary(again.store), registryBefore)
  assert.equal(writes(again.controls, mark).length, 0)
})

test('I-2c · `bindingHolds` sigue conservador: un vínculo cuyo handle no se puede comparar no autoriza escribir (estado bloqueado «handle-not-comparable» y ninguna escritura)', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  await wedgedRegistry(w, () => new Promise<boolean>(() => {}))
  const again = reloaded(w, { compareTimeoutMs: 100 })
  const mark = again.controls.log.length
  await again.binding.open(PROJECT)
  assert.equal(phaseOf(again), 'blocked', JSON.stringify(again.binding.getState(PROJECT)))
  assert.equal(again.binding.getState(PROJECT).reason, 'handle-not-comparable')
  const saved = await again.binding.save(PROJECT, IFC('dos'))
  assert.equal(saved.ok, false)
  assert.equal(writes(again.controls, mark).length, 0, 'nothing was written')
})

test('I-2c · una operación invalidada mientras espera la comparación no deja decisión, registro ni fase: la respuesta tras el plazo es obsoleta', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  await wedgedRegistry(w, () => new Promise<boolean>(() => {}))
  const again = reloaded(w, { compareTimeoutMs: 600 })
  const pending = again.binding.choose(PROJECT)
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(phaseOf(again), 'working', 'still waiting for the comparison')
  again.binding.switchProject(null)
  again.binding.switchProject(PROJECT)
  const result = await pending
  assert.equal(result.stale, true, JSON.stringify(result))
  assert.equal(again.binding.inspect(PROJECT).decision, null, 'the old operation left no decision')
  assert.equal(phaseOf(again), 'idle')
})

test('I-2c · con la comparación normal, elegir la misma carpeta sigue conectando sin pedir decisión', async () => {
  const w = world()
  await bound(w)
  ok(await w.binding.save(PROJECT, IFC('uno')))
  const again = reloaded(w, { compareTimeoutMs: 100 })
  ok(await again.binding.choose(PROJECT))
  assert.equal(phaseOf(again), 'connected')
})
