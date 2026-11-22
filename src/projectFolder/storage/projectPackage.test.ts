import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { generateProjectIfc, type Reference } from '../../newProject/generateProjectIfc.ts'
import { build } from '../../newProject/levels.ts'
import { readPlanRefs } from '../../projectSetup/ifcPlans.ts'
import { encodeText } from '../../projectSetup/ifcSetup.ts'
import { createBlobStore } from './blobStore.ts'
import { canonicalBytes } from './canonicalJson.ts'
import { SLOT_FILES, commitDirectory, encodeCommit, encodeSlot, type CommitV1 } from './commitFormat.ts'
import { exportPackage, exportProjectPackage } from './exportPackage.ts'
import { applyPackage, importPackageBytes, recreatableFiles, verifyPackage } from './importPackage.ts'
import { sharedMemoryLocks } from './locks.ts'
import { openVerified } from './openVerified.ts'
import { MANIFEST_ENTRY, resourceEntryName, type PackageResource } from './packageFormat.ts'
import { readOnly } from './readOnly.ts'
import { recover } from './recover.ts'
import { judgeRelink } from '../experimental/relink.ts'
import { describeProject, inventoryResources, type ResourceRead, type ResourceRef, type ResourceSource } from './resources.ts'
import { sha256 } from './sha256.ts'
import { SimFs } from './simFs.ts'
import { createVersionStore } from './versionStore.ts'
import { readStoredZip, writeStoredZip } from './zipStored.ts'

// P1-06b′ — the `project` package (resources of HEAD through an injected source), and the answers to findings A (valid versions outside the chain of HEAD) and B (the trust
// boundary of the verified package) of the architect's review. Plan addendum v0.4.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const writeBoundaries = ['mkdir', 'open', 'write', 'close', 'ack']
const bytes = (value: string) => new TextEncoder().encode(value)
const text = (data: Uint8Array) => new TextDecoder().decode(data)
const hex = (n: number) => n.toString(16).padStart(32, '0')
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0
const ro = (fs: SimFs) => readOnly(fs.adapter('export'))

// Real-looking names: spaces, accents, German letters, a very long one, the same name on two levels, a quote
const NAME_PLAN_EG = 'Grundriß Erdgeschoß – Äußere Wände (Größe A1) ñ é.pdf'
const NAME_PLAN_OG = 'Grundriss.pdf'
const NAME_PLAN_DG = 'Grundriss.pdf'
const NAME_LONG = `${'Sehr lange Planbezeichnung ü '.repeat(8)}Ende.dxf`
const NAME_DOC = "Gutachten d'Arc – Prüfbericht.docx"
const NAME_MODEL = 'Modelo Arquitectura (versión final).ifc'

function ifcWith(references: Reference[]): Uint8Array {
  return encodeText(generateProjectIfc({ name: 'Proyecto', language: 'de', levels: build(1, 2, 'de'), references, catalog: [] }))
}
const FULL: Reference[] = [
  { name: NAME_PLAN_EG, kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 2, scale: 0.0125, offset: { x: 2.5, y: -1.25 } } },
  { name: NAME_PLAN_OG, kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.002, offset: { x: 0, y: 4 } } },
  { name: NAME_PLAN_DG, kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.5, offset: { x: -3, y: 1 } } },
  { name: NAME_LONG, kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.01, offset: { x: 1, y: 1 } } },
  { name: NAME_DOC, kind: 'attachment', levelName: 'Erdgeschoss' },
  { name: NAME_MODEL, kind: 'linked-model' },
]

function storeOn(fs: SimFs, start = 0) {
  let n = start
  const next = () => hex(++n)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  return createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'test', identity: { instanceId: 'a'.repeat(32), clientId: 'b'.repeat(32) } })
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

// A source of files by real name (what the editor's browser store would be), with ways to fail
function sourceOf(files: Record<string, Uint8Array | ResourceRead | 'throw' | 'garbage'>, seen: { maxBytes: number[] } = { maxBytes: [] }): ResourceSource {
  return {
    read: async (request: ResourceRef, limits) => {
      seen.maxBytes.push(limits.maxBytes)
      const answer = files[`${request.levelName}|${request.name}`] ?? files[request.name]
      if (answer === 'throw') throw new Error('permission denied')
      if (answer === 'garbage') return 'garbage' as never
      if (answer === undefined) return { status: 'missing', reason: 'no-copy' }
      if (answer instanceof Uint8Array) return { status: 'ok', bytes: answer }
      return answer
    },
  }
}
const FILES = (): Record<string, Uint8Array> => ({
  [NAME_PLAN_EG]: bytes('%PDF-1.7 eg'),
  [NAME_PLAN_OG]: bytes('%PDF-1.7 og'),
  [NAME_LONG]: bytes('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n'),
  [NAME_DOC]: bytes('PK docx'),
  [NAME_MODEL]: bytes('ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n'),
})

async function exportedProject(fs: SimFs, source: ResourceSource, limits?: Parameters<typeof exportProjectPackage>[2]['limits']) {
  const result = await exportProjectPackage(ro(fs), source, { projectId: PROJECT, limits })
  assert.ok(result.ok, JSON.stringify(result))
  return result
}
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

// ---- The inventory ------------------------------------------------------------------------------------------------------------------

