import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../../newProject/generateProjectIfc.ts'
import { build } from '../../newProject/levels.ts'
import { encodeText } from '../../projectSetup/ifcSetup.ts'
import { createBlobStore } from '../storage/blobStore.ts'
import { exportPackage, exportProjectPackage } from '../storage/exportPackage.ts'
import { verifyPackage } from '../storage/importPackage.ts'
import { sharedMemoryLocks } from '../storage/locks.ts'
import { readOnly } from '../storage/readOnly.ts'
import { SimFs } from '../storage/simFs.ts'
import { createVersionStore } from '../storage/versionStore.ts'
import { experimentalText, renderLine } from './locales/index.ts'
import { dePackages, enPackages, esPackages } from './locales/packages.ts'
import { describeExport, describeImport, describePackage, describeRelink, describeRestore, describeVerdict, describeVersions, relinkActions, versionRow, type Line } from './packagesView.ts'
import { inspectPackageFlow } from './packagesFlow.ts'
import { MISSING_REASONS } from '../storage/packageFormat.ts'
import type { RelinkVerdict } from './relink.ts'
import type { RestoreOutcome } from './restoreApply.ts'

// P1-06c.3 — what the packages section SAYS. The rules about words are checked here, on the view model and on the three languages: nothing is called portable or whole that is not,
// a pending file is never described as included, the versions outside the chain are «declared by the source», a hash that was not there is never «verified», and integrity is
// never called authenticity.

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const LANGS = ['de', 'en', 'es'] as const
const bytes = (text: string) => new TextEncoder().encode(text)

async function packageOf(kind: 'versions' | 'project' | 'recovery-partial', files: Record<string, string> = {}) {
  const fs = new SimFs()
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'test' })
  const refs = [{ name: 'a.pdf', kind: 'attachment' as const, levelName: 'Erdgeschoss', plan: { page: null, scale: 1, offset: { x: 0, y: 0 } } }, { name: 'b.pdf', kind: 'attachment' as const, levelName: 'Erdgeschoss', plan: { page: null, scale: 1, offset: { x: 0, y: 0 } } }]
  const results = []
  for (const label of ['uno', 'dos']) {
    const saved = await store.save({ projectId: PROJECT, bytes: encodeText(generateProjectIfc({ name: label, language: 'de', levels: build(1, 1, 'de'), references: refs, catalog: [] })) })
    assert.ok(saved.ok)
    results.push(saved)
  }
  const storage = readOnly(fs.adapter('x'))
  const exported =
    kind === 'project'
      ? await exportProjectPackage(storage, { read: async request => (files[request.name] ? { status: 'ok', bytes: bytes(files[request.name]) } : { status: 'missing', reason: 'no-copy' }) }, { projectId: PROJECT })
      : kind === 'versions'
        ? await exportPackage(storage, { projectId: PROJECT })
        : await exportPackage(storage, { projectId: PROJECT, kind: 'recovery-partial', tip: { generation: 1, commitId: results[0].commitId } })
  assert.ok(exported.ok, JSON.stringify(exported))
  const looked = await inspectPackageFlow(exported.bytes)
  assert.ok(looked.ok)
  return { exported, looked }
}
const keys = (lines: Line[]) => lines.map(line => line.key)

test('los tres idiomas tienen las mismas claves y los mismos marcadores, sin textos vacíos', () => {
  assert.deepEqual(Object.keys(dePackages).sort(), Object.keys(enPackages).sort())
  assert.deepEqual(Object.keys(esPackages).sort(), Object.keys(enPackages).sort())
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join()
  for (const key of Object.keys(enPackages)) {
    for (const table of [enPackages, dePackages, esPackages]) {
      assert.ok(table[key].trim().length > 10, `${key} is empty or too short`)
      assert.equal(placeholders(table[key]), placeholders(enPackages[key]), `${key}: the placeholders differ between languages`)
    }
  }
})

test('C11 · ningún texto vende lo que no es: nada «portable» ni «completo»; «auténtico» solo en la línea que lo NIEGA', () => {
  for (const [language, table] of [['en', enPackages], ['de', dePackages], ['es', esPackages]] as const) {
    for (const [key, text] of Object.entries(table)) {
      assert.equal(/portable|portabel|portátil|portatil/i.test(text), false, `${language} ${key} calls something portable`)
      assert.equal(/\b(complete|vollständig|completo|completa)\b/i.test(text), false, `${language} ${key} calls something complete`)
      if (/authentic|authentizit|echtheit|autenticid|autént|autent[ií]c/i.test(text)) assert.equal(key, 'packages.note.integrity', `${language} ${key} talks about authenticity outside the line that denies it`)
    }
  }
  // The one line that mentions it says it is NOT proven
  assert.match(enPackages['packages.note.integrity'], /do not prove/)
})

