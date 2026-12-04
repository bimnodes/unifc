import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeDir, asDir, bytes, userActivation, type Faults } from '../folderFakeFs.ts'
import type { DirHandle } from '../folderAccess.ts'
import { createMemoryBindingStore, type BindingStore } from '../binding/bindingStore.ts'
import { createFolderBinding, type FolderBinding } from '../binding/folderBinding.ts'
import type { StorageAdapter } from '../storage/contract.ts'
import { createFsaAdapter } from '../storage/fsaAdapter.ts'
import { memoryLocks } from '../storage/locks.ts'
import { sha256 } from '../storage/sha256.ts'
import type { VersionSource } from '../../projectSetup/versionSource.ts'
import { MAX_VERSION_BYTES, createVersions, judgeAttempt, noticeOfFailure, type Versions } from './versions.ts'
import { experimentalTexts } from './locales/index.ts'
import { cardView, noticeKeys, type ButtonId } from './messages.ts'

// P1-04f-3 · F03-F11 y F19-F23 a nivel de integración: el controlador REAL (`createFolderBinding`) sobre una carpeta simulada con el mismo contrato de handle, y el módulo de
// versiones (`versions.ts`) encima. Lo que se comprueba es lo que el plan §5 promete: qué se guarda, qué se considera guardado y qué nunca se da por guardado.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const CREATED = '2026-11-19T10:00:00.000Z'
// The hashes of the chain (crypto.subtle.digest) run on another thread, so how long they take depends on how busy the machine is: a fixed number of turns is not enough to wait for them.
// They are counted here, in this file only, so that `flush` can wait until none is running.
let hashing = 0
const subtle = globalThis.crypto?.subtle
if (subtle) {
  const digest = subtle.digest.bind(subtle)
  subtle.digest = ((...args: Parameters<SubtleCrypto['digest']>) => {
    hashing++
    return digest(...args).finally(() => hashing--)
  }) as SubtleCrypto['digest']
}
// Turns of the event loop until nothing is left to run: 6 turns with no hash in flight at the end (a hash that ends starts the next step, which may start another)
const flush = async () => {
  for (let round = 0; round < 400; round++) {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0))
    if (hashing === 0) return
  }
}
// Waits (bounded, about a second) until `read()` gives `wanted`; for a state that is reached after the chain is verified, which on a loaded machine takes more turns than `flush` gives.
// It never hides a wrong state: when the time is up the caller's assert still fails with the value that was read.
const until = async (read: () => unknown, wanted: unknown) => {
  for (let tries = 0; tries < 200 && read() !== wanted; tries++) await new Promise(resolve => setTimeout(resolve, 5))
}

interface Op {
  index: number
  name: string
  path: string
}
interface Controls {
  log: Op[]
  hook?: (op: Op) => void | Promise<void>
}
function adapterFactory(controls: Controls) {
  return (dir: DirHandle): StorageAdapter => {
    const inner = createFsaAdapter(dir)
    const wrap = (name: string) => async (...args: unknown[]) => {
      const op: Op = { index: controls.log.length + 1, name, path: String(args[0]) }
      controls.log.push(op)
      await controls.hook?.(op)
      return ((inner as never)[name] as (...a: unknown[]) => unknown)(...args)
    }
    return { capabilities: inner.capabilities, read: wrap('read'), size: wrap('size'), exists: wrap('exists'), list: wrap('list'), writeAtomic: wrap('writeAtomic'), createIfAbsent: wrap('createIfAbsent') } as unknown as StorageAdapter
  }
}

// A registry that says whether it is durable (the resilient one is, with IndexedDB; the flag stands for «IndexedDB fails»)
function registry(flag: { durable: boolean }, clientId: string): BindingStore {
  const memory = createMemoryBindingStore({ newId: () => clientId })
  return { ...memory, kind: 'resilient', durable: true, status: () => ({ kind: 'indexeddb', durable: flag.durable, degraded: !flag.durable, reason: flag.durable ? null : 'unavailable' }) } as unknown as BindingStore
}

interface World {
  root: FakeDir
  faults: Faults
  controls: Controls
  flag: { durable: boolean }
  store: BindingStore
  binding: FolderBinding
  saves: number
  // Calls to `pickFolder` (the folder dialog) and to `open` (what recovers a registered binding), counted
  picks: number
  opens: number
  versions: Versions
  clientId: string
}

let counter = 0
function world(options: { root?: FakeDir; faults?: Faults; clientId?: string; store?: BindingStore; flag?: { durable: boolean }; hash?: (bytes: Uint8Array) => Promise<string>; instance?: string; schedule?: (run: () => void, ms: number) => () => void } = {}): World {
  const faults = options.faults ?? {}
  const root = options.root ?? new FakeDir('elegida', faults)
  const controls: Controls = { log: [] }
  const flag = options.flag ?? { durable: true }
  const clientId = options.clientId ?? 'c1'.repeat(16)
  const store = options.store ?? registry(flag, clientId)
  const real = createFolderBinding({
    store,
    locks: memoryLocks(),
    canPick: () => true,
    pickFolder: async () => (w.picks++, { ok: true, root: asDir(root) }),
    createAdapter: adapterFactory(controls),
    now: () => CREATED,
    newInstanceId: () => options.instance ?? `a${(++counter).toString(16).padStart(31, '0')}`,
    appVersion: 'test',
  })
  const w = { root, faults, controls, flag, store, saves: 0, picks: 0, opens: 0, clientId } as World
  // The controller as the module sees it, counting the calls to `save`
  w.binding = { ...real, save: (projectId: string, data: Uint8Array) => (w.saves++, real.save(projectId, data)), open: (projectId: string) => (w.opens++, real.open(projectId)) } as FolderBinding
  w.versions = createVersions({ binding: w.binding, store, hash: options.hash, schedule: options.schedule })
  return w
}

// An editor: its content, its edition, and a source that composes the CURRENT values when asked (never an old closure)
function editor(options: { projectId?: string; sessionId?: string; canCompose?: boolean; native?: boolean } = {}) {
  const state = { content: 'A', edition: 1, composed: 0, sourceSize: 10 }
  const source: VersionSource = {
    sessionId: options.sessionId ?? 's1',
    projectId: options.projectId ?? PROJECT,
    canCompose: options.canCompose ?? true,
    get edition() {
      return state.edition
    },
    sourceSize: () => state.sourceSize,
    compose: () => {
      state.composed++
      return { data: bytes(`IFC ${state.content}`), native: options.native ?? true, edition: state.edition }
    },
  }
  return {
    source,
    state,
    edit(content: string) {
      state.content = content
      state.edition++
    },
  }
}

async function ready(options: Parameters<typeof world>[0] = {}, editorOptions: Parameters<typeof editor>[0] = {}) {
  const w = world(options)
  const e = editor(editorOptions)
  w.versions.activate(e.source)
  await flush()
  return { w, e }
}
async function linked(options: Parameters<typeof world>[0] = {}, editorOptions: Parameters<typeof editor>[0] = {}) {
  const made = await ready(options, editorOptions)
  const chosen = await made.w.versions.choose(made.e.source)
  assert.equal(chosen?.ok, true, JSON.stringify(chosen))
  assert.equal(made.w.binding.getState(made.e.source.projectId).phase, 'connected')
  return made
}
const view = (w: World, e: { source: VersionSource }) => w.versions.describe(e.source, true)
const buttons = (w: World, e: { source: VersionSource }): ButtonId[] => view(w, e).view.buttons.map(item => item.id)
const enabled = (w: World, e: { source: VersionSource }): ButtonId[] =>
  view(w, e)
    .view.buttons.filter(item => !item.disabled)
    .map(item => item.id)
const noticeOf = (w: World, e: { source: VersionSource }) => view(w, e).entry.notice?.key ?? null
const attemptOf = (w: World, e: { source: VersionSource }) => view(w, e).entry.attempt

// What the folder holds: every version of the chain, from the diagnosis (read only)
async function chain(w: World, projectId = PROJECT) {
  const diagnosed = await w.binding.diagnose(projectId, { mode: 'chain' })
  assert.ok(diagnosed.ok && diagnosed.report, JSON.stringify(diagnosed.status))
  return diagnosed.report
}
function snapshotOf(dir: FakeDir, prefix = ''): string[] {
  const out: string[] = []
  for (const [name, child] of [...dir.children].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (child instanceof FakeDir) out.push(`${prefix}${name}/`, ...snapshotOf(child, `${prefix}${name}/`))
    else out.push(`${prefix}${name} = ${new TextDecoder().decode((child as { content: Uint8Array }).content)}`)
  }
  return out
}
// The HEAD is published and the permission goes away right after: the save cannot be verified (a real `unknown`)
function makeUnknown(w: World): () => void {
  const dir = w.root.children.get('unifc') as FakeDir
  let flipped = false
  const start = w.controls.log.length
  w.controls.hook = op => {
    if (flipped) return
    if (w.controls.log.some(item => item.index > start && item.name === 'writeAtomic' && /HEAD\./.test(item.path) && item.index < op.index)) {
      flipped = true
      w.faults.denyAccess = true
      dir.setPermission('denied', 'denied')
    }
  }
  return () => {
    w.controls.hook = undefined
    w.faults.denyAccess = false
    dir.setPermission('granted', 'granted')
  }
}

// ---- F03, F04: what is saved ---------------------------------------------------------------------------------------------------------------

test('F03 · «Guardar versión» guarda EXACTAMENTE los bytes que compone el editor (el hash leído de la carpeta es el del snapshot) y una sola composición por pulsación', async () => {
  const { w, e } = await linked()
  assert.deepEqual(enabled(w, e).includes('saveVersion'), true)
  await w.versions.saveVersion(e.source)
  assert.equal(e.state.composed, 1, 'one composition per click')
  const report = await chain(w)
  const last = report.versions[report.versions.length - 1]
  assert.equal(last.ifc.hash, await sha256(bytes('IFC A')))
  assert.equal(last.ifc.size, bytes('IFC A').length)
  assert.equal(noticeOf(w, e), 'saved')
  assert.equal(w.saves, 1)
})

