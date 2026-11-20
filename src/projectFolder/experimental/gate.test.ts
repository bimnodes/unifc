import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeDir, FakeFile, asDir } from '../folderFakeFs.ts'
import { MANIFEST_FILE, prepareProjectFolder } from '../folderAccess.ts'
import { createMemoryBindingStore } from '../binding/bindingStore.ts'
import { memoryLocks } from '../storage/locks.ts'
import { createVersionedFolderController } from './controller.ts'
import { cardModel, type MessageKey } from './messages.ts'
import { experimentalText, experimentalTexts } from './locales/index.ts'

// P1-04f-2 · F16 y las comprobaciones de la tarjeta inicial de la zona experimental. La tarjeta (VersionedFolderCard.tsx) es solo vista: lo que decide es `cardModel` y lo que dice
// son los textos propios de la zona (D26). F16 (nivel I: carpeta simulada con el mismo contrato de handle): P1-03 rechaza sin escribir una carpeta de formato 2, y una carpeta de
// formato 1 creada por P1-03 abre en la experimental el camino de migración explícita (sin escribir nada hasta confirmarla).

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const CREATED = '2026-11-19T10:00:00.000Z'

// Every path with its content: to prove that nothing was written
function snapshot(dir: FakeDir, prefix = ''): string[] {
  const out: string[] = []
  for (const [name, child] of [...dir.children].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (child instanceof FakeDir) out.push(`${prefix}${name}/`, ...snapshot(child, `${prefix}${name}/`))
    else if (child instanceof FakeFile) out.push(`${prefix}${name} = ${new TextDecoder().decode(child.content)}`)
  }
  return out
}

const controllerFor = (root: FakeDir) =>
  createVersionedFolderController({
    store: createMemoryBindingStore({ newId: () => 'c1'.repeat(16) }),
    locks: memoryLocks(),
    canPick: () => true,
    pickFolder: async () => ({ ok: true, root: asDir(root) }),
    now: () => CREATED,
    newInstanceId: () => 'a'.repeat(32),
    appVersion: 'test',
  })

test('F16 · una carpeta de formato 2 (la crea el controlador) es rechazada por la tarjeta de P1-03 (foreign-manifest) sin escribir nada', async () => {
  const root = new FakeDir('elegida')
  const { binding } = controllerFor(root)
  const chosen = await binding.choose(PROJECT)
  assert.equal(chosen.ok, true, JSON.stringify(chosen))
  assert.equal(binding.getState(PROJECT).phase, 'connected')

  const manifest = (root.children.get('unifc') as FakeDir).text(MANIFEST_FILE)
  assert.equal((JSON.parse(manifest) as { format: number }).format, 2, 'the controller wrote a format 2 manifest')

  const before = snapshot(root)
  assert.deepEqual(await prepareProjectFolder(asDir(root)), { ok: false, code: 'foreign-manifest' })
  assert.deepEqual(snapshot(root), before, 'P1-03 did not write, create or change anything')
})

test('F16 · una carpeta de formato 1 creada por P1-03 abre el camino de migración en la experimental, sin escribir hasta que se confirme', async () => {
  const root = new FakeDir('elegida')
  const prepared = await prepareProjectFolder(asDir(root))
  assert.ok(prepared.ok && prepared.createdManifest, JSON.stringify(prepared))
  const manifest = (root.children.get('unifc') as FakeDir).text(MANIFEST_FILE)
  assert.equal((JSON.parse(manifest) as { format: number }).format, 1, 'P1-03 wrote a format 1 manifest')

  const before = snapshot(root)
  const { binding } = controllerFor(root)
  await binding.choose(PROJECT)
  assert.equal(binding.getState(PROJECT).phase, 'needs-migration', JSON.stringify(binding.getState(PROJECT)))
  assert.deepEqual(snapshot(root), before, 'choosing the folder wrote nothing: the migration needs the person to confirm the plan')
})

test('la tarjeta inicial dice solo lo que sabe: sin selector, sin identificador o «elegir» (nunca un éxito) y cualquier otra fase como estado neutro', () => {
  assert.deepEqual(cardModel({ supported: false, projectId: PROJECT, phase: 'idle' }), { key: 'folderStore.unsupported', phase: 'unsupported' })
  assert.deepEqual(cardModel({ supported: true, projectId: '', phase: 'idle' }), { key: 'folderStore.noProject', phase: 'no-project' })
  assert.deepEqual(cardModel({ supported: true, projectId: PROJECT, phase: 'idle' }), { key: 'folderStore.idle', phase: 'idle' })
  for (const phase of ['working', 'connected', 'blocked', 'failed', 'needs-permission'] as const) {
    assert.equal(cardModel({ supported: true, projectId: PROJECT, phase }).key, 'folderStore.other', phase)
  }
  // «unsupported» wins over the rest: a browser that cannot open folders says so before anything else
  assert.equal(cardModel({ supported: false, projectId: '', phase: 'connected' }).key, 'folderStore.unsupported')
})

test('D26: textos propios en DE/EN/ES con las mismas claves, sin vacíos, todas con el prefijo exclusivo «folderStore.» y cada mensaje de la tarjeta tiene texto', () => {
  const [de, en, es] = [experimentalTexts.de, experimentalTexts.en, experimentalTexts.es]
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort())
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort())
  for (const [language, dictionary] of Object.entries(experimentalTexts)) {
    for (const [key, value] of Object.entries(dictionary)) {
      assert.ok(key.startsWith('folderStore.'), `${language}:${key}`)
      assert.ok(value.trim().length > 0, `${language}:${key}`)
    }
  }
  const keys: MessageKey[] = ['folderStore.unsupported', 'folderStore.noProject', 'folderStore.idle', 'folderStore.other']
  for (const key of keys) for (const language of ['de', 'en', 'es']) assert.notEqual(experimentalText(language, key, { phase: 'x' }), key)
  assert.equal(experimentalText('es', 'folderStore.other', { phase: 'blocked' }), 'Estado: blocked')
  // an unknown language falls back to English; a missing key shows its own name instead of failing
  assert.equal(experimentalText('fr', 'folderStore.title'), en['folderStore.title'])
  assert.equal(experimentalText('en', 'folderStore.nope'), 'folderStore.nope')
})

test('el controlador de la zona se crea sin tocar nada: ni carpeta, ni permiso, ni selector', async () => {
  let picked = 0
  const root = new FakeDir('elegida')
  const { binding } = createVersionedFolderController({
    store: createMemoryBindingStore({ newId: () => 'c1'.repeat(16) }),
    locks: memoryLocks(),
    canPick: () => true,
    pickFolder: async () => (picked++, { ok: true, root: asDir(root) }),
  })
  assert.equal(binding.getState(PROJECT).phase, 'idle')
  assert.equal(picked, 0)
  assert.deepEqual(root.permissionCalls, [])
  assert.deepEqual(snapshot(root), [])
})
