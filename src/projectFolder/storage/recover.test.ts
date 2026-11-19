import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blobDirectory, createBlobStore } from './blobStore.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { SLOT_FILES, commitDirectory, encodeCommit, encodeSlot, type CommitV1 } from './commitFormat.ts'
import type { StorageAdapter } from './contract.ts'
import { sharedMemoryLocks } from './locks.ts'
import { READ_ONLY_MEMBERS, readOnly, type ReadOnlyStorage } from './readOnly.ts'
import { RECOVER_REPORT_FORMAT, recover, type RecoverOptions, type RecoverReport } from './recover.ts'
import { sha256 } from './sha256.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = 'OtroProyecto000000000'
const bytes = (text: string) => new TextEncoder().encode(text)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']

function counter(start = 0) {
  let n = start
  return { next: () => hex(++n) }
}

function setup(fs: SimFs, start = 0) {
  const ids = counter(start)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: ids.next })
  return { adapter, blobs, version: createVersionStore(adapter, { blobs, locks, newAttemptId: ids.next, appVersion: 'test' }) }
}

// A folder with these versions saved one after the other, through the real save
async function history(texts: string[], projectId = PROJECT) {
  const fs = new SimFs()
  const s = setup(fs)
  const results = []
  for (const text of texts) {
    const result = await s.version.save({ projectId, bytes: bytes(text) })
    assert.ok(result.ok, `${text}: ${JSON.stringify(result).slice(0, 200)}`)
    results.push(result)
  }
  return { fs, s, results }
}

async function run(fs: SimFs, options: RecoverOptions = {}): Promise<RecoverReport> {
  const result = await recover(readOnly(fs.adapter('recover')), options)
  assert.ok(result.ok, JSON.stringify(result))
  return result.report
}

// `recover` and `readHead` are two implementations of the same reading of HEAD: they must say the same thing
async function agree(fs: SimFs, report: RecoverReport, projectId?: string) {
  const head = await setup(fs, 9000).version.readHead(projectId === undefined ? {} : { projectId })
  assert.equal(report.head.state, head.state, `state (${JSON.stringify(report.head)})`)
  if (head.state === 'unknown') {
    assert.equal(report.head.reason, head.reason)
    assert.equal(report.head.problem, head.problem ?? null)
  }
  if (head.state === 'official') {
    assert.equal(report.head.generation, head.generation)
    assert.equal(report.head.commitId, head.commitId)
    assert.deepEqual(report.head.pending.map(item => item.id), head.pending.map(item => item.id))
  }
}

const blobFile = (fs: SimFs, text: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === text)[0]
const commitFile = (fs: SimFs, generation: number) => Object.keys(fs.state()).find(key => key.startsWith(`commits/${String(generation).padStart(10, '0')}-`) && key.endsWith('.json')) as string
const removeFile = (fs: SimFs, path: string) => assert.ok(fs.files.delete(path), `${path} existed`)
const noWrites = (fs: SimFs, from = 0) => assert.equal(fs.trace.slice(from).filter(event => writeBoundaries.includes(event.boundary)).length, 0, 'no write boundary was reached')
const findingCodes = (report: RecoverReport) => report.findings.map(finding => finding.code)

// ---- D27 · the read-only contract ---------------------------------------------------------------------------------------------

test('D27 · readOnly: un objeto nuevo, congelado, con exactamente cinco miembros; escribir no existe ni en tipos ni en ejecución', () => {
  const full: StorageAdapter = new SimFs().adapter()
  const view = readOnly(full)
  assert.deepEqual(Object.keys(view).sort(), [...READ_ONLY_MEMBERS].sort())
  assert.deepEqual(Object.keys(view).sort(), ['capabilities', 'exists', 'list', 'read', 'size'])
  assert.ok(Object.isFrozen(view))
  assert.notEqual(view as unknown, full as unknown)
  assert.equal(Object.getPrototypeOf(view), Object.prototype)
  assert.equal((view as unknown as Record<string, unknown>).writeAtomic, undefined)
  assert.equal((view as unknown as Record<string, unknown>).createIfAbsent, undefined)
  // @ts-expect-error a ReadOnlyStorage has no writeAtomic
  assert.equal(typeof view.writeAtomic, 'undefined')
  // @ts-expect-error a ReadOnlyStorage has no createIfAbsent
  assert.equal(typeof view.createIfAbsent, 'undefined')
  assert.throws(() => {
    ;(view as unknown as Record<string, unknown>).writeAtomic = () => 1
  }, TypeError)
})

test('D27 · detrás de readOnly, un adaptador cuyas escrituras lanzan nunca es llamado, ni con la carpeta dañada', async () => {
  const { fs } = await history(['uno', 'dos'])
  fs.corrupt(blobFile(fs, 'dos'), { flip: 0 })
  const inner = fs.adapter()
  let calls = 0
  const trap = (): never => {
    calls++
    throw new Error('a write was attempted')
  }
  const spy = { ...inner, writeAtomic: trap, createIfAbsent: trap } as unknown as StorageAdapter
  const result = await recover(readOnly(spy))
  assert.ok(result.ok)
  assert.equal(calls, 0)
  // Even handed the full adapter, recover only uses the five read members: it type-checks with the narrower contract
  const narrow: ReadOnlyStorage = inner
  assert.ok((await recover(narrow)).ok)
  assert.equal(calls, 0)
})

// ---- D01 · a clean folder ------------------------------------------------------------------------------------------------------

test('D01 · carpeta limpia (1, 2 y 10 versiones): todo recuperable, sin errores, nada cambia, ninguna frontera de escritura', async () => {
  for (const n of [1, 2, 10]) {
    const { fs } = await history(Array.from({ length: n }, (_, i) => `IFC ${i + 1}`))
    const before = fs.digest()
    const mark = fs.trace.length
    const report = await run(fs)
    assert.equal(report.format, RECOVER_REPORT_FORMAT)
    assert.equal(report.complete, true)
    assert.equal(report.chainVerified, true)
    assert.equal(report.projectId, PROJECT)
    assert.equal(report.head.state, 'official')
    assert.equal(report.head.generation, n)
    assert.deepEqual(report.recoverable.map(version => version.generation), Array.from({ length: n }, (_, i) => i + 1))
    assert.ok(report.versions.every(version => version.chain === 'intact' && version.blob === 'ok' && version.brokenAt === null))
    assert.equal(report.ambiguous, false)
    assert.deepEqual([report.candidate?.generation, report.candidate?.isOfficial, report.candidate?.newerUnverifiable], [n, true, 0])
    assert.equal(report.findings.filter(finding => finding.severity === 'error').length, 0)
    assert.deepEqual(report.orphans, { blobs: [], commits: [] })
    assert.deepEqual(fs.digest(), before)
    noWrites(fs, mark)
    await agree(fs, report, PROJECT)
  }
})

