import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeDir, asDir, bytes } from '../folderFakeFs.ts'
import { MANIFEST_FILE, PROJECT_FOLDER, RESERVED_NAMES, prepareProjectFolder, saveInProjectFolder } from '../folderAccess.ts'
import { canonicalBytes } from '../storage/canonicalJson.ts'
import { createBlobStore } from '../storage/blobStore.ts'
import { sharedMemoryLocks } from '../storage/locks.ts'
import { readOnly } from '../storage/readOnly.ts'
import { recover } from '../storage/recover.ts'
import { SimFs } from '../storage/simFs.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { adoptBinding, decideBinding, sameEntry } from './bindingPolicy.ts'
import { BINDING_CONFORMANCE, runBindingConformance, type BindingConformanceContext } from './bindingConformance.ts'
import { createIndexedDbBindingStore, createMemoryBindingStore, createResilientBindingStore, type BindingRecord, type HandleLike } from './bindingStore.ts'
import { createFakeIndexedDb } from './fakeIndexedDb.ts'
import { relateIfc } from './ifcRelation.ts'
import { IDENTITY_PATTERN, isIdentity, newIdentity } from './identity.ts'
import { checkManifest, classifyManifest, encodeManifestV2, type ManifestKind } from './manifest.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const INSTANCE = '0123456789abcdef0123456789abcdef'
const INSTANCE_2 = 'fedcba9876543210fedcba9876543210'
const CREATED = '2026-11-19T10:00:00.000Z'
const text = (value: Uint8Array) => new TextDecoder().decode(value)
const v2 = (fields: Partial<{ createdAt: string; instanceId: string; projectId: string }> = {}) => encodeManifestV2({ createdAt: CREATED, instanceId: INSTANCE, projectId: PROJECT, ...fields })
const kindOf = (value: string | Uint8Array | null): ManifestKind => classifyManifest(value === null ? null : typeof value === 'string' ? bytes(value) : value)

// ---- E01 · the manifest ---------------------------------------------------------------------------------------------------------------

test('E01 · manifiesto 2: ida y vuelta en JSON canónico, con exactamente sus cinco campos', () => {
  const encoded = v2()
  assert.equal(text(encoded), `{"app":"UniFC","createdAt":"${CREATED}","format":2,"instanceId":"${INSTANCE}","projectId":"${PROJECT}"}`)
  assert.deepEqual(encoded, canonicalBytes(JSON.parse(text(encoded))))
  const kind = kindOf(encoded)
  assert.equal(kind.kind, 'v2')
  assert.deepEqual(kind.kind === 'v2' && kind.manifest, { app: 'UniFC', createdAt: CREATED, format: 2, instanceId: INSTANCE, projectId: PROJECT })
  // The same bytes from the same fields, always
  assert.deepEqual(v2(), v2())
  assert.notDeepEqual(v2({ instanceId: INSTANCE_2 }), v2())
})

test('E01 · encodeManifestV2 rechaza datos inválidos', () => {
  assert.throws(() => v2({ instanceId: 'abc' }), /instanceId/)
  assert.throws(() => v2({ instanceId: INSTANCE.toUpperCase() }), /instanceId/)
  assert.throws(() => v2({ projectId: '' }), /projectId/)
  assert.throws(() => v2({ projectId: ' x ' }), /projectId/)
  assert.throws(() => v2({ projectId: 'a\nb' }), /projectId/)
  assert.throws(() => v2({ createdAt: 'ayer' }), /createdAt/)
  assert.throws(() => v2({ createdAt: '2026-11-19' }), /createdAt/)
})