test('R1 · N1 · el inventario del IFC de HEAD: todas las referencias, nombres reales intactos, colocación de los planos, y el mismo nombre en dos plantas son dos recursos', () => {
  const inventory = inventoryResources(ifcWith(FULL))
  assert.equal(inventory.resources.length, 6)
  assert.equal(inventory.unmarkedDocumentReferences, 0)
  assert.deepEqual(inventory.resources.map(resource => resource.name), [NAME_PLAN_EG, NAME_PLAN_OG, NAME_PLAN_DG, NAME_LONG, NAME_DOC, NAME_MODEL])
  assert.deepEqual(inventory.resources.map(resource => resource.kind), ['plan', 'plan', 'plan', 'plan', 'attachment', 'linked-model'])
  assert.deepEqual(inventory.resources.map(resource => resource.levelName), ['Erdgeschoss', '1. Obergeschoss', 'Erdgeschoss', '1. Obergeschoss', 'Erdgeschoss', null])
  assert.deepEqual(inventory.resources[0].placement, { page: 2, scale: 0.0125, offset: { x: 2.5, y: -1.25 } })
  assert.deepEqual(inventory.resources[1].placement, { page: null, scale: 0.002, offset: { x: 0, y: 4 } })
  assert.equal(inventory.resources[4].placement, null)
  assert.equal(new Set(inventory.resources.map(resource => resource.referenceId)).size, 6, 'two references called «Grundriss.pdf» are still two')
  // Nothing marked, nothing listed
  assert.deepEqual(inventoryResources(encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog: [] }))).resources, [])
})

// ---- The project package: complete, round trip ----------------------------------------------------------------------------------------

test('R2 · R3 · N1 · proyecto completo: todo incluido, nombres reales solo en el manifiesto (UTF-8), rutas del ZIP generadas, ida y vuelta, y el paquete reexportado es idéntico', async () => {
  const ifc = ifcWith(FULL)
  const { fs } = await historyOf([ifc])
  const files = FILES()
  // The same real name on two levels: each has its own file
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('%PDF-1.7 dg')
  files[`1. Obergeschoss|${NAME_PLAN_OG}`] = bytes('%PDF-1.7 og')
  const seen = { maxBytes: [] as number[] }
  const result = await exportedProject(fs, sourceOf(files, seen))
  assert.equal(result.manifest.kind, 'project')
  assert.equal(result.manifest.completeness, 'complete')
  assert.equal(result.manifest.scope, 'chain-to-head')
  assert.equal(result.manifest.resourceScope, 'head-references-only')
  assert.equal(result.manifest.historicalReferences, 'not-included')
  assert.deepEqual(result.resources, { included: 6, missing: 0 })
  assert.equal(result.fileNameSuffix, 'unifc.zip')
  assert.ok(seen.maxBytes.every(limit => limit > 0 && limit <= 50 * 1024 * 1024), 'the source is told how much it may return')

  // The ZIP holds only generated names; every real name is metadata
  const zip = readStoredZip(result.bytes)
  assert.ok(zip.ok)
  const entryNames = zip.entries.map(entry => entry.name)
  for (const name of [NAME_PLAN_EG, NAME_PLAN_OG, NAME_LONG, NAME_DOC, NAME_MODEL, 'ß', 'Ä', 'ñ']) assert.equal(entryNames.some(entry => entry.includes(name)), false, `a real name leaked into an entry name: ${name}`)
  assert.ok(entryNames.every(name => name === MANIFEST_ENTRY || name.startsWith('versions/') || /^resources\/[0-9a-f]{64}$/.test(name)))
  const manifestText = text(zip.entries.find(entry => entry.name === MANIFEST_ENTRY)!.data)
  assert.ok(manifestText.includes('Grundriß Erdgeschoß – Äußere Wände') && manifestText.includes('Prüfbericht'), 'the real names are in the manifest, as UTF-8')

  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok, JSON.stringify(verified))
  const pack = verified.package
  assert.equal(pack.resources?.length, 6)
  // R3: the tip of the package is, byte for byte, the version that was saved; the placement of each plan is the one the IFC says
  assert.ok(same(pack.versions[0].ifc, ifc))
  const tipPlans = readPlanRefs(pack.versions[0].ifc)
  for (const resource of pack.manifest.resources ?? []) {
    if (resource.kind !== 'plan') continue
    const plan = tipPlans.find(candidate => candidate.id === resource.referenceId)
    assert.deepEqual(resource.placement, plan && { page: plan.page, scale: plan.scale, offset: plan.offset })
  }
  const description = describeProject(pack)
  assert.equal(description.pending.length, 0)
  assert.equal(description.included.length, 6)
  assert.equal(description.historicalReferences, 'not-included')

  // R2: the files come back byte for byte, with their real names
  const restored = await recreatableFiles(pack)
  assert.ok(restored.ok)
  const back = restored.files
  assert.deepEqual(back.map(item => item.resource.name), [NAME_PLAN_EG, NAME_PLAN_OG, NAME_PLAN_DG, NAME_LONG, NAME_DOC, NAME_MODEL])
  for (const item of back) assert.ok(same(item.bytes, (files[`${item.resource.levelName}|${item.resource.name}`] ?? files[item.resource.name]) as Uint8Array), item.resource.name)

  // Into an empty store and out again: the same package, byte for byte
  const destination = new SimFs()
  const imported = await importPackageBytes(destination.adapter(), result.bytes)
  assert.ok(imported.ok, JSON.stringify(imported))
  const opened = await openVerified(readOnly(destination.adapter()), { projectId: PROJECT, verifyChain: true })
  assert.equal(opened.status, 'opened')
  if (opened.status === 'opened') assert.ok(same(opened.bytes, ifc))
  const again = await exportedProject(destination, sourceOf(files))
  assert.ok(same(again.bytes, result.bytes), 'the re-exported project package is identical byte for byte')
})

