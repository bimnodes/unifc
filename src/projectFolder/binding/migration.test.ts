import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalBytes } from '../storage/canonicalJson.ts'
import { createBlobStore } from '../storage/blobStore.ts'
import { commitDirectory, encodeCommit } from '../storage/commitFormat.ts'
import type { StorageAdapter } from '../storage/contract.ts'
import { memoryLocks, sharedMemoryLocks } from '../storage/locks.ts'
import { readOnly } from '../storage/readOnly.ts'
import { recover } from '../storage/recover.ts'
import { sha256 } from '../storage/sha256.ts'
import { SimFs, forEachCrashPoint } from '../storage/simFs.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { classifyManifest, encodeManifestV2 } from './manifest.ts'
import { MANIFEST_PATH, MIGRATION_ROOT, READABLE_COPY_PATH, migrate, planMigration, scanManifestBackups, type MigrateResult, type MigrationPlan } from './migration.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const CREATED = '2026-11-18T09:30:00.000Z'
const INSTANCE_A = 'a1'.repeat(16)
const INSTANCE_B = 'b2'.repeat(16)
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']
const bytes = (value: string) => new TextEncoder().encode(value)
const text = (value: Uint8Array | null) => (value ? new TextDecoder().decode(value) : null)
const hex = (n: number) => n.toString(16).padStart(32, '0')

// What P1-03 writes
const v1Text = (createdAt = CREATED) => `${JSON.stringify({ app: 'UniFC', format: 1, createdAt }, null, 2)}\n`

function counter(start = 0) {
  let n = start
  return () => hex(++n)
}

// A folder (the root of the adapter is `unifc/`) with a format 1 manifest and, optionally, versions of the project
async function folder(options: { versions?: string[]; manifest?: string | null; identity?: { instanceId: string; clientId: string } } = {}): Promise<SimFs> {
  const fs = new SimFs()
  if (options.manifest !== null) fs.seed(MANIFEST_PATH, options.manifest ?? v1Text())
  if (options.versions?.length) {
    const adapter = fs.adapter()
    const locks = sharedMemoryLocks()
    const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test', identity: options.identity })
    for (const content of options.versions) assert.ok((await store.save({ projectId: PROJECT, bytes: bytes(content) })).ok)
  }
  return fs
}

const cloneFs = (source: SimFs): SimFs => {
  const copy = new SimFs()
  for (const [path, content] of source.files) copy.files.set(path, Uint8Array.from(content))
  for (const dir of source.dirs) copy.dirs.add(dir)
  return copy
}

async function gather(fs: SimFs, projectId = PROJECT, process = 'plan') {
  const storage = readOnly(fs.adapter(process))
  const recovered = await recover(storage, { projectId, mode: 'chain' })
  assert.ok(recovered.ok)
  const manifest = fs.bytes(MANIFEST_PATH)
  return { projectId, manifest: manifest ? Uint8Array.from(manifest) : null, report: recovered.report, backups: await scanManifestBackups(storage) }
}

async function planOf(fs: SimFs, instanceId = INSTANCE_A): Promise<MigrationPlan> {
  const planned = await planMigration(await gather(fs), { newInstanceId: () => instanceId })
  assert.ok(planned.ok, JSON.stringify(planned))
  return planned.plan
}

const go = (fs: SimFs, plan: MigrationPlan, extra: Partial<Parameters<typeof migrate>[2]> = {}, process = 'migrate') =>
  migrate(fs.adapter(process), plan, { confirmed: plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(1000), ...extra })

function done(result: MigrateResult) {
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 500))
  return result as Extract<MigrateResult, { ok: true }>
}
function failed(result: MigrateResult) {
  assert.equal(result.ok, false, JSON.stringify(result).slice(0, 300))
  return result as Extract<MigrateResult, { ok: false }>
}

const noWrites = (fs: SimFs, from = 0) => assert.equal(fs.trace.slice(from).filter(event => writeBoundaries.includes(event.boundary)).length, 0, 'no write boundary was reached')
const recoveryFiles = (fs: SimFs) => Object.keys(fs.state()).filter(key => key.startsWith(`${MIGRATION_ROOT}/`) && !key.endsWith('/'))
const filesOf = (fs: SimFs, suffix: string) => recoveryFiles(fs).filter(key => key.endsWith(suffix))
// Everything but the manifest, the readable copy and recovery/
const others = (digest: Record<string, string>) => Object.entries(digest).filter(([path]) => path !== MANIFEST_PATH && path !== READABLE_COPY_PATH && !path.startsWith('recovery/'))

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value)) {
    Object.freeze(value)
    for (const inner of Object.values(value)) deepFreeze(inner)
  }
  return value
}

// The folder is migrated and verified: the manifest, both backups, a safe diagnosis
async function assertMigrated(fs: SimFs, original: string, projectId = PROJECT) {
  const manifest = classifyManifest(fs.bytes(MANIFEST_PATH))
  assert.equal(manifest.kind, 'v2')
  assert.equal(manifest.kind === 'v2' && manifest.manifest.projectId, projectId)
  assert.equal(manifest.kind === 'v2' && manifest.manifest.createdAt, JSON.parse(original).createdAt)
  assert.equal(fs.text(READABLE_COPY_PATH), original, 'the readable copy holds the original byte for byte')
  // An empty file in recovery/ is what a cut leaves; every backup with content holds the original, byte for byte, and there is at least one
  const backups = filesOf(fs, '.bak')
  assert.ok(backups.some(path => fs.text(path) === original) && backups.every(path => fs.text(path) === original || fs.text(path) === ''), 'every backup with content holds the original byte for byte')
  const report = (await gather(fs)).report
  assert.equal(report.complete, true)
  assert.deepEqual(report.repairBlockers, [])
}


// ---- Helpers for backups and journals ------------------------------------------------------------------------------------------------------

// The journal of the (first) recovery backup in the folder: the one of its own attempt
function ownJournal(fs: SimFs): string {
  return filesOf(fs, '.bak')[0].replace('/manifest-v1.', '/plan.').replace(/\.bak$/, '.json')
}
function rewriteJournal(fs: SimFs, mutate: (journal: Record<string, unknown>) => void): void {
  const path = ownJournal(fs)
  const journal = JSON.parse(fs.text(path) as string) as Record<string, unknown>
  mutate(journal)
  fs.seed(path, canonicalBytes(journal))
}
// A real, intact plan for another original (another folder), to be planted as a perfectly good attempt of ANOTHER migration
async function otherOriginalPlan(_fs: SimFs, createdAt: string): Promise<{ plan: MigrationPlan; original: string }> {
  const other = await folder({ manifest: v1Text(createdAt) })
  return { plan: await planOf(other, 'c3'.repeat(16)), original: v1Text(createdAt) }
}
// Plants an attempt, journal and backup with ONE identity, under the directory of its plan
function plantAttempt(fs: SimFs, plan: MigrationPlan, original: string, attempt: string): void {
  const directory = `${MIGRATION_ROOT}/${plan.migrationId}`
  fs.seed(`${directory}/plan.${attempt}.json`, canonicalBytes({ format: 1, kind: 'manifest-migration-plan', migrationId: plan.migrationId, plan }))
  fs.seed(`${directory}/manifest-v1.${attempt}.bak`, original)
}

// ---- planMigration is pure ---------------------------------------------------------------------------------------------------------

test('planMigration es puro y determinista: sin almacenamiento, sin mutar la entrada, el mismo estado da el mismo plan, y el plan es JSON canónico verificable', async () => {
  const fs = await folder({ versions: ['IFC uno', 'IFC dos'] })
  const input = deepFreeze(await gather(fs))
  const first = await planMigration(input, { newInstanceId: () => INSTANCE_A })
  const second = await planMigration(input, { newInstanceId: () => INSTANCE_A })
  assert.ok(first.ok && second.ok)
  assert.deepEqual(first.plan, second.plan)
  const plan = first.plan
  const { migrationId, ...withoutId } = plan
  assert.equal(migrationId, await sha256(canonicalBytes(withoutId)))
  assert.deepEqual(canonicalBytes(plan), canonicalBytes(JSON.parse(JSON.stringify(plan))))

  assert.deepEqual([plan.projectId, plan.instanceId, plan.createdAt, plan.basedOn], [PROJECT, INSTANCE_A, CREATED, input.report.fingerprint])
  assert.deepEqual([plan.current.state, plan.current.digest, plan.source.origin, plan.source.digest], ['v1', await sha256(bytes(v1Text())), 'current', await sha256(bytes(v1Text()))])
  const manifest = encodeManifestV2({ createdAt: CREATED, instanceId: INSTANCE_A, projectId: PROJECT })
  assert.deepEqual(plan.expected, { manifestDigest: await sha256(manifest), manifestSize: manifest.length })
  assert.deepEqual(plan.preview.writes.map(item => [item.path, item.effect]), [[MANIFEST_PATH, 'replace'], [READABLE_COPY_PATH, 'create-if-absent']])
  assert.equal(plan.preview.after.instanceId, INSTANCE_A)
  assert.deepEqual(plan.preview.untouched, ['blobs', 'commits', 'HEAD.a.json', 'HEAD.b.json'])
  // A fresh instance id every time when none is injected: 128 random bits
  const a = await planMigration(input)
  const b = await planMigration(input)
  assert.ok(a.ok && b.ok && a.plan.instanceId !== b.plan.instanceId && a.plan.migrationId !== b.plan.migrationId)
  assert.match(a.ok ? a.plan.instanceId : '', /^[0-9a-f]{32}$/)
  // The storage was never involved
  assert.equal(fs.trace.filter(event => event.process === 'plan' && writeBoundaries.includes(event.boundary)).length, 0)
})