test('E01 · clasificación: formato 1, vacío, ausente, futuro, ajeno, inválido', () => {
  const v1 = JSON.stringify({ app: 'UniFC', format: 1, createdAt: CREATED }, null, 2) + '\n'
  assert.deepEqual(kindOf(v1), { kind: 'v1', createdAt: CREATED })
  assert.deepEqual(kindOf(JSON.stringify({ app: 'UniFC', format: 1 })), { kind: 'v1', createdAt: null })
  // P1-03 tolerated extra fields in format 1: so does reading it
  assert.deepEqual(kindOf(JSON.stringify({ app: 'UniFC', format: 1, createdAt: CREATED, note: 'x' })), { kind: 'v1', createdAt: CREATED })

  assert.deepEqual(kindOf(null), { kind: 'absent' })
  assert.deepEqual(kindOf(''), { kind: 'empty' })
  assert.deepEqual(kindOf(' \n\t '), { kind: 'empty' })
  assert.deepEqual(kindOf(new Uint8Array()), { kind: 'empty' })

  assert.deepEqual(kindOf(JSON.stringify({ app: 'UniFC', format: 3 })), { kind: 'future-format', format: 3 })
  assert.deepEqual(kindOf(JSON.stringify({ app: 'UniFC', format: 99, extra: 1 })), { kind: 'future-format', format: 99 })

  for (const foreign of ['no es json', '[1,2]', 'null', '"UniFC"', JSON.stringify({ app: 'Otro', format: 1 }), JSON.stringify({ format: 1 }), JSON.stringify({ app: 'unifc', format: 1 })]) assert.equal(kindOf(foreign).kind, 'foreign', foreign)
  assert.equal(kindOf(Uint8Array.from([0xff, 0xfe, 0x7b])).kind, 'foreign')
  assert.equal(kindOf(new Uint8Array(5000).fill(32)).kind, 'foreign', 'bigger than a manifest is not read')

  for (const format of [0, -1, 1.5, '1', null, true]) assert.equal(kindOf(JSON.stringify({ app: 'UniFC', format })).kind, 'invalid', String(format))
})

test('E01 · formato 2: cualquier cosa que no sea exactamente la forma estricta y canónica es «invalid» (solo lectura)', () => {
  const good = JSON.parse(text(v2())) as Record<string, unknown>
  const cases: [string, string | Uint8Array][] = [
    ['campo extra', JSON.stringify({ ...good, extra: 1 })],
    ['falta projectId', JSON.stringify({ ...good, projectId: undefined })],
    ['falta instanceId', JSON.stringify({ ...good, instanceId: undefined })],
    ['instanceId corto', JSON.stringify({ ...good, instanceId: 'abc' })],
    ['instanceId en mayúsculas', JSON.stringify({ ...good, instanceId: INSTANCE.toUpperCase() })],
    ['instanceId numérico', JSON.stringify({ ...good, instanceId: 7 })],
    ['projectId vacío', JSON.stringify({ ...good, projectId: '' })],
    ['projectId con salto de línea', JSON.stringify({ ...good, projectId: 'a\nb' })],
    ['createdAt que no es ISO', JSON.stringify({ ...good, createdAt: 'ayer' })],
    ['createdAt sin milisegundos', JSON.stringify({ ...good, createdAt: '2026-11-19T10:00:00Z' })],
    ['con espacios (no canónico)', JSON.stringify(good, null, 2)],
    ['con salto de línea final', `${text(v2())}\n`],
    ['claves sin ordenar', JSON.stringify({ projectId: PROJECT, instanceId: INSTANCE, format: 2, createdAt: CREATED, app: 'UniFC' })],
  ]
  for (const [name, content] of cases) assert.equal(kindOf(content).kind, 'invalid', name)
})

test('E01 · checkManifest: el PRIMER fallo decide, en el orden del plan (proyecto antes que instancia)', () => {
  const same = kindOf(v2())
  assert.deepEqual(checkManifest(same, { projectId: PROJECT, instanceId: null }).state, 'ok')
  assert.deepEqual(checkManifest(same, { projectId: PROJECT, instanceId: INSTANCE }).state, 'ok')
  assert.deepEqual(checkManifest(same, { projectId: OTHER, instanceId: null }), { state: 'foreign-project', manifestProjectId: PROJECT })
  assert.deepEqual(checkManifest(same, { projectId: PROJECT, instanceId: INSTANCE_2 }), { state: 'foreign-instance', manifestInstanceId: INSTANCE })
  // It differs in both: the project is what is reported
  assert.deepEqual(checkManifest(same, { projectId: OTHER, instanceId: INSTANCE_2 }), { state: 'foreign-project', manifestProjectId: PROJECT })

  const expected = { projectId: PROJECT, instanceId: null }
  assert.deepEqual(checkManifest({ kind: 'absent' }, expected), { state: 'unmanaged' })
  assert.deepEqual(checkManifest({ kind: 'empty' }, expected), { state: 'manifest-empty' })
  assert.deepEqual(checkManifest({ kind: 'v1', createdAt: null }, expected), { state: 'needs-migration' })
  assert.deepEqual(checkManifest({ kind: 'foreign' }, expected), { state: 'foreign' })
  assert.deepEqual(checkManifest({ kind: 'future-format', format: 3 }, expected), { state: 'read-only', reason: 'future-format' })
  assert.deepEqual(checkManifest({ kind: 'invalid' }, expected), { state: 'read-only', reason: 'invalid' })
})

