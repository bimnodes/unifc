import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BLOB_ROOT, DEFAULT_MAX_BLOB_BYTES, blobDirectory, createBlobStore, isBlobHash, type BlobRef, type BlobStoreOptions } from './blobStore.ts'
import type { StorageAdapter } from './contract.ts'
import { memoryLocks, sharedMemoryLocks } from './locks.ts'
import { sha256 } from './sha256.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'

const bytes = (text: string) => new TextEncoder().encode(text)
const ref = async (data: Uint8Array): Promise<BlobRef> => ({ hash: await sha256(data), size: data.length })

// Attempt names from a counter, so a test knows which file is which. `counter.n` can be shared across "reboots".
const counter = () => {
  const state = { n: 0 }
  return { state, next: () => (++state.n).toString(16).padStart(32, '0') }
}
const storeOn = (adapter: StorageAdapter, extra: BlobStoreOptions = {}, ids = counter()) => ({ store: createBlobStore(adapter, { locks: sharedMemoryLocks(), newAttemptId: ids.next, ...extra }), ids })
const attemptPath = async (data: Uint8Array, n: number) => `${blobDirectory((await ref(data)).hash)}/${n.toString(16).padStart(32, '0')}.bin`
const writeBoundaries = new Set(['mkdir', 'open', 'write', 'close', 'ack'])

// ---- Basics ----------------------------------------------------------------------------------------------------------------

test('put guarda un bloque en blobs/<aa>/<sha256>/<intento>.bin y get lo devuelve verificado', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('Contenido IFC de ejemplo')
  const expected = await ref(data)

  const put = await store.put(data)
  assert.ok(put.ok)
  assert.deepEqual([put.ref, put.status, put.recoveredAfterError], [expected, 'stored', false])
  assert.ok(isBlobHash(expected.hash))
  assert.deepEqual(Object.keys(fs.state()).filter(key => !key.endsWith('/')), [`${BLOB_ROOT}/${expected.hash.slice(0, 2)}/${expected.hash}/00000000000000000000000000000001.bin`])

  const got = await store.get(expected)
  assert.ok(got.ok)
  assert.deepEqual(got.bytes, data)
  assert.deepEqual(await store.has(expected), { ok: true, value: true })
})

test('bytes binarios, vacío y 1 MiB vuelven idénticos', async () => {
  const { store } = storeOn(new SimFs().adapter())
  for (const data of [Uint8Array.from({ length: 256 }, (_, i) => i), new Uint8Array(), Uint8Array.from({ length: 1024 * 1024 }, (_, i) => (i * 7 + 3) & 255)]) {
    const put = await store.put(data)
    assert.ok(put.ok)
    const got = await store.get(put.ref)
    assert.ok(got.ok)
    assert.deepEqual(got.bytes, data)
  }
})

test('idempotente: guardar lo mismo otra vez devuelve «exists», verifica y NO escribe nada', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('igual')
  await store.put(data)
  const before = fs.digest()
  fs.trace.length = 0

  const again = await store.put(data)
  assert.ok(again.ok && again.status === 'exists')
  assert.deepEqual(fs.digest(), before)
  assert.equal(fs.trace.filter(event => writeBoundaries.has(event.boundary)).length, 0, 'ninguna frontera de escritura')
})

test('el contenido distinto va a bloques distintos y no se mezcla', async () => {
  const { store } = storeOn(new SimFs().adapter())
  const [a, b] = [bytes('uno'), bytes('dos')]
  const [putA, putB] = [await store.put(a), await store.put(b)]
  assert.ok(putA.ok && putB.ok && putA.ref.hash !== putB.ref.hash)
  assert.deepEqual((await store.get(putA.ref) as { bytes: Uint8Array }).bytes, a)
  assert.deepEqual((await store.get(putB.ref) as { bytes: Uint8Array }).bytes, b)
})

test('entradas inválidas: no se toca el disco', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter(), { maxBytes: 10 })

  const notBytes = await store.put('texto' as unknown as Uint8Array)
  assert.deepEqual([notBytes.ok, !notBytes.ok && notBytes.code], [false, 'invalid-input'])
  const big = await store.put(new Uint8Array(11))
  assert.deepEqual([big.ok, !big.ok && big.code, !big.ok && big.outcome], [false, 'too-large', 'not-stored'])
  assert.equal((await store.put(new Uint8Array(10))).ok, true, 'justo en el límite sí')

  const hash = 'a'.repeat(64)
  for (const bad of [{ hash: 'zz', size: 1 }, { hash, size: -1 }, { hash, size: 1.5 }, { hash: hash.toUpperCase(), size: 1 }, null as unknown as BlobRef]) {
    const got = await store.get(bad)
    assert.deepEqual([got.ok, !got.ok && got.code], [false, 'invalid-input'], JSON.stringify(bad))
  }
  assert.equal(fs.trace.filter(event => event.path === '' || event.path.startsWith('blobs/aa')).length, 0)
  assert.ok(DEFAULT_MAX_BLOB_BYTES > 0)
})

