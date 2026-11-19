import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBlobStore, blobDirectory } from './blobStore.ts'
import { SLOT_FILES, commitDirectory, encodeCommit, encodeSlot, type CommitV1 } from './commitFormat.ts'
import type { StorageAdapter } from './contract.ts'
import { memoryLocks, sharedMemoryLocks, type LockProvider } from './locks.ts'
import { sha256 } from './sha256.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'
import { createVersionStore, type HeadState, type SaveResult } from './versionStore.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const bytes = (text: string) => new TextEncoder().encode(text)
const hex = (n: number) => n.toString(16).padStart(32, '0')

// Attempt names from a counter that can be shared across "reboots"
const counter = (start = 0) => {
  const state = { n: start }
  return { state, next: () => hex(++state.n) }
}

interface Setup {
  fs: SimFs
  version: ReturnType<typeof createVersionStore>
  adapter: StorageAdapter
}

function setup(fs: SimFs, options: { ids?: ReturnType<typeof counter>; process?: string; locks?: LockProvider; maxBytes?: number } = {}): Setup {
  const ids = options.ids ?? counter()
  const adapter = fs.adapter(options.process)
  const locks = options.locks ?? sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: ids.next, maxBytes: options.maxBytes })
  return { fs, adapter, version: createVersionStore(adapter, { blobs, locks, newAttemptId: ids.next, appVersion: 'test' }) }
}

const cloneFs = (source: SimFs): SimFs => {
  const copy = new SimFs()
  for (const [path, content] of source.files) copy.files.set(path, Uint8Array.from(content))
  for (const dir of source.dirs) copy.dirs.add(dir)
  return copy
}

const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']
// Distinct commits (a commit may have several attempt files: the ones a cut left, and the one that verified)
const commitDirectories = (fs: SimFs) => Object.keys(fs.state()).filter(key => /^commits\/\d{10}-[0-9a-f]{64}\/$/.test(key))
const nonHead = (digest: Record<string, string>) => Object.entries(digest).filter(([path]) => !path.startsWith('HEAD.'))
const save = (s: Setup, text: string, projectId = PROJECT) => s.version.save({ projectId, bytes: bytes(text) })

function official(head: HeadState) {
  assert.equal(head.state, 'official', JSON.stringify(head, (_key, value) => (value instanceof Uint8Array ? '<bytes>' : value)).slice(0, 400))
  return head as Extract<HeadState, { state: 'official' }>
}
function saved(result: SaveResult) {
  assert.equal(result.ok, true, JSON.stringify(result, (_key, value) => (value instanceof Uint8Array ? '<bytes>' : value)).slice(0, 500))
  return result as Extract<SaveResult, { ok: true }>
}
function refused(result: SaveResult) {
  assert.equal(result.ok, false)
  return result as Extract<SaveResult, { ok: false }>
}

// ---- The six steps and the layout ---------------------------------------------------------------------------------------------

test('una carpeta vacía no tiene versión oficial; el primer guardado crea generación 1 y queda verificado', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  assert.deepEqual((await s.version.readHead()).state, 'none')

  const result = saved(await save(s, 'IFC uno'))
  assert.deepEqual([result.status, result.generation, result.recoveredAfterError], ['saved', 1, false])

  const head = official(await s.version.readHead())
  assert.deepEqual([head.generation, head.slot, head.blobVerified, head.pending.length], [1, 'a', true, 0])
  assert.equal(head.commitId, result.commitId)
  assert.deepEqual(head.ref, { hash: await sha256(bytes('IFC uno')), size: 7 })
})

test('el commit v1 guardado tiene todos sus campos, los reservados a null, es JSON canónico y su id es el SHA-256 de sus bytes', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  const result = saved(await save(s, 'contenido'))
  const path = Object.keys(fs.state()).find(key => key.startsWith('commits/') && key.endsWith('.json')) as string
  const raw = fs.bytes(path) as Uint8Array
  const commit = JSON.parse(new TextDecoder().decode(raw)) as CommitV1

  assert.deepEqual(commit, { format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: result.ref, appVersion: 'test', instanceId: null, clientId: null })
  assert.equal(await sha256(raw), result.commitId)
  assert.equal(path.split('/')[1], `0000000001-${result.commitId}`)
  assert.equal(new TextDecoder().decode(raw), JSON.stringify(commit, Object.keys(commit).sort()).replace(/"ifc":\{[^}]*\}/, `"ifc":${JSON.stringify({ hash: result.ref.hash, size: result.ref.size })}`), 'claves ordenadas, sin espacios')
})

test('los guardados alternan los dos huecos de HEAD, la generación sube de uno en uno y cada commit apunta al anterior', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  const ids: string[] = []
  const slots: string[] = []
  for (const [i, text] of ['uno', 'dos', 'tres', 'cuatro'].entries()) {
    const result = saved(await save(s, `IFC ${text}`))
    assert.equal(result.generation, i + 1)
    ids.push(result.commitId)
    slots.push(official(await s.version.readHead()).slot)
  }
  assert.deepEqual(slots, ['a', 'b', 'a', 'b'])

  const head = official(await s.version.readHead())
  assert.equal(head.generation, 4)
  assert.equal(head.commit.parent, ids[2])
  assert.deepEqual(Object.keys(fs.state()).filter(key => key.startsWith('HEAD.')), ['HEAD.a.json', 'HEAD.b.json'])
})