// ---- E02 · the P1-03 code in front of a format 2 manifest ---------------------------------------------------------------------------

test('E02 · el código de P1-03 frente a un manifiesto formato 2: «foreign-manifest», sin escribir ni cambiar nada', async () => {
  const root = new FakeDir('elegida')
  const project = (await root.getDirectoryHandle(PROJECT_FOLDER, { create: true })) as unknown as FakeDir
  const original = text(v2())
  project.put(MANIFEST_FILE, original)
  const result = await prepareProjectFolder(asDir(root))
  assert.deepEqual(result, { ok: false, code: 'foreign-manifest' })
  assert.equal(project.text(MANIFEST_FILE), original, 'not one byte changed')
  assert.deepEqual([...project.children.keys()], [MANIFEST_FILE])
})

// ---- E03 · the clientId and the degradation -----------------------------------------------------------------------------------------

test('E03 · identidad: 128 bits en 32 hexadecimales, distinta cada vez, y validada', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 50; i++) {
    const id = newIdentity()
    assert.match(id, IDENTITY_PATTERN)
    assert.ok(isIdentity(id))
    seen.add(id)
  }
  assert.equal(seen.size, 50)
  assert.equal(newIdentity(bytes => bytes.fill(171)), 'ab'.repeat(16))
  for (const bad of ['', 'abc', 'A'.repeat(32), 'g'.repeat(32), 7, null, undefined, 'a'.repeat(33)]) assert.equal(isIdentity(bad), false)
})

test('E03 · clientId en memoria: se crea una vez y es siempre el mismo en esa sesión', async () => {
  const store = createMemoryBindingStore()
  const first = await store.getClientId()
  assert.ok(first.ok && isIdentity(first.value))
  assert.deepEqual(await store.getClientId(), first)
})

test('E03 · clientId en IndexedDB: persiste entre «recargas» y se regenera si el almacenamiento se borra', async () => {
  const factory = createFakeIndexedDb()
  const first = await createIndexedDbBindingStore({ factory }).getClientId()
  assert.ok(first.ok)
  assert.deepEqual(await createIndexedDbBindingStore({ factory }).getClientId(), first, 'a reload sees the same one')
  // Two tabs starting together share one identity
  const racing = createFakeIndexedDb()
  const [x, y] = await Promise.all([createIndexedDbBindingStore({ factory: racing }).getClientId(), createIndexedDbBindingStore({ factory: racing }).getClientId()])
  assert.ok(x.ok && y.ok)
  assert.equal(x.ok && y.ok && x.value === y.value, true)
  // The storage is cleared: a new identity, never a failure
  const cleared = await createIndexedDbBindingStore({ factory: createFakeIndexedDb() }).getClientId()
  assert.ok(cleared.ok && cleared.value !== first.value)
})

test('E03 · degradación segura: sin IndexedDB, con la apertura fallida o bloqueada, todo sigue funcionando en memoria y lo dice', async () => {
  const handle = { name: 'carpeta' } as HandleLike
  const record: BindingRecord = { projectId: PROJECT, instanceId: INSTANCE, handle, folderName: 'carpeta', boundAt: CREATED, active: true, lastSeen: null }

  const none = createResilientBindingStore({ factory: null })
  assert.deepEqual(none.status(), { kind: 'memory', durable: false, degraded: true, reason: 'no-indexeddb' })
  const id = await none.getClientId()
  assert.ok(id.ok && isIdentity(id.value))
  assert.deepEqual(await none.put(record), { ok: true, value: undefined })
  assert.equal((await none.listByProject(PROJECT)).ok, true)

  for (const faults of [{ failOpen: true }, { blockOpen: true }]) {
    const store = createResilientBindingStore({ factory: createFakeIndexedDb(faults) })
    assert.equal(store.status().degraded, false, 'it does not know yet')
    assert.deepEqual(await store.put(record), { ok: true, value: undefined })
    assert.deepEqual(store.status(), { kind: 'memory', durable: false, degraded: true, reason: 'unavailable' })
    const listed = await store.listByProject(PROJECT)
    assert.ok(listed.ok && listed.value.length === 1, 'what was stored this session is there')
    assert.equal(store.durable, false)
    assert.ok((await store.getClientId()).ok)
  }

  // IndexedDB that works stays IndexedDB
  const working = createResilientBindingStore({ factory: createFakeIndexedDb() })
  assert.ok((await working.put(record)).ok)
  assert.deepEqual(working.status(), { kind: 'indexeddb', durable: true, degraded: false, reason: null })
})