test('get de lo que no existe: not-found', async () => {
  const { store } = storeOn(new SimFs().adapter())
  assert.deepEqual(await store.get(await ref(bytes('nunca guardado'))), { ok: false, code: 'not-found', ignored: [] })
  assert.deepEqual(await store.has(await ref(bytes('nunca guardado'))), { ok: true, value: false })
})

// ---- Corruption and unexpected content: rejected, never touched -----------------------------------------------------------

test('un bloque corrupto (un bit cambiado) se rechaza con «corrupt» y queda exactamente como estaba', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('contenido importante')
  const put = await store.put(data)
  assert.ok(put.ok)
  fs.corrupt(await attemptPath(data, 1), { flip: 3 })
  const damaged = fs.digest()

  const got = await store.get(put.ref)
  assert.deepEqual([got.ok, !got.ok && got.code, got.ignored], [false, 'corrupt', [{ name: '00000000000000000000000000000001.bin', reason: 'hash-mismatch' }]])
  assert.deepEqual(await store.has(put.ref), { ok: true, value: false })
  assert.deepEqual(fs.digest(), damaged, 'ni sobrescrito, ni borrado, ni reparado')
})

test('contenido truncado, vacío o de otro tamaño: cada uno con su motivo, ninguno se toca', async () => {
  const data = bytes('0123456789')
  for (const [how, reason] of [[{ truncate: 4 }, 'size-mismatch'], ['empty', 'empty']] as const) {
    const fs = new SimFs()
    const { store } = storeOn(fs.adapter())
    const put = await store.put(data)
    assert.ok(put.ok)
    fs.corrupt(await attemptPath(data, 1), how)
    const damaged = fs.digest()

    const got = await store.get(put.ref)
    assert.deepEqual([got.ok, got.ignored.map(item => item.reason)], [false, [reason]])
    assert.deepEqual(fs.digest(), damaged)
  }
})

test('un tamaño esperado distinto del real hace fallar la verificación aunque el hash coincida con el nombre', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('abcdef')
  const put = await store.put(data)
  assert.ok(put.ok)
  const got = await store.get({ hash: put.ref.hash, size: put.ref.size + 1 })
  assert.deepEqual([got.ok, !got.ok && got.code, got.ignored[0]?.reason], [false, 'corrupt', 'size-mismatch'])
})

test('guardar de nuevo junto a un bloque corrupto escribe OTRO intento y get devuelve el bueno; el corrupto sigue ahí', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('mismo contenido')
  await store.put(data)
  const corruptPath = await attemptPath(data, 1)
  fs.corrupt(corruptPath, { flip: 0 })
  const corruptBytes = fs.digest()[corruptPath]

  const second = await store.put(data)
  assert.ok(second.ok && second.status === 'stored')
  assert.deepEqual(second.ignored, [{ name: '00000000000000000000000000000001.bin', reason: 'hash-mismatch' }])
  assert.equal(fs.digest()[corruptPath], corruptBytes, 'el corrupto no se tocó')
  const got = await store.get(second.ref)
  assert.ok(got.ok)
  assert.deepEqual(got.bytes, data)
  assert.equal(got.attempt, '00000000000000000000000000000002.bin')
})

test('entradas inesperadas (una carpeta, un archivo con otro nombre, contenido ajeno) se ignoran, se informan y no se tocan', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('con intrusos')
  const target = await ref(data)
  const dir = blobDirectory(target.hash)
  fs.seed(`${dir}/notas.txt`, 'no soy un intento')
  fs.seed(`${dir}/sub/otro.bin`, 'carpeta intrusa')
  fs.seed(`${dir}/ffffffffffffffffffffffffffffffff.bin`, 'contenido de otro bloque con nombre de intento')
  const before = fs.digest()

  const put = await store.put(data)
  assert.ok(put.ok && put.status === 'stored')
  assert.deepEqual(put.ignored.map(item => `${item.name}:${item.reason}`).sort(), ['ffffffffffffffffffffffffffffffff.bin:size-mismatch', 'notas.txt:unexpected-entry', 'sub:unexpected-entry'])
  for (const [path, hex] of Object.entries(before)) assert.equal(fs.digest()[path], hex, `${path} cambió`)
})