test('N1 · contenido repetido: una entrada para dos referencias; el mismo nombre con otro contenido: dos entradas', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const files = FILES()
  files[`1. Obergeschoss|${NAME_PLAN_OG}`] = bytes('same content')
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('same content') // another reference, the same bytes
  const result = await exportedProject(fs, sourceOf(files))
  const zip = readStoredZip(result.bytes)
  assert.ok(zip.ok)
  assert.equal(zip.entries.filter(entry => entry.name.startsWith('resources/')).length, 5, 'six references, five distinct contents')
  const resources = result.manifest.resources as PackageResource[]
  const og = resources.find(resource => resource.name === NAME_PLAN_OG && resource.levelName === '1. Obergeschoss')!
  const dg = resources.find(resource => resource.name === NAME_PLAN_DG && resource.levelName === 'Erdgeschoss')!
  assert.equal(og.sha256, dg.sha256)
  assert.notEqual(og.referenceId, dg.referenceId)
  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok)
  // Two references of one name but different contents are two entries, each under its own hash
  const files2 = FILES()
  files2[`1. Obergeschoss|${NAME_PLAN_OG}`] = bytes('one')
  files2[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('another')
  const result2 = await exportedProject(fs, sourceOf(files2))
  const names2 = (readStoredZip(result2.bytes) as { entries: { name: string }[] }).entries.filter(entry => entry.name.startsWith('resources/'))
  assert.equal(names2.length, 6)
  assert.ok((await verifyPackage(result2.bytes)).ok)
})

// ---- Missing resources -----------------------------------------------------------------------------------------------------------------

test('R4 · lo que no se puede leer figura como «missing» con su causa; nunca «complete»; nunca se trunca', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const big = new Uint8Array(200_000)
  const files: Record<string, Uint8Array | ResourceRead | 'throw' | 'garbage'> = {
    [NAME_PLAN_EG]: bytes('ok'),
    [`1. Obergeschoss|${NAME_PLAN_OG}`]: { status: 'missing', reason: 'handle-denied' },
    [NAME_LONG]: 'throw',
    [NAME_DOC]: 'garbage',
    [NAME_MODEL]: big,
  }
  // NAME_PLAN_DG is not in the source at all: no copy
  const result = await exportedProject(fs, sourceOf(files), { maxEntryBytes: 100_000 })
  assert.equal(result.manifest.completeness, 'with-missing-resources')
  assert.equal(result.manifest.scope, 'chain-to-head')
  const byName = (name: string, level?: string | null) => (result.manifest.resources as PackageResource[]).find(resource => resource.name === name && (level === undefined || resource.levelName === level))!
  assert.equal(byName(NAME_PLAN_EG).status, 'included')
  assert.deepEqual([byName(NAME_PLAN_OG, '1. Obergeschoss').status, byName(NAME_PLAN_OG, '1. Obergeschoss').reason], ['missing', 'handle-denied'])
  assert.equal(byName(NAME_PLAN_DG, 'Erdgeschoss').reason, 'no-copy')
  assert.equal(byName(NAME_LONG).reason, 'unreadable')
  assert.equal(byName(NAME_DOC).reason, 'unreadable')
  assert.equal(byName(NAME_MODEL).reason, 'too-large')
  assert.deepEqual(result.resources, { included: 1, missing: 5 })
  // A missing resource keeps everything the IFC says about it, and none of it is invented
  assert.deepEqual(byName(NAME_PLAN_OG).placement, { page: null, scale: 0.002, offset: { x: 0, y: 4 } })
  assert.equal(byName(NAME_PLAN_OG).sha256, undefined)

  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok, JSON.stringify(verified))
  const description = describeProject(verified.package)
  assert.equal(description.completeness, 'with-missing-resources')
  assert.equal(description.pending.length, 5)
  assert.deepEqual(description.pending.map(resource => resource.reason).sort(), ['handle-denied', 'no-copy', 'too-large', 'unreadable', 'unreadable'])
  // No word of the manifest calls this complete
  assert.equal(/"completeness":"complete"/.test(text(canonicalBytes(result.manifest))), false)

  // The budget: what does not fit is «over-budget», the rest still goes
  const heavy = Object.fromEntries(Object.entries(FILES()).map(([name]) => [name, new Uint8Array(3000).fill(name.length % 250)]))
  const ifcSize = ifcWith(FULL).length
  const tight = await exportedProject(fs, sourceOf(heavy), { maxTotalBytes: ifcSize + 14_000 })
  const reasons = (tight.manifest.resources as PackageResource[]).map(resource => resource.reason)
  assert.ok(reasons.includes('over-budget'), JSON.stringify(reasons))
  assert.equal(tight.manifest.completeness, 'with-missing-resources')
  assert.ok((await verifyPackage(tight.bytes)).ok)
})

test('R5 · revinculación: qué falta, cómo se acepta un archivo y qué pide confirmación', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const result = await exportedProject(fs, sourceOf({ [NAME_PLAN_EG]: bytes('x') }))
  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok)
  const pending = describeProject(verified.package).pending
  assert.equal(pending.length, 5)
  const plan = pending.find(resource => resource.name === NAME_PLAN_OG)!
  // A name that matches proves nothing about the content: a pending resource has no reference hash, so the verdict is «unverifiable», never «verified»
  const sameName = await judgeRelink(plan, { name: NAME_PLAN_OG, bytes: bytes('%PDF') })
  assert.deepEqual([sameName.status, sameName.reasons, sameName.expectedSha256], ['unverifiable', ['no-reference-hash'], null])
  assert.deepEqual((await judgeRelink(plan, { name: 'grundriss.pdf', bytes: bytes('%PDF') })).reasons, ['no-reference-hash', 'different-name'])
  assert.ok((await judgeRelink(plan, { name: 'otro.pdf', bytes: new Uint8Array(0) })).reasons.includes('empty-file'))
  // An included resource has a reliable hash: the same bytes verify, other bytes do not
  const included = (verified.package.resources ?? []).find(item => item.resource.status === 'included')!.resource
  assert.equal((await judgeRelink(included, { name: 'any-name.pdf', bytes: bytes('x') })).status, 'verified')
  assert.equal((await judgeRelink(included, { name: included.name, bytes: bytes('y') })).status, 'mismatch')
  // The placement of a pending plan is kept: the person gives only the file
  assert.deepEqual(plan.placement, { page: null, scale: 0.002, offset: { x: 0, y: 4 } })
  const restoredFiles = await recreatableFiles(verified.package)
  assert.ok(restoredFiles.ok)
  assert.equal(restoredFiles.files.length, 1)
})