test('E03 · un fallo de una operación NO degrada ni se oculta: se devuelve «failed» y IndexedDB sigue siendo la fuente', async () => {
  const faults = { failOp: 'put' }
  const store = createResilientBindingStore({ factory: createFakeIndexedDb(faults) })
  const handle = { name: 'c' } as HandleLike
  const record: BindingRecord = { projectId: PROJECT, instanceId: INSTANCE, handle, folderName: 'c', boundAt: CREATED, active: true, lastSeen: null }
  assert.deepEqual(await store.put(record), { ok: false, code: 'failed' })
  assert.equal(store.status().degraded, false)
  faults.failOp = ''
  assert.deepEqual(await store.put(record), { ok: true, value: undefined })
  const read = await store.listByProject(PROJECT)
  assert.ok(read.ok && read.value.length === 1)
})

test('E03 · un registro dañado en IndexedDB no se devuelve ni rompe la lista', async () => {
  const factory = createFakeIndexedDb()
  const store = createIndexedDbBindingStore({ factory })
  const handle = { name: 'c' } as HandleLike
  assert.ok((await store.put({ projectId: PROJECT, instanceId: INSTANCE, handle, folderName: 'c', boundAt: CREATED, active: true, lastSeen: null })).ok)
  // A record somebody damaged by hand, straight in the database
  const db = await new Promise<IDBDatabase>(resolve => {
    const opening = factory.open('unifc-folder-bindings', 1)
    opening.onsuccess = () => resolve(opening.result)
  })
  const tx = db.transaction('bindings', 'readwrite')
  tx.objectStore('bindings').put({ key: `${PROJECT}:broken`, projectId: PROJECT, instanceId: 'broken', handle, folderName: 'c', boundAt: CREATED, active: false, lastSeen: null })
  await new Promise(resolve => setTimeout(resolve, 10))
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 1 && listed.value[0].instanceId === INSTANCE)
  assert.deepEqual(await store.get(PROJECT, 'broken'), { ok: true, value: null })
})

// ---- E04 · the registry (memory and fake IndexedDB; the real one runs in the browsers) ---------------------------------------------

async function contexts(): Promise<[string, () => Promise<BindingConformanceContext>][]> {
  const handles = () => ({ a: new FakeDir('carpeta-a') as unknown as HandleLike, b: new FakeDir('carpeta-b') as unknown as HandleLike })
  return [
    [
      'memoria',
      async () => {
        const store = createMemoryBindingStore()
        return { store, again: () => store, handles: handles() }
      },
    ],
    [
      'IndexedDB simulado',
      async () => {
        const factory = createFakeIndexedDb()
        return { store: createIndexedDbBindingStore({ factory }), again: () => createIndexedDbBindingStore({ factory }), handles: handles() }
      },
    ],
  ]
}

for (const testCase of BINDING_CONFORMANCE) {
  test(`E04 · conformidad del registro ${testCase.id}: ${testCase.title}`, async () => {
    for (const [name, fresh] of await contexts()) {
      const [result] = await runBindingConformance(fresh, { only: [testCase.id] })
      assert.equal(result.status, 'pass', `${name}: ${result.detail}`)
    }
  })
}

test('E04 · los casos de conformidad tienen ids únicos y ordenados, y un caso que falla se informa como fallo', async () => {
  const ids = BINDING_CONFORMANCE.map(testCase => testCase.id)
  assert.deepEqual(ids, [...new Set(ids)].sort())
  const broken = async (): Promise<BindingConformanceContext> => ({ store: { ...createMemoryBindingStore(), getClientId: async () => ({ ok: true as const, value: 'no' }) }, again: () => createMemoryBindingStore(), handles: { a: { name: 'a' }, b: { name: 'b' } } })
  const [result] = await runBindingConformance(broken, { only: ['K01'] })
  assert.equal(result.status, 'fail')
})

// ---- E05 · same project, other instance; same project and same instance in two folders -------------------------------------------

function folder(name: string): FakeDir {
  return new FakeDir(name)
}
const recordFor = (handle: HandleLike, instanceId = INSTANCE, extra: Partial<BindingRecord> = {}): BindingRecord => ({ projectId: PROJECT, instanceId, handle, folderName: handle.name, boundAt: CREATED, active: true, lastSeen: null, ...extra })

