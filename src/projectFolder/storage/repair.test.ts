import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBlobStore } from './blobStore.ts'
import { SLOT_FILES, commitDirectory, encodeCommit, type CommitV1 } from './commitFormat.ts'
import type { StorageAdapter } from './contract.ts'
import { memoryLocks, sharedMemoryLocks } from './locks.ts'
import { readOnly } from './readOnly.ts'
import { recover, type RecoverReport } from './recover.ts'
import { BACKUP_MAX_BYTES, RECOVERY_ROOT, planRepair, repair, type RepairPlan, type RepairResult } from './repair.ts'
import { sha256 } from './sha256.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { createVersionStore } from './versionStore.ts'

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = 'OtroProyecto000000000'
const bytes = (text: string) => new TextEncoder().encode(text)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']

function counter(start = 0) {
  let n = start
  return () => hex(++n)
}

function stores(fs: SimFs, start = 0) {
  const next = counter(start)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  return { adapter, blobs, version: createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test' }) }
}

async function history(texts: string[]) {
  const fs = new SimFs()
  const s = stores(fs)
  const results = []
  for (const text of texts) {
    const result = await s.version.save({ projectId: PROJECT, bytes: bytes(text) })
    assert.ok(result.ok)
    results.push(result)
  }
  return { fs, s, results }
}

const removeFile = (fs: SimFs, path: string) => assert.ok(fs.files.delete(path), `${path} existed`)
const blobFile = (fs: SimFs, text: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === text)[0]

type Kind = 'R1-damaged' | 'R1-oversized' | 'R1-none' | 'R1-none-empty' | 'R2-older' | 'R2-empty' | 'R2-absent' | 'R3-absent' | 'R3-empty'

// A folder in the state each repair is for
async function scenario(kind: Kind): Promise<SimFs> {
  switch (kind) {
    case 'R1-damaged': {
      const { fs } = await history(['uno', 'dos'])
      fs.corrupt(SLOT_FILES.b, { flip: 3 })
      return fs
    }
    case 'R1-oversized': {
      const { fs } = await history(['uno', 'dos'])
      fs.seed(SLOT_FILES.b, new Uint8Array(5000).fill(65))
      return fs
    }
    case 'R1-none': {
      const { fs } = await history(['uno', 'dos', 'tres'])
      removeFile(fs, SLOT_FILES.a)
      removeFile(fs, SLOT_FILES.b)
      return fs
    }
    case 'R1-none-empty': {
      const { fs } = await history(['uno', 'dos', 'tres'])
      fs.corrupt(SLOT_FILES.a, 'empty')
      fs.corrupt(SLOT_FILES.b, 'empty')
      return fs
    }
    case 'R2-older': {
      // a:1, b:2, a:3 and a fourth save cut when it was about to publish in b, which still holds generation 2
      const { fs, s } = await history(['uno', 'dos', 'tres'])
      fs.rules.push({ op: 'writeAtomic', path: SLOT_FILES.b, boundary: 'open', action: 'crash' })
      await assert.rejects(s.version.save({ projectId: PROJECT, bytes: bytes('cuatro') }))
      fs.restart()
      fs.rules.length = 0
      return fs
    }
    case 'R2-empty': {
      const { fs } = await history(['uno', 'dos'])
      fs.corrupt(SLOT_FILES.b, 'empty')
      return fs
    }
    case 'R2-absent': {
      const { fs } = await history(['uno', 'dos'])
      removeFile(fs, SLOT_FILES.b)
      return fs
    }
    case 'R3-absent': {
      const { fs } = await history(['uno'])
      removeFile(fs, SLOT_FILES.a)
      return fs
    }
    case 'R3-empty': {
      const { fs } = await history(['uno'])
      fs.corrupt(SLOT_FILES.a, 'empty')
      return fs
    }
  }
}

const cloneFs = (source: SimFs): SimFs => {
  const copy = new SimFs()
  for (const [path, content] of source.files) copy.files.set(path, Uint8Array.from(content))
  for (const dir of source.dirs) copy.dirs.add(dir)
  return copy
}

async function diagnose(fs: SimFs, mode: 'chain' | 'head' = 'chain'): Promise<RecoverReport> {
  const result = await recover(readOnly(fs.adapter('diagnose')), { mode })
  assert.ok(result.ok)
  return result.report
}

async function planOf(fs: SimFs): Promise<RepairPlan> {
  const report = await diagnose(fs)
  const planned = await planRepair(report, { commitId: report.candidate?.commitId as string })
  assert.ok(planned.ok, JSON.stringify(planned))
  return planned.plan
}

const go = (fs: SimFs, plan: RepairPlan, extra: Partial<Parameters<typeof repair>[2]> = {}, process = 'repair') =>
  repair(fs.adapter(process), plan, { confirmed: plan.planId, locks: sharedMemoryLocks(), newAttemptId: counter(1000), ...extra })

function done(result: RepairResult) {
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 500))
  return result as Extract<RepairResult, { ok: true }>
}
function failed(result: RepairResult) {
  assert.equal(result.ok, false, JSON.stringify(result).slice(0, 300))
  return result as Extract<RepairResult, { ok: false }>
}

const noWrites = (fs: SimFs, from = 0) => assert.equal(fs.trace.slice(from).filter(event => writeBoundaries.includes(event.boundary)).length, 0, 'no write boundary was reached')
const outside = (digest: Record<string, string>, keep: string[] = []) => Object.entries(digest).filter(([path]) => !path.startsWith(`${RECOVERY_ROOT}/`) && !keep.includes(path))
const recoveryFiles = (fs: SimFs) => Object.keys(fs.state()).filter(key => key.startsWith(`${RECOVERY_ROOT}/`) && !key.endsWith('/'))