test('F04 · lo que hay en el editor en el momento del clic es lo que se guarda (lecturas actuales), y lo editado DURANTE la escritura no se marca como guardado', async () => {
  const { w, e } = await linked()
  e.edit('B')
  await w.versions.saveVersion(e.source)
  let report = await chain(w)
  assert.equal(report.versions[report.versions.length - 1].ifc.hash, await sha256(bytes('IFC B')))
  assert.equal(view(w, e).view.lines.some(line => line.key === 'folderStore.version.saved'), true)

  // an edit while the write is running: the baseline carries the edition of the SNAPSHOT, so it is still «pending»
  const during = Promise.resolve(w.versions.saveVersion(e.source))
  e.edit('C')
  await during
  report = await chain(w)
  assert.equal(report.versions[report.versions.length - 1].ifc.hash, await sha256(bytes('IFC B')), 'what was edited after the click is not in the version')
  assert.equal(attemptOf(w, e)?.state, 'unchanged' /* B again: the same bytes */)
  assert.equal(view(w, e).view.lines.some(line => line.key === 'folderStore.version.pending'), true, 'C is still pending')
  assert.equal(enabled(w, e).includes('saveVersion'), true)
})

// ---- F05: repetition ----------------------------------------------------------------------------------------------------------------------

test('F05 · sin cambios en el editor el botón queda deshabilitado (D21); los mismos bytes con otra edición dan `unchanged`; con cambios, una versión nueva', async () => {
  const { w, e } = await linked()
  await w.versions.saveVersion(e.source)
  assert.equal(enabled(w, e).includes('saveVersion'), false, 'nothing new: disabled')
  assert.equal(buttons(w, e).includes('saveVersion'), true)
  // The edition moved but the bytes are the same (deterministic composition): the version store answers `unchanged`
  e.edit('A')
  await w.versions.saveVersion(e.source)
  assert.equal(noticeOf(w, e), 'unchanged')
  assert.equal(w.saves, 2)
  assert.equal((await chain(w)).versions.length, 1, 'no second version was created')
  e.edit('B')
  await w.versions.saveVersion(e.source)
  assert.equal(noticeOf(w, e), 'saved')
  assert.equal((await chain(w)).versions.length, 2)
})

test('F05 · reintentar los MISMOS bytes tras `unknown` no crea una versión duplicada (`unchanged` si ya se había publicado)', async () => {
  const { w, e } = await linked()
  const undo = makeUnknown(w)
  await w.versions.saveVersion(e.source)
  assert.equal(noticeOf(w, e), 'unknown')
  undo()
  assert.equal(attemptOf(w, e)?.state, 'unresolved')
  // Published meanwhile: the check finds it and nothing more is written
  await w.versions.checkAttempt(e.source)
  assert.equal(attemptOf(w, e)?.state, 'published')
  assert.equal((await chain(w)).versions.length, 1)
  assert.equal(w.saves, 1, 'the check wrote nothing')
})

// ---- F06, F22: another project, session or binding while saving -------------------------------------------------------------------------

test('F06 · con el SHA-256 retrasado, un cambio de proyecto descarta el intento: no se llama a `binding.save()`, no se escribe nada y los bytes se liberan', async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => (release = resolve))
  const { w, e } = await linked({ hash: async data => (await gate, sha256(data)) })
  const before = snapshotOf(w.root)
  const pending = w.versions.saveVersion(e.source)
  assert.equal(attemptOf(w, e)?.state, 'running')
  // the person moves to another project before the hash is done
  w.versions.activate({ sessionId: 's1', projectId: OTHER })
  release()
  await pending
  assert.equal(w.saves, 0, 'binding.save() was never called')
  assert.deepEqual(snapshotOf(w.root), before, 'nothing reached the folder')
  assert.equal(w.versions.entry(PROJECT, 's1').attempt?.state, 'discarded')
  assert.equal(w.versions.entry(PROJECT, 's1').attempt?.bytes, null, 'the bytes were released')
  assert.equal(w.versions.entry(PROJECT, 's1').baseline, null)
})

test('F06 · lo mismo con otra SESIÓN del editor y con otro VÍNCULO: no se llama a `binding.save()`', async () => {
  for (const variant of ['session', 'binding'] as const) {
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => (release = resolve))
    const { w, e } = await linked({ hash: async data => (await gate, sha256(data)) })
    const pending = w.versions.saveVersion(e.source)
    if (variant === 'session') w.versions.activate({ sessionId: 's2', projectId: PROJECT })
    else {
      // the binding in force is replaced by another one (a new `boundAt`)
      const listed = await w.store.listByProject(PROJECT)
      assert.ok(listed.ok)
      await w.store.put({ ...listed.value[0], boundAt: '2030-01-01T00:00:00.000Z' })
      await w.binding.open(PROJECT)
    }
    release()
    await pending
    assert.equal(w.saves, 0, variant)
    assert.equal(w.versions.entry(PROJECT, variant === 'session' ? 's2' : 's1').baseline, null, variant)
  }
})

test('F06 / F10 · un resultado obsoleto (`stale`) no se pinta ni mueve la línea base, aunque sea `saved`', async () => {
  const { w, e } = await linked()
  // The project changes while the version is being written: the controller answers `stale: true`
  let switched = false
  w.controls.hook = op => {
    if (!switched && op.name === 'createIfAbsent') {
      switched = true
      w.binding.switchProject(OTHER)
    }
  }
  await w.versions.saveVersion(e.source)
  w.controls.hook = undefined
  const entry = view(w, e).entry
  assert.equal(entry.baseline, null, 'no baseline moved')
  assert.equal(entry.notice, null, 'nothing shown')
  assert.equal(entry.attempt?.state, 'unresolved', 'same project and binding: it is checked, never inferred')
  assert.notEqual(entry.attempt?.bytes, null, 'the bytes stay for a possible retry')
})

test('F22 · cambiar de sección no desmonta nada; desmontar y montar de nuevo la tarjeta recupera estado e intento; salir del editor deja un intento que ninguna sesión posterior aplica', async () => {
  const { w, e } = await linked()
  const undo = makeUnknown(w)
  await w.versions.saveVersion(e.source)
  undo()
  assert.equal(attemptOf(w, e)?.state, 'unresolved')
  // unmount and mount again (same session): found as it was
  const leave = w.versions.activate(e.source)
  leave()
  w.versions.activate(e.source)
  await flush()
  assert.equal(attemptOf(w, e)?.state, 'unresolved')
  // another session of the editor: nothing of the earlier one is reused and the bytes are dropped
  const next = editor({ sessionId: 's2' })
  w.versions.activate(next.source)
  assert.equal(w.versions.entry(PROJECT, 's2').attempt, null)
  assert.equal(w.versions.entry(PROJECT, 's2').baseline, null)
  assert.equal(w.versions.entry(PROJECT, 's1').attempt, null, 'the old session\'s entry (and its bytes) is gone')
})

test('F06 / F22 · un resultado asíncrono de la sesión A no toca la entrada de la sesión B del mismo proyecto (ni línea base, ni intento, ni estado)', async () => {
  for (const op of ['check', 'planMigration'] as const) {
    const { w, e } = await linked()
    let release: () => void = () => {}
    const gate = new Promise<void>(resolve => (release = resolve))
    const real = { open: w.binding.open, previewMigration: w.binding.previewMigration }
    w.binding.open = async projectId => (await gate, real.open(projectId))
    w.binding.previewMigration = async projectId => (await gate, real.previewMigration(projectId))
    // A starts an asynchronous operation …
    const pending = op === 'check' ? w.versions.check(e.source) : w.versions.planMigration(e.source)
    assert.ok(pending, op)
    // … B (same project) becomes current and builds its own state
    const b = editor({ sessionId: 's2' })
    w.versions.activate(b.source)
    await flush()
    await w.versions.saveVersion(b.source)
    w.versions.askNew(b.source, true)
    const mine = w.versions.entry(PROJECT, 's2')
    assert.ok(mine.baseline && mine.attempt, op)
    const saves = w.saves
    const snapshot = JSON.stringify(mine)
    // … A completes
    release()
    await pending
    await flush()
    assert.equal(JSON.stringify(w.versions.entry(PROJECT, 's2')), snapshot, `${op}: B's baseline, attempt and state intact`)
    assert.notEqual(noticeOf(w, b), 'checked', op)
    assert.equal(w.versions.entry(PROJECT, 's1').notice, null, `${op}: nothing of A is shown`)
    assert.equal(w.versions.entry(PROJECT, 's1').baseline, null, op)
    assert.equal(w.saves, saves, op)
    w.binding.open = real.open
    w.binding.previewMigration = real.previewMigration
  }
})

// ---- F07: permissions ---------------------------------------------------------------------------------------------------------------------

test('F07 · «Reconectar» conserva el gesto (sin ningún await previo) y un permiso denegado no se vuelve a pedir solo', async () => {
  const first = await linked()
  const dir = first.w.root.children.get('unifc') as FakeDir
  dir.setPermission('prompt', 'granted')
  dir.requiresGesture = true
  // The same browser after a reload: a new controller over the same registry
  const w = world({ root: first.w.root, faults: first.w.faults, store: first.w.store, flag: first.w.flag })
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  await w.binding.open(PROJECT)
  assert.equal(w.binding.getState(PROJECT).phase, 'needs-permission')
  assert.deepEqual(buttons(w, e).slice(0, 1), ['reconnect'])
  dir.permissionCalls.length = 0
  userActivation.active = true
  const pending = w.versions.reconnect(e.source)
  userActivation.active = false
  const result = await pending
  assert.deepEqual(dir.permissionCalls.slice(0, 1), ['request'])
  assert.equal(dir.permissionCalls.includes('request-without-gesture'), false)
  assert.equal(result?.ok, true)

  // refused: no automatic retry
  dir.setPermission('prompt', 'denied')
  const again = world({ root: first.w.root, faults: first.w.faults, store: first.w.store, flag: first.w.flag })
  again.versions.activate(e.source)
  await flush()
  await again.binding.open(PROJECT)
  userActivation.active = true
  const denied = again.versions.reconnect(e.source)
  userActivation.active = false
  assert.equal((await denied)?.status, 'denied')
  const requests = () => dir.permissionCalls.filter(call => call === 'request').length
  const asked = requests()
  for (let i = 0; i < 3; i++) await again.binding.open(PROJECT)
  assert.equal(requests(), asked, 'nothing asks again by itself')
  assert.equal(buttons(again, e).includes('chooseOther'), true)
})

