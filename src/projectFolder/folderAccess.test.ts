import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import { DomError, FakeDir, asDir, bytes } from './folderFakeFs.ts'
import { MANIFEST_FILE, PROJECT_FOLDER, canPickFolder, isPlainFileName, pickProjectFolder, prepareProjectFolder, saveInProjectFolder, type DirHandle } from './folderAccess.ts'

// The picker lives on `window`; tests install a fake one and always remove it
const target = globalThis as unknown as { window?: { showDirectoryPicker?: unknown } }
afterEach(() => {
  delete target.window
})
const installPicker = (picker: (() => Promise<unknown>) | undefined) => {
  target.window = picker ? { showDirectoryPicker: picker } : {}
}

// ---- Selector: unsupported browser, cancellation, denied permission ------------------------------------------------------

test('sin selector de carpetas (Firefox, Safari) la app lo dice y no lanza', async () => {
  installPicker(undefined)
  assert.equal(canPickFolder(), false)
  assert.deepEqual(await pickProjectFolder(), { ok: false, code: 'unsupported' })
})

test('cerrar el selector sin elegir (AbortError) es una cancelación, no un error', async () => {
  installPicker(async () => {
    throw new DomError('AbortError')
  })
  assert.deepEqual(await pickProjectFolder(), { ok: false, code: 'cancelled' })
})

test('el navegador bloquea el selector (SecurityError / NotAllowedError): permiso denegado', async () => {
  for (const name of ['SecurityError', 'NotAllowedError']) {
    installPicker(async () => {
      throw new DomError(name)
    })
    assert.deepEqual(await pickProjectFolder(), { ok: false, code: 'denied' }, name)
  }
})

test('un fallo inesperado del selector se informa como error de escritura, no se propaga', async () => {
  installPicker(async () => {
    throw new DomError('UnknownError')
  })
  assert.deepEqual(await pickProjectFolder(), { ok: false, code: 'write-failed' })
})

test('elegida la carpeta, si el permiso de escritura se rechaza: denegado y no se escribe nada', async () => {
  const root = new FakeDir('Mi proyecto', {}, 'prompt', 'denied')
  installPicker(async () => root)
  assert.deepEqual(await pickProjectFolder(), { ok: false, code: 'denied' })
  assert.equal(root.children.size, 0)
})

test('elegida la carpeta, si el permiso estaba en «preguntar» y se concede, se devuelve la carpeta', async () => {
  const root = new FakeDir('Mi proyecto', {}, 'prompt', 'granted')
  installPicker(async () => root)
  const result = await pickProjectFolder()
  assert.ok(result.ok && result.root === (root as unknown as DirHandle))
})

// ---- Estructura unifc/ ----------------------------------------------------------------------------------------------------

test('carpeta vacía: se crean unifc/ y unifc.json, y nada más', async () => {
  const root = new FakeDir('vacía')
  const result = await prepareProjectFolder(asDir(root))

  assert.ok(result.ok)
  assert.deepEqual([result.createdFolder, result.createdManifest, result.existingEntries], [true, true, 0])
  assert.deepEqual([...root.children.keys()], [PROJECT_FOLDER])
  const manifest = JSON.parse((root.children.get(PROJECT_FOLDER) as FakeDir).text(MANIFEST_FILE)) as { app: string; format: number }
  assert.deepEqual([manifest.app, manifest.format], ['UniFC', 1])
})

test('carpeta con archivos y carpetas: se conservan intactos y se informa de cuántos había', async () => {
  const root = new FakeDir('con datos')
  root.put('Plano EG.pdf', 'PDF-original')
  root.put('Presupuesto.xlsx', 'XLSX-original')
  root.children.set('Fotos', new FakeDir('Fotos'))

  const result = await prepareProjectFolder(asDir(root))

  assert.ok(result.ok && result.existingEntries === 3)
  assert.equal(root.text('Plano EG.pdf'), 'PDF-original')
  assert.equal(root.text('Presupuesto.xlsx'), 'XLSX-original')
  assert.ok(root.children.get('Fotos') instanceof FakeDir)
  assert.deepEqual([...root.children.keys()].sort(), ['Fotos', 'Plano EG.pdf', 'Presupuesto.xlsx', PROJECT_FOLDER])
})

