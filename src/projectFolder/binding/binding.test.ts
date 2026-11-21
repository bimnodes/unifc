import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeDir, asDir, bytes } from '../folderFakeFs.ts'
import { MANIFEST_FILE, PROJECT_FOLDER, RESERVED_NAMES, prepareProjectFolder, saveInProjectFolder } from '../folderAccess.ts'
import { canonicalBytes } from '../storage/canonicalJson.ts'
import { commitDirectory, encodeCommit } from '../storage/commitFormat.ts'
import { createBlobStore } from '../storage/blobStore.ts'
import { sharedMemoryLocks } from '../storage/locks.ts'
import { readOnly } from '../storage/readOnly.ts'
import { recover } from '../storage/recover.ts'
import { SimFs } from '../storage/simFs.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { adoptBinding, decideBinding, sameEntry } from './bindingPolicy.ts'
import { BINDING_CONFORMANCE, runBindingConformance, type BindingConformanceContext } from './bindingConformance.ts'
import { createIndexedDbBindingStore, createMemoryBindingStore, createResilientBindingStore, type BindingRecord, type BindingStore, type HandleLike } from './bindingStore.ts'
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

  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'not-confirmed' })
  assert.deepEqual(await store.listByProject(PROJECT), { ok: true, value: [] })
  const adopted = await adoptBinding(store, decision, { confirmed: true, now: () => CREATED })
  assert.ok(adopted.ok)
  const listed = await store.listByProject(PROJECT)
  assert.ok(listed.ok && listed.value.length === 1 && listed.value[0].active && listed.value[0].instanceId === INSTANCE && listed.value[0].lastSeen === null)
})

test('E05 · otra instancia del mismo proyecto ya activa: «replaces-active»; adoptar SUSTITUYE el vínculo activo y no fusiona nada (la anterior se conserva inactiva)', async () => {
  const store = createMemoryBindingStore()
  const first = folder('primera') as unknown as HandleLike
  await store.put(recordFor(first, INSTANCE_2, { lastSeen: { generation: 4, commitId: 'e'.repeat(64), clientId: null } }))
  const chosen = folder('segunda') as unknown as HandleLike
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: ((await store.listByProject(PROJECT)) as { ok: true; value: BindingRecord[] }).value, selected: chosen })
  assert.equal(decision.kind, 'replaces-active')
  assert.equal(decision.kind === 'replaces-active' && decision.active.instanceId, INSTANCE_2)

  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'not-confirmed' })
  assert.ok((await adoptBinding(store, decision, { confirmed: true })).ok)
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
  await store.put(recordFor(chosen, INSTANCE, { lastSeen: seen }))
  const registered = await listed(store)
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered, selected: chosen })
  assert.equal(decision.kind, 'already-bound')
  const adopted = await adoptBinding(store, decision, { confirmed: false })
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
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'not-confirmed' })
  const still = await store.get(PROJECT, INSTANCE)
  assert.ok(still.ok && still.value?.handle === (original as unknown as HandleLike))

  // Adopted explicitly: the registered handle for that pair is replaced, nothing is written in either folder, no identifier changes
  const adopted = await adoptBinding(store, decision, { confirmed: true })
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

// ---- I-2c · `isSameEntry` that never answers: «identity not verifiable» is not «the same» and not «another folder» ------------------------------------

const hangs = () => new Promise<boolean>(() => {})
const MS = 20

test('I-2c · una comparación que no responde en el plazo termina como «identidad no comprobable»: ni la misma carpeta ni «otra distinta»; la respuesta tardía no cambia nada', async () => {
  const other = { name: 'otra' } as HandleLike
  let answer!: (value: boolean) => void
  let calls = 0
  const slow = { name: 'lenta', isSameEntry: () => (calls++, new Promise<boolean>(resolve => (answer = resolve))) } as unknown as HandleLike
  const result = await sameEntry(slow, other, MS)
  assert.deepEqual(result, { same: false, comparable: false })
  assert.equal(calls, 1, 'the other direction is not tried: it would wait as long again')
  // the browser answers «true» much later: the result was already given and nothing else moves
  answer(true)
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.deepEqual(result, { same: false, comparable: false })
  // a late REJECTION is handled too (no unhandled rejection that would fail the process)
  let fail!: (error: Error) => void
  const late = { name: 'tarde', isSameEntry: () => new Promise<boolean>((_, reject) => (fail = reject)) } as unknown as HandleLike
  assert.deepEqual(await sameEntry(late, other, MS), { same: false, comparable: false })
  fail(new Error('NotAllowedError'))
  await new Promise(resolve => setTimeout(resolve, 5))
  // a comparison that answers normally is unchanged
  const quick = { name: 'rápida', isSameEntry: async (candidate: HandleLike) => candidate === other } as HandleLike
  assert.deepEqual(await sameEntry(quick, other, MS), { same: true, comparable: true })
  assert.deepEqual(await sameEntry(quick, { name: 'x' } as HandleLike, MS), { same: false, comparable: true })
})