test('lo que lee y escribe el almacén: solo createIfAbsent para escribir (jamás writeAtomic), nunca borra y nunca pisa', async () => {
  const fs = new SimFs()
  const calls: string[] = []
  const inner = fs.adapter()
  const spy: StorageAdapter = {
    capabilities: inner.capabilities,
    read: (path, options) => (calls.push('read'), inner.read(path, options)),
    size: path => (calls.push('size'), inner.size(path)),
    exists: path => (calls.push('exists'), inner.exists(path)),
    list: path => (calls.push('list'), inner.list(path)),
    writeAtomic: (path, data) => (calls.push('writeAtomic'), inner.writeAtomic(path, data)),
    createIfAbsent: (path, data) => (calls.push('createIfAbsent'), inner.createIfAbsent(path, data)),
  }
  const { store } = storeOn(spy)
  const data = bytes('espía')
  const put = await store.put(data)
  assert.ok(put.ok)
  fs.corrupt(await attemptPath(data, 1), 'empty')
  await store.put(data)
  await store.get(put.ref)
  await store.inspect(put.ref)

  assert.equal(calls.includes('writeAtomic'), false)
  assert.ok(calls.includes('createIfAbsent'))
})

// ---- Interrupted attempts and retries -------------------------------------------------------------------------------------

test('corte en CADA frontera de put: el reintento termina, verifica, y no toca ni un solo byte de lo que dejó el corte', async () => {
  const data = bytes('un IFC que se corta')
  const target = await ref(data)
  const left: Record<string, string> = {}

  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    async adapter => storeOn(adapter).store.put(data),
    async (fs, crashedAt) => {
      const afterCut = fs.digest()
      // «Reiniciado», el reintento usa la MISMA secuencia de nombres: choca con el archivo del corte y toma otro
      const retry = await storeOn(fs.adapter()).store.put(data)

      assert.ok(retry.ok, `${crashedAt.boundary}: ${JSON.stringify(retry)}`)
      assert.deepEqual(await storeOn(fs.adapter()).store.has(target), { ok: true, value: true })
      for (const [path, hex] of Object.entries(afterCut)) assert.equal(fs.digest()[path], hex, `${crashedAt.boundary}: ${path} cambió`)
      left[crashedAt.boundary] = `${Object.keys(afterCut).length} archivo(s) tras el corte → ${retry.status}${retry.attempt === '00000000000000000000000000000001.bin' ? '' : ' (otro intento)'}`
    }
  )

  // check list read mkdir mkdir mkdir open write close ack read: lo que importa es que se probó en todas
  assert.ok(boundaries.some(event => event.boundary === 'write') && boundaries.some(event => event.boundary === 'close') && boundaries.some(event => event.boundary === 'ack'))
  assert.match(left.write, /1 archivo\(s\) tras el corte → stored \(otro intento\)/, 'cortado en write: un archivo vacío, y el reintento escribe otro')
  assert.match(left.ack, /→ exists/, 'cortado tras publicar: el reintento reutiliza el bloque verificado sin escribir')
})

test('corte en cada frontera cuando el bloque ya existe: solo hay lecturas, y nada cambia', async () => {
  const data = bytes('ya estaba')
  const target = await ref(data)
  const seeded = () => {
    const fs = new SimFs()
    fs.seed(`${blobDirectory(target.hash)}/00000000000000000000000000000001.bin`, data)
    return fs
  }
  const expected = seeded().digest()

  const boundaries = await forEachCrashPoint(seeded, adapter => storeOn(adapter).store.put(data), fs => assert.deepEqual(fs.digest(), expected))
  assert.ok(boundaries.length >= 2)
  assert.ok(boundaries.every(event => !writeBoundaries.has(event.boundary)), 'ninguna frontera de escritura')
})

test('un archivo vacío dejado por un corte jamás se sobrescribe: el reintento escribe otro intento y el vacío se queda', async () => {
  const fs = new SimFs()
  const data = bytes('interrumpido')
  fs.rules.push({ boundary: 'write', action: 'crash' })
  await assert.rejects(storeOn(fs.adapter()).store.put(data))
  fs.restart()
  fs.rules.length = 0
  const emptyPath = await attemptPath(data, 1)
  assert.equal(fs.text(emptyPath), '', 'el corte dejó un archivo vacío')

  const { store } = storeOn(fs.adapter())
  const retry = await store.put(data)
  assert.ok(retry.ok && retry.status === 'stored')
  assert.deepEqual(retry.ignored, [{ name: '00000000000000000000000000000001.bin', reason: 'empty' }])
  assert.equal(fs.text(emptyPath), '', 'el vacío sigue igual')
  assert.equal(fs.text(await attemptPath(data, 2)), 'interrumpido')
})