test('D01 · carpeta vacía: «none», nada recuperable, sin candidata', async () => {
  const fs = new SimFs()
  const report = await run(fs)
  assert.equal(report.head.state, 'none')
  assert.deepEqual([report.complete, report.recoverable.length, report.candidate, report.ambiguous, report.projectId], [true, 0, null, false, null])
  await agree(fs, report)
})

// ---- D02 · never writes --------------------------------------------------------------------------------------------------------

test('D02 · en una batería de escenarios dañados, el digest es idéntico antes y después y no hay ninguna frontera de escritura', async () => {
  const scenarios: [string, (fs: SimFs) => void][] = [
    ['hueco vacío', fs => fs.corrupt(SLOT_FILES.b, 'empty')],
    ['hueco dañado', fs => fs.corrupt(SLOT_FILES.b, { flip: 3 })],
    ['commit corrupto', fs => fs.corrupt(commitFile(fs, 2), { flip: 5 })],
    ['blob corrupto', fs => fs.corrupt(blobFile(fs, 'dos'), { flip: 0 })],
    ['blob ausente', fs => removeFile(fs, blobFile(fs, 'dos'))],
    ['extra', fs => fs.seed('commits/notas.txt', 'ajeno')],
  ]
  for (const [name, damage] of scenarios) {
    const { fs } = await history(['uno', 'dos'])
    damage(fs)
    const before = fs.digest()
    const mark = fs.trace.length
    const report = await run(fs)
    assert.ok(report.findings.length > 0, name)
    assert.deepEqual(fs.digest(), before, name)
    noWrites(fs, mark)
  }
})

// ---- D03 · every kind of file × every damage ----------------------------------------------------------------------------------

test('D03 · hueco de HEAD: vacío es lo que deja un corte (el otro sigue oficial, el commit nuevo queda pendiente); con contenido ajeno, dañado', async () => {
  {
    const { fs } = await history(['uno', 'dos'])
    fs.corrupt(SLOT_FILES.b, 'empty')
    const report = await run(fs)
    assert.deepEqual([report.head.state, report.head.generation, report.head.pending.map(item => item.generation)], ['official', 1, [2]])
    assert.ok(findingCodes(report).includes('slot-empty') && findingCodes(report).includes('pending-commit'))
    await agree(fs, report)
  }
  for (const [name, damage] of [
    ['bit cambiado', (fs: SimFs) => fs.corrupt(SLOT_FILES.b, { flip: 3 })],
    ['truncado', (fs: SimFs) => fs.corrupt(SLOT_FILES.b, { truncate: 10 })],
    ['sobredimensionado', (fs: SimFs) => fs.seed(SLOT_FILES.b, new Uint8Array(5000))],
    ['texto ajeno', (fs: SimFs) => fs.seed(SLOT_FILES.b, 'no soy un hueco')],
  ] as const) {
    const { fs } = await history(['uno', 'dos'])
    damage(fs)
    const report = await run(fs)
    assert.deepEqual([report.head.state, report.head.reason], ['unknown', 'damaged-slot'], name)
    assert.deepEqual(report.head.previous?.generation, 1, name)
    assert.ok(findingCodes(report).includes('slot-damaged'), name)
    await agree(fs, report)
  }
})

test('D03 · archivo de commit vacío, corrupto, truncado o sobredimensionado: el commit no cuenta, HEAD no se acepta, lo anterior sigue recuperable', async () => {
  for (const [name, damage] of [
    ['vacío', (fs: SimFs) => fs.corrupt(commitFile(fs, 2), 'empty')],
    ['bit cambiado', (fs: SimFs) => fs.corrupt(commitFile(fs, 2), { flip: 7 })],
    ['truncado', (fs: SimFs) => fs.corrupt(commitFile(fs, 2), { truncate: 20 })],
    ['sobredimensionado', (fs: SimFs) => fs.seed(commitFile(fs, 2), new Uint8Array(20000))],
  ] as const) {
    const { fs } = await history(['uno', 'dos'])
    damage(fs)
    const report = await run(fs)
    assert.deepEqual([report.head.state, report.head.reason, report.head.problem], ['unknown', 'newest-unverifiable', 'commit-corrupt'], name)
    assert.deepEqual(report.recoverable.map(version => version.generation), [1], name)
    assert.equal(report.commits.find(commit => commit.generation === 2)?.status, 'corrupt', name)
    assert.ok(findingCodes(report).includes('commit-corrupt'), name)
    assert.equal(report.candidate?.generation, 1, name)
    assert.equal(report.candidate?.isOfficial, false, name)
    await agree(fs, report)
  }
})

test('D03 · archivo de commit ausente (directorio sin intentos): «commit-missing»', async () => {
  const { fs } = await history(['uno', 'dos'])
  removeFile(fs, commitFile(fs, 2))
  const report = await run(fs)
  assert.deepEqual([report.head.reason, report.head.problem], ['newest-unverifiable', 'commit-missing'])
  assert.equal(report.commits.find(commit => commit.generation === 2)?.status, 'missing')
  assert.deepEqual(report.recoverable.map(version => version.generation), [1])
  await agree(fs, report)
})

test('D03 · blob ausente, vacío, truncado, cambiado o sobredimensionado: «blob-missing» y «blob-corrupt», sin confundirlos', async () => {
  {
    const { fs } = await history(['uno', 'dos'])
    removeFile(fs, blobFile(fs, 'dos'))
    const report = await run(fs)
    assert.deepEqual([report.head.reason, report.head.problem], ['newest-unverifiable', 'blob-missing'])
    assert.equal(report.versions[1].blob, 'missing')
    await agree(fs, report)
  }
  for (const [name, damage] of [
    ['vacío', (fs: SimFs) => fs.corrupt(blobFile(fs, 'dos'), 'empty')],
    ['truncado', (fs: SimFs) => fs.corrupt(blobFile(fs, 'dos'), { truncate: 1 })],
    ['bit cambiado', (fs: SimFs) => fs.corrupt(blobFile(fs, 'dos'), { flip: 0 })],
    ['sobredimensionado', (fs: SimFs) => fs.seed(blobFile(fs, 'dos'), new Uint8Array(1000))],
  ] as const) {
    const { fs } = await history(['uno', 'dos'])
    damage(fs)
    const report = await run(fs)
    assert.deepEqual([report.head.reason, report.head.problem], ['newest-unverifiable', 'blob-corrupt'], name)
    assert.equal(report.versions[1].blob, 'corrupt', name)
    assert.deepEqual(report.recoverable.map(version => version.generation), [1], name)
    await agree(fs, report)
  }
})

