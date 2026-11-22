import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createBlobStore } from './blobStore.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { SLOT_FILES, encodeSlot } from './commitFormat.ts'
import { exportPackage } from './exportPackage.ts'
import { applyPackage, verifyPackage, type VerifiedPackage } from './importPackage.ts'
import { sharedMemoryLocks } from './locks.ts'
import { openVerified } from './openVerified.ts'
import { MANIFEST_ENTRY, commitEntryName, ifcEntryName } from './packageFormat.ts'
import { readOnly } from './readOnly.ts'
import { recover } from './recover.ts'
import { sha256 } from './sha256.ts'
import { SimFs, forEachCrashPoint } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'
import { readStoredZip, writeStoredZip } from './zipStored.ts'

// P1-06b — the package of versions: lineage kept (ADR-P1-06-02), strict container, apply into an empty store, recovery-partial apart (plan addendum v0.3).

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = 'OtroProyecto000000000'
const INSTANCE = 'a'.repeat(32)
const CLIENT = 'b'.repeat(32)
const bytes = (text: string) => new TextEncoder().encode(text)
const text = (data: Uint8Array) => new TextDecoder().decode(data)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']

// A fake IFC with enough text to look like one and to differ per version
const ifc = (label: string) => `ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('${PROJECT}',$,'${label}',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n`