async function verified(fs: SimFs, plan: RepairPlan) {
  const report = await diagnose(fs)
  assert.equal(report.complete, true)
  assert.equal(report.head.state, 'official')
  assert.equal(report.head.commitId, plan.expected.commitId)
  assert.equal(report.head.generation, plan.expected.generation)
  assert.ok(report.versions.find(version => version.commitId === plan.expected.commitId && version.chain === 'intact'))
  return report
}

const commitOf = (generation: number, parent: string | null, extra: Partial<CommitV1> = {}): CommitV1 => ({ format: 1, projectId: PROJECT, generation, parent, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'test', instanceId: null, clientId: null, ...extra })
async function plant(fs: SimFs, commit: CommitV1, n: number) {
  const encoded = await encodeCommit(commit)
  fs.seed(`${commitDirectory(commit.generation, encoded.id)}/${hex(n)}.json`, encoded.bytes)
  return encoded.id
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value)
    for (const inner of Object.values(value)) deepFreeze(inner)
  }
  return value
}

// ---- planRepair is pure -----------------------------------------------------------------------------------------------------------

test('planRepair es puro: sin almacenamiento, sin mutar el informe, el mismo informe da el mismo plan, y el plan es JSON canónico con su vista previa', async () => {
  const fs = await scenario('R1-damaged')
  const report = deepFreeze(await diagnose(fs))
  const first = await planRepair(report, { commitId: report.candidate?.commitId as string })
  const second = await planRepair(report, { commitId: report.candidate?.commitId as string })
  assert.ok(first.ok && second.ok)
  assert.deepEqual(first.plan, second.plan)
  assert.match(first.plan.planId, /^[0-9a-f]{64}$/)
  const { planId: _omitted, ...withoutId } = first.plan
  assert.equal(first.plan.planId, await sha256(canonicalBytes(withoutId)))
  assert.deepEqual(canonicalBytes(first.plan), canonicalBytes(JSON.parse(JSON.stringify(first.plan))))
  const plan = first.plan
  assert.deepEqual([plan.action, plan.target, plan.mode, plan.basedOn], ['R1', 'b', 'chain', report.fingerprint])
  assert.equal(plan.preview.writes[0].path, SLOT_FILES.b)
  assert.equal(plan.preview.writes[0].effect, 'replace')
  assert.deepEqual(plan.preview.untouched.slice(0, 2), ['blobs', 'commits'])
  assert.equal(plan.preview.after.officialGeneration, 2)
  assert.equal(plan.backup.kind, 'bytes')
  // And the folder was never involved
  assert.equal(fs.trace.filter(event => event.process === 'plan').length, 0)
})