test('E05 · una carpeta del proyecto que este navegador no conoce: «unknown-instance»; nunca se vincula en silencio, y adoptarla exige confirmar', async () => {
  const store = createMemoryBindingStore()
  const chosen = folder('nueva') as unknown as HandleLike
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: [], selected: chosen })
  assert.equal(decision.kind, 'unknown-instance')
  assert.deepEqual(await store.listByProject(PROJECT), { ok: true, value: [] }, 'deciding binds nothing')

  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false, selected: chosen }), { ok: false, code: 'not-confirmed' })
  assert.deepEqual(await store.listByProject(PROJECT), { ok: true, value: [] })
  const adopted = await adoptBinding(store, decision, { confirmed: true, selected: chosen, now: () => CREATED })
  assert.ok(adopted.ok)
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 1 && listed.value[0].active && listed.value[0].instanceId === INSTANCE && listed.value[0].lastSeen === null)
})

test('E05 · otra instancia del mismo proyecto ya activa: «replaces-active»; adoptar SUSTITUYE el vínculo activo y no fusiona nada (la anterior se conserva inactiva)', async () => {
  const store = createMemoryBindingStore()
  const first = folder('primera') as unknown as HandleLike
  await store.put(recordFor(first, INSTANCE_2, { lastSeen: { generation: 4, commitId: 'e'.repeat(64), clientId: null } }))
  const chosen = folder('segunda') as unknown as HandleLike
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: (await store.listByProject(PROJECT)).ok ? [recordFor(first, INSTANCE_2)] : [], selected: chosen })
  assert.equal(decision.kind, 'replaces-active')
  assert.equal(decision.kind === 'replaces-active' && decision.active.instanceId, INSTANCE_2)

  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false, selected: chosen }), { ok: false, code: 'not-confirmed' })
  assert.ok((await adoptBinding(store, decision, { confirmed: true, selected: chosen })).ok)
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok)
  assert.equal(listed.value.length, 2, 'both are kept')
  assert.deepEqual(listed.value.filter(item => item.active).map(item => item.instanceId), [INSTANCE])
  assert.equal(listed.value.find(item => item.instanceId === INSTANCE_2)?.lastSeen?.generation, 4, 'the old one is untouched, only no longer active')
})

test('E05 · la MISMA carpeta elegida otra vez: «already-bound», sin confirmar y conservando lo que se vio', async () => {
  const store = createMemoryBindingStore()
  const chosen = folder('misma') as unknown as HandleLike
  const seen = { generation: 2, commitId: 'd'.repeat(64), clientId: INSTANCE_2 }
  const registered = [recordFor(chosen, INSTANCE, { lastSeen: seen })]
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered, selected: chosen })
  assert.equal(decision.kind, 'already-bound')
  const adopted = await adoptBinding(store, decision, { confirmed: false, selected: chosen })
  assert.ok(adopted.ok)
  assert.deepEqual(adopted.ok && adopted.record.lastSeen, seen)
})

test('E05 · DOS CARPETAS FÍSICAS con el mismo projectId y el mismo instanceId (una copia): «duplicate-instance», solo lectura hasta una adopción explícita, y ningún identificador cambia', async () => {
  const original = folder('original')
  const copy = folder('copia')
  const manifestText = text(v2())
  original.put(MANIFEST_FILE, manifestText)
  copy.put(MANIFEST_FILE, manifestText)
  const store = createMemoryBindingStore()
  await store.put(recordFor(original as unknown as HandleLike, INSTANCE, { lastSeen: { generation: 5, commitId: 'a'.repeat(64), clientId: null } }))

  const manifest = kindOf(bytes(copy.text(MANIFEST_FILE)))
  // The manifest cannot tell the copy from the original: both say the same
  assert.deepEqual(kindOf(bytes(original.text(MANIFEST_FILE))), manifest)
  const registered = await store.listByProject(PROJECT)
  assert.ok(registered.ok)

  const decision = await decideBinding({ projectId: PROJECT, manifest, registered: registered.value, selected: copy as unknown as HandleLike })
  assert.equal(decision.kind, 'duplicate-instance')
  assert.deepEqual(decision.kind === 'duplicate-instance' && [decision.comparable, decision.adoptable], [true, true])

  // Not adopted: nothing changes, anywhere
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false, selected: copy as unknown as HandleLike }), { ok: false, code: 'not-confirmed' })
  const still = await store.get(PROJECT, INSTANCE)
  assert.ok(still.ok && still.value?.handle === (original as unknown as HandleLike))

  // Adopted explicitly: the registered handle for that pair is replaced, nothing is written in either folder, no identifier changes
  const adopted = await adoptBinding(store, decision, { confirmed: true, selected: copy as unknown as HandleLike })
  assert.ok(adopted.ok)
  const after = await store.get(PROJECT, INSTANCE)
  assert.ok(after.ok && after.value?.handle === (copy as unknown as HandleLike) && after.value.instanceId === INSTANCE && after.value.projectId === PROJECT)
  assert.equal(after.ok && after.value?.lastSeen, null, 'nothing is known of a copy this browser has not seen')
  assert.equal(original.text(MANIFEST_FILE), manifestText)
  assert.equal(copy.text(MANIFEST_FILE), manifestText)
  const all = await store.listByProject(PROJECT)
  assert.ok(all.ok && all.value.length === 1, 'the pair is one record: no second identity was invented')
})