test('I-2c · con la comparación sin respuesta, mismo proyecto, instancia, nombre y manifiesto NO bastan: es «duplicate-instance» no comprobable; adoptar exige confirmar, no hereda la línea base y sustituye el registro', async () => {
  const store = createMemoryBindingStore()
  const registered = { name: 'carpeta-A', isSameEntry: hangs } as unknown as HandleLike
  const selected = { name: 'carpeta-A' } as HandleLike
  const seen = { generation: 3, commitId: 'c'.repeat(64), clientId: 'a'.repeat(32) }
  assert.ok((await store.put(recordFor(registered, INSTANCE, { lastSeen: seen, folderName: 'carpeta-A' }))).ok)
  const before = JSON.stringify(((await store.listByProject(PROJECT)) as { ok: true; value: BindingRecord[] }).value.map(item => ({ ...item, handle: item.handle.name })))
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected, compareTimeoutMs: MS })
  assert.equal(decision.kind, 'duplicate-instance')
  assert.equal(decision.kind === 'duplicate-instance' && decision.comparable, false, 'not comparable, not «different»')
  // nothing changed by deciding, and nothing is adopted without the person
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false, compareTimeoutMs: MS }), { ok: false, code: 'not-confirmed' })
  assert.equal(JSON.stringify((await listed(store)).map(item => ({ ...item, handle: item.handle.name }))), before)
  // confirmed: the comparison is bounded again at adoption, gives the same answer, and the registry is updated with NOTHING inherited
  const adopted = await adoptBinding(store, decision, { confirmed: true, now: () => '2030-01-01T00:00:00.000Z', compareTimeoutMs: MS })
  assert.ok(adopted.ok && adopted.written)
  const after = await store.get(PROJECT, INSTANCE)
  assert.ok(after.ok && after.value)
  assert.equal(after.value.handle, selected, 'the chosen folder is the binding now')
  assert.equal(after.value.lastSeen, null, 'what was seen in the folder that could not be compared is NOT inherited')
  assert.equal(after.value.boundAt, '2030-01-01T00:00:00.000Z')
})

test('I-2c · si la comparación respondía al decidir y no al adoptar (o al revés), o una respuesta tardía dice «misma», la decisión es obsoleta: nunca se aplica como «misma carpeta»', async () => {
  const selected = { name: 'carpeta-A' } as HandleLike
  const cases: [string, (calls: number) => Promise<boolean>][] = [
    ['sin respuesta al decidir, «misma» al adoptar', calls => (calls === 1 ? hangs() : Promise.resolve(true))],
    ['sin respuesta al decidir, «distinta» al adoptar', calls => (calls === 1 ? hangs() : Promise.resolve(false))],
    ['«distinta» al decidir, sin respuesta al adoptar', calls => (calls === 1 ? Promise.resolve(false) : hangs())],
  ]
  for (const [name, behave] of cases) {
    const store = createMemoryBindingStore()
    let calls = 0
    const registered = { name: 'carpeta-A', isSameEntry: () => behave(++calls) } as unknown as HandleLike
    assert.ok((await store.put(recordFor(registered, INSTANCE, { folderName: 'carpeta-A' }))).ok)
    const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected, compareTimeoutMs: MS })
    const before = JSON.stringify((await listed(store)).map(item => item.boundAt))
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true, compareTimeoutMs: MS }), { ok: false, code: 'stale-decision' }, name)
    assert.equal(JSON.stringify((await listed(store)).map(item => item.boundAt)), before, `${name}: the registry was not touched`)
  }
})

test('I-2c · la comparación que responde con normalidad no cambia: la misma carpeta activa es «already-bound» sin escribir', async () => {
  const store = createMemoryBindingStore()
  const chosen = { name: 'carpeta-A' } as HandleLike
  const registered = { name: 'carpeta-A', isSameEntry: async (candidate: HandleLike) => candidate === chosen } as HandleLike
  assert.ok((await store.put(recordFor(registered, INSTANCE, { folderName: 'carpeta-A' }))).ok)
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: chosen, compareTimeoutMs: MS })
  assert.equal(decision.kind, 'already-bound')
  const adopted = await adoptBinding(store, decision, { confirmed: false, compareTimeoutMs: MS })
  assert.ok(adopted.ok && adopted.written === false)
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
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'not-adoptable' }, name)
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