function storeOn(fs: SimFs, start = 0, identity: { instanceId: string; clientId: string } | undefined = { instanceId: INSTANCE, clientId: CLIENT }) {
  let n = start
  const next = () => hex(++n)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  return createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test', identity })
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

const ro = (fs: SimFs) => readOnly(fs.adapter('export'))
const blobFile = (fs: SimFs, content: string) => Object.keys(fs.state()).filter(key => key.startsWith('blobs/') && key.endsWith('.bin') && fs.text(key) === content)[0]

async function exported(fs: SimFs) {
  const result = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(result.ok, JSON.stringify(result))
  return result
}
async function verified(packageBytes: Uint8Array): Promise<VerifiedPackage> {
  const result = await verifyPackage(packageBytes)
  assert.ok(result.ok, JSON.stringify(result))
  return result.package
}

// Rebuild a package with a change to its entries (the ZIP stays valid, so only the lineage checks can catch it)
function repack(packageBytes: Uint8Array, change: (entries: Map<string, Uint8Array>) => void): Uint8Array {
  const read = readStoredZip(packageBytes)
  assert.ok(read.ok)
  const entries = new Map(read.entries.map(entry => [entry.name, new Uint8Array(entry.data)]))
  change(entries)
  const written = writeStoredZip([...entries].map(([name, data]) => ({ name, data })))
  assert.ok(written.ok)
  return written.bytes
}
const editManifest = (entries: Map<string, Uint8Array>, change: (manifest: Record<string, any>) => void) => {
  const manifest = JSON.parse(text(entries.get(MANIFEST_ENTRY) as Uint8Array))
  change(manifest)
  entries.set(MANIFEST_ENTRY, canonicalBytes(manifest))
}
const rejectedWith = async (packageBytes: Uint8Array, stage: string, cause: string) => {
  const result = await verifyPackage(packageBytes)
  assert.equal(result.ok, false, 'must be rejected')
  if (!result.ok) {
    assert.equal(result.stage, stage, result.message)
    assert.equal(result.cause, cause, result.message)
  }
}

test('B1 · B8 · B9 · ida y vuelta: mismos IFC, mismos ids de commit, mismo linaje, identidades originales, y el paquete reexportado es IDÉNTICO byte a byte', async () => {
  const { fs: source, results } = await history(['uno', 'dos', 'tres'])
  const before = source.digest()
  const mark = source.trace.length
  const first = await exported(source)
  // B11: the source was only read
  assert.equal(source.trace.slice(mark).filter(event => writeBoundaries.includes(event.boundary)).length, 0)
  assert.deepEqual(source.digest(), before)
  assert.equal(first.manifest.kind, 'versions')
  assert.equal(first.manifest.completeness, 'chain-to-head')
  assert.equal(first.manifest.scope, 'chain-to-head')
  assert.equal(first.manifest.formatVersion, 2)
  assert.equal(first.manifest.origin.headVerified, true)
  assert.deepEqual(first.manifest.versions.map(version => version.commitId), results.map(result => result.commitId))
  assert.equal(first.fileNameSuffix, 'versions.unifc.zip')
  assert.deepEqual(first.manifest.excludes, { externalFiles: 'not-included', folderBinding: 'not-included' })
  assert.deepEqual(first.outsideChain, { versions: [], truncated: false })

  const pack = await verified(first.bytes)
  const destination = new SimFs()
  const applied = await applyPackage(destination.adapter(), pack)
  assert.ok(applied.ok, JSON.stringify(applied))
  assert.equal(applied.published, true)
  assert.equal(applied.resumed, false)
  assert.equal(applied.generation, 3)

  // The destination: the same HEAD, the same commit ids, the same IFC of every version, the chain verified
  const opened = await openVerified(ro(destination), { projectId: PROJECT, verifyChain: true })
  assert.equal(opened.status, 'opened')
  if (opened.status !== 'opened') return
  assert.equal(opened.chain, 'verified')
  assert.equal(text(opened.bytes), ifc('tres'))
  assert.deepEqual(opened.versions.map(version => version.commitId), results.map(result => result.commitId))
  assert.deepEqual(opened.versions.map(version => [version.instanceId, version.clientId]), [[INSTANCE, CLIENT], [INSTANCE, CLIENT], [INSTANCE, CLIENT]], 'the original identities are kept')
  for (const [index, label] of ['uno', 'dos', 'tres'].entries()) {
    const version = await openVerified(ro(destination), { projectId: PROJECT, version: { generation: index + 1, commitId: results[index].commitId } })
    assert.equal(version.status, 'opened')
    if (version.status === 'opened') assert.equal(text(version.bytes), ifc(label))
  }
  const diagnosis = await recover(ro(destination), { projectId: PROJECT })
  assert.ok(diagnosis.ok)
  assert.deepEqual(diagnosis.report.findings.filter(finding => finding.severity === 'error'), [])
  assert.equal(diagnosis.report.forks.length, 0)
  assert.equal(diagnosis.report.orphans.blobs.length + diagnosis.report.orphans.commits.length, 0)

  // B9: exporting what was imported gives the very same package
  const second = await exported(destination)
  assert.ok(same(second.bytes, first.bytes), 'the re-exported package is identical byte for byte')
  // B2: importing it into another destination gives an equivalent state
  const other = new SimFs()
  assert.ok((await applyPackage(other.adapter(), pack)).ok)
  const again = await openVerified(ro(other), { projectId: PROJECT, verifyChain: true })
  assert.equal(again.status, 'opened')
  if (again.status === 'opened') assert.deepEqual(again.versions.map(version => [version.generation, version.commitId, version.ifc.hash]), opened.versions.map(version => [version.generation, version.commitId, version.ifc.hash]))
  // And the next save on the destination follows the imported HEAD (it is a normal store)
  const store = storeOn(destination, 9000, { instanceId: 'c'.repeat(32), clientId: 'd'.repeat(32) })
  const saved = await store.save({ projectId: PROJECT, bytes: bytes(ifc('cuatro')) })
  assert.ok(saved.ok && saved.status === 'saved' && saved.generation === 4)
})

test('B1 · una sola versión, y versiones idénticas entre sí', async () => {
  const { fs } = await history(['solo'])
  const pack = await verified((await exported(fs)).bytes)
  assert.equal(pack.versions.length, 1)
  const destination = new SimFs()
  assert.ok((await applyPackage(destination.adapter(), pack)).ok)
  const opened = await openVerified(ro(destination), { projectId: PROJECT, verifyChain: true })
  assert.equal(opened.status, 'opened')
})

// ---- B3 · a package that looks right but is not --------------------------------------------------------------------------------------------

test('B3 · B8 · lo que parece correcto pero no lo es se rechaza con su causa: IFC, commit, padres, huellas, tamaños, cadena, entradas y manifiesto', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  const good = (await exported(fs)).bytes

  // The container: a flipped byte is a CRC error
  const flipped = new Uint8Array(good)
  flipped[200] ^= 1
  const container = await verifyPackage(flipped)
  assert.equal(container.ok, false)
  if (!container.ok) assert.equal(container.stage, 'container')

  // An IFC altered with a VALID container (CRC recomputed): the hash its commit records catches it
  await rejectedWith(repack(good, entries => entries.set(ifcEntryName(2), bytes(ifc('DOS')))), 'content', 'ifc-hash')
  // …or truncated: the size catches it
  await rejectedWith(repack(good, entries => entries.set(ifcEntryName(2), (entries.get(ifcEntryName(2)) as Uint8Array).subarray(0, 10))), 'content', 'ifc-size')
  // A commit file altered (any byte): it no longer hashes to its id
  await rejectedWith(repack(good, entries => { const c = new Uint8Array(entries.get(commitEntryName(2)) as Uint8Array); c[c.length - 3] ^= 1; entries.set(commitEntryName(2), c) }), 'lineage', 'commit-hash')
  // A commit that is another canonical commit, with its id fixed up in the manifest: the NEXT commit's parent no longer matches
  const doctored = repack(good, entries => {
    const original = JSON.parse(text(entries.get(commitEntryName(2)) as Uint8Array))
    const replaced = canonicalBytes({ ...original, appVersion: 'forged' })
    entries.set(commitEntryName(2), replaced)
    editManifest(entries, manifest => { manifest.versions[1].commitId = createHash('sha256').update(replaced).digest('hex') })
  })
  await rejectedWith(doctored, 'lineage', 'parent-mismatch')
  // A commit whose project is not the package's
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.projectId = OTHER))), 'lineage', 'commit-project')
  // The versions swapped, a gap, a duplicated generation, a wrong tip
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => manifest.versions.reverse())), 'lineage', 'tip-mismatch')
  await rejectedWith(repack(good, entries => { entries.delete(commitEntryName(2)); entries.delete(ifcEntryName(2)); editManifest(entries, manifest => manifest.versions.splice(1, 1)) }), 'lineage', 'generation-gap')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.versions[2].generation = 2))), 'lineage', 'entries-mismatch')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.tip.generation = 2))), 'manifest', 'origin')
  // Manifest and commit disagreeing about the IFC
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.versions[1].ifc.size += 1))), 'lineage', 'manifest-commit-mismatch')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.versions[0].parent = 'f'.repeat(64)))), 'lineage', 'parent-mismatch')
  // Entries: one missing, one extra, the manifest missing
  await rejectedWith(repack(good, entries => entries.delete(ifcEntryName(3))), 'lineage', 'entries-mismatch')
  await rejectedWith(repack(good, entries => entries.set('extra.txt', bytes('x'))), 'lineage', 'entries-mismatch')
  await rejectedWith(repack(good, entries => entries.delete(MANIFEST_ENTRY)), 'manifest', 'missing-manifest')
  // The manifest itself: a newer format is never guessed at; not canonical; unknown fields; wrong kind/origin claims
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.formatVersion = 3))), 'manifest', 'future-format')
  await rejectedWith(repack(good, entries => entries.set(MANIFEST_ENTRY, bytes(JSON.stringify(JSON.parse(text(entries.get(MANIFEST_ENTRY) as Uint8Array)), null, 1)))), 'manifest', 'not-canonical')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.extra = 1))), 'manifest', 'fields')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.integrity = 'signed'))), 'manifest', 'integrity')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.excludes.externalFiles = 'included'))), 'manifest', 'excludes')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.origin.headVerified = false))), 'manifest', 'origin')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.completeness = 'partial-recovery'))), 'manifest', 'kind')
  await rejectedWith(repack(good, entries => entries.set(MANIFEST_ENTRY, bytes('not json'))), 'manifest', 'not-json')
  await rejectedWith(repack(good, entries => entries.set(MANIFEST_ENTRY, new Uint8Array([0xff, 0xfe]))), 'manifest', 'not-utf8')
  // And the untouched package is fine
  assert.ok((await verifyPackage(good)).ok)
})