test('planRepair rechaza con los motivos: nunca un plan ejecutable con diagnóstico incompleto, bifurcación, formato futuro, proyecto ajeno, ambigüedad o modo head', async () => {
  const codes = async (report: RecoverReport, commitId = report.candidate?.commitId ?? 'x') => {
    const result = await planRepair(report, { commitId })
    assert.equal(result.ok, false)
    return !result.ok ? result.refusals.map(refusal => refusal.code) : []
  }

  // incomplete
  const incomplete = await scenario('R1-damaged')
  incomplete.rules.push({ op: 'read', path: /^blobs\//, action: 'io', repeat: true })
  assert.ok((await codes(await diagnose(incomplete))).includes('incomplete'))

  // fork
  {
    const { fs, results } = await history(['uno', 'dos'])
    fs.corrupt(SLOT_FILES.b, { flip: 3 })
    await plant(fs, commitOf(2, results[0].commitId, { appVersion: 'rival', ifc: results[1].ref }), 7001)
    const found = await codes(await diagnose(fs))
    assert.ok(found.includes('fork') && found.includes('ambiguous'))
  }
  // foreign project
  {
    const fs = await scenario('R1-damaged')
    await plant(fs, commitOf(1, null, { projectId: OTHER }), 7001)
    const report = await recover(readOnly(fs.adapter()), { projectId: PROJECT })
    assert.ok(report.ok && (await codes(report.report)).includes('foreign-projects'))
  }
  // future format
  {
    const { fs } = await history(['uno', 'dos'])
    fs.seed(SLOT_FILES.b, canonicalBytes({ ...JSON.parse(fs.text(SLOT_FILES.b) as string), format: 2 }))
    assert.ok((await codes(await diagnose(fs))).includes('future-format'))
  }
  // 'head' mode: an observation of HEAD never enables a repair, whatever is selected
  {
    const fs = await scenario('R2-empty')
    const head = await diagnose(fs, 'head')
    assert.equal(head.recoverable.length, 0)
    const found = await codes(head, head.headObservation?.commitId)
    assert.ok(found.includes('not-chain-verified'))
  }
  // forged: a report that is not one
  assert.deepEqual(await planRepair({ format: 99 } as never, { commitId: 'x' }), { ok: false, refusals: [{ code: 'invalid-report', message: 'not a recover report this version understands' }] })
  // the selection must be the only recoverable version
  {
    const fs = await scenario('R1-damaged')
    const report = await diagnose(fs)
    assert.ok((await codes(report, 'e'.repeat(64))).includes('selection-not-candidate'))
    const invalid = await planRepair(report, { commitId: undefined as never })
    assert.ok(!invalid.ok && invalid.refusals.some(refusal => refusal.code === 'invalid-selection'))
  }
})

test('planRepair no ofrece nada cuando no hay nada que reparar, ni una reversión a una versión anterior, ni dos huecos dañados, ni una escritura que no publicaría', async () => {
  const codes = async (fs: SimFs) => {
    const report = await diagnose(fs)
    const result = await planRepair(report, { commitId: report.candidate?.commitId ?? 'x' })
    assert.equal(result.ok, false, JSON.stringify(report.head))
    return !result.ok ? result.refusals.map(refusal => refusal.code) : []
  }
  assert.ok((await codes((await history(['uno', 'dos'])).fs)).includes('nothing-to-repair'))
  assert.ok((await codes(new SimFs())).includes('no-candidate'))

  // HEAD official (its own blob is fine) but a blob in the middle of the chain is corrupt: the only recoverable version is older: a rollback
  const rollback = await history(['uno', 'dos', 'tres'])
  rollback.fs.corrupt(blobFile(rollback.fs, 'dos'), { flip: 0 })
  const rolled = await diagnose(rollback.fs)
  assert.deepEqual([rolled.head.state, rolled.candidate?.generation, rolled.candidate?.isOfficial], ['official', 1, false])
  assert.ok((await codes(rollback.fs)).includes('unsupported-situation'))

  // The official version's own blob is corrupt: HEAD is not official, and that is not a state R1-R3 address
  const unverifiable = await history(['uno', 'dos'])
  unverifiable.fs.corrupt(blobFile(unverifiable.fs, 'dos'), { flip: 0 })
  assert.ok((await codes(unverifiable.fs)).includes('unsupported-head-state'))

  const both = await history(['uno', 'dos'])
  both.fs.corrupt(SLOT_FILES.a, { flip: 3 })
  both.fs.corrupt(SLOT_FILES.b, { flip: 3 })
  assert.ok((await codes(both.fs)).includes('two-damaged-slots'))

  // One slot damaged and the other one points at a generation whose blob is corrupt: writing the damaged one would not make anything official
  const newer = await history(['uno', 'dos', 'tres'])
  newer.fs.corrupt(SLOT_FILES.a, { flip: 3 })
  newer.fs.corrupt(blobFile(newer.fs, 'tres'), { flip: 0 })
  // slot b holds generation 2 (valid), slot a (generation 3) is damaged: the candidate is generation 2 = the other slot: allowed. Make b newer than the candidate instead:
  const report = await diagnose(newer.fs)
  assert.equal(report.candidate?.generation, 2)
  const swapped = await history(['uno', 'dos', 'tres'])
  swapped.fs.corrupt(SLOT_FILES.b, { flip: 3 })
  swapped.fs.corrupt(blobFile(swapped.fs, 'dos'), { flip: 0 })
  // slot a holds generation 3, whose chain is broken by the corrupt blob of generation 2; the candidate is generation 1; slot b is damaged
  assert.ok((await codes(swapped.fs)).includes('would-not-publish'))

  // a slot too big to back up
  const big = await history(['uno', 'dos'])
  big.fs.seed(SLOT_FILES.b, new Uint8Array(BACKUP_MAX_BYTES + 1))
  assert.ok((await codes(big.fs)).includes('backup-too-large'))
})

// ---- The three repairs --------------------------------------------------------------------------------------------------------

const KINDS: [Kind, 'R1' | 'R2' | 'R3', 'a' | 'b', 'bytes' | 'empty' | 'absent'][] = [
  ['R1-damaged', 'R1', 'b', 'bytes'],
  ['R1-oversized', 'R1', 'b', 'bytes'],
  ['R1-none', 'R1', 'a', 'absent'],
  ['R1-none-empty', 'R1', 'a', 'empty'],
  ['R2-older', 'R2', 'b', 'bytes'],
  ['R2-empty', 'R2', 'b', 'empty'],
  ['R2-absent', 'R2', 'b', 'absent'],
  ['R3-absent', 'R3', 'a', 'absent'],
  ['R3-empty', 'R3', 'a', 'empty'],
]

test('R1, R2 y R3 sobre cada estado del hueco de destino (válido anterior, dañado, sobredimensionado, vacío, ausente): plan, respaldo verificado, un solo reemplazo y confirmación completa', async () => {
  for (const [kind, action, target, backupKind] of KINDS) {
    const fs = await scenario(kind)
    const plan = await planOf(fs)
    assert.deepEqual([plan.action, plan.target, plan.backup.kind], [action, target, backupKind], kind)
    const originalSlot = fs.bytes(SLOT_FILES[target])
    const before = fs.digest()

    const result = done(await go(fs, plan))
    assert.equal(result.status, 'repaired', kind)
    assert.equal(result.recoveredAfterError, false, kind)
    assert.equal(result.resultJournal, 'written', kind)

    // The slot now holds exactly the bytes of the plan
    assert.equal(await sha256(fs.bytes(SLOT_FILES[target]) as Uint8Array), plan.expected.slotDigest, kind)
    // The journal and (when there were bytes) the backup are there and say what was there before
    const files = recoveryFiles(fs)
    assert.ok(files.some(file => /\/plan\.[0-9a-f]{32}\.json$/.test(file)), kind)
    assert.ok(files.some(file => /\/result\.[0-9a-f]{32}\.json$/.test(file)), kind)
    const backups = files.filter(file => file.endsWith('.bak'))
    if (backupKind === 'bytes') {
      assert.equal(backups.length, 1, kind)
      assert.deepEqual(fs.bytes(backups[0]), originalSlot, kind)
      assert.equal(backups[0], result.backup, kind)
    } else {
      assert.equal(backups.length, 0, kind)
      assert.equal(result.backup, null, kind)
    }
    const journal = JSON.parse(fs.text(result.journal as string) as string)
    assert.equal(journal.planId, plan.planId, kind)
    assert.equal(journal.plan.precondition.slots[target].status, plan.precondition.slots[target].status, kind)
    // Nothing else changed: no blob, no commit, not the other slot
    const after = fs.digest()
    for (const [path, digest] of outside(before, [SLOT_FILES[target]])) assert.equal(after[path], digest, `${kind}: ${path}`)
    // The whole thing verifies
    await verified(fs, plan)
  }
})

test('tras R2 el proyecto vuelve a poder guardar: la siguiente versión es la generación siguiente', async () => {
  const fs = await scenario('R2-older')
  const plan = await planOf(fs)
  done(await go(fs, plan))
  const next = await stores(fs, 5000).version.save({ projectId: PROJECT, bytes: bytes('cinco') })
  assert.ok(next.ok && next.generation === plan.expected.generation + 1)
})

// ---- Confirmation ---------------------------------------------------------------------------------------------------------------

test('sin confirmación igual al planId, con la de otro plan o con el plan editado: no se lee ni se escribe NADA', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  const other = await planOf(await scenario('R2-empty'))
  const calls: string[] = []
  const inner = fs.adapter()
  const spy = new Proxy(inner, { get: (target, key) => (typeof (target as never)[key] === 'function' ? (...args: unknown[]) => (calls.push(String(key)), ((target as never)[key] as (...a: unknown[]) => unknown)(...args)) : (target as never)[key]) }) as StorageAdapter

  for (const confirmed of [undefined, '', 'si', other.planId, plan.planId.toUpperCase()]) {
    const result = failed(await repair(spy, plan, { confirmed, locks: sharedMemoryLocks() }))
    assert.equal(result.status, 'not-confirmed', String(confirmed))
  }
  const edited = { ...plan, expected: { ...plan.expected, generation: plan.expected.generation + 1 } }
  assert.equal(failed(await repair(spy, edited, { confirmed: plan.planId, locks: sharedMemoryLocks() })).status, 'invalid-plan')
  const retarget = { ...plan, target: 'a' as const }
  assert.equal(failed(await repair(spy, retarget, { confirmed: plan.planId, locks: sharedMemoryLocks() })).status, 'invalid-plan')
  assert.equal(failed(await repair(spy, null as never, { confirmed: 'x' })).status, 'invalid-plan')
  assert.deepEqual(calls, [], 'not one call to the adapter')
})

// ---- Idempotence and staleness -----------------------------------------------------------------------------------------------------

test('already-applied: repetir el plan no escribe nada, aunque el fingerprint haya cambiado; stale-plan si el estado es otro', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  done(await go(fs, plan))

  const mark = fs.trace.length
  const digest = fs.digest()
  const again = done(await go(fs, plan))
  assert.equal(again.status, 'already-applied')
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), digest)

  // The fingerprint changes (an orphan blob), the repair is still recognised as applied and verified
  const before = (await diagnose(fs)).fingerprint
  assert.ok((await stores(fs, 9000).blobs.put(bytes('un huérfano nuevo'))).ok)
  assert.notEqual((await diagnose(fs)).fingerprint, before)
  const mark2 = fs.trace.length
  assert.equal(done(await go(fs, plan)).status, 'already-applied')
  noWrites(fs, mark2)

  // A later save moves HEAD on: the plan is no longer applied and no longer ready: stale, not "already applied"
  const saved = await stores(fs, 8000).version.save({ projectId: PROJECT, bytes: bytes('tres') })
  assert.ok(saved.ok)
  const mark3 = fs.trace.length
  const stale = failed(await go(fs, plan))
  assert.equal(stale.status, 'stale-plan')
  noWrites(fs, mark3)
})