test('guardar los mismos bytes que la versión oficial no escribe nada: «unchanged»', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  const first = saved(await save(s, 'igual'))
  const before = fs.digest()
  fs.trace.length = 0

  const again = saved(await save(s, 'igual'))
  assert.deepEqual([again.status, again.generation, again.commitId], ['unchanged', 1, first.commitId])
  assert.deepEqual(fs.digest(), before)
  assert.equal(fs.trace.filter(event => writeBoundaries.includes(event.boundary)).length, 0)
})

test('ningún archivo existente cambia de contenido salvo el hueco inactivo de HEAD; solo ese se escribe con writeAtomic', async () => {
  const fs = new SimFs()
  const inner = fs.adapter()
  const atomicWrites: string[] = []
  const spy: StorageAdapter = { ...inner, writeAtomic: (path, data) => (atomicWrites.push(path), inner.writeAtomic(path, data)) }
  const blobs = createBlobStore(spy, { locks: sharedMemoryLocks(), newAttemptId: counter().next })
  const version = createVersionStore(spy, { blobs, locks: sharedMemoryLocks(), newAttemptId: counter(100).next })

  let previous = fs.digest()
  for (const text of ['a', 'b', 'c', 'd', 'e']) {
    saved(await version.save({ projectId: PROJECT, bytes: bytes(`IFC ${text}`) }))
    const now = fs.digest()
    for (const [path, content] of Object.entries(previous)) if (!path.startsWith('HEAD.')) assert.equal(now[path], content, `${path} cambió`)
    previous = now
  }
  assert.deepEqual([...new Set(atomicWrites)].sort(), ['HEAD.a.json', 'HEAD.b.json'])
  assert.deepEqual(atomicWrites, ['HEAD.a.json', 'HEAD.b.json', 'HEAD.a.json', 'HEAD.b.json', 'HEAD.a.json'])
})

test('entradas inválidas y demasiado grandes: no se escribe nada', async () => {
  const fs = new SimFs()
  const s = setup(fs, { maxBytes: 8 })
  assert.deepEqual([refused(await s.version.save({ projectId: PROJECT, bytes: 'x' as unknown as Uint8Array })).code, refused(await s.version.save({ projectId: '', bytes: bytes('x') })).code], ['invalid-input', 'invalid-input'])
  const big = refused(await save(s, '123456789'))
  assert.deepEqual([big.code, big.outcome, big.step], ['too-large', 'not-saved', 0])
  assert.equal(fs.trace.filter(event => writeBoundaries.includes(event.boundary)).length, 0)
  assert.deepEqual((await s.version.readHead()).state, 'none')
})

// ---- Cuts at every boundary --------------------------------------------------------------------------------------------------

test('corte en CADA frontera del PRIMER guardado: nunca una versión a medias, y el reintento con los mismos bytes termina sin duplicar', async () => {
  const seen = new Map<string, string>()
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    adapter => {
      const s = setup(new SimFs(), { ids: counter() })
      void s
      const ids = counter()
      const blobs = createBlobStore(adapter, { locks: sharedMemoryLocks(), newAttemptId: ids.next })
      return createVersionStore(adapter, { blobs, locks: sharedMemoryLocks(), newAttemptId: ids.next, appVersion: 'test' }).save({ projectId: PROJECT, bytes: bytes('IFC primero') })
    },
    async (fs, at) => {
      const afterCut = fs.digest()
      const head = await setup(fs, { ids: counter() }).version.readHead()
      const label = head.state === 'unknown' ? `unknown:${head.reason}` : head.state
      seen.set(`${at.op}/${at.boundary}`, label)
      assert.ok(['none', 'unknown:no-valid-head', 'official'].includes(label), `${at.boundary} ${at.path}: ${label}`)

      const retry = saved(await save(setup(fs, { ids: counter(50) }), 'IFC primero'))
      assert.equal(retry.generation, 1, `${at.boundary}: sigue siendo la generación 1`)
      const after = official(await setup(fs, { ids: counter(80) }).version.readHead())
      assert.deepEqual([after.generation, after.pending.length], [1, 0])
      assert.equal(commitDirectories(fs).length, 1, `${at.boundary}: un solo commit`)
      for (const [path, content] of nonHead(afterCut)) assert.equal(fs.digest()[path], content, `${at.boundary}: ${path} cambió`)
    }
  )

  assert.ok(boundaries.length > 20, 'se probaron todas las fronteras de los seis pasos')
  // Cortado al abrir el hueco (existe vacío) o antes de publicarlo: hay un commit pero ninguna versión oficial
  assert.ok([...seen.values()].includes('unknown:no-valid-head'))
  assert.ok([...seen.values()].includes('none'))
  assert.ok([...seen.values()].includes('official'), 'cortado tras publicar HEAD, ya es oficial')
})