test('F07 · un permiso revocado antes de escribir da `denied` y no se escribe nada ni se mueve la línea base', async () => {
  const { w, e } = await linked()
  const dir = w.root.children.get('unifc') as FakeDir
  dir.setPermission('denied', 'denied')
  const before = snapshotOf(w.root)
  await w.versions.saveVersion(e.source)
  assert.equal(noticeOf(w, e), 'permissionDenied')
  assert.deepEqual(snapshotOf(w.root), before)
  assert.equal(view(w, e).entry.baseline, null)
  assert.equal(attemptOf(w, e)?.state, 'discarded')
})

// ---- F08: adoption and migration --------------------------------------------------------------------------------------------------------

test('F08 · la migración exige el identificador del plan que se muestra, y sin confirmar no se escribe', async () => {
  const faults: Faults = {}
  const root = new FakeDir('elegida', faults)
  // A format 1 folder, as P1-03 leaves it
  const { prepareProjectFolder } = await import('../folderAccess.ts')
  const prepared = await prepareProjectFolder(asDir(root))
  assert.ok(prepared.ok)
  const { w, e } = await ready({ root, faults })
  const before = snapshotOf(root)
  await w.versions.choose(e.source)
  assert.equal(w.binding.getState(PROJECT).phase, 'needs-migration')
  assert.deepEqual(snapshotOf(root), before, 'choosing wrote nothing')
  assert.deepEqual(buttons(w, e).slice(0, 1), ['planMigration'])
  await w.versions.planMigration(e.source)
  assert.deepEqual(snapshotOf(root), before, 'the plan wrote nothing')
  const shown = view(w, e).entry.plan
  assert.ok(shown && shown.migrationId.length > 0)
  assert.equal(buttons(w, e).includes('confirmMigration'), true)
  // a different identifier is refused by the controller; the one shown is accepted
  const wrong = await w.binding.confirmMigration(PROJECT, { confirmed: 'not-the-plan' })
  assert.equal(wrong.ok, false)
  assert.deepEqual(snapshotOf(root), before)
  const done = await w.versions.confirmMigration(e.source)
  assert.equal(done?.ok, true, JSON.stringify(done))
  assert.equal(w.binding.getState(PROJECT).phase, 'connected')
})

test('F08 · la adopción es explícita: sin confirmar no se vincula ni se escribe', async () => {
  const first = await linked()
  // Another browser (another registry) finds the folder: it must be adopted explicitly
  const other = world({ root: first.w.root, faults: first.w.faults, clientId: 'd2'.repeat(16) })
  const e = editor()
  other.versions.activate(e.source)
  await flush()
  const before = snapshotOf(first.w.root)
  await other.versions.choose(e.source)
  assert.equal(other.binding.getState(PROJECT).phase, 'needs-adoption', JSON.stringify(other.binding.getState(PROJECT)))
  assert.deepEqual(snapshotOf(first.w.root), before, 'nothing written before the confirmation')
  assert.deepEqual(buttons(other, e).slice(0, 2), ['adopt', 'chooseOther'])
  const adopted = await other.versions.adopt(e.source)
  assert.equal(adopted?.ok, true, JSON.stringify(adopted))
})

// ---- F09: advanced by another writer ------------------------------------------------------------------------------------------------------

test('F09 · `advanced-by-other`: sin confirmar no hay «Guardar versión»; la confirmación está ligada al commit y si HEAD cambia queda anulada sin escribir', async () => {
  const first = await linked()
  await first.w.versions.saveVersion(first.e.source)
  // another writer (another browser) saves a version in the same folder
  const other = world({ root: first.w.root, faults: first.w.faults, clientId: 'd2'.repeat(16) })
  const eo = editor()
  other.versions.activate(eo.source)
  await flush()
  await other.versions.choose(eo.source)
  await other.versions.adopt(eo.source)
  await other.versions.confirmAdvance(eo.source)
  eo.edit('OTRO')
  await other.versions.saveVersion(eo.source)
  assert.equal(noticeOf(other, eo), 'saved')

  // the first browser opens again: HEAD moved by another writer
  await first.w.versions.check(first.e.source)
  assert.equal(first.w.binding.getState(PROJECT).phase, 'advanced-by-other')
  assert.equal(buttons(first.w, first.e).includes('saveVersion'), false, 'no save button before the confirmation')
  assert.equal(buttons(first.w, first.e).includes('confirmAdvance'), true)
  first.e.edit('B')
  const refused = await first.w.versions.saveVersion(first.e.source)
  assert.equal(refused, null)
  assert.equal(noticeOf(first.w, first.e), 'advancedByOther')

  await first.w.versions.confirmAdvance(first.e.source)
  assert.equal(buttons(first.w, first.e).includes('saveVersion'), true)
  assert.equal(first.w.versions.describe(first.e.source, true).view.lines.some(line => line.key === 'folderStore.version.pending'), true, 'HEAD moved by another writer: the baseline is void (F19)')
  // the other writer moves HEAD again after the confirmation: the confirmation is void and nothing is written
  eo.edit('OTRO 2')
  await other.versions.saveVersion(eo.source)
  assert.equal(noticeOf(other, eo), 'saved')
  const before = (await chain(first.w)).versions.length
  await first.w.versions.saveVersion(first.e.source)
  assert.equal(noticeOf(first.w, first.e), 'advancedByOther')
  assert.equal((await chain(first.w)).versions.length, before, 'nothing was written')
})

test('M-F7 · `advanced-by-other` ofrece «Elegir otra carpeta» antes y después de confirmar HEAD, respeta ocupado e intento pendiente y la tarjeta lo llama directo desde el gesto', () => {
  const empty = { sessionId: 's', baseline: null, attempt: null, notice: null, plan: null, confirmingNew: false, checking: false, recovery: null }
  const state = { phase: 'advanced-by-other', operation: null, folderName: 'obra', instanceId: null, reason: null, blockers: [], head: null, advance: null, chainVerified: false, message: null } as const
  const base = { supported: true, projectId: PROJECT, canCompose: true, durable: true, state, baselineOk: false, entry: empty, interrupted: false }
  for (const confirmed of [false, true]) {
    const shown = cardView({ ...base, hasConfirmation: confirmed })
    const other = shown.buttons.filter(item => item.id === 'chooseOther')
    assert.equal(other.length, 1, `confirmed=${confirmed}`)
    assert.equal(other[0].disabled, false)
    assert.equal(shown.buttons.some(item => item.id === 'confirmAdvance'), !confirmed, 'the confirmation flow is unchanged')
    assert.equal(shown.buttons.some(item => item.id === 'saveVersion'), confirmed)
    // busy: shown but disabled
    const busy = cardView({ ...base, hasConfirmation: confirmed, entry: { ...empty, checking: true } })
    assert.equal(busy.buttons.find(item => item.id === 'chooseOther')?.disabled, true)
    // pending attempt: still offered and enabled (same as `connected`), the save buttons stay governed by the attempt
    const pending = cardView({ ...base, hasConfirmation: confirmed, entry: { ...empty, attempt: { state: 'unresolved' } as never } })
    assert.equal(pending.buttons.find(item => item.id === 'chooseOther')?.disabled, false)
    assert.equal(pending.buttons.some(item => item.id === 'saveVersion'), false)
  }
})

test('M-F7 · en un `advanced-by-other` real (sin y con confirmación) «Elegir otra carpeta» abre el selector dentro del clic, sin esperar nada', async () => {
  const first = await linked()
  await first.w.versions.saveVersion(first.e.source)
  const other = world({ root: first.w.root, faults: first.w.faults, clientId: 'd2'.repeat(16) })
  const eo = editor()
  other.versions.activate(eo.source)
  await flush()
  await other.versions.choose(eo.source)
  await other.versions.adopt(eo.source)
  await other.versions.confirmAdvance(eo.source)
  eo.edit('OTRO')
  await other.versions.saveVersion(eo.source)
  await first.w.versions.check(first.e.source)
  assert.equal(first.w.binding.getState(PROJECT).phase, 'advanced-by-other')
  for (const confirmed of [false, true]) {
    if (confirmed) await first.w.versions.confirmAdvance(first.e.source)
    assert.equal(buttons(first.w, first.e).includes('chooseOther'), true, `confirmed=${confirmed}`)
    const before = first.w.picks
    const pending = click(() => first.w.versions.choose(first.e.source))
    assert.equal(first.w.picks, before + 1, 'the dialog opened synchronously, inside the click')
    await pending
    if (confirmed) break
    await first.w.versions.check(first.e.source)
    assert.equal(first.w.binding.getState(PROJECT).phase, 'advanced-by-other')
  }
})

// ---- F10: the table of results ------------------------------------------------------------------------------------------------------------------

test('F10 · ningún resultado distinto de `saved`/`unchanged` verificado y no obsoleto muestra éxito', () => {
  const failures = ['unknown', 'conflict', 'head-moved', 'needs-confirmation', 'denied', 'needs-permission', 'blocked', 'not-ready', 'too-large', 'aborted', 'not-saved', 'failed', 'busy', 'store-unavailable']
  for (const status of failures) {
    const notice = noticeOfFailure({ status, code: null })
    assert.ok(!['saved', 'unchanged', 'savedRegistry', 'published'].includes(notice.key), status)
    assert.notEqual(notice.tone, 'ok', status)
  }
})