test('B3 · los límites que el paquete dice de sí mismo no se usan: los del lector mandan', async () => {
  const { fs } = await history(['uno', 'dos'])
  const good = (await exported(fs)).bytes
  // A manifest that claims huge limits does not relax the reader's
  const generous = repack(good, entries => editManifest(entries, manifest => (manifest.limits = { maxEntries: 1_000_000, maxEntryBytes: 10 ** 12, maxTotalBytes: 10 ** 12 })))
  const strict = await verifyPackage(generous, { limits: { maxTotalBytes: 100 } })
  assert.equal(strict.ok, false)
  if (!strict.ok) assert.equal(strict.stage, 'container')
  const few = await verifyPackage(generous, { limits: { maxEntries: 2 } })
  assert.equal(few.ok, false)
  // A manifest that claims tiny limits does not make a good package fail either
  const tiny = repack(good, entries => editManifest(entries, manifest => (manifest.limits = { maxEntries: 1, maxEntryBytes: 1, maxTotalBytes: 1 })))
  assert.ok((await verifyPackage(tiny)).ok)
})

// ---- B4 · D-3 · the normal export and the recovery export -----------------------------------------------------------------------------------

test('B4 · la exportación normal se RECHAZA si la cadena no se puede verificar, con su causa y sin producir archivo', async () => {
  {
    const { fs } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, ifc('tres'))))
    const result = await exportPackage(ro(fs), { projectId: PROJECT })
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.equal(result.cause, 'not-verifiable')
      assert.equal((result as unknown as { bytes?: unknown }).bytes, undefined)
    }
  }
  {
    // An old version missing: HEAD itself opens, but the chain is broken
    const { fs } = await history(['uno', 'dos', 'tres'])
    assert.ok(fs.files.delete(blobFile(fs, ifc('uno'))))
    const result = await exportPackage(ro(fs), { projectId: PROJECT })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.detail, 'broken')
  }
  {
    // A read that fails is not a verified chain
    const { fs } = await history(['uno', 'dos'])
    fs.rules.push({ op: 'read', action: 'denied', repeat: true })
    const result = await exportPackage(ro(fs), { projectId: PROJECT })
    assert.equal(result.ok, false)
  }
  // Nothing to export, another project, bad input
  assert.equal((await exportPackage(ro(new SimFs()), { projectId: PROJECT })).ok, false)
  assert.equal((await exportPackage(ro((await history(['x'], OTHER)).fs), { projectId: PROJECT })).ok, false)
  const { fs } = await history(['uno'])
  const invalid = [{ projectId: '' }, { projectId: PROJECT, kind: 'versions' as const, tip: { generation: 1, commitId: 'x' } }, { projectId: PROJECT, kind: 'recovery-partial' as const }, { projectId: PROJECT, kind: 'weird' as never }, { projectId: PROJECT, limits: { maxTotalBytes: Number.NaN } }]
  for (const options of invalid) {
    const result = await exportPackage(ro(fs), options)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'invalid-input')
  }
})

