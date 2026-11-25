import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { generateProjectIfc, type Reference } from '../../newProject/generateProjectIfc.ts'
import { build } from '../../newProject/levels.ts'
import { encodeText } from '../../projectSetup/ifcSetup.ts'
import { createBlobStore } from './blobStore.ts'
import { exportPackage, exportProjectPackage } from './exportPackage.ts'
import { sharedMemoryLocks } from './locks.ts'
import { readOnly } from './readOnly.ts'
import type { ResourceRef, ResourceSource } from './resources.ts'
import { sha256 } from './sha256.ts'
import { SimFs, type BoundaryEvent } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'

// MEM-4, stage 1 — what `exportPackage` / `exportProjectPackage` produce and refuse must NOT depend on how they verify the version they export. This file only uses the public export
// API, so it is meant to pass UNCHANGED before and after the export stops asking `openVerified` for bytes it never used: the ZIP is byte-identical (fixed SHA-256 below, taken from the
// code before the change), the refusals keep their causes, a blob that changes before the read that builds the ZIP is refused, and cancellation behaves the same, for the three kinds.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const INSTANCE = 'a'.repeat(32)
const CLIENT = 'b'.repeat(32)
const bytes = (value: string) => new TextEncoder().encode(value)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']
const ifc = (label: string) => `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('${PROJECT}',$,'${label}',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n`

function storeOn(fs: SimFs) {
  let n = 0
  const next = () => hex(++n)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  return createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test', identity: { instanceId: INSTANCE, clientId: CLIENT } })
}
async function historyOf(contents: Uint8Array[]) {
  const fs = new SimFs()
  const store = storeOn(fs)
  const results = []
  for (const content of contents) {
    const result = await store.save({ projectId: PROJECT, bytes: content })
    assert.ok(result.ok)
    results.push(result)
  }
  return { fs, results }
}
const history = (labels: string[]) => historyOf(labels.map(label => bytes(ifc(label))))
const ro = (fs: SimFs) => readOnly(fs.adapter('export'))
const blobFile = (fs: SimFs, content: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === content)[0]
const isBlobRead = (event: BoundaryEvent, path: string) => event.op === 'read' && event.boundary === 'read' && event.path === path
const blobReads = (fs: SimFs, path: string, from = 0) => fs.trace.slice(from).filter(event => isBlobRead(event, path)).length

const PLAN: Reference = { name: 'Grundriss EG.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.0125, offset: { x: 2.5, y: -1.25 } } }
const DOC: Reference = { name: 'Gutachten.docx', kind: 'attachment', levelName: 'Erdgeschoss' }
// `generateProjectIfc` writes random GlobalIds and the current time: both are fixed WHILE it runs (and restored right after), so the package is the same in every process
function projectIfc(): Uint8Array {
  let counter = 0
  const random = mock.method(globalThis.crypto, 'getRandomValues', ((array: Uint8Array) => {
    for (let i = 0; i < array.length; i++) array[i] = (++counter * 37 + i * 11) & 255
    return array
  }) as never)
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 25, 12, 0, 0) })
  try {
    return encodeText(generateProjectIfc({ name: 'Proyecto', language: 'de', levels: build(1, 2, 'de'), references: [PLAN, DOC], catalog: [] }))
  } finally {
    mock.timers.reset()
    random.mock.restore()
  }
}
const source: ResourceSource = {
  read: async (request: ResourceRef) => (request.name === PLAN.name ? { status: 'ok', bytes: bytes('%PDF-1.7 plan') } : request.name === DOC.name ? { status: 'ok', bytes: bytes('PK docx') } : { status: 'missing', reason: 'no-copy' }),
}