test('F10 · `unknown` deja el intento sin resolver con sus bytes, un aviso persistente y ninguna línea base; `blocked` y `failed` tampoco son éxito', async () => {
  const { w, e } = await linked()
  const undo = makeUnknown(w)
  await w.versions.saveVersion(e.source)
  undo()
  assert.equal(noticeOf(w, e), 'unknown')
  assert.equal(attemptOf(w, e)?.state, 'unresolved')
  assert.notEqual(attemptOf(w, e)?.bytes, null)
  assert.equal(view(w, e).entry.baseline, null)
  const lines = view(w, e).view.lines
  assert.equal(lines.some(line => line.key === 'folderStore.attempt.unresolved' && line.alert === true), true)
  assert.equal(enabled(w, e).includes('saveVersion'), false, 'the plain save button is replaced by the recovery actions')
  assert.equal(noticeKeys(view(w, e).entry.notice!).role, 'alert')
})

test('F10 · `ok` + `registry-not-updated`: guardada con aviso, y la línea base se mueve (la versión está verificada en la carpeta)', async () => {
  const { w, e } = await linked()
  // The registry refuses the update of `lastSeen` after the version was verified
  const originalPut = w.store.put.bind(w.store)
  w.store.put = async () => ({ ok: false, code: 'failed' })
  await w.versions.saveVersion(e.source)
  w.store.put = originalPut
  assert.equal(noticeOf(w, e), 'savedRegistry')
  assert.equal(view(w, e).entry.baseline !== null, true)
})

// ---- F11, F23: size, no project, huge files and the identifier ------------------------------------------------------------------------------

test('F11 / F23 · archivo muy grande o sin GlobalId: sin botones, `compose()` no se llama y el identificador es solo el de `versionSource`', async () => {
  for (const options of [{ projectId: '', canCompose: false }, { projectId: PROJECT, canCompose: false }]) {
    const { w, e } = await ready({}, options)
    const described = view(w, e)
    assert.equal(described.view.phase, 'no-project')
    assert.deepEqual(described.view.buttons, [])
    assert.equal(w.versions.saveVersion(e.source), null)
    assert.equal(e.state.composed, 0, 'never composed')
    assert.equal(w.saves, 0)
  }
  // an identifier that is not a valid project id is the same
  const invalid = await ready({}, { projectId: 'x'.repeat(200) })
  assert.equal(view(invalid.w, invalid.e).view.phase, 'no-project')
})

test('F11 · origen permitido cuyo snapshot resultante supera 50 MiB: se rechaza (`tooLarge`) tras componer; el controlador no recibe nada', async () => {
  const { w, e } = await linked()
  const huge = new Uint8Array(MAX_VERSION_BYTES + 1)
  const source: VersionSource = { ...e.source, compose: () => ({ data: huge, native: true, edition: 1 }) }
  assert.equal(w.versions.saveVersion(source), null)
  assert.equal(noticeOf(w, e), 'tooLarge')
  assert.equal(w.saves, 0)
})

test('F11 · D28: un IFC de origen de más de 50 MiB se rechaza ANTES de componer: `compose()` y `binding.save()` no se ejecutan y se informa del límite', async () => {
  const { w, e } = await linked()
  e.state.sourceSize = MAX_VERSION_BYTES + 1
  const before = e.state.composed
  assert.equal(w.versions.saveVersion(e.source), null)
  assert.equal(w.versions.saveNew(e.source), null)
  assert.equal(e.state.composed, before, 'compose() was not called')
  assert.equal(w.saves, 0, 'binding.save() was not called')
  assert.equal(noticeOf(w, e), 'tooLarge')
  assert.equal(attemptOf(w, e), null)
  // exactly at the limit is allowed
  e.state.sourceSize = MAX_VERSION_BYTES
  await w.versions.saveVersion(e.source)
  assert.equal(w.saves, 1)
})

test('F23 · `compose()` devuelve `null` y la tarjeta no ofrece guardar si el editor dice que no puede componer', async () => {
  const { w, e } = await linked()
  const source: VersionSource = { ...e.source, compose: () => null }
  assert.equal(w.versions.saveVersion(source), null)
  assert.equal(noticeOf(w, e), 'noProject')
  assert.equal(w.saves, 0)
})

// ---- F19: baseline and effective binding ---------------------------------------------------------------------------------------------------

test('F19 · primera versión, cambios del editor, otra sesión, HEAD movido: la línea base solo vale con las cuatro condiciones', async () => {
  const { w, e } = await linked()
  assert.equal(view(w, e).view.lines.some(line => line.key === 'folderStore.version.pending'), true, 'no baseline: pending')
  await w.versions.saveVersion(e.source)
  const has = (key: string) => view(w, e).view.lines.some(line => line.key === key)
  assert.equal(has('folderStore.version.saved'), true)
  assert.equal(view(w, e).entry.baseline?.edition, 1)
  e.edit('B')
  assert.equal(has('folderStore.version.pending'), true, 'the edition changed')
  // another session: the baseline is lost
  const next = editor({ sessionId: 's2' })
  w.versions.activate(next.source)
  assert.equal(w.versions.describe(next.source, true).view.lines.some(line => line.key === 'folderStore.version.pending'), true)
  assert.equal(w.versions.entry(PROJECT, 's2').baseline, null)
})

test('F19 · carpeta A → B sin cambios en el editor: pendiente en B; volver a A solo recupera si vínculo y HEAD coinciden (nunca se trasladan líneas base)', async () => {
  const faultsA: Faults = {}
  const rootA = new FakeDir('A', faultsA)
  const rootB = new FakeDir('B', faultsA)
  let target = rootA
  const flag = { durable: true }
  const store = registry(flag, 'c1'.repeat(16))
  const controls: Controls = { log: [] }
  let n = 0
  const real = createFolderBinding({ store, locks: memoryLocks(), canPick: () => true, pickFolder: async () => ({ ok: true, root: asDir(target) }), createAdapter: adapterFactory(controls), now: () => CREATED, newInstanceId: () => `a${(++n).toString(16).padStart(31, '0')}`, appVersion: 'test' })
  const versions = createVersions({ binding: real, store })
  const e = editor()
  versions.activate(e.source)
  await flush()
  await versions.choose(e.source)
  await versions.saveVersion(e.source)
  const pending = () => versions.describe(e.source, true).view.lines.some(line => line.key === 'folderStore.version.pending')
  assert.equal(pending(), false)
  const baselineA = versions.entry(PROJECT, 's1').baseline
  assert.ok(baselineA)
  // the person chooses another folder (B): replacing the binding in force needs an explicit adoption, and the baseline of A is not valid there
  target = rootB
  await versions.choose(e.source)
  assert.equal(real.getState(PROJECT).phase, 'needs-adoption', JSON.stringify(real.getState(PROJECT)))
  await versions.adopt(e.source)
  assert.equal(real.getState(PROJECT).phase, 'connected')
  assert.equal(pending(), true, 'pending in B although the editor did not change')
  // back to A: the binding in force is A's again (`boundAt` is kept for the same folder) and HEAD is still the verified commit: only then the baseline of A holds again
  target = rootA
  await versions.choose(e.source)
  await versions.adopt(e.source)
  assert.equal(real.getState(PROJECT).phase, 'connected')
  assert.equal(pending(), false, 'same binding and same HEAD as when it was verified')
  // ... and not when the editor changed meanwhile
  e.edit('B')
  assert.equal(pending(), true)
})

// ---- F20: the attempt protocol ----------------------------------------------------------------------------------------------------------------

test('F20 · `unknown` sin publicación → `not-published` → «Reintentar con los mismos datos» o «Guardar una versión nueva», rotulados aparte; la composición nueva nunca es un reintento', async () => {
  const { w, e } = await linked()
  // The permission goes away BEFORE the commit is published: nothing reaches HEAD, the answer is unknown/stale
  const dir = w.root.children.get('unifc') as FakeDir
  let flipped = false
  const start = w.controls.log.length
  w.controls.hook = op => {
    if (!flipped && op.index > start && op.name === 'createIfAbsent' && /commit/i.test(op.path)) {
      flipped = true
      w.faults.denyAccess = true
      dir.setPermission('denied', 'denied')
    }
  }
  await w.versions.saveVersion(e.source)
  w.controls.hook = undefined
  w.faults.denyAccess = false
  dir.setPermission('granted', 'granted')
  const attempt = attemptOf(w, e)
  assert.ok(attempt)
  if (attempt.state === 'discarded') return // the controller proved nothing was written: the attempt is over (the other branch of §5.2)
  assert.equal(attempt.state, 'unresolved')
  await w.versions.checkAttempt(e.source)
  const checked = attemptOf(w, e)
  assert.ok(checked && (checked.state === 'not-published' || checked.state === 'published' || checked.state === 'unresolved'), String(checked?.state))
  if (checked.state === 'not-published') {
    const ids = buttons(w, e)
    assert.equal(ids.includes('retrySame'), true)
    assert.equal(ids.includes('saveNew'), true)
    const first = w.saves
    await w.versions.retrySame(e.source)
    assert.equal(w.saves, first + 1)
    const report = await chain(w)
    assert.equal(report.versions.filter(item => item.ifc.hash === attempt.snapshotHash).length, 1)
    // the same bytes as the attempt: the retry never sends a new composition
    assert.equal(e.state.composed, 1)
  }
})

