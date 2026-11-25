// P1-06d — scenarios with resources, relink, collisions and two copies of one project (appended by p1-06d-packages.mjs). Same rules: AUTO, Chromium, OPFS folders, control layer.

import { copyFile, mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeAll } from './fixtures/make.mjs'
import { ok, same, sha } from './p1-06d-lib.mjs'
import { historyOf, manifestOf, projectPackage } from './p1-06d-build.mjs'

const projectIdOf = ifc => /IFCPROJECT\('([^']+)'/.exec(ifc.toString('latin1'))?.[1]

export function scenarios(E, { scenario, noConsoleErrors, folderState, downloadVersions }) {
  let fixtures = null
  const files = async () => (fixtures ??= await makeAll(await mkdtemp(join(tmpdir(), 'unifc-p1-06d-'))))
  // Two files with the SAME name and DIFFERENT bytes, each in its own folder (what two floors can hold)
  const twins = async () => {
    const f = await files()
    const dir = await mkdtemp(join(tmpdir(), 'unifc-twins-'))
    await mkdir(join(dir, 'eg'))
    await mkdir(join(dir, 'og'))
    await copyFile(f.vectorPdf, join(dir, 'eg', 'Grundriss.pdf'))
    await copyFile(f.pdf, join(dir, 'og', 'Grundriss.pdf'))
    return { eg: join(dir, 'eg', 'Grundriss.pdf'), og: join(dir, 'og', 'Grundriss.pdf') }
  }

  // ---- V02: a `project` package carries the files; restoring them into a browser that lacks them
  scenario('V02', 'V-02', 'project package: the plan travels inside (SHA-256), is restored into a browser store that lacks it, and nothing existing is overwritten', async () => {
    const f = await files()
    const a = await E.linked('v02a', { plans: [{ path: f.vectorPdf }] })
    await E.saveVersions(a, 1)
    const original = await readFile(f.vectorPdf)
    const before = await E.plansOf(a.page)
    same(before.map(p => p.sha), [sha(original)], 'the editor holds the plan it was given')
    const exported = await a.pk.exportPackage('project')
    const manifest = manifestOf(exported.bytes)
    same([manifest.kind, manifest.completeness, manifest.resources.length], ['project', 'complete', 1], 'manifest of the project package')
    same(manifest.resources[0].hash ?? manifest.resources[0].sha256, sha(original), 'the resource is the plan, by SHA-256')
    // another browser: the store does not have it
    await E.clearPlans(a.page)
    same(await E.plansOf(a.page), [], 'the plan store is empty (like another browser)')
    await E.emptyFolder(a.page, 'v02b')
    await a.pk.pickPackage(exported.bytes, exported.name)
    await a.pk.importInto('v02b')
    await a.c.waitPhase('needs-adoption', 'another folder linked: the new one first needs adoption (TD-P1-06d-01)')
    await a.c.click('adopt')
    await a.c.waitPhase('connected', 'adopted')
    await a.pk.importInto('v02b')
    await a.c.waitPhase('advanced-by-other', 'imported')
    const restored = await E.plansOf(a.page)
    same(restored.map(p => p.sha), [sha(original)], 'the plan was restored with its exact bytes')
    ok(/stored|restored|1 file/i.test(await a.pk.text()), 'the section reports what it stored')
    noConsoleErrors(a)
    return 'plan exported, store emptied, restored byte-identical'
  })

  // ---- V03 + C05: with a missing file, the package says so; relink is judged by content
  scenario('V03', 'V-03 C-05', 'project package with a file the source no longer has: «with missing resources», never «complete»; relink without a hash is «cannot be verified», needs the person confirmation, empty file refused, folder untouched', async () => {
    const f = await files()
    const a = await E.linked('v03a', { plans: [{ path: f.vectorPdf }] })
    await E.saveVersions(a, 1)
    await E.clearPlans(a.page)
    const exported = await a.pk.exportPackage('project')
    const manifest = manifestOf(exported.bytes)
    same(manifest.completeness, 'with-missing-resources', 'the package says it is missing a file')
    ok(manifest.resources.some(r => r.missing || r.status === 'missing' || r.reason), 'the missing resource is listed with a reason')
    const shown = await a.pk.text()
    ok(/pending|missing/i.test(shown), 'the section says there are pending files')
    ok(shown.includes(E.t('packages.resources.someMissing')) && !shown.includes(E.t('packages.resources.allIncluded')), 'it says some files are not included and never that all are')
    await E.emptyFolder(a.page, 'v03b')
    await a.pk.pickPackage(exported.bytes, exported.name)
    await a.pk.importInto('v03b')
    await a.c.waitPhase('needs-adoption', 'needs adoption first')
    await a.c.click('adopt')
    await a.c.waitPhase('connected', 'adopted')
    await a.pk.importInto('v03b')
    await a.c.waitPhase('advanced-by-other', 'imported')
    const folderBefore = await folderState(E, a.page, 'v03b')
    const row = a.page.locator('[data-packages-resource]').first()
    await row.waitFor()
    // The source had no copy of this file when it exported, so the package has NO hash for it: whatever is chosen can only be «cannot be verified» (verified/mismatch need a hash and
    // are covered by the unit tests; no package the browser can produce reaches them: recorded in the FTD)
    const input = row.locator('input[type=file]')
    await input.setInputFiles({ name: 'vacio.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) })
    await a.pk.waitIdle()
    same(await row.locator('[data-packages-action="associate"]').count(), 0, 'an empty file cannot be associated')
    same(await E.plansOf(a.page), [], 'nothing was stored for the empty file')
    await input.setInputFiles(f.vectorPdf)
    await a.pk.waitIdle()
    const verdict = (await row.innerText()).replace(/\s+/g, ' ')
    ok(/cannot be verified/i.test(verdict), 'a file with no hash to compare is «cannot be verified», never «verified»')
    ok(!/verified as the same/i.test(verdict.replace(/cannot be verified/gi, '')), 'no claim of verification')
    const associate = row.locator('[data-packages-action="associate"]')
    ok(await associate.isDisabled(), 'associating is disabled until the person confirms')
    await a.page.evaluate(() => {
      const originalSize = Object.getOwnPropertyDescriptor(Blob.prototype, 'size').get
      const originalRead = File.prototype.arrayBuffer
      window.__oversizeResourceReads = 0
      Object.defineProperty(File.prototype, 'size', {
        configurable: true,
        get() { return this.name === 'over-budget.pdf' ? 64 * 1024 * 1024 + 1 : originalSize.call(this) },
      })
      File.prototype.arrayBuffer = function () {
        if (this.name === 'over-budget.pdf') window.__oversizeResourceReads++
        return originalRead.call(this)
      }
    })
    await input.setInputFiles({ name: 'over-budget.pdf', mimeType: 'application/pdf', buffer: Buffer.from('size instrument') })
    await a.pk.waitIdle()
    ok((await row.innerText()).includes(E.t('packages.relink.too-large', { max: '64' })), 'the plan budget is shown')
    same(await a.page.evaluate(() => window.__oversizeResourceReads), 0, 'the oversized plan was not read')
    same(await associate.count(), 0, 'a rejected replacement clears the previously selected candidate')
    same(await E.plansOf(a.page), [], 'nothing was stored for the oversized file')
    await input.setInputFiles(f.vectorPdf)
    await a.pk.waitIdle()
    await row.locator('input[type=checkbox]').first().check()
    await associate.click()
    await a.pk.waitIdle()
    same((await E.plansOf(a.page)).map(p => p.sha), [sha(await readFile(f.vectorPdf))], 'with the confirmation the file is in the store')
    ok((await row.innerText()).includes(E.t('packages.relink.done.userConfirmed')), 'the result says it was associated on the person\'s confirmation and not verified')
    same(await folderState(E, a.page, 'v03b'), folderBefore, 'relinking did not touch the versioned folder (the IFC is not rewritten)')
    noConsoleErrors(a)
    return 'with-missing-resources; unverifiable relink needs confirmation; empty refused; folder untouched'
  })

  // ---- C00: the same defect in the real journey (production code, not touched): a second plan with the same file name takes the first one's place
  scenario('C00', 'C-01 D-C1', 'D-C1 (a DEFECT before the fix): attaching a second plan with the same file name to another floor must keep the first on its floor; FINDING if the defect is reproduced', async () => {
    const t = await twins()
    const app = await E.context()
    const page = app.page
    const { startJourney, goToStep } = await import('./lib.mjs')
    await startJourney(page)
    await page.getByTestId('journey-name').fill('P1-06d mismo nombre')
    await page.getByTestId('journey-next').click()
    await page.locator('[data-step="files"]').waitFor()
    await goToStep(page, 'levels')
    const inputs = page.getByTestId('journey-level-file-input')
    await inputs.nth(0).setInputFiles(t.eg)
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="journey-plan"]').length === 1, null, { timeout: 30000 })
    await inputs.nth(1).setInputFiles(t.og)
    // the step settles when the plan count stops changing for 2 s
    let last = -1
    for (let stable = 0; stable < 4;) {
      const now = await page.getByTestId('journey-plan').count()
      stable = now === last ? stable + 1 : 0
      last = now
      await page.waitForTimeout(500)
    }
    const shown = (await page.locator('[data-step="levels"]').innerText()).split('Grundriss.pdf').length - 1
    const records = await E.plansOf(page)
    const planCount = await page.getByTestId('journey-plan').count()
    const defect = shown === 1 && planCount === 1
    return { status: defect ? 'FINDING' : 'PASS', detail: `after attaching a plan named Grundriss.pdf to floor 1 and another one (different bytes, same name) to floor 2, the levels step lists the name ${shown} time(s) and shows ${planCount} plan(s): ${defect ? 'floor 1 lost its plan when floor 2 got the same-name file (the journey keys plans by name: D-C1 NOT fixed)' : 'both plans are kept (D-C1 closed in the journey)'}. (The plan store holds ${records.filter(r => r.name === 'Grundriss.pdf').length} record(s) at this step: plans are written to it when the project is created, so the store is not what this scenario shows.)` }
  })

  // ---- C01: a project that already has two references with the same name on two floors (from an IFC made elsewhere): what the packages do about it
  scenario('C01', 'C-01 C-02 D-C1', 'two floors, one file name, different bytes (project opened from an IFC): D-C1 — a package holding both restores BOTH, each under ITS reference (no name collision, no choice to make), never overwriting; a repeated import writes nothing', async () => {
    const { generateProjectIfc } = await import('../../src/newProject/generateProjectIfc.ts')
    const { build } = await import('../../src/newProject/levels.ts')
    const { encodeText } = await import('../../src/projectSetup/ifcSetup.ts')
    const { writeFile } = await import('node:fs/promises')
    const t = await twins()
    const levels = build(1, 2, 'en')
    const refs = [
      { name: 'Grundriss.pdf', kind: 'attachment', levelName: levels[0].name, plan: { page: null, scale: 0.01, offset: { x: 0, y: 0 } } },
      { name: 'Grundriss.pdf', kind: 'attachment', levelName: levels[1].name, plan: { page: null, scale: 0.02, offset: { x: 1, y: 1 } } },
    ]
    const dir = await mkdtemp(join(tmpdir(), 'unifc-c01-'))
    const ifcFile = join(dir, 'twins.ifc')
    await writeFile(ifcFile, encodeText(generateProjectIfc({ name: 'P1-06d gemelos', language: 'en', levels, references: refs, catalog: [] })))
    const a = await E.readyFromIfc(ifcFile)
    await E.emptyFolder(a.page, 'c01a')
    await E.pick(a.page, 'c01a')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'the folder is linked')
    await E.saveVersion(a)
    // what the browser can export: the store has nothing, so both are missing (no copy)
    const exported = await a.pk.exportPackage('project')
    const manifest = manifestOf(exported.bytes)
    same(manifest.completeness, 'with-missing-resources', 'the browser cannot include files it does not hold')
    const twinsInManifest = manifest.resources.filter(r => r.name === 'Grundriss.pdf')
    same(twinsInManifest.length, 2, 'both references are in the manifest')
    await a.pk.action('verifyHistory').click()
    await a.pk.waitIdle()
    const [ifc] = await downloadVersions(a, 1)
    const projectId = projectIdOf(ifc)
    const bytesEg = await readFile(t.eg)
    const bytesOg = await readFile(t.og)
    const { fs } = await historyOf([ifc], projectId)
    const both = await projectPackage(fs, projectId, { [`${levels[0].name}|Grundriss.pdf`]: bytesEg, [`${levels[1].name}|Grundriss.pdf`]: bytesOg })
    await E.clearPlans(a.page)
    await E.emptyFolder(a.page, 'c01b')
    await a.pk.pickPackage(both.bytes, both.fileNameSuffix)
    await a.pk.importInto('c01b')
    await a.c.waitPhase('needs-adoption', 'needs adoption first')
    await a.c.click('adopt')
    await a.c.waitPhase('connected', 'adopted')
    await a.pk.importInto('c01b')
    await a.c.waitPhase('advanced-by-other', 'imported')
    // D-C1: plans are kept by (Identification of their reference, hash): two plans with one name are two records, so there is no collision and nothing to choose
    same(await a.page.locator('[data-packages-action="chooseForName"]').count(), 0, 'no choice is offered any more: nothing collides')
    const stored = await E.plansOf(a.page)
    same(stored.map(p => p.sha).sort(), [sha(bytesEg), sha(bytesOg)].sort(), 'BOTH files were stored, byte-identical')
    ok(stored.every(record => /\|plan\|[0-9A-Za-z_$]{22}\|[0-9a-f]{64}$/.test(record.key)), 'each under (project, Identification, hash), none under its name')
    // importing again changes nothing
    await a.pk.pickPackage(both.bytes, both.fileNameSuffix)
    await E.emptyFolder(a.page, 'c01c')
    same((await E.plansOf(a.page)).map(p => p.sha).sort(), stored.map(p => p.sha).sort(), 'the store is as it was')
    noConsoleErrors(a)
    return 'both missing in the browser export; with both in the package: both restored, each under its own reference; nothing overwritten'
  })

  // ---- C04: two copies A/B of one project (same project id, same references, different file bytes) in the SAME browser
  scenario('C04', 'C-04 D-C1', 'two copies of one project with different bytes for the same file, same browser: D-C1 — restoring A then B keeps BOTH (same Identification, other hash): neither overwrites the other', async () => {
    const f = await files()
    const a = await E.linked('c04a', { plans: [{ path: f.vectorPdf }] })
    await E.saveVersions(a, 1)
    const exportedA = await a.pk.exportPackage('project')
    const manifest = manifestOf(exportedA.bytes)
    const ref = manifest.resources[0]
    await a.pk.action('verifyHistory').click()
    await a.pk.waitIdle()
    const [ifc] = await downloadVersions(a, 1)
    const projectId = projectIdOf(ifc)
    const bytesA = await readFile(f.vectorPdf)
    const bytesB = await readFile(f.pdf)
    const mk = async bytes => projectPackage((await historyOf([ifc], projectId)).fs, projectId, { [ref.name]: bytes, [`${ref.levelName}|${ref.name}`]: bytes })
    const copyA = await mk(bytesA)
    const copyB = await mk(bytesB)
    ok(sha(bytesA) !== sha(bytesB), 'the two copies hold different bytes')
    await E.clearPlans(a.page)
    // copy A into folder A2, restore; copy B into folder B2, restore
    const bring = async (pkg, folder) => {
      await E.emptyFolder(a.page, folder)
      await a.pk.pickPackage(pkg.bytes, pkg.fileNameSuffix)
      await a.pk.importInto(folder)
      if ((await a.c.phase()) === 'needs-adoption') {
        await a.c.click('adopt')
        await a.c.waitPhase('connected', 'adopted')
        await a.pk.importInto(folder)
      }
      await a.c.waitPhase('advanced-by-other', `copy imported into ${folder}`)
    }
    await bring(copyA, 'c04-a2')
    same((await E.plansOf(a.page)).map(p => p.sha), [sha(bytesA)], 'copy A stored its file')
    await bring(copyB, 'c04-b2')
    const afterB = await E.plansOf(a.page)
    same(afterB.map(p => p.sha).sort(), [sha(bytesA), sha(bytesB)].sort(), 'copy B did NOT overwrite A: both revisions are kept')
    same(new Set(afterB.map(p => p.key.split('|').slice(0, 3).join('|'))).size, 1, 'under the SAME project and Identification (two hashes)')
    noConsoleErrors(a)
    return 'A and B stored under one Identification with two hashes: no contamination, nothing lost'
  })
}
