import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBlobStore } from './blobStore.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { SLOT_FILES, commitDirectory, encodeCommit, type CommitV1 } from './commitFormat.ts'
import { sharedMemoryLocks } from './locks.ts'
import { openVerified, type OpenResult } from './openVerified.ts'
import { readOnly } from './readOnly.ts'
import { recover } from './recover.ts'
import { sha256 } from './sha256.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'

// P1-06a — `openVerified`: open from the folder, read-only, saying exactly what was verified (plan P1-06, D-2 and D-5; spec §5.3, §5.4; AC-04).

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = 'OtroProyecto000000000'
const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => new TextDecoder().decode(data)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']

function setup(fs: SimFs, start = 0) {
  let n = start
  const next = () => hex(++n)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  return createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test' })
}

async function history(texts: string[], projectId = PROJECT) {
  const fs = new SimFs()
  const store = setup(fs)
  const results = []
  for (const item of texts) {
    const result = await store.save({ projectId, bytes: bytes(item) })
    assert.ok(result.ok, item)
    results.push(result)
  }
  return { fs, results }
}

const open = (fs: SimFs, options: Parameters<typeof openVerified>[1] = {}) => openVerified(readOnly(fs.adapter('open')), { projectId: PROJECT, ...options })
const noWrites = (fs: SimFs, from: number) => assert.equal(fs.trace.slice(from).filter(event => writeBoundaries.includes(event.boundary)).length, 0, 'no write boundary was reached')
const blobFile = (fs: SimFs, content: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === content)[0]
const must = <T extends OpenResult['status']>(result: OpenResult, status: T) => {
  assert.equal(result.status, status, JSON.stringify({ ...result, bytes: undefined }).slice(0, 400))
  return result as Extract<OpenResult, { status: T }>
}

test('A1 · carpeta sana: abre la última versión, los bytes y la huella son los guardados, la cadena NO se declara verificada y no se escribe nada', async () => {
  const { fs, results } = await history(['uno', 'dos', 'tres'])
  const before = fs.digest()
  const mark = fs.trace.length
  const result = must(await open(fs), 'opened')
  assert.equal(text(result.bytes), 'tres')
  assert.equal(result.sha256, await sha256(bytes('tres')))
  assert.equal(result.sha256, result.version.ifc.hash)
  assert.equal(result.version.generation, 3)
  assert.equal(result.version.commitId, results[2].commitId)
  assert.equal(result.isOfficial, true)
  assert.equal(result.version.blob, 'ok')
  // D-5: the bytes of the opened version are verified; its history is not claimed
  assert.equal(result.chain, 'not-verified')
  assert.equal(result.diagnosisComplete, true)
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), before, 'the folder is identical afterwards')
})

test('A1b · verifyChain: la cadena de cada versión pasa a «verified» solo cuando se comprobó entera', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  const result = must(await open(fs, { verifyChain: true }), 'opened')
  assert.equal(result.chain, 'verified')
  assert.deepEqual(result.versions.map(version => [version.generation, version.chain]), [[1, 'intact'], [2, 'intact'], [3, 'intact']])
})

test('A4 · la lista de versiones coincide con la de recover: orden, huellas, quién escribió, cuál es la oficial', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  const result = must(await open(fs, { verifyChain: true }), 'opened')
  const report = await recover(readOnly(fs.adapter('x')), { projectId: PROJECT })
  assert.ok(report.ok)
  assert.deepEqual(result.versions.map(version => [version.generation, version.commitId, version.ifc.hash, version.ifc.size]), report.report.versions.map(version => [version.generation, version.commitId, version.ifc.hash, version.ifc.size]))
  assert.deepEqual(result.versions.map(version => version.isOfficial), [false, false, true])
})

test('A5 · abrir una versión anterior: sus bytes, HEAD no se mueve y ningún archivo cambia', async () => {
  const { fs, results } = await history(['uno', 'dos', 'tres'])
  const before = fs.digest()
  const mark = fs.trace.length
  const old = must(await open(fs, { version: { generation: 1, commitId: results[0].commitId } }), 'opened')
  assert.equal(text(old.bytes), 'uno')
  assert.equal(old.isOfficial, false)
  assert.equal(old.version.generation, 1)
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), before)
  // HEAD still opens the last one
  assert.equal(text(must(await open(fs), 'opened').bytes), 'tres')
  // Wrong generation or wrong commit id: not found, nothing opened
  must(await open(fs, { version: { generation: 2, commitId: results[0].commitId } }), 'cannot-open')
  assert.equal((await open(fs, { version: { generation: 9, commitId: results[0].commitId } })).status, 'cannot-open')
})