test('F20 · «Guardar una versión nueva» pide una confirmación aparte con su aviso y sustituye el intento anterior', async () => {
  const { w, e } = await linked()
  const undo = makeUnknown(w)
  await w.versions.saveVersion(e.source)
  undo()
  await w.versions.check(e.source)
  // the first version of this browser was never recorded in its registry (`unknown`): HEAD is «unseen» and the first save needs the explicit confirmation of that commit
  assert.equal(w.binding.getState(PROJECT).phase, 'advanced-by-other')
  await w.versions.confirmAdvance(e.source)
  assert.equal(buttons(w, e).includes('saveNew'), true)
  assert.equal(buttons(w, e).includes('retrySame'), false, 'retry is offered only after the check found it was not published')
  // plain save is refused while an attempt is unresolved
  assert.equal(w.versions.saveVersion(e.source), null)
  assert.equal(noticeOf(w, e), 'stillUnresolved')
  w.versions.askNew(e.source, true)
  assert.equal(view(w, e).view.lines.some(line => line.key === 'folderStore.attempt.newWarning'), true)
  e.edit('NUEVA')
  await w.versions.saveNew(e.source)
  const report = await chain(w)
  assert.equal(report.versions[report.versions.length - 1].ifc.hash, await sha256(bytes('IFC NUEVA')))
  assert.equal(attemptOf(w, e)?.bytes, null, 'the bytes are released')
})

test('F20 · diagnóstico incompleto, sin cadena verificada o con commits pendientes: sigue `unresolved` (no se afirma nada)', () => {
  const attempt = { snapshotHash: 'h', snapshotSize: 1, expectedHeadCommitId: null, binding: { projectId: PROJECT, instanceId: 'i', boundAt: 't' } }
  assert.equal(judgeAttempt(null, attempt, 'c').verdict, 'unresolved')
  const base = { complete: true, chainVerified: true, ambiguous: false, forks: [], head: { state: 'official', commitId: 'k1', pending: [] }, versions: [{ commitId: 'k1', parent: null, generation: 1, chain: 'intact', clientId: 'c', instanceId: 'i', ifc: { hash: 'h', size: 1 } }] }
  const judge = (patch: Record<string, unknown>) => judgeAttempt({ ...base, ...patch } as never, attempt, 'c').verdict
  assert.equal(judge({}), 'published')
  assert.equal(judge({ complete: false }), 'unresolved')
  assert.equal(judge({ chainVerified: false }), 'unresolved')
  assert.equal(judge({ head: { ...base.head, pending: [{ generation: 2, id: 'k2' }] } }), 'unresolved')
  assert.equal(judge({ ambiguous: true }), 'unresolved')
  assert.equal(judge({ versions: [{ ...base.versions[0], clientId: 'otro' }] }), 'not-published', 'same bytes by another writer: not ours')
  assert.equal(judge({ versions: [{ ...base.versions[0], ifc: { hash: 'x', size: 1 } }] }), 'not-published')
  assert.equal(judge({ versions: [{ ...base.versions[0], chain: 'broken' }] }), 'unresolved')
  // the same bytes in a commit that is not in the official chain: unclear, not «not published»
  assert.equal(judge({ head: { ...base.head, commitId: 'k0' }, versions: [{ ...base.versions[0], commitId: 'k0', ifc: { hash: 'z', size: 1 } }, { ...base.versions[0], commitId: 'k1', parent: null }] }), 'unresolved')
})

// ---- H1: an attempt interrupted AFTER the commit was written and BEFORE HEAD was published ----------------------------------------------------------
// The exact bytes are still held by the tab: the SAME commit can be finished (never a new composition, never «not published» by assumption).

// The access goes away when the save is about to write HEAD: the blob and the commit are in the folder, HEAD is not. `later`: a first version exists, so the pending commit is the child of HEAD.
async function interrupted(later = false) {
  const made = await linked()
  const { w, e } = made
  if (later) {
    await w.versions.saveVersion(e.source)
    e.edit('B')
  }
  const dir = w.root.children.get('unifc') as FakeDir
  let cut = false
  const start = w.controls.log.length
  w.controls.hook = op => {
    if (!cut && op.index > start && op.name === 'writeAtomic' && /HEAD\./i.test(op.path)) {
      cut = true
      w.faults.denyAccess = true
      dir.setPermission('denied', 'denied')
    }
  }
  await w.versions.saveVersion(e.source)
  w.controls.hook = undefined
  w.faults.denyAccess = false
  dir.setPermission('granted', 'granted')
  assert.equal(cut, true, 'the cut happened')
  return { ...made, dir }
}
// … the access is back, and the person checks what happened
async function checked(made: Awaited<ReturnType<typeof interrupted>>) {
  const { w, e } = made
  assert.equal(attemptOf(w, e)?.state, 'unresolved', 'the answer was not confirmed')
  if (w.binding.getState(PROJECT).phase !== 'connected') await w.versions.reconnect(e.source)
  await w.versions.checkAttempt(e.source)
  return attemptOf(w, e)
}

for (const later of [false, true]) {
  test(`H1 / F20 · ${later ? 'guardado posterior' : 'primer guardado'} interrumpido antes de HEAD con los bytes en memoria: «Terminar» publica EL MISMO commit, sin recomponer`, async () => {
    const made = await interrupted(later)
    const { w, e } = made
    const attempt = await checked(made)
    assert.equal(attempt?.state, 'finishable', 'proof that the pending commit is this attempt\'s own')
    assert.equal(noticeOf(w, e), 'finishable')
    const ids = buttons(w, e)
    assert.equal(ids.includes('finishSame'), true)
    assert.equal(ids.includes('saveNew'), false, 'new bytes over the pending commit are refused by the store: not offered')
    assert.equal(ids.includes('saveVersion'), false)
    assert.equal(ids.includes('retrySame'), false, 'it is not «not published»')
    assert.notEqual(attempt?.bytes, null, 'the exact bytes are kept')
    const before = await chain(w)
    assert.equal(before.head.generation ?? 0, later ? 1 : 0, 'nothing was published by the interruption or by the check')
    const savesBefore = w.saves
    const composedBefore = e.state.composed
    const hash = attempt?.snapshotHash
    await w.versions.retrySame(e.source)
    assert.equal(w.saves, savesBefore + 1, 'one call to the controller')
    assert.equal(e.state.composed, composedBefore, 'no new composition')
    assert.equal(noticeOf(w, e), 'saved', 'success only after the controller said ok')
    const after = await chain(w)
    assert.equal(after.head.generation, later ? 2 : 1)
    assert.equal(after.versions.filter(item => item.ifc.hash === hash).length, 1, 'the same commit, once')
    assert.equal(after.versions.length, later ? 2 : 1, 'no extra commit was created')
    assert.equal(attemptOf(w, e)?.state, 'saved')
    assert.equal(attemptOf(w, e)?.bytes, null, 'the bytes are released')
  })
}

test('H1 · controles negativos: otro proyecto, otra sesión o otro vínculo antes de terminar → no se llama a `binding.save()` y no se escribe nada', async () => {
  for (const variant of ['project', 'session', 'binding'] as const) {
    const made = await interrupted(false)
    const { w, e } = made
    assert.equal((await checked(made))?.state, 'finishable', variant)
    const before = JSON.stringify(await chain(w))
    const saves = w.saves
    if (variant === 'project') w.versions.activate({ sessionId: 's1', projectId: OTHER })
    else if (variant === 'session') w.versions.activate({ sessionId: 's2', projectId: PROJECT })
    else {
      const listed = await w.store.listByProject(PROJECT)
      assert.ok(listed.ok)
      await w.store.put({ ...listed.value[0], boundAt: '2030-01-01T00:00:00.000Z' })
      await w.binding.open(PROJECT)
    }
    await w.versions.retrySame(e.source)
    assert.equal(w.saves, saves, `${variant}: binding.save() was not called`)
    assert.equal(noticeOf(w, e) === 'saved', false, variant)
    assert.equal(JSON.stringify(await chain(w)), before, `${variant}: nothing reached the folder`)
  }
})

test('H1 · control negativo: HEAD cambió entre la comprobación y «Terminar» → no se escribe nada y el intento vuelve a «sin confirmar»', async () => {
  const made = await interrupted(true)
  const { w, e } = made
  const attempt = await checked(made)
  assert.equal(attempt?.state, 'finishable')
  // another tab of the same browser finishes that very commit: HEAD is no longer what this attempt followed
  const finished = await w.binding.save(PROJECT, attempt?.bytes as Uint8Array)
  assert.equal(finished.ok, true)
  await w.versions.check(e.source)
  const saves = w.saves
  const before = JSON.stringify(await chain(w))
  await w.versions.retrySame(e.source)
  assert.equal(w.saves, saves, 'binding.save() was not called')
  assert.equal(attemptOf(w, e)?.state, 'unresolved')
  assert.equal(noticeOf(w, e), 'stillUnresolved')
  assert.equal(JSON.stringify(await chain(w)), before)
})

test('H1 · tras recargar (los bytes ya no están) NO se reconstruye nada: sin «Terminar», una composición nueva la rechaza el almacén y la carpeta no cambia', async () => {
  const made = await interrupted(false)
  const before = JSON.stringify(await chain(made.w))
  // the same browser after a reload: a new module over the same folder and the same registry; the attempt (and its bytes) lived only in memory
  const w = world({ root: made.w.root, faults: made.w.faults, store: made.w.store, flag: made.w.flag })
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  await w.binding.open(PROJECT)
  assert.equal(attemptOf(w, e), null, 'no attempt, no bytes')
  assert.equal(buttons(w, e).includes('finishSame'), false)
  assert.equal(buttons(w, e).includes('checkAttempt'), false)
  const composedBefore = e.state.composed
  // a fresh composition has other bytes (the real editor draws new GlobalIds every time; this test editor is deterministic, so it is edited): the store refuses to build over the pending commit
  e.edit('B')
  await w.versions.saveVersion(e.source)
  await flush()
  assert.equal(e.state.composed, composedBefore + 1, 'it is a NEW composition, never presented as a retry')
  assert.notEqual(noticeOf(w, e), 'saved')
  assert.equal(attemptOf(w, e)?.state === 'saved', false)
  assert.equal(JSON.stringify(await chain(w)), before, 'nothing was published, repaired or deleted')
})