test('repetir la preparación sobre una carpeta ya preparada no cambia nada ni sobrescribe el manifiesto', async () => {
  const root = new FakeDir('dos veces')
  await prepareProjectFolder(asDir(root))
  const project = root.children.get(PROJECT_FOLDER) as FakeDir
  const first = project.text(MANIFEST_FILE)
  project.put('Modelo.ifc', 'IFC-del-usuario')

  const again = await prepareProjectFolder(asDir(root))

  assert.ok(again.ok)
  assert.deepEqual([again.createdFolder, again.createdManifest, again.existingProjectEntries], [false, false, 2])
  assert.equal(project.text(MANIFEST_FILE), first)
  assert.equal(project.text('Modelo.ifc'), 'IFC-del-usuario')
})

test('ya existe una carpeta unifc/ ajena sin unifc.json: se respeta su contenido y se añade solo el manifiesto', async () => {
  const root = new FakeDir('ajena')
  const foreign = new FakeDir('unifc')
  foreign.put('notas.txt', 'de otra persona')
  root.children.set('unifc', foreign)

  const result = await prepareProjectFolder(asDir(root))

  assert.ok(result.ok && !result.createdFolder && result.createdManifest && result.existingProjectEntries === 1)
  assert.equal(foreign.text('notas.txt'), 'de otra persona')
})

test('un unifc.json que no es de UniFC (o de un formato más nuevo) no se toca: bloqueado', async () => {
  for (const content of ['{"app":"Otra","format":1}', 'esto no es JSON', '{"app":"UniFC","format":99}']) {
    const root = new FakeDir('ajeno')
    const foreign = new FakeDir('unifc')
    foreign.put(MANIFEST_FILE, content)
    root.children.set('unifc', foreign)

    assert.deepEqual(await prepareProjectFolder(asDir(root)), { ok: false, code: 'foreign-manifest' }, content)
    assert.equal(foreign.text(MANIFEST_FILE), content, 'el archivo sigue igual')
  }
})

test('un ARCHIVO llamado unifc en la carpeta elegida: bloqueado, sin borrarlo ni reemplazarlo', async () => {
  const root = new FakeDir('conflicto')
  root.put('unifc', 'soy un archivo')

  assert.deepEqual(await prepareProjectFolder(asDir(root)), { ok: false, code: 'name-taken' })
  assert.equal(root.text('unifc'), 'soy un archivo')
})

test('un unifc.json vacío (restos de una escritura cortada) se vuelve a escribir: no se pierde nada', async () => {
  const root = new FakeDir('restos')
  const project = new FakeDir('unifc')
  project.put(MANIFEST_FILE, '')
  root.children.set('unifc', project)

  const result = await prepareProjectFolder(asDir(root))

  assert.ok(result.ok && result.createdManifest)
  assert.match(project.text(MANIFEST_FILE), /"app": "UniFC"/)
})

// ---- Errores de permiso y de escritura -------------------------------------------------------------------------------------

test('permiso retirado durante la preparación: denegado, sin excepción', async () => {
  const root = new FakeDir('retirado', { denyAccess: true })
  assert.deepEqual(await prepareProjectFolder(asDir(root)), { ok: false, code: 'denied' })
})

test('error al escribir el manifiesto (disco lleno): write-failed y se aborta el flujo de escritura', async () => {
  const root = new FakeDir('lleno', { failWrite: MANIFEST_FILE })
  const result = await prepareProjectFolder(asDir(root))

  assert.deepEqual(result, { ok: false, code: 'write-failed' })
  assert.deepEqual((root.children.get(PROJECT_FOLDER) as FakeDir).aborted, [MANIFEST_FILE])
})

test('un fallo al cerrar el flujo (close) también es write-failed', async () => {
  const root = new FakeDir('cierre', { failClose: MANIFEST_FILE })
  assert.deepEqual(await prepareProjectFolder(asDir(root)), { ok: false, code: 'write-failed' })
})

// ---- Guardar archivos: nunca se sobrescribe sin confirmar, nunca se borra ---------------------------------------------------

test('create-only: un archivo nuevo se crea; uno existente NO se toca', async () => {
  const folder = new FakeDir('unifc')

  assert.deepEqual(await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('uno'), 'create-only'), { ok: true, replaced: false })
  assert.deepEqual(await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('dos'), 'create-only'), { ok: false, code: 'exists' })
  assert.equal(folder.text('a.ifc'), 'uno')
})

test('replace sin confirmación o con confirmación negada: no se sobrescribe', async () => {
  const folder = new FakeDir('unifc')
  folder.put('a.ifc', 'original')

  assert.deepEqual(await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('nuevo'), 'replace'), { ok: false, code: 'declined' })
  assert.deepEqual(await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('nuevo'), 'replace', () => false), { ok: false, code: 'declined' })
  assert.equal(folder.text('a.ifc'), 'original')
})