test('resultado desconocido (el dato se publicó y el llamador recibe un error): se comprueba antes de decidir y se acepta sin duplicar', async () => {
  const fs = new SimFs()
  fs.rules.push({ op: 'createIfAbsent', boundary: 'ack', action: 'io' })
  const data = bytes('publicado pero sin confirmar')
  const { store } = storeOn(fs.adapter())

  const put = await store.put(data)

  assert.ok(put.ok)
  assert.deepEqual([put.status, put.recoveredAfterError, put.attempt], ['stored', true, '00000000000000000000000000000001.bin'])
  assert.deepEqual(Object.keys(fs.state()).filter(key => key.endsWith('.bin')).length, 1, 'no se escribió un segundo intento')
})

test('resultado desconocido que NO se puede comprobar (la lectura también falla): outcome «unknown», nunca éxito ni fallo definitivo', async () => {
  const fs = new SimFs()
  fs.rules.push({ op: 'createIfAbsent', boundary: 'ack', action: 'io' })
  fs.rules.push({ op: 'list', nth: 2, action: 'denied' })
  const put = await storeOn(fs.adapter()).store.put(bytes('no comprobable'))

  assert.deepEqual([put.ok, !put.ok && put.outcome, !put.ok && put.code], [false, 'unknown', 'io-error'])
  fs.rules.length = 0
  const retry = await storeOn(fs.adapter(), {}, counter()).store.put(bytes('no comprobable'))
  assert.ok(retry.ok && retry.status === 'exists', 'al poder verificar, el bloque ya estaba')
})

test('fallos de escritura en open, write o close: io-error con outcome «not-stored»; el reintento funciona y deja el vacío intacto', async () => {
  for (const boundary of ['open', 'write', 'close'] as const) {
    const fs = new SimFs()
    fs.rules.push({ op: 'createIfAbsent', boundary, action: 'io' })
    const data = bytes('disco lleno')
    const first = await storeOn(fs.adapter()).store.put(data)
    assert.deepEqual([first.ok, !first.ok && first.code, !first.ok && first.outcome], [false, 'io-error', 'not-stored'], boundary)

    fs.rules.length = 0
    const before = fs.digest()
    const retry = await storeOn(fs.adapter(), {}, counter()).store.put(data)
    assert.ok(retry.ok, boundary)
    for (const [path, hex] of Object.entries(before)) assert.equal(fs.digest()[path], hex, `${boundary}: ${path}`)
  }
})

test('permiso revocado: en cualquier operación denied, sin excepción y sin dejar nada a medias', async () => {
  for (const [name, rule] of [
    ['listar', { op: 'list' as const, action: 'denied' as const }],
    ['escribir', { op: 'createIfAbsent' as const, action: 'denied' as const }],
  ]) {
    const fs = new SimFs()
    fs.rules.push(rule)
    const put = await storeOn(fs.adapter()).store.put(bytes('revocado'))
    assert.deepEqual([put.ok, !put.ok && put.code], [false, 'denied'], name)
  }

  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const stored = await store.put(bytes('lectura revocada'))
  assert.ok(stored.ok)
  fs.rules.push({ op: 'read', action: 'denied', repeat: true })
  const got = await store.get(stored.ref)
  assert.deepEqual([got.ok, !got.ok && got.code], [false, 'denied'], 'no es «corrupt»: no se pudo leer')
})

test('fallo de lectura al verificar: io-error, no «corrupt»; guardar sigue siendo posible con otro intento', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('lectura inestable')
  const stored = await store.put(data)
  assert.ok(stored.ok)

  fs.rules.push({ op: 'read', action: 'io', repeat: true })
  const got = await store.get(stored.ref)
  assert.deepEqual([got.ok, !got.ok && got.code], [false, 'io-error'])

  fs.rules.length = 0
  assert.equal((await store.get(stored.ref)).ok, true, 'cuando la lectura vuelve, el bloque está intacto')
})