test('H1 · `judgeAttempt`: «terminable» solo con prueba completa; cualquier duda sigue `unresolved` (con el motivo) y nunca se convierte en `not-published`', () => {
  const attempt = { snapshotHash: 'h', snapshotSize: 1, expectedHeadCommitId: 'k1', binding: { projectId: PROJECT, instanceId: 'i', boundAt: 't' } }
  const k1 = { commitId: 'k1', parent: null, generation: 1, chain: 'intact', blob: 'ok', clientId: 'c', instanceId: 'i', ifc: { hash: 'a', size: 2 } }
  const k2 = { commitId: 'k2', parent: 'k1', generation: 2, chain: 'intact', blob: 'ok', clientId: 'c', instanceId: 'i', ifc: { hash: 'h', size: 1 } }
  const later = { complete: true, chainVerified: true, ambiguous: false, forks: [], head: { state: 'official', reason: null, commitId: 'k1', generation: 1, pending: [{ generation: 2, id: 'k2' }] }, versions: [k1, k2] }
  const first = { complete: true, chainVerified: true, ambiguous: false, forks: [], head: { state: 'unknown', reason: 'no-valid-head', commitId: null, generation: null, pending: [] }, versions: [{ ...k2, commitId: 'k0', parent: null, generation: 1 }] }
  const firstAttempt = { ...attempt, expectedHeadCommitId: null }
  const judge = (report: unknown, patch: Partial<typeof attempt> = {}, client: string | null = 'c', base = attempt) => judgeAttempt(report as never, { ...base, ...patch }, client)
  assert.equal(judge(later).verdict, 'finishable')
  assert.equal(judge(first, {}, 'c', firstAttempt).verdict, 'finishable')
  const refused = (result: ReturnType<typeof judgeAttempt>, what: string) => {
    assert.equal(result.verdict, 'unresolved', what)
    assert.equal(result.found, null, what)
  }
  // not complete / chain not verified / no identity of this browser
  refused(judge({ ...later, complete: false }), 'incomplete')
  refused(judge({ ...later, chainVerified: false }), 'chain not verified')
  refused(judge(later, {}, null), 'no clientId')
  // not this attempt's commit: another writer, another folder instance, other bytes, damaged chain or blob
  refused(judge({ ...later, versions: [k1, { ...k2, clientId: 'other' }] }), 'another browser')
  refused(judge({ ...later, versions: [k1, { ...k2, instanceId: 'x' }] }), 'another instance')
  refused(judge({ ...later, versions: [k1, { ...k2, ifc: { hash: 'z', size: 1 } }] }), 'other bytes')
  refused(judge({ ...later, versions: [k1, { ...k2, ifc: { hash: 'h', size: 9 } }] }), 'other size')
  refused(judge({ ...later, versions: [k1, { ...k2, chain: 'broken' }] }), 'broken chain')
  refused(judge({ ...later, versions: [k1, { ...k2, blob: 'corrupt' }] }), 'damaged blob')
  // not the shape of an interrupted save of this attempt: HEAD is not what it followed, two pending, a wrong parent or generation, a fork, ambiguity
  refused(judge({ ...later, head: { ...later.head, commitId: 'k9' } }), 'HEAD moved')
  refused(judge({ ...later, head: { ...later.head, pending: [{ generation: 2, id: 'k2' }, { generation: 2, id: 'k3' }] } }), 'two pending')
  refused(judge({ ...later, versions: [k1, { ...k2, parent: 'k9' }] }), 'wrong parent')
  refused(judge({ ...later, versions: [k1, { ...k2, generation: 3 }] }), 'wrong generation')
  refused(judge({ ...later, forks: [{ kind: 'same-parent' }] }), 'fork')
  refused(judge({ ...later, ambiguous: true }), 'ambiguous')
  refused(judge(later, { expectedHeadCommitId: null }), 'the attempt followed no HEAD but one exists')
  refused(judge(first, {}, 'c', attempt), 'a first-save pending commit but the attempt followed a HEAD')
  refused(judge({ ...first, versions: [first.versions[0], { ...first.versions[0], commitId: 'k5' }] }, {}, 'c', firstAttempt), 'two commits without HEAD')
  refused(judge({ ...first, versions: [{ ...first.versions[0], parent: 'k9' }] }, {}, 'c', firstAttempt), 'first commit with a parent')
  // the block is explained, not guessed around
  assert.equal(judge({ ...later, versions: [k1, { ...k2, clientId: 'other' }] }).pendingFound, true)
  // and a pending commit is never turned into «not published» by its mere existence
  for (const report of [later, first]) assert.notEqual(judge(report, {}, 'c', report === first ? firstAttempt : attempt).verdict, 'not-published')
  assert.notEqual(judge({ ...later, versions: [k1, { ...k2, clientId: 'other' }] }).verdict, 'not-published')
})

test('F20 · HEAD de este navegador posterior a `lastSeen` y sin intento: texto neutro y solo «versión nueva»', async () => {
  const first = await linked()
  await first.w.versions.saveVersion(first.e.source)
  first.e.edit('B')
  await first.w.versions.saveVersion(first.e.source)
  const versionsOf = (await chain(first.w)).versions
  assert.equal(versionsOf.length, 2)
  // what the registry remembers is the FIRST version: the second is this browser's, newer than `lastSeen`, and the controller does not flag it
  const listed = await first.w.store.listByProject(PROJECT)
  assert.ok(listed.ok)
  await first.w.store.put({ ...listed.value[0], lastSeen: { generation: 1, commitId: versionsOf[0].commitId, clientId: first.w.clientId } })
  const w = world({ root: first.w.root, faults: first.w.faults, store: first.w.store, flag: first.w.flag })
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  await w.binding.open(PROJECT)
  // `open` can answer while HEAD is only observed; the chain is verified right after
  await until(() => w.binding.getState(PROJECT).phase, 'connected')
  assert.equal(w.binding.getState(PROJECT).phase, 'connected')
  const lines = w.versions.describe(e.source, true).view.lines.map(line => line.key)
  assert.equal(lines.includes('folderStore.interrupted'), true)
  assert.equal(buttons(w, e).includes('retrySame'), false)
  assert.equal(buttons(w, e).includes('saveVersion'), true, 'the first save is a new version')
})

// ---- F21: a registry that does not last ------------------------------------------------------------------------------------------------------

test('F21 (a) · con IndexedDB ya degradado antes de empezar, no se llama al controlador y no se escribe nada', async () => {
  const flag = { durable: false }
  const w = world({ flag })
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  const described = view(w, e)
  assert.equal(described.view.phase, 'registry-not-durable')
  assert.deepEqual(described.view.buttons, [])
  const calls: string[] = []
  for (const name of ['choose', 'reconnect', 'check', 'adopt', 'confirmAdvance', 'saveVersion', 'saveNew', 'retrySame'] as const) {
    const result = (w.versions[name] as (source: VersionSource) => unknown)(e.source)
    if (result !== null) calls.push(name)
  }
  assert.deepEqual(calls, [])
  assert.equal(w.saves, 0)
  assert.deepEqual(snapshotOf(w.root), [])
  assert.deepEqual(w.controls.log, [])
})

test('F21 (b) · si IndexedDB falla a mitad de una escritura ya iniciada, se registra el resultado REAL del controlador y las operaciones posteriores quedan bloqueadas', async () => {
  const { w, e } = await linked()
  let flipped = false
  w.controls.hook = op => {
    if (!flipped && op.name === 'createIfAbsent') {
      flipped = true
      w.flag.durable = false
    }
  }
  await w.versions.saveVersion(e.source)
  w.controls.hook = undefined
  // the write that had begun was not cancelled nor «un-done»: what the controller said is what is recorded
  assert.equal(noticeOf(w, e), 'saved')
  assert.equal((await chain(w)).versions.length, 1)
  assert.equal(view(w, e).view.phase, 'registry-not-durable')
  assert.deepEqual(view(w, e).view.buttons, [])
  e.edit('B')
  const before = w.saves
  assert.equal(w.versions.saveVersion(e.source), null)
  assert.equal(w.saves, before)
})

test('F21 (c) · con el registro disponible tras recargar, el vínculo se recupera y se ofrece «Reconectar» con gesto', async () => {
  const first = await linked()
  const dir = first.w.root.children.get('unifc') as FakeDir
  dir.setPermission('prompt', 'granted')
  dir.requiresGesture = true
  const w = world({ root: first.w.root, faults: first.w.faults, store: first.w.store, flag: first.w.flag })
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  await w.binding.open(PROJECT)
  assert.deepEqual(buttons(w, e).slice(0, 1), ['reconnect'])
})

// ---- M-F3 (real incident): reopening a project that already has a linked folder ------------------------------------------------------------------
// A reload or a restart keeps the registry (IndexedDB) and loses the controller's state. Mounting the card must find the binding again by itself — `binding.open` only reads the registry
// and QUERIES the permission — and must never open the folder dialog nor ask for permission outside a click. The «reload» here is a new controller over the same folder and registry,
// as in F21 (c): it is NOT the native picker nor a real browser restart (that is M-F3 in Chrome, by a person).

async function reloaded(permission: 'granted' | 'prompt', options: { gesture?: boolean; schedule?: (run: () => void, ms: number) => () => void } = {}) {
  const first = await linked()
  await first.w.versions.saveVersion(first.e.source)
  const dir = first.w.root.children.get('unifc') as FakeDir
  dir.setPermission(permission, 'granted')
  if (options.gesture) dir.requiresGesture = true
  dir.permissionCalls.length = 0
  const w = world({ root: first.w.root, faults: first.w.faults, store: first.w.store, flag: first.w.flag, schedule: options.schedule })
  const e = editor()
  return { first, dir, w, e }
}