test('corte en CADA frontera de un guardado posterior: la versión oficial es siempre la anterior o la nueva, jamás desconocida, y el reintento da exactamente la generación siguiente', async () => {
  const base = new SimFs()
  saved(await save(setup(base, { ids: counter() }), 'IFC uno'))

  const officialGenerations = new Set<number>()
  await forEachCrashPoint(
    () => cloneFs(base),
    adapter => {
      const ids = counter(200)
      const blobs = createBlobStore(adapter, { locks: sharedMemoryLocks(), newAttemptId: ids.next })
      return createVersionStore(adapter, { blobs, locks: sharedMemoryLocks(), newAttemptId: ids.next, appVersion: 'test' }).save({ projectId: PROJECT, bytes: bytes('IFC dos') })
    },
    async (fs, at) => {
      const afterCut = fs.digest()
      const head = official(await setup(fs, { ids: counter(400) }).version.readHead())
      assert.ok(head.generation === 1 || head.generation === 2, `${at.boundary}: generación ${head.generation}`)
      officialGenerations.add(head.generation)
      const slotA = afterCut['HEAD.a.json']

      const retry = saved(await save(setup(fs, { ids: counter(600) }), 'IFC dos'))
      assert.equal(retry.generation, 2)
      const after = official(await setup(fs, { ids: counter(800) }).version.readHead())
      assert.deepEqual([after.generation, after.pending.length], [2, 0])
      assert.equal(commitDirectories(fs).length, 2, `${at.boundary}: dos commits, ninguno duplicado`)
      assert.equal(fs.digest()['HEAD.a.json'], slotA, `${at.boundary}: el hueco oficial (a) no se tocó`)
      for (const [path, content] of nonHead(afterCut)) assert.equal(fs.digest()[path], content, `${at.boundary}: ${path} cambió`)
    }
  )
  assert.deepEqual([...officialGenerations].sort(), [1, 2])
})

test('un commit publicado que nadie confirmó (corte entre el paso 4 y el 5) queda como «pending»: solo el MISMO commit se termina', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  // Corte justo al abrir el hueco de HEAD del segundo guardado
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.b.json', boundary: 'open', action: 'crash' })
  await assert.rejects(save(s, 'IFC dos'))
  fs.restart()
  fs.rules.length = 0

  const head = official(await setup(fs, { ids: counter(100) }).version.readHead())
  assert.deepEqual([head.generation, head.pending.map(key => key.generation)], [1, [2]])

  // Otro contenido en la misma generación sería una segunda rama: se rechaza sin escribir nada
  const before = fs.digest()
  const other = refused(await save(setup(fs, { ids: counter(200) }), 'IFC tres'))
  assert.deepEqual([other.code, other.outcome, other.step], ['pending-commit', 'not-saved', 0])
  assert.deepEqual(fs.digest(), before)

  // El mismo contenido termina la publicación y reutiliza el commit
  const same = saved(await save(setup(fs, { ids: counter(300) }), 'IFC dos'))
  assert.equal(same.generation, 2)
  assert.equal(commitDirectories(fs).length, 2)
})

test('primer guardado interrumpido al publicar HEAD: «no-valid-head» (hay commit, ningún hueco válido); solo el mismo contenido lo termina', async () => {
  const fs = new SimFs()
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.a.json', boundary: 'write', action: 'crash' })
  await assert.rejects(save(setup(fs, { ids: counter() }), 'IFC uno'))
  fs.restart()
  fs.rules.length = 0
  assert.equal(fs.text('HEAD.a.json'), '', 'el corte dejó el hueco vacío')

  const probe = setup(fs, { ids: counter(100) })
  const head = await probe.version.readHead()
  assert.deepEqual([head.state, head.state === 'unknown' && head.reason, head.state === 'unknown' && head.candidates.length], ['unknown', 'no-valid-head', 1])

  const before = fs.digest()
  const other = refused(await save(setup(fs, { ids: counter(200) }), 'IFC distinto'))
  assert.deepEqual([other.code, other.outcome], ['head-blocked', 'not-saved'])
  assert.deepEqual(fs.digest(), before, 'no se escribió nada')

  const same = saved(await save(setup(fs, { ids: counter(300) }), 'IFC uno'))
  assert.equal(same.generation, 1)
  official(await setup(fs, { ids: counter(400) }).version.readHead())
})

// ---- Unknown outcome after writing HEAD ----------------------------------------------------------------------------------------

test('error tras PUBLICAR HEAD (fallo en ack): se comprueba antes de informar y es éxito «recuperado», sin duplicar nada', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.b.json', boundary: 'ack', action: 'io' })

  const result = saved(await save(s, 'IFC dos'))
  assert.deepEqual([result.status, result.generation, result.recoveredAfterError], ['saved', 2, true])
  assert.equal(official(await s.version.readHead()).generation, 2)
})

test('error ANTES de publicar HEAD (fallo en close): «not-saved» definitivo, la versión anterior sigue oficial y el reintento funciona', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  const first = saved(await save(s, 'IFC uno'))
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.b.json', boundary: 'close', action: 'io' })

  const failed = refused(await save(s, 'IFC dos'))
  assert.deepEqual([failed.code, failed.outcome, failed.step], ['io-error', 'not-saved', 5])
  assert.equal(official(await s.version.readHead()).commitId, first.commitId)

  fs.rules.length = 0
  assert.equal(saved(await save(setup(fs, { ids: counter(100) }), 'IFC dos')).generation, 2)
})