test('D03 · blob mayor que el límite: «blob-too-large» sin leerlo (la referencia lo dice, no el disco)', async () => {
  const { fs } = await history(['uno', 'dos y algo más'])
  const mark = fs.trace.length
  const report = await run(fs, { maxBlobBytes: 5 })
  assert.equal(report.versions[1].blob, 'too-large')
  assert.equal(report.versions[1].brokenAt?.problem, 'blob-too-large')
  // only 'uno' (3 bytes) fits in 5
  assert.deepEqual(report.recoverable.map(version => version.generation), [1])
  assert.equal(fs.trace.slice(mark).filter(event => event.op === 'read' && event.boundary === 'read' && /blobs\/.*\.bin$/.test(event.path) && event.path.includes(report.versions[1].ifc.hash)).length, 0)
})

test('D03 · formato futuro, otro proyecto en un hueco y entradas ajenas', async () => {
  {
    const { fs } = await history(['uno', 'dos'])
    const current = JSON.parse(fs.text(SLOT_FILES.b) as string)
    fs.seed(SLOT_FILES.b, canonicalBytes({ ...current, format: 2 }))
    const report = await run(fs)
    assert.deepEqual([report.head.state, report.head.reason], ['unknown', 'future-format'])
    await agree(fs, report)
  }
  {
    // Two valid slots of different projects
    const { fs } = await history(['uno', 'dos'])
    fs.seed(SLOT_FILES.a, (await encodeSlot({ projectId: OTHER, generation: 1, commit: 'a'.repeat(64) })).bytes)
    const report = await run(fs, { projectId: PROJECT })
    assert.deepEqual([report.head.state, report.head.reason], ['unknown', 'mixed-projects'])
    await agree(fs, report, PROJECT)
  }
  {
    const { fs } = await history(['uno'])
    const report = await run(fs, { projectId: OTHER })
    assert.deepEqual([report.head.state, report.head.reason], ['unknown', 'other-project'])
    await agree(fs, report, OTHER)
  }
  {
    const { fs } = await history(['uno'])
    fs.seed('commits/notas.txt', 'ajeno')
    fs.seed(`${blobDirectory('ab'.repeat(32))}/leeme.txt`, 'ajeno')
    fs.seed('blobs/zz/x.txt', 'ajeno')
    const report = await run(fs)
    assert.ok(report.unexpected.includes('commits/notas.txt') && report.unexpected.includes('blobs/zz'))
    assert.equal(report.head.state, 'official')
    assert.equal(report.complete, true)
  }
})

// ---- D04 · a broken link in the middle ---------------------------------------------------------------------------------------

test('D04 · blob de la generación 3 corrupto en una cadena de 5: 3, 4 y 5 no recuperables, 1 y 2 sí; HEAD sigue «official» pero la cadena no se da por válida', async () => {
  const { fs } = await history(['v1', 'v2', 'v3', 'v4', 'v5'])
  fs.corrupt(blobFile(fs, 'v3'), { flip: 0 })
  const report = await run(fs)
  assert.deepEqual([report.head.state, report.head.generation], ['official', 5])
  assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2])
  for (const version of report.versions.filter(version => version.generation >= 3)) {
    assert.equal(version.chain, 'broken')
    assert.deepEqual(version.brokenAt, { generation: 3, commitId: report.versions[2].commitId, problem: 'blob-corrupt' })
  }
  assert.equal(report.versions[3].blob, 'ok')
  assert.ok(findingCodes(report).includes('version-not-recoverable'))
  assert.deepEqual([report.candidate?.generation, report.candidate?.isOfficial, report.candidate?.newerUnverifiable], [2, false, 3])
})

test('D04 · commit de la generación 3 ausente o corrupto: la 4 y la 5 dependen de él', async () => {
  for (const [name, damage, problem] of [
    ['ausente', (fs: SimFs) => removeFile(fs, commitFile(fs, 3)), 'parent-missing'],
    ['corrupto', (fs: SimFs) => fs.corrupt(commitFile(fs, 3), { flip: 4 }), 'parent-corrupt'],
  ] as const) {
    const { fs } = await history(['v1', 'v2', 'v3', 'v4', 'v5'])
    damage(fs)
    const report = await run(fs)
    assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2], name)
    assert.deepEqual(report.versions.map(version => version.generation), [1, 2, 4, 5], name)
    assert.equal(report.versions[2].brokenAt?.problem, problem, name)
    assert.equal(report.versions[2].brokenAt?.generation, 3, name)
    assert.equal(report.versions[3].brokenAt?.problem, problem, name)
    assert.equal(report.head.state, 'official', name)
    await agree(fs, report)
  }
})

// ---- D05 · parent missing, gap, foreign project ------------------------------------------------------------------------------

const commitOf = (generation: number, parent: string | null, extra: Partial<CommitV1> = {}): CommitV1 => ({ format: 1, projectId: PROJECT, generation, parent, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'test', instanceId: null, clientId: null, ...extra })
async function plant(fs: SimFs, commit: CommitV1, n: number) {
  const encoded = await encodeCommit(commit)
  fs.seed(`${commitDirectory(commit.generation, encoded.id)}/${hex(n)}.json`, encoded.bytes)
  return encoded.id
}

test('D05 · padre ausente, generación no consecutiva y padre de otro proyecto', async () => {
  const { fs, results } = await history(['uno', 'dos'])
  const second = results[1]
  assert.ok(second.ok)
  // A commit whose parent exists but two generations below
  const gap = await plant(fs, commitOf(4, results[0].commitId), 7001)
  // A commit whose parent does not exist anywhere
  const orphan = await plant(fs, commitOf(9, 'd'.repeat(64)), 7002)
  // A commit whose parent is a valid commit of another project
  const foreignRoot = await plant(fs, commitOf(1, null, { projectId: OTHER }), 7003)
  const foreignChild = await plant(fs, commitOf(2, foreignRoot, { projectId: OTHER, appVersion: 'foreign-child' }), 7004)
  const report = await run(fs, { projectId: PROJECT })
  const of = (id: string) => report.versions.find(version => version.commitId === id)
  assert.deepEqual(of(gap)?.brokenAt, { generation: 4, commitId: gap, problem: 'generation-gap' })
  assert.deepEqual(of(orphan)?.brokenAt, { generation: 8, commitId: 'd'.repeat(64), problem: 'parent-missing' })
  assert.equal(of(foreignRoot), undefined, 'a commit of another project is not part of this project')
  assert.equal(of(foreignChild), undefined)
  assert.ok(findingCodes(report).includes('foreign-project'))
  assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2])
  // The same commit planted as a child of a foreign parent, inside the project
  const child = await plant(fs, commitOf(2, foreignRoot, { appVersion: 'mine-with-foreign-parent' }), 7005)
  const again = await run(fs, { projectId: PROJECT })
  assert.equal(again.versions.find(version => version.commitId === child)?.brokenAt?.problem, 'foreign-project')
})

