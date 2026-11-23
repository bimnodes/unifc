// P1-06d — AUTOMATIC real-browser scenarios of the experimental packages section (matrix of the plan, §4). Chromium + OPFS folders + control layer: see `p1-06d-lib.mjs` for what that is
// and is not. Needs the development server (`npm run dev`). Nothing here is reported as a manual session.
//
//   node scripts/e2e/p1-06d-packages.mjs [--url http://localhost:4198] [--lang en] [--only V01,V05] [--out result.json]
//
// Exit 0: every scenario passed · 1: a scenario failed (a FAIL is a finding, never turned into a PASS).

import { writeFile } from 'node:fs/promises'
import { makeEnv, ok, same, sha } from './p1-06d-lib.mjs'
import { historyOf, manifestOf, partialPackage, versionsPackage } from './p1-06d-build.mjs'
import { scenarios as more } from './p1-06d-resources.mjs'
import { scenarios as resilience, browsersScenarios } from './p1-06d-resilience.mjs'
import { scenarios as languages } from './p1-06d-languages.mjs'
import { scenarios as corrections } from './p1-06e-correcciones.mjs'
import { mkdir } from 'node:fs/promises'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:4198')
const lang = option('--lang', 'en')
const only = option('--only', '').split(',').filter(Boolean)
const outFile = option('--out', null)

const E = makeEnv({ url, lang })
const scenarios = []
const scenario = (id, covers, title, run) => scenarios.push({ id, covers, title, run })