test('error tras escribir HEAD y NO se puede comprobar (las lecturas fallan): «unknown»; no es éxito ni fracaso; al poder leer se resuelve', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.b.json', boundary: 'ack', action: 'io' })
  fs.hook = event => {
    // En cuanto HEAD queda publicado, ya no se puede leer nada
    if (event.op === 'writeAtomic' && event.boundary === 'ack') fs.rules.push({ op: 'size', action: 'denied', repeat: true })
  }

  const result = refused(await save(s, 'IFC dos'))
  assert.deepEqual([result.outcome, result.step], ['unknown', 5])
  assert.equal(result.head?.state, 'unknown')

  fs.hook = undefined
  fs.rules.length = 0
  const head = official(await setup(fs, { ids: counter(100) }).version.readHead())
  assert.equal(head.generation, 2, 'estaba publicado')
  assert.equal(saved(await save(setup(fs, { ids: counter(200) }), 'IFC dos')).status, 'unchanged', 'reintentar no duplica')
})

test('HEAD escrito sin error pero que se relee como la versión anterior: no se confirma («verify-failed», not-saved)', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  const first = saved(await save(s, 'IFC uno'))
  // Algo revierte el hueco recién publicado antes de la relectura
  fs.hook = event => {
    if (event.op === 'writeAtomic' && event.path === 'HEAD.b.json' && event.boundary === 'ack') {
      fs.rules.push({ op: 'writeAtomic', action: 'io', nth: 99 })
      fs.hook = undefined
      fs.powerLoss(1)
    }
  }
  const failed = refused(await save(s, 'IFC dos'))
  assert.deepEqual([failed.code, failed.outcome, failed.step], ['verify-failed', 'not-saved', 6])
  assert.equal(official(await s.version.readHead()).commitId, first.commitId)
})

// ---- readHead never accepts what does not verify ---------------------------------------------------------------------------------

async function twoVersions() {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  const one = saved(await save(s, 'IFC uno'))
  const two = saved(await save(s, 'IFC dos'))
  return { fs, s, one, two }
}

const commitFile = (fs: SimFs, generation: number) => Object.keys(fs.state()).find(key => key.startsWith(`commits/${String(generation).padStart(10, '0')}-`) && key.endsWith('.json')) as string
const blobFiles = (fs: SimFs, text: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === text)

test('un commit con el blob AUSENTE no se acepta: «newest-unverifiable / blob-missing», con la versión anterior como dato, sin elegirla', async () => {
  const { fs, s, one } = await twoVersions()
  for (const path of blobFiles(fs, 'IFC dos')) fs.files.delete(path)

  const head = await s.version.readHead()
  assert.equal(head.state, 'unknown')
  assert.ok(head.state === 'unknown')
  assert.deepEqual([head.reason, head.problem, head.previous?.commit], ['newest-unverifiable', 'blob-missing', one.commitId])
  assert.equal(refused(await save(s, 'IFC tres')).code, 'head-blocked')
})

test('un commit con el blob CORRUPTO no se acepta: «blob-corrupt»; con verifyBlob:false se lee, marcado como no verificado', async () => {
  const { fs, s } = await twoVersions()
  fs.corrupt(blobFiles(fs, 'IFC dos')[0], { flip: 0 })

  const head = await s.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.deepEqual([head.reason, head.problem], ['newest-unverifiable', 'blob-corrupt'])

  const unverified = official(await s.version.readHead({ verifyBlob: false }))
  assert.equal(unverified.blobVerified, false)
})

test('un blob mayor que el límite del almacén no se puede verificar: «blob-too-large»', async () => {
  const { fs } = await twoVersions()
  const small = setup(fs, { ids: counter(500), maxBytes: 4 })
  const head = await small.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.deepEqual([head.reason, head.problem], ['newest-unverifiable', 'blob-too-large'])
})

test('un archivo de commit AUSENTE o CORRUPTO no se acepta: «commit-missing» y «commit-corrupt»', async () => {
  const missing = await twoVersions()
  missing.fs.files.delete(commitFile(missing.fs, 2))
  const a = await missing.s.version.readHead()
  assert.ok(a.state === 'unknown')
  assert.deepEqual([a.reason, a.problem, a.previous?.generation], ['newest-unverifiable', 'commit-missing', 1], 'el directorio sigue ahí pero sin ningún intento: falta el commit')

  const gone = await twoVersions()
  for (const key of Object.keys(gone.fs.state()).filter(path => path.startsWith(`commits/0000000002-`))) gone.fs.files.delete(key)
  gone.fs.dirs.delete(`commits/0000000002-${gone.two.commitId}`)
  const b = await gone.s.version.readHead()
  assert.ok(b.state === 'unknown')
  assert.deepEqual([b.reason, b.problem], ['newest-unverifiable', 'commit-missing'])

  const corrupt = await twoVersions()
  corrupt.fs.corrupt(commitFile(corrupt.fs, 2), { flip: 5 })
  const c = await corrupt.s.version.readHead()
  assert.ok(c.state === 'unknown')
  assert.deepEqual([c.reason, c.problem], ['newest-unverifiable', 'commit-corrupt'])
})