// ---- D06 · forks ----------------------------------------------------------------------------------------------------------------

test('D06 · bifurcación en la punta: «fork», ambigua, sin candidata, ambas ramas listadas', async () => {
  const { fs, results } = await history(['uno', 'dos'])
  const rival = await plant(fs, commitOf(2, results[0].commitId, { appVersion: 'rival', ifc: results[1].ref }), 7001)
  const report = await run(fs)
  assert.deepEqual([report.head.state, report.head.reason], ['unknown', 'fork'])
  assert.equal(report.ambiguous, true)
  assert.equal(report.candidate, null)
  assert.deepEqual(report.forks.map(fork => [fork.kind, fork.commits.length]), [['same-generation', 2], ['same-parent', 2]])
  assert.ok(report.forks[0].commits.includes(rival) && report.forks[0].commits.includes(results[1].commitId))
  // The two branches are both recoverable, and nothing says which one to use
  assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2, 2])
  assert.ok(findingCodes(report).includes('ambiguous'))
  await agree(fs, report)
})

test('D06 · bifurcación en el pasado (HEAD no la ve, recover sí) y bifurcación de tres ramas', async () => {
  const { fs, results } = await history(['v1', 'v2', 'v3', 'v4'])
  await plant(fs, commitOf(2, results[0].commitId, { appVersion: 'rival' }), 7001)
  const past = await run(fs)
  assert.equal(past.head.state, 'official', 'readHead ignores generations below the official one')
  assert.equal(past.ambiguous, true)
  assert.equal(past.candidate, null)
  assert.equal(past.forks[0].generation, 2)
  await agree(fs, past)

  const three = await history(['uno', 'dos'])
  await plant(three.fs, commitOf(2, three.results[0].commitId, { appVersion: 'rival-1' }), 7001)
  await plant(three.fs, commitOf(2, three.results[0].commitId, { appVersion: 'rival-2' }), 7002)
  const report = await run(three.fs)
  assert.equal(report.forks.find(fork => fork.kind === 'same-generation')?.commits.length, 3)
  assert.equal(report.ambiguous, true)
  assert.equal(report.candidate, null)
})

test('D06 · dos génesis (dos commits de generación 1)', async () => {
  const { fs } = await history(['uno'])
  await plant(fs, commitOf(1, null, { appVersion: 'otro-genesis' }), 7001)
  const report = await run(fs)
  assert.equal(report.forks[0].kind, 'same-generation')
  assert.equal(report.candidate, null)
})

// ---- D07 · HEAD states ----------------------------------------------------------------------------------------------------------

test('D07 · sin ningún hueco pero con commits: «no-valid-head»; candidata solo si hay una única punta verificada', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  removeFile(fs, SLOT_FILES.a)
  removeFile(fs, SLOT_FILES.b)
  const report = await run(fs)
  assert.deepEqual([report.head.state, report.head.reason], ['unknown', 'no-valid-head'])
  assert.deepEqual([report.candidate?.generation, report.candidate?.isOfficial], [3, false])
  await agree(fs, report)

  // Incomplete or ambiguous: no candidate
  const forked = await history(['uno', 'dos'])
  removeFile(forked.fs, SLOT_FILES.a)
  removeFile(forked.fs, SLOT_FILES.b)
  await plant(forked.fs, commitOf(2, forked.results[0].commitId, { appVersion: 'rival' }), 7001)
  assert.equal((await run(forked.fs)).candidate, null)
})

test('D07 · primer guardado interrumpido: un commit de generación 1 y ningún hueco', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.a.json', boundary: 'open', action: 'crash' })
  await assert.rejects(s.version.save({ projectId: PROJECT, bytes: bytes('uno') }))
  fs.restart()
  fs.rules.length = 0
  const report = await run(fs)
  assert.equal(report.head.reason, 'no-valid-head')
  assert.ok(findingCodes(report).includes('first-save-unpublished'))
  assert.deepEqual([report.candidate?.generation, report.candidate?.isOfficial], [1, false])
  await agree(fs, report)
})

test('D07 · los dos huecos en la misma generación con commits distintos: «slots-disagree»; huecos vacíos y ausentes', async () => {
  const { fs, results } = await history(['uno', 'dos'])
  fs.seed(SLOT_FILES.a, (await encodeSlot({ projectId: PROJECT, generation: 2, commit: 'b'.repeat(64) })).bytes)
  const report = await run(fs)
  assert.equal(report.head.reason, 'slots-disagree')
  await agree(fs, report)

  const empty = await history(['uno'])
  empty.fs.corrupt(SLOT_FILES.a, 'empty')
  const emptyReport = await run(empty.fs)
  assert.deepEqual([emptyReport.head.state, emptyReport.head.reason], ['unknown', 'no-valid-head'])
  await agree(empty.fs, emptyReport)
  void results
})

// ---- D08 · pending and unknown outcomes -------------------------------------------------------------------------------------

test('D08 · commit pendiente (corte entre los pasos 4 y 5): informado como resultado desconocido, con lo que se sabe; no es una bifurcación', async () => {
  const fs = new SimFs()
  const s = setup(fs)
  assert.ok((await s.version.save({ projectId: PROJECT, bytes: bytes('uno') })).ok)
  fs.rules.push({ op: 'writeAtomic', path: 'HEAD.b.json', boundary: 'open', action: 'crash' })
  await assert.rejects(s.version.save({ projectId: PROJECT, bytes: bytes('dos') }))
  fs.restart()
  fs.rules.length = 0
  const before = fs.digest()
  const report = await run(fs)
  assert.deepEqual([report.head.state, report.head.generation, report.head.pending.map(item => item.generation)], ['official', 1, [2]])
  assert.equal(report.forks.length, 0)
  assert.equal(report.ambiguous, false)
  assert.ok(findingCodes(report).includes('pending-commit'))
  assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2])
  // The only tip is the pending commit: it is reported as the candidate, flagged as not published
  assert.deepEqual([report.candidate?.generation, report.candidate?.isOfficial], [2, false])
  assert.deepEqual(fs.digest(), before)
  await agree(fs, report)
})