test('planMigration también planifica una carpeta formato 1 sin ninguna versión', async () => {
  const fs = await folder()
  const plan = await planOf(fs)
  assert.equal(plan.projectId, PROJECT)
})

test('planMigration rechaza con su motivo: proyecto inválido, diagnóstico incompleto, en modo head, con bloqueos, commits ajenos o ya identificados, y cualquier manifiesto que no sea formato 1', async () => {
  const codes = async (input: Awaited<ReturnType<typeof gather>>) => {
    const result = await planMigration(input, { newInstanceId: () => INSTANCE_A })
    assert.equal(result.ok, false)
    return !result.ok ? result.refusals.map(item => item.code) : []
  }
  const base = await folder({ versions: ['IFC uno'] })

  assert.ok((await codes({ ...(await gather(base)), projectId: '' })).includes('invalid-project'))
  assert.ok((await codes({ ...(await gather(base)), projectId: ' x ' })).includes('invalid-project'))
  assert.ok((await codes({ ...(await gather(base)), projectId: OTHER })).includes('project-mismatch'))
  // A diagnosis made for another project finds this folder's commits foreign
  assert.ok((await codes(await gather(base, OTHER))).includes('foreign-commit'))

  const incomplete = await folder({ versions: ['IFC uno'] })
  incomplete.rules.push({ op: 'read', path: /^blobs\//, action: 'io', repeat: true })
  assert.ok((await codes(await gather(incomplete))).includes('incomplete'))

  const head = await recover(readOnly(base.adapter()), { projectId: PROJECT, mode: 'head' })
  assert.ok(head.ok)
  assert.ok((await codes({ ...(await gather(base)), report: head.report })).includes('not-chain-verified'))
  assert.deepEqual(await planMigration({ ...(await gather(base)), report: { format: 99 } as never }), { ok: false, refusals: [{ code: 'invalid-report', message: 'not a recover report this version understands' }] })

  const forked = await folder({ versions: ['IFC uno', 'IFC dos'] })
  const first = (await gather(forked)).report.versions[0]
  const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: first.commitId, ifc: (await gather(forked)).report.versions[1].ifc, appVersion: 'rival', instanceId: null, clientId: null })
  forked.seed(`${commitDirectory(2, rival.id)}/${hex(7)}.json`, rival.bytes)
  const forkCodes = await codes(await gather(forked))
  assert.ok(forkCodes.includes('fork') && forkCodes.includes('ambiguous'))

  // A commit of another project
  const foreign = await folder({ versions: ['IFC uno'] })
  const stranger = await encodeCommit({ format: 1, projectId: OTHER, generation: 1, parent: null, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'x', instanceId: null, clientId: null })
  foreign.seed(`${commitDirectory(1, stranger.id)}/${hex(8)}.json`, stranger.bytes)
  const strangerCodes = await codes(await gather(foreign))
  assert.ok(strangerCodes.includes('foreign-commit') && strangerCodes.includes('foreign-projects'))

  // A format 1 folder cannot already carry an identity
  const identified = await folder({ versions: ['IFC uno'], identity: { instanceId: INSTANCE_B, clientId: 'f'.repeat(32) } })
  assert.ok((await codes(await gather(identified))).includes('commits-already-identified'))

  // The manifest
  const cases: [string, string | null, string][] = [
    ['formato 2', text(encodeManifestV2({ createdAt: CREATED, instanceId: INSTANCE_B, projectId: PROJECT })), 'already-format-2'],
    ['ausente', null, 'manifest-absent'],
    ['formato futuro', JSON.stringify({ app: 'UniFC', format: 3 }), 'future-format'],
    ['ajeno', 'no es json', 'foreign-manifest'],
    ['inválido', JSON.stringify({ app: 'UniFC', format: 1.5 }), 'invalid-manifest'],
  ]
  for (const [name, manifest, code] of cases) assert.ok((await codes(await gather(await folder({ manifest })))).includes(code), name)
  // Empty with no backup at all
  assert.ok((await codes(await gather(await folder({ manifest: '' })))).includes('no-backup'))
  // No creation date to keep
  assert.ok((await codes(await gather(await folder({ manifest: JSON.stringify({ app: 'UniFC', format: 1 }) })))).includes('created-at'))
  assert.ok((await codes(await gather(await folder({ manifest: v1Text('ayer') })))).includes('created-at'))
})

test('planMigration rechaza ANTES de escribir si una copia de otro original ya está en su sitio: «backup-conflict»', async () => {
  const fs = await folder()
  fs.seed(READABLE_COPY_PATH, v1Text('2020-01-01T00:00:00.000Z'))
  const result = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_A })
  assert.equal(!result.ok && result.refusals.some(item => item.code === 'backup-conflict'), true)
  // The same original as the copy is fine
  const fine = await folder()
  fine.seed(READABLE_COPY_PATH, v1Text())
  assert.ok((await planMigration(await gather(fine), { newInstanceId: () => INSTANCE_A })).ok)
})

// ---- migrate ----------------------------------------------------------------------------------------------------------------------

test('migrate: formato 1 → 2 con las dos copias verificadas, el manifiesto canónico exacto y nada más tocado; repetir el plan es already-applied sin escribir', async () => {
  for (const versions of [[], ['IFC uno', 'IFC dos']]) {
    const fs = await folder({ versions })
    const plan = await planOf(fs)
    const before = fs.digest()
    const result = done(await go(fs, plan))
    assert.deepEqual([result.status, result.recoveredAfterError, result.resultJournal, result.instanceId], ['migrated', false, 'written', INSTANCE_A])
    assert.equal(text(fs.bytes(MANIFEST_PATH)), `{"app":"UniFC","createdAt":"${CREATED}","format":2,"instanceId":"${INSTANCE_A}","projectId":"${PROJECT}"}`)
    await assertMigrated(fs, v1Text())
    // Journal, backup and result are there; the journal says which original and which plan
    assert.equal(filesOf(fs, '.json').length, 2)
    const journal = JSON.parse(fs.text(filesOf(fs, '.json').find(path => /\/plan\./.test(path)) as string) as string)
    assert.deepEqual([journal.kind, journal.migrationId, journal.plan.migrationId], ['manifest-migration-plan', plan.migrationId, plan.migrationId])
    // No blob, commit or HEAD slot changed
    const after = fs.digest()
    for (const [path, digest] of others(before)) assert.equal(after[path], digest, path)

    // Again: already applied, nothing written, even when something harmless changed
    const mark = fs.trace.length
    const digest = fs.digest()
    assert.equal(done(await go(fs, plan)).status, 'already-applied')
    noWrites(fs, mark)
    assert.deepEqual(fs.digest(), digest)
    const blobs = createBlobStore(fs.adapter(), { locks: sharedMemoryLocks() })
    assert.ok((await blobs.put(bytes('un huérfano nuevo'))).ok)
    const mark2 = fs.trace.length
    assert.equal(done(await go(fs, plan)).status, 'already-applied')
    noWrites(fs, mark2)
  }
})

test('migrate sin confirmación igual al migrationId, con la de otro plan o con el plan editado: no se lee ni se escribe NADA', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  const other = await planOf(await folder(), INSTANCE_B)
  const calls: string[] = []
  const inner = fs.adapter()
  const spy = new Proxy(inner, { get: (target, key) => (typeof (target as never)[key] === 'function' ? (...args: unknown[]) => (calls.push(String(key)), ((target as never)[key] as (...a: unknown[]) => unknown)(...args)) : (target as never)[key]) }) as StorageAdapter
  for (const confirmed of [undefined, '', 'si', other.migrationId, plan.migrationId.toUpperCase()]) assert.equal(failed(await migrate(spy, plan, { confirmed, locks: sharedMemoryLocks() })).status, 'not-confirmed', String(confirmed))
  const edits: [string, unknown][] = [
    ['otro instanceId', { ...plan, instanceId: INSTANCE_B }],
    ['otro proyecto', { ...plan, projectId: OTHER }],
    ['otra fecha', { ...plan, createdAt: '2020-01-01T00:00:00.000Z' }],
    ['otro digest esperado', { ...plan, expected: { ...plan.expected, manifestDigest: 'a'.repeat(64) } }],
    ['otro original', { ...plan, source: { ...plan.source, digest: 'a'.repeat(64) } }],
    ['sin migrationId', { ...plan, migrationId: undefined }],
    ['nulo', null],
  ]
  for (const [name, edited] of edits) assert.equal(failed(await migrate(spy, edited as MigrationPlan, { confirmed: plan.migrationId, locks: sharedMemoryLocks() })).status, 'invalid-plan', name)
  assert.deepEqual(calls, [], 'not one call to the adapter')
})