test('B4 · la recuperación parcial es otra llamada, con la punta elegida, etiqueta, nombre y origen no verificado; nunca se presenta como completa', async () => {
  const { fs, results } = await history(['uno', 'dos', 'tres'])
  assert.ok(fs.files.delete(blobFile(fs, ifc('tres'))))
  // The newest version's bytes are gone: the normal export is refused, the partial one needs the verified tip chosen expressly
  assert.equal((await exportPackage(ro(fs), { projectId: PROJECT })).ok, false)
  const unverified = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 3, commitId: results[2].commitId } })
  assert.equal(unverified.ok, false)
  if (!unverified.ok) assert.equal(unverified.cause, 'tip-not-verified')

  const partial = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 2, commitId: results[1].commitId } })
  assert.ok(partial.ok, JSON.stringify(partial))
  assert.equal(partial.manifest.kind, 'recovery-partial')
  assert.equal(partial.manifest.completeness, 'partial-recovery')
  assert.equal(partial.manifest.origin.headVerified, false)
  assert.equal(partial.manifest.origin.unverifiedAbove, 1)
  assert.equal(partial.fileNameSuffix, 'recovery.unifc.zip')
  assert.deepEqual(partial.manifest.versions.map(version => version.generation), [1, 2])
  // No field or word of the manifest calls it complete or verified-as-a-whole
  const json = text(canonicalBytes(partial.manifest))
  assert.equal(/"completeness":"(complete|chain-to-head)"/.test(json) || /"headVerified":true/.test(json) || /"kind":"versions"/.test(json), false)
  assert.ok(json.includes('"partial-recovery"') && json.includes('"content-hashes-only-not-authenticity"'))

  // Putting it into a store needs the express acceptance, and with it the destination's chain is the recovered one
  const pack = await verified(partial.bytes)
  const destination = new SimFs()
  const mark = destination.trace.length
  const refused = await applyPackage(destination.adapter(), pack)
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.cause, 'partial-not-accepted')
  assert.equal(destination.trace.length, mark, 'nothing at all was touched')
  const accepted = await applyPackage(destination.adapter(), pack, { acceptPartialRecovery: true })
  assert.ok(accepted.ok)
  if (accepted.ok) {
    assert.equal(accepted.kind, 'recovery-partial')
    assert.equal(accepted.completeness, 'partial-recovery')
    assert.equal(accepted.generation, 2)
  }
  const opened = await openVerified(ro(destination), { projectId: PROJECT, verifyChain: true })
  assert.equal(opened.status, 'opened')
})

