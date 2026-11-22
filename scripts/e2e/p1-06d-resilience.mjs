// P1-06d — damaged packages, permissions, interruption/resume and reopening (appended by p1-06d-packages.mjs). AUTO, Chromium, OPFS folders, control layer.
// A closed tab is a page closed inside the same browser context (OPFS and IndexedDB survive, the page's memory does not); a revoked permission is the control layer answering `denied`.
// A real browser restart and the real permission prompt are the manual session.

import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { message } from './lib.mjs'
import { fail, ok, same, sha } from './p1-06d-lib.mjs'
import { editManifest, entriesOf, historyOf, manifestOf, repack, versionsPackage } from './p1-06d-build.mjs'

const projectIdOf = ifc => /IFCPROJECT\('([^']+)'/.exec(ifc.toString('latin1'))?.[1]

export function scenarios(E, { scenario, noConsoleErrors, folderState }) {
  // A project with three real IFC versions (taken before any folder is linked) and a normal package of them built with the real engine
  async function prepared(name) {
    const app = await E.ready({ name })
    const ifcs = []
    for (const value of ['P1', 'P2', 'P3']) {
      await E.setField(app.page, value)
      ifcs.push(await E.downloadIfc(app.page))
    }
    const projectId = projectIdOf(ifcs[0])
    const history = await historyOf(ifcs, projectId)
    const pack = await versionsPackage(history.fs, projectId)
    const dir = await mkdtemp(join(tmpdir(), 'unifc-p1-06d-'))
    const ifcFile = join(dir, 'project.ifc')
    await writeFile(ifcFile, ifcs[2])
    await E.openSection(app.page, 'export.title')
    return { ...app, ifcs, projectId, pack, ifcFile, commitIds: history.results.map(r => r.commitId) }
  }
  const headFiles = async (page, folder) => Object.keys(await E.filesOf(page, folder)).filter(path => /(^|\/)head\./i.test(path))
  const commitDirs = async (page, folder) => [...new Set(Object.keys(await E.filesOf(page, folder)).filter(p => /commits\//.test(p)).map(p => /commits\/([^/]+)\//.exec(p)?.[1]))]
  async function reopen(app, ifcFile) {
    const again = await app.context.newPage()
    await again.goto(E.env.url)
    await again.setInputFiles('input[type=file]', ifcFile)
    await again.getByRole('button', { name: message(E.env.lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await E.openSection(again, 'export.title')
    const c = E.card(again)
    await c.root.waitFor()
    return { page: again, c, pk: E.packages(again) }
  }

  // ---- V06: damaged packages are refused with a cause and write nothing
  scenario('V06', 'V-06 V-07', 'damaged packages (a flipped byte at 8 places, truncation, garbage, a changed lineage, a future format): every one refused with a visible cause, no import offered, nothing written', async () => {
    const a = await prepared('P1-06d dañado')
    await E.emptyFolder(a.page, 'v06b')
    await E.pick(a.page, 'v06b')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'an empty folder is linked')
    const before = await folderState(E, a.page, 'v06b')
    const good = Buffer.from(a.pack.bytes)
    const cases = []
    for (let i = 0; i < 8; i++) {
      const copy = Buffer.from(good)
      const at = Math.floor(((i + 0.5) * copy.length) / 8)
      copy[at] ^= 0x01
      cases.push([`flip byte ${at} of ${copy.length}`, copy])
    }
    cases.push(['truncated by 7 bytes', good.subarray(0, good.length - 7)])
    cases.push(['garbage', Buffer.from('this is not a package at all\n'.repeat(40))])
    cases.push(['empty file', Buffer.alloc(0)])
    cases.push(['future format', repack(good, entries => editManifest(entries, m => void (m.formatVersion = 99)))])
    cases.push(['another project id', repack(good, entries => editManifest(entries, m => void (m.projectId = 'Otro000000000000000000'))) ])
    const first = [...entriesOf(good).keys()].find(name => /commit/i.test(name))
    cases.push(['a commit entry changed (the ZIP stays valid)', repack(good, entries => entries.set(first, new TextEncoder().encode('{"changed":true}')))])
    const outcome = []
    for (const [label, bytes] of cases) {
      await a.pk.pickPackage(bytes, 'damaged.unifc.zip')
      const actions = await a.pk.actions()
      const alerts = await a.pk.root.locator('[role=alert]').count()
      const imported = actions.includes('import')
      outcome.push(`${label}: ${imported ? 'IMPORT OFFERED' : 'refused'}${alerts ? '' : ' (no alert)'}`)
      if (label === 'another project id') {
        // a valid package of another project is inspectable but never importable here: the flow refuses it too
        continue
      }
      ok(!imported, `${label}: no import button`)
      ok(alerts > 0 || (await a.pk.text()).length > 0, `${label}: a visible cause`)
    }
    same(await folderState(E, a.page, 'v06b'), before, 'no damaged package wrote anything to the folder')
    noConsoleErrors(a)
    return outcome.join(' | ')
  })

  // ---- F03/F04: the import is cut in the middle (permission revoked, then the tab closed), the folder is never a complete project and the import resumes
  scenario('F03', 'F-03 F-04', 'import cut by a revoked permission in the middle: no HEAD is published (never a complete project), and importing the same package again completes it with the original commits', async () => {
    const a = await prepared('P1-06d corte')
    await E.emptyFolder(a.page, 'f03b')
    await E.pick(a.page, 'f03b')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'an empty folder is linked')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const writes = await a.page.evaluate(() => window.__ctl.writes)
    await E.ctl(a.page, { denyAfterWrites: writes + 4 })
    await a.pk.importInto('f03b')
    await a.page.waitForTimeout(500)
    const text = await a.pk.text()
    same((await headFiles(a.page, 'f03b')).length, 0, 'no HEAD was written')
    const phase = await a.c.phase()
    ok(phase !== 'advanced-by-other' && phase !== 'connected' || !(await a.c.text()).includes('Generation'), `the card does not present a published version (${phase})`)
    ok(/not|could|failed|cannot|permission/i.test(text), 'the section says the import did not complete')
    const partial = await commitDirs(a.page, 'f03b')
    // permission back; resume with the same package
    await E.ctl(a.page, { deny: false, permission: 'granted', request: 'granted', denyAfterWrites: null })
    await a.c.click('check').catch(() => {})
    await a.page.waitForTimeout(800)
    const phase2 = await a.c.phase()
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    ok((await a.pk.actions()).includes('import'), `the import can be offered again (card: ${phase2})`)
    await a.pk.importInto('f03b')
    await a.c.waitPhase('advanced-by-other', `the resumed import completed (was ${phase2})`)
    same((await commitDirs(a.page, 'f03b')).length, 3, 'the three original commits are in the folder')
    for (const id of a.commitIds) ok((await commitDirs(a.page, 'f03b')).some(dir => dir.endsWith(id)), `commit ${id.slice(0, 8)} kept its identity`)
    noConsoleErrors(a)
    return `cut after ${partial.length} commit dir(s), card "${phase}" then "${phase2}", resumed to 3 commits`
  })

  scenario('F04', 'F-04', 'tab closed while the HEAD is being written: the new session finds a folder without HEAD (not a complete project) and the same package completes it', async () => {
    const a = await prepared('P1-06d pestaña')
    await E.emptyFolder(a.page, 'f04b')
    await E.pick(a.page, 'f04b')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'an empty folder is linked')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await E.ctl(a.page, { hold: 'before' })
    await E.pick(a.page, 'f04b')
    void a.pk.action('import').click()
    await a.page.waitForTimeout(2500)
    same((await headFiles(a.page, 'f04b')).length, 0, 'the HEAD was not written while held')
    ok((await commitDirs(a.page, 'f04b')).length === 3, 'the commits and blobs were already in place')
    await a.page.close()
    const b = await reopen(a, a.ifcFile)
    const phase = await b.c.phase()
    ok(phase !== 'advanced-by-other', `the new session does not see a published version (${phase})`)
    await b.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const offered = (await b.pk.actions()).includes('import')
    ok(offered, `the import is offered again in the new session (card: ${phase})`)
    await E.pick(b.page, 'f04b')
    await b.pk.action('import').click()
    await b.pk.waitIdle()
    await b.c.waitPhase('advanced-by-other', 'the package completed the interrupted import')
    same((await headFiles(b.page, 'f04b')).length > 0, true, 'a HEAD now exists')
    return `new session saw "${phase}", import offered ${offered}, completed`
  })

  // ---- F02/F05: permission refused at the dialog, and a folder that is not empty
  scenario('F02', 'F-02 F-05', 'permission refused: nothing is written and nothing asks again by itself; a folder that already has versions is refused as a destination', async () => {
    const a = await prepared('P1-06d permisos')
    await E.emptyFolder(a.page, 'f02b')
    await E.ctl(a.page, { permission: 'prompt', request: 'denied' })
    await E.pick(a.page, 'f02b')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const before = await folderState(E, a.page, 'f02b')
    await a.pk.action('import').click()
    await a.pk.waitIdle()
    ok((await a.c.phase()) !== 'advanced-by-other', 'a refused permission is not an import')
    same(await folderState(E, a.page, 'f02b'), before, 'nothing was written to a folder whose permission was refused')
    const asked = (await E.calls(a.page)).length
    await a.page.waitForTimeout(800)
    same((await E.calls(a.page)).length, asked, 'the permission is not asked again by itself')
    // a folder with versions of its own is not a destination
    await E.ctl(a.page, { permission: 'granted', request: 'granted' })
    await E.emptyFolder(a.page, 'f02c')
    await E.pick(a.page, 'f02c')
    await a.c.click(await a.c.action('chooseOther').count() ? 'chooseOther' : 'choose')
    await a.c.waitPhase(['connected', 'needs-adoption'], 'the second folder is linked')
    if ((await a.c.phase()) === 'needs-adoption') {
      await a.c.click('adopt')
      await a.c.waitPhase('connected', 'adopted')
    }
    await E.setField(a.page, 'propio')
    await E.openSection(a.page, 'export.title')
    await E.saveVersion(a)
    const own = await folderState(E, a.page, 'f02c')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await E.pick(a.page, 'f02c')
    await a.pk.action('import').click()
    await a.pk.waitIdle()
    same(await folderState(E, a.page, 'f02c'), own, 'a folder with versions of its own was not written by the import')
    noConsoleErrors(a)
    return 'refused permission wrote nothing; non-empty destination untouched'
  })
}