test('E05 · dos carpetas con la misma identidad que NO se pueden comparar (sin isSameEntry, o que falla): se tratan como copias, nunca como la misma', async () => {
  const bare = { name: 'sin-comparar' } as HandleLike
  const other = { name: 'otra' } as HandleLike
  assert.deepEqual(await sameEntry(bare, other), { same: false, comparable: false })
  const throwing = { name: 'falla', isSameEntry: async () => Promise.reject(new Error('NotAllowedError')) } as unknown as HandleLike
  assert.deepEqual(await sameEntry(throwing, other), { same: false, comparable: false })
  // One side can compare
  const knows = { name: 'sabe', isSameEntry: async (candidate: HandleLike) => candidate === other } as HandleLike
  assert.deepEqual(await sameEntry(bare, knows), { same: false, comparable: true })
  assert.deepEqual(await sameEntry(other, knows), { same: true, comparable: true })

  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: [recordFor(bare)], selected: other })
  assert.equal(decision.kind, 'duplicate-instance')
  assert.equal(decision.kind === 'duplicate-instance' && decision.comparable, false)
})

test('E05 · los vínculos de otro proyecto no cuentan, y un manifiesto de otro proyecto o ilegible bloquea con su motivo y no se puede adoptar', async () => {
  const store = createMemoryBindingStore()
  const chosen = folder('x') as unknown as HandleLike
  const registeredOther = [recordFor(folder('de-otro') as unknown as HandleLike, INSTANCE, { projectId: OTHER })]
  const fresh = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: registeredOther, selected: chosen })
  assert.equal(fresh.kind, 'unknown-instance')

  const blocked: [string, ManifestKind, string][] = [
    ['otro proyecto', kindOf(v2({ projectId: OTHER })), 'foreign-project'],
    ['formato 1', { kind: 'v1', createdAt: null }, 'needs-migration'],
    ['vacío', { kind: 'empty' }, 'manifest-empty'],
    ['ausente', { kind: 'absent' }, 'unmanaged'],
    ['ajeno', { kind: 'foreign' }, 'foreign'],
    ['futuro', { kind: 'future-format', format: 3 }, 'read-only'],
    ['inválido', { kind: 'invalid' }, 'read-only'],
  ]
  for (const [name, manifest, state] of blocked) {
    const decision = await decideBinding({ projectId: PROJECT, manifest, registered: [], selected: chosen })
    assert.equal(decision.kind === 'blocked' && decision.check.state, state, name)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true, selected: chosen }), { ok: false, code: 'not-adoptable' }, name)
  }
  assert.deepEqual(await store.listByProject(PROJECT), { ok: true, value: [] })
})

// ---- E13 · how the IFC relates to a folder ---------------------------------------------------------------------------------------------

async function folderWith(contents: string[], identity?: { instanceId: string; clientId: string }) {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  const store = createVersionStore(adapter, { blobs, locks, appVersion: 'test', identity })
  const results = []
  for (const content of contents) {
    const result = await store.save({ projectId: PROJECT, bytes: bytes(content) })
    assert.ok(result.ok)
    results.push(result)
  }
  return { fs, store, results }
}

async function report(fs: SimFs, mode: 'chain' | 'head' = 'chain') {
  const result = await recover(readOnly(fs.adapter()), { mode })
  assert.ok(result.ok)
  return result.report
}