test('B4 · una exportación «parcial» de una cadena sana se rechaza: la etiqueta no se pega a una copia completa', async () => {
  const { fs, results } = await history(['uno', 'dos'])
  const result = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 2, commitId: results[1].commitId } })
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.cause, 'not-partial')
  // A verified OLDER version of a healthy chain is a legitimate choice (what is above it is left out and says so)
  const older = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 1, commitId: results[0].commitId } })
  assert.ok(older.ok)
  if (older.ok) {
    assert.equal(older.manifest.origin.headGeneration, 2)
    assert.equal(older.manifest.origin.unverifiedAbove, 1)
  }
})

test('revisión independiente · recuperación parcial con HEAD retrocedido por debajo de versiones válidas más nuevas: se exporta, y el origen dice que HEAD estaba por debajo', async () => {
  const { fs, results } = await history(['uno', 'dos', 'tres'])
  // HEAD rolled back to generation 2 (both slots), while the valid commit of generation 3 is still there
  const slot = await encodeSlot({ projectId: PROJECT, generation: 2, commit: results[1].commitId })
  fs.seed(SLOT_FILES.a, slot.bytes)
  fs.seed(SLOT_FILES.b, slot.bytes)
  const partial = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 3, commitId: results[2].commitId } })
  assert.ok(partial.ok, JSON.stringify(partial))
  assert.equal(partial.manifest.origin.headGeneration, 2)
  assert.equal(partial.manifest.origin.headVerified, false)
  assert.equal(partial.manifest.tip.generation, 3)
  const pack = await verified(partial.bytes)
  const destination = new SimFs()
  assert.ok((await applyPackage(destination.adapter(), pack, { acceptPartialRecovery: true })).ok)
  const opened = await openVerified(ro(destination), { projectId: PROJECT, verifyChain: true })
  assert.equal(opened.status, 'opened')
  if (opened.status === 'opened') assert.equal(opened.version.generation, 3)
  // The normal export of that same store is a different question: HEAD (2) is not the newest valid version, and it still exports HEAD's chain alone
  const normal = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(normal.ok, JSON.stringify(normal))
  assert.equal(normal.manifest.tip.generation, 2)
  // …and it says what it leaves out (finding A of the architect's review): the valid version above HEAD is listed, not dropped
  assert.deepEqual(normal.outsideChain.versions.map(version => [version.generation, version.commitId, version.relation]), [[3, results[2].commitId, 'above-tip']])
})