test('migrate con el original modificado entre la planificación y la ejecución (otro contenido, vaciado, ya en formato 2, ausente, el diagnóstico distinto): stale-plan, sin tocar el manifiesto ni crear nada', async () => {
  const changes: [string, (fs: SimFs) => void | Promise<void>][] = [
    ['otro contenido', fs => fs.seed(MANIFEST_PATH, v1Text('2025-05-05T05:05:05.000Z'))],
    ['con un espacio más', fs => fs.seed(MANIFEST_PATH, `${v1Text()} `)],
    ['vaciado', fs => fs.corrupt(MANIFEST_PATH, 'empty')],
    ['ya formato 2 de otra instancia', fs => fs.seed(MANIFEST_PATH, encodeManifestV2({ createdAt: CREATED, instanceId: INSTANCE_B, projectId: PROJECT }))],
    ['una versión nueva en la carpeta', async fs => void (await createVersionStore(fs.adapter(), { blobs: createBlobStore(fs.adapter(), { locks: sharedMemoryLocks() }), locks: sharedMemoryLocks() }).save({ projectId: PROJECT, bytes: bytes('IFC nuevo') }))],
    ['un huérfano', async fs => void (await createBlobStore(fs.adapter(), { locks: sharedMemoryLocks() }).put(bytes('huérfano')))],
  ]
  for (const [name, change] of changes) {
    const fs = await folder({ versions: ['IFC uno'] })
    const plan = await planOf(fs)
    await change(fs)
    const digest = fs.digest()
    const mark = fs.trace.length
    const result = failed(await go(fs, plan))
    assert.equal(result.status, 'stale-plan', `${name}: ${result.status} ${result.message}`)
    noWrites(fs, mark)
    assert.deepEqual(fs.digest(), digest, name)
    assert.deepEqual(recoveryFiles(fs), [], name)
    assert.equal(fs.files.has(READABLE_COPY_PATH), false, name)
  }
})

test('migrate con el manifiesto que desaparece o cambia JUSTO antes de sustituirlo: stale-plan y no se sustituye', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  // The original changes after the backups were written, right before the manifest is replaced
  fs.hook = event => {
    if (event.op === 'createIfAbsent' && event.path === READABLE_COPY_PATH && event.boundary === 'ack') {
      fs.hook = undefined
      fs.seed(MANIFEST_PATH, v1Text('2025-05-05T05:05:05.000Z'))
    }
  }
  const mark = fs.trace.length
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'stale-plan')
  assert.equal(fs.text(MANIFEST_PATH), v1Text('2025-05-05T05:05:05.000Z'), 'the manifest was not replaced')
  assert.equal(fs.trace.slice(mark).filter(event => event.op === 'writeAtomic').length, 0)
})

// ---- The two backups ----------------------------------------------------------------------------------------------------------------

test('el respaldo legible unifc.json.v1 que YA existe y es distinto: «backup-conflict» y no se escribe nada; si es idéntico se respeta y no se reescribe', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  fs.seed(READABLE_COPY_PATH, v1Text('2020-01-01T00:00:00.000Z'))
  const digest = fs.digest()
  const mark = fs.trace.length
  const result = failed(await go(fs, plan))
  assert.ok(['backup-conflict', 'stale-plan'].includes(result.status), result.status)
  assert.equal(result.status, 'backup-conflict')
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), digest)

  const same = await folder({ versions: ['IFC uno'] })
  const samePlan = await planOf(same)
  same.seed(READABLE_COPY_PATH, v1Text())
  const mark2 = same.trace.length
  done(await go(same, samePlan))
  assert.equal(same.trace.slice(mark2).filter(event => event.op === 'createIfAbsent' && event.path === READABLE_COPY_PATH).length, 0, 'an identical copy is not rewritten')
  await assertMigrated(same, v1Text())
})

test('un respaldo inexistente, corrupto o un diario incoherente impiden sustituir el manifiesto: «backup-failed» y el manifiesto intacto; sin el problema el mismo plan funciona', async () => {
  const cases: [string, (fs: SimFs) => void, string][] = [
    ['el diario no se puede escribir', fs => void fs.rules.push({ op: 'createIfAbsent', path: /\/plan\.[0-9a-f]{32}\.json$/, action: 'io', repeat: true }), 'backup-failed'],
    ['el diario se relee distinto', fs => {
      fs.hook = event => {
        if (event.op === 'createIfAbsent' && /\/plan\./.test(event.path) && event.boundary === 'ack') fs.corrupt(event.path, { flip: 4 })
      }
    }, 'backup-failed'],
    ['la copia inmutable no se puede escribir', fs => void fs.rules.push({ op: 'createIfAbsent', path: /\.bak$/, action: 'io', repeat: true }), 'backup-failed'],
    ['la copia inmutable se relee distinta', fs => {
      fs.hook = event => {
        if (event.op === 'createIfAbsent' && event.path.endsWith('.bak') && event.boundary === 'ack') fs.corrupt(event.path, { flip: 0 })
      }
    }, 'backup-failed'],
    ['la copia inmutable queda vacía', fs => {
      fs.hook = event => {
        if (event.op === 'createIfAbsent' && event.path.endsWith('.bak') && event.boundary === 'ack') fs.corrupt(event.path, 'empty')
      }
    }, 'backup-failed'],
    ['la copia legible no se puede escribir', fs => void fs.rules.push({ op: 'createIfAbsent', path: READABLE_COPY_PATH, action: 'io', repeat: true }), 'backup-failed'],
    ['la copia legible se relee distinta', fs => {
      fs.hook = event => {
        if (event.op === 'createIfAbsent' && event.path === READABLE_COPY_PATH && event.boundary === 'ack') fs.corrupt(event.path, { flip: 3 })
      }
    }, 'backup-conflict'],
  ]
  for (const [name, arrange, status] of cases) {
    const fs = await folder({ versions: ['IFC uno'] })
    const plan = await planOf(fs)
    const original = fs.bytes(MANIFEST_PATH)
    arrange(fs)
    const mark = fs.trace.length
    const result = failed(await go(fs, plan))
    assert.equal(result.status, status, `${name}: ${JSON.stringify(result).slice(0, 200)}`)
    assert.deepEqual(fs.bytes(MANIFEST_PATH), original, `${name}: the manifest is intact`)
    assert.equal(fs.trace.slice(mark).filter(event => event.op === 'writeAtomic').length, 0, `${name}: it was not even written to`)
    fs.hook = undefined
    fs.rules.length = 0
  }
  // The same plan goes through once the problem is gone (a cut-short attempt left a bad file, and a new attempt is a new file)
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  fs.rules.push({ op: 'createIfAbsent', path: /\.bak$/, nth: 1, action: 'io' })
  assert.equal(failed(await go(fs, plan)).status, 'backup-failed')
  fs.rules.length = 0
  assert.equal(done(await go(fs, plan, { newAttemptId: counter(2000) })).status, 'migrated')
  await assertMigrated(fs, v1Text())
})

// ---- Unknown outcomes, write errors and the final verification ------------------------------------------------------------------------

test('error al escribir el manifiesto pero ya publicado: «migrated» con recoveredAfterError, tras releer y verificar todo', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  fs.rules.push({ op: 'writeAtomic', path: MANIFEST_PATH, boundary: 'ack', action: 'io' })
  const result = done(await go(fs, plan))
  assert.deepEqual([result.status, result.recoveredAfterError], ['migrated', true])
  await assertMigrated(fs, v1Text())
})

test('una escritura que falla antes de publicar: «not-migrated», el manifiesto queda como estaba y las copias existen; el mismo plan se puede repetir', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  fs.rules.push({ op: 'writeAtomic', path: MANIFEST_PATH, boundary: 'close', action: 'io' })
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'not-migrated')
  assert.equal(result.code, 'io-error')
  assert.equal(fs.text(MANIFEST_PATH), v1Text())
  assert.equal(fs.text(READABLE_COPY_PATH), v1Text())
  assert.ok(filesOf(fs, '.bak').length === 1)
  fs.rules.length = 0
  assert.equal(done(await go(fs, plan, { newAttemptId: counter(2000) })).status, 'migrated')
})

test('unknown: si tras escribir no se puede verificar (las lecturas fallan) no es éxito ni fracaso, y al poder leer se resuelve sin repetir', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  fs.hook = event => {
    if (event.op === 'writeAtomic' && event.path === MANIFEST_PATH && event.boundary === 'ack') {
      fs.hook = undefined
      fs.rules.push({ op: 'size', action: 'denied', repeat: true })
    }
  }
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'unknown')
  fs.rules.length = 0
  const mark = fs.trace.length
  assert.equal(done(await go(fs, plan)).status, 'already-applied')
  noWrites(fs, mark)

  // And before anything: unreadable means nothing is written
  const blind = await folder({ versions: ['IFC uno'] })
  const blindPlan = await planOf(blind)
  blind.rules.push({ op: 'read', path: /^blobs\//, action: 'denied', repeat: true })
  const mark2 = blind.trace.length
  assert.equal(failed(await go(blind, blindPlan)).status, 'unknown')
  noWrites(blind, mark2)
})