test('E13 · el IFC abierto frente a la carpeta: es la última, es una anterior, no consta, o es demasiado grande', async () => {
  const { fs } = await folderWith(['IFC uno', 'IFC dos', 'IFC tres'])
  const chain = await report(fs)
  assert.deepEqual(await relateIfc(bytes('IFC tres'), chain), { relation: 'is-head', generation: 3 })
  assert.deepEqual(await relateIfc(bytes('IFC dos'), chain), { relation: 'older-version', generation: 2, headGeneration: 3 })
  assert.deepEqual(await relateIfc(bytes('IFC uno'), chain), { relation: 'older-version', generation: 1, headGeneration: 3 })
  assert.deepEqual(await relateIfc(bytes('IFC de otra copia'), chain), { relation: 'not-in-folder' })
  assert.deepEqual(await relateIfc(bytes('IFC tres'), chain, 4), { relation: 'too-large', size: 8, limit: 4 })
})

test('E13 · el mismo contenido guardado dos veces cuenta como la versión más reciente con ese contenido', async () => {
  const { fs } = await folderWith(['A', 'B', 'A'])
  const chain = await report(fs)
  assert.deepEqual(await relateIfc(bytes('A'), chain), { relation: 'is-head', generation: 3 })
  assert.deepEqual(await relateIfc(bytes('B'), chain), { relation: 'older-version', generation: 2, headGeneration: 3 })
})

test('E13 · sin cadena verificada no hay evidencia suficiente: modo head o cadena rota dan «in-folder-unverified», nunca «is-head»', async () => {
  const { fs } = await folderWith(['IFC uno', 'IFC dos'])
  const head = await report(fs, 'head')
  assert.deepEqual(await relateIfc(bytes('IFC dos'), head), { relation: 'in-folder-unverified', generation: 2 })
  // A broken chain: the blob of generation 1 is corrupt, so generation 2 does not verify down to the origin
  const blob = Object.keys(fs.state()).find(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === 'IFC uno') as string
  fs.corrupt(blob, { flip: 0 })
  assert.deepEqual(await relateIfc(bytes('IFC dos'), await report(fs)), { relation: 'in-folder-unverified', generation: 2 })
})

test('E13 · una carpeta vacía: el IFC no consta; y la función solo lee lo que se le da (no toca ninguna carpeta)', async () => {
  const fs = new SimFs()
  const empty = await report(fs)
  const mark = fs.trace.length
  assert.deepEqual(await relateIfc(bytes('x'), empty), { relation: 'not-in-folder' })
  assert.equal(fs.trace.length, mark, 'no call to any folder')
})

// ---- E17 · reserved names -------------------------------------------------------------------------------------------------------------

test('E17 · el guardado genérico no puede escribir los nombres reservados, en ninguna combinación de mayúsculas, con ninguna política', async () => {
  assert.deepEqual([...RESERVED_NAMES].sort(), ['blobs', 'commits', 'head.a.json', 'head.b.json', 'lost+found', 'recovery', 'unifc.json', 'unifc.json.v1'])
  const names = ['unifc.json', 'UNIFC.JSON', 'Unifc.Json', 'unifc.json.v1', 'UNIFC.JSON.V1', 'HEAD.a.json', 'head.A.JSON', 'HEAD.B.json', 'blobs', 'BLOBS', 'commits', 'Commits', 'recovery', 'RECOVERY', 'lost+found', 'Lost+Found']
  for (const name of names) {
    for (const policy of ['create-only', 'replace'] as const) {
      const project = new FakeDir('unifc')
      let asked = false
      const result = await saveInProjectFolder(asDir(project), name, bytes('IFC'), policy, () => ((asked = true), true))
      assert.deepEqual(result, { ok: false, code: 'protected' }, `${name} ${policy}`)
      assert.equal(asked, false, 'the confirmation is not even asked')
      assert.equal(project.children.size, 0, `${name}: nothing was created`)
    }
  }
})

test('E17 · lo que existe con un nombre reservado no se toca, y un archivo IFC normal sigue guardándose', async () => {
  const project = new FakeDir('unifc')
  project.put('HEAD.a.json', 'contenido del hueco')
  project.put('unifc.json.v1', 'copia')
  for (const name of ['HEAD.a.json', 'head.a.json', 'unifc.json.v1']) assert.deepEqual(await saveInProjectFolder(asDir(project), name, bytes('IFC'), 'replace', () => true), { ok: false, code: 'protected' })
  assert.equal(project.text('HEAD.a.json'), 'contenido del hueco')
  assert.equal(project.text('unifc.json.v1'), 'copia')
  // Names that merely resemble them are ordinary
  for (const name of ['proyecto.ifc', 'HEAD.ifc', 'blobs.ifc', 'recovery-notes.ifc', 'unifc.json.bak']) assert.deepEqual(await saveInProjectFolder(asDir(project), name, bytes('IFC'), 'create-only'), { ok: true, replaced: false }, name)
})