test('H1 · los recursos que solo referencian versiones anteriores no van, y el paquete lo dice', async () => {
  const older = ifcWith([...FULL, { name: 'Historisch Übersicht.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 1, offset: { x: 0, y: 0 } } }])
  const head = ifcWith(FULL)
  const { fs } = await historyOf([older, head])
  const files = FILES()
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('dg')
  files['Historisch Übersicht.pdf'] = bytes('the older plan, still readable from the source')
  const result = await exportedProject(fs, sourceOf(files))
  const names = (result.manifest.resources as PackageResource[]).map(resource => resource.name)
  assert.equal(names.includes('Historisch Übersicht.pdf'), false, 'only the references of HEAD are inventoried')
  assert.equal(result.manifest.historicalReferences, 'not-included')
  // The older version is still in the chain, with its IFC (and its reference), but its file is not in the package
  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok)
  assert.ok(text(verified.package.versions[0].ifc).includes('Historisch'))
  assert.equal(describeProject(verified.package).historicalReferences, 'not-included')
  assert.equal(describeProject(await verifiedVersionsOnly()).historicalReferences, 'not-applicable')
  async function verifiedVersionsOnly() {
    const only = await exportPackage(ro(fs), { projectId: PROJECT })
    assert.ok(only.ok)
    const check = await verifyPackage(only.bytes)
    assert.ok(check.ok)
    return check.package
  }
})

test('R1 · R6 · un manifiesto que omite o inventa una referencia, o cambia nombre, nivel, colocación o archivo, se rechaza; ni una estructura de registro documental', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const files = FILES()
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('dg')
  const good = (await exportedProject(fs, sourceOf(files))).bytes
  assert.ok((await verifyPackage(good)).ok)
  // Omitted (and `complete` kept honest by dropping the entry too)
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => { const gone = manifest.resources.pop(); if (!manifest.resources.some((other: any) => other.sha256 === gone.sha256)) entries.delete(resourceEntryName(gone.sha256)) })), 'resources', 'resources-mismatch')
  // Invented
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => { const { sha256: _sha, size: _size, ...rest } = manifest.resources[0]; manifest.resources.push({ ...rest, referenceId: '999999', status: 'missing', reason: 'no-copy' }); manifest.completeness = 'with-missing-resources' })), 'resources', 'resources-mismatch')
  // A name, a level, a placement, a kind, an identification changed
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.resources[0].name = 'Otro.pdf'))), 'resources', 'resources-mismatch')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.resources[0].levelName = 'Dach'))), 'resources', 'resources-mismatch')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.resources[0].placement.scale = 9))), 'resources', 'resources-mismatch')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.resources[0].kind = 'attachment', manifest.resources[0].placement = null))), 'resources', 'resources-mismatch')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.unmarkedDocumentReferences = 3))), 'resources', 'resources-mismatch')
  // A file: removed, altered with a valid container, wrong size
  const first = (JSON.parse(text(readStoredZip(good).ok ? (readStoredZip(good) as any).entries.find((e: any) => e.name === MANIFEST_ENTRY).data : new Uint8Array())).resources as PackageResource[])[0]
  await rejectedWith(repack(good, entries => entries.delete(resourceEntryName(first.sha256 as string))), 'lineage', 'entries-mismatch')
  await rejectedWith(repack(good, entries => entries.set(resourceEntryName(first.sha256 as string), bytes('tampered'))), 'resources', 'resource-size')
  await rejectedWith(repack(good, entries => entries.set(resourceEntryName(first.sha256 as string), new Uint8Array((entries.get(resourceEntryName(first.sha256 as string)) as Uint8Array).length).fill(7))), 'resources', 'resource-hash')
  await rejectedWith(repack(good, entries => entries.set('resources/' + 'f'.repeat(64), bytes('extra'))), 'lineage', 'entries-mismatch')
  // The words: `complete` with a missing one, `with-missing-resources` with none, a project in format 1, a different scope
  const withMissing = (await exportedProject(fs, sourceOf({ [NAME_PLAN_EG]: bytes('x') }))).bytes
  await rejectedWith(repack(withMissing, entries => editManifest(entries, manifest => (manifest.completeness = 'complete'))), 'manifest', 'resources')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.completeness = 'with-missing-resources'))), 'manifest', 'resources')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.completeness = 'chain-to-head'))), 'manifest', 'kind')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.scope = 'chain-to-tip'))), 'manifest', 'kind')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.formatVersion = 1))), 'manifest', 'kind')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.historicalReferences = 'included'))), 'manifest', 'resources')
  // R6: a closed schema leaves no room for a document register (no revisions, no impact, no history of files)
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.resources[0].revision = 'B'))), 'manifest', 'resources')
  await rejectedWith(repack(good, entries => editManifest(entries, manifest => (manifest.documentRegister = []))), 'manifest', 'fields')
})

// ---- A · versions that are valid but outside the chain of HEAD ----------------------------------------------------------------------------

