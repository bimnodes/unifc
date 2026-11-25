import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBlobStore } from './blobStore.ts'
import { exportPackage, exportProjectPackage } from './exportPackage.ts'
import { sharedMemoryLocks } from './locks.ts'
import { openVerified, openVerifiedWithoutBytes, type OpenResult } from './openVerified.ts'
import { readOnly } from './readOnly.ts'
import { sha256 } from './sha256.ts'
import { SimFs } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'

// MEM-4, stage 1 — `openVerifiedWithoutBytes`: the same diagnosis and choice of version as `openVerified`, without the second read of the blob and without handing bytes over. The default
// `openVerified` is untouched (its own tests, and the explicit checks here). The export uses the new variant and reads one blob file less.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = 'OtroProyecto000000000'
const bytes = (value: string) => new TextEncoder().encode(value)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const ifc = (label: string) => `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('${PROJECT}',$,'${label}',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n`

function storeOn(fs: SimFs) {
  let n = 0
  const next = () => hex(++n)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  return createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test', identity: { instanceId: 'a'.repeat(32), clientId: 'b'.repeat(32) } })
}
async function history(labels: string[], projectId = PROJECT) {
  const fs = new SimFs()
  const store = storeOn(fs)
  const results = []
  for (const label of labels) {
    const result = await store.save({ projectId, bytes: bytes(ifc(label)) })
    assert.ok(result.ok, label)
    results.push(result)
  }
  return { fs, results }
}
const ro = (fs: SimFs, process = 'p') => readOnly(fs.adapter(process))
const blobFile = (fs: SimFs, label: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === ifc(label))[0]
const reads = (fs: SimFs, file: string, from: number) => fs.trace.slice(from).filter(event => event.op === 'read' && event.boundary === 'read' && event.path === file).length
const blobReadsAny = (fs: SimFs, from: number) => fs.trace.slice(from).filter(event => event.op === 'read' && event.boundary === 'read' && event.path.startsWith('blobs/') && event.path.endsWith('.bin')).length

test('MEM-4 · una lectura completa menos: la punta se lee una vez en lugar de dos, y el resto de versiones igual', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  const files = { uno: blobFile(fs, 'uno'), dos: blobFile(fs, 'dos'), tres: blobFile(fs, 'tres') }

  // openVerified (by default, with the chain): the chain pass reads every blob once, and then it reads the opened one again to hand its bytes over
  let mark = fs.trace.length
  assert.equal((await openVerified(ro(fs), { projectId: PROJECT, verifyChain: true })).status, 'opened')
  const withBytes = { uno: reads(fs, files.uno, mark), dos: reads(fs, files.dos, mark), tres: reads(fs, files.tres, mark) }
  assert.deepEqual(withBytes, { uno: 1, dos: 1, tres: 2 })

  // The variant without bytes: every blob once, the chosen one included
  mark = fs.trace.length
  assert.equal((await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT, verifyChain: true })).status, 'verified-without-bytes')
  const without = { uno: reads(fs, files.uno, mark), dos: reads(fs, files.dos, mark), tres: reads(fs, files.tres, mark) }
  assert.deepEqual(without, { uno: 1, dos: 1, tres: 1 })

  // The export reads the IFC of every version once more, to put it in the package (and verifies it as it reads it): 2 each. Before this change the chosen one was read 3 times.
  mark = fs.trace.length
  assert.ok((await exportPackage(ro(fs), { projectId: PROJECT })).ok)
  const exported = { uno: reads(fs, files.uno, mark), dos: reads(fs, files.dos, mark), tres: reads(fs, files.tres, mark) }
  assert.deepEqual(exported, { uno: 2, dos: 2, tres: 2 })
  const beforeThisChange = { uno: withBytes.uno + 1, dos: withBytes.dos + 1, tres: withBytes.tres + 1 }
  assert.deepEqual(beforeThisChange, { uno: 2, dos: 2, tres: 3 })
  assert.equal(Object.values(beforeThisChange).reduce((a, b) => a + b, 0) - Object.values(exported).reduce((a, b) => a + b, 0), 1, 'exactly one blob read less')
})

test('MEM-4 · las tres clases de exportación (versions, project, recovery-partial) leen un blob menos', async () => {
  {
    const { fs } = await history(['solo'])
    const tip = blobFile(fs, 'solo')
    const mark = fs.trace.length
    assert.ok((await exportPackage(ro(fs), { projectId: PROJECT })).ok)
    assert.equal(reads(fs, tip, mark), 2, 'versions: verification + the read for the package')
  }
  {
    // A plain IFC has no document references: the project package has no files, and it is still a project package
    const { fs } = await history(['solo'])
    const tip = blobFile(fs, 'solo')
    const mark = fs.trace.length
    const result = await exportProjectPackage(ro(fs), { read: async () => ({ status: 'missing', reason: 'no-copy' }) }, { projectId: PROJECT })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.manifest.kind, 'project')
    assert.equal(reads(fs, tip, mark), 2, 'project: verification + the read for the package')
  }
  {
    const { fs, results } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, 'tres')))
    const chosen = blobFile(fs, 'dos')
    const mark = fs.trace.length
    const result = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 2, commitId: results[1].commitId } })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.manifest.kind, 'recovery-partial')
    assert.equal(reads(fs, chosen, mark), 2, 'recovery-partial: verification + the read for the package (it used to be 3)')
  }
})

