import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import type { DirHandle } from './folderAccess.ts'
import { DomError, FakeDir } from './folderFakeFs.ts'
import { chooseProjectFolder, dropForeignFolder, getFolderState, getProjectFolder, resetProjectFolder } from './projectFolderStore.ts'

// Each dialog answer is queued by the test: a folder, or the error the dialog raises
type Answer = FakeDir | string
const queue: Answer[] = []
const target = globalThis as unknown as { window?: { showDirectoryPicker?: () => Promise<DirHandle> } }

beforeEach(() => {
  queue.length = 0
  resetProjectFolder()
  target.window = {
    showDirectoryPicker: async () => {
      const next = queue.shift()
      if (next === undefined) throw new Error('the test queued no answer')
      if (typeof next === 'string') throw new DomError(next)
      return next as unknown as DirHandle
    },
  }
})
afterEach(() => {
  delete target.window
  resetProjectFolder()
})

const PROJECT_A = '0AAAAAAAAAAAAAAAAAAAAA'
const PROJECT_B = '0BBBBBBBBBBBBBBBBBBBBB'

test('elegida una carpeta: el estado es ready y el handle es el de unifc/ de ESE proyecto', async () => {
  queue.push(new FakeDir('Obra'))
  await chooseProjectFolder(PROJECT_A)

  assert.equal(getFolderState(PROJECT_A).phase, 'ready')
  assert.equal(getProjectFolder(PROJECT_A)?.name, 'unifc')
})

test('un fallo al cambiar de carpeta no deja accesible el handle anterior (estado y handle van juntos)', async () => {
  queue.push(new FakeDir('Obra'))
  await chooseProjectFolder(PROJECT_A)
  assert.ok(getProjectFolder(PROJECT_A))

  for (const failure of ['SecurityError', 'UnknownError']) {
    // Same project, a new attempt that fails: the old folder must not stay usable behind a "failed" screen
    queue.push(new FakeDir('Obra 2'))
    await chooseProjectFolder(PROJECT_A)
    assert.ok(getProjectFolder(PROJECT_A), 'preparado: hay handle')

    queue.push(failure)
    await chooseProjectFolder(PROJECT_A)

    assert.equal(getFolderState(PROJECT_A).phase, 'failed', failure)
    assert.equal(getProjectFolder(PROJECT_A), null, `${failure}: sin handle`)
  }
})

test('un fallo al preparar la carpeta nueva (archivo «unifc» en medio) también suelta el handle anterior', async () => {
  queue.push(new FakeDir('Obra'))
  await chooseProjectFolder(PROJECT_A)

  const blocked = new FakeDir('Ocupada')
  blocked.put('unifc', 'soy un archivo')
  queue.push(blocked)
  await chooseProjectFolder(PROJECT_A)

  assert.deepEqual(getFolderState(PROJECT_A), { phase: 'failed', code: 'name-taken' })
  assert.equal(getProjectFolder(PROJECT_A), null)
  assert.equal(blocked.text('unifc'), 'soy un archivo')
})

test('cancelar el selector mantiene a la vez el estado y el handle anteriores (coherentes)', async () => {
  queue.push(new FakeDir('Obra'))
  await chooseProjectFolder(PROJECT_A)
  const handle = getProjectFolder(PROJECT_A)

  queue.push('AbortError')
  await chooseProjectFolder(PROJECT_A)

  assert.equal(getFolderState(PROJECT_A).phase, 'ready')
  assert.equal(getProjectFolder(PROJECT_A), handle)
})

test('cancelar sin haber elegido nunca nada deja idle y sin handle', async () => {
  queue.push('AbortError')
  await chooseProjectFolder(PROJECT_A)

  assert.equal(getFolderState(PROJECT_A).phase, 'idle')
  assert.equal(getProjectFolder(PROJECT_A), null)
})

test('una carpeta elegida para un proyecto no sirve para otro abierto en la misma pestaña', async () => {
  queue.push(new FakeDir('Obra A'))
  await chooseProjectFolder(PROJECT_A)

  // Otro proyecto: ni handle ni estado «ready» de A
  assert.equal(getProjectFolder(PROJECT_B), null)
  assert.equal(getFolderState(PROJECT_B).phase, 'idle')

  // Al mostrarse el otro proyecto se suelta la carpeta de A, y volver a A no la recupera
  dropForeignFolder(PROJECT_B)
  assert.equal(getProjectFolder(PROJECT_A), null)
  assert.equal(getFolderState(PROJECT_A).phase, 'idle')
})

test('elegir carpeta en otro proyecto empieza de cero: cancelar ahí no resucita la carpeta del proyecto anterior', async () => {
  queue.push(new FakeDir('Obra A'))
  await chooseProjectFolder(PROJECT_A)

  queue.push('AbortError')
  await chooseProjectFolder(PROJECT_B)

  assert.equal(getFolderState(PROJECT_B).phase, 'idle')
  assert.equal(getProjectFolder(PROJECT_B), null)
  assert.equal(getProjectFolder(PROJECT_A), null)
})

test('el mismo proyecto reabierto (mismo GlobalId) conserva su carpeta', async () => {
  queue.push(new FakeDir('Obra'))
  await chooseProjectFolder(PROJECT_A)

  dropForeignFolder(PROJECT_A)
  assert.ok(getProjectFolder(PROJECT_A))
})

test('un proyecto sin identificador estable no puede vincular carpeta y no se escribe nada', async () => {
  const folder = new FakeDir('Obra')
  queue.push(folder)

  await chooseProjectFolder('')

  assert.deepEqual(getFolderState(''), { phase: 'failed', code: 'no-project' })
  assert.equal(getProjectFolder(''), null)
  assert.equal(folder.children.size, 0)
  assert.equal(queue.length, 1, 'ni siquiera se abrió el selector')
})

test('el error de un intento en un proyecto no se muestra en otro', async () => {
  queue.push('SecurityError')
  await chooseProjectFolder(PROJECT_A)
  assert.equal(getFolderState(PROJECT_A).phase, 'failed')

  assert.equal(getFolderState(PROJECT_B).phase, 'idle')
})