test('un hueco de HEAD con contenido que no es un hueco (daño externo) no se salta: «damaged-slot», no se elige el otro; un hueco VACÍO sí es lo que deja un corte', async () => {
  const { fs, s } = await twoVersions()
  fs.corrupt('HEAD.b.json', { flip: 10 })
  const head = await s.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.deepEqual([head.reason, head.previous?.generation], ['damaged-slot', 1])
  const blocked = refused(await save(s, 'IFC tres'))
  assert.deepEqual([blocked.code, blocked.outcome], ['head-blocked', 'not-saved'])

  const { fs: cut, s: sCut } = await twoVersions()
  cut.corrupt('HEAD.b.json', 'empty')
  const ok = official(await sCut.version.readHead())
  assert.deepEqual([ok.generation, ok.pending.map(key => key.generation)], [1, [2]], 'vacío: oficial la 1, la 2 queda pendiente')
})

test('las dos mitades de HEAD con la misma generación y commits distintos: «slots-disagree»', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  const one = await encodeCommit({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: { hash: 'a'.repeat(64), size: 1 }, appVersion: 'x', instanceId: null, clientId: null })
  const two = await encodeCommit({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: { hash: 'b'.repeat(64), size: 1 }, appVersion: 'x', instanceId: null, clientId: null })
  fs.seed('HEAD.a.json', (await encodeSlot({ projectId: PROJECT, generation: 1, commit: one.id })).bytes)
  fs.seed('HEAD.b.json', (await encodeSlot({ projectId: PROJECT, generation: 1, commit: two.id })).bytes)
  const head = await s.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.equal(head.reason, 'slots-disagree')
  assert.equal(refused(await save(s, 'x')).code, 'head-blocked')
})

test('un hueco escrito por una versión futura: «future-format», no se toca nada', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  fs.seed('HEAD.a.json', canonicalJsonOf({ format: 2, anything: true }))
  const before = fs.digest()
  const head = await s.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.equal(head.reason, 'future-format')
  assert.equal(refused(await save(s, 'x')).code, 'head-blocked')
  assert.deepEqual(fs.digest(), before)
})

function canonicalJsonOf(value: object): string {
  return JSON.stringify(value, Object.keys(value).sort())
}

test('una carpeta de OTRO proyecto: «other-project» y no se escribe nada', async () => {
  const { fs, s } = await twoVersions()
  const before = fs.digest()
  const head = await s.version.readHead({ projectId: 'otro-proyecto' })
  assert.ok(head.state === 'unknown')
  assert.equal(head.reason, 'other-project')
  const result = refused(await save(s, 'IFC ajeno', 'otro-proyecto'))
  assert.deepEqual([result.code, result.outcome], ['head-blocked', 'not-saved'])
  assert.deepEqual(fs.digest(), before)
})

test('permisos o E/S que fallan al leer HEAD: «unreadable», nunca «none» ni corrupción', async () => {
  const { fs, s } = await twoVersions()
  fs.rules.push({ op: 'size', path: 'HEAD.a.json', action: 'denied', repeat: true })
  const head = await s.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.deepEqual([head.reason, head.code], ['unreadable', 'denied'])
  fs.rules.length = 0
  fs.rules.push({ op: 'list', path: 'commits', action: 'io', repeat: true })
  const listing = await s.version.readHead()
  assert.ok(listing.state === 'unknown')
  assert.equal(listing.reason, 'unreadable')
})

// ---- Forks and concurrent writers ---------------------------------------------------------------------------------------------

test('un commit del mismo proyecto con la misma generación que el oficial es una BIFURCACIÓN: «fork», no se elige ninguna rama', async () => {
  const { fs, s, one } = await twoVersions()
  const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: one.commitId, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'rival', instanceId: null, clientId: null })
  fs.seed(`${commitDirectory(2, rival.id)}/${hex(777)}.json`, rival.bytes)

  const head = await s.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.equal(head.reason, 'fork')
  assert.match(head.message ?? '', /share generation 2/)
  const result = refused(await save(s, 'IFC tres'))
  assert.deepEqual([result.code, result.outcome], ['head-blocked', 'not-saved'])
})

test('un commit posterior que no desciende del oficial: «unrelated-newer-commit»; uno de otro proyecto: «foreign-commit»', async () => {
  const { fs, s } = await twoVersions()
  const stray = await encodeCommit({ format: 1, projectId: PROJECT, generation: 9, parent: 'e'.repeat(64), ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'x', instanceId: null, clientId: null })
  fs.seed(`${commitDirectory(9, stray.id)}/${hex(1)}.json`, stray.bytes)
  const a = await s.version.readHead()
  assert.ok(a.state === 'unknown')
  assert.equal(a.reason, 'unrelated-newer-commit')

  const { fs: other, s: sOther } = await twoVersions()
  const foreign = await encodeCommit({ format: 1, projectId: 'OtroProyecto', generation: 3, parent: 'e'.repeat(64), ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'x', instanceId: null, clientId: null })
  other.seed(`${commitDirectory(3, foreign.id)}/${hex(1)}.json`, foreign.bytes)
  const b = await sOther.version.readHead()
  assert.ok(b.state === 'unknown')
  assert.equal(b.reason, 'foreign-commit')
})