test('escritura que no se lee igual (verify-failed): se informa, no se repara y el archivo queda como está', async () => {
  const fs = new SimFs()
  fs.hook = event => {
    if (event.op === 'createIfAbsent' && event.boundary === 'ack') fs.corrupt(event.path, { flip: 0 })
  }
  const { store } = storeOn(fs.adapter())
  const put = await store.put(bytes('se corrompe al publicar'))

  assert.deepEqual([put.ok, !put.ok && put.code, !put.ok && put.outcome], [false, 'verify-failed', 'not-stored'])
  const damaged = fs.digest()
  assert.equal(Object.keys(damaged).filter(path => path.endsWith('.bin')).length, 1)
  fs.hook = undefined
  const retry = await store.put(bytes('se corrompe al publicar'))
  assert.ok(retry.ok && retry.status === 'stored', 'el reintento escribe otro intento')
  for (const [path, hex] of Object.entries(damaged)) assert.equal(fs.digest()[path], hex)
})

test('pérdida de energía tras un guardado verificado (L1 no es L2): get dice «corrupt» (vacío) y guardar de nuevo lo recupera sin tocar el vacío', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('verificado pero no durable')
  const put = await store.put(data)
  assert.ok(put.ok)
  assert.equal((await store.get(put.ref)).ok, true, 'verificado por relectura')

  fs.powerLoss(1)
  const got = await store.get(put.ref)
  assert.deepEqual([got.ok, !got.ok && got.code, got.ignored[0]?.reason], [false, 'corrupt', 'empty'])

  const retry = await store.put(data)
  assert.ok(retry.ok && retry.status === 'stored')
  assert.equal(fs.text(await attemptPath(data, 1)), '', 'el archivo vacío que dejó la pérdida no se tocó')
})

// ---- Concurrent writers ----------------------------------------------------------------------------------------------------

test('dos escritores del mismo contenido con el cerrojo compartido: uno escribe, el otro encuentra el bloque verificado', async () => {
  const fs = new SimFs()
  const ids = counter()
  const a = createBlobStore(fs.adapter('A'), { newAttemptId: ids.next })
  const b = createBlobStore(fs.adapter('B'), { newAttemptId: ids.next })
  const data = bytes('carrera con cerrojo')

  const [x, y] = await Promise.all([a.put(data), b.put(data)])

  assert.ok(x.ok && y.ok)
  assert.deepEqual([x.status, y.status], ['stored', 'exists'])
  assert.equal(Object.keys(fs.state()).filter(key => key.endsWith('.bin')).length, 1)
})

test('SIN cerrojo (dos procesos que no se ven) y con el hueco abierto: ambos escriben SU intento, ambos verifican, y ninguno pisa al otro', async () => {
  const fs = new SimFs()
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  let reached!: () => void
  const paused = new Promise<void>(resolve => (reached = resolve))
  let armed = true
  fs.hook = async event => {
    if (event.process === 'A' && event.boundary === 'open' && armed) {
      armed = false
      reached()
      await gate
    }
  }
  const ids = counter()
  // Cerrojos independientes a propósito: es el caso de dos navegadores, dos equipos o un sincronizador
  const a = createBlobStore(fs.adapter('A'), { locks: memoryLocks(), newAttemptId: ids.next })
  const b = createBlobStore(fs.adapter('B'), { locks: memoryLocks(), newAttemptId: ids.next })
  const data = bytes('carrera sin cerrojo')

  // A comprueba que no hay nada y se queda parado justo antes de abrir su archivo; B entra, escribe y verifica
  const first = a.put(data)
  await paused
  const putB = await b.put(data)
  const bFile = Object.keys(fs.state()).find(key => key.endsWith('.bin')) as string
  const bContent = fs.digest()[bFile]
  release()
  const putA = await first

  assert.ok(putA.ok && putB.ok)
  const files = Object.keys(fs.state()).filter(key => key.endsWith('.bin'))
  assert.equal(files.length, 2, 'dos intentos, dos archivos')
  assert.equal(fs.digest()[bFile], bContent, 'el archivo de B no fue pisado')
  const got = await a.get(putA.ref)
  assert.ok(got.ok)
  assert.deepEqual(got.bytes, data)
})

test('contenidos distintos a la vez no se estorban', async () => {
  const fs = new SimFs()
  const ids = counter()
  const store = createBlobStore(fs.adapter(), { newAttemptId: ids.next })
  const items = Array.from({ length: 6 }, (_, i) => bytes(`bloque ${i}`))
  const results = await Promise.all(items.map(item => store.put(item)))
  for (const [i, result] of results.entries()) {
    assert.ok(result.ok && result.status === 'stored')
    const got = await store.get(result.ref)
    assert.ok(got.ok)
    assert.deepEqual(got.bytes, items[i])
  }
})