test('M-F3 · tras recargar con el permiso concedido, la tarjeta recupera sola el vínculo: carpeta conectada y su HEAD verificado, sin selector ni petición de permiso', async () => {
  const { dir, w, e } = await reloaded('granted')
  w.versions.activate(e.source)
  await flush()
  assert.equal(w.binding.getState(PROJECT).phase, 'connected')
  assert.equal(view(w, e).view.phase, 'connected')
  assert.equal(w.binding.getState(PROJECT).head?.generation, 1, 'HEAD verified')
  assert.equal(view(w, e).view.lines.some(line => line.key === 'folderStore.head'), true)
  assert.equal(w.opens, 1)
  assert.equal(w.picks, 0, 'the folder dialog was not opened')
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), [], 'no permission was requested')
  assert.equal(w.saves, 0, 'nothing was written')
})

test('M-F3 · con el permiso en «prompt» muestra «Reconectar» sin pedirlo; solo se pide cuando la persona pulsa (con gesto)', async () => {
  const { dir, w, e } = await reloaded('prompt', { gesture: true })
  w.versions.activate(e.source)
  await flush()
  assert.equal(view(w, e).view.phase, 'needs-permission')
  assert.deepEqual(buttons(w, e).slice(0, 1), ['reconnect'])
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), [], 'nothing asked by itself')
  assert.equal(w.picks, 0)
  userActivation.active = true
  const pending = w.versions.reconnect(e.source)
  userActivation.active = false
  assert.equal((await pending)?.ok, true)
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), ['request'], 'asked once, inside the click')
  assert.equal(view(w, e).view.phase, 'connected')
})

test('M-F3 · si no hay ningún vínculo registrado se mantiene el estado inicial (solo «Elegir carpeta»)', async () => {
  const w = world()
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  assert.equal(view(w, e).view.phase, 'idle')
  assert.deepEqual(buttons(w, e), ['choose'])
  assert.equal(w.picks, 0)
})

test('M-F3 · montajes repetidos (React strict mode, remontar la tarjeta) buscan el vínculo UNA vez; otra sesión del mismo proyecto no lo reabre si el controlador ya lo tiene', async () => {
  const { w, e } = await reloaded('granted')
  for (let i = 0; i < 3; i++) {
    const leave = w.versions.activate(e.source)
    leave()
  }
  w.versions.activate(e.source)
  await flush()
  assert.equal(w.opens, 1, 'one look for the same session and project')
  assert.equal(view(w, e).view.phase, 'connected')
  // the same mounts again later (a section change): nothing is looked for again
  w.versions.activate(e.source)
  await flush()
  assert.equal(w.opens, 1)
  // the editor opens another file (another session) of the same project: the controller already holds the folder (connected), so there is nothing to recover
  const next = editor({ sessionId: 's2' })
  w.versions.activate(next.source)
  await flush()
  assert.equal(w.opens, 1)
  assert.equal(w.versions.describe(next.source, true).view.phase, 'connected')
})

test('M-F3 · cambio de proyecto o de sesión antes de que responda la sonda del registro: solo se busca para la activación vigente', async () => {
  const { w, e } = await reloaded('granted')
  const other = editor({ projectId: OTHER })
  // both activations happen before the registry probe answers (it needs real async turns)
  w.versions.activate(e.source)
  w.versions.activate(other.source)
  await flush()
  assert.equal(w.opens, 1, 'only the current activation looked')
  assert.equal(w.binding.getState(OTHER).phase, 'idle', 'the other project has no binding')
  assert.equal(w.binding.getState(PROJECT).phase, 'idle', 'the abandoned project was not opened: its state is untouched')
  // and with another session of the SAME project
  const again = await reloaded('granted')
  const s1 = editor({ sessionId: 's1' })
  const s2 = editor({ sessionId: 's2' })
  again.w.versions.activate(s1.source)
  again.w.versions.activate(s2.source)
  await flush()
  assert.equal(again.w.opens, 1)
  assert.equal(again.w.versions.entry(PROJECT, 's1').notice, null)
})

test('M-F3 · con el registro no duradero (IndexedDB caído) no se llama al controlador al montar', async () => {
  const first = await linked()
  first.w.flag.durable = false
  const w = world({ root: first.w.root, faults: first.w.faults, store: first.w.store, flag: first.w.flag })
  const e = editor()
  w.versions.activate(e.source)
  await flush()
  assert.equal(w.opens, 0, 'the controller was not called')
  assert.equal(view(w, e).view.phase, 'registry-not-durable')
})

// ---- I-2 (real incident): the browser never answers the permission query ------------------------------------------------------------------------------
// In Chrome, after a restart, `queryPermission` on the persisted handle may never settle. The card then says so (it decides nothing), saves nothing, and offers «Reconectar» and «Elegir otra carpeta»,
// each of which frees the controller through its public API before it acts. The promise that never settles is simulated here; WHY Chrome does it is not known and is not claimed.

// A clock the test fires by hand: the time only changes what is shown
function clock() {
  const jobs = new Set<{ run: () => void; ms: number }>()
  return {
    schedule: (run: () => void, ms: number) => {
      const job = { run, ms }
      jobs.add(job)
      return () => void jobs.delete(job)
    },
    fire() {
      for (const job of [...jobs]) {
        jobs.delete(job)
        job.run()
      }
    },
    pending: () => jobs.size,
  }
}
// A permission call that stays pending until the test answers it (its `resolve` is what a late answer of the browser would be)
function hold(dir: FakeDir, which: 'query' | 'request') {
  const answers: ((state: PermissionState) => void)[] = []
  const call = () => {
    if (which === 'request') dir.permissionCalls.push(userActivation.active ? 'request' : 'request-without-gesture')
    return new Promise<PermissionState>(resolve => answers.push(resolve))
  }
  if (which === 'query') dir.queryPermission = call
  else dir.requestPermission = call
  return {
    answers,
    answer: (state: PermissionState, index = 0) => answers[index](state),
    restore: () => void delete (dir as unknown as Record<string, unknown>)[which === 'query' ? 'queryPermission' : 'requestPermission'],
  }
}
const click = <T>(run: () => T): T => {
  userActivation.active = true
  try {
    return run()
  } finally {
    userActivation.active = false
  }
}
async function stalledOpen() {
  const time = clock()
  const made = await reloaded('granted', { gesture: true, schedule: time.schedule })
  const query = hold(made.dir, 'query')
  made.w.versions.activate(made.e.source)
  await flush()
  return { ...made, time, query }
}

test('I-2 · si `open` no recibe respuesta del navegador, tras el plazo la tarjeta lo dice, no decide nada y no ofrece guardar; antes del plazo sigue «trabajando»', async () => {
  const { w, e, time, dir } = await stalledOpen()
  assert.equal(view(w, e).view.phase, 'working', 'before the deadline: still working')
  assert.equal(w.binding.getState(PROJECT).phase, 'working')
  time.fire()
  const shown = view(w, e)
  assert.equal(shown.view.phase, 'permission-stalled')
  assert.equal(shown.view.message.key, 'folderStore.phase.permissionStalled')
  assert.deepEqual(enabled(w, e), ['reconnect', 'chooseOther'])
  assert.equal(shown.entry.notice, null, 'no result was invented')
  assert.equal(w.binding.getState(PROJECT).phase, 'working', 'the controller was not told anything: not granted, not denied, not connected')
  assert.equal(w.binding.getState(PROJECT).head, null, 'no HEAD was verified')
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), [], 'nothing was requested')
  // saving is not offered and is refused
  assert.equal(buttons(w, e).some(id => id === 'saveVersion' || id === 'saveNew' || id === 'retrySame' || id === 'finishSame'), false)
  assert.equal(w.versions.saveVersion(e.source), null)
  assert.equal(noticeOf(w, e), 'notReady')
  assert.equal(w.saves, 0)
})

test('I-2 · «Reconectar» tras el bloqueo: libera el controlador, pide el permiso DENTRO del clic, verifica manifiesto, cadena y HEAD y solo entonces permite guardar', async () => {
  const { w, e, time, dir, query } = await stalledOpen()
  time.fire()
  dir.setPermission('prompt', 'granted')
  let switched = 0
  const real = w.binding.switchProject
  w.binding.switchProject = (id: string | null) => (switched++, real(id))
  const pending = click(() => w.versions.reconnect(e.source))
  // synchronous: the request was made inside the click, before any await
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), ['request'])
  assert.equal(switched, 2, 'freed through the public API only: away and back')
  assert.equal(view(w, e).view.phase, 'permission-asking')
  assert.equal((await pending)?.ok, true)
  assert.equal(w.binding.getState(PROJECT).phase, 'connected')
  assert.equal(w.binding.getState(PROJECT).head?.generation, 1, 'HEAD verified by the controller')
  assert.equal(view(w, e).entry.recovery, null)
  assert.equal(view(w, e).view.phase, 'connected')
  assert.equal(enabled(w, e).includes('saveVersion'), true, 'saving is offered only after the verification')
  // the query that never answered answers now, with the opposite result: nothing moves
  const before = JSON.stringify({ state: w.binding.getState(PROJECT), entry: view(w, e).entry.notice, record: w.binding.inspect(PROJECT).record?.instanceId })
  query.answer('denied')
  await flush()
  assert.equal(JSON.stringify({ state: w.binding.getState(PROJECT), entry: view(w, e).entry.notice, record: w.binding.inspect(PROJECT).record?.instanceId }), before, 'a late answer changes nothing')
  assert.equal(w.saves, 0)
})

test('I-2 · una respuesta tardía de `open` (concedida) después de liberar no cambia el estado de la operación nueva ni escribe nada', async () => {
  const { w, e, time, dir, query } = await stalledOpen()
  time.fire()
  dir.setPermission('prompt', 'granted')
  const request = hold(dir, 'request')
  const pending = click(() => w.versions.reconnect(e.source))
  assert.equal(view(w, e).view.phase, 'permission-asking')
  const record = w.binding.inspect(PROJECT).record
  // the OLD query answers «granted» while the new request is still waiting: the old open goes on reading, and shows nothing
  query.answer('granted')
  await flush()
  assert.equal(w.binding.getState(PROJECT).phase, 'idle', 'the controller state belongs to the new operation, which has not answered')
  assert.equal(view(w, e).view.phase, 'permission-asking')
  assert.equal(w.binding.inspect(PROJECT).record?.instanceId, record?.instanceId)
  assert.equal(w.saves, 0)
  // and the new request answers: THAT is what connects
  dir.setPermission('granted', 'granted')
  request.answer('granted')
  assert.equal((await pending)?.ok, true)
  assert.equal(view(w, e).view.phase, 'connected')
  assert.equal(w.binding.getState(PROJECT).head?.generation, 1)
})