test('stale-plan: cualquier cambio entre el plan y la reparación (el hueco, un blob, una bifurcación) bloquea sin escribir nada', async () => {
  const changes: [string, (fs: SimFs) => void | Promise<void>][] = [
    ['el hueco cambió de contenido', fs => fs.seed(SLOT_FILES.b, 'otro daño distinto')],
    ['el hueco se vació', fs => fs.corrupt(SLOT_FILES.b, 'empty')],
    ['un blob antiguo se corrompió', fs => fs.corrupt(blobFile(fs, 'uno'), { flip: 0 })],
    ['apareció un huérfano', async fs => void (await stores(fs, 9000).blobs.put(bytes('huérfano')))],
    ['apareció una bifurcación', async fs => void (await plant(fs, commitOf(1, null, { appVersion: 'rival' }), 7001))],
  ]
  for (const [name, change] of changes) {
    const fs = await scenario('R1-damaged')
    const plan = await planOf(fs)
    await change(fs)
    const digest = fs.digest()
    const mark = fs.trace.length
    const result = failed(await go(fs, plan))
    assert.equal(result.status, 'stale-plan', name)
    noWrites(fs, mark)
    assert.deepEqual(fs.digest(), digest, name)
    assert.deepEqual(recoveryFiles(fs), [], name)
  }
})

// ---- Unknown -----------------------------------------------------------------------------------------------------------------------

test('unknown: si no se puede leer antes, nada se escribe; si no se puede verificar después de escribir, no es éxito ni fracaso, y al poder leer se resuelve', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)

  // Before: unreadable
  fs.rules.push({ op: 'read', path: /^blobs\//, action: 'denied', repeat: true })
  const mark = fs.trace.length
  const before = failed(await go(fs, plan))
  assert.equal(before.status, 'unknown')
  noWrites(fs, mark)
  fs.rules.length = 0

  // After the slot was written, nothing can be read any more
  fs.hook = event => {
    if (event.op === 'writeAtomic' && event.path === SLOT_FILES.b && event.boundary === 'ack') {
      fs.hook = undefined
      fs.rules.push({ op: 'size', action: 'denied', repeat: true })
    }
  }
  const after = failed(await go(fs, plan))
  assert.equal(after.status, 'unknown')
  fs.rules.length = 0
  // It was in fact published: the same plan is recognised, not repeated
  const mark2 = fs.trace.length
  assert.equal(done(await go(fs, plan)).status, 'already-applied')
  noWrites(fs, mark2)
})

test('el slot se escribe con error pero ya estaba publicado: «repaired» con recoveredAfterError, tras releer y verificar todo', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  fs.rules.push({ op: 'writeAtomic', path: SLOT_FILES.b, boundary: 'ack', action: 'io' })
  const result = done(await go(fs, plan))
  assert.deepEqual([result.status, result.recoveredAfterError], ['repaired', true])
  await verified(fs, plan)
})