// ---- Audit of PR #88: activation, decisions tied to what was evaluated, relation to HEAD, clean-up ---------------------------------------

async function listed(store: BindingStore, projectId = PROJECT): Promise<BindingRecord[]> {
  const result = await store.listByProject(projectId)
  assert.ok(result.ok)
  return result.value
}
const byInstance = (records: BindingRecord[], instanceId: string) => records.find(record => record.instanceId === instanceId)
const SEEN_A = { generation: 4, commitId: 'a'.repeat(64), clientId: INSTANCE_2 }

test('E05 · A registrada e INACTIVA y B activa, y se elige A (la misma carpeta física): «reactivates»; sin confirmación B sigue activa y el registro queda intacto', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  const folderB = folder('B') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
  await store.put(recordFor(folderB, INSTANCE_2, { lastSeen: { generation: 9, commitId: 'b'.repeat(64), clientId: null } }))
  const before = await listed(store)

  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: before, selected: folderA })
  assert.equal(decision.kind, 'reactivates', 'choosing the folder that is not the active one is a change of folder')
  assert.equal(decision.kind === 'reactivates' && decision.active?.instanceId, INSTANCE_2)

  // Not confirmed: nothing changes, B is still the active one
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'not-confirmed' })
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: undefined as unknown as boolean }), { ok: false, code: 'not-confirmed' })
  assert.deepEqual(await listed(store), before)
  assert.deepEqual((await listed(store)).filter(record => record.active).map(record => record.instanceId), [INSTANCE_2])

  // Confirmed: A becomes the active one, it is the same physical folder, so what was seen of it and when it was bound are kept; B is kept, inactive
  const adopted = await adoptBinding(store, decision, { confirmed: true, now: () => '2030-01-01T00:00:00.000Z' })
  assert.ok(adopted.ok && adopted.written)
  const after = await listed(store)
  assert.equal(after.length, 2)
  assert.deepEqual(after.filter(record => record.active).map(record => record.instanceId), [INSTANCE])
  assert.deepEqual(byInstance(after, INSTANCE)?.lastSeen, SEEN_A, 'lastSeen of the same folder is kept')
  assert.equal(byInstance(after, INSTANCE)?.boundAt, CREATED, 'and so is when it was bound')
  assert.equal(byInstance(after, INSTANCE_2)?.active, false)
  assert.equal(byInstance(after, INSTANCE_2)?.lastSeen?.generation, 9, 'B is untouched but for no longer being active')
})

test('E05 · A inactiva y NINGUNA activa: reactivar también pide confirmación', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: folderA })
  assert.equal(decision.kind, 'reactivates')
  assert.equal(decision.kind === 'reactivates' && decision.active, null)
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'not-confirmed' })
  assert.equal((await listed(store))[0].active, false)
  assert.ok((await adoptBinding(store, decision, { confirmed: true })).ok)
  assert.deepEqual((await listed(store))[0].lastSeen, SEEN_A)
})

test('E05 · A registrada e inactiva, B activa, y se elige OTRA carpeta física con la identidad de A (una copia): «duplicate-instance»; sin confirmar nada cambia; al adoptar NO se conserva lastSeen', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  const folderB = folder('B') as unknown as HandleLike
  const copyOfA = folder('copia-de-A') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
  await store.put(recordFor(folderB, INSTANCE_2))
  const before = await listed(store)

  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: before, selected: copyOfA })
  assert.equal(decision.kind, 'duplicate-instance')
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'not-confirmed' })
  assert.deepEqual(await listed(store), before, 'the registry is intact and B is still active')

  const adopted = await adoptBinding(store, decision, { confirmed: true, now: () => '2030-01-01T00:00:00.000Z' })
  assert.ok(adopted.ok)
  const after = await listed(store)
  assert.equal(after.length, 2, 'the pair is one record')
  const record = byInstance(after, INSTANCE)
  assert.equal(record?.handle, copyOfA)
  assert.equal(record?.lastSeen, null, 'nothing is known of a copy this browser has not seen')
  assert.equal(record?.boundAt, '2030-01-01T00:00:00.000Z')
  assert.equal(record?.active, true)
  assert.equal(byInstance(after, INSTANCE_2)?.active, false)
})