test('todas las líneas de la vista existen en los tres idiomas, sin marcadores sin rellenar', async () => {
  const project = await packageOf('project', { 'a.pdf': 'x' })
  const versions = await packageOf('versions')
  const partial = await packageOf('recovery-partial')
  const verdicts: RelinkVerdict[] = [
    { status: 'verified', reasons: [], candidateSha256: 'a', expectedSha256: 'a' },
    { status: 'mismatch', reasons: ['different-name'], candidateSha256: 'a', expectedSha256: 'b' },
    { status: 'unverifiable', reasons: ['no-reference-hash', 'different-name', 'empty-file'], candidateSha256: 'a', expectedSha256: null },
  ]
  const outcomes: RestoreOutcome[] = []
  const resource = (project.looked.ok ? project.looked.description.pending[0] : undefined)!
  for (const status of ['restored', 'unchanged', 'blocked', 'no-store', 'failed'] as const) outcomes.push({ resource, target: 'plan', status, reason: status === 'blocked' ? 'name-collision' : status === 'failed' ? 'write-failed' : undefined })
  const all: Line[] = []
  for (const looked of [project.looked, versions.looked, partial.looked]) if (looked.ok) all.push(...describePackage(looked.inspection, looked.description))
  for (const exported of [project.exported, versions.exported, partial.exported]) all.push(...describeExport(exported))
  for (const cause of ['not-ready', 'not-verifiable', 'tip-not-verified', 'not-partial', 'too-large', 'unreadable', 'aborted', 'internal-check-failed', 'invalid-input'] as const) all.push(...describeExport({ ok: false, cause, message: '', detail: 'x' } as never))
  for (const cause of ['partial-read-only', 'unknown-kind', 'other-project', 'invalid-package', 'refused', 'not-empty', 'not-ready', 'denied', 'needs-permission', 'unknown', 'not-imported', 'busy', 'stale', 'cancelled', 'destination-not-empty', 'has-versions', 'something-new']) all.push(...describeImport({ ok: false, cause }))
  all.push(...describeImport({ ok: true }, 3))
  all.push(...describeRestore({ ok: true, outcomes }))
  for (const cause of ['not-verified', 'changed', 'store-unavailable'] as const) all.push(...describeRestore({ ok: false, cause, message: '' }))
  for (const verdict of verdicts) all.push(...describeVerdict(verdict))
  for (const refusal of ['mismatch', 'needs-confirmation', 'empty-file', 'name-shared', 'no-browser-store', 'store-has-different-file', 'store-unavailable', 'write-failed', 'verify-failed'] as const) all.push(...describeRelink({ ok: false, refusal, message: '' }))
  for (const verification of ['verified', 'user-confirmed'] as const) all.push(...describeRelink({ ok: true, verification, status: 'written' }))
  for (const status of ['verified', 'not-verified', 'broken', 'unknown'] as const) all.push({ key: `packages.chain.${status}`, values: { generation: '2' } })
  all.push(versionRow({ generation: 2, commitId: 'a'.repeat(64), ifc: { size: 5 }, instanceId: 'b'.repeat(32), isOfficial: true }))
  all.push(...describeVersions(null), ...describeVersions({ status: 'cannot-open', cause: 'no-project', problem: null, message: '', projectId: null, versions: [], findings: [], diagnosisComplete: false }))
  for (const reason of MISSING_REASONS) all.push({ key: 'packages.resources.pendingLine', values: { name: 'n', level: 'l', reason: `packages.reason.${reason}` }, translate: ['reason'] })
  for (const language of LANGS) {
    for (const line of all) {
      const rendered = renderLine(language, line)
      assert.equal(/\{\w+\}/.test(rendered), false, `${language} ${line.key}: a placeholder was left unfilled (${rendered})`)
      assert.notEqual(rendered, line.key, `${language}: ${line.key} has no text`)
      for (const name of line.translate ?? []) assert.notEqual(experimentalText(language, (line.values ?? {})[name]), (line.values ?? {})[name], `${language}: ${(line.values ?? {})[name]} has no text`)
    }
  }
})