test('una escritura que falla antes de publicar: «not-repaired», el hueco queda como estaba y el mismo plan se puede repetir', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  const original = fs.bytes(SLOT_FILES.b)
  fs.rules.push({ op: 'writeAtomic', path: SLOT_FILES.b, boundary: 'close', action: 'io' })
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'not-repaired')
  assert.equal(result.code, 'io-error')
  assert.deepEqual(fs.bytes(SLOT_FILES.b), original)
  fs.rules.length = 0
  assert.equal(done(await go(fs, plan)).status, 'repaired')
})

// ---- Backups ------------------------------------------------------------------------------------------------------------------

test('respaldo que falla (escritura, relectura distinta, diario, lectura del hueco): «backup-failed» y el hueco NO se toca', async () => {
  const cases: [string, (fs: SimFs) => void][] = [
    ['la copia no se puede escribir', fs => void fs.rules.push({ op: 'createIfAbsent', path: /\.bak$/, action: 'io', repeat: true })],
    ['la copia se relee distinta', fs => {
      fs.hook = event => {
        if (event.op === 'createIfAbsent' && event.path.endsWith('.bak') && event.boundary === 'ack') fs.corrupt(event.path, { flip: 0 })
      }
    }],
    ['el diario no se puede escribir', fs => void fs.rules.push({ op: 'createIfAbsent', path: /\/plan\.[0-9a-f]{32}\.json$/, action: 'io', repeat: true })],
    ['el hueco no se puede leer para copiarlo', fs => void fs.rules.push({ op: 'read', path: SLOT_FILES.b, nth: 2, action: 'denied', repeat: true })],
  ]
  for (const [name, arrange] of cases) {
    const fs = await scenario('R1-damaged')
    const plan = await planOf(fs)
    const slot = fs.bytes(SLOT_FILES.b)
    arrange(fs)
    const mark = fs.trace.length
    const result = failed(await go(fs, plan))
    assert.equal(result.status, 'backup-failed', `${name}: ${JSON.stringify(result)}`)
    assert.deepEqual(fs.bytes(SLOT_FILES.b), slot, name)
    // Not one writeAtomic reached the slot
    assert.equal(fs.trace.slice(mark).filter(event => event.op === 'writeAtomic').length, 0, name)
    fs.hook = undefined
    fs.rules.length = 0
    // The same plan goes through once the problem is gone
    assert.equal(done(await go(fs, plan, { newAttemptId: counter(2000) })).status, 'repaired', name)
  }
})

test('el respaldo es de los bytes originales aunque el hueco válido anterior parezca bueno (R2): se conserva y verifica antes de reemplazarlo', async () => {
  const fs = await scenario('R2-older')
  const plan = await planOf(fs)
  const old = fs.bytes(SLOT_FILES.b) as Uint8Array
  assert.equal(plan.precondition.slots.b.status, 'valid')
  assert.equal(plan.precondition.slots.b.generation, 2)
  const order: string[] = []
  fs.hook = event => {
    if (event.boundary === 'ack' && (event.op === 'createIfAbsent' || event.op === 'writeAtomic')) order.push(`${event.op}:${event.path.split('/').pop()?.replace(/[0-9a-f]{32}/, '<id>')}`)
  }
  const result = done(await go(fs, plan))
  fs.hook = undefined
  assert.deepEqual(fs.bytes(result.backup as string), old)
  // journal, copy, THEN the slot, then the result
  assert.deepEqual(order, ['createIfAbsent:plan.<id>.json', 'createIfAbsent:HEAD.b.json.<id>.bak', 'writeAtomic:HEAD.b.json', 'createIfAbsent:result.<id>.json'])
})

// ---- Permissions, cuts and power loss -----------------------------------------------------------------------------------------------

test('permisos revocados a partir de la operación n de cada tipo: nunca una excepción, nunca un hueco a medias, y «repaired» solo si todo verifica', async () => {
  let runs = 0
  for (const kind of ['R1-damaged', 'R2-older', 'R3-absent'] as const) {
    const template = await scenario(kind)
    const plan = await planOf(template)
    const target = SLOT_FILES[plan.target]
    for (const op of ['list', 'size', 'read', 'createIfAbsent', 'writeAtomic'] as const) {
      // How many boundaries of this operation a complete repair goes through: the denial is swept over all of them, and one past the last
      const probe = cloneFs(template)
      done(await go(probe, plan))
      const total = probe.trace.filter(event => event.op === op).length
      assert.ok(total > 0, `${kind} ${op}`)
      for (let nth = 1; nth <= total + 1; nth++) {
        runs++
        const fs = cloneFs(template)
        const original = fs.bytes(target)
        const before = fs.digest()
        fs.rules.push({ op, nth, repeat: true, action: 'denied' })
        const result = await go(fs, plan)
        fs.rules.length = 0
        const after = fs.digest()
        const label = `${kind} ${op}#${nth}`
        // Nothing but the slot and recovery/ ever changes
        for (const [path, digest] of outside(before, [target])) assert.equal(after[path], digest, `${label}: ${path}`)
        // The slot is exactly what it was, or exactly what the plan wrote (or empty, if a new slot file was cut: the adapter's documented behaviour)
        const now = fs.bytes(target)
        const isOriginal = (now === null && original === null) || (now !== null && original !== null && Buffer.compare(now, original) === 0)
        const isExpected = now !== null && (await sha256(now)) === plan.expected.slotDigest
        assert.ok(isOriginal || isExpected || now?.length === 0, `${label}: the slot is neither before nor after`)
        if (result.ok) {
          assert.equal(result.status, 'repaired', label)
          await verified(fs, plan)
        } else assert.ok(['unknown', 'not-repaired', 'backup-failed', 'stale-plan'].includes(result.status), `${label}: ${result.status}`)
        // One past the last boundary the denial never happens: the repair goes through
        if (nth === total + 1) assert.equal(result.ok, true, label)
      }
    }
  }
  assert.ok(runs > 200, `${runs} runs`)
})