test('un directorio de commit sin ningún intento válido no cuenta (un vacío no es una bifurcación)', async () => {
  const { fs, s } = await twoVersions()
  fs.seed(`commits/0000000002-${'f'.repeat(64)}/${hex(1)}.json`, '')
  fs.seed(`commits/0000000003-${'f'.repeat(64)}/${hex(1)}.json`, 'basura')
  assert.equal(official(await s.version.readHead()).generation, 2)
})

async function race(shareLock: boolean) {
  const fs = new SimFs()
  const ids = counter()
  const locksA = shareLock ? sharedMemoryLocks() : memoryLocks()
  const locksB = shareLock ? sharedMemoryLocks() : memoryLocks()
  const a = setup(fs, { ids, process: 'A', locks: locksA })
  const b = setup(fs, { ids, process: 'B', locks: locksB })
  saved(await save(a, 'IFC base'))
  return { fs, a, b }
}

test('SIN cerrojo común (dos navegadores o equipos): dos escritores a la vez dejan DOS commits de la misma generación; se detecta como bifurcación y ninguno se declara oficial', async () => {
  const { fs, a, b } = await race(false)
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  let reached!: () => void
  const paused = new Promise<void>(resolve => (reached = resolve))
  let armed = true
  fs.hook = async event => {
    if (event.process === 'A' && event.op === 'createIfAbsent' && event.path.startsWith('commits/') && event.boundary === 'open' && armed) {
      armed = false
      reached()
      await gate
    }
  }

  const slowA = save(a, 'IFC de A')
  await paused
  // B entra, escribe y verifica entero mientras A, que ya decidió su generación 2, espera antes de crear su commit
  const resultB = saved(await save(b, 'IFC de B'))
  assert.equal(resultB.generation, 2, 'B vio la base y la confirmó')
  release()
  const resultA = refused(await slowA)

  // A pisó el hueco de B: A no puede confirmar nada, y B tampoco puede seguir afirmando lo que se le dijo
  assert.deepEqual([resultA.outcome, resultA.step], ['unknown', 6])
  assert.ok(resultA.head?.state === 'unknown' && resultA.head.reason === 'fork')
  const head = await a.version.readHead()
  assert.ok(head.state === 'unknown')
  assert.equal(head.reason, 'fork')
  assert.equal(Object.keys(fs.state()).filter(key => key.startsWith('commits/0000000002-') && key.endsWith('.json')).length, 2, 'las dos ramas se conservan')
  assert.equal(refused(await save(b, 'IFC otra')).code, 'head-blocked')
})

test('CON el cerrojo compartido (misma pestaña o perfil): los dos guardados se serializan y no hay bifurcación', async () => {
  const { a, b } = await race(true)
  const [x, y] = await Promise.all([save(a, 'IFC de A'), save(b, 'IFC de B')])
  assert.deepEqual([saved(x).generation, saved(y).generation], [2, 3])
  assert.equal(official(await a.version.readHead()).generation, 3)
})

test('con el cerrojo compartido, dos guardados del mismo contenido: uno guarda y el otro lo encuentra ya oficial', async () => {
  const { a, b } = await race(true)
  const [x, y] = (await Promise.all([save(a, 'IFC igual'), save(b, 'IFC igual')])).map(saved)
  assert.deepEqual([x.status, y.status], ['saved', 'unchanged'])
})

test('SIN cerrojo común: si el otro escritor YA dejó su commit (esperando publicar HEAD), el segundo no crea una rama: «pending-commit», sin escribir', async () => {
  const { fs, a, b } = await race(false)
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  let reached!: () => void
  const paused = new Promise<void>(resolve => (reached = resolve))
  let armed = true
  fs.hook = async event => {
    if (event.process === 'A' && event.op === 'writeAtomic' && event.path === 'HEAD.b.json' && event.boundary === 'open' && armed) {
      armed = false
      reached()
      await gate
    }
  }
  const slowA = save(a, 'IFC de A')
  await paused
  const before = fs.digest()
  const blocked = refused(await save(b, 'IFC de B'))
  assert.deepEqual([blocked.code, blocked.outcome], ['pending-commit', 'not-saved'])
  assert.deepEqual(fs.digest(), before, 'B no escribió nada')

  release()
  assert.equal(saved(await slowA).generation, 2, 'A termina con normalidad y no hay bifurcación')
  assert.equal(official(await a.version.readHead()).generation, 2)
})

// ---- Power loss --------------------------------------------------------------------------------------------------------------

test('pérdida de energía tras un guardado «verificado» (L1 no es L2): vuelve a la versión anterior, nunca a un estado a medias, y se puede volver a guardar', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  const two = saved(await save(s, 'IFC dos'))
  assert.equal(official(await s.version.readHead()).generation, 2, 'verificado')

  fs.powerLoss(1) // lo último que se publicó fue el hueco de HEAD
  const head = official(await setup(fs, { ids: counter(100) }).version.readHead())
  assert.deepEqual([head.generation, head.pending.map(key => key.generation)], [1, [2]])

  const again = saved(await save(setup(fs, { ids: counter(200) }), 'IFC dos'))
  assert.deepEqual([again.status, again.generation, again.commitId], ['saved', 2, two.commitId])
})