test('E05 · la decisión está LIGADA a la carpeta evaluada: adoptBinding no puede registrar otra distinta', async () => {
  const store = createMemoryBindingStore()
  const evaluated = folder('evaluada') as unknown as HandleLike
  const other = folder('otra') as unknown as HandleLike
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: [], selected: evaluated })

  // There is no option to name another folder; one passed anyway (by a caller that ignores the types) is not read
  const adopted = await adoptBinding(store, decision, { confirmed: true, selected: other } as never)
  assert.ok(adopted.ok)
  assert.equal(adopted.ok && adopted.record.handle, evaluated)
  assert.equal(adopted.ok && adopted.record.folderName, 'evaluada')
  assert.equal((await listed(store))[0].handle, evaluated)
  // @ts-expect-error `selected` is not an option any more: the folder is the one the decision was made for
  void adoptBinding(createMemoryBindingStore(), decision, { confirmed: true, selected: other })
})

test('E05 · una decisión copiada, editada o inventada a mano no se acepta («stale-decision»), ni siquiera con otra carpeta dentro', async () => {
  const store = createMemoryBindingStore()
  const evaluated = folder('evaluada') as unknown as HandleLike
  const other = folder('otra') as unknown as HandleLike
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: [], selected: evaluated })
  if (decision.kind === 'blocked') throw new Error('unexpected')

  // The decision itself is frozen
  assert.throws(() => {
    ;(decision as { kind: string }).kind = 'already-bound'
  }, TypeError)
  assert.throws(() => {
    ;(decision.input as { selected: HandleLike }).selected = other
  }, TypeError)

  const forged = [
    { ...decision, input: { ...decision.input, selected: other } },
    { ...decision },
    { kind: 'unknown-instance', manifest: decision.manifest, adoptable: true, input: { projectId: PROJECT, manifest: kindOf(v2()), selected: other } },
    null,
    'unknown-instance',
  ]
  for (const item of forged) assert.deepEqual(await adoptBinding(store, item as never, { confirmed: true }), { ok: false, code: 'stale-decision' })
  assert.deepEqual(await listed(store), [], 'nothing was registered')
})

test('E05 · una decisión OBSOLETA no se aplica ni sustituye un vínculo en silencio: otra se hizo activa, se borró o cambió entre decidir y adoptar', async () => {
  const folderA = folder('A') as unknown as HandleLike
  const folderB = folder('B') as unknown as HandleLike
  const folderC = folder('C') as unknown as HandleLike
  const decide = async (store: BindingStore, selected: HandleLike) => decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected })

  // unknown-instance, then another instance becomes the active binding
  {
    const store = createMemoryBindingStore()
    const decision = await decide(store, folderA)
    assert.equal(decision.kind, 'unknown-instance')
    await store.put(recordFor(folderB, INSTANCE_2))
    const before = await listed(store)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' })
    assert.deepEqual(await listed(store), before, 'B is still the active one, untouched')
  }
  // replaces-active, then the active one is replaced by a third
  {
    const store = createMemoryBindingStore()
    await store.put(recordFor(folderB, INSTANCE_2))
    const decision = await decide(store, folderA)
    assert.equal(decision.kind, 'replaces-active')
    await store.put(recordFor(folderC, 'c'.repeat(32)))
    const before = await listed(store)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' })
    assert.deepEqual(await listed(store), before)
  }
  // replaces-active, then the active one is removed
  {
    const store = createMemoryBindingStore()
    await store.put(recordFor(folderB, INSTANCE_2))
    const decision = await decide(store, folderA)
    await store.remove(PROJECT, INSTANCE_2)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' })
    assert.deepEqual(await listed(store), [])
  }
  // reactivates, then the active one changes
  {
    const store = createMemoryBindingStore()
    await store.put(recordFor(folderA, INSTANCE, { active: false }))
    await store.put(recordFor(folderB, INSTANCE_2))
    const decision = await decide(store, folderA)
    assert.equal(decision.kind, 'reactivates')
    await store.remove(PROJECT, INSTANCE_2)
    const before = await listed(store)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' })
    assert.deepEqual(await listed(store), before)
  }
  // duplicate-instance, then somebody adopted another copy of the same pair
  {
    const store = createMemoryBindingStore()
    await store.put(recordFor(folderA, INSTANCE))
    const decision = await decide(store, folderB)
    assert.equal(decision.kind, 'duplicate-instance')
    await store.put(recordFor(folderC, INSTANCE, { boundAt: '2031-01-01T00:00:00.000Z' }))
    const before = await listed(store)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' })
    assert.deepEqual(await listed(store), before)
  }
  // already-bound, then the record is gone
  {
    const store = createMemoryBindingStore()
    await store.put(recordFor(folderA, INSTANCE))
    const decision = await decide(store, folderA)
    assert.equal(decision.kind, 'already-bound')
    await store.remove(PROJECT, INSTANCE)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'stale-decision' })
    assert.deepEqual(await listed(store), [])
  }
})