test('A · versión válida posterior a HEAD (guardado interrumpido): recover la señala, la exportación NO la pierde en silencio: la lista, con el alcance «chain-to-head»', async () => {
  const { fs, results } = await historyOf([bytes('uno'), bytes('dos')])
  // A third version whose HEAD was never written: valid commit and blob, no slot
  const store = storeOn(fs, 8000)
  const saved = await store.save({ projectId: PROJECT, bytes: bytes('tres') })
  assert.ok(saved.ok)
  const slot = await encodeSlot({ projectId: PROJECT, generation: 2, commit: results[1].commitId })
  fs.seed(SLOT_FILES.a, slot.bytes)
  fs.seed(SLOT_FILES.b, slot.bytes)
  const diagnosis = await recover(ro(fs), { projectId: PROJECT })
  assert.ok(diagnosis.ok)
  assert.deepEqual(diagnosis.report.head.pending.map(item => item.generation), [3], 'recover flags it')
  assert.ok(diagnosis.report.versions.some(version => version.generation === 3))
  const result = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(result.ok, JSON.stringify(result))
  assert.equal(result.manifest.completeness, 'chain-to-head')
  assert.equal(result.manifest.scope, 'chain-to-head')
  assert.equal(result.manifest.tip.generation, 2)
  assert.deepEqual(result.outsideChain.versions.map(version => [version.generation, version.commitId, version.relation]), [[3, saved.commitId, 'above-tip']])
  assert.equal(result.manifest.outsideChain?.versions.length, 1, 'and the package itself says it')
  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok)
  assert.equal(verified.package.outsideChain?.versions[0].generation, 3)
  // Applying it reports the same: the person is not left thinking this was everything
  const destination = new SimFs()
  const imported = await importPackageBytes(destination.adapter(), result.bytes)
  assert.ok(imported.ok)
  if (imported.ok) assert.equal(imported.package.outsideChain?.versions.length, 1)
})

test('A · rama paralela de generación inferior: HEAD sigue siendo oficial, recover la señala como bifurcación y la exportación la lista como «not-in-chain»', async () => {
  const { fs, results } = await historyOf([bytes('uno'), bytes('dos'), bytes('tres')])
  const rival: CommitV1 = { format: 1, projectId: PROJECT, generation: 2, parent: results[0].commitId, ifc: results[1].ref, appVersion: 'rival', instanceId: null, clientId: null }
  const encoded = await encodeCommit(rival)
  fs.seed(`${commitDirectory(2, encoded.id)}/${hex(7001)}.json`, encoded.bytes)
  const diagnosis = await recover(ro(fs), { projectId: PROJECT })
  assert.ok(diagnosis.ok)
  assert.ok(diagnosis.report.forks.length > 0, 'recover flags the fork')
  const result = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(result.ok, JSON.stringify(result))
  assert.deepEqual(result.outsideChain.versions.map(version => [version.generation, version.commitId, version.relation]), [[2, encoded.id, 'not-in-chain']])
  assert.equal(result.manifest.tip.generation, 3)
  // A fork AT the tip makes HEAD not official: refused, as before
  const rivalTip: CommitV1 = { ...rival, generation: 3, parent: results[1].commitId, appVersion: 'rival-tip' }
  const tipEncoded = await encodeCommit(rivalTip)
  fs.seed(`${commitDirectory(3, tipEncoded.id)}/${hex(7002)}.json`, tipEncoded.bytes)
  assert.equal((await exportPackage(ro(fs), { projectId: PROJECT })).ok, false)
})

test('A · la exportación de recuperación también enumera lo que deja fuera', async () => {
  const { fs, results } = await historyOf([bytes('uno'), bytes('dos'), bytes('tres')])
  const older = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 1, commitId: results[0].commitId } })
  assert.ok(older.ok)
  assert.deepEqual(older.outsideChain.versions.map(version => [version.generation, version.relation]), [[2, 'above-tip'], [3, 'above-tip']])
  assert.equal(older.manifest.scope, 'chain-to-tip')
  assert.equal(older.manifest.completeness, 'partial-recovery')
})

test('compatibilidad · un paquete formato 1 (el de P1-06b) se sigue leyendo: «complete» es «chain-to-head» y lo que dejó fuera es DESCONOCIDO, no «nada»', async () => {
  const { fs } = await historyOf([bytes('uno'), bytes('dos')])
  const v2 = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(v2.ok)
  const v1 = repack(v2.bytes, entries =>
    editManifest(entries, manifest => {
      manifest.formatVersion = 1
      manifest.completeness = 'complete'
      delete manifest.scope
      delete manifest.outsideChain
    })
  )
  const verified = await verifyPackage(v1)
  assert.ok(verified.ok, JSON.stringify(verified))
  assert.equal(verified.package.completeness, 'chain-to-head')
  assert.equal(verified.package.scope, 'chain-to-head')
  assert.equal(verified.package.outsideChain, null)
  assert.equal(verified.package.manifest.formatVersion, 1)
  const destination = new SimFs()
  assert.ok((await applyPackage(destination.adapter(), verified.package)).ok)
  // Format-1 words in format 2, and format-2 fields in format 1, are not mixed
  await rejectedWith(repack(v2.bytes, entries => editManifest(entries, manifest => (manifest.completeness = 'complete'))), 'manifest', 'kind')
  await rejectedWith(repack(v1, entries => editManifest(entries, manifest => (manifest.scope = 'chain-to-head'))), 'manifest', 'fields')
  await rejectedWith(repack(v1, entries => editManifest(entries, manifest => (manifest.completeness = 'chain-to-head'))), 'manifest', 'kind')
})

// ---- B · the trust boundary of the verified package --------------------------------------------------------------------------------------