test('pérdida de energía que borra el contenido del commit pero deja HEAD: no se acepta («commit-corrupt») ni se elige la anterior', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  saved(await save(s, 'IFC dos'))
  // Se pierde la publicación del commit (queda un archivo vacío) pero el hueco sobrevive
  fs.corrupt(commitFile(fs, 2), 'empty')
  const head = await setup(fs, { ids: counter(100) }).version.readHead()
  assert.ok(head.state === 'unknown')
  assert.deepEqual([head.reason, head.problem, head.previous?.generation], ['newest-unverifiable', 'commit-corrupt', 1])
})

test('pérdida de energía de TODO lo publicado: la carpeta vuelve a estar vacía de versiones y se puede empezar de nuevo', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  fs.powerLoss(fs.publishes)
  const head = await setup(fs, { ids: counter(100) }).version.readHead()
  assert.notEqual(head.state, 'official', 'sin nada publicado, nada es oficial')
})

// ---- Layout and determinism ----------------------------------------------------------------------------------------------------

test('los blobs y los commits son archivos nuevos en su sitio, y los huecos de HEAD están en la raíz', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  const result = saved(await save(s, 'IFC uno'))
  const paths = Object.keys(fs.state()).filter(key => !key.endsWith('/'))
  assert.ok(paths.some(path => path.startsWith(`${blobDirectory(result.ref.hash)}/`) && path.endsWith('.bin')))
  assert.ok(paths.some(path => path.startsWith(commitDirectory(1, result.commitId))))
  assert.ok(paths.includes(SLOT_FILES.a))
})

test('determinista: el mismo escenario deja el mismo estado y la misma traza', async () => {
  const run = async () => {
    const fs = new SimFs()
    fs.rules.push({ op: 'writeAtomic', boundary: 'close', nth: 2, action: 'io' })
    const s = setup(fs, { ids: counter() })
    await save(s, 'IFC uno')
    await save(s, 'IFC dos')
    await save(s, 'IFC dos')
    return { state: fs.state(), trace: fs.trace }
  }
  const first = await run()
  assert.deepEqual(await run(), first)
})

// ---- Review of PR #83: final verification, both slots, full input validation -----------------------------------------------------

test('el blob se corrompe DESPUÉS de verificarse y antes de la comprobación final: no se devuelve «saved» sino «unknown»', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  saved(await save(s, 'IFC uno'))
  fs.hook = event => {
    if (event.op === 'writeAtomic' && event.path === 'HEAD.b.json' && event.boundary === 'ack') {
      fs.hook = undefined
      fs.corrupt(blobFiles(fs, 'IFC dos')[0], { flip: 0 })
    }
  }
  const result = refused(await save(s, 'IFC dos'))
  assert.deepEqual([result.code, result.outcome, result.step], ['verify-failed', 'unknown', 6])
  assert.equal(result.head?.state, 'unknown')
  assert.equal(result.head?.state === 'unknown' && result.head.problem, 'blob-corrupt')
})

test('el blob desaparece o ya no se puede leer antes de la comprobación final: tampoco es «saved»', async () => {
  for (const damage of ['empty', 'denied'] as const) {
    const fs = new SimFs()
    const s = setup(fs, { ids: counter() })
    saved(await save(s, 'IFC uno'))
    fs.hook = event => {
      if (event.op === 'writeAtomic' && event.path === 'HEAD.b.json' && event.boundary === 'ack') {
        fs.hook = undefined
        if (damage === 'empty') fs.corrupt(blobFiles(fs, 'IFC dos')[0], 'empty')
        else fs.rules.push({ op: 'read', action: 'denied', repeat: true })
      }
    }
    const result = refused(await save(s, 'IFC dos'))
    assert.equal(result.outcome, 'unknown', damage)
    assert.notEqual(result.code, undefined)
  }
})

test('dos huecos HEAD válidos de proyectos distintos: «mixed-projects», save se bloquea y no se modifica nada', async () => {
  const fs = new SimFs()
  const other = 'OtroProyecto000000000'
  saved(await save(setup(fs, { ids: counter() }), 'IFC de otro', other))
  // El hueco más reciente es del proyecto pedido; el más antiguo, del otro
  const newest = await encodeSlot({ projectId: PROJECT, generation: 2, commit: 'a'.repeat(64) })
  fs.seed(SLOT_FILES.b, newest.bytes)
  const before = fs.digest()
  const traceBefore = fs.trace.length
  const s = setup(fs, { ids: counter(300) })

  const head = await s.version.readHead({ projectId: PROJECT })
  assert.ok(head.state === 'unknown')
  assert.equal(head.reason, 'mixed-projects')
  const result = refused(await save(s, 'IFC mío'))
  assert.deepEqual([result.code, result.outcome, result.step], ['head-blocked', 'not-saved', 0])
  assert.deepEqual(fs.digest(), before)
  assert.equal(fs.trace.filter(event => ['open', 'write', 'close'].includes(event.boundary) && fs.trace.indexOf(event) >= traceBefore).length, 0, 'nada se escribió')
})