// ---- D09 · orphans --------------------------------------------------------------------------------------------------------------

test('D09 · huérfanos: blob sin commit, commit fuera de la historia, intentos vacíos; se informan y no se tocan', async () => {
  const { fs, s } = await history(['uno', 'dos'])
  assert.ok((await s.blobs.put(bytes('nadie me usa'))).ok)
  // A second genesis: valid, outside the history of the official version, below its generation (HEAD does not see it)
  const stray = await plant(fs, commitOf(1, null, { appVersion: 'stray' }), 7001)
  const emptyAttempt = `${blobDirectory('a'.repeat(64))}/${hex(7002)}.bin`
  fs.seed(emptyAttempt, '')
  const emptyCommit = `${commitDirectory(3, 'f'.repeat(64))}/${hex(7003)}.json`
  fs.seed(emptyCommit, '')
  const before = fs.digest()
  const report = await run(fs)
  const strayBlob = await sha256(bytes('nadie me usa'))
  assert.ok(report.orphans.blobs.includes(strayBlob))
  assert.ok(report.orphans.blobs.includes('a'.repeat(64)))
  assert.deepEqual(report.orphans.commits.map(item => item.id), [stray])
  assert.ok(findingCodes(report).includes('orphan-blob') && findingCodes(report).includes('orphan-commit') && findingCodes(report).includes('ignored-attempt'))
  assert.equal(report.commits.find(commit => commit.id === 'f'.repeat(64))?.status, 'corrupt')
  assert.deepEqual(fs.digest(), before)
  await agree(fs, report)
})

// ---- D10 · permissions ---------------------------------------------------------------------------------------------------------

test('D10 · permiso denegado en list, size o read desde el principio: «complete:false», sin excepciones y sin llamarlo corrupción', async () => {
  for (const op of ['list', 'size', 'read'] as const) {
    const { fs } = await history(['uno', 'dos'])
    fs.rules.push({ op, action: 'denied', repeat: true })
    const result = await recover(readOnly(fs.adapter('recover')))
    assert.ok(result.ok, op)
    const report = result.report
    assert.equal(report.complete, false, op)
    assert.ok(findingCodes(report).includes('incomplete'), op)
    assert.equal(report.candidate, null, op)
    assert.ok(!findingCodes(report).some(code => code === 'commit-corrupt' || code === 'blob-corrupt' || code === 'slot-damaged'), `${op}: ${findingCodes(report).join()}`)
    assert.ok(!report.versions.some(version => version.blob === 'corrupt'), op)
  }
})

test('D10 · permiso perdido a mitad (a partir de la lectura n): lo no leído es «unreadable», nunca corrupción', async () => {
  let incompletes = 0
  for (const nth of [1, 2, 3, 5, 8, 13, 21, 34]) {
    const { fs } = await history(['v1', 'v2', 'v3'])
    fs.rules.push({ op: 'read', nth, repeat: true, action: 'denied' })
    const result = await recover(readOnly(fs.adapter('recover')))
    assert.ok(result.ok)
    const report = result.report
    if (!report.complete) incompletes++
    assert.ok(!findingCodes(report).some(code => code === 'commit-corrupt' || code === 'blob-corrupt' || code === 'slot-damaged'), `nth ${nth}: ${findingCodes(report).join()}`)
    if (!report.complete) assert.equal(report.candidate, null)
  }
  assert.ok(incompletes >= 3)
})