// ---- Read-only inspection, determinism ----------------------------------------------------------------------------------

test('inspect no escribe nunca y cuenta cada intento: válido, vacío, corrupto, ajeno', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('inspeccionado')
  const put = await store.put(data)
  assert.ok(put.ok)
  const dir = blobDirectory(put.ref.hash)
  fs.seed(`${dir}/00000000000000000000000000000000.bin`, '')
  fs.seed(`${dir}/000000000000000000000000000000aa.bin`, 'otra cosa')
  fs.seed(`${dir}/extra.txt`, 'x')
  fs.trace.length = 0
  const before = fs.digest()

  const report = await store.inspect(put.ref)

  assert.ok(report.ok)
  assert.deepEqual(report.attempts.map(attempt => `${attempt.name}:${attempt.status}`), [
    '00000000000000000000000000000000.bin:empty',
    '00000000000000000000000000000001.bin:valid',
    '000000000000000000000000000000aa.bin:size-mismatch',
    'extra.txt:unexpected-entry',
  ])
  assert.equal(fs.trace.filter(event => writeBoundaries.has(event.boundary)).length, 0)
  assert.deepEqual(fs.digest(), before)
})

test('determinista: el mismo escenario deja el mismo estado y la misma traza', async () => {
  const run = async () => {
    const fs = new SimFs()
    fs.rules.push({ op: 'createIfAbsent', boundary: 'close', nth: 1, action: 'io' })
    const { store } = storeOn(fs.adapter())
    await store.put(bytes('uno'))
    await store.put(bytes('uno'))
    await store.put(bytes('dos'))
    return { state: fs.state(), trace: fs.trace }
  }
  const first = await run()
  assert.deepEqual(await run(), first)
})

test('la estructura de rutas permite recuperar un intento interrumpido sin reparar nada (el conflicto del plan queda resuelto)', async () => {
  // Con la ruta del plan (blobs/<aa>/<sha256>.bin) un corte dejaba un vacío en la ruta FINAL y reintentar exigía pisarlo.
  const fs = new SimFs()
  const data = bytes('conflicto de rutas')
  const target = await ref(data)
  fs.seed(`${BLOB_ROOT}/${target.hash.slice(0, 2)}/${target.hash}.bin`, '')

  const put = await storeOn(fs.adapter()).store.put(data)
  assert.ok(put.ok && put.status === 'stored')
  assert.equal(fs.text(`${BLOB_ROOT}/${target.hash.slice(0, 2)}/${target.hash}.bin`), '', 'el vacío de la estructura antigua ni se mira ni se pisa')
})

test('límite provisional de un bloque: 50 MiB (fijado con las mediciones del banco; subirlo exige medir de nuevo)', () => {
  assert.equal(DEFAULT_MAX_BLOB_BYTES, 50 * 1024 * 1024)
  assert.equal(createBlobStore(new SimFs().adapter()).maxBytes, DEFAULT_MAX_BLOB_BYTES)
})

// ---- Memory: every read is bounded by the limit, and no attempt is loaded unless its physical size is the referenced one -------

interface Call {
  op: 'read' | 'size' | 'list' | 'createIfAbsent' | 'writeAtomic' | 'exists'
  path: string
  maxBytes?: number
}

// An adapter that records every call, to prove what was (and was not) loaded
function spied(fs: SimFs) {
  const inner = fs.adapter()
  const calls: Call[] = []
  const adapter: StorageAdapter = {
    capabilities: inner.capabilities,
    read: (path, options) => (calls.push({ op: 'read', path, maxBytes: options?.maxBytes }), inner.read(path, options)),
    size: path => (calls.push({ op: 'size', path }), inner.size(path)),
    list: path => (calls.push({ op: 'list', path }), inner.list(path)),
    exists: path => (calls.push({ op: 'exists', path }), inner.exists(path)),
    writeAtomic: (path, data) => (calls.push({ op: 'writeAtomic', path }), inner.writeAtomic(path, data)),
    createIfAbsent: (path, data) => (calls.push({ op: 'createIfAbsent', path }), inner.createIfAbsent(path, data)),
  }
  return { adapter, calls }
}

const name32 = (char: string) => `${char.repeat(32)}.bin`