test('corte en CADA frontera de la reparación (R1, R2, R3): nunca un estado a medias, y reintentar el mismo plan (o planificar de nuevo) termina verificado', async () => {
  for (const kind of ['R1-damaged', 'R2-older', 'R2-empty', 'R3-absent'] as const) {
    const template = await scenario(kind)
    const plan = await planOf(template)
    const target = SLOT_FILES[plan.target]
    const boundaries = await forEachCrashPoint(
      () => cloneFs(template),
      adapter => repair(adapter, plan, { confirmed: plan.planId, locks: memoryLocks(), newAttemptId: counter(1000) }),
      async (fs, at) => {
        const label = `${kind} @${at.index} ${at.op}/${at.boundary} ${at.path}`
        const before = template.digest()
        const now = fs.digest()
        for (const [path, digest] of outside(before, [target])) assert.equal(now[path], digest, `${label}: ${path}`)
        const slot = fs.bytes(target)
        const slotIsExpected = slot !== null && (await sha256(slot)) === plan.expected.slotDigest
        const slotIsOriginal = JSON.stringify(slot && [...slot]) === JSON.stringify(template.bytes(target) && [...(template.bytes(target) as Uint8Array)])
        assert.ok(slotIsExpected || slotIsOriginal || slot?.length === 0, `${label}: the slot is neither before, after nor empty`)

        // Whatever the cut left, recover reads it without failing
        const report = await diagnose(fs)
        assert.equal(report.complete, true, label)

        // Retry the SAME plan: repaired, already applied, or (when the cut changed what the plan assumed) stale: then plan again
        let result = await repair(fs.adapter('retry'), plan, { confirmed: plan.planId, locks: sharedMemoryLocks(), newAttemptId: counter(3000) })
        if (!result.ok && result.status === 'stale-plan') {
          const replanned = await planOf(fs)
          result = await repair(fs.adapter('retry'), replanned, { confirmed: replanned.planId, locks: sharedMemoryLocks(), newAttemptId: counter(4000) })
        }
        assert.ok(result.ok, `${label}: ${JSON.stringify(result).slice(0, 300)}`)
        await verified(fs, plan)
      }
    )
    assert.ok(boundaries.length > 30, kind)
  }
})

test('pérdida de energía tras «repaired» (L1 no es L2): lo no persistido se pierde y nunca queda un estado a medias; el plan se puede repetir', async () => {
  for (const kind of ['R1-damaged', 'R2-older', 'R3-absent'] as const) {
    for (const lost of [1, 2, 3, 4]) {
      const fs = await scenario(kind)
      const plan = await planOf(fs)
      done(await go(fs, plan))
      fs.powerLoss(lost)
      const report = await diagnose(fs)
      assert.equal(report.complete, true, `${kind} ${lost}`)
      const applied = report.head.state === 'official' && report.head.commitId === plan.expected.commitId
      if (!applied) {
        // The repair was lost: HEAD reads as it did before, never in between, and the same plan (or a new one) repairs it again
        let result = await go(fs, plan, { newAttemptId: counter(6000) })
        if (!result.ok && result.status === 'stale-plan') {
          const replanned = await planOf(fs)
          result = await go(fs, replanned, { newAttemptId: counter(7000) })
        }
        assert.ok(result.ok, `${kind} ${lost}: ${JSON.stringify(result).slice(0, 200)}`)
      }
      await verified(fs, plan)
    }
  }
})

// ---- Two writers ---------------------------------------------------------------------------------------------------------------------

test('con el cerrojo compartido, dos reparaciones a la vez se serializan: una repara y la otra lo encuentra ya aplicado', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  const locks = sharedMemoryLocks()
  const [x, y] = await Promise.all([go(fs, plan, { locks, newAttemptId: counter(1000) }, 'A'), go(fs, plan, { locks, newAttemptId: counter(2000) }, 'B')])
  assert.deepEqual([done(x).status, done(y).status].sort(), ['already-applied', 'repaired'])
  assert.equal(recoveryFiles(fs).filter(file => file.endsWith('.bak')).length, 1)
  await verified(fs, plan)
})

test('SIN cerrojo común, carrera determinista: ambos comprueban el estado antes de que ninguno escriba; no se promete detección y ningún «repaired» contradice lo que se relee', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  const arrived = new Set<string>()
  let release!: () => void
  const gate = new Promise<void>(resolve => (release = resolve))
  fs.hook = async event => {
    if ((event.process === 'A' || event.process === 'B') && writeBoundaries.includes(event.boundary) && !arrived.has(event.process)) {
      arrived.add(event.process)
      if (arrived.size === 2) release()
      await gate
    }
  }
  const [x, y] = await Promise.all([go(fs, plan, { locks: memoryLocks(), newAttemptId: counter(1000) }, 'A'), go(fs, plan, { locks: memoryLocks(), newAttemptId: counter(2000) }, 'B')])
  fs.hook = undefined
  assert.equal(arrived.size, 2, 'both were past the check when the first write boundary was reached')
  // Whatever each one says is true of the folder it re-read: and the final state is the planned one
  for (const result of [x, y]) assert.ok(result.ok ? result.status === 'repaired' : ['conflict', 'unknown', 'not-repaired'].includes(result.status), JSON.stringify(result).slice(0, 200))
  await verified(fs, plan)
  // Two backups of the same original bytes: nothing was lost between them
  const backups = recoveryFiles(fs).filter(file => file.endsWith('.bak'))
  assert.ok(backups.length >= 1)
  for (const backup of backups) assert.equal(fs.text(backup), fs.text(backups[0]))
})

