// P1-04e-3 — The development harness: a bare page that drives `FolderBinding` with SYNTHETIC data so that a person can run the manual session
// (plan P1-04e v0.2, §10) in Chrome and Edge on Windows without any change to the UniFC interface. It is served only by the development server:
// the production build does not include it (`index.html` is its only entry, and `npm run check:dist` fails if anything of this is in `dist/`).
//
// Nothing here is a product screen: no texts to translate, no design. Every action calls the controller exactly as the product will; the harness adds
// only a log, a view of the registry, a synthetic IFC generator and an optional slow motion for writes (so that a tab can be closed in the middle).

import { canPickFolder, pickProjectFolder, prepareProjectFolder, type DirHandle } from '../src/projectFolder/folderAccess.ts'
import { createResilientBindingStore } from '../src/projectFolder/binding/bindingStore.ts'
import { createFolderBinding, type FolderState } from '../src/projectFolder/binding/folderBinding.ts'
import { relateIfc } from '../src/projectFolder/binding/ifcRelation.ts'
import type { StorageAdapter } from '../src/projectFolder/storage/contract.ts'
import { createFsaAdapter } from '../src/projectFolder/storage/fsaAdapter.ts'

if (!import.meta.env.DEV) throw new Error('The P1-04e harness runs only on the development server')

const store = createResilientBindingStore()
let delayMs = 0
let counter = 0
const text = (value: unknown) => JSON.stringify(value, (_key, item) => (item instanceof Uint8Array ? `<${item.length} bytes>` : typeof item === 'object' && item !== null && 'kind' in item && 'name' in item && typeof (item as { name: unknown }).name === 'string' && !('phase' in item) ? { handle: (item as { name: string }).name } : item), 2)
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