test('B · un objeto fabricado o copiado, aunque tenga la misma forma, no se aplica: el destino no se toca', async () => {
  const { fs } = await historyOf([bytes('uno'), bytes('dos')])
  const exported = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(exported.ok)
  const verified = await verifyPackage(exported.bytes)
  assert.ok(verified.ok)
  const real = verified.package
  const forgeries: unknown[] = [
    { ...real },
    structuredClone({ ...real, versions: real.versions.map(version => ({ ...version })) }),
    JSON.parse(JSON.stringify({ ...real, versions: [] })),
    { manifest: real.manifest, projectId: real.projectId, kind: real.kind, completeness: real.completeness, scope: real.scope, tip: real.tip, origin: real.origin, outsideChain: real.outsideChain, versions: real.versions, resources: null },
    Object.create(real),
  ]
  for (const forged of forgeries) {
    const destination = new SimFs()
    const mark = destination.trace.length
    const result = await applyPackage(destination.adapter(), forged as never)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause === 'not-verified' || result.cause === 'invalid-input', true, result.cause)
    assert.equal(destination.trace.length, mark, 'not a single call reached the destination')
  }
})

test('B · mutar los bytes entre verifyPackage y applyPackage (IFC, commit, versión de la punta) se detecta ANTES de escribir nada', async () => {
  const { fs } = await historyOf([bytes(`ISO-10303-21;\n#1=A;\n`), bytes(`ISO-10303-21;\n#1=B;\n`), bytes(`ISO-10303-21;\n#1=C;\n`)])
  const exported = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(exported.ok)
  const attempt = async (mutate: (input: Uint8Array, pack: Awaited<ReturnType<typeof verifyPackage>> & { ok: true }) => void) => {
    const input = new Uint8Array(exported.bytes)
    const verified = await verifyPackage(input)
    assert.ok(verified.ok)
    mutate(input, verified)
    const destination = new SimFs()
    const result = await applyPackage(destination.adapter(), verified.package)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'not-verified', result.message)
    assert.equal(destination.trace.filter(event => writeBoundaries.includes(event.boundary)).length, 0, 'nothing was written')
    assert.equal(destination.trace.length, 0, 'the destination was not even read')
    assert.equal(Object.keys(destination.state()).length, 0)
  }
  // The IFC of the middle version: one byte of the very memory the verified package points at
  await attempt((_input, pack) => { pack.package.versions[1].ifc[10] ^= 0xff })
  // …of the first and of the tip
  await attempt((_input, pack) => { pack.package.versions[0].ifc[3] ^= 1 })
  await attempt((_input, pack) => { pack.package.versions[2].ifc[3] ^= 1 })
  // A commit file
  await attempt((_input, pack) => { pack.package.versions[1].commitBytes[5] ^= 1 })
  // The same bytes, reached through the ORIGINAL input array (the views alias it): the person who holds the buffer can change what was verified
  await attempt((input, pack) => {
    const view = pack.package.versions[2].ifc
    assert.equal(view.buffer, input.buffer, 'the verified bytes are views of the input')
    input[view.byteOffset - input.byteOffset + 12] ^= 0x01
  })
  // Un-mutated, the same package applies (the control: the check does not reject what is fine)
  const destination = new SimFs()
  const verified = await verifyPackage(exported.bytes)
  assert.ok(verified.ok)
  assert.ok((await applyPackage(destination.adapter(), verified.package)).ok)
})

test('B · la estructura verificada está congelada: asignar, añadir o quitar no cambia lo que se aplica', async () => {
  const { fs } = await historyOf([bytes('uno'), bytes('dos')])
  const exported = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(exported.ok)
  const verified = await verifyPackage(exported.bytes)
  assert.ok(verified.ok)
  const pack = verified.package as unknown as Record<string, any>
  const attempts: (() => void)[] = [
    () => { pack.tip = { generation: 1, commitId: 'f'.repeat(64) } },
    () => { pack.kind = 'recovery-partial' },
    () => { pack.versions.pop() },
    () => { pack.versions.push(pack.versions[0]) },
    () => { pack.versions[1].commitId = 'f'.repeat(64) },
    () => { pack.versions[1].commit.projectId = 'OTRO' },
    () => { pack.manifest.tip.generation = 1 },
    () => { delete pack.projectId },
  ]
  for (const change of attempts) assert.throws(change, TypeError)
  assert.ok(Object.isFrozen(pack) && Object.isFrozen(pack.versions) && Object.isFrozen(pack.versions[0]) && Object.isFrozen(pack.manifest))
  const destination = new SimFs()
  const result = await applyPackage(destination.adapter(), verified.package)
  assert.ok(result.ok)
  if (result.ok) assert.equal(result.generation, 2)
})

test('B · importPackageBytes: verifica y aplica en una llamada; un paquete alterado no escribe nada; la parcial exige aceptarla', async () => {
  const { fs, results } = await historyOf([bytes('uno'), bytes('dos'), bytes('tres')])
  const good = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(good.ok)
  // Altered: a flipped IFC byte with a valid container
  const altered = repack(good.bytes, entries => {
    const name = 'versions/0000000002/model.ifc'
    entries.set(name, bytes('DOS'))
  })
  const dirty = new SimFs()
  const refused = await importPackageBytes(dirty.adapter(), altered)
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.phase, 'verify')
  assert.equal(dirty.trace.length, 0, 'the destination was never touched')
  // A good one
  const destination = new SimFs()
  const done = await importPackageBytes(destination.adapter(), good.bytes)
  assert.ok(done.ok, JSON.stringify(done))
  if (done.ok) assert.equal(done.applied.generation, 3)
  // Not empty any more: refused in the apply phase
  const again = await importPackageBytes(destination.adapter(), good.bytes)
  assert.equal(again.ok, false)
  if (!again.ok) assert.deepEqual([again.phase, again.cause], ['apply', 'destination-not-empty'])
  // The partial one needs the express acceptance
  const partial = await exportPackage(ro(fs), { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 2, commitId: results[1].commitId } })
  assert.ok(partial.ok)
  const target = new SimFs()
  const noAccept = await importPackageBytes(target.adapter(), partial.bytes)
  assert.equal(noAccept.ok, false)
  if (!noAccept.ok) assert.equal(noAccept.cause, 'partial-not-accepted')
  assert.equal(target.trace.length, 0)
  assert.ok((await importPackageBytes(target.adapter(), partial.bytes, { acceptPartialRecovery: true })).ok)
})