test('la verificación final comprueba el manifiesto, AMBAS copias y el diagnóstico: si tras escribir cambia una copia, aparece una bifurcación o un commit ajeno, no es «migrated»', async () => {
  const cases: [string, (fs: SimFs) => void | Promise<void>][] = [
    ['la copia legible cambia', fs => fs.seed(READABLE_COPY_PATH, v1Text('2020-01-01T00:00:00.000Z'))],
    ['la copia legible se vacía', fs => fs.corrupt(READABLE_COPY_PATH, 'empty')],
    ['la copia inmutable cambia', fs => fs.corrupt(filesOf(fs, '.bak')[0], { flip: 0 })],
    ['aparece una bifurcación', async fs => {
      const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'rival', instanceId: null, clientId: null })
      fs.seed(`${commitDirectory(1, rival.id)}/${hex(7)}.json`, rival.bytes)
    }],
    ['aparece un commit de otro proyecto', async fs => {
      const stranger = await encodeCommit({ format: 1, projectId: OTHER, generation: 1, parent: null, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'x', instanceId: null, clientId: null })
      fs.seed(`${commitDirectory(1, stranger.id)}/${hex(8)}.json`, stranger.bytes)
    }],
  ]
  for (const [name, change] of cases) {
    const fs = await folder({ versions: ['IFC uno'] })
    const plan = await planOf(fs)
    // Pre-compute what will be written (hooks are synchronous)
    let apply: (() => void) | null = null
    if (name.startsWith('aparece')) {
      const probe = cloneFs(fs)
      await change(probe)
      const added = [...probe.files].filter(([path]) => !fs.files.has(path))
      apply = () => added.forEach(([path, content]) => fs.seed(path, content))
    } else apply = () => void change(fs)
    fs.hook = event => {
      if (event.op === 'writeAtomic' && event.path === MANIFEST_PATH && event.boundary === 'ack') {
        fs.hook = undefined
        apply?.()
      }
    }
    const result = failed(await go(fs, plan))
    assert.ok(['conflict', 'unknown', 'ambiguous-backups'].includes(result.status), `${name}: ${result.status}`)
    assert.notEqual(result.status as string, 'migrated', name)
  }
})

// ---- Empty manifest: backups are located and verified, never chosen for the person ----------------------------------------------------------

async function migratedThenEmptied(): Promise<{ fs: SimFs; first: MigrationPlan }> {
  const fs = await folder({ versions: ['IFC uno'] })
  const first = await planOf(fs, INSTANCE_A)
  done(await go(fs, first))
  fs.corrupt(MANIFEST_PATH, 'empty')
  return { fs, first }
}

test('E15 · manifiesto vacío con copias compatibles e idénticas: se localizan y verifican TODAS y se planifica la restauración con confirmación; la copia es el original', async () => {
  const { fs, first } = await migratedThenEmptied()
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.deepEqual([scan.verdict, scan.complete, scan.candidates.length], ['unique', true, 2])
  assert.deepEqual(scan.candidates.map(candidate => [candidate.origin, candidate.verdict]).sort(), [['readable-copy', 'compatible'], ['recovery-backup', 'compatible']])
  assert.equal(scan.source?.digest, first.source.digest)
  assert.equal(scan.candidates.find(candidate => candidate.origin === 'recovery-backup')?.migrationId, first.migrationId)

  const plan = await planOf(fs, INSTANCE_B)
  assert.deepEqual([plan.current.state, plan.source.origin, plan.source.digest], ['empty', 'backup', first.source.digest])
  assert.equal(plan.instanceId, INSTANCE_B, 'a new plan, a new instance id: the old manifest is gone')
  // Not confirmed: nothing
  const mark = fs.trace.length
  assert.equal(failed(await go(fs, plan, { confirmed: 'si' })).status, 'not-confirmed')
  noWrites(fs, mark)
  // Confirmed: restored, with the same original in every backup, old and new
  const before = fs.digest()
  assert.equal(done(await go(fs, plan)).status, 'migrated')
  await assertMigrated(fs, v1Text())
  const after = fs.digest()
  for (const [path, digest] of Object.entries(before)) if (path !== MANIFEST_PATH) assert.equal(after[path], digest, `${path} is untouched`)
  assert.equal(filesOf(fs, '.bak').length, 2, 'the old backup is still there and a new one was added')
})

test('E21 · manifiesto vacío con respaldos incompatibles, contradictorios o no verificables: «ambiguous-backups», no se escoge ni se borra ninguno', async () => {
  const arrangements: [string, (fs: SimFs) => void | Promise<void>][] = [
    ['la copia legible dice otra cosa', fs => fs.seed(READABLE_COPY_PATH, v1Text('2020-01-01T00:00:00.000Z'))],
    ['la copia legible no es un manifiesto', fs => fs.seed(READABLE_COPY_PATH, 'basura')],
    ['la copia legible es de formato 2', fs => fs.seed(READABLE_COPY_PATH, encodeManifestV2({ createdAt: CREATED, instanceId: INSTANCE_B, projectId: PROJECT }))],
    ['una copia inmutable contradictoria con su propio diario', fs => fs.corrupt(filesOf(fs, '.bak')[0], { flip: 0 })],
    ['otro intento íntegro (diario y copia) con OTRO original: contradictoria', async fs => {
      const other = await otherOriginalPlan(fs, '2020-01-01T00:00:00.000Z')
      plantAttempt(fs, other.plan, other.original, hex(51))
    }],
    ['una copia inmutable sin diario', fs => fs.seed(`${MIGRATION_ROOT}/${'d'.repeat(64)}/manifest-v1.${hex(52)}.bak`, v1Text())],
    ['el diario de su propio intento queda ilegible', fs => fs.corrupt(ownJournal(fs), { flip: 7 })],
    ['el diario de su propio intento deja de ser JSON canónico', fs => fs.seed(ownJournal(fs), '{ "no": "canónico" }')],
    ['el diario de su propio intento queda vacío', fs => fs.corrupt(ownJournal(fs), 'empty')],
    ['el diario de su propio intento con un plan parcial (el digest correcto, el plan no verifica)', async fs => rewriteJournal(fs, journal => void (journal.plan = { migrationId: journal.migrationId, source: { digest: (journal.plan as { source: { digest: string } }).source.digest } }))],
    ['el diario de su propio intento con el plan editado (otro instanceId, mismo migrationId)', async fs => rewriteJournal(fs, journal => void ((journal.plan as { instanceId: string }).instanceId = INSTANCE_B))],
    ['el diario de su propio intento con otro migrationId que el directorio', async fs => rewriteJournal(fs, journal => void (journal.migrationId = 'f'.repeat(64)))],
    ['el diario de su propio intento con un campo de más', async fs => rewriteJournal(fs, journal => void (journal.extra = true))],
    ['una copia que no se puede leer', fs => void fs.rules.push({ op: 'read', path: /\.bak$/, action: 'denied', repeat: true })],
    ['una copia demasiado grande', fs => fs.seed(`${MIGRATION_ROOT}/${'c'.repeat(64)}/manifest-v1.${hex(55)}.bak`, new Uint8Array(5000).fill(32))],
  ]
  for (const [name, arrange] of arrangements) {
    const { fs, first } = await migratedThenEmptied()
    // A plan made BEFORE the contradiction appeared
    const stale = await planOf(fs, INSTANCE_B)
    await arrange(fs)
    const digest = fs.digest()
    const mark = fs.trace.length

    const scan = await scanManifestBackups(readOnly(fs.adapter()))
    assert.equal(scan.verdict, 'ambiguous', `${name}: ${scan.notes.join('; ')}`)
    assert.equal(scan.source, null, name)
    const planned = await planMigration({ ...(await gather(fs)), manifest: fs.bytes(MANIFEST_PATH) }, { newInstanceId: () => INSTANCE_B })
    assert.equal(!planned.ok && planned.refusals.some(item => item.code === 'ambiguous-backups'), true, name)

    const result = failed(await go(fs, stale))
    assert.ok(['ambiguous-backups', 'unknown'].includes(result.status), `${name}: ${result.status}`)
    noWrites(fs, mark)
    assert.deepEqual(fs.digest(), digest, `${name}: nothing was chosen, written or removed`)
    void first
  }
})

test('E21 · manifiesto vacío sin ningún respaldo: «no-backup»; con archivos vacíos de un corte en recovery/ (se ignoran y se anotan) sigue siendo único', async () => {
  const none = await folder({ manifest: '' })
  const noneScan = await scanManifestBackups(readOnly(none.adapter()))
  assert.deepEqual([noneScan.verdict, noneScan.source, noneScan.candidates], ['none', null, []])
  const refused = await planMigration(await gather(none), { newInstanceId: () => INSTANCE_A })
  assert.equal(!refused.ok && refused.refusals.some(item => item.code === 'no-backup'), true)

  const { fs, first } = await migratedThenEmptied()
  fs.seed(`${MIGRATION_ROOT}/${first.migrationId}/plan.${hex(60)}.json`, '')
  fs.seed(`${MIGRATION_ROOT}/${first.migrationId}/manifest-v1.${hex(61)}.bak`, '')
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.equal(scan.verdict, 'unique')
  assert.ok(scan.notes.some(note => note.includes('empty')))
  // Other things in recovery/ are not backups of the manifest
  fs.seed(`${MIGRATION_ROOT}/notas.txt`, 'x')
  fs.seed(`${MIGRATION_ROOT}/${first.migrationId}/leeme.txt`, 'x')
  assert.equal((await scanManifestBackups(readOnly(fs.adapter()))).verdict, 'unique')
})