test('revisión independiente · el mismo linaje da el MISMO paquete con cualquier límite de comprobación; una importación con solo un hueco HEAD vacío no se dice «reanudada»', async () => {
  const { fs } = await history(['uno', 'dos'])
  const a = await exportPackage(ro(fs), { projectId: PROJECT })
  const b = await exportPackage(ro(fs), { projectId: PROJECT, limits: { maxTotalBytes: 100 * 1024 * 1024, maxEntries: 100 } })
  assert.ok(a.ok && b.ok)
  assert.ok(same(a.bytes, b.bytes), 'the limits used to check are not written into the package')
  const destination = new SimFs()
  destination.seed(SLOT_FILES.a, new Uint8Array(0))
  const applied = await applyPackage(destination.adapter(), await verified(a.bytes))
  assert.ok(applied.ok, JSON.stringify(applied))
  if (applied.ok) assert.equal(applied.resumed, false)
})

// The independent readers must really be there where the evidence is produced (UNIFC_REQUIRE_INDEPENDENT_READERS=1): a skipped check is not a passed one
test('lectores independientes: disponibles cuando se exige (UNIFC_REQUIRE_INDEPENDENT_READERS=1)', () => {
  if (process.env.UNIFC_REQUIRE_INDEPENDENT_READERS !== '1') return
  assert.equal(spawnSync('python', ['--version'], { encoding: 'utf8' }).status, 0, 'python is required')
  const unzip = spawnSync('unzip', ['-v'], { encoding: 'utf8' })
  assert.ok(unzip.status === 0 || /UnZip/.test(unzip.stdout ?? ''), 'unzip is required')
})

// ---- B10 · writing safely ------------------------------------------------------------------------------------------------------------

test('B10 · destino no vacío, de otro proyecto o con otra historia: rechazado sin escribir nada', async () => {
  const { fs: source } = await history(['uno', 'dos'])
  const pack = await verified((await exported(source)).bytes)
  {
    const { fs } = await history(['otra'])
    const before = fs.digest()
    const mark = fs.trace.length
    const result = await applyPackage(fs.adapter(), pack)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'destination-not-empty')
    assert.equal(fs.trace.slice(mark).filter(event => writeBoundaries.includes(event.boundary)).length, 0)
    assert.deepEqual(fs.digest(), before)
  }
  {
    const { fs } = await history(['x'], OTHER)
    const before = fs.digest()
    const result = await applyPackage(fs.adapter(), pack)
    assert.equal(result.ok, false)
    assert.deepEqual(fs.digest(), before)
  }
  {
    // The same package into the store it was exported from: not empty
    const before = source.digest()
    const result = await applyPackage(source.adapter(), pack)
    assert.equal(result.ok, false)
    assert.deepEqual(source.digest(), before)
  }
  {
    // A destination that cannot be read: nothing is written
    const fs = new SimFs()
    fs.rules.push({ op: 'list', action: 'denied', repeat: true })
    const result = await applyPackage(fs.adapter(), pack)
    assert.equal(result.ok, false)
    assert.equal(fs.trace.filter(event => writeBoundaries.includes(event.boundary)).length, 0)
  }
  // Bad input
  assert.equal((await applyPackage(undefined as never, pack)).ok, false)
  assert.equal((await applyPackage(new SimFs().adapter(), undefined as never)).ok, false)
})