// ---- Independent reader ----------------------------------------------------------------------------------------------------------------

const python = spawnSync('python', ['--version'], { encoding: 'utf8' })
test('lector independiente: Python lee el paquete de proyecto, los nombres reales salen del manifiesto en UTF-8 y las huellas coinciden con los bytes', { skip: python.status === 0 ? false : 'python no disponible' }, async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const files = FILES()
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('dg')
  const result = await exportedProject(fs, sourceOf(files))
  const dir = mkdtempSync(join(tmpdir(), 'unifc-proj-'))
  try {
    const file = join(dir, 'p.zip')
    writeFileSync(file, result.bytes)
    const script =
      'import zipfile,sys,json,hashlib\nz=zipfile.ZipFile(sys.argv[1])\nm=json.loads(z.read("unifc-package.json").decode("utf-8"))\nok=z.testzip() is None\nfor r in m["resources"]:\n    ok=ok and r["status"]=="included" and hashlib.sha256(z.read("resources/"+r["sha256"])).hexdigest()==r["sha256"]\nprint(json.dumps({"ok":ok,"names":sorted(r["name"] for r in m["resources"]),"entries":sorted(z.namelist())},ensure_ascii=True))'
    const run = spawnSync('python', ['-I', '-c', script, file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    const out = JSON.parse(run.stdout) as { ok: boolean; names: string[]; entries: string[] }
    assert.equal(out.ok, true)
    assert.deepEqual(out.names, [NAME_PLAN_EG, NAME_PLAN_OG, NAME_PLAN_DG, NAME_LONG, NAME_DOC, NAME_MODEL].sort())
    assert.ok(out.entries.every(name => /^(unifc-package\.json|versions\/\d{10}\/(commit\.json|model\.ifc)|resources\/[0-9a-f]{64})$/.test(name)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---- Limits, abort, and seeded mutation ---------------------------------------------------------------------------------------------------

test('límites del proyecto: demasiadas entradas, cancelar, fuente inválida y opciones inválidas', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const files = FILES()
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('dg')
  // Few entries allowed: the versions fit (3), the files do not all
  const few = await exportedProject(fs, sourceOf(files), { maxEntries: 5 })
  assert.equal(few.manifest.completeness, 'with-missing-resources')
  assert.ok((few.manifest.resources as PackageResource[]).some(resource => resource.reason === 'over-budget'))
  const controller = new AbortController()
  controller.abort()
  assert.equal((await exportProjectPackage(ro(fs), sourceOf(files), { projectId: PROJECT, signal: controller.signal })).ok, false)
  assert.equal((await exportProjectPackage(ro(fs), undefined as never, { projectId: PROJECT })).ok, false)
  assert.equal((await exportProjectPackage(ro(fs), sourceOf(files), { projectId: '' })).ok, false)
  assert.equal((await exportProjectPackage(ro(fs), sourceOf(files), { projectId: PROJECT, limits: { maxTotalBytes: Number.NaN } })).ok, false)
  // The source of the folder is only read
  const before = fs.digest()
  await exportedProject(fs, sourceOf(files))
  assert.deepEqual(fs.digest(), before)
})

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

test('mutación aleatoria con semilla fija sobre el paquete de proyecto: nunca lanza y lo aceptado es el mismo contenido', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const files = FILES()
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('dg')
  const good = (await exportedProject(fs, sourceOf(files))).bytes
  const original = await verifyPackage(good)
  assert.ok(original.ok)
  const random = mulberry32(20261124)
  let refused = 0
  for (let i = 0; i < 1500; i++) {
    let mutated = new Uint8Array(good)
    for (let e = 0, edits = 1 + Math.floor(random() * 3); e < edits; e++) {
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
      continue
    }
    assert.equal(result.package.tip.commitId, original.package.tip.commitId)
    assert.deepEqual(result.package.resources?.map(item => item.resource), original.package.resources?.map(item => item.resource))
    result.package.resources?.forEach((item, index) => assert.equal(item.bytes === null, original.package.resources?.[index].bytes === null))
  }
  assert.ok(refused > 1300, `${refused} refused`)
  void sha256
})

// ---- Review of the audit: what the first version of this PR got wrong --------------------------------------------------------------------------

test('revisión independiente · nombres reales largos o con sustitutos sin pareja no abortan la exportación: se registran (U+FFFD para el sustituto) y verifican; lo que no cabe falla con su causa', async () => {
  const longName = `${'ü'.repeat(1100)}.pdf`
  const surrogate = encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [{ name: 'AAAA.pdf', kind: 'attachment', levelName: 'Erdgeschoss' }], catalog: [] }))
    .reduce((acc, byte) => acc + String.fromCharCode(byte), '')
    .replaceAll('AAAA.pdf', '\\X2\\D800\\X0\\.pdf')
  const long = ifcWith([{ name: longName, kind: 'attachment', levelName: 'Erdgeschoss' }])
  {
    const { fs } = await historyOf([long])
    const result = await exportProjectPackage(ro(fs), sourceOf({ [longName]: bytes('x') }), { projectId: PROJECT })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.manifest.resources?.[0].name, longName)
    assert.ok((await verifyPackage(result.bytes)).ok)
  }
  {
    const { fs } = await historyOf([Uint8Array.from(Buffer.from(surrogate, 'latin1'))])
    const inventory = inventoryResources(Uint8Array.from(Buffer.from(surrogate, 'latin1')))
    assert.equal(inventory.resources[0].name, '\uFFFD.pdf', 'an unpaired surrogate is recorded as U+FFFD')
    const result = await exportProjectPackage(ro(fs), sourceOf({ '\uFFFD.pdf': bytes('x') }), { projectId: PROJECT })
    assert.ok(result.ok, JSON.stringify(result))
    assert.ok((await verifyPackage(result.bytes)).ok)
  }
  {
    // Over the limit of the manifest: the export fails and says why (not an «internal check»)
    const huge = ifcWith([{ name: `${'a'.repeat(17000)}.pdf`, kind: 'attachment', levelName: 'Erdgeschoss' }])
    const { fs } = await historyOf([huge])
    const result = await exportProjectPackage(ro(fs), sourceOf({}), { projectId: PROJECT })
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.cause, 'too-large')
  }
})

