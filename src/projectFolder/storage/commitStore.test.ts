import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalBytes } from './canonicalJson.ts'
import { COMMIT_MAX_BYTES, commitDirectory, encodeCommit, type CommitV1 } from './commitFormat.ts'
import { createCommitStore } from './commitStore.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const commit = (generation: number, parent: string | null, hash = 'a'.repeat(64)): CommitV1 => ({ format: 1, projectId: PROJECT, generation, parent, ifc: { hash, size: 10 }, appVersion: 'test', instanceId: null, clientId: null })
const first = () => commit(1, null)

const counter = () => {
  let n = 0
  return () => (++n).toString(16).padStart(32, '0')
}
const storeOn = (fs: SimFs, ids = counter()) => createCommitStore(fs.adapter(), { newAttemptId: ids })
const name32 = (n: number) => `${n.toString(16).padStart(32, '0')}.json`

test('put guarda el commit en commits/<generación>-<id>/<intento>.json y get lo devuelve verificado', async () => {
  const fs = new SimFs()
  const store = storeOn(fs)
  const encoded = await encodeCommit(first())

  const put = await store.put(first())
  assert.ok(put.ok && put.status === 'stored')
  assert.deepEqual(put.key, { generation: 1, id: encoded.id })
  assert.deepEqual(Object.keys(fs.state()).filter(key => key.endsWith('.json')), [`${commitDirectory(1, encoded.id)}/${name32(1)}`])
  assert.deepEqual(fs.bytes(`${commitDirectory(1, encoded.id)}/${name32(1)}`), encoded.bytes)

  const got = await store.get(put.key)
  assert.ok(got.ok)
  assert.deepEqual(got.commit, first())
})

test('idempotente: el mismo commit otra vez es «exists» y no escribe nada', async () => {
  const fs = new SimFs()
  const store = storeOn(fs)
  await store.put(first())
  const before = fs.digest()
  fs.trace.length = 0

  const again = await store.put(first())
  assert.ok(again.ok && again.status === 'exists')
  assert.deepEqual(fs.digest(), before)
  assert.equal(fs.trace.filter(event => ['open', 'write', 'close', 'ack'].includes(event.boundary)).length, 0)
})

test('list encuentra cada commit por su nombre, ordenado, sin leer ningún archivo; lo ajeno se informa aparte', async () => {
  const fs = new SimFs()
  const store = storeOn(fs)
  const one = await store.put(first())
  const two = await store.put(commit(2, (await encodeCommit(first())).id))
  assert.ok(one.ok && two.ok)
  fs.seed('commits/notas.txt', 'ajeno')
  fs.seed(`commits/${'0'.repeat(10)}-xyz/otro.json`, 'carpeta con nombre raro')
  fs.trace.length = 0

  const listed = await store.list()
  assert.ok(listed.ok)
  assert.deepEqual(listed.commits.map(key => key.generation), [1, 2])
  assert.deepEqual(listed.unexpected.sort(), [`${'0'.repeat(10)}-xyz`, 'notas.txt'])
  assert.equal(fs.trace.filter(event => event.boundary === 'read' || event.boundary === 'size').length, 0, 'solo se listó')
  assert.deepEqual(await storeOn(new SimFs()).list(), { ok: true, commits: [], unexpected: [] })
})

test('un intento vacío, corrupto, de otro commit, con otra generación o demasiado grande se ignora y NO se toca; get dice corrupt', async () => {
  const fs = new SimFs()
  const store = storeOn(fs)
  const wanted = await encodeCommit(first())
  const other = await encodeCommit(commit(1, null, 'c'.repeat(64)))
  const wrongGeneration = await encodeCommit(commit(2, 'd'.repeat(64)))
  const directory = commitDirectory(1, wanted.id)
  fs.seed(`${directory}/${name32(1)}`, '')
  fs.seed(`${directory}/${name32(2)}`, other.bytes)
  fs.seed(`${directory}/${name32(3)}`, '{"format":1}')
  fs.seed(`${directory}/${name32(4)}`, new Uint8Array(COMMIT_MAX_BYTES + 1))
  fs.seed(`${directory}/${name32(5)}`, wrongGeneration.bytes)
  fs.seed(`${directory}/notas.txt`, 'no soy un intento')
  const before = fs.digest()

  const got = await store.get({ generation: 1, id: wanted.id })
  assert.equal(got.ok, false)
  assert.deepEqual(got.ignored.map(item => `${item.name.slice(0, 2)}:${item.reason}`), ['00:empty', '00:hash-mismatch', '00:invalid', '00:oversized', '00:hash-mismatch', 'no:unexpected-entry'])
  assert.equal(!got.ok && got.code, 'corrupt')
  assert.deepEqual(fs.digest(), before)

  let next = 15
  const later = createCommitStore(fs.adapter(), { newAttemptId: () => (++next).toString(16).padStart(32, '0') })
  const put = await later.put(first())
  assert.ok(put.ok && put.status === 'stored')
  assert.equal(put.attempt, name32(16), 'un intento nuevo, aparte de los que ya había')
  assert.deepEqual(Object.keys(before).filter(path => fs.digest()[path] !== before[path]), [], 'nada de lo anterior cambió')
})