test('E05 · una decisión vigente se aplica; «already-bound» no escribe nada; un almacén que falla devuelve su error y no se aplica a medias', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { lastSeen: SEEN_A }))
  const before = await listed(store)
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: before, selected: folderA })
  assert.equal(decision.kind, 'already-bound')
  const adopted = await adoptBinding(store, decision, { confirmed: false })
  assert.ok(adopted.ok && adopted.written === false)
  assert.deepEqual(await listed(store), before)

  // A store that cannot be read or written
  const failing: BindingStore = { ...store, listByProject: async () => ({ ok: false, code: 'unavailable' as const }) }
  assert.deepEqual(await adoptBinding(failing, decision, { confirmed: true }), { ok: false, code: 'unavailable' })
  const fresh = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: [], selected: folder('Z') as unknown as HandleLike })
  const cannotWrite: BindingStore = { ...createMemoryBindingStore(), put: async () => ({ ok: false, code: 'failed' as const }) }
  assert.deepEqual(await adoptBinding(cannotWrite, fresh, { confirmed: true }), { ok: false, code: 'failed' })
})

test('E05 · decidir y adoptar no escriben nada en ninguna carpeta', async () => {
  const folders = [folder('A'), folder('B'), folder('C')]
  for (const one of folders) one.put(MANIFEST_FILE, text(v2()))
  const store = createMemoryBindingStore()
  await store.put(recordFor(folders[0] as unknown as HandleLike, INSTANCE, { active: false }))
  await store.put(recordFor(folders[1] as unknown as HandleLike, INSTANCE_2))
  for (const chosen of folders) {
    const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(bytes(chosen.text(MANIFEST_FILE))), registered: await listed(store), selected: chosen as unknown as HandleLike })
    await adoptBinding(store, decision, { confirmed: true })
  }
  for (const one of folders) {
    assert.deepEqual([...one.children.keys()], [MANIFEST_FILE])
    assert.equal(one.text(MANIFEST_FILE), text(v2()))
    assert.equal(one.aborted.length, 0)
  }
})

// ---- E13 · the relation to HEAD is conservative ----------------------------------------------------------------------------------------

async function interrupted(): Promise<{ fs: SimFs; commitId: string }> {
  // HEAD generation 2, and a third save cut just before it published
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  const store = createVersionStore(adapter, { blobs, locks, appVersion: 'test', identity: { instanceId: INSTANCE, clientId: INSTANCE_2 } })
  assert.ok((await store.save({ projectId: PROJECT, bytes: bytes('IFC uno') })).ok)
  assert.ok((await store.save({ projectId: PROJECT, bytes: bytes('IFC dos') })).ok)
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.a.json', boundary: 'open', action: 'crash' })
  await assert.rejects(store.save({ projectId: PROJECT, bytes: bytes('IFC tres, sin publicar') }))
  fs.restart()
  fs.rules.length = 0
  return { fs, commitId: '' }
}

test('E13 · HEAD en la generación 2 y un commit PENDIENTE de la 3: el pendiente no es HEAD ni historial oficial', async () => {
  const { fs } = await interrupted()
  const chain = await report(fs)
  assert.deepEqual([chain.head.state, chain.head.generation, chain.head.pending.map(item => item.generation)], ['official', 2, [3]])
  assert.deepEqual(await relateIfc(bytes('IFC dos'), chain), { relation: 'is-head', generation: 2 })
  assert.deepEqual(await relateIfc(bytes('IFC uno'), chain), { relation: 'older-version', generation: 1, headGeneration: 2 })
  // The unpublished commit is verified and has the higher generation: it is still not HEAD
  assert.deepEqual(await relateIfc(bytes('IFC tres, sin publicar'), chain), { relation: 'unpublished-commit', generation: 3, reason: 'pending' })
  assert.deepEqual(await relateIfc(bytes('IFC tres, sin publicar'), chain, 5), { relation: 'too-large', size: 22, limit: 5 })
})