test('una REFERENCIA mayor que el límite es too-large en get, has e inspect, sin tocar el adaptador', async () => {
  const fs = new SimFs()
  const { adapter, calls } = spied(fs)
  const { store } = storeOn(adapter, { maxBytes: 100 })
  const bigRef: BlobRef = { hash: 'a'.repeat(64), size: 101 }

  const got = await store.get(bigRef)
  assert.deepEqual([got.ok, !got.ok && got.code], [false, 'too-large'])
  assert.deepEqual(await store.has(bigRef), { ok: false, code: 'too-large' })
  assert.deepEqual(await store.inspect(bigRef), { ok: false, code: 'too-large' })
  assert.equal(calls.length, 0, 'ni siquiera se listó el directorio')
  assert.equal((await store.get({ hash: 'a'.repeat(64), size: 100 })).ok === false, true, 'justo en el límite sí se mira (y no existe)')
})

test('un intento FÍSICAMENTE mayor que el límite, con una referencia pequeña, es «oversized» y no se carga jamás', async () => {
  const fs = new SimFs()
  const { adapter, calls } = spied(fs)
  const { store } = storeOn(adapter, { maxBytes: 16 })
  const data = bytes('pequeño')
  const target = await ref(data)
  const hugePath = `${blobDirectory(target.hash)}/${name32('e')}`
  fs.seed(hugePath, new Uint8Array(1000).fill(5))
  const before = fs.digest()

  const got = await store.get(target)
  assert.deepEqual([got.ok, !got.ok && got.code, got.ignored], [false, 'corrupt', [{ name: name32('e'), reason: 'oversized' }]])
  assert.deepEqual(await store.has(target), { ok: true, value: false })
  const report = await store.inspect(target)
  assert.ok(report.ok)
  assert.deepEqual(report.attempts, [{ name: name32('e'), status: 'oversized', size: 1000 }])

  assert.equal(calls.filter(call => call.op === 'read').length, 0, 'ninguna lectura del contenido')
  assert.ok(calls.some(call => call.op === 'size' && call.path === hugePath), 'solo se preguntó su tamaño físico')
  assert.deepEqual(fs.digest(), before, 'ni escrito, ni borrado, ni reparado')
})

test('un archivo corrupto cuyo tamaño físico excede la referencia (pero cabe en el límite) se rechaza por el tamaño, SIN leerlo', async () => {
  const fs = new SimFs()
  const { adapter, calls } = spied(fs)
  const { store } = storeOn(adapter, { maxBytes: 1_000_000 })
  const data = bytes('tiny')
  const target = await ref(data)
  fs.seed(`${blobDirectory(target.hash)}/${name32('d')}`, new Uint8Array(4096).fill(1))

  const got = await store.get(target)
  assert.deepEqual([got.ok, got.ignored[0]?.reason], [false, 'size-mismatch'])
  assert.equal(calls.filter(call => call.op === 'read').length, 0)
})

test('solo se lee un archivo cuyo tamaño físico es exactamente el de la referencia, y toda lectura lleva el límite', async () => {
  const fs = new SimFs()
  const { adapter, calls } = spied(fs)
  const { store } = storeOn(adapter, { maxBytes: 4096 })
  const data = bytes('contenido exacto')
  const target = await ref(data)
  const dir = blobDirectory(target.hash)
  fs.seed(`${dir}/${name32('0')}`, '')
  fs.seed(`${dir}/${name32('1')}`, 'otro tamaño por completo, más largo')
  fs.seed(`${dir}/${name32('2')}`, 'EXACTO!EXACTO!EX')
  assert.equal('EXACTO!EXACTO!EX'.length, data.length)

  const put = await store.put(data)
  assert.ok(put.ok && put.status === 'stored')
  const reads = calls.filter(call => call.op === 'read')
  assert.ok(reads.every(call => call.maxBytes === 4096), 'cada lectura lleva el límite')
  assert.ok(reads.some(call => call.path.endsWith(name32('2'))), 'se leyó el del tamaño exacto (y era corrupto)')
  assert.ok(!reads.some(call => call.path.endsWith(name32('0')) || call.path.endsWith(name32('1'))), 'el vacío y el de otro tamaño no se leyeron')
  assert.deepEqual(put.ignored.map(item => `${item.name.slice(0, 2)}:${item.reason}`).sort(), ['00:empty', '11:size-mismatch', '22:hash-mismatch'])
})