// ---- E18 · identity in commits ---------------------------------------------------------------------------------------------------------

test('E18 · los commits nuevos llevan instanceId y clientId; los anteriores (sin identidad) siguen siendo válidos y la cadena mezclada verifica', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  const old = createVersionStore(adapter, { blobs, locks, appVersion: 'antes' })
  assert.ok((await old.save({ projectId: PROJECT, bytes: bytes('v1 sin identidad') })).ok)
  assert.ok((await old.save({ projectId: PROJECT, bytes: bytes('v2 sin identidad') })).ok)
  const identified = createVersionStore(adapter, { blobs, locks, appVersion: 'ahora', identity: { instanceId: INSTANCE, clientId: INSTANCE_2 } })
  assert.ok((await identified.save({ projectId: PROJECT, bytes: bytes('v3 con identidad') })).ok)
  // another browser, same folder, another writer
  const other = createVersionStore(adapter, { blobs, locks, appVersion: 'otro', identity: { instanceId: INSTANCE, clientId: 'f'.repeat(32) } })
  assert.ok((await other.save({ projectId: PROJECT, bytes: bytes('v4 de otro navegador') })).ok)

  const chain = await report(fs)
  assert.equal(chain.complete, true)
  assert.deepEqual(chain.repairBlockers, [])
  assert.deepEqual(chain.recoverable.map(version => version.generation), [1, 2, 3, 4], 'the whole mixed chain verifies')
  assert.deepEqual(chain.versions.map(version => [version.instanceId, version.clientId]), [
    [null, null],
    [null, null],
    [INSTANCE, INSTANCE_2],
    [INSTANCE, 'f'.repeat(32)],
  ])
  assert.deepEqual(chain.commits.map(commit => commit.clientId), [null, null, INSTANCE_2, 'f'.repeat(32)])
  assert.equal(chain.head.state, 'official')
  assert.equal(chain.candidate?.isOfficial, true)
})

test('E18 · una identidad inválida se rechaza al crear el almacén, y «omitida» es null como antes', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  for (const identity of [{ instanceId: 'abc' }, { clientId: 'A'.repeat(32) }, { instanceId: 7 as unknown as string }]) assert.throws(() => createVersionStore(adapter, { blobs, locks, identity }), /invalid identity/)
  const plain = createVersionStore(adapter, { blobs, locks, identity: {} })
  assert.ok((await plain.save({ projectId: PROJECT, bytes: bytes('x') })).ok)
  const chain = await report(fs)
  assert.deepEqual(chain.versions.map(version => [version.instanceId, version.clientId]), [[null, null]])
})

test('E18 · con identidad, un commit pendiente de OTRO navegador no se confunde con el propio: el guardado del propio se bloquea y recover los atribuye', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  const mine = createVersionStore(adapter, { blobs, locks, identity: { instanceId: INSTANCE, clientId: INSTANCE_2 } })
  const theirs = createVersionStore(adapter, { blobs, locks, identity: { instanceId: INSTANCE, clientId: 'f'.repeat(32) } })
  assert.ok((await mine.save({ projectId: PROJECT, bytes: bytes('uno') })).ok)
  // The other browser is cut before publishing its commit
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.b.json', boundary: 'open', action: 'crash' })
  await assert.rejects(theirs.save({ projectId: PROJECT, bytes: bytes('dos') }))
  fs.restart()
  fs.rules.length = 0

  const chain = await report(fs)
  assert.equal(chain.head.pending.length, 1)
  const pending = chain.versions.find(version => version.commitId === chain.head.pending[0].id)
  assert.equal(pending?.clientId, 'f'.repeat(32), 'the pending commit is attributed to the browser that wrote it')
  // The same content from MY browser is another commit (another clientId): refused, not mixed with theirs
  const refused = await mine.save({ projectId: PROJECT, bytes: bytes('dos') })
  assert.equal(refused.ok, false)
  assert.equal(!refused.ok && refused.code, 'pending-commit')
  // The browser that wrote it can finish it
  const finished = await createVersionStore(adapter, { blobs, locks, identity: { instanceId: INSTANCE, clientId: 'f'.repeat(32) } }).save({ projectId: PROJECT, bytes: bytes('dos') })
  assert.ok(finished.ok && finished.generation === 2)
})