test('E13 · primer guardado interrumpido, sin HEAD oficial: el commit escrito no es HEAD ni historial oficial', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test' })
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.a.json', boundary: 'open', action: 'crash' })
  await assert.rejects(store.save({ projectId: PROJECT, bytes: bytes('IFC primero') }))
  fs.restart()
  fs.rules.length = 0
  const chain = await report(fs)
  assert.deepEqual([chain.head.state, chain.head.reason], ['unknown', 'no-valid-head'])
  assert.equal(chain.versions[0].chain, 'intact')
  assert.deepEqual(await relateIfc(bytes('IFC primero'), chain), { relation: 'unpublished-commit', generation: 1, reason: 'no-official-head' })
  assert.deepEqual(await relateIfc(bytes('otro'), chain), { relation: 'not-in-folder' })
})

test('E13 · con un diagnóstico incompleto o sin la cadena verificada no se afirma nada: ni HEAD, ni historial, ni pendiente', async () => {
  const { fs } = await interrupted()
  // Incomplete: the blobs cannot be read
  fs.rules.push({ op: 'read', path: /^blobs\//, action: 'io', repeat: true })
  const incomplete = await report(fs)
  assert.equal(incomplete.complete, false)
  for (const content of ['IFC dos', 'IFC uno', 'IFC tres, sin publicar']) assert.equal((await relateIfc(bytes(content), incomplete)).relation, 'in-folder-unverified', content)
  fs.rules.length = 0
  // 'head' mode: the chain is not verified
  const head = await report(fs, 'head')
  for (const content of ['IFC dos', 'IFC uno', 'IFC tres, sin publicar']) assert.equal((await relateIfc(bytes(content), head)).relation, 'in-folder-unverified', content)
})

test('E13 · un commit válido de otra rama (un segundo génesis) no es HEAD ni historial oficial: «outside-official-history»', async () => {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks })
  const store = createVersionStore(adapter, { blobs, locks, appVersion: 'test' })
  assert.ok((await store.save({ projectId: PROJECT, bytes: bytes('IFC uno') })).ok)
  assert.ok((await store.save({ projectId: PROJECT, bytes: bytes('IFC dos') })).ok)
  const branch = await blobs.put(bytes('IFC de otra rama'))
  assert.ok(branch.ok)
  const genesis = await encodeCommit({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: branch.ref, appVersion: 'rama', instanceId: null, clientId: null })
  assert.ok((await adapter.createIfAbsent(`${commitDirectory(1, genesis.id)}/${'1'.repeat(32)}.json`, genesis.bytes)).ok)
  const chain = await report(fs)
  assert.equal(chain.head.state, 'official', 'a fork below HEAD is not HEAD\'s concern')
  assert.ok(chain.forks.length > 0)
  assert.deepEqual(await relateIfc(bytes('IFC de otra rama'), chain), { relation: 'outside-official-history', generation: 1 })
  assert.deepEqual(await relateIfc(bytes('IFC dos'), chain), { relation: 'is-head', generation: 2 })
})

// ---- The connection is closed before the database is deleted (what the browser conformance relies on) -------------------------------------

test('E04 · close() cierra la conexión, nunca falla (ni sin haberse abierto, ni dos veces) y el almacén sigue siendo usable', async () => {
  const factory = createFakeIndexedDb()
  const never = createIndexedDbBindingStore({ factory })
  await never.close?.()
  const store = createIndexedDbBindingStore({ factory })
  assert.ok((await store.getClientId()).ok)
  await store.close?.()
  await store.close?.()
  assert.ok((await store.getClientId()).ok, 'it opens again when used')
  const resilient = createResilientBindingStore({ factory })
  assert.ok((await resilient.getClientId()).ok)
  await resilient.close()
  await createResilientBindingStore({ factory: null }).close()
  await createIndexedDbBindingStore({ factory: createFakeIndexedDb({ failOpen: true }) }).close?.()
})

// ---- Second audit of PR #88: nested mutation and lastSeen --------------------------------------------------------------------------------