test('E21 · la restauración no se hace sola ni con un plan antiguo cuando después aparece otra copia: nunca se sustituye ni se borra un respaldo', async () => {
  const { fs } = await migratedThenEmptied()
  const plan = await planOf(fs, INSTANCE_B)
  fs.seed(`${MIGRATION_ROOT}/${'9'.repeat(64)}/manifest-v1.${hex(70)}.bak`, v1Text('2019-01-01T00:00:00.000Z'))
  const digest = fs.digest()
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'ambiguous-backups')
  assert.deepEqual(fs.digest(), digest)
  assert.equal(fs.text(MANIFEST_PATH), '')
})

// ---- Cuts at every boundary ------------------------------------------------------------------------------------------------------------

test('E15 · corte en CADA frontera de la migración: nunca un manifiesto 2 sin sus dos copias verificadas, y reintentar el mismo plan (o planificar de nuevo) termina verificado', async () => {
  for (const kind of ['v1', 'v1-sin-versiones'] as const) {
    const template = await folder({ versions: kind === 'v1' ? ['IFC uno', 'IFC dos'] : [] })
    const plan = await planOf(template)
    const original = v1Text()
    const boundaries = await forEachCrashPoint(
      () => cloneFs(template),
      adapter => migrate(adapter, plan, { confirmed: plan.migrationId, locks: memoryLocks(), newAttemptId: counter(1000) }),
      async (fs, at) => {
        const label = `${kind} @${at.index} ${at.op}/${at.boundary} ${at.path}`
        const before = template.digest()
        const now = fs.digest()
        for (const [path, digest] of others(before)) assert.equal(now[path], digest, `${label}: ${path}`)

        // The manifest is the original or the planned one: nothing else
        const manifest = fs.bytes(MANIFEST_PATH) as Uint8Array
        const isOriginal = text(manifest) === original
        const isPlanned = (await sha256(manifest)) === plan.expected.manifestDigest
        assert.ok(isOriginal || isPlanned, `${label}: the manifest is neither the original nor the planned one`)
        // Order: whenever the manifest is no longer the original, BOTH backups are in place and hold the original, byte for byte
        if (!isOriginal) {
          assert.equal(fs.text(READABLE_COPY_PATH), original, `${label}: the readable copy`)
          const backups = filesOf(fs, '.bak')
          assert.ok(backups.some(path => fs.text(path) === original), `${label}: a recovery backup`)
        }
        // Whatever exists in recovery/ is never a backup that differs
        for (const path of filesOf(fs, '.bak')) assert.ok(fs.text(path) === original || fs.text(path) === '', `${label}: ${path}`)
        if (fs.files.has(READABLE_COPY_PATH)) assert.ok(fs.text(READABLE_COPY_PATH) === original || fs.text(READABLE_COPY_PATH) === '', `${label}: the copy`)

        // Retry the SAME plan; if the cut left a state the plan no longer matches, plan again (and the instance id may differ)
        let result = await migrate(fs.adapter('retry'), plan, { confirmed: plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(3000) })
        if (!result.ok && (result.status === 'stale-plan' || result.status === 'ambiguous-backups' || result.status === 'conflict' || result.status === 'backup-conflict')) {
          const replanned = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_B })
          if (replanned.ok) result = await migrate(fs.adapter('retry'), replanned.plan, { confirmed: replanned.plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(4000) })
        }
        assert.ok(result.ok, `${label}: ${JSON.stringify(result).slice(0, 300)}`)
        const final = classifyManifest(fs.bytes(MANIFEST_PATH))
        assert.equal(final.kind, 'v2', label)
        assert.equal(fs.text(READABLE_COPY_PATH), original, label)
      }
    )
    assert.ok(boundaries.length > 50, `${kind}: ${boundaries.length} boundaries`)
  }
})

test('E15 · corte en cada frontera de la RESTAURACIÓN de un manifiesto vacío: las copias existentes no cambian y reintentar termina verificado', async () => {
  const { fs: source } = await migratedThenEmptied()
  const template = cloneFs(source)
  const plan = await planOf(template, INSTANCE_B)
  const before = template.digest()
  const boundaries = await forEachCrashPoint(
    () => cloneFs(template),
    adapter => migrate(adapter, plan, { confirmed: plan.migrationId, locks: memoryLocks(), newAttemptId: counter(1000) }),
    async (fs, at) => {
      const label = `@${at.index} ${at.op}/${at.boundary} ${at.path}`
      const now = fs.digest()
      // Nothing that existed is gone or different, except the manifest itself
      for (const [path, digest] of Object.entries(before)) if (path !== MANIFEST_PATH) assert.equal(now[path], digest, `${label}: ${path}`)
      const manifest = fs.bytes(MANIFEST_PATH) as Uint8Array
      assert.ok(manifest.length === 0 || (await sha256(manifest)) === plan.expected.manifestDigest, `${label}: the manifest is empty or the planned one`)
      let result = await migrate(fs.adapter('retry'), plan, { confirmed: plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(3000) })
      if (!result.ok && result.status !== 'unknown') {
        const replanned = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_B })
        if (replanned.ok) result = await migrate(fs.adapter('retry'), replanned.plan, { confirmed: replanned.plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(4000) })
      }
      assert.ok(result.ok, `${label}: ${JSON.stringify(result).slice(0, 300)}`)
      await assertMigrated(fs, v1Text())
    }
  )
  assert.ok(boundaries.length > 60)
})

test('E15 · permisos revocados a partir de la operación n de cada tipo: nunca una excepción, nunca un manifiesto a medias, y «migrated» solo si todo verifica', async () => {
  let runs = 0
  const template = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(template)
  for (const op of ['list', 'size', 'read', 'createIfAbsent', 'writeAtomic'] as const) {
    const probe = cloneFs(template)
    done(await go(probe, plan))
    const total = probe.trace.filter(event => event.op === op).length
    assert.ok(total > 0, op)
    for (let nth = 1; nth <= total + 1; nth++) {
      runs++
      const fs = cloneFs(template)
      const before = fs.digest()
      fs.rules.push({ op, nth, repeat: true, action: 'denied' })
      const result = await go(fs, plan)
      fs.rules.length = 0
      const label = `${op}#${nth}`
      const after = fs.digest()
      for (const [path, digest] of others(before)) assert.equal(after[path], digest, `${label}: ${path}`)
      const manifest = fs.bytes(MANIFEST_PATH) as Uint8Array
      const isOriginal = text(manifest) === v1Text()
      const isPlanned = (await sha256(manifest)) === plan.expected.manifestDigest
      assert.ok(isOriginal || isPlanned, `${label}: neither the original nor the planned manifest`)
      // The order of the protocol holds under every denial
      if (!isOriginal) {
        assert.equal(fs.text(READABLE_COPY_PATH), v1Text(), `${label}: the readable copy`)
        assert.ok(filesOf(fs, '.bak').some(path => fs.text(path) === v1Text()), `${label}: a recovery backup`)
      }
      if (result.ok) {
        assert.equal(result.status, 'migrated', label)
        await assertMigrated(fs, v1Text())
      } else assert.ok(['unknown', 'not-migrated', 'backup-failed', 'backup-conflict', 'stale-plan'].includes(result.status), `${label}: ${result.status}`)
      if (nth === total + 1) assert.equal(result.ok, true, label)
    }
  }
  assert.ok(runs > 60, `${runs} runs`)
})

test('E15 · pérdida de energía tras «migrated» (L1 no es L2): lo no persistido se pierde por el final, nunca queda un manifiesto 2 sin sus copias, y se puede repetir', async () => {
  for (const lost of [1, 2, 3, 4, 5]) {
    const fs = await folder({ versions: ['IFC uno'] })
    const plan = await planOf(fs)
    done(await go(fs, plan))
    fs.powerLoss(lost)
    const manifest = fs.bytes(MANIFEST_PATH) as Uint8Array
    const isOriginal = text(manifest) === v1Text()
    const isPlanned = (await sha256(manifest)) === plan.expected.manifestDigest
    assert.ok(isOriginal || isPlanned, `lost ${lost}`)
    if (isPlanned) {
      assert.equal(fs.text(READABLE_COPY_PATH), v1Text(), `lost ${lost}: copy`)
      assert.ok(filesOf(fs, '.bak').some(path => fs.text(path) === v1Text()), `lost ${lost}: backup`)
    }
    let result = await go(fs, plan, { newAttemptId: counter(6000) })
    if (!result.ok && result.status !== 'unknown') {
      const replanned = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_B })
      assert.ok(replanned.ok, `lost ${lost}`)
      if (replanned.ok) result = await go(fs, replanned.plan, { newAttemptId: counter(7000) })
    }
    assert.ok(result.ok, `lost ${lost}: ${JSON.stringify(result).slice(0, 200)}`)
    await assertMigrated(fs, v1Text())
  }
})

// ---- Two migrators ---------------------------------------------------------------------------------------------------------------------