// SHA-256 of the packages that the code produced BEFORE this change, for these fixed fixtures (nothing in them depends on the clock or on randomness)
const GOLDEN: Record<string, string> = {
  versions3: '70adc837120b10602a0da6b1f3b3a714da4cf3b115443e4a8ccff28e571ad713',
  versions1: '5ed5ff91177b0e2dc105dc0d8f3f1af759c4c66b1ed858ad5108c74fe3f986d4',
  project: '25a0fab738c69d2f0b622ffcb014501ab9e9fe9690889dc5a2a7a21028a883f8',
  recoveryPartial: '3e4d168f1e4e9e5f34e9ced101e1395863762de7447bd8d72cce01861c49146a',
}
test('MEM-4 · el ZIP de cada tipo (versions, project, recovery-partial) es IDÉNTICO byte a byte al que producía el código anterior, y el origen solo se lee', async () => {
  {
    const { fs } = await history(['uno', 'dos', 'tres'])
    const before = fs.digest()
    const mark = fs.trace.length
    const result = await exportPackage(ro(fs), { projectId: PROJECT })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(await sha256(result.bytes), GOLDEN.versions3)
    assert.equal(fs.trace.slice(mark).filter(event => writeBoundaries.includes(event.boundary)).length, 0, 'the source was only read')
    assert.deepEqual(fs.digest(), before)
  }
  {
    const { fs } = await history(['solo'])
    const result = await exportPackage(ro(fs), { projectId: PROJECT })
    assert.ok(result.ok)
    assert.equal(await sha256(result.bytes), GOLDEN.versions1)
  }
  {
    const { fs } = await historyOf([projectIfc()])
    const result = await exportProjectPackage(ro(fs), source, { projectId: PROJECT })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.manifest.kind, 'project')
    assert.equal(result.resources?.included, 2)
    assert.equal(await sha256(result.bytes), GOLDEN.project)
  }
  {
    const { fs, results } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, ifc('tres'))))
    const result = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 2, commitId: results[1].commitId } })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.manifest.kind, 'recovery-partial')
    assert.equal(await sha256(result.bytes), GOLDEN.recoveryPartial)
  }
})

test('MEM-4 · blobs ausentes, corruptos o demasiado grandes: la exportación se rechaza con la misma causa y sin producir archivo', async () => {
  const refused = (result: Awaited<ReturnType<typeof exportPackage>>) => {
    assert.equal(result.ok, false)
    assert.equal((result as unknown as { bytes?: unknown }).bytes, undefined, 'no file')
    return result as Extract<typeof result, { ok: false }>
  }
  {
    // The newest version's blob is gone
    const { fs } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, ifc('tres'))))
    assert.equal(refused(await exportPackage(ro(fs), { projectId: PROJECT })).cause, 'not-verifiable')
  }
  {
    // The newest version's blob is corrupt (same length, other bytes)
    const { fs } = await history(['uno', 'dos', 'tres'])
    fs.seed(blobFile(fs, ifc('tres')), bytes(ifc('TRES')))
    assert.equal(refused(await exportPackage(ro(fs), { projectId: PROJECT })).cause, 'not-verifiable')
  }
  {
    // An older version's blob is gone: HEAD opens, the chain is broken
    const { fs } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, ifc('uno'))))
    const result = refused(await exportPackage(ro(fs), { projectId: PROJECT }))
    assert.equal(result.cause, 'not-verifiable')
    assert.equal(result.detail, 'broken')
  }
  {
    // An older version's blob is corrupt
    const { fs } = await history(['uno', 'dos', 'tres'])
    fs.seed(blobFile(fs, ifc('dos')), bytes(ifc('DOS')))
    const result = refused(await exportPackage(ro(fs), { projectId: PROJECT }))
    assert.equal(result.cause, 'not-verifiable')
  }
  {
    // Too large for the entry limit: refused, and the oversized blob is never read
    const { fs } = await history(['uno', 'dos', 'tres'])
    const tip = blobFile(fs, ifc('tres'))
    const mark = fs.trace.length
    const result = refused(await exportPackage(ro(fs), { projectId: PROJECT, limits: { maxEntryBytes: ifc('tres').length - 1 } }))
    assert.ok(result.cause === 'not-verifiable' || result.cause === 'too-large', result.cause)
    assert.equal(blobReads(fs, tip, mark), 0, 'the oversized blob was never read')
  }
  {
    // recovery-partial with a tip whose blob is gone or corrupt: the tip is not verified
    const { fs, results } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, ifc('tres'))))
    assert.equal(refused(await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 3, commitId: results[2].commitId } })).cause, 'tip-not-verified')
    fs.seed(blobFile(fs, ifc('dos')), bytes(ifc('DOS')))
    assert.equal(refused(await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 2, commitId: results[1].commitId } })).cause, 'tip-not-verified')
  }
  {
    // The same refusals for the project kind
    const { fs } = await historyOf([projectIfc()])
    const file = Object.keys(fs.state()).find(key => key.startsWith('blobs/') && key.endsWith('.bin'))!
    fs.seed(file, new Uint8Array(fs.state()[file].length))
    const result = await exportProjectPackage(ro(fs), source, { projectId: PROJECT })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'not-verifiable')
  }
})