test('revisión independiente · una fuente hostil (memoria compartida, getters que lanzan, objetos raros) deja el recurso en «missing: unreadable» y la exportación sigue', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const shared = new Uint8Array(new SharedArrayBuffer(8))
  const hostile: ResourceSource = {
    read: async request => {
      if (request.name === NAME_PLAN_EG) return { status: 'ok', bytes: shared }
      if (request.name === NAME_DOC) return { get status() { throw new Error('boom') } } as never
      if (request.name === NAME_LONG) return { status: 'ok', bytes: [1, 2, 3] } as never
      if (request.name === NAME_MODEL) return { status: 'missing', reason: 'made-up' } as never
      return { status: 'ok', bytes: bytes(`ok ${request.name}`) }
    },
  }
  const result = await exportProjectPackage(ro(fs), hostile, { projectId: PROJECT })
  assert.ok(result.ok, JSON.stringify(result))
  const by = (name: string) => (result.manifest.resources as PackageResource[]).find(resource => resource.name === name)!
  assert.equal(by(NAME_PLAN_EG).reason, 'unreadable')
  assert.equal(by(NAME_DOC).reason, 'unreadable')
  assert.equal(by(NAME_LONG).reason, 'unreadable')
  assert.equal(by(NAME_MODEL).reason, 'unreadable')
  assert.equal(result.manifest.completeness, 'with-missing-resources')
  assert.ok((await verifyPackage(result.bytes)).ok)
})

test('revisión independiente · recreatableFiles y describeProject solo trabajan sobre lo que verifyPackage devolvió, y los archivos se comprueban otra vez', async () => {
  const { fs } = await historyOf([ifcWith(FULL)])
  const files = FILES()
  files[`Erdgeschoss|${NAME_PLAN_DG}`] = bytes('dg')
  const result = await exportedProject(fs, sourceOf(files))
  const verified = await verifyPackage(result.bytes)
  assert.ok(verified.ok)
  const pack = verified.package
  assert.ok((await recreatableFiles(pack)).ok)
  // A forged object is not accepted, nor described
  const forged = { ...pack, resources: [{ resource: { status: 'included', name: 'evil', sha256: 'f'.repeat(64), size: 4 }, bytes: bytes('evil') }] }
  const refused = await recreatableFiles(forged as never)
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.cause, 'not-verified')
  assert.throws(() => describeProject(forged as never), TypeError)
  assert.throws(() => describeProject({ manifest: pack.manifest }), TypeError)
  // The bytes changed after verification (they are views of the input and cannot be frozen): detected when they are about to be handed over
  const target = pack.resources?.find(item => item.bytes && item.bytes.length > 0)
  assert.ok(target?.bytes)
  target.bytes[0] ^= 0x7f
  const changed = await recreatableFiles(pack)
  assert.equal(changed.ok, false)
  if (!changed.ok) assert.equal(changed.cause, 'changed')
})

test('revisión independiente · la lista de versiones fuera de la cadena debe ser coherente: ni commits de la propia cadena, ni duplicados, ni etiquetas que no cuadran, ni desordenada, ni «truncada» sin estar llena', async () => {
  const { fs, results } = await historyOf([bytes('uno'), bytes('dos'), bytes('tres')])
  const rival: CommitV1 = { format: 1, projectId: PROJECT, generation: 2, parent: results[0].commitId, ifc: results[1].ref, appVersion: 'rival', instanceId: null, clientId: null }
  const encoded = await encodeCommit(rival)
  fs.seed(`${commitDirectory(2, encoded.id)}/${hex(7001)}.json`, encoded.bytes)
  const good = await exportPackage(ro(fs), { projectId: PROJECT })
  assert.ok(good.ok)
  assert.equal(good.outsideChain.versions.length, 1)
  const entry = { generation: 2, commitId: encoded.id, relation: 'not-in-chain' }
  const bad = async (change: (manifest: Record<string, any>) => void) => rejectedWith(repack(good.bytes, entries => editManifest(entries, change)), 'manifest', 'outside')
  await bad(manifest => (manifest.outsideChain.versions = [{ ...entry, commitId: results[1].commitId }]))
  await bad(manifest => (manifest.outsideChain.versions = [entry, entry]))
  await bad(manifest => (manifest.outsideChain.versions = [{ ...entry, relation: 'above-tip' }]))
  await bad(manifest => (manifest.outsideChain.versions = [{ generation: 9, commitId: 'e'.repeat(64), relation: 'not-in-chain' }]))
  await bad(manifest => (manifest.outsideChain.versions = [{ generation: 9, commitId: 'e'.repeat(64), relation: 'above-tip' }, entry]))
  await bad(manifest => (manifest.outsideChain.truncated = true))
  assert.ok((await verifyPackage(good.bytes)).ok)
})