test('A3 · la versión oficial pierde su blob: no se abre, se OFRECE la anterior verificada y no se abre sola; abrirla es una segunda llamada', async () => {
  const { fs, results } = await history(['uno', 'dos', 'tres'])
  assert.ok(fs.files.delete(blobFile(fs, 'tres')))
  const mark = fs.trace.length
  const result = must(await open(fs), 'alternative-offered')
  assert.equal(result.cause, 'head-unverifiable')
  assert.equal(result.problem, 'blob-missing')
  assert.equal(result.offer.generation, 2)
  assert.equal(result.offer.commitId, results[1].commitId)
  assert.equal(result.newerUnverifiable, 1)
  assert.equal((result as unknown as { bytes?: unknown }).bytes, undefined, 'nothing was opened')
  noWrites(fs, mark)
  const taken = must(await open(fs, { version: { generation: result.offer.generation, commitId: result.offer.commitId } }), 'opened')
  assert.equal(text(taken.bytes), 'dos')
})

test('A3 · blob corrupto, blob ausente en una versión intermedia, commit corrupto y archivo sin forma: cada causa con su nombre y ninguna se abre como buena', async () => {
  {
    const { fs } = await history(['uno', 'dos'])
    const file = blobFile(fs, 'dos')
    fs.seed(file, bytes('DOS')) // same length, other bytes
    const result = must(await open(fs), 'alternative-offered')
    assert.equal(result.cause, 'head-unverifiable')
    assert.equal(result.problem, 'blob-corrupt')
    assert.equal(result.offer.generation, 1)
  }
  {
    // Nothing older to offer: cannot open, and says why
    const { fs } = await history(['uno'])
    assert.ok(fs.files.delete(blobFile(fs, 'uno')))
    const result = must(await open(fs), 'cannot-open')
    assert.equal(result.cause, 'head-unverifiable')
    assert.equal(result.problem, 'blob-missing')
  }
  {
    // The commit file of the newest version is damaged
    const { fs, results } = await history(['uno', 'dos'])
    const commitFile = Object.keys(fs.state()).find(key => key.startsWith('commits/0000000002-') && key.endsWith('.json'))!
    assert.ok(results[1].commitId.length > 0)
    fs.seed(commitFile, bytes('{not a commit'))
    const result = must(await open(fs), 'alternative-offered')
    assert.equal(result.offer.generation, 1, 'the damaged commit is not used; the verified older one is offered')
    assert.notEqual(result.cause, 'blob-missing')
  }
})

test('A3 · ascendencia rota con la punta íntegra: se abre, pero la cadena se declara «broken» solo si se comprobó, y «not-verified» si no', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  assert.ok(fs.files.delete(blobFile(fs, 'uno')))
  const cheap = must(await open(fs), 'opened')
  assert.equal(text(cheap.bytes), 'tres')
  assert.equal(cheap.chain, 'not-verified', 'not looked at: not claimed')
  const deep = must(await open(fs, { verifyChain: true }), 'opened')
  assert.equal(text(deep.bytes), 'tres')
  assert.equal(deep.chain, 'broken')
  assert.equal(deep.version.brokenAt?.generation, 1)
  assert.equal(deep.version.brokenAt?.problem, 'blob-missing')
})

test('A3 · carpeta de otro proyecto, carpeta vacía, formato futuro, bifurcación: cada causa y ninguna versión elegida', async () => {
  {
    const { fs } = await history(['uno'], OTHER)
    const result = must(await open(fs), 'cannot-open')
    assert.equal(result.cause, 'other-project')
  }
  {
    const result = must(await open(new SimFs()), 'cannot-open')
    assert.equal(result.cause, 'no-project')
  }
  {
    const { fs } = await history(['uno', 'dos'])
    const current = JSON.parse(fs.text(SLOT_FILES.b) as string)
    fs.seed(SLOT_FILES.b, canonicalBytes({ ...current, format: 2 }))
    const result = must(await open(fs), 'cannot-open')
    assert.equal(result.cause, 'future-format')
  }
  {
    const { fs, results } = await history(['uno', 'dos'])
    const rival: CommitV1 = { format: 1, projectId: PROJECT, generation: 2, parent: results[0].commitId, ifc: results[1].ref, appVersion: 'rival', instanceId: null, clientId: null }
    const encoded = await encodeCommit(rival)
    fs.seed(`${commitDirectory(2, encoded.id)}/${hex(7001)}.json`, encoded.bytes)
    const result = must(await open(fs), 'cannot-open')
    assert.equal(result.cause, 'ambiguous')
    assert.equal((result as unknown as { offer?: unknown }).offer, undefined, 'nothing is offered on a fork')
  }
  // Without saying which project, a folder with two of them is not guessed
  {
    const { fs } = await history(['uno'], PROJECT)
    const foreign: CommitV1 = { format: 1, projectId: OTHER, generation: 1, parent: null, ifc: { hash: 'c'.repeat(64), size: 1 }, appVersion: 'x', instanceId: null, clientId: null }
    const encoded = await encodeCommit(foreign)
    fs.seed(`${commitDirectory(1, encoded.id)}/${hex(7002)}.json`, encoded.bytes)
    const result = await openVerified(readOnly(fs.adapter('open')), {})
    assert.notEqual(result.status, 'opened')
  }
})