// What the export reads of ONE blob file, run once to learn it, then run again changing the blob right before the LAST read of it: the read that builds the ZIP.
async function changedBeforeLastRead(labels: string[], target: string, change: (fs: SimFs, file: string) => void, boundary: 'read' | 'size') {
  const probe = await history(labels)
  const file = blobFile(probe.fs, ifc(target))
  const mark = probe.fs.trace.length
  assert.ok((await exportPackage(ro(probe.fs), { projectId: PROJECT })).ok)
  const total = probe.fs.trace.slice(mark).filter(event => event.path === file && event.boundary === boundary && (boundary === 'read' ? event.op === 'read' : event.op === 'size')).length
  assert.ok(total >= 2, `the blob is read at least twice (${total})`)

  const { fs } = await history(labels)
  let seen = 0
  fs.hook = event => {
    if (event.path === file && event.boundary === boundary && ++seen === total) change(fs, file)
  }
  return exportPackage(ro(fs), { projectId: PROJECT })
}

test('MEM-4 · si un blob cambia entre la verificación y la lectura que construye el ZIP, la exportación se rechaza y no entrega archivo (punta y versión anterior; mismos bytes o tamaño distinto)', async () => {
  for (const target of ['tres', 'uno']) {
    const sameLength = await changedBeforeLastRead(['uno', 'dos', 'tres'], target, (fs, file) => fs.seed(file, bytes(ifc(target.toUpperCase()))), 'read')
    assert.equal(sameLength.ok, false, `${target}: same length, other bytes`)
    if (!sameLength.ok) assert.equal(sameLength.cause, 'not-verifiable')
    assert.equal((sameLength as unknown as { bytes?: unknown }).bytes, undefined)

    const shorter = await changedBeforeLastRead(['uno', 'dos', 'tres'], target, (fs, file) => fs.seed(file, bytes(ifc(target)).slice(0, 10)), 'size')
    assert.equal(shorter.ok, false, `${target}: another size`)
    if (!shorter.ok) assert.equal(shorter.cause, 'not-verifiable')
    assert.equal((shorter as unknown as { bytes?: unknown }).bytes, undefined)
  }
})

test('MEM-4 · cancelaciones: antes de empezar, durante la verificación de la cadena y entre las lecturas de las versiones; nunca un archivo', async () => {
  {
    // Already cancelled: nothing of the blobs is read
    const { fs } = await history(['uno', 'dos', 'tres'])
    const mark = fs.trace.length
    const controller = new AbortController()
    controller.abort()
    const result = await exportPackage(ro(fs), { projectId: PROJECT, signal: controller.signal })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'aborted')
    assert.equal(fs.trace.slice(mark).filter(event => event.path.endsWith('.bin') && event.boundary === 'read').length, 0)
  }
  {
    // Cancelled while the chain is being verified: at the very first read of any blob
    const { fs } = await history(['uno', 'dos', 'tres'])
    const controller = new AbortController()
    fs.hook = event => {
      if (event.op === 'read' && event.boundary === 'read' && event.path.endsWith('.bin')) controller.abort()
    }
    const result = await exportPackage(ro(fs), { projectId: PROJECT, signal: controller.signal })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'aborted')
  }
  {
    // Cancelled while the IFC of the first version is being read for the package: the next version is not read and nothing is returned
    const probe = await history(['uno', 'dos', 'tres'])
    const first = blobFile(probe.fs, ifc('uno'))
    const mark = probe.fs.trace.length
    assert.ok((await exportPackage(ro(probe.fs), { projectId: PROJECT })).ok)
    const total = blobReads(probe.fs, first, mark)

    const { fs } = await history(['uno', 'dos', 'tres'])
    const controller = new AbortController()
    let seen = 0
    fs.hook = event => {
      if (isBlobRead(event, first) && ++seen === total) controller.abort()
    }
    const second = blobFile(fs, ifc('dos'))
    const mark2 = fs.trace.length
    const result = await exportPackage(ro(fs), { projectId: PROJECT, signal: controller.signal })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'aborted')
    // The recover pass reads every blob once; the read that builds the package must not have started for the second version
    assert.equal(blobReads(fs, second, mark2), 1, 'only the verification read of the second version happened')
  }
  {
    // The project kind honours cancellation too
    const { fs } = await historyOf([projectIfc()])
    const controller = new AbortController()
    controller.abort()
    const result = await exportProjectPackage(ro(fs), source, { projectId: PROJECT, signal: controller.signal })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'aborted')
  }
})