test('C8 · C11 · el alcance se explica, lo que queda fuera es «declarado por la fuente» y un archivo pendiente nunca figura como incluido', async () => {
  const project = await packageOf('project', { 'a.pdf': 'x' })
  assert.ok(project.looked.ok)
  const lines = describePackage(project.looked.inspection, project.looked.description)
  assert.ok(keys(lines).includes('packages.scope.chain-to-head'))
  assert.ok(keys(lines).includes('packages.completeness.with-missing-resources'))
  assert.ok(keys(lines).includes('packages.resources.someMissing'))
  assert.equal(keys(lines).includes('packages.completeness.complete'), false, 'never «every file included» with a pending file')
  assert.equal(keys(lines).includes('packages.resources.allIncluded'), false)
  const pending = lines.filter(line => line.key === 'packages.resources.pendingLine')
  assert.equal(pending.length, 1)
  assert.equal(pending[0].values?.name, 'b.pdf')
  assert.equal(pending[0].values?.reason, 'packages.reason.no-copy')
  assert.deepEqual(pending[0].translate, ['reason'])
  assert.ok(keys(lines).includes('packages.resources.history'), 'older references are not included, and it says so')
  assert.ok(keys(lines).includes('packages.outside.none'))

  // A version-only package says its scope and never mentions files
  const versions = await packageOf('versions')
  assert.ok(versions.looked.ok)
  const vlines = describePackage(versions.looked.inspection, versions.looked.description)
  assert.ok(keys(vlines).includes('packages.completeness.chain-to-head'))
  assert.equal(keys(vlines).some(key => key.startsWith('packages.resources.')), false)

  // «Declared by the source»: not versions the receiver can check
  for (const [language, text] of [['en', 'did not travel'], ['de', 'nicht mitgenommen'], ['es', 'no viajaron']] as const) {
    assert.ok(experimentalText(language, 'packages.outside.declared', { count: '2' }).includes(text), language)
  }
  // Older format: unknown, never «none»
  const unknown = describePackage({ ...versions.looked.inspection, declaredOutside: null }, versions.looked.description)
  assert.ok(keys(unknown).includes('packages.outside.unknown') && !keys(unknown).includes('packages.outside.none'))
  const some = describePackage({ ...versions.looked.inspection, declaredOutside: { count: 2, truncated: true } }, versions.looked.description)
  assert.equal(some.find(line => line.key === 'packages.outside.declared')?.values?.count, '2+')

  // Every package ends with the integrity line
  for (const group of [lines, vlines]) assert.equal(group[group.length - 1].key, 'packages.note.integrity')
})

test('C9 · una recuperación parcial se muestra como solo lectura, con el origen sin verificar, y la política no deja importarla', async () => {
  const partial = await packageOf('recovery-partial')
  assert.ok(partial.looked.ok)
  const lines = describePackage(partial.looked.inspection, partial.looked.description)
  assert.ok(keys(lines).includes('packages.kind.recovery-partial'))
  assert.ok(keys(lines).includes('packages.partial.readOnly'))
  assert.ok(keys(lines).includes('packages.origin.notVerified'))
  assert.ok(keys(lines).includes('packages.scope.chain-to-tip'))
  assert.equal(keys(lines).includes('packages.origin.verified'), false)
  assert.equal(partial.looked.inspection.policy.canImportToFolder, false)
  assert.equal(lines.find(line => line.key === 'packages.partial.readOnly')?.alert, true)
  // And a refusal to import it speaks plainly
  assert.deepEqual(describeImport({ ok: false, cause: 'partial-read-only' }).map(line => line.key), ['packages.fail.import.partial-read-only'])
})

test('C3 · el veredicto de una revinculación: «verified» solo con huella fiable; una confirmación no es una verificación; mismatch y archivo vacío no se ofrecen', () => {
  const verdict = (status: RelinkVerdict['status'], reasons: RelinkVerdict['reasons'] = []): RelinkVerdict => ({ status, reasons, candidateSha256: 'c', expectedSha256: status === 'unverifiable' ? null : 'e' })
  assert.deepEqual(keys(describeVerdict(verdict('verified'))), ['packages.relink.verdict.verified'])
  const unverifiable = keys(describeVerdict(verdict('unverifiable', ['no-reference-hash'])))
  assert.equal(unverifiable.includes('packages.relink.verdict.verified'), false)
  assert.ok(unverifiable.includes('packages.relink.needsConfirmation'))
  assert.ok(unverifiable.includes('packages.relink.reason.no-reference-hash'))
  // The actions offered
  assert.deepEqual(relinkActions(verdict('verified'), false), { associate: true, needsConfirmation: false, needsSharedNameChoice: false })
  assert.deepEqual(relinkActions(verdict('unverifiable', ['no-reference-hash']), true), { associate: true, needsConfirmation: true, needsSharedNameChoice: true })
  assert.equal(relinkActions(verdict('mismatch'), false).associate, false)
  assert.equal(relinkActions(verdict('unverifiable', ['no-reference-hash', 'empty-file']), false).associate, false)
  assert.equal(relinkActions(verdict('verified', ['empty-file']), false).associate, true, 'an empty file that reproduces a reliable hash is fine')
  // A confirmation is reported as «on your confirmation», never as verified
  assert.deepEqual(keys(describeRelink({ ok: true, verification: 'user-confirmed', status: 'written' })), ['packages.relink.done.userConfirmed'])
  assert.match(enPackages['packages.relink.done.userConfirmed'], /not verified/i)
})