test('E16 · con el cerrojo compartido (misma pestaña o perfil): dos migradores se serializan, gana el primero y el otro encuentra un plan obsoleto', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const planA = await planOf(fs, INSTANCE_A)
  const planB = await planOf(fs, INSTANCE_B)
  const locks = sharedMemoryLocks()
  const [x, y] = await Promise.all([go(fs, planA, { locks, newAttemptId: counter(1000) }, 'A'), go(fs, planB, { locks, newAttemptId: counter(2000) }, 'B')])
  assert.equal(done(x).status, 'migrated')
  assert.equal(failed(y).status, 'stale-plan')
  const manifest = classifyManifest(fs.bytes(MANIFEST_PATH))
  assert.equal(manifest.kind === 'v2' && manifest.manifest.instanceId, INSTANCE_A)
  await assertMigrated(fs, v1Text())
})

test('E16 · con el MISMO plan y cerrojo común: uno migra y el otro lo encuentra ya aplicado', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  const locks = sharedMemoryLocks()
  const [x, y] = await Promise.all([go(fs, plan, { locks, newAttemptId: counter(1000) }, 'A'), go(fs, plan, { locks, newAttemptId: counter(2000) }, 'B')])
  assert.deepEqual([done(x).status, done(y).status].sort(), ['already-applied', 'migrated'])
  assert.equal(filesOf(fs, '.bak').length, 1)
})

// Both migrators have passed every check (the last one is the re-read of the manifest right before the write) when the first write begins
function barrierAtManifestWrite(fs: SimFs, onceBoth: (release: () => void) => void) {
  const arrived = new Set<string>()
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  const previous = fs.hook
  fs.hook = async event => {
    await previous?.(event)
    if ((event.process === 'A' || event.process === 'B') && event.op === 'writeAtomic' && event.path === MANIFEST_PATH && event.boundary === 'open' && !arrived.has(event.process)) {
      arrived.add(event.process)
      if (arrived.size === 2) onceBoth(release)
      await gate
    }
  }
  return arrived
}

test('E16 · SIN cerrojo común, carrera determinista: ambos comprueban todo ANTES de que ninguno escriba; el primero termina y verifica con éxito, y después la escritura del otro lo contradice: no se garantiza detectarlo', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const planA = await planOf(fs, INSTANCE_A)
  const planB = await planOf(fs, INSTANCE_B)
  let aFinished!: () => void
  const aDone = new Promise<void>(resolve => (aFinished = resolve))
  const arrived = barrierAtManifestWrite(fs, release => release())
  // B holds its write until A has finished completely
  const barrier = fs.hook
  fs.hook = async event => {
    if (event.process === 'B' && event.op === 'writeAtomic' && event.path === MANIFEST_PATH && event.boundary === 'open') await barrier?.(event).then(() => aDone)
    else await barrier?.(event)
  }
  const a = go(fs, planA, { locks: memoryLocks(), newAttemptId: counter(1000) }, 'A').then(result => (aFinished(), result))
  const b = go(fs, planB, { locks: memoryLocks(), newAttemptId: counter(2000) }, 'B')
  const [x, y] = await Promise.all([a, b])
  fs.hook = undefined
  assert.equal(arrived.size, 2, 'both were past every check when the first write began')

  // A verified successfully, and B's later write contradicts it: both say "migrated" about what each read at its moment
  assert.equal(done(x).status, 'migrated')
  assert.equal(done(y).status, 'migrated')
  const manifest = classifyManifest(fs.bytes(MANIFEST_PATH))
  assert.equal(manifest.kind === 'v2' && manifest.manifest.instanceId, INSTANCE_B, 'the last write wins')
  // A's claim is contradicted: its plan no longer matches the folder (what a later reopening would show as another instance)
  assert.notEqual(await sha256(fs.bytes(MANIFEST_PATH) as Uint8Array), planA.expected.manifestDigest)
  // But nothing was lost: every backup of both attempts holds the original, and the folder is coherent
  await assertMigrated(fs, v1Text())
  assert.equal(filesOf(fs, '.bak').length, 2, 'one backup per migrator, none overwritten')
})

test('E16 · SIN cerrojo común, otra carrera: el segundo escribe ANTES de que el primero verifique; el primero lee bytes que no son los suyos y devuelve «conflict», nunca «migrated»', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const planA = await planOf(fs, INSTANCE_A)
  const planB = await planOf(fs, INSTANCE_B)
  let aWrote!: () => void
  let bWrote!: () => void
  const aAck = new Promise<void>(resolve => (aWrote = resolve))
  const bAck = new Promise<void>(resolve => (bWrote = resolve))
  let aAcked = false
  fs.hook = async event => {
    const manifestWrite = event.op === 'writeAtomic' && event.path === MANIFEST_PATH
    if (event.process === 'B' && manifestWrite && event.boundary === 'open') await aAck
    if (event.process === 'A' && aAcked) await bAck
    if (manifestWrite && event.boundary === 'ack') {
      if (event.process === 'A') {
        aAcked = true
        aWrote()
      } else bWrote()
    }
  }
  const [x, y] = await Promise.all([go(fs, planA, { locks: memoryLocks(), newAttemptId: counter(1000) }, 'A'), go(fs, planB, { locks: memoryLocks(), newAttemptId: counter(2000) }, 'B')])
  fs.hook = undefined
  assert.equal(failed(x).status, 'conflict')
  assert.equal(done(y).status, 'migrated')
  const manifest = classifyManifest(fs.bytes(MANIFEST_PATH))
  assert.equal(manifest.kind === 'v2' && manifest.manifest.instanceId, INSTANCE_B)
  await assertMigrated(fs, v1Text())
})

// ---- It only ever writes what it says ------------------------------------------------------------------------------------------------------

test('garantía de no destruir: createIfAbsent solo bajo recovery/manifest/<migrationId>/ y unifc.json.v1, writeAtomic solo unifc.json, nada existente cambia ni desaparece y recovery/ solo crece', async () => {
  const scenarios: [string, () => Promise<{ fs: SimFs; plan: MigrationPlan }>][] = [
    ['formato 1', async () => {
      const fs = await folder({ versions: ['IFC uno', 'IFC dos'] })
      return { fs, plan: await planOf(fs) }
    }],
    ['vacío con copias', async () => {
      const { fs } = await migratedThenEmptied()
      return { fs, plan: await planOf(fs, INSTANCE_B) }
    }],
  ]
  for (const [name, make] of scenarios) {
    const { fs, plan } = await make()
    const inner = fs.adapter('migrate')
    const creates: string[] = []
    const atomics: string[] = []
    const spy: StorageAdapter = {
      ...inner,
      createIfAbsent: (path, content) => (creates.push(path), inner.createIfAbsent(path, content)),
      writeAtomic: (path, content) => (atomics.push(path), inner.writeAtomic(path, content)),
    }
    const before = fs.digest()
    done(await migrate(spy, plan, { confirmed: plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(1000) }))
    assert.deepEqual(atomics, [MANIFEST_PATH], name)
    assert.ok(creates.length >= 3 && creates.every(path => path === READABLE_COPY_PATH || path.startsWith(`${MIGRATION_ROOT}/${plan.migrationId}/`)), `${name}: ${creates.join()}`)
    const after = fs.digest()
    // Everything that existed is still there, unchanged, except the manifest
    for (const [path, digest] of Object.entries(before)) if (path !== MANIFEST_PATH) assert.equal(after[path], digest, `${name}: ${path}`)
    assert.ok(Object.keys(after).length > Object.keys(before).length, `${name}: it only grew`)
  }
})

test('ninguna ejecución incompleta se anuncia como migración confirmada: tras cualquier fallo inyectado, «migrated» implica manifiesto exacto y ambas copias verificadas', async () => {
  const rules = [
    { op: 'createIfAbsent', boundary: 'close', action: 'io' },
    { op: 'createIfAbsent', boundary: 'ack', action: 'io' },
    { op: 'writeAtomic', boundary: 'close', action: 'io' },
    { op: 'writeAtomic', boundary: 'ack', action: 'io' },
    { op: 'read', action: 'io' },
    { op: 'size', action: 'denied' },
    { op: 'list', action: 'denied' },
  ] as const
  for (const rule of rules) {
    for (const nth of [1, 2, 3, 4, 6, 9]) {
      const fs = await folder({ versions: ['IFC uno'] })
      const plan = await planOf(fs)
      fs.rules.push({ ...rule, nth })
      const result = await go(fs, plan)
      fs.rules.length = 0
      if (result.ok) await assertMigrated(fs, v1Text())
      else assert.ok(result.status !== ('migrated' as string))
    }
  }
})