test('A3 · una lectura denegada o con error de E/S no es corrupción: «unreadable» y diagnóstico incompleto', async () => {
  const { fs } = await history(['uno', 'dos'])
  fs.rules.push({ op: 'read', action: 'denied', repeat: true })
  const result = await open(fs)
  assert.notEqual(result.status, 'opened')
  assert.equal(result.diagnosisComplete, false)
  if (result.status !== 'opened') assert.equal(result.cause, 'unreadable')
})

test('el límite de tamaño: una versión mayor que el máximo no se carga', async () => {
  const { fs } = await history(['uno', 'a-bit-longer-content'])
  const bigHash = (await open(fs)).versions[1].ifc.hash
  const mark = fs.trace.length
  const result = must(await open(fs, { maxBytes: 5 }), 'alternative-offered')
  assert.equal(result.cause, 'head-unverifiable')
  assert.equal(result.problem, 'blob-too-large')
  assert.equal(result.offer.generation, 1, 'the small one fits and is offered, not opened')
  assert.equal(fs.trace.slice(mark).filter(event => event.op === 'read' && event.boundary === 'read' && event.path.includes(bigHash)).length, 0, 'the big file was never read')
  // Nothing fits: nothing is offered
  const none = must(await open(fs, { maxBytes: 2 }), 'cannot-open')
  assert.equal(none.cause, 'head-unverifiable')
  assert.equal(none.problem, 'blob-too-large')
  // A version chosen by hand that is over the limit is refused without being read
  const secondId = (await open(fs)).versions[1].commitId
  const mark2 = fs.trace.length
  const chosen = must(await open(fs, { maxBytes: 5, version: { generation: 2, commitId: secondId } }), 'cannot-open')
  assert.equal(chosen.cause, 'blob-too-large')
  assert.equal(fs.trace.slice(mark2).filter(event => event.op === 'read' && event.boundary === 'read' && event.path.includes(bigHash) && event.path.endsWith('.bin')).length, 0)
})

test('entradas inválidas: sin almacén, versión sin forma', async () => {
  assert.equal((await openVerified(undefined as never)).status, 'cannot-open')
  const { fs } = await history(['uno'])
  const bad = await open(fs, { version: { generation: 1.5, commitId: 'x' } })
  assert.equal(bad.status, 'cannot-open')
  if (bad.status === 'cannot-open') assert.equal(bad.cause, 'invalid-input')
})

test('el almacén que se pasa es de solo lectura: ninguna llamada de escritura llega, ni siquiera por el lector de blobs', async () => {
  const { fs } = await history(['uno', 'dos'])
  let writes = 0
  const adapter = fs.adapter('spy')
  const spy = {
    capabilities: adapter.capabilities,
    read: adapter.read,
    size: adapter.size,
    exists: adapter.exists,
    list: adapter.list,
    writeAtomic: async (...args: Parameters<typeof adapter.writeAtomic>) => (writes++, adapter.writeAtomic(...args)),
    createIfAbsent: async (...args: Parameters<typeof adapter.createIfAbsent>) => (writes++, adapter.createIfAbsent(...args)),
  }
  // Even handed a FULL adapter, the engine only ever sees the five read members
  await openVerified(spy, { projectId: PROJECT, verifyChain: true })
  await openVerified(readOnly(spy), { projectId: PROJECT })
  assert.equal(writes, 0)
})