test('un commit con el id correcto pero la generación del nombre distinta se rechaza (wrong-generation)', async () => {
  const fs = new SimFs()
  const store = storeOn(fs)
  const real = await encodeCommit(commit(2, 'b'.repeat(64)))
  // El mismo contenido colocado bajo el nombre de otra generación: su hash coincide con el id del nombre, su generación no
  fs.seed(`${commitDirectory(7, real.id)}/${name32(1)}`, real.bytes)
  const got = await store.get({ generation: 7, id: real.id })
  assert.deepEqual(got.ignored.map(item => item.reason), ['wrong-generation'])
})

test('corte en cada frontera de put: el reintento termina, verifica y no cambia ni un byte de lo que dejó el corte', async () => {
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    adapter => createCommitStore(adapter, { newAttemptId: counter() }).put(first()),
    async (fs, at) => {
      const afterCut = fs.digest()
      const retry = await storeOn(fs).put(first())
      assert.ok(retry.ok, at.boundary)
      assert.equal((await storeOn(fs).get(retry.key)).ok, true)
      for (const [path, hex] of Object.entries(afterCut)) assert.equal(fs.digest()[path], hex, `${at.boundary}: ${path}`)
    }
  )
  assert.ok(boundaries.length >= 6)
})

test('resultado desconocido (error tras publicar): se comprueba y se acepta sin duplicar; si no se puede comprobar, «unknown»', async () => {
  const published = new SimFs()
  published.rules.push({ op: 'createIfAbsent', boundary: 'ack', action: 'io' })
  const put = await storeOn(published).put(first())
  assert.ok(put.ok && put.recoveredAfterError)
  assert.equal(Object.keys(published.state()).filter(key => key.endsWith('.json')).length, 1)

  const unverifiable = new SimFs()
  unverifiable.rules.push({ op: 'createIfAbsent', boundary: 'ack', action: 'io' })
  unverifiable.rules.push({ op: 'list', nth: 2, action: 'denied' })
  const unknown = await storeOn(unverifiable).put(first())
  assert.deepEqual([unknown.ok, !unknown.ok && unknown.outcome], [false, 'unknown'])
})

test('permisos y E/S: sin excepciones; un fallo de lectura no se confunde con un commit corrupto', async () => {
  const fs = new SimFs()
  const store = storeOn(fs)
  const put = await store.put(first())
  assert.ok(put.ok)

  fs.rules.push({ op: 'size', action: 'denied', repeat: true })
  const got = await store.get(put.key)
  assert.deepEqual([got.ok, !got.ok && got.code], [false, 'denied'])
  fs.rules.length = 0
  fs.rules.push({ op: 'list', action: 'io', repeat: true })
  assert.deepEqual((await store.list()).ok, false)
})

test('el almacén de commits nunca usa writeAtomic: solo crea archivos nuevos', async () => {
  const fs = new SimFs()
  const inner = fs.adapter()
  const writes: string[] = []
  const spy = { ...inner, writeAtomic: (...args: Parameters<typeof inner.writeAtomic>) => (writes.push(args[0]), inner.writeAtomic(...args)) }
  const store = createCommitStore(spy, { newAttemptId: counter() })
  await store.put(first())
  fs.corrupt(Object.keys(fs.state()).find(key => key.endsWith('.json')) as string, 'empty')
  await store.put(first())
  assert.deepEqual(writes, [])
  assert.ok(canonicalBytes(first()).length < COMMIT_MAX_BYTES)
})

test('exige el contrato v2', () => {
  const adapter = new SimFs().adapter()
  const v1 = { ...adapter, capabilities: { ...adapter.capabilities, contractVersion: 1 } } as unknown as typeof adapter
  assert.throws(() => createCommitStore(v1), /contract v2/)
})