test('un unifc.json.v1 VACÍO (lo que deja un corte al crearlo) no es un conflicto: se rellena sin perder nada, y es la única escritura sobre un archivo existente que no es el manifiesto', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  fs.seed(READABLE_COPY_PATH, '')
  // An empty copy is not a candidate backup: it is ignored and noted, and it does not make the diagnosis ambiguous
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.equal(scan.candidates.length, 0)
  assert.ok(scan.notes.some(note => note.includes(READABLE_COPY_PATH) && note.includes('empty')))

  const inner = fs.adapter('migrate')
  const atomics: string[] = []
  const spy: StorageAdapter = { ...inner, writeAtomic: (path, content) => (atomics.push(path), inner.writeAtomic(path, content)) }
  done(await migrate(spy, plan, { confirmed: plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(1000) }))
  assert.deepEqual(atomics, [READABLE_COPY_PATH, MANIFEST_PATH], 'the empty copy is filled, then the manifest is replaced: nothing else')
  await assertMigrated(fs, v1Text())

  // A copy WITH content that differs is still a conflict, never filled over
  const conflict = await folder({ versions: ['IFC uno'] })
  const conflictPlan = await planOf(conflict)
  conflict.seed(READABLE_COPY_PATH, v1Text('2020-01-01T00:00:00.000Z'))
  assert.equal(failed(await go(conflict, conflictPlan)).status, 'backup-conflict')
  assert.equal(conflict.text(READABLE_COPY_PATH), v1Text('2020-01-01T00:00:00.000Z'))
  // ... and one that is not even a manifest is a backup nobody can trust: ambiguous, never filled over
  const garbage = await folder({ versions: ['IFC uno'] })
  const garbagePlan = await planOf(garbage)
  garbage.seed(READABLE_COPY_PATH, 'x')
  assert.equal(failed(await go(garbage, garbagePlan)).status, 'ambiguous-backups')
  assert.equal(garbage.text(READABLE_COPY_PATH), 'x')
})

// ---- Second audit of PR #89: one attempt for a pair, journals that verify, and a policy about backups that cannot be trusted -----------------

// The journal and the backup of an attempt are a pair named with ONE identity
function attemptsOf(fs: SimFs) {
  return {
    journals: filesOf(fs, '.json').filter(path => /\/plan\./.test(path)),
    backups: filesOf(fs, '.bak'),
    results: filesOf(fs, '.json').filter(path => /\/result\./.test(path)),
  }
}
const idOf = (path: string) => /\.([0-9a-f]{32})\.(?:json|bak)$/.exec(path)?.[1]

// An intact plan with something changed and its id derived again from its own bytes
async function planWith(plan: MigrationPlan, patch: (copy: MigrationPlan) => void): Promise<MigrationPlan> {
  const copy = JSON.parse(JSON.stringify(plan)) as MigrationPlan
  patch(copy)
  const { migrationId: _old, ...rest } = copy
  return { ...rest, migrationId: await sha256(canonicalBytes(rest)) }
}

test('E14 · el diario y el respaldo de un intento son una PAREJA con UNA identidad (plan.<intento>.json y manifest-v1.<intento>.bak), y el resultado es del mismo intento', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  done(await go(fs, plan, { newAttemptId: counter(1000) }))
  const { journals, backups, results } = attemptsOf(fs)
  assert.equal(journals.length, 1)
  assert.equal(backups.length, 1)
  assert.equal(results.length, 1)
  assert.equal(idOf(journals[0]), idOf(backups[0]))
  assert.equal(idOf(results[0]), idOf(backups[0]))
  assert.equal(idOf(backups[0]), hex(1001), 'ONE identity was drawn for the three, not one per file')
})

test('E14 · si el nombre de un intento ya existe se toma OTRA identidad para la pareja entera, sin tocar lo que había', async () => {
  // The journal name is taken
  {
    const fs = await folder({ versions: ['IFC uno'] })
    const plan = await planOf(fs)
    const taken = `${MIGRATION_ROOT}/${plan.migrationId}/plan.${hex(1001)}.json`
    fs.seed(taken, '')
    const before = fs.text(taken)
    done(await go(fs, plan, { newAttemptId: counter(1000) }))
    assert.equal(fs.text(taken), before, 'the existing file was not written over')
    assert.equal(idOf(attemptsOf(fs).backups[0]), hex(1002))
    assert.equal(idOf(attemptsOf(fs).journals.find(path => idOf(path) === hex(1002)) as string), hex(1002))
    await assertMigrated(fs, v1Text())
  }
  // The backup name is taken (an empty file: what a cut leaves): the journal already written for that identity stays, orphan, and a new pair is made
  {
    const fs = await folder({ versions: ['IFC uno'] })
    const plan = await planOf(fs)
    const taken = `${MIGRATION_ROOT}/${plan.migrationId}/manifest-v1.${hex(1001)}.bak`
    fs.seed(taken, '')
    done(await go(fs, plan, { newAttemptId: counter(1000) }))
    assert.equal(fs.text(taken), '')
    const { journals, backups } = attemptsOf(fs)
    assert.ok(journals.some(path => idOf(path) === hex(1001)), 'the journal of the abandoned identity is still there')
    assert.ok(backups.some(path => idOf(path) === hex(1002) && fs.text(path) === v1Text()))
    assert.equal((await scanManifestBackups(readOnly(fs.adapter()))).verdict, 'unique')
    await assertMigrated(fs, v1Text())
  }
})

test('E21 · ningún diario de OTRO intento valida un respaldo: sin el suyo, la copia es incompatible aunque el directorio tenga diarios íntegros', async () => {
  const { fs } = await migratedThenEmptied()
  const { journals, backups } = attemptsOf(fs)
  assert.equal(journals.length, 1)
  // A second, perfectly good backup of the same original under another attempt, whose own journal does not exist; the directory HAS an intact journal
  const dir = backups[0].slice(0, backups[0].lastIndexOf('/'))
  fs.seed(`${dir}/manifest-v1.${hex(90)}.bak`, v1Text())
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.equal(scan.verdict, 'ambiguous')
  const stray = scan.candidates.find(candidate => candidate.path.endsWith(`${hex(90)}.bak`))
  assert.equal(stray?.verdict, 'incompatible')
  assert.match(stray?.reason ?? '', /no journal of this attempt/)
  // The attempt that has its own journal is still compatible
  assert.equal(scan.candidates.find(candidate => candidate.path === backups[0])?.verdict, 'compatible')

  // A journal that belongs to ANOTHER plan, placed under the name of this attempt, does not vouch for it either
  const other = await otherOriginalPlan(fs, '2020-01-01T00:00:00.000Z')
  fs.seed(`${dir}/plan.${hex(90)}.json`, canonicalBytes({ format: 1, kind: 'manifest-migration-plan', migrationId: other.plan.migrationId, plan: other.plan }))
  const again = await scanManifestBackups(readOnly(fs.adapter()))
  assert.equal(again.verdict, 'ambiguous')
  assert.match(again.candidates.find(candidate => candidate.path.endsWith(`${hex(90)}.bak`))?.reason ?? '', /migration id is not the directory's/)
})

test('E21 · varios intentos del MISMO plan (reintentos tras cortes): cada copia con su propio diario íntegro, y juntas son una fuente única', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  // Three attempts at the same plan: the first two are cut when the manifest is about to be replaced
  for (const start of [1000, 2000]) {
    fs.rules.push({ op: 'writeAtomic', path: MANIFEST_PATH, boundary: 'open', action: 'crash' })
    await assert.rejects(go(fs, plan, { newAttemptId: counter(start) }))
    fs.restart()
    fs.rules.length = 0
  }
  done(await go(fs, plan, { newAttemptId: counter(3000) }))
  const { journals, backups } = attemptsOf(fs)
  assert.deepEqual([journals.length, backups.length], [3, 3])
  assert.deepEqual(journals.map(idOf).sort(), backups.map(idOf).sort())
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.deepEqual([scan.verdict, scan.candidates.filter(candidate => candidate.origin === 'recovery-backup').length], ['unique', 3])
  fs.corrupt(MANIFEST_PATH, 'empty')
  const restore = await planOf(fs, INSTANCE_B)
  assert.equal(restore.source.origin, 'backup')
})

test('E15 · interrupción entre crear el diario y crear el respaldo (y durante cada uno): queda un diario huérfano o un archivo vacío, nada bloquea, y el reintento termina', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  // The backup file is being created when the process dies
  fs.rules.push({ op: 'createIfAbsent', path: /\.bak$/, boundary: 'open', action: 'crash' })
  await assert.rejects(go(fs, plan, { newAttemptId: counter(1000) }))
  fs.restart()
  fs.rules.length = 0
  const left = attemptsOf(fs)
  assert.equal(left.journals.length, 1, 'the journal was written and verified before the backup was started')
  assert.ok(left.backups.every(path => fs.text(path) === ''), 'whatever exists of the backup is an empty file')
  assert.equal(fs.text(MANIFEST_PATH), v1Text(), 'the manifest was not touched')

  // An orphan journal and an empty backup are NOT backups and block nothing
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.notEqual(scan.verdict, 'ambiguous', scan.notes.join('; '))
  assert.equal(scan.candidates.filter(candidate => candidate.origin === 'recovery-backup').length, 0)
  done(await go(fs, plan, { newAttemptId: counter(2000) }))
  await assertMigrated(fs, v1Text())
  assert.equal(attemptsOf(fs).journals.length, 2, 'the orphan journal is kept: nothing is deleted')
})