test('D10 · solo los blobs ilegibles: la cadena no se verifica, el diagnóstico es parcial y los commits sí se leen', async () => {
  const { fs } = await history(['uno', 'dos'])
  fs.rules.push({ op: 'read', path: /^blobs\//, action: 'io', repeat: true })
  const report = await run(fs)
  assert.equal(report.complete, false)
  assert.ok(report.versions.every(version => version.blob === 'unreadable' && version.chain === 'broken' && version.brokenAt?.problem === 'unreadable'))
  assert.equal(report.recoverable.length, 0)
  assert.equal(report.head.reason, 'unreadable')
  assert.equal(report.commits.filter(commit => commit.status === 'valid').length, 2)
})

test('D10 · errores de E/S al listar los commits o los blobs: sin excepciones', async () => {
  const { fs } = await history(['uno'])
  fs.rules.push({ op: 'list', path: 'commits', action: 'io', repeat: true })
  const report = await run(fs)
  assert.equal(report.complete, false)
  assert.equal(report.head.reason, 'unreadable')
  fs.rules.length = 0
  fs.rules.push({ op: 'list', path: 'blobs', action: 'denied', repeat: true })
  assert.equal((await run(fs)).complete, false)
})

// ---- D11 · long chains, dedupe, cancellation, progress -----------------------------------------------------------------------

// A history written straight into the simulated folder (fast): n commits over `distinct` different contents
async function seedHistory(n: number, distinct: number) {
  const fs = new SimFs()
  let parent: string | null = null
  const blobs: string[] = []
  for (let d = 0; d < distinct; d++) {
    const content = bytes(`contenido ${d} `.padEnd(40, 'x'))
    const hash = await sha256(content)
    fs.seed(`${blobDirectory(hash)}/${hex(100000 + d)}.bin`, content)
    blobs.push(hash)
  }
  let lastId = ''
  for (let g = 1; g <= n; g++) {
    const d = (g - 1) % distinct
    const content = bytes(`contenido ${d} `.padEnd(40, 'x'))
    const encoded: Awaited<ReturnType<typeof encodeCommit>> = await encodeCommit({ format: 1, projectId: PROJECT, generation: g, parent, ifc: { hash: blobs[d], size: content.length }, appVersion: 'seed', instanceId: null, clientId: null })
    fs.seed(`${commitDirectory(g, encoded.id)}/${hex(g)}.json`, encoded.bytes)
    parent = encoded.id
    lastId = encoded.id
  }
  fs.seed(n % 2 === 1 ? SLOT_FILES.a : SLOT_FILES.b, (await encodeSlot({ projectId: PROJECT, generation: n, commit: lastId })).bytes)
  return fs
}

test('D11 · 100 versiones con 10 contenidos distintos: cada blob distinto se lee una sola vez; todo recuperable', async () => {
  const fs = await seedHistory(100, 10)
  const mark = fs.trace.length
  const report = await run(fs)
  assert.equal(report.recoverable.length, 100)
  assert.equal(report.head.generation, 100)
  assert.equal(report.candidate?.isOfficial, true)
  const blobReads = fs.trace.slice(mark).filter(event => event.op === 'read' && event.boundary === 'read' && event.path.startsWith('blobs/'))
  assert.equal(blobReads.length, 10)
  assert.equal(new Set(blobReads.map(event => event.path)).size, 10)
  await agree(fs, report)
})

test('D11 · 1000 versiones: se verifican todas, sin escribir, y el informe es el mismo dos veces', async () => {
  const fs = await seedHistory(1000, 7)
  const before = fs.digest()
  const started = Date.now()
  const report = await run(fs)
  const elapsed = Date.now() - started
  assert.equal(report.recoverable.length, 1000)
  assert.ok(report.recoverable.every((version, index) => version.generation === index + 1))
  assert.deepEqual(fs.digest(), before)
  assert.equal((await run(fs)).fingerprint, report.fingerprint)
  assert.ok(elapsed < 60000, `1000 versions took ${elapsed} ms`)
})

test('D11 · una cadena rota a la mitad de 1000: lo anterior recuperable, lo posterior no', async () => {
  const fs = await seedHistory(1000, 7)
  const doomed = Object.keys(fs.state()).find(key => key.startsWith(`commits/${'0'.repeat(7)}500-`) && key.endsWith('.json')) as string
  fs.corrupt(doomed, { flip: 3 })
  const report = await run(fs)
  assert.equal(report.recoverable.length, 499)
  assert.equal(report.versions.length, 999)
  assert.equal(report.versions[500].brokenAt?.problem, 'parent-corrupt')
})

test('D11 · AbortSignal: ya cancelado, o cancelado a mitad, corta limpio y no escribe; el progreso avanza por fases', async () => {
  const fs = await seedHistory(60, 6)
  const before = fs.digest()
  const mark = fs.trace.length

  const controller = new AbortController()
  controller.abort()
  const already = await recover(readOnly(fs.adapter()), { signal: controller.signal })
  assert.deepEqual([already.ok, !already.ok && already.code], [false, 'aborted'])
  assert.equal(fs.trace.length, mark, 'not a single call')

  const midway = new AbortController()
  let events = 0
  const result = await recover(readOnly(fs.adapter()), {
    signal: midway.signal,
    onProgress: progress => {
      if (progress.phase === 'commits' && progress.done === 20) midway.abort()
      events++
    },
  })
  assert.deepEqual([result.ok, !result.ok && result.code], [false, 'aborted'])
  assert.ok(events > 20)
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), before)

  const seen: string[] = []
  const last: Record<string, number> = {}
  const full = await recover(readOnly(fs.adapter()), {
    onProgress: progress => {
      if (seen[seen.length - 1] !== progress.phase) seen.push(progress.phase)
      assert.ok(progress.done >= (last[progress.phase] ?? 0) && progress.done <= progress.total, JSON.stringify(progress))
      last[progress.phase] = progress.done
    },
  })
  assert.ok(full.ok)
  assert.deepEqual(seen, ['slots', 'commits', 'blobs', 'orphans', 'done'])
  assert.deepEqual([last.commits, last.blobs], [60, 6])
})

test("D11 · modo 'head': solo el commit oficial y su blob; no verifica la cadena y no ofrece candidata", async () => {
  const { fs } = await history(['v1', 'v2', 'v3'])
  const mark = fs.trace.length
  const report = await run(fs, { mode: 'head' })
  assert.equal(report.chainVerified, false)
  assert.equal(report.mode, 'head')
  assert.equal(report.head.state, 'official')
  assert.ok(report.versions.every(version => version.chain === 'not-verified' && version.blob === 'not-checked'))
  // Nothing is certified as recoverable without its ancestors; what was seen of HEAD is kept apart
  assert.deepEqual(report.recoverable, [])
  assert.deepEqual([report.headObservation?.generation, report.headObservation?.blobVerified, report.headObservation?.chainVerified], [3, true, false])
  assert.equal(report.candidate, null)
  assert.equal(fs.trace.slice(mark).filter(event => event.op === 'read' && event.boundary === 'read' && event.path.startsWith('blobs/')).length, 1)
  await agree(fs, report)
  // A corrupt older blob is not seen in head mode, and is in chain mode
  fs.corrupt(blobFile(fs, 'v1'), { flip: 0 })
  assert.equal((await run(fs, { mode: 'head' })).findings.some(finding => finding.code === 'blob-corrupt'), false)
  assert.equal((await run(fs)).findings.some(finding => finding.code === 'blob-corrupt'), true)
})

// ---- D12 · determinism ---------------------------------------------------------------------------------------------------------

test('D12 · mismo estado, mismo informe y mismo fingerprint (también en otro simulador reconstruido); el informe es JSON canónico', async () => {
  const first = await run((await history(['uno', 'dos', 'tres'])).fs)
  const second = await run((await history(['uno', 'dos', 'tres'])).fs)
  assert.deepEqual(first, second)
  assert.equal(first.fingerprint, second.fingerprint)
  assert.match(first.fingerprint, /^[0-9a-f]{64}$/)
  assert.deepEqual(canonicalBytes(first), canonicalBytes(JSON.parse(JSON.stringify(first))))
  const { fs } = await history(['uno', 'dos'])
  assert.equal(JSON.stringify(await run(fs)), JSON.stringify(await run(fs)))
})

test('D12 · el fingerprint cambia con cualquier dato observado y NO con lo que no lo es (recovery/, opciones sin efecto)', async () => {
  const { fs } = await history(['uno', 'dos'])
  const base = (await run(fs)).fingerprint
  assert.equal((await run(fs, { projectId: PROJECT })).fingerprint, base)

  // `recovery/` is never read: what a repair writes there does not change what was observed
  fs.seed(`recovery/${'a'.repeat(64)}/plan.${hex(1)}.json`, '{}')
  assert.equal((await run(fs)).fingerprint, base)

  const damaged = [
    (f: SimFs) => f.corrupt(blobFile(f, 'dos'), { flip: 0 }),
    (f: SimFs) => f.corrupt(commitFile(f, 2), { flip: 3 }),
    (f: SimFs) => f.corrupt(SLOT_FILES.b, 'empty'),
    (f: SimFs) => f.seed('commits/notas.txt', 'x'),
    (f: SimFs) => f.seed(`${blobDirectory('a'.repeat(64))}/${hex(9)}.bin`, ''),
  ]
  const seen = new Set([base])
  for (const damage of damaged) {
    const copy = (await history(['uno', 'dos'])).fs
    damage(copy)
    const fingerprint = (await run(copy)).fingerprint
    assert.ok(!seen.has(fingerprint))
    seen.add(fingerprint)
  }
  assert.notEqual((await run(fs, { mode: 'head' })).fingerprint, base)
})