test('el comportamiento por defecto no cambia: «opened» sigue entregando los bytes guardados y su SHA-256 verificado; la variante sin bytes no tiene ni bytes ni SHA-256', async () => {
  const { fs } = await history(['uno', 'dos'])
  const opened = await openVerified(ro(fs), { projectId: PROJECT, verifyChain: true })
  assert.equal(opened.status, 'opened')
  if (opened.status === 'opened') {
    assert.equal(new TextDecoder().decode(opened.bytes), ifc('dos'))
    assert.equal(opened.sha256, await sha256(bytes(ifc('dos'))))
    assert.equal(opened.sha256, opened.version.ifc.hash)
    assert.equal(opened.version.blob, 'ok')
  }
  const verified = await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT, verifyChain: true })
  assert.equal(verified.status, 'verified-without-bytes')
  assert.equal('bytes' in verified, false)
  assert.equal('sha256' in verified, false)
  if (verified.status === 'verified-without-bytes' && opened.status === 'opened') {
    // Same diagnosis, same version, same list, same words about the chain
    assert.deepEqual(verified.version, opened.version)
    assert.deepEqual(verified.versions, opened.versions)
    assert.deepEqual(verified.findings, opened.findings)
    assert.equal(verified.chain, opened.chain)
    assert.equal(verified.isOfficial, opened.isOfficial)
    assert.equal(verified.projectId, opened.projectId)
    assert.equal(verified.diagnosisComplete, opened.diagnosisComplete)
    assert.equal(verified.version.blob, 'ok')
    assert.equal(verified.chain, 'verified')
  }
})

// ---- The same verdicts and the same refusals, scenario by scenario ---------------------------------------------------------------------------------------------------------

interface Scenario {
  name: string
  build: () => Promise<{ fs: SimFs; extra?: Partial<Parameters<typeof openVerified>[1]>; adapterOf?: (fs: SimFs) => Parameters<typeof readOnly>[0] }>
}
const scenarios: Scenario[] = [
  { name: 'sana: HEAD', build: async () => ({ fs: (await history(['uno', 'dos', 'tres'])).fs }) },
  {
    name: 'sana: una versión anterior elegida a mano',
    build: async () => {
      const { fs, results } = await history(['uno', 'dos', 'tres'])
      return { fs, extra: { version: { generation: 1, commitId: results[0].commitId } } }
    },
  },
  {
    name: 'el blob de la punta falta: se ofrece la anterior',
    build: async () => {
      const { fs } = await history(['uno', 'dos', 'tres'])
      assert.ok(fs.files.delete(blobFile(fs, 'tres')))
      return { fs }
    },
  },
  {
    name: 'el blob de la punta está corrupto (misma longitud)',
    build: async () => {
      const { fs } = await history(['uno', 'dos'])
      fs.seed(blobFile(fs, 'dos'), bytes(ifc('DOS')))
      return { fs }
    },
  },
  {
    name: 'una sola versión sin blob: nada que ofrecer',
    build: async () => {
      const { fs } = await history(['uno'])
      assert.ok(fs.files.delete(blobFile(fs, 'uno')))
      return { fs }
    },
  },
  {
    name: 'versión elegida a mano con el blob corrupto',
    build: async () => {
      const { fs, results } = await history(['uno', 'dos', 'tres'])
      fs.seed(blobFile(fs, 'dos'), bytes(ifc('DOS')))
      return { fs, extra: { version: { generation: 2, commitId: results[1].commitId } } }
    },
  },
  {
    name: 'versión elegida a mano con el blob ausente',
    build: async () => {
      const { fs, results } = await history(['uno', 'dos', 'tres'])
      assert.ok(fs.files.delete(blobFile(fs, 'dos')))
      return { fs, extra: { version: { generation: 2, commitId: results[1].commitId } } }
    },
  },
  {
    name: 'ascendencia rota con la punta íntegra: se verifica, la cadena es «broken»',
    build: async () => {
      const { fs } = await history(['uno', 'dos', 'tres'])
      assert.ok(fs.files.delete(blobFile(fs, 'uno')))
      return { fs }
    },
  },
  {
    name: 'límite de tamaño: la versión oficial no cabe y se ofrece la pequeña',
    build: async () => ({ fs: (await history(['uno', 'a-bit-longer-content'])).fs, extra: { maxBytes: ifc('uno').length } }),
  },
  {
    name: 'límite de tamaño: una versión elegida a mano mayor que el máximo',
    build: async () => {
      const { fs, results } = await history(['uno', 'dos'])
      return { fs, extra: { maxBytes: 5, version: { generation: 2, commitId: results[1].commitId } } }
    },
  },
  { name: 'otro proyecto', build: async () => ({ fs: (await history(['uno'], OTHER)).fs }) },
  { name: 'carpeta vacía', build: async () => ({ fs: new SimFs() }) },
  {
    name: 'versión que no existe',
    build: async () => {
      const { fs, results } = await history(['uno'])
      return { fs, extra: { version: { generation: 9, commitId: results[0].commitId } } }
    },
  },
  {
    name: 'lecturas denegadas: no es corrupción',
    build: async () => {
      const { fs } = await history(['uno', 'dos'])
      fs.rules.push({ op: 'read', action: 'denied', repeat: true })
      return { fs }
    },
  },
  {
    name: 'un almacén que lanza una excepción',
    build: async () => {
      const { fs } = await history(['uno'])
      return { fs, adapterOf: (source: SimFs) => ({ ...source.adapter('boom'), read: async () => { throw new Error('boom') } }) }
    },
  },
  { name: 'maxBytes inválido', build: async () => ({ fs: (await history(['uno'])).fs, extra: { maxBytes: Number.NaN } }) },
]