test('E05 · mutar DESPUÉS de decidir los objetos del llamador (manifiesto, proyecto, identidad, registros) no cambia lo que se adopta: se registra lo que se evaluó', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  const manifest = classifyManifest(v2())
  assert.equal(manifest.kind, 'v2')
  const registered: BindingRecord[] = []
  const decision = await decideBinding({ projectId: PROJECT, manifest, registered, selected: folderA })
  assert.equal(decision.kind, 'unknown-instance')

  // The caller's own objects are neither frozen nor otherwise touched by deciding
  assert.equal(Object.isFrozen(manifest), false)
  assert.equal(manifest.kind === 'v2' && Object.isFrozen(manifest.manifest), false)

  // Then the caller changes them: the instance, the project, the whole classification
  if (manifest.kind !== 'v2') throw new Error('unexpected')
  manifest.manifest.instanceId = INSTANCE_2
  manifest.manifest.projectId = OTHER
  ;(manifest as { kind: string }).kind = 'foreign'
  registered.push(recordFor(folder('intruso') as unknown as HandleLike, 'c'.repeat(32)))

  const adopted = await adoptBinding(store, decision, { confirmed: true })
  assert.ok(adopted.ok && adopted.written)
  assert.equal(adopted.ok && adopted.record.instanceId, INSTANCE, 'the instance that was evaluated, not the one it was changed to')
  assert.equal(adopted.ok && adopted.record.projectId, PROJECT)
  assert.equal(adopted.ok && adopted.record.handle, folderA)
  assert.deepEqual((await listed(store)).map(record => [record.projectId, record.instanceId]), [[PROJECT, INSTANCE]])
  assert.deepEqual(await listed(store, OTHER), [], 'nothing was registered for the changed project')
  const changed = await store.get(PROJECT, INSTANCE_2)
  assert.ok(changed.ok && changed.value === null, 'nor for the changed instance')
})

test('E05 · mutar los registros del llamador tras decidir (activo, lastSeen, identidad) tampoco cambia la decisión ni lo que se conserva', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  const folderB = folder('B') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
  await store.put(recordFor(folderB, INSTANCE_2))
  const registered = await listed(store)
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered, selected: folderA })
  assert.equal(decision.kind, 'reactivates')
  // The caller's copies are changed afterwards
  for (const record of registered) {
    record.active = !record.active
    if (record.lastSeen) record.lastSeen.generation = 99
    record.instanceId = 'd'.repeat(32)
  }
  const adopted = await adoptBinding(store, decision, { confirmed: true })
  assert.ok(adopted.ok)
  assert.equal(adopted.ok && adopted.record.instanceId, INSTANCE)
  assert.deepEqual(adopted.ok && adopted.record.lastSeen, SEEN_A, 'what is kept is what the store holds, not what the caller edited')
})

test('E05 · la vista de la decisión es inmutable en todos sus niveles: manifiesto, identidad, registros y lastSeen; las carpetas no se congelan', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  const folderB = folder('B') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
  await store.put(recordFor(folderB, INSTANCE_2, { lastSeen: SEEN_A }))
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: folderA })
  if (decision.kind !== 'reactivates') throw new Error('unexpected')
  const attempts: [string, () => void][] = [
    ['manifest.instanceId', () => void ((decision.manifest as { instanceId: string }).instanceId = INSTANCE_2)],
    ['manifest.projectId', () => void ((decision.manifest as { projectId: string }).projectId = OTHER)],
    ['input.projectId', () => void ((decision.input as { projectId: string }).projectId = OTHER)],
    ['input.manifest', () => void ((decision.input.manifest as { kind: string }).kind = 'foreign')],
    ['input.manifest.manifest.instanceId', () => void ((decision.input.manifest as unknown as { manifest: { instanceId: string } }).manifest.instanceId = INSTANCE_2)],
    ['record.instanceId', () => void ((decision.record as { instanceId: string }).instanceId = INSTANCE_2)],
    ['record.lastSeen.generation', () => void ((decision.record.lastSeen as { generation: number }).generation = 99)],
    ['active.active', () => void ((decision.active as { active: boolean }).active = false)],
  ]
  for (const [name, attempt] of attempts) assert.throws(attempt, TypeError, name)
  assert.equal(Object.isFrozen(folderA), false)
  assert.equal(Object.isFrozen(folderB), false)
  assert.ok((await adoptBinding(store, decision, { confirmed: true })).ok)
})