test('LÍMITE documentado: un tercero que cambia el hueco después de la comprobación y del respaldo es sobrescrito sin detectarlo; el respaldo es el de antes de la comprobación', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  const original = fs.bytes(SLOT_FILES.b) as Uint8Array
  fs.hook = event => {
    if (event.process === 'repair' && event.op === 'writeAtomic' && event.path === SLOT_FILES.b && event.boundary === 'check') {
      fs.hook = undefined
      fs.seed(SLOT_FILES.b, 'lo que escribió otro justo ahora')
    }
  }
  const result = done(await go(fs, plan))
  assert.equal(result.status, 'repaired')
  assert.deepEqual(fs.bytes(result.backup as string), original, 'the copy is of what was checked, not of what the third party wrote')
  assert.ok(!recoveryFiles(fs).some(file => fs.text(file) === 'lo que escribió otro justo ahora'))
})

test('un tercero deja un estado distinto y verificable después de escribir: «conflict», nunca «repaired»', async () => {
  const fs = await scenario('R2-older')
  const plan = await planOf(fs)
  fs.hook = event => {
    if (event.op === 'writeAtomic' && event.path === SLOT_FILES.b && event.boundary === 'ack') {
      fs.hook = undefined
      // The other slot is replaced by something that is not a slot
      fs.seed(SLOT_FILES.a, 'someone else was here')
    }
  }
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'conflict')
})

// ---- The final confirmation verifies everything ----------------------------------------------------------------------------------------

test('la confirmación final verifica el commit, el blob y la cadena: si tras escribir el blob o un antecesor ya no verifican, no es «repaired»', async () => {
  const cases: [string, (fs: SimFs) => void][] = [
    ['el blob de la versión', fs => fs.corrupt(blobFile(fs, 'dos'), { flip: 0 })],
    ['el blob de un antecesor', fs => fs.corrupt(blobFile(fs, 'uno'), { flip: 0 })],
    ['el commit', fs => fs.corrupt(Object.keys(fs.state()).find(key => key.startsWith('commits/0000000002-') && key.endsWith('.json')) as string, { flip: 3 })],
  ]
  for (const [name, damage] of cases) {
    const fs = await scenario('R1-damaged')
    const plan = await planOf(fs)
    fs.hook = event => {
      if (event.op === 'writeAtomic' && event.path === SLOT_FILES.b && event.boundary === 'ack') {
        fs.hook = undefined
        damage(fs)
      }
    }
    const result = failed(await go(fs, plan))
    assert.ok(['conflict', 'unknown'].includes(result.status), `${name}: ${result.status}`)
  }
})

// ---- It only ever writes what it says ---------------------------------------------------------------------------------------------------

test('garantía de no destruir: createIfAbsent solo bajo recovery/<planId>/, writeAtomic solo el hueco del plan, ningún blob ni commit cambia, y recovery/ solo crece', async () => {
  for (const [kind] of KINDS) {
    const fs = await scenario(kind)
    const plan = await planOf(fs)
    const inner = fs.adapter('repair')
    const creates: string[] = []
    const atomics: string[] = []
    const spy: StorageAdapter = {
      ...inner,
      createIfAbsent: (path, content) => (creates.push(path), inner.createIfAbsent(path, content)),
      writeAtomic: (path, content) => (atomics.push(path), inner.writeAtomic(path, content)),
    }
    const before = fs.digest()
    done(await repair(spy, plan, { confirmed: plan.planId, locks: sharedMemoryLocks(), newAttemptId: counter(1000) }))
    assert.deepEqual(atomics, [SLOT_FILES[plan.target]], kind)
    assert.ok(creates.length >= 2 && creates.every(path => path.startsWith(`${RECOVERY_ROOT}/${plan.planId}/`)), `${kind}: ${creates.join()}`)
    const after = fs.digest()
    for (const path of Object.keys(before)) if (!path.startsWith(`${RECOVERY_ROOT}/`) && path !== SLOT_FILES[plan.target]) assert.equal(after[path], before[path], `${kind}: ${path}`)
    // recovery/ only grew
    for (const path of Object.keys(before)) if (path.startsWith(`${RECOVERY_ROOT}/`)) assert.equal(after[path], before[path], `${kind}: ${path}`)
  }
})

test('repair no usa las operaciones de lectura de recover para nada más: el fingerprint no cambia por lo que escribe en recovery/', async () => {
  const fs = await scenario('R2-older')
  const plan = await planOf(fs)
  const before = await diagnose(fs)
  done(await go(fs, plan))
  // The slot changed (so the fingerprint did), but a second repair-free read of the same state is stable and ignores recovery/
  const one = (await diagnose(fs)).fingerprint
  fs.seed(`${RECOVERY_ROOT}/${'a'.repeat(64)}/plan.${hex(9)}.json`, '{}')
  assert.equal((await diagnose(fs)).fingerprint, one)
  assert.notEqual(one, before.fingerprint)
})

// ---- Review of PR #86 -------------------------------------------------------------------------------------------------------------

// A commit prepared to be written later, from inside a hook (hooks are synchronous)
async function prepared(commit: CommitV1, n: number) {
  const encoded = await encodeCommit(commit)
  return { path: `${commitDirectory(commit.generation, encoded.id)}/${hex(n)}.json`, bytes: encoded.bytes }
}