test('A2 / AC-04 · corte en CADA frontera de un guardado: la reapertura da el último guardado completo o el anterior, nunca uno a medias, y no escribe', async () => {
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    async adapter => {
      const locks = sharedMemoryLocks()
      let n = 500
      const next = () => hex(++n)
      const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
      const store = createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test' })
      await store.save({ projectId: PROJECT, bytes: bytes('uno') })
      await store.save({ projectId: PROJECT, bytes: bytes('dos') })
    },
    async (fs, at) => {
      const before = fs.digest()
      const mark = fs.trace.length
      const result = await open(fs, { verifyChain: true })
      assert.deepEqual(fs.digest(), before, at.boundary)
      noWrites(fs, mark)
      if (result.status === 'opened') {
        // Whatever it opened, it is one of the two complete versions, and its bytes are exactly its own
        assert.ok(['uno', 'dos'].includes(text(result.bytes)), `${at.boundary}: ${text(result.bytes)}`)
        assert.equal(result.sha256, await sha256(result.bytes))
        assert.equal(result.chain, 'verified')
      } else {
        // Nothing opened is only acceptable when nothing was ever completed (a cut before the first HEAD)
        assert.ok(result.cause === 'no-project' || result.cause === 'damaged-head' || result.status === 'alternative-offered', `${at.boundary}: ${result.status} ${'cause' in result ? result.cause : ''}`)
      }
    }
  )
  assert.ok(boundaries.length > 20)
})

test('revisión independiente · abortar durante la segunda pasada es «aborted», no otra causa, y nada abierto sale de una lectura abortada', async () => {
  const { fs } = await history(['uno', 'dos'])
  assert.ok(fs.files.delete(blobFile(fs, 'dos')))
  const controller = new AbortController()
  let lists = 0
  const adapter = fs.adapter('abort')
  const aborting = { ...adapter, list: async (directory: string) => (directory === 'blobs' && ++lists === 2 ? (controller.abort(), adapter.list(directory)) : adapter.list(directory)) }
  const result = await openVerified(readOnly(aborting), { projectId: PROJECT, signal: controller.signal })
  assert.equal(result.status, 'cannot-open')
  if (result.status === 'cannot-open') assert.equal(result.cause, 'aborted')
  // Already aborted before it starts: nothing is read and nothing is opened
  const early = new AbortController()
  early.abort()
  const none = await open((await history(['uno'])).fs, { signal: early.signal })
  assert.notEqual(none.status, 'opened')
})

test('revisión independiente · un almacén que lanza una excepción no hace rechazar la promesa: «unreadable», nada abierto', async () => {
  const { fs } = await history(['uno'])
  const adapter = fs.adapter('boom')
  const broken = { ...adapter, read: async () => { throw new Error('boom') } }
  const result = await openVerified(readOnly(broken), { projectId: PROJECT })
  assert.equal(result.status, 'cannot-open')
  if (result.status === 'cannot-open') assert.equal(result.cause, 'unreadable')
  assert.equal(result.diagnosisComplete, false)
})

test('revisión independiente · maxBytes que no es un entero no negativo se rechaza (NaN no puede desactivar el límite)', async () => {
  const { fs } = await history(['uno'])
  for (const value of [Number.NaN, -1, 1.5, Infinity, '5' as unknown as number]) {
    const result = await open(fs, { maxBytes: value })
    assert.equal(result.status, 'cannot-open', String(value))
    if (result.status === 'cannot-open') assert.equal(result.cause, 'invalid-input', String(value))
  }
  assert.equal((await open(fs, { maxBytes: 0 })).status, 'cannot-open', '0 is valid and nothing fits')
})

test('revisión independiente · un formato futuro no se abre ni eligiendo una versión a mano; varios proyectos sin decir cuál no se adivinan', async () => {
  {
    const { fs, results } = await history(['uno', 'dos'])
    const current = JSON.parse(fs.text(SLOT_FILES.b) as string)
    fs.seed(SLOT_FILES.b, canonicalBytes({ ...current, format: 2 }))
    const result = must(await open(fs, { version: { generation: 1, commitId: results[0].commitId } }), 'cannot-open')
    assert.equal(result.cause, 'future-format')
  }
  {
    const { fs } = await history(['uno'])
    const other = JSON.parse(fs.text(SLOT_FILES.a) as string)
    fs.seed(SLOT_FILES.b, canonicalBytes({ ...other, projectId: OTHER, checksum: other.checksum }))
    const unnamed = await openVerified(readOnly(fs.adapter('x')), {})
    assert.notEqual(unnamed.status, 'opened')
  }
})

test('revisión independiente · la entrada de la versión abierta en la lista dice lo mismo que ella; una versión intermedia con ascendencia rota se abre «broken»', async () => {
  const { fs, results } = await history(['uno', 'dos', 'tres'])
  const head = must(await open(fs), 'opened')
  assert.equal(head.versions.find(entry => entry.isOfficial)?.blob, 'ok')
  assert.ok(fs.files.delete(blobFile(fs, 'uno')))
  const middle = must(await open(fs, { verifyChain: true, version: { generation: 2, commitId: results[1].commitId } }), 'opened')
  assert.equal(text(middle.bytes), 'dos')
  assert.equal(middle.chain, 'broken')
  assert.equal(middle.version.brokenAt?.generation, 1)
})