test('I-2 · si `requestPermission` tampoco responde, tras el plazo vuelve el aviso y «Elegir otra carpeta» sigue accesible; el selector se abre dentro del clic y una respuesta tardía no pisa nada', async () => {
  const { w, e, time, dir } = await stalledOpen()
  time.fire()
  const request = hold(dir, 'request')
  click(() => void w.versions.reconnect(e.source))
  assert.equal(view(w, e).view.phase, 'permission-asking')
  assert.deepEqual(enabled(w, e), ['chooseOther'], 'while asking, the way out is already there')
  time.fire()
  assert.equal(view(w, e).view.phase, 'permission-stalled')
  assert.deepEqual(enabled(w, e), ['reconnect', 'chooseOther'])
  // «Elegir otra carpeta»: the dialog is called inside the click
  const pending = click(() => w.versions.choose(e.source))
  assert.equal(w.picks, 1, 'the folder dialog was opened synchronously, inside the click')
  assert.equal((await pending)?.ok, true)
  assert.notEqual(w.binding.getState(PROJECT).phase, 'working')
  assert.equal(view(w, e).entry.recovery, null)
  const phase = w.binding.getState(PROJECT).phase
  const instance = w.binding.inspect(PROJECT).record?.instanceId
  // the request that never answered answers now: the old reconnect finds its operation gone
  request.answer('granted')
  await flush()
  assert.equal(w.binding.getState(PROJECT).phase, phase)
  assert.equal(w.binding.inspect(PROJECT).record?.instanceId, instance)
  assert.equal(view(w, e).entry.notice === null || view(w, e).entry.notice?.key !== 'permissionNeeded', true)
  assert.equal(w.saves, 0)
})

test('I-2 · «Reconectar» se puede pulsar otra vez tras un segundo bloqueo: cada clic libera el controlador y pide con gesto; sin gesto no se pide', async () => {
  const { w, e, time, dir } = await stalledOpen()
  time.fire()
  hold(dir, 'request')
  click(() => void w.versions.reconnect(e.source))
  time.fire()
  assert.equal(view(w, e).view.phase, 'permission-stalled')
  const second = hold(dir, 'request')
  click(() => void w.versions.reconnect(e.source))
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), ['request', 'request'], 'two clicks, two requests, both inside a gesture')
  assert.equal(second.answers.length, 1)
  dir.setPermission('granted', 'granted')
  second.answer('granted')
  await flush()
  assert.equal(view(w, e).view.phase, 'connected')
  assert.equal(dir.permissionCalls.includes('request-without-gesture'), false)
})

test('I-2 · si la respuesta del navegador llega ANTES de que la persona actúe, el controlador termina la verificación y el aviso desaparece', async () => {
  const { w, e, time, query } = await stalledOpen()
  time.fire()
  assert.equal(view(w, e).view.phase, 'permission-stalled')
  query.answer('granted')
  await flush()
  assert.equal(w.binding.getState(PROJECT).phase, 'connected')
  assert.equal(view(w, e).entry.recovery, null)
  assert.equal(view(w, e).view.phase, 'connected')
  assert.equal(w.binding.getState(PROJECT).head?.generation, 1)
})

test('I-2 · otra sesión del mismo proyecto que encuentra el `open` colgado no lanza otro, vigila la misma espera, y lo que responda después no toca su entrada', async () => {
  const { w, time, query } = await stalledOpen()
  const next = editor({ sessionId: 's2' })
  w.versions.activate(next.source)
  await flush()
  assert.equal(w.opens, 1, 'no second open')
  assert.equal(view(w, next).view.phase, 'working')
  time.fire()
  assert.equal(view(w, next).view.phase, 'permission-stalled')
  assert.equal(view(w, next).entry.baseline, null)
  query.answer('granted')
  await flush()
  await until(() => view(w, next).view.phase, 'connected')
  assert.equal(view(w, next).view.phase, 'connected')
  assert.equal(view(w, next).entry.notice, null)
  assert.equal(w.saves, 0)
})

test('I-2 · cambio de sesión DESPUÉS de liberar: la respuesta de la petición anterior no escribe en la entrada de la sesión nueva ni le deja el aviso', async () => {
  const { w, e, time, dir } = await stalledOpen()
  time.fire()
  const request = hold(dir, 'request')
  const pending = click(() => w.versions.reconnect(e.source))
  const next = editor({ sessionId: 's2' })
  w.versions.activate(next.source)
  await flush()
  dir.setPermission('granted', 'granted')
  request.answer('granted')
  await pending
  await flush()
  const entry = view(w, next).entry
  assert.equal(entry.recovery, null)
  assert.equal(entry.notice, null)
  assert.equal(entry.baseline, null)
  assert.equal(entry.attempt, null)
  assert.equal(w.saves, 0)
})

test('I-2 · sin bloqueo, «Reconectar» y «Elegir carpeta» siguen siendo las llamadas de siempre: no liberan nada (`switchProject` no se llama)', async () => {
  const time = clock()
  const { w, e, dir } = await reloaded('prompt', { gesture: true, schedule: time.schedule })
  let switched = 0
  const real = w.binding.switchProject
  w.binding.switchProject = (id: string | null) => (switched++, real(id))
  w.versions.activate(e.source)
  await flush()
  assert.equal(view(w, e).view.phase, 'needs-permission')
  switched = 0 // the activation's own call is not under test
  const pending = click(() => w.versions.reconnect(e.source))
  assert.equal((await pending)?.ok, true)
  assert.equal(switched, 0)
  assert.equal(time.pending(), 0, 'the clocks are cancelled when the operation answers')
  assert.deepEqual(dir.permissionCalls.filter(call => call.startsWith('request')), ['request'])
})

// ---- The texts: every state and every result has a text in the three languages (F13) ----------------------------------------------------------------

test('F13 · cada fase de §5.3, cada fila de §5.2 y cada botón tienen texto en DE/EN/ES', () => {
  const phases = ['unsupported', 'noProject', 'registryChecking', 'registryNotDurable', 'idle', 'working', 'permissionStalled', 'permissionAsking', 'needsPermission', 'denied', 'unavailable', 'needsAdoption', 'needsMigration', 'manifestEmpty', 'foreignProject', 'foreign', 'readOnly', 'observing', 'blocked', 'advancedByOther', 'connected', 'failed']
  const notices = ['saved', 'unchanged', 'savedRegistry', 'unknown', 'advancedByOther', 'permissionDenied', 'permissionNeeded', 'blocked', 'tooLarge', 'failed', 'busy', 'composeFailed', 'noProject', 'notReady', 'published', 'notPublished', 'stillUnresolved', 'pendingBlocked', 'finishable', 'retryUnchanged', 'checked', 'adopted', 'migrated', 'confirmedAdvance']
  const buttonIds: ButtonId[] = ['choose', 'chooseOther', 'reconnect', 'check', 'adopt', 'planMigration', 'confirmMigration', 'confirmAdvance', 'saveVersion', 'checkAttempt', 'retrySame', 'finishSame', 'saveNew', 'confirmSaveNew', 'cancelSaveNew']
  const keys = [...phases.map(name => `folderStore.phase.${name}`), ...notices.map(name => `folderStore.notice.${name}`), ...buttonIds.map(name => `folderStore.button.${name}`), 'folderStore.head', 'folderStore.version.saved', 'folderStore.version.pending', 'folderStore.interrupted', 'folderStore.identityNotVerifiable', 'folderStore.attempt.unresolved', 'folderStore.attempt.finishable', 'folderStore.attempt.notPublished', 'folderStore.attempt.newWarning', 'folderStore.migration.plan', 'folderStore.partial', 'folderStore.chromeNote', 'folderStore.note', 'folderStore.title']
  for (const language of ['de', 'en', 'es'] as const) for (const key of keys) assert.ok((experimentalTexts[language][key] ?? '').trim().length > 0, `${language}: ${key}`)
  // The three languages read differently (a text is not copied from another language)
  for (const key of ['folderStore.notice.saved', 'folderStore.button.saveVersion', 'folderStore.phase.unsupported']) assert.notEqual(experimentalTexts.de[key], experimentalTexts.es[key])
})

test('F13 · cada fase del controlador produce una vista con mensaje, y el botón de guardar solo existe en `connected` o en `advanced-by-other` confirmado', () => {
  const phases = ['idle', 'no-project', 'unsupported', 'working', 'needs-permission', 'denied', 'unavailable', 'needs-adoption', 'needs-migration', 'manifest-empty', 'foreign-project', 'foreign', 'read-only', 'observing', 'blocked', 'advanced-by-other', 'connected', 'failed'] as const
  const empty = { sessionId: 's', baseline: null, attempt: null, notice: null, plan: null, confirmingNew: false, checking: false, recovery: null }
  for (const phase of phases) for (const confirmed of [false, true]) {
    const state = { phase, operation: null, folderName: 'obra', instanceId: null, reason: null, blockers: [], head: null, advance: null, chainVerified: false, message: null }
    const shown = cardView({ supported: true, projectId: PROJECT, canCompose: true, durable: true, state, hasConfirmation: confirmed, baselineOk: false, entry: empty, interrupted: false })
    assert.ok(experimentalTexts.en[shown.message.key], `${phase}: ${shown.message.key}`)
    const save = shown.buttons.some(item => item.id === 'saveVersion')
    assert.equal(save, phase === 'connected' || (phase === 'advanced-by-other' && confirmed), `${phase} confirmed=${confirmed}`)
  }
})