const noConsoleErrors = app => same(app.errors.filter(text => !/^Failed to load IFC: /.test(text)), [], 'console errors')
const folderState = async (E, page, folder) => {
  const files = await E.filesOf(page, folder)
  return Object.fromEntries(Object.entries(files).map(([path, f]) => [path, f.sha]))
}
// The files that make a version (blobs and commits), not the slots nor the manifest
// commits are keyed by their directory (generation + commit id): the file inside is named by a random attempt id of the writer
const lineageFiles = files =>
  Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => /(^|\/)(blobs|commits)\//.test(path) && !/\.tmp$/.test(path))
      .map(([path, f]) => [path.replace(/^.*?(blobs|commits)\//, '$1/').replace(/^(commits\/[^/]+)\/.*$/, '$1').replace(/^(blobs\/[^/]+\/[^/]+)\/.*$/, '$1'), f.sha])
  )
const downloadVersions = async (app, count) => {
  const out = []
  for (let i = 0; i < count; i++) {
    const [saved] = await Promise.all([app.page.waitForEvent('download'), app.pk.root.locator('[data-packages-action="downloadVersion"]').nth(i).click()])
    const chunks = []
    for await (const chunk of await saved.createReadStream()) chunks.push(chunk)
    out.push(Buffer.concat(chunks))
  }
  return out
}

// ---- V01 + F01: export `versions`, import into an empty folder, adoption ------------------------------------------------------------------
scenario('V01', 'V-01 F-01', 'versions package: export from a folder with 3 versions, import into an empty folder, same commits and bytes, history verified, adoption with an explicit confirmation', async () => {
  const a = await E.linked('v01a')
  await E.saveVersions(a, 3)
  await a.pk.action('verifyHistory').click()
  await a.pk.waitIdle()
  ok(/whole history up to generation 3 was checked/i.test(await a.pk.text()), 'the history is verified in the source')
  const sourceVersions = await downloadVersions(a, 3)
  const exported = await a.pk.exportPackage('versions')
  const manifest = manifestOf(exported.bytes)
  same([manifest.kind, manifest.completeness, manifest.scope, manifest.versions.length], ['versions', 'chain-to-head', 'chain-to-head', 3], 'manifest')
  same([manifest.outsideChain.versions.length, manifest.outsideChain.truncated], [0, false], 'the source declares nothing outside the chain')
  const sourceFiles = lineageFiles(await E.filesOf(a.page, 'v01a'))

  // import into another empty folder
  await E.emptyFolder(a.page, 'v01b')
  await a.pk.pickPackage(exported.bytes, exported.name)
  ok((await a.pk.actions()).includes('import'), 'the import button is offered for a package of versions')
  await a.pk.importInto('v01b')
  // FINDING TD-P1-06d-01 (low, UX): with another folder already linked, the first click only links the new folder as «to adopt» and the section says «choose an empty folder first»
  // although it was chosen; nothing is written. The person must adopt the folder and click import again. Recorded as observed behaviour, not corrected (P1-06d does not change product code).
  await a.c.waitPhase('needs-adoption', 'with another folder linked, the new empty folder first needs to be adopted')
  same(await E.filesOf(a.page, 'v01b').then(files => Object.keys(files).filter(path => /(blobs|commits)\//.test(path))), [], 'the first click wrote no version into the new folder')
  await a.c.click('adopt')
  await a.c.waitPhase('connected', 'the empty folder is adopted')
  await a.pk.importInto('v01b')
  await a.c.waitPhase('advanced-by-other', 'the imported folder is adopted only after an explicit confirmation')
  const targetFiles = lineageFiles(await E.filesOf(a.page, 'v01b'))
  const onlyT = Object.keys(targetFiles).filter(k => !(k in sourceFiles))
  const onlyS = Object.keys(sourceFiles).filter(k => !(k in targetFiles))
  const differ = Object.keys(targetFiles).filter(k => k in sourceFiles && targetFiles[k] !== sourceFiles[k])
  same({ onlyT, onlyS, differ }, { onlyT: [], onlyS: [], differ: [] }, 'commits and blobs of the target are byte-identical to the source (original lineage kept)')

  // adoption: nothing is written by looking; the save needs the confirmation
  const before = await folderState(E, a.page, 'v01b')
  same((await a.c.actions()).includes('saveVersion'), false, 'no save button before the confirmation')
  await E.setField(a.page, 'despues-del-import')
  await E.openSection(a.page, 'export.title')
  same(await folderState(E, a.page, 'v01b'), before, 'editing wrote nothing to the imported folder')
  await a.c.click('confirmAdvance')
  await a.c.waitPhase('advanced-by-other', 'still the same phase, now confirmed')
  ok((await a.c.actions()).includes('saveVersion'), 'save is offered after the confirmation')
  await a.pk.action('verifyHistory').click()
  await a.pk.waitIdle()
  const imported = await downloadVersions(a, 3)
  same(imported.map(sha), sourceVersions.map(sha), 'the three versions read from the imported folder are the bytes of the source')
  await E.saveVersion(a)
  const after = lineageFiles(await E.filesOf(a.page, 'v01b'))
  for (const [path, hash] of Object.entries(sourceFiles)) same(after[path], hash, `the imported ${path} was not rewritten`)
  ok(Object.keys(after).length > Object.keys(sourceFiles).length, 'the new version was added on top of the imported history')
  const manifestA = JSON.parse(await E.textOf(a.page, 'v01a', 'unifc/unifc.json'))
  const manifestB = JSON.parse(await E.textOf(a.page, 'v01b', 'unifc/unifc.json'))
  ok(manifestA.instanceId !== manifestB.instanceId, 'the imported folder has its own identity (not the source folder\'s)')
  noConsoleErrors(a)
  return `3 versions, ${Object.keys(sourceFiles).length} lineage files identical, new version on top, instances differ`
})

// ---- V05: recovery-partial is inspection only -----------------------------------------------------------------------------------------------
scenario('V05', 'V-05 I-04', 'recovery-partial: inspected and described, never importable; the controller API refuses it too (control: the same call accepts a normal package); nothing is written', async () => {
  const a = await E.ready({ name: 'P1-06d parcial' })
  // three real versions of THIS project (the IFC bytes the editor delivers), taken before any folder is linked
  const ifcs = []
  for (const value of ['P1', 'P2', 'P3']) {
    await E.setField(a.page, value)
    ifcs.push(await E.downloadIfc(a.page))
  }
  const projectId = /IFCPROJECT\('([^']+)'/.exec(ifcs[0].toString('latin1'))?.[1]
  ok(projectId, 'the project id of the IFC')
  const partial = await partialPackage(ifcs, projectId)
  same(manifestOf(partial.bytes).completeness, 'partial-recovery', 'the package is a partial recovery')
  const normal = await versionsPackage((await historyOf(ifcs, projectId)).fs, projectId)

  await E.openSection(a.page, 'export.title')
  await E.emptyFolder(a.page, 'v05b')
  await E.pick(a.page, 'v05b')
  await a.c.click('choose')
  await a.c.waitPhase('connected', 'an empty folder is linked (no version saved in this session)')
  const before = await folderState(E, a.page, 'v05b')

  await a.pk.pickPackage(partial.bytes, partial.fileNameSuffix ?? 'x.recovery.unifc.zip')
  const shown = await a.pk.text()
  same((await a.pk.actions()).includes('import'), false, 'no import button for a partial recovery')
  ok(shown.includes(E.t('packages.partial.readOnly')), 'the section says it can only be inspected')
  const stripped = shown.replace(/\bnot (authentic|complete|verified)\w*/gi, '')
  ok(!/\b(complete|portable)\b/i.test(stripped.replace(/incomplete/gi, '')), 'no word of completeness')

  const call = bytes =>
    a.page.evaluate(async ({ bytes, projectId }) => {
      const { controller } = await import('/src/projectFolder/experimental/controller.ts')
      const r = await controller.binding.importPackage(projectId, new Uint8Array(bytes))
      return { ok: r.ok, status: r.status, code: r.code ?? null }
    }, { bytes: [...partial.bytes].length ? Array.from(bytes) : [], projectId })
  const refused = await call(partial.bytes)
  same(refused.ok, false, `the controller refuses the partial recovery (${JSON.stringify(refused)})`)
  ok(refused.code !== 'binding-has-history', 'it was refused because of the package, not because of the binding')
  same(await folderState(E, a.page, 'v05b'), before, 'nothing was written to the folder by the refused call')
  // control: the same call, the same folder, the same project with a NORMAL package works (so the refusal above was the package)
  const accepted = await call(normal.bytes)
  same(accepted.ok, true, `positive control: a normal package is accepted (${JSON.stringify(accepted)})`)
  ok(Object.keys(await folderState(E, a.page, 'v05b')).length > Object.keys(before).length, 'the control import wrote the folder')
  noConsoleErrors(a)
  return `partial refused (${refused.status}/${refused.code}); normal accepted`
})

// ---- the other groups live in their own files and are appended here --------------------------------------------------------------------------
more(E, { scenario, noConsoleErrors, folderState, downloadVersions })
resilience(E, { scenario, noConsoleErrors, folderState })
browsersScenarios(E, { scenario })
const screenshotDir = option('--screens', null)
if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
languages(E, { scenario, noConsoleErrors, screenshotDir })
corrections(E, { scenario, noConsoleErrors, folderState })

// ---- run --------------------------------------------------------------------------------------------------------------------------------
await E.launch()
const results = []
let failed = false
try {
  for (const item of scenarios) {
    if (only.length && !only.includes(item.id)) continue
    const started = Date.now()
    try {
      // A scenario returns a text (PASS) or { status, detail }: FINDING = a defect of the product reproduced and recorded (nothing was corrected), BLOCKED = could not be run here
      const done = await item.run()
      const status = typeof done === 'object' && done !== null ? done.status : 'PASS'
      const detail = typeof done === 'object' && done !== null ? done.detail : (done ?? '')
      results.push({ id: item.id, covers: item.covers, title: item.title, lang, status, detail, ms: Date.now() - started })
      console.log(`${status} ${item.id} (${item.covers}) ${item.title}\n     ${detail}`)
    } catch (error) {
      failed = true
      const where = String(error.stack ?? '')
        .split(String.fromCharCode(10))
        .filter(line => /p1-06d/.test(line))
        .slice(0, 2)
        .map(line => line.trim().split('e2e').pop())
        .join(' <- ')
      const detail = `${String(error.message ?? error).slice(0, 500)} @ ${where}`
      results.push({ id: item.id, covers: item.covers, title: item.title, lang, status: 'FAIL', detail, ms: Date.now() - started })
      console.log(`FAIL ${item.id} (${item.covers}) ${item.title}${String.fromCharCode(10)}     ${detail}`)
    }
  }
} finally {
  await E.close()
}
if (outFile) await writeFile(outFile, JSON.stringify({ url, lang, browser: `${process.env.E2E_BROWSER_CHANNEL ?? 'playwright-chromium'} ${E.env.version ?? ''}`.trim(), date: new Date().toISOString(), results }, null, 2))
console.log(`${results.filter(r => r.status === 'PASS').length}/${results.length} passed`)
process.exit(failed ? 1 : 0)