test('E05 · lastSeen no retrocede al reactivar: si cambia en el almacén tras decidir (otra generación, el mismo número con otro commit o escritor, vuelve a nada), la decisión es obsoleta', async () => {
  const changes: [string, BindingRecord['lastSeen']][] = [
    ['generación 5', { generation: 5, commitId: 'b'.repeat(64), clientId: INSTANCE_2 }],
    ['la misma generación con otro commit', { generation: 4, commitId: 'c'.repeat(64), clientId: INSTANCE_2 }],
    ['la misma generación y commit con otro escritor', { generation: 4, commitId: SEEN_A.commitId, clientId: 'f'.repeat(32) }],
    ['el escritor deja de constar', { generation: 4, commitId: SEEN_A.commitId, clientId: null }],
    ['vuelve a nada', null],
  ]
  for (const [name, newer] of changes) {
    const store = createMemoryBindingStore()
    const folderA = folder('A') as unknown as HandleLike
    const folderB = folder('B') as unknown as HandleLike
    await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
    await store.put(recordFor(folderB, INSTANCE_2))
    const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: folderA })
    assert.equal(decision.kind, 'reactivates', name)

    // A verified operation updates what was seen in A (same record otherwise)
    await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: newer }))
    const before = await listed(store)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' }, name)
    assert.deepEqual(await listed(store), before, `${name}: nothing was written`)
    assert.deepEqual(byInstance(await listed(store), INSTANCE)?.lastSeen, newer, `${name}: what the store holds is not overwritten`)
    assert.equal(byInstance(await listed(store), INSTANCE_2)?.active, true, `${name}: B is still the active one`)
  }
})

test('E05 · lastSeen de A pasa de «nada» a algo, o cambia el del vínculo activo B, tras decidir: obsoleta', async () => {
  const folderA = folder('A') as unknown as HandleLike
  const folderB = folder('B') as unknown as HandleLike
  const edits: [string, (store: BindingStore) => Promise<unknown>][] = [
    ['A: de nada a algo', store => store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))],
    ['B: avanza', store => store.put(recordFor(folderB, INSTANCE_2, { lastSeen: { generation: 12, commitId: 'e'.repeat(64), clientId: null } }))],
  ]
  for (const [name, edit] of edits) {
    const store = createMemoryBindingStore()
    await store.put(recordFor(folderA, INSTANCE, { active: false }))
    await store.put(recordFor(folderB, INSTANCE_2))
    const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: folderA })
    await edit(store)
    const before = await listed(store)
    assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' }, name)
    assert.deepEqual(await listed(store), before, name)
  }
})

test('E05 · sin cambios, la reactivación conserva exactamente el lastSeen vigente', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { active: false, lastSeen: SEEN_A }))
  await store.put(recordFor(folder('B') as unknown as HandleLike, INSTANCE_2))
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: folderA })
  const adopted = await adoptBinding(store, decision, { confirmed: true })
  assert.ok(adopted.ok)
  assert.deepEqual(adopted.ok && adopted.record.lastSeen, SEEN_A)
  assert.deepEqual(byInstance(await listed(store), INSTANCE)?.lastSeen, SEEN_A)
})

test('E05 · already-bound devuelve el registro VIGENTE leído al revalidar (no la copia de la decisión), y si lastSeen cambió la decisión es obsoleta', async () => {
  const store = createMemoryBindingStore()
  const folderA = folder('A') as unknown as HandleLike
  await store.put(recordFor(folderA, INSTANCE, { lastSeen: SEEN_A }))
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: folderA })
  if (decision.kind !== 'already-bound') throw new Error('unexpected')

  const adopted = await adoptBinding(store, decision, { confirmed: false })
  assert.ok(adopted.ok && adopted.written === false)
  assert.notEqual(adopted.ok && adopted.record, decision.record, "a record read now, not the decision's own copy")
  assert.deepEqual(adopted.ok && adopted.record, (await listed(store))[0])

  // What was seen moves on: the decision shown to the person no longer says what is true
  const newer = { generation: 5, commitId: 'b'.repeat(64), clientId: INSTANCE_2 }
  await store.put(recordFor(folderA, INSTANCE, { lastSeen: newer }))
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: false }), { ok: false, code: 'stale-decision' })
  assert.deepEqual(byInstance(await listed(store), INSTANCE)?.lastSeen, newer)
})

test('E05 · una copia (duplicate-instance) sigue sin conservar lastSeen; si el del original cambia tras decidir, es obsoleta', async () => {
  const store = createMemoryBindingStore()
  const original = folder('original') as unknown as HandleLike
  const copy = folder('copia') as unknown as HandleLike
  await store.put(recordFor(original, INSTANCE, { lastSeen: SEEN_A }))
  const decision = await decideBinding({ projectId: PROJECT, manifest: kindOf(v2()), registered: await listed(store), selected: copy })
  assert.equal(decision.kind, 'duplicate-instance')
  await store.put(recordFor(original, INSTANCE, { lastSeen: { generation: 6, commitId: 'b'.repeat(64), clientId: null } }))
  assert.deepEqual(await adoptBinding(store, decision, { confirmed: true }), { ok: false, code: 'stale-decision' })
  assert.equal(byInstance(await listed(store), INSTANCE)?.handle, original, 'the registered folder is still the original')
})