const root = document.getElementById('root') as HTMLElement
function make(tag: string, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElement {
  const element = document.createElement(tag)
  Object.assign(element, props)
  element.append(...children)
  return element
}
const field = (props: Record<string, unknown>) => make('input', props) as HTMLInputElement
const logBox = make('pre')
const stateBox = make('pre')
const registryBox = make('pre')
const log = (line: string) => {
  logBox.textContent = `${new Date().toISOString().slice(11, 23)}  ${line}\n${logBox.textContent ?? ''}`.slice(0, 20000)
}

const projectInput = field({ type: 'text', value: '0HarnessSyntheticPr01', size: 28 })
const otherInput = field({ type: 'text', value: '3HarnessSyntheticPr02', size: 28 })
const delayInput = field({ type: 'number', value: '0', min: '0', max: '20000', step: '250' })
const labelInput = field({ type: 'text', value: 'synthetic', size: 16 })
const project = () => projectInput.value.trim()

// Optional slow motion: every write waits, and says so, so that a tab can be closed in the middle of a protocol
function slow(adapter: StorageAdapter): StorageAdapter {
  const wrap = <T extends (...args: never[]) => Promise<unknown>>(name: string, fn: T): T =>
    (async (...args: Parameters<T>) => {
      if (delayMs > 0) {
        log(`about to ${name} ${String((args as unknown[])[0])} (waiting ${delayMs} ms: now is the moment to interrupt)`)
        await sleep(delayMs)
      }
      return fn(...args)
    }) as T
  return { ...adapter, writeAtomic: wrap('writeAtomic', adapter.writeAtomic), createIfAbsent: wrap('createIfAbsent', adapter.createIfAbsent) }
}

const binding = createFolderBinding({
  store,
  canPick: canPickFolder,
  pickFolder: pickProjectFolder,
  createAdapter: (dir: DirHandle) => slow(createFsaAdapter(dir)),
  appVersion: 'harness-p1-04e',
})

const render = async () => {
  const state: FolderState = binding.getState(project())
  stateBox.textContent = text({ project: project(), state, inspect: { plan: binding.inspect(project()).plan?.migrationId ?? null, confirmation: binding.inspect(project()).confirmation?.head.commitId ?? null }, store: { kind: store.kind, durable: store.durable, status: store.status() }, picker: canPickFolder() })
  const listed = await store.listByProject(project())
  registryBox.textContent = listed.ok ? text(listed.value.map(record => ({ instanceId: record.instanceId, active: record.active, folder: record.folderName, boundAt: record.boundAt, lastSeen: record.lastSeen }))) : `registry unavailable: ${listed.code}`
}
binding.subscribe(() => void render())

const run = (title: string, action: () => Promise<unknown>) => async () => {
  log(`> ${title}`)
  try {
    const result = await action()
    log(`< ${title}: ${text(result)}`)
  } catch (error) {
    log(`! ${title}: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`)
  }
  await render()
}
const button = (label: string, action: () => Promise<unknown>) => make('button', { type: 'button', textContent: label, onclick: run(label, action) })
const syntheticIfc = (same = false) => new TextEncoder().encode(`ISO-10303-21;\n/* SYNTHETIC harness file ${labelInput.value} ${same ? 'fixed' : `#${++counter} ${new Date().toISOString()}`} */\nEND-ISO-10303-21;\n`)

// The reconnect button must call the controller straight from the click: the permission request is the first thing it does, inside the gesture
const reconnect = make('button', {
  type: 'button',
  textContent: 'Reconnect (asks permission, needs a click)',
  onclick: () => {
    log('> reconnect')
    const pending = binding.reconnect(project())
    void pending.then(async result => {
      log(`< reconnect: ${text(result)}`)
      await render()
    })
  },
})

root.append(
  make('fieldset', {}, make('legend', {}, 'Project (synthetic GlobalId)'), 'Project: ', projectInput, '  Other project: ', otherInput, '  Label: ', labelInput, '  Slow writes (ms): ', delayInput,
    make('button', { type: 'button', textContent: 'Apply delay', onclick: () => ((delayMs = Number(delayInput.value) || 0), log(`slow motion: ${delayMs} ms per write`)) })),
  make('fieldset', {}, make('legend', {}, 'Connect'),
    button('Open (after reload or restart)', () => binding.open(project())),
    button('Choose folder (real picker)', () => binding.choose(project())),
    reconnect,
    button('Confirm adoption', () => binding.confirmAdoption(project(), { confirmed: true })),
    button('Switch to the other project and back (witness)', async () => (binding.switchProject(otherInput.value.trim()), await sleep(50), binding.switchProject(project())))),
  make('fieldset', {}, make('legend', {}, 'Migration (format 1 -> 2)'),
    button('Prepare a legacy FORMAT 1 folder (as P1-03 does; real picker)', async () => {
      const picked = await pickProjectFolder()
      if (!picked.ok) return picked
      const prepared = await prepareProjectFolder(picked.root)
      return prepared.ok ? { ok: true, createdFolder: prepared.createdFolder, createdManifest: prepared.createdManifest } : prepared
    }),
    button('Preview migration', async () => {
      const result = await binding.previewMigration(project())
      return { status: result.status, migrationId: result.plan?.migrationId, preview: result.plan?.preview, refusals: result.refusals }
    }),
    button('Confirm migration (with the id of the plan shown)', async () => binding.confirmMigration(project(), { confirmed: binding.inspect(project()).plan?.migrationId ?? '' }))),
  make('fieldset', {}, make('legend', {}, 'Versions'),
    button('Save a synthetic version', () => binding.save(project(), syntheticIfc())),
    button('Save the SAME bytes again (expects unchanged)', () => binding.save(project(), syntheticIfc(true))),
    button('Confirm advance (HEAD moved by another writer)', () => binding.confirmAdvance(project(), { confirmed: true })),
    button('Relation of a synthetic IFC to the folder', async () => {
      const report = await binding.diagnose(project(), { mode: 'chain' })
      return report.report ? relateIfc(syntheticIfc(true), report.report) : report
    })),
  make('fieldset', {}, make('legend', {}, 'Diagnosis and registry'),
    button('Recover (chain)', async () => (await binding.diagnose(project(), { mode: 'chain' })).report),
    button('Recover (head)', async () => (await binding.diagnose(project(), { mode: 'head' })).report),
    button('Show clientId', async () => store.getClientId()),
    button('Forget the active binding (registry only)', async () => {
      const listed = await store.listByProject(project())
      if (!listed.ok) return listed
      for (const record of listed.value) await store.remove(record.projectId, record.instanceId)
      binding.switchProject(null)
      binding.switchProject(project())
      return { removed: listed.value.length }
    }),
    button('Refresh', async () => render())),
  make('h2', {}, 'Controller state'),
  stateBox,
  make('h2', {}, 'Registry of this browser (IndexedDB)'),
  registryBox,
  make('h2', {}, 'Log (newest first)'),
  logBox
)
log(`harness ready; folder picker ${canPickFolder() ? 'available' : 'NOT available in this browser'}; registry: ${store.status().kind}`)
void render()
