// P1-06d — damaged packages, permissions, interruption/resume and reopening (appended by p1-06d-packages.mjs). AUTO, Chromium, OPFS folders, control layer.
// A closed tab is a page closed inside the same browser context (OPFS and IndexedDB survive, the page's memory does not); a revoked permission is the control layer answering `denied`.
// A real browser restart and the real permission prompt are the manual session.

import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { message } from './lib.mjs'
import { fail, ok, same } from './p1-06d-lib.mjs'
import { editManifest, entriesOf, historyOf, repack, versionsPackage } from './p1-06d-build.mjs'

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
  // a slot file that exists but is empty is not a publication
  // the card is settled when it is not in the middle of looking at the folder
  const settled = async c => {
    for (let i = 0; i < 60; i++) {
      const phase = await c.phase()
      if (!['working', 'observing', 'registry-checking', 'permission-asking'].includes(phase)) return phase
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    return c.phase()
  }
  // the last paragraph the section shows (the refusal message when an import is refused)
  const lastMessage = async pk => (await pk.root.locator('p').last().innerText()).replace(/\s+/g, ' ').trim()
  const reasonOf = async c => (/reasons?: ([a-z-]+(?:, [a-z-]+)*)/.exec(await c.text()) ?? [])[1] ?? null
  const headFiles = async (page, folder) => Object.entries(await E.filesOf(page, folder)).filter(([path, f]) => /(^|\/)head\./i.test(path) && f.size > 0).map(([path]) => path)
  const commitDirs = async (page, folder) => [...new Set(Object.keys(await E.filesOf(page, folder)).filter(p => /commits\//.test(p)).map(p => /commits\/([^/]+)\//.exec(p)?.[1]))]
  // The controller's own import (what the section calls after its checks): used to tell «the engine cannot resume» from «the interface does not let you try»
  // `busy` is the controller saying «another operation of this project is still running, ask again»: the call is repeated (up to 20 s) and the retries are counted in the result
  const apiImport = async (page, projectId, bytes) => {
    let last = null
    for (let tries = 0; tries < 40; tries++) {
      last = await page.evaluate(async ({ bytes, projectId }) => {
        const { controller } = await import('/src/projectFolder/experimental/controller.ts')
        const r = await controller.binding.importPackage(projectId, new Uint8Array(bytes))
        return { ok: r.ok, status: r.status, code: r.code ?? null, message: r.message ?? null }
      }, { bytes: Array.from(bytes), projectId })
      if (last.status !== 'busy') return { ...last, busyRetries: tries }
      await page.waitForTimeout(500)
    }
    return { ...last, busyRetries: 40 }
  }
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
      const cause = alerts ? (await a.pk.root.locator('[role=alert]').first().innerText()).replace(/\s+/g, ' ').slice(0, 70) : ''
      outcome.push(`${label}: ${imported ? 'IMPORT OFFERED' : 'refused'}${alerts ? ` («${cause}»)` : ' (no alert)'}`)
      ok(!imported, `${label}: no import button`)
      ok(alerts > 0, `${label}: a visible cause (an alert line)`)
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
    const slotsCut = Object.entries(await E.filesOf(a.page, 'f03b')).filter(([path]) => /head\./i.test(path)).map(([path, f]) => `${path}:${f.size}B`)
    const phase = await a.c.phase()
    ok(phase !== 'advanced-by-other' && phase !== 'connected', `the card does not present a published version (${phase})`)
    ok(!text.includes(E.t('packages.import.done', { generations: '3' })), 'the section does not say the import was done')
    const partial = await commitDirs(a.page, 'f03b')
    ok(partial.length >= 1 && partial.length < 3, `the cut was in the middle of the import (${partial.length} of 3 commit directories written)`)
    // permission back; resume with the same package
    await E.ctl(a.page, { deny: false, permission: 'granted', request: 'granted', denyAfterWrites: null })
    for (const id of ['reconnect', 'check']) if (await a.c.action(id).count()) { await a.c.action(id).click(); break }
    await a.page.waitForTimeout(1200)
    const settledPhase = await settled(a.c)
    const reason = await reasonOf(a.c)
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const offered = (await a.pk.actions()).includes('import')
    let ui = 'not offered'
    let refusal = null
    if (offered) {
      await a.pk.importInto('f03b')
      await a.page.waitForTimeout(800)
      refusal = await lastMessage(a.pk)
      ui = (await a.c.phase()) === 'advanced-by-other' ? 'completed' : `refused by the section with «${refusal}» (card "${await a.c.phase()}", blocked reason: ${reason})`
    }
    const phaseAfterUi = await a.c.phase()
    let api = null
    if (phaseAfterUi !== 'advanced-by-other') {
      api = await apiImport(a.page, a.projectId, a.pack.bytes)
      await a.page.waitForTimeout(800)
    }
    // poll (up to 15 s): what the controller reports and what the folder shows must agree; if they never do, that is the finding
    for (let i = 0; i < 30 && ((await commitDirs(a.page, 'f03b')).length < 3 || (await headFiles(a.page, 'f03b')).length === 0); i++) await a.page.waitForTimeout(500)
    const dirs = await commitDirs(a.page, 'f03b')
    same(dirs.length, 3, `the three original commits are in the folder (api: ${JSON.stringify(api)}; card "${await a.c.phase()}"; ui: ${ui})`)
    for (const id of a.commitIds) ok(dirs.some(dir => dir.endsWith(id)), `commit ${id.slice(0, 8)} kept its identity`)
    same((await headFiles(a.page, 'f03b')).length > 0, true, 'a HEAD exists after the resume')
    noConsoleErrors(a)
    const detail = `cut after ${partial.length} of 3 commit dir(s); card "${phase}" then settled at "${settledPhase}"; resume through the interface: ${ui}${api ? `; through the controller API: ${api.ok ? `completed (busy retries: ${api.busyRetries})` : `FAILED ${api.code}`}` : ''}; HEAD slots after the cut: ${slotsCut.join(', ') || 'none'}`
    if (api && !api.ok) fail(detail)
    return ui === 'completed' ? detail : { status: 'FINDING', detail: `${detail} — TD-P1-06d-02: the engine resumes, the section's own gate (phase must be «connected») does not let the person try` }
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
    // wait (up to 30 s, polling) until the commits are all in place while the HEAD write is held: a fixed pause was flaky under load
    for (let i = 0; i < 60 && (await commitDirs(a.page, 'f04b')).length < 3; i++) await a.page.waitForTimeout(500)
    same((await headFiles(a.page, 'f04b')).length, 0, 'the HEAD was not written while held')
    ok((await commitDirs(a.page, 'f04b')).length === 3, 'the commits and blobs were in place before the HEAD write')
    await a.page.close()
    const b = await reopen(a, a.ifcFile)
    const phase = await b.c.phase()
    ok(phase !== 'advanced-by-other', `the new session does not see a published version (${phase})`)
    const settledPhase = await settled(b.c)
    const reason = await reasonOf(b.c)
    const slotsBefore = Object.entries(await E.filesOf(b.page, 'f04b')).filter(([path]) => /head\./i.test(path)).map(([path, f]) => `${path}:${f.size}B`)
    await b.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const offered = (await b.pk.actions()).includes('import')
    let ui = 'not offered'
    if (offered) {
      await E.pick(b.page, 'f04b')
      await b.pk.action('import').click()
      await b.pk.waitIdle()
      await b.page.waitForTimeout(800)
      const refusal = await lastMessage(b.pk)
      ui = (await b.c.phase()) === 'advanced-by-other' ? 'completed' : `refused by the section with «${refusal}» (card "${await b.c.phase()}", blocked reason: ${reason})`
    }
    let api = null
    if ((await b.c.phase()) !== 'advanced-by-other') {
      api = await apiImport(b.page, a.projectId, a.pack.bytes)
      await b.page.waitForTimeout(800)
    }
    for (let i = 0; i < 20 && (await headFiles(b.page, 'f04b')).length === 0; i++) await b.page.waitForTimeout(500)
    const slots = Object.entries(await E.filesOf(b.page, 'f04b')).filter(([path]) => /head\./i.test(path)).map(([path, f]) => `${path}:${f.size}B`)
    same((await headFiles(b.page, 'f04b')).length > 0, true, `a HEAD exists after the resume (api: ${JSON.stringify(api)}; card "${await b.c.phase()}"; slots: ${slots.join(', ') || 'none'})`)
    same((await commitDirs(b.page, 'f04b')).length, 3, 'the three original commits are in the folder')
    const detail = `new session first saw card "${phase}", settled at "${settledPhase}"; HEAD slots before the resume: ${slotsBefore.join(', ') || 'none'} (a 0 B slot is no publication); resume through the interface: ${ui}${api ? `; through the controller API: ${api.ok ? `completed (busy retries: ${api.busyRetries})` : `FAILED ${api.code}`}` : ''}`
    if (api && !api.ok) fail(detail)
    return ui === 'completed' ? detail : { status: 'FINDING', detail: `${detail} — TD-P1-06d-02 (same gate as F03)` }
  })

  // ---- U01: TD-P1-06d-01 — importing while another folder is already linked: the first click does not import
  scenario('U01', 'F-01 TD-01', 'with another folder already linked, the first click on «import» imports nothing and says «choose an empty folder first» although one was chosen (observed, not corrected)', async () => {
    const a = await prepared('P1-06d primer clic')
    await E.emptyFolder(a.page, 'u01a')
    await E.pick(a.page, 'u01a')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'the first folder is linked')
    await E.emptyFolder(a.page, 'u01b')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await a.pk.importInto('u01b')
    const phase = await a.c.phase()
    const message = await lastMessage(a.pk)
    const written = Object.keys(await E.filesOf(a.page, 'u01b')).filter(path => /(blobs|commits)\//.test(path))
    same(written, [], 'nothing was written to the new folder by the first click')
    const asked = message === E.t('packages.fail.import.not-ready')
    // what the person has to do: adopt the folder, then click again (and that works)
    await a.c.click('adopt')
    await a.c.waitPhase('connected', 'the empty folder is adopted')
    await a.pk.importInto('u01b')
    await a.c.waitPhase('advanced-by-other', 'the second click imports')
    return { status: asked && phase === 'needs-adoption' ? 'FINDING' : 'PASS', detail: `first click: card "${phase}", section says «${message}», nothing written; after adopting the folder the second click imports (TD-P1-06d-01, low, UX)` }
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
    ok((await a.pk.text()).includes(E.t('packages.fail.import.not-empty')) || (await a.pk.text()).includes(E.t('packages.fail.import.not-ready')), `the section says why nothing was imported («${await lastMessage(a.pk)}»)`)
    noConsoleErrors(a)
    return 'refused permission wrote nothing; non-empty destination untouched'
  })
}

// ---- N01: browsers without a folder picker (Firefox, WebKit): the experimental card says it is unsupported, the packages section does not break and offers nothing it cannot do
export function browsersScenarios(E, { scenario }) {
  scenario('N01', 'N-01', 'Firefox and WebKit (no folder picker): the packages section renders without errors; exporting says the folder is not linked and downloads nothing; a package can still be inspected (read only); no folder is ever written', async () => {
    const { firefox, webkit } = await import('playwright')
    const lines = []
    let importOffered = false
    for (const [name, type] of [['firefox', firefox], ['webkit', webkit]]) {
      let browser
      try {
        browser = await type.launch()
      } catch (error) {
        return { status: 'BLOCKED', detail: `${name} is not installed here: ${String(error).split('\n')[0]}` }
      }
      try {
        const L = (await import('./p1-06d-lib.mjs')).makeEnv({ url: E.env.url, lang: 'en', browserType: type })
        L.env.browser = browser
        L.env.fakes = false
        const app = await L.ready({ name: `P1-06d ${name}` })
        const phase = await app.c.waitPhase('unsupported', `${name}: the card says the browser cannot link a folder`)
        const section = await app.pk.root.count()
        ok(section === 1, `${name}: the packages section is present (${section})`)
        // exporting without a folder: a message, no download
        let downloaded = false
        app.page.on('download', () => void (downloaded = true))
        await app.pk.action('exportVersions').click()
        await app.pk.waitIdle()
        await app.page.waitForTimeout(500)
        same(downloaded, false, `${name}: nothing was downloaded without a folder`)
        ok((await app.pk.text()).includes(E.t('packages.fail.export.not-ready')), `${name}: the section says the folder is not linked and verified`)
        // a package can be looked at; import is not offered without a folder dialog
        const { historyOf, versionsPackage } = await import('./p1-06d-build.mjs')
        const ifc = await L.downloadIfc(app.page)
        const projectId = projectIdOf(ifc)
        const pack = await versionsPackage((await historyOf([ifc], projectId)).fs, projectId)
        await app.pk.pickPackage(pack.bytes, pack.fileNameSuffix)
        ok((await app.pk.text()).includes(E.t('packages.scope.chain-to-head', { generations: '1', tip: '1' })), `${name}: a package is inspected (its scope line is shown)`)
        const errors = app.errors.filter(text => !/^Failed to load IFC: /.test(text))
        same(errors, [], `${name}: console errors`)
        const offered = (await app.pk.actions()).includes('import')
        if (offered) importOffered = true
        let afterClick = 'not offered'
        if (offered) {
          await app.pk.action('import').click()
          await app.pk.waitIdle()
          afterClick = `clicked: card "${await app.c.phase()}", section says «${(await app.pk.root.locator('p').last().innerText()).replace(/\s+/g, ' ').slice(0, 90)}»`
          same(await app.c.phase(), 'unsupported', `${name}: importing did not change the card`)
          same(app.errors.filter(text => !/^Failed to load IFC: /.test(text)), [], `${name}: console errors after clicking import`)
        }
        lines.push(`${name}: card "${phase}", section present, export refused with a message, inspection works, import button ${offered ? `offered (${afterClick})` : 'not offered'}`)
        await app.context.close()
      } finally {
        await browser.close()
      }
    }
    return importOffered ? { status: 'FINDING', detail: `${lines.join(' | ')} — TD-P1-06d-03 (low, UX): the import button is offered where the browser cannot pick a folder` } : lines.join(' | ')
  })
}