test('entradas inválidas: projectId y appVersion se validan con las reglas del commit, sin excepción y sin escribir', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  const cases: [string, { projectId: string; appVersion?: string }][] = [
    ['projectId vacío', { projectId: '' }],
    ['projectId demasiado largo', { projectId: 'x'.repeat(129) }],
    ['projectId con espacios al borde', { projectId: ' proyecto ' }],
    ['projectId con salto de línea', { projectId: 'a\nb' }],
    ['projectId con carácter de control', { projectId: 'a\u0001b' }],
    ['projectId con DEL', { projectId: 'a\u007fb' }],
    ['projectId no es texto', { projectId: 7 as unknown as string }],
    ['appVersion vacía', { projectId: PROJECT, appVersion: '' }],
    ['appVersion demasiado larga', { projectId: PROJECT, appVersion: 'v'.repeat(65) }],
    ['appVersion con control', { projectId: PROJECT, appVersion: 'v1\u0000' }],
    ['appVersion no es texto', { projectId: PROJECT, appVersion: 3 as unknown as string }],
  ]
  for (const [name, input] of cases) {
    const result = refused(await s.version.save({ ...input, bytes: bytes('x') }))
    assert.deepEqual([result.code, result.outcome, result.step], ['invalid-input', 'not-saved', 0], name)
  }
  assert.equal(fs.trace.filter(event => writeBoundaries.includes(event.boundary)).length, 0)
  assert.deepEqual(fs.digest(), {})
})

// ---- P1-04e-3: expectedHead (compare-and-swap under the lock) and signal (no new step after a cancellation) ----------------------------------------

test('expectedHead: el guardado solo sigue al commit que debía seguir; si HEAD es otro, «head-moved» sin escribir nada; null espera «ninguna versión»', async () => {
  const fs = new SimFs()
  const s = setup(fs, { ids: counter() })
  // Nothing official yet: null is what is expected
  const first = await s.version.save({ projectId: PROJECT, bytes: bytes('IFC uno'), expectedHead: null })
  assert.equal(first.ok, true)
  const one = saved(first)
  // HEAD is now `one`: expecting "nothing" is stale
  const before = fs.digest()
  const mark = fs.trace.length
  const stale = refused(await s.version.save({ projectId: PROJECT, bytes: bytes('IFC dos'), expectedHead: null }))
  assert.deepEqual([stale.code, stale.outcome, stale.step], ['head-moved', 'not-saved', 0])
  assert.deepEqual(fs.digest(), before)
  assert.equal(fs.trace.slice(mark).filter(event => writeBoundaries.includes(event.boundary)).length, 0)
  // Another commit than the official one
  const wrong = refused(await s.version.save({ projectId: PROJECT, bytes: bytes('IFC dos'), expectedHead: 'a'.repeat(64) }))
  assert.equal(wrong.code, 'head-moved')
  // The right one, and omitted (as before)
  const second = saved(await s.version.save({ projectId: PROJECT, bytes: bytes('IFC dos'), expectedHead: one.commitId }))
  assert.equal(second.generation, 2)
  assert.equal(saved(await s.version.save({ projectId: PROJECT, bytes: bytes('IFC tres') })).generation, 3)
})

test('signal: cancelado antes de empezar, o entre los pasos que escriben, no empieza ningún paso nuevo; HEAD oficial nunca cambia; lo ya escrito queda', async () => {
  // Before the first write
  {
    const fs = new SimFs()
    const s = setup(fs, { ids: counter() })
    const controller = new AbortController()
    controller.abort()
    const mark = fs.trace.length
    const result = refused(await s.version.save({ projectId: PROJECT, bytes: bytes('IFC uno'), signal: controller.signal }))
    assert.deepEqual([result.code, result.outcome, result.step], ['aborted', 'not-saved', 1])
    assert.equal(fs.trace.slice(mark).filter(event => writeBoundaries.includes(event.boundary)).length, 0)
  }
  // After the blob, before the commit; after the commit, before HEAD
  for (const [name, step, trigger] of [
    ['tras el blob', 3, (event: { op: string; path: string; boundary: string }) => event.op === 'createIfAbsent' && event.path.startsWith('blobs/') && event.boundary === 'ack'],
    ['tras el commit', 5, (event: { op: string; path: string; boundary: string }) => event.op === 'createIfAbsent' && event.path.startsWith('commits/') && event.boundary === 'ack'],
  ] as const) {
    const fs = new SimFs()
    const s = setup(fs, { ids: counter() })
    saved(await save(s, 'IFC uno'))
    const controller = new AbortController()
    fs.hook = event => {
      if (trigger(event)) controller.abort()
    }
    const result = refused(await s.version.save({ projectId: PROJECT, bytes: bytes('IFC dos'), signal: controller.signal }))
    fs.hook = undefined
    assert.deepEqual([result.code, result.outcome, result.step], ['aborted', 'not-saved', step], name)
    // The official version did not change, and what was written stays
    const head = official(await s.version.readHead())
    assert.equal(head.generation, 1, name)
  }
})