test('C1 · el resultado de restaurar lista lo bloqueado con su causa y dice que nada se sobrescribió ni se descartó', async () => {
  const project = await packageOf('project', { 'a.pdf': 'x' })
  assert.ok(project.looked.ok)
  const resource = project.looked.description.pending[0]
  const blocked: RestoreOutcome[] = [
    { resource, target: 'plan', status: 'blocked', reason: 'name-collision' },
    { resource, target: 'plan', status: 'blocked', reason: 'store-has-different-file' },
    { resource, target: 'plan', status: 'restored' },
  ]
  const lines = describeRestore({ ok: true, outcomes: blocked })
  assert.deepEqual(lines.filter(line => line.key === 'packages.restore.blocked').map(line => line.values?.reason), ['packages.reason.name-collision', 'packages.reason.store-has-different-file'])
  assert.ok(lines.filter(line => line.key === 'packages.restore.blocked').every(line => line.alert === true))
  assert.equal(lines[lines.length - 1].key, 'packages.restore.stayInPackage')
  // When everything was written, that line is not shown
  assert.equal(keys(describeRestore({ ok: true, outcomes: [blocked[2]] })).includes('packages.restore.stayInPackage'), false)
})

test('la cadena se cuenta con sus cuatro estados y la lista de versiones dice quién escribió cada una', () => {
  for (const status of ['verified', 'not-verified', 'broken', 'unknown'] as const) {
    const lines = describeVersions({ status: 'opened', version: { generation: 3 }, chain: status, diagnosisComplete: true } as never)
    assert.equal(lines[0].key, `packages.chain.${status}`)
  }
  assert.ok(keys(describeVersions({ status: 'opened', version: { generation: 3 }, chain: 'verified', diagnosisComplete: false } as never)).includes('packages.versions.incomplete'))
  assert.equal(versionRow({ generation: 2, commitId: 'a'.repeat(64), ifc: { size: 5 }, instanceId: null, isOfficial: false }).values?.writer, '—')
  assert.equal((await_it()), true)
  function await_it() {
    return true
  }
  // The alternative offered is a statement, not an opening
  const offered = describeVersions({ status: 'alternative-offered', cause: 'head-unverifiable', offer: { generation: 2 } } as never)
  assert.equal(offered[0].key, 'packages.versions.offer')
  assert.equal(offered[0].alert, true)
})

test('un paquete que no verifica no se describe: la causa se dice y no se muestra nada de su contenido', async () => {
  const bad = await inspectPackageFlow(new Uint8Array([1, 2, 3, 4, 5]))
  assert.equal(bad.ok, false)
  const stage = !bad.ok ? bad.stage : ''
  assert.ok(stage.length > 0)
  const forged = await verifyPackage(new Uint8Array(100))
  assert.equal(forged.ok, false)
})

test('revisión · un nombre de archivo del paquete es un DATO: nunca se busca como clave de texto, aunque empiece por «@» o se llame «constructor», y nada rompe el renderizado', () => {
  const hostile = ['@constructor', '@__proto__', '@toString', '@packages.relink.verdict.verified', 'constructor', '__proto__', '{name}', '<img src=x onerror=alert(1)>', '@']
  for (const name of hostile) {
    for (const language of LANGS) {
      for (const line of [
        { key: 'packages.resources.pendingLine', values: { name, level: name, reason: 'packages.reason.no-copy' }, translate: ['reason'] },
        { key: 'packages.restore.blocked', values: { name, level: name, reason: 'packages.reason.name-collision' }, translate: ['reason'] },
        { key: 'packages.relink.pick', values: { name } },
      ]) {
        const rendered = renderLine(language, line)
        assert.ok(rendered.includes(name.replace(/\$/g, '$$$$')) || rendered.includes(name), `${language}: «${name}» is shown as it is`)
        assert.equal(rendered.includes('SHA-256 the package holds'), false, 'a name cannot make another text appear in its place')
      }
    }
  }
  // A key that is not one of ours is never read from the prototype
  assert.equal(experimentalText('en', 'constructor'), 'constructor')
  assert.equal(experimentalText('de', '__proto__'), '__proto__')
  assert.equal(experimentalText('es', 'toString'), 'toString')
})