test('el archivo crece entre la consulta del tamaño y la lectura: la lectura acotada lo rechaza como oversized', async () => {
  const fs = new SimFs()
  const { adapter } = spied(fs)
  const { store } = storeOn(adapter, { maxBytes: 16 })
  const data = bytes('1234567890abcdef')
  const target = await ref(data)
  const path = `${blobDirectory(target.hash)}/${name32('c')}`
  fs.seed(path, data)
  fs.hook = event => {
    // Justo antes de leer, el archivo pasa a ser enorme
    if (event.boundary === 'read' && event.path === path) fs.seed(path, new Uint8Array(500).fill(2))
  }

  const got = await store.get(target)
  assert.deepEqual([got.ok, got.ignored[0]?.reason], [false, 'oversized'])
  assert.equal(fs.bytes(path)?.length, 500, 'tampoco se tocó')
})

test('la verificación tras escribir también es una lectura acotada', async () => {
  const fs = new SimFs()
  const { adapter, calls } = spied(fs)
  const { store } = storeOn(adapter, { maxBytes: 64 })
  const put = await store.put(bytes('verificación acotada'))
  assert.ok(put.ok)
  const reads = calls.filter(call => call.op === 'read')
  assert.ok(reads.length >= 1 && reads.every(call => call.maxBytes === 64))
})

test('si ni siquiera se puede preguntar el tamaño (permiso, E/S), el intento es «unreadable» y el error no se confunde con corrupción', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const put = await store.put(bytes('tamaño ilegible'))
  assert.ok(put.ok)

  fs.rules.push({ op: 'size', action: 'denied', repeat: true })
  const got = await store.get(put.ref)
  assert.deepEqual([got.ok, !got.ok && got.code, got.ignored[0]?.reason], [false, 'denied', 'unreadable'])
  fs.rules.length = 0
  assert.equal((await store.get(put.ref)).ok, true)
})

// ---- Attempt identifiers: 128 random bits ---------------------------------------------------------------------------------

test('los intentos nuevos usan 128 bits aleatorios (32 hexadecimales), distintos entre sí', async () => {
  const fs = new SimFs()
  const store = createBlobStore(fs.adapter(), { locks: sharedMemoryLocks() })
  const names = new Set<string>()
  for (let i = 0; i < 40; i++) {
    const put = await store.put(bytes(`bloque ${i}`))
    assert.ok(put.ok)
    assert.match(put.attempt, /^[0-9a-f]{32}\.bin$/)
    names.add(put.attempt)
  }
  assert.equal(names.size, 40)
  // 128 bits: la parte hexadecimal tiene 32 caracteres = 16 bytes. No hay ceros fijos que reduzcan la entropía.
  assert.ok([...names].some(attempt => !attempt.startsWith('0000')))
})

test('un identificador antiguo de 16 hexadecimales ya no es un intento: se ignora como entrada inesperada, sin tocarlo', async () => {
  const fs = new SimFs()
  const { store } = storeOn(fs.adapter())
  const data = bytes('formato anterior')
  const target = await ref(data)
  const legacy = `${blobDirectory(target.hash)}/0123456789abcdef.bin`
  fs.seed(legacy, data)

  const got = await store.get(target)
  assert.deepEqual([got.ok, got.ignored], [false, [{ name: '0123456789abcdef.bin', reason: 'unexpected-entry' }]])
  assert.equal(fs.text(legacy), 'formato anterior')
})

test('colisión de nombre de intento: createIfAbsent dice «exists», el almacén toma otro nombre y no pisa el archivo que ya estaba', async () => {
  const fs = new SimFs()
  const data = bytes('colisión de nombres')
  const target = await ref(data)
  const taken = `${blobDirectory(target.hash)}/${name32('0').slice(0, 31)}1.bin`
  fs.seed(taken, 'ocupado por otro escritor')
  const ids = ['0'.repeat(31) + '1', '0'.repeat(31) + '1', '0'.repeat(31) + '2']
  const store = createBlobStore(fs.adapter(), { locks: sharedMemoryLocks(), newAttemptId: () => ids.shift() as string })

  const put = await store.put(data)
  assert.ok(put.ok && put.status === 'stored')
  assert.equal(put.attempt, `${'0'.repeat(31)}2.bin`)
  assert.equal(fs.text(taken), 'ocupado por otro escritor')
})

test('el almacén exige el contrato v2 (lecturas acotadas): con un adaptador v1 falla al crearse, no al perder memoria', () => {
  const adapter = new SimFs().adapter()
  const v1 = { ...adapter, capabilities: { ...adapter.capabilities, contractVersion: 1 } } as unknown as StorageAdapter
  assert.throws(() => createBlobStore(v1), /contract v2/)
})