test('replace con confirmación: se sobrescribe y se pregunta por el nombre correcto', async () => {
  const folder = new FakeDir('unifc')
  folder.put('a.ifc', 'original')
  const asked: string[] = []

  const result = await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('nuevo'), 'replace', name => (asked.push(name), true))

  assert.deepEqual(result, { ok: true, replaced: true })
  assert.deepEqual(asked, ['a.ifc'])
  assert.equal(folder.text('a.ifc'), 'nuevo')
})

test('error de escritura al reemplazar: el archivo original queda intacto', async () => {
  for (const faults of [{ failWrite: 'a.ifc' }, { failClose: 'a.ifc' }]) {
    const folder = new FakeDir('unifc', faults)
    folder.put('a.ifc', 'original')

    const result = await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('nuevo'), 'replace', () => true)

    assert.deepEqual(result, { ok: false, code: 'write-failed' })
    assert.equal(folder.text('a.ifc'), 'original', JSON.stringify(faults))
  }
})

test('una carpeta con el nombre del archivo cuenta como existente y no se toca', async () => {
  const folder = new FakeDir('unifc')
  folder.children.set('a.ifc', new FakeDir('a.ifc'))

  assert.deepEqual(await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('x'), 'replace', () => true), { ok: false, code: 'exists' })
})

test('permiso denegado al guardar: denied', async () => {
  const folder = new FakeDir('unifc', { denyAccess: true })
  assert.deepEqual(await saveInProjectFolder(asDir(folder), 'a.ifc', bytes('x'), 'create-only'), { ok: false, code: 'denied' })
})

test('nombres con ruta o caracteres peligrosos se rechazan antes de tocar el disco', async () => {
  const folder = new FakeDir('unifc')
  for (const name of ['', ' ', '.', '..', '../fuera.ifc', 'a/b.ifc', 'a\\b.ifc', 'C:evil.ifc', 'a\u0000.ifc', ' espacio.ifc']) {
    assert.deepEqual(await saveInProjectFolder(asDir(folder), name, bytes('x'), 'create-only'), { ok: false, code: 'invalid-name' }, JSON.stringify(name))
  }
  assert.equal(folder.children.size, 0)
  assert.ok(isPlainFileName('Proyecto Sintético (v2).ifc'))
})

test('el módulo no sabe borrar: no usa removeEntry en ningún sitio', () => {
  const source = readFileSync(new URL('./folderAccess.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /removeEntry/)
})

test('el manifiesto unifc.json no se puede sobrescribir con el guardado genérico, ni con replace confirmado ni con otra capitalización', async () => {
  const folder = new FakeDir('unifc')
  folder.put(MANIFEST_FILE, '{"app":"UniFC","format":1}')

  for (const name of [MANIFEST_FILE, 'UNIFC.JSON', 'Unifc.Json']) {
    for (const policy of ['create-only', 'replace'] as const) {
      assert.deepEqual(await saveInProjectFolder(asDir(folder), name, bytes('{"app":"Otra"}'), policy, () => true), { ok: false, code: 'protected' }, `${name} ${policy}`)
    }
  }
  assert.equal(folder.text(MANIFEST_FILE), '{"app":"UniFC","format":1}')
  assert.equal(folder.children.size, 1, 'tampoco se crea una copia con otra capitalización')
})

test('el manifiesto solo vale con un número de versión entero y admitido (1)', async () => {
  const valid = ['{"app":"UniFC","format":1}']
  const invalid = ['{"app":"UniFC","format":1.5}', '{"app":"UniFC","format":0}', '{"app":"UniFC","format":-1}', '{"app":"UniFC","format":"1"}', '{"app":"UniFC","format":null}', '{"app":"UniFC"}', '{"app":"UniFC","format":2}', '{"app":"UniFC","format":1e3}']

  for (const content of valid) {
    const root = new FakeDir('ok')
    const project = new FakeDir('unifc')
    project.put(MANIFEST_FILE, content)
    root.children.set('unifc', project)
    const result = await prepareProjectFolder(asDir(root))
    assert.ok(result.ok && !result.createdManifest, content)
  }
  for (const content of invalid) {
    const root = new FakeDir('mal')
    const project = new FakeDir('unifc')
    project.put(MANIFEST_FILE, content)
    root.children.set('unifc', project)
    assert.deepEqual(await prepareProjectFolder(asDir(root)), { ok: false, code: 'foreign-manifest' }, content)
    assert.equal(project.text(MANIFEST_FILE), content)
  }
})