test('already-applied exige que EL hueco del plan tenga los bytes planificados: otro hueco con la misma versión no lo sustituye', async () => {
  for (const [name, damage] of [
    ['el actor lo vacía', (fs: SimFs) => fs.corrupt(SLOT_FILES.b, 'empty')],
    ['el actor lo elimina', (fs: SimFs) => removeFile(fs, SLOT_FILES.b)],
  ] as const) {
    // a:1, b:2, a:3 — HEAD.a holds generation 3; HEAD.b (generation 2) is damaged, so the plan is an R1 aimed at HEAD.b to point at generation 3
    const { fs } = await history(['uno', 'dos', 'tres'])
    fs.corrupt(SLOT_FILES.b, { flip: 3 })
    const plan = await planOf(fs)
    assert.deepEqual([plan.action, plan.target], ['R1', 'b'], name)
    // HEAD.a holds exactly the bytes the plan would write: any slot would do for the old check
    assert.equal(await sha256(fs.bytes(SLOT_FILES.a) as Uint8Array), plan.expected.slotDigest, name)

    damage(fs)
    const head = await diagnose(fs)
    assert.deepEqual([head.head.state, head.head.generation, head.complete], ['official', 3, true], `${name}: HEAD.a is still valid`)

    const digest = fs.digest()
    const mark = fs.trace.length
    const result = failed(await go(fs, plan))
    assert.notEqual(result.status as string, 'already-applied', name)
    assert.equal(result.status, 'stale-plan', name)
    noWrites(fs, mark)
    assert.deepEqual(fs.digest(), digest, name)
    assert.deepEqual(recoveryFiles(fs), [], name)
  }
})

test('already-applied con el hueco del plan en su sitio, y no con otro: el mismo plan aplicado de verdad sigue siendo already-applied', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  fs.corrupt(SLOT_FILES.b, { flip: 3 })
  const plan = await planOf(fs)
  assert.equal(done(await go(fs, plan)).status, 'repaired')
  const mark = fs.trace.length
  assert.equal(done(await go(fs, plan)).status, 'already-applied')
  noWrites(fs, mark)
})

test('un commit válido de OTRO proyecto, anterior a la generación oficial, después de reparar: repetir el plan no es already-applied mientras exista foreign-projects', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  assert.equal(done(await go(fs, plan)).status, 'repaired')

  // Harmless first: an orphan blob changes the fingerprint and blocks nothing
  assert.ok((await stores(fs, 9000).blobs.put(bytes('un huérfano inocuo'))).ok)
  assert.equal(done(await go(fs, plan)).status, 'already-applied')

  // Now a valid commit of another project, one generation BELOW the official one (HEAD itself does not see it)
  await plant(fs, commitOf(1, null, { projectId: OTHER, appVersion: 'b-1' }), 7001)
  const report = await recover(readOnly(fs.adapter()), { projectId: PROJECT })
  assert.ok(report.ok)
  assert.equal(report.report.head.state, 'official')
  assert.ok(report.report.repairBlockers.includes('foreign-projects'))

  const mark = fs.trace.length
  const digest = fs.digest()
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'stale-plan')
  assert.notEqual(result.status as string, 'already-applied')
  noWrites(fs, mark)
  assert.deepEqual(fs.digest(), digest)
})

test('una bifurcación histórica después de reparar: repetir el plan tampoco es already-applied', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  assert.equal(done(await go(fs, plan)).status, 'repaired')
  // A second genesis: a fork below the official generation, which HEAD does not report
  await plant(fs, commitOf(1, null, { appVersion: 'otro-genesis' }), 7001)
  const report = await diagnose(fs)
  assert.equal(report.head.state, 'official')
  assert.ok(report.repairBlockers.includes('fork'))
  const mark = fs.trace.length
  const result = failed(await go(fs, plan))
  assert.equal(result.status, 'stale-plan')
  noWrites(fs, mark)
})

test('un actor introduce un commit ajeno o una bifurcación histórica DESPUÉS de publicar HEAD y ANTES de la verificación final: no se devuelve «repaired»', async () => {
  for (const [name, commit] of [
    ['commit de otro proyecto, anterior a la generación oficial', commitOf(1, null, { projectId: OTHER, appVersion: 'b-1' })],
    ['bifurcación histórica (segundo génesis)', commitOf(1, null, { appVersion: 'otro-genesis' })],
  ] as const) {
    for (const kind of ['R1-damaged', 'R2-older', 'R3-absent'] as const) {
      // R3 has a single version: the intruder is another project there (a second genesis of the same project would be the same generation)
      const fs = await scenario(kind)
      const plan = await planOf(fs)
      const intruder = await prepared(kind === 'R3-absent' ? commitOf(1, null, { projectId: OTHER, appVersion: 'b-1' }) : commit, 7001)
      fs.hook = event => {
        if (event.op === 'writeAtomic' && event.path === SLOT_FILES[plan.target] && event.boundary === 'ack') {
          fs.hook = undefined
          fs.seed(intruder.path, intruder.bytes)
        }
      }
      const result = failed(await go(fs, plan))
      assert.notEqual(result.status as string, 'repaired', `${kind}: ${name}`)
      assert.equal(result.status, 'conflict', `${kind}: ${name}`)
      // HEAD itself and the planned version still verify: the refusal is because the folder is no longer safe, not because the repair failed
      const after = await diagnose(fs)
      // (in R3 the intruder is at the official generation itself, where HEAD reports a foreign commit: there HEAD is not official any more)
      if (kind !== 'R3-absent') assert.equal(after.head.commitId, plan.expected.commitId, `${kind}: ${name}`)
      assert.ok(after.repairBlockers.length > 0, `${kind}: ${name}`)
    }
  }
})

test('un cambio inocuo (un blob huérfano) entre la comprobación y la verificación final no impide «repaired»', async () => {
  const fs = await scenario('R1-damaged')
  const plan = await planOf(fs)
  const orphan = bytes('huérfano a media reparación')
  const orphanHash = await sha256(orphan)
  fs.hook = event => {
    if (event.op === 'writeAtomic' && event.path === SLOT_FILES.b && event.boundary === 'ack') {
      fs.hook = undefined
      fs.seed(`blobs/${orphanHash.slice(0, 2)}/${orphanHash}/${hex(7777)}.bin`, orphan)
    }
  }
  assert.equal(done(await go(fs, plan)).status, 'repaired')
})