// ---- Inputs ----------------------------------------------------------------------------------------------------------------------

test('entradas: contrato v1, proyecto inválido y almacenamiento ausente se rechazan con un resultado estructurado', async () => {
  const adapter = new SimFs().adapter()
  const v1 = readOnly({ ...adapter, capabilities: { ...adapter.capabilities, contractVersion: 1 } } as unknown as ReadOnlyStorage)
  assert.deepEqual(await recover(v1), { ok: false, code: 'unsupported-contract', message: 'recover needs storage contract v2 (bounded reads)' })
  const bad = await recover(readOnly(adapter), { projectId: '' })
  assert.deepEqual([bad.ok, !bad.ok && bad.code], [false, 'invalid-input'])
  const none = await recover(undefined as unknown as ReadOnlyStorage)
  assert.deepEqual([none.ok, !none.ok && none.code], [false, 'invalid-input'])
})

test('varios proyectos en la carpeta y ninguno pedido: se informa y no se analiza ninguno; pidiendo uno, solo ese', async () => {
  const { fs, results } = await history(['uno'])
  await plant(fs, commitOf(1, null, { projectId: OTHER }), 7001)
  const report = await run(fs)
  assert.equal(report.projectId, null)
  assert.equal(report.ambiguous, true)
  assert.equal(report.candidate, null)
  assert.ok(findingCodes(report).includes('multiple-projects'))
  const mine = await run(fs, { projectId: PROJECT })
  assert.equal(mine.projectId, PROJECT)
  assert.deepEqual(mine.recoverable.map(version => version.commitId), [results[0].commitId])
  // Data of another project is a condition that blocks any repair, and no candidate is offered
  assert.equal(mine.ambiguous, true)
  assert.equal(mine.candidate, null)
  assert.deepEqual(mine.foreignProjects, [OTHER])
  assert.ok(mine.repairBlockers.includes('foreign-projects'))
})

// ---- A cut at every boundary of a save, then recover ----------------------------------------------------------------------------

test('corte en CADA frontera de un guardado: recover coincide con readHead, no escribe y deja la carpeta idéntica', async () => {
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    async adapter => {
      const locks = sharedMemoryLocks()
      const ids = counter(500)
      const blobs = createBlobStore(adapter, { locks, newAttemptId: ids.next })
      const store = createVersionStore(adapter, { blobs, locks, newAttemptId: ids.next, appVersion: 'test' })
      await store.save({ projectId: PROJECT, bytes: bytes('uno') })
      await store.save({ projectId: PROJECT, bytes: bytes('dos') })
    },
    async (fs, at) => {
      const before = fs.digest()
      const mark = fs.trace.length
      const report = await run(fs)
      assert.deepEqual(fs.digest(), before, at.boundary)
      noWrites(fs, mark)
      await agree(fs, report)
      // Whatever the cut left, no read failure and nothing unreadable
      assert.equal(report.complete, true, at.boundary)
      // Every version it calls recoverable verifies down to the origin
      assert.ok(report.recoverable.every(version => version.chain === 'intact'), at.boundary)
    }
  )
  assert.ok(boundaries.length > 20)
})

// ---- Review of PR #85 -------------------------------------------------------------------------------------------------------------

test("modo 'head': HEAD y su blob válidos pero un antecesor corrupto: no se certifica nada como recuperable; el modo 'chain' sí ve la rotura", async () => {
  const { fs } = await history(['v1', 'v2', 'v3'])
  fs.corrupt(blobFile(fs, 'v1'), { flip: 0 })
  const head = await run(fs, { mode: 'head' })
  assert.equal(head.head.state, 'official')
  assert.deepEqual(head.recoverable, [])
  assert.equal(head.candidate, null)
  assert.deepEqual([head.headObservation?.generation, head.headObservation?.chainVerified], [3, false])
  assert.ok(head.versions.every(version => version.chain === 'not-verified'))
  const chain = await run(fs)
  assert.equal(chain.headObservation, null)
  assert.deepEqual(chain.recoverable, [])
  assert.ok(chain.versions.every(version => version.chain === 'broken' && version.brokenAt?.generation === 1))
  // In every mode, `recoverable` only ever holds versions whose chain is intact
  for (const mode of ['head', 'chain'] as const) assert.ok((await run(fs, { mode })).recoverable.every(version => version.chain === 'intact'))
})

test('HEAD del proyecto A y commits válidos del proyecto B: se analiza A, pero los datos ajenos bloquean cualquier reparación y no hay candidata', async () => {
  const { fs, results } = await history(['uno', 'dos'])
  const foreign = await plant(fs, commitOf(1, null, { projectId: OTHER, appVersion: 'b-1' }), 7001)
  const report = await run(fs, { projectId: PROJECT })
  assert.equal(report.projectId, PROJECT)
  // A is analysed in full
  assert.equal(report.head.state, 'official')
  assert.equal(report.head.generation, 2)
  assert.deepEqual(report.recoverable.map(version => version.commitId), results.map(result => result.commitId))
  assert.ok(report.versions.every(version => version.chain === 'intact'))
  // B is an identified condition, not a candidate
  assert.deepEqual(report.foreignProjects, [OTHER])
  assert.ok(report.repairBlockers.includes('foreign-projects') && report.repairBlockers.includes('ambiguous'))
  assert.equal(report.ambiguous, true)
  assert.equal(report.candidate, null)
  assert.ok(findingCodes(report).includes('foreign-data') && findingCodes(report).includes('foreign-project'))
  await agree(fs, report, PROJECT)

  // A commit of B at the generation of HEAD: HEAD itself reports a foreign commit, and the analysis of A goes on with the same blockers
  await plant(fs, commitOf(2, foreign, { projectId: OTHER, appVersion: 'b-2' }), 7002)
  const worse = await run(fs, { projectId: PROJECT })
  assert.deepEqual([worse.head.state, worse.head.reason], ['unknown', 'foreign-commit'])
  assert.deepEqual(worse.recoverable.map(version => version.commitId), results.map(result => result.commitId))
  assert.ok(worse.repairBlockers.includes('foreign-projects'))
  assert.equal(worse.candidate, null)
  await agree(fs, worse, PROJECT)
})