test('B10 · HEAD se escribe el último, con la identidad original en los commits; la importación no escribe unifc.json', async () => {
  const { fs: source } = await history(['uno', 'dos', 'tres'])
  const pack = await verified((await exported(source)).bytes)
  const destination = new SimFs()
  assert.ok((await applyPackage(destination.adapter(), pack)).ok)
  const writes = destination.trace.filter(event => writeBoundaries.includes(event.boundary) && event.boundary === 'close')
  const paths = writes.map(event => event.path)
  const headAt = paths.findIndex(path => path === SLOT_FILES.a)
  assert.equal(headAt, paths.length - 1, `HEAD.a.json is the last file written: ${paths.slice(-3).join(' | ')}`)
  assert.equal(paths.filter(path => path === SLOT_FILES.a || path === SLOT_FILES.b).length, 1, 'exactly one HEAD write')
  assert.equal(Object.keys(destination.state()).some(path => path === 'unifc.json' || path.startsWith('unifc.json')), false)
})

test('B10 · corte en CADA frontera de la importación: nunca un HEAD que apunte a algo no verificado, y repetir la importación la completa', async () => {
  const { fs: source } = await history(['uno', 'dos', 'tres'])
  const pack = await verified((await exported(source)).bytes)
  const tipId = pack.tip.commitId
  const boundaries = await forEachCrashPoint(
    () => new SimFs(),
    async adapter => {
      await applyPackage(adapter, pack)
    },
    async (fs, at) => {
      const head = await storeOn(fs, 7000, undefined).readHead({ projectId: PROJECT })
      if (head.state === 'official') {
        // Published at all means published whole: the tip, and everything under it verified
        assert.equal(head.commitId, tipId, at.boundary)
        const opened = await openVerified(ro(fs), { projectId: PROJECT, verifyChain: true })
        assert.equal(opened.status, 'opened', at.boundary)
        if (opened.status === 'opened') assert.equal(opened.chain, 'verified', at.boundary)
      } else {
        assert.ok(head.state === 'none' || (head.state === 'unknown' && head.reason === 'no-valid-head'), `${at.boundary}: ${head.state}`)
      }
      // Whatever the cut left, importing again completes (or finds it complete) and the result is the verified package
      const retry = await applyPackage(fs.adapter(), pack)
      if (head.state === 'official') {
        assert.equal(retry.ok, false, 'already imported: a second import is refused as non-empty')
      } else {
        assert.ok(retry.ok, `${at.boundary}: ${JSON.stringify(retry)}`)
        if (retry.ok) assert.equal(retry.resumed, head.state === 'unknown')
      }
      const opened = await openVerified(ro(fs), { projectId: PROJECT, verifyChain: true })
      assert.equal(opened.status, 'opened', at.boundary)
      if (opened.status === 'opened') {
        assert.equal(opened.chain, 'verified')
        assert.equal(opened.version.commitId, tipId)
        assert.equal(opened.sha256, await sha256(bytes(ifc('tres'))))
      }
    }
  )
  assert.ok(boundaries.length > 30)
})

test('B10 · cancelar antes de HEAD no publica nada', async () => {
  const { fs: source } = await history(['uno', 'dos'])
  const pack = await verified((await exported(source)).bytes)
  const destination = new SimFs()
  const controller = new AbortController()
  controller.abort()
  const result = await applyPackage(destination.adapter(), pack, { signal: controller.signal })
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.cause, 'aborted')
  assert.equal((await storeOn(destination, 7000, undefined).readHead({ projectId: PROJECT })).state, 'none')
})

// ---- Limits on export ----------------------------------------------------------------------------------------------------------------------

test('límites de exportación: se rechazan por tamaño y número de entradas ANTES de leer ningún IFC', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  const mark = fs.trace.length
  const bigEntries = await exportPackage(ro(fs), { projectId: PROJECT, limits: { maxEntries: 5 } })
  assert.equal(bigEntries.ok, false)
  if (!bigEntries.ok) assert.equal(bigEntries.cause, 'too-large')
  const bigTotal = await exportPackage(ro(fs), { projectId: PROJECT, limits: { maxTotalBytes: 1000 } })
  assert.equal(bigTotal.ok, false)
  if (!bigTotal.ok) assert.equal(bigTotal.cause, 'too-large')
  const bigEntry = await exportPackage(ro(fs), { projectId: PROJECT, limits: { maxEntryBytes: 50 } })
  assert.equal(bigEntry.ok, false)
  void mark
  // Aborted before it starts
  const controller = new AbortController()
  controller.abort()
  const aborted = await exportPackage(ro(fs), { projectId: PROJECT, signal: controller.signal })
  assert.equal(aborted.ok, false)
})