for (const scenario of scenarios) {
  test(`paridad · ${scenario.name}: mismo veredicto, misma causa y misma lista que openVerified`, async () => {
    const { fs, extra, adapterOf } = await scenario.build()
    const storageA = adapterOf ? readOnly(adapterOf(fs)) : ro(fs, 'a')
    const storageB = adapterOf ? readOnly(adapterOf(fs)) : ro(fs, 'b')
    const a = await openVerified(storageA, { projectId: PROJECT, verifyChain: true, ...extra })
    const b = await openVerifiedWithoutBytes(storageB, { projectId: PROJECT, verifyChain: true, ...extra })
    if (a.status === 'opened') {
      assert.equal(b.status, 'verified-without-bytes', JSON.stringify({ ...b, bytes: undefined }).slice(0, 300))
      if (b.status === 'verified-without-bytes') {
        assert.deepEqual(b.version, a.version)
        assert.deepEqual(b.versions, a.versions)
        assert.deepEqual(b.findings, a.findings)
        assert.equal(b.chain, a.chain)
        assert.equal(b.isOfficial, a.isOfficial)
        assert.equal(b.diagnosisComplete, a.diagnosisComplete)
      }
    } else {
      // Not opened: the very same answer, field by field (status, cause, problem, message, offer, versions, findings)
      assert.deepEqual(b, a)
    }
  })
}

test('sin verifyChain: true no hay veredicto (se rechaza sin leer nada), y los tipos no dejan pasar esa llamada ni tomar el resultado por un «opened»', async () => {
  const { fs } = await history(['uno'])
  const mark = fs.trace.length
  // @ts-expect-error verifyChain is required
  const missing = await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT })
  // @ts-expect-error verifyChain can only be true
  const falsy = await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT, verifyChain: false })
  for (const result of [missing, falsy]) {
    assert.equal(result.status, 'cannot-open')
    if (result.status === 'cannot-open') assert.equal(result.cause, 'invalid-input')
  }
  assert.equal(fs.trace.length, mark, 'nothing at all was read')

  const verified = await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT, verifyChain: true })
  assert.equal(verified.status, 'verified-without-bytes')
  if (verified.status === 'verified-without-bytes') {
    // @ts-expect-error there are no bytes in this result
    void verified.bytes
    // @ts-expect-error nor a SHA-256 of bytes
    void verified.sha256
    // @ts-expect-error it is not an OpenResult: it can never be taken for an `opened`
    const asOpenResult: OpenResult = verified
    void asOpenResult
  }
})

test('cancelación: ya cancelada no lee ningún blob; cancelada durante la verificación de la cadena es «aborted»; nunca un veredicto', async () => {
  {
    const { fs } = await history(['uno', 'dos'])
    const mark = fs.trace.length
    const controller = new AbortController()
    controller.abort()
    const result = await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT, verifyChain: true, signal: controller.signal })
    assert.equal(result.status, 'cannot-open')
    if (result.status === 'cannot-open') assert.equal(result.cause, 'aborted')
    assert.equal(blobReadsAny(fs, mark), 0)
    // Exactly what openVerified answers
    assert.deepEqual(result, await openVerified(ro(fs), { projectId: PROJECT, verifyChain: true, signal: controller.signal }))
  }
  {
    const { fs } = await history(['uno', 'dos'])
    const controller = new AbortController()
    fs.hook = event => {
      if (event.op === 'read' && event.boundary === 'read' && event.path.endsWith('.bin')) controller.abort()
    }
    const result = await openVerifiedWithoutBytes(ro(fs), { projectId: PROJECT, verifyChain: true, signal: controller.signal })
    assert.notEqual(result.status, 'verified-without-bytes')
    if (result.status === 'cannot-open') assert.equal(result.cause, 'aborted')
  }
})

test('el almacén es de solo lectura: ninguna escritura llega, ni siquiera por el lector de blobs', async () => {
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
  const before = fs.digest()
  await openVerifiedWithoutBytes(spy, { projectId: PROJECT, verifyChain: true })
  assert.equal(writes, 0)
  assert.deepEqual(fs.digest(), before)
})