test('repairBlockers: vacío en una carpeta limpia; incomplete, fork, future-format y varios proyectos lo llenan', async () => {
  const clean = await history(['uno', 'dos'])
  assert.deepEqual((await run(clean.fs)).repairBlockers, [])

  const incomplete = await history(['uno', 'dos'])
  incomplete.fs.rules.push({ op: 'read', path: /^blobs\//, action: 'io', repeat: true })
  assert.ok((await run(incomplete.fs)).repairBlockers.includes('incomplete'))

  const forked = await history(['uno', 'dos'])
  await plant(forked.fs, commitOf(2, forked.results[0].commitId, { appVersion: 'rival', ifc: forked.results[1].ref }), 7001)
  const forkReport = await run(forked.fs)
  assert.ok(forkReport.repairBlockers.includes('fork') && forkReport.repairBlockers.includes('ambiguous'))

  const future = await history(['uno', 'dos'])
  future.fs.seed(SLOT_FILES.b, canonicalBytes({ ...JSON.parse(future.fs.text(SLOT_FILES.b) as string), format: 2 }))
  const futureReport = await run(future.fs)
  assert.ok(futureReport.repairBlockers.includes('future-format'))
  assert.equal(futureReport.candidate, null)

  const several = await history(['uno'])
  await plant(several.fs, commitOf(1, null, { projectId: OTHER }), 7001)
  assert.ok((await run(several.fs)).repairBlockers.includes('foreign-projects'))
})

// A second copy of a file under the same directory, with a name that sorts before or after the real attempt
const BEFORE = '0'.repeat(32)
const AFTER = 'f'.repeat(32)

test('commit con dos intentos, uno ilegible y otro válido (en cualquier orden): se conserva lo válido, complete:false y nunca se llama corrupto', async () => {
  for (const [name, unreadableName, how] of [
    ['ilegible antes, lectura denegada', BEFORE, { op: 'read', action: 'denied' }],
    ['ilegible después, lectura denegada', AFTER, { op: 'read', action: 'denied' }],
    ['ilegible antes, size con E/S', BEFORE, { op: 'size', action: 'io' }],
    ['ilegible después, size con E/S', AFTER, { op: 'size', action: 'io' }],
  ] as const) {
    const { fs } = await history(['uno', 'dos'])
    const real = commitFile(fs, 2)
    const directory = real.slice(0, real.lastIndexOf('/'))
    // The same bytes under another name: a second attempt of the same commit
    fs.seed(`${directory}/${unreadableName}.json`, fs.bytes(real) as Uint8Array)
    fs.rules.push({ ...how, path: `${directory}/${unreadableName}.json`, repeat: true })
    const before = fs.digest()
    const report = await run(fs)
    const commit = report.commits.find(item => item.generation === 2)
    assert.deepEqual([commit?.status, commit?.partial], ['valid', true], name)
    assert.deepEqual(commit?.attempts.map(attempt => attempt.reason), ['unreadable'], name)
    assert.equal(report.complete, false, name)
    assert.ok(findingCodes(report).includes('commit-partially-unreadable') && findingCodes(report).includes('incomplete'), name)
    assert.ok(!findingCodes(report).includes('commit-corrupt'), name)
    // The valid data found is kept
    assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2], name)
    assert.equal(report.head.state, 'official', name)
    assert.equal(report.candidate, null, name)
    assert.ok(report.repairBlockers.includes('incomplete'), name)
    fs.rules.length = 0
    assert.deepEqual(fs.digest(), before, name)
  }
})

test('blob con dos intentos, uno ilegible y otro válido (en cualquier orden): se conserva lo válido, complete:false y nunca se llama corrupto', async () => {
  for (const [name, unreadableName, how] of [
    ['ilegible antes, lectura con E/S', BEFORE, { op: 'read', action: 'io' }],
    ['ilegible después, lectura con E/S', AFTER, { op: 'read', action: 'io' }],
    ['ilegible antes, size denegado', BEFORE, { op: 'size', action: 'denied' }],
    ['ilegible después, size denegado', AFTER, { op: 'size', action: 'denied' }],
  ] as const) {
    const { fs } = await history(['uno', 'dos'])
    const real = blobFile(fs, 'dos')
    const directory = real.slice(0, real.lastIndexOf('/'))
    fs.seed(`${directory}/${unreadableName}.bin`, fs.bytes(real) as Uint8Array)
    fs.rules.push({ ...how, path: `${directory}/${unreadableName}.bin`, repeat: true })
    const report = await run(fs)
    const blob = report.blobs.find(item => item.hash === report.versions[1].ifc.hash)
    assert.deepEqual([blob?.status, blob?.partial], ['ok', true], name)
    assert.deepEqual(blob?.attempts.map(attempt => attempt.reason), ['unreadable'], name)
    assert.equal(report.versions[1].blob, 'ok', name)
    assert.equal(report.complete, false, name)
    assert.ok(findingCodes(report).includes('blob-partially-unreadable') && findingCodes(report).includes('incomplete'), name)
    assert.ok(!findingCodes(report).includes('blob-corrupt'), name)
    assert.deepEqual(report.recoverable.map(version => version.generation), [1, 2], name)
    assert.equal(report.candidate, null, name)
    assert.equal(report.head.state, 'official', name)
  }
})

test('un intento ilegible junto a uno corrupto y ninguno válido: «unreadable», nunca «corrupt» (commit y blob)', async () => {
  const { fs } = await history(['uno', 'dos'])
  const commit = commitFile(fs, 2)
  const commitDirectoryPath = commit.slice(0, commit.lastIndexOf('/'))
  fs.corrupt(commit, { flip: 4 })
  fs.seed(`${commitDirectoryPath}/${AFTER}.json`, 'x')
  fs.rules.push({ op: 'read', path: `${commitDirectoryPath}/${AFTER}.json`, action: 'denied', repeat: true })
  const report = await run(fs)
  assert.equal(report.commits.find(item => item.generation === 2)?.status, 'unreadable')
  assert.ok(!findingCodes(report).includes('commit-corrupt'))
  assert.equal(report.complete, false)

  const blobs = await history(['uno', 'dos'])
  const blob = blobFile(blobs.fs, 'dos')
  const blobDirectoryPath = blob.slice(0, blob.lastIndexOf('/'))
  blobs.fs.corrupt(blob, { flip: 0 })
  blobs.fs.seed(`${blobDirectoryPath}/${AFTER}.bin`, 'xyz')
  blobs.fs.rules.push({ op: 'size', path: `${blobDirectoryPath}/${AFTER}.bin`, action: 'io', repeat: true })
  const blobReport = await run(blobs.fs)
  assert.equal(blobReport.versions[1].blob, 'unreadable')
  assert.ok(!findingCodes(blobReport).includes('blob-corrupt'))
  assert.equal(blobReport.complete, false)
})