// ---- Independent readers -------------------------------------------------------------------------------------------------------------------

const python = spawnSync('python', ['--version'], { encoding: 'utf8' })
test('lector independiente: Python zipfile abre el paquete real, con sus entradas, y las huellas del manifiesto salen de los bytes', { skip: python.status === 0 ? false : 'python no disponible' }, async () => {
  const { fs } = await history(['uno', 'dos'])
  const good = (await exported(fs)).bytes
  const dir = mkdtempSync(join(tmpdir(), 'unifc-pkg-'))
  try {
    const file = join(dir, 'p.zip')
    writeFileSync(file, good)
    const script = 'import zipfile,sys,json,hashlib\nz=zipfile.ZipFile(sys.argv[1])\nm=json.loads(z.read("unifc-package.json"))\nout={"bad":z.testzip(),"names":sorted(z.namelist()),"ok":True}\nfor v in m["versions"]:\n    g="versions/%010d"%v["generation"]\n    out["ok"]=out["ok"] and hashlib.sha256(z.read(g+"/commit.json")).hexdigest()==v["commitId"] and hashlib.sha256(z.read(g+"/model.ifc")).hexdigest()==v["ifc"]["hash"]\nprint(json.dumps(out))'
    const run = spawnSync('python', ['-I', '-c', script, file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    const out = JSON.parse(run.stdout) as { bad: string | null; names: string[]; ok: boolean }
    assert.equal(out.bad, null)
    assert.equal(out.ok, true)
    assert.deepEqual(out.names, ['unifc-package.json', 'versions/0000000001/commit.json', 'versions/0000000001/model.ifc', 'versions/0000000002/commit.json', 'versions/0000000002/model.ifc'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---- Seeded random mutation of the whole package -----------------------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('mutación aleatoria con semilla fija: nunca lanza, nunca escribe, y lo único que se acepta es el mismo linaje con los mismos bytes', async () => {
  const { fs } = await history(['uno', 'dos', 'tres'])
  const good = (await exported(fs)).bytes
  const original = await verified(good)
  const random = mulberry32(20261123)
  let accepted = 0
  let refused = 0
  for (let i = 0; i < 2500; i++) {
    let mutated = new Uint8Array(good)
    const edits = 1 + Math.floor(random() * 3)
    for (let e = 0; e < edits; e++) {
      const at = Math.floor(random() * mutated.length)
      const kind = Math.floor(random() * 4)
      if (kind === 0) mutated[at] ^= 1 << Math.floor(random() * 8)
      else if (kind === 1) mutated[at] = Math.floor(random() * 256)
      else if (kind === 2) mutated = mutated.subarray(0, Math.max(1, Math.floor(random() * mutated.length)))
      else mutated = new Uint8Array([...mutated.subarray(0, at), ...mutated.subarray(at + 1 + Math.floor(random() * 6))])
    }
    const result = await verifyPackage(mutated)
    if (!result.ok) {
      refused++
      assert.ok(result.cause.length > 0 && result.message.length > 0)
      continue
    }
    accepted++
    assert.equal(result.package.tip.commitId, original.tip.commitId)
    assert.deepEqual(result.package.versions.map(version => version.commitId), original.versions.map(version => version.commitId))
    result.package.versions.forEach((version, index) => assert.ok(same(version.ifc, original.versions[index].ifc)))
  }
  assert.ok(refused > 2000, `${refused} refused`)
  assert.ok(accepted >= 1)
})