test('E21 · un diario cuyo plan no verifica criptográficamente NO es una fuente: manifiesto vacío, un único .bak válido y un diario con el digest correcto pero el plan editado, parcial o incoherente', async () => {
  const original = v1Text()
  const digest = await sha256(bytes(original))
  const dir = 'a'.repeat(64)
  const real = await planOf(await folder({ manifest: original }))
  const intactElsewhere = await planWith(real, copy => void (copy.instanceId = INSTANCE_B))
  const journals: [string, string, unknown][] = [
    ['plan parcial con el digest correcto', dir, { migrationId: dir, source: { digest } }],
    ['plan con el digest y el tamaño pero sin el resto', dir, { migrationId: dir, source: { digest, size: original.length } }],
    ['plan íntegro de otro migrationId (no es el del directorio)', dir, real],
    ['plan editado: otro instanceId con el mismo migrationId', dir, { ...real, migrationId: dir, instanceId: INSTANCE_B }],
    ['plan editado con el migrationId del directorio y todo lo demás de un plan real', dir, { ...intactElsewhere, migrationId: dir }],
    ['plan sin la vista previa', dir, (({ preview: _p, ...rest }) => rest)(real as unknown as Record<string, unknown>)],
    ['plan con un campo de más', dir, { ...real, extra: 1 }],
  ]
  for (const [name, directory, plan] of journals) {
    const fs = await folder({ manifest: '' })
    fs.seed(`${MIGRATION_ROOT}/${dir}/manifest-v1.${hex(5)}.bak`, original)
    fs.seed(`${MIGRATION_ROOT}/${dir}/plan.${hex(5)}.json`, canonicalBytes({ format: 1, kind: 'manifest-migration-plan', migrationId: directory, plan }))
    const scan = await scanManifestBackups(readOnly(fs.adapter()))
    assert.equal(scan.verdict, 'ambiguous', `${name}: ${scan.notes.join('; ')}`)
    assert.equal(scan.source, null, name)
    const refused = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_B })
    assert.equal(!refused.ok && refused.refusals.some(item => item.code === 'ambiguous-backups'), true, name)
    // A restoration cannot be made from it, with any plan
    const before = fs.digest()
    const attempt = failed(await go(fs, real))
    assert.ok(['stale-plan', 'ambiguous-backups', 'invalid-plan'].includes(attempt.status), `${name}: ${attempt.status}`)
    assert.deepEqual(fs.digest(), before, name)
  }
  // The same backup with an intact journal of its own IS a source: the check is not just strict, it is exact
  const good = await folder({ manifest: '' })
  const intact = await planWith(real, copy => void (copy.source.origin = 'current'))
  plantAttempt(good, intact, original, hex(5))
  const scan = await scanManifestBackups(readOnly(good.adapter()))
  assert.equal(scan.verdict, 'unique')
  assert.equal(scan.source?.digest, digest)
})

test('E21 · un diario íntegro cuyo original declarado (digest o tamaño) no es el de SU copia: la copia es incompatible', async () => {
  const original = v1Text()
  const real = await planOf(await folder({ manifest: original }))
  const other = v1Text('2020-01-01T00:00:00.000Z')
  const variants: [string, MigrationPlan, string][] = [
    ['otro digest', await planWith(real, copy => void (copy.source.digest = 'b'.repeat(64))), original],
    ['otro tamaño', await planWith(real, copy => void (copy.source.size = real.source.size + 1)), original],
    ['otro original en la copia', real, other],
  ]
  for (const [name, plan, content] of variants) {
    const fs = await folder({ manifest: '' })
    plantAttempt(fs, plan, content, hex(7))
    const scan = await scanManifestBackups(readOnly(fs.adapter()))
    assert.equal(scan.verdict, 'ambiguous', `${name}: ${scan.notes.join('; ')}`)
    assert.match(scan.candidates[0].reason ?? '', /declares another original/, name)
  }
})

test('E14 · el diario que escribe migrate es íntegro y vale para SU copia: la pareja pasa la misma comprobación que usa la restauración', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  done(await go(fs, plan))
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  const own = scan.candidates.find(candidate => candidate.origin === 'recovery-backup')
  assert.deepEqual([own?.verdict, own?.reason, scan.verdict], ['compatible', null, 'unique'])
})

// ---- Backups that already exist and cannot be trusted ------------------------------------------------------------------------------------------

test('E14 · con un manifiesto v1 válido y un respaldo previo NO vacío sin diario válido: no se migra (ambiguous-backups), antes de tocar el manifiesto, y un plan anterior tampoco se aplica', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const early = await planOf(fs)
  // A non-empty backup that nobody can vouch for appears under recovery/manifest/
  fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/manifest-v1.${hex(80)}.bak`, v1Text('2019-01-01T00:00:00.000Z'))
  const scan = await scanManifestBackups(readOnly(fs.adapter()))
  assert.equal(scan.verdict, 'ambiguous')

  const refused = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_A })
  assert.equal(!refused.ok && refused.refusals.some(item => item.code === 'ambiguous-backups'), true)

  const digest = fs.digest()
  const mark = fs.trace.length
  assert.equal(failed(await go(fs, early)).status, 'ambiguous-backups')
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), digest, 'nothing was written, chosen or removed')

  // Later the manifest is lost: it is still not restorable, and it is known now
  fs.corrupt(MANIFEST_PATH, 'empty')
  const lost = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_A })
  assert.equal(!lost.ok && lost.refusals.some(item => item.code === 'ambiguous-backups'), true)
})

test('E14 · el mismo rechazo con un respaldo previo que no se puede leer, que no es un manifiesto, o con una copia legible que no lo es; los vacíos de un corte no cuentan', async () => {
  const cases: [string, (fs: SimFs) => void, boolean][] = [
    ['no se puede leer', fs => {
      fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/manifest-v1.${hex(80)}.bak`, v1Text())
      fs.rules.push({ op: 'read', path: /\.bak$/, action: 'denied', repeat: true })
    }, true],
    ['no es un manifiesto', fs => fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/manifest-v1.${hex(80)}.bak`, 'basura'), true],
    ['es un formato 2', fs => fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/manifest-v1.${hex(80)}.bak`, encodeManifestV2({ createdAt: CREATED, instanceId: INSTANCE_B, projectId: PROJECT })), true],
    ['la copia legible no es un manifiesto', fs => fs.seed(READABLE_COPY_PATH, 'basura'), true],
    ['vacío en recovery/ (un corte)', fs => fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/manifest-v1.${hex(80)}.bak`, ''), false],
    ['diario vacío en recovery/ (un corte)', fs => fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/plan.${hex(80)}.json`, ''), false],
    ['copia legible vacía (un corte)', fs => fs.seed(READABLE_COPY_PATH, ''), false],
    ['diario sin copia (un corte)', async fs => {
      const other = await otherOriginalPlan(fs, CREATED)
      fs.seed(`${MIGRATION_ROOT}/${other.plan.migrationId}/plan.${hex(81)}.json`, canonicalBytes({ format: 1, kind: 'manifest-migration-plan', migrationId: other.plan.migrationId, plan: other.plan }))
    }, false],
    ['archivos ajenos en recovery/', fs => fs.seed(`${MIGRATION_ROOT}/notas.txt`, 'x'), false],
  ]
  for (const [name, arrange, blocks] of cases) {
    const fs = await folder({ versions: ['IFC uno'] })
    await arrange(fs)
    const planned = await planMigration(await gather(fs), { newInstanceId: () => INSTANCE_A })
    if (blocks) assert.equal(!planned.ok && planned.refusals.some(item => item.code === 'ambiguous-backups' || item.code === 'incomplete'), true, name)
    else assert.ok(planned.ok, `${name}: ${JSON.stringify(planned).slice(0, 200)}`)
  }
})

test('E14 · tras migrar, un respaldo no vacío incompatible que aparece después impide anunciar «already-applied»: ambiguous-backups, sin escribir nada', async () => {
  const fs = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(fs)
  done(await go(fs, plan))
  assert.equal(done(await go(fs, plan)).status, 'already-applied')
  fs.seed(`${MIGRATION_ROOT}/${'b'.repeat(64)}/manifest-v1.${hex(80)}.bak`, 'basura')
  const digest = fs.digest()
  const mark = fs.trace.length
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'ambiguous-backups')
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), digest)
})

test('E15 · tras cualquier corte, el estado de los respaldos que dejan los propios cortes NUNCA es ambiguo (solo huérfanos y vacíos), y siempre se puede reintentar', async () => {
  const template = await folder({ versions: ['IFC uno'] })
  const plan = await planOf(template)
  const boundaries = await forEachCrashPoint(
    () => cloneFs(template),
    adapter => migrate(adapter, plan, { confirmed: plan.migrationId, locks: memoryLocks(), newAttemptId: counter(1000) }),
    async (fs, at) => {
      const scan = await scanManifestBackups(readOnly(fs.adapter()))
      assert.notEqual(scan.verdict, 'ambiguous', `@${at.index} ${at.op}/${at.boundary} ${at.path}: ${scan.notes.join('; ')}`)
      assert.equal(scan.complete, true)
      // A second cut, in the retry, leaves it just as sane
      const result = await migrate(fs.adapter('retry'), plan, { confirmed: plan.migrationId, locks: sharedMemoryLocks(), newAttemptId: counter(3000) })
      assert.ok(result.ok, `@${at.index}: ${JSON.stringify(result).slice(0, 200)}`)
      assert.equal((await scanManifestBackups(readOnly(fs.adapter()))).verdict, 'unique')
    }
  )
  assert.ok(boundaries.length > 50)
})
