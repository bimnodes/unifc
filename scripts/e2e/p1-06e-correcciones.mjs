// P1-06e — AUTOMATIC real-browser scenarios for the two authorized corrections: TD-P1-06d-02 (resume an interrupted import from the interface) and TD-P1-06d-05 (the size of the file is
// checked before it is read). Appended to the runner `p1-06d-packages.mjs` (same environment, same control layer: OPFS folders, a dialog replaced by a function, permission switch).
// What this is NOT: the native folder dialog, the real permission prompt, a real browser restart (a closed tab inside the same browser context stands for it) — those stay in the manual
// session. The historical results of P1-06d (`evidence/p1-06d/results-*.json`) are not touched: the new runs are saved in `evidence/p1-06e/`.

import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { message } from './lib.mjs'
import { ok, same } from './p1-06d-lib.mjs'
import { historyOf, partialPackage, versionsPackage } from './p1-06d-build.mjs'

const projectIdOf = ifc => /IFCPROJECT\('([^']+)'/.exec(ifc.toString('latin1'))?.[1]

// What the ZIP reader accepts as the biggest file with the default limits: 128 MiB of data + 22 + 1024 × (30 + 46 + 2 × 200). Mirrors `maxContainerBytes(ZIP_DEFAULTS)`; the unit tests tie it to the reader.
const BOUND = 128 * 1024 * 1024 + 22 + 1024 * (30 + 46 + 2 * 200)

export function scenarios(E, { scenario, noConsoleErrors, folderState }) {
  async function prepared(name) {
    const app = await E.ready({ name })
    const first = []
    for (const value of ['P1', 'P2', 'P3']) {
      await E.setField(app.page, value)
      first.push(await E.downloadIfc(app.page))
    }
    const projectId = projectIdOf(first[0])
    // ANOTHER history of the same project (other content, so other commits): the package that is not the interrupted one
    const second = []
    for (const value of ['Q1', 'Q2', 'Q3']) {
      await E.setField(app.page, value)
      second.push(await E.downloadIfc(app.page))
    }
    const pack = await versionsPackage((await historyOf(first, projectId)).fs, projectId)
    const otherPack = await versionsPackage((await historyOf(second, projectId, { instance: 'c', client: 'd' })).fs, projectId)
    const partial = await partialPackage(first, projectId)
    await E.openSection(app.page, 'export.title')
    return { ...app, projectId, pack, otherPack, partial, ifcs: first }
  }
  const settled = async c => {
    for (let i = 0; i < 60; i++) {
      const phase = await c.phase()
      if (!['working', 'observing', 'registry-checking', 'permission-asking'].includes(phase)) return phase
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    return c.phase()
  }
  const headFiles = async (page, folder) => Object.entries(await E.filesOf(page, folder)).filter(([path, f]) => /(^|\/)head\./i.test(path) && f.size > 0).map(([path]) => path)
  const commitDirs = async (page, folder) => [...new Set(Object.keys(await E.filesOf(page, folder)).filter(p => /commits\//.test(p)).map(p => /commits\/([^/]+)\//.exec(p)?.[1]))]
  const stateOf = (page, projectId) =>
    page.evaluate(async projectId => {
      const { controller } = await import('/src/projectFolder/experimental/controller.ts')
      const s = controller.binding.getState(projectId)
      return { phase: s.phase, blockers: s.blockers, head: s.head === null ? null : s.head.generation }
    }, projectId)
  const lastMessage = async pk => (await pk.root.locator('p').last().innerText()).replace(/\s+/g, ' ').trim()
  const writeFileIn = (page, folder, path, content) =>
    page.evaluate(async ({ folder, path, content }) => {
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
      const parts = path.split('/')
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
      const handle = await dir.getFileHandle(parts.at(-1), { create: true })
      const writable = await handle.createWritable()
      await writable.write(content)
      await writable.close()
    }, { folder, path, content })
  // The same cut as F03: the permission goes after a few writes, in the middle of the import; then it comes back and the card is asked to look again
  async function interrupted(a, folder) {
    await E.emptyFolder(a.page, folder)
    await E.pick(a.page, folder)
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'an empty folder is linked')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const writes = await a.page.evaluate(() => window.__ctl.writes)
    await E.ctl(a.page, { denyAfterWrites: writes + 4 })
    await a.pk.importInto(folder)
    await a.page.waitForTimeout(500)
    await E.ctl(a.page, { deny: false, permission: 'granted', request: 'granted', denyAfterWrites: null })
    for (const id of ['reconnect', 'check']) if (await a.c.action(id).count()) { await a.c.action(id).click(); break }
    await a.page.waitForTimeout(1200)
    await settled(a.c)
    const dirs = await commitDirs(a.page, folder)
    ok(dirs.length >= 1 && dirs.length < 3, `the cut was in the middle of the import (${dirs.length} of 3 commit directories)`)
    same(await headFiles(a.page, folder), [], 'no HEAD was published by the cut')
    const state = await stateOf(a.page, a.projectId)
    same([state.phase, state.blockers], ['blocked', ['head-no-valid-head']], 'the card is in the one recoverable state')
    return { dirs, state }
  }

  // ---- R01: the resume is offered and completes through the interface; no save without the confirmation
  scenario('R01', 'TD-02', 'interrupted import (permission cut in the middle): the SAME package resumes it THROUGH THE INTERFACE; HEAD last, original commits, unseen until confirmed (no save before the confirmation)', async () => {
    const a = await prepared('P1-06e reanudar')
    await interrupted(a, 'r01b')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    ok((await a.pk.actions()).includes('import'), 'the import button is offered')
    await a.pk.importInto('r01b')
    await a.c.waitPhase('advanced-by-other', 'the resume imports through the interface')
    const dirs = await commitDirs(a.page, 'r01b')
    same(dirs.length, 3, 'the three original commits')
    ok((await headFiles(a.page, 'r01b')).length > 0, 'a HEAD exists')
    same((await a.c.actions()).includes('saveVersion'), false, 'no save before the explicit confirmation')
    noConsoleErrors(a)
    return `resumed from the interface: ${dirs.length} commit dirs, HEAD present, phase advanced-by-other, saveVersion not offered until confirmAdvance`
  })

  // ---- R02: a DIFFERENT package (another history of the same project) is refused, nothing is written, the folder stays recoverable
  scenario('R02', 'TD-02', 'resume with a DIFFERENT package: refused with a visible cause, nothing written, the folder is still recoverable, and the right package completes it afterwards', async () => {
    const a = await prepared('P1-06e otro paquete')
    await interrupted(a, 'r02b')
    const before = await folderState(E, a.page, 'r02b')
    await a.pk.pickPackage(a.otherPack.bytes, 'other.unifc.zip')
    await a.pk.importInto('r02b')
    ok((await a.c.phase()) !== 'advanced-by-other', 'a different package did not complete the import')
    same(await folderState(E, a.page, 'r02b'), before, 'nothing was written to the folder')
    same(await headFiles(a.page, 'r02b'), [], 'still no HEAD')
    ok((await a.pk.root.locator('[role=alert]').count()) > 0, 'a visible cause')
    ok(!(await a.pk.text()).includes(E.t('packages.import.done', { generations: '3' })), 'the section does not say the import was done')
    same((await stateOf(a.page, a.projectId)).blockers, ['head-no-valid-head'], 'still the recoverable state')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await a.pk.importInto('r02b')
    await a.c.waitPhase('advanced-by-other', 'the right package completes it')
    same((await commitDirs(a.page, 'r02b')).length, 3, 'the three original commits, none from the other history')
    noConsoleErrors(a)
    return 'different package refused (nothing written, folder unchanged byte for byte); the right one completed it'
  })

  // ---- R03: lost permission, cancelled dialog, busy, another folder: nothing is written
  scenario('R03', 'TD-02', 'resume with the permission lost, a cancelled dialog, a second click while busy and ANOTHER empty folder: nothing is written; with the permission back it completes', async () => {
    const a = await prepared('P1-06e permisos')
    await interrupted(a, 'r03b')
    const before = await folderState(E, a.page, 'r03b')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    // permission lost: the control layer answers `denied`
    await E.ctl(a.page, { permission: 'denied', request: 'denied' })
    await a.pk.importInto('r03b')
    ok((await a.c.phase()) !== 'advanced-by-other', 'lost permission is not an import')
    same(await folderState(E, a.page, 'r03b'), before, 'nothing was written with the permission lost')
    await E.ctl(a.page, { permission: 'granted', request: 'granted' })
    for (const id of ['reconnect', 'check']) if (await a.c.action(id).count()) { await a.c.action(id).click(); break }
    await settled(a.c)
    // cancelled dialog: the old state is not a choice
    await a.page.evaluate(() => { window.__realPicker = window.showDirectoryPicker; window.showDirectoryPicker = async () => { throw new DOMException('closed by the person', 'AbortError') } })
    await a.pk.action('import').click()
    await a.pk.waitIdle()
    ok((await a.c.phase()) !== 'advanced-by-other', 'a cancelled dialog is not an import')
    same(await folderState(E, a.page, 'r03b'), before, 'nothing was written after a cancelled dialog')
    await a.page.evaluate(() => { window.showDirectoryPicker = window.__realPicker })
    // another, empty folder: not the interrupted one; nothing may be completed there or here
    await E.emptyFolder(a.page, 'r03c')
    await a.pk.importInto('r03c')
    same(await headFiles(a.page, 'r03b'), [], 'the interrupted folder got no HEAD from a click aimed at another folder')
    same(await commitDirs(a.page, 'r03c'), [], 'the other folder got no commit')
    same(await folderState(E, a.page, 'r03b'), before, 'the interrupted folder is unchanged')
    // back to the interrupted folder: completes (a double click while busy must not duplicate anything)
    await E.pick(a.page, 'r03b')
    await a.page.evaluate(() => { const b = document.querySelector('[data-packages-action="import"]'); b.click(); b.click() })
    await a.pk.waitIdle()
    await settled(a.c)
    for (let i = 0; i < 20 && (await headFiles(a.page, 'r03b')).length === 0; i++) await a.page.waitForTimeout(500)
    same((await commitDirs(a.page, 'r03b')).length, 3, 'exactly the three original commits (no duplicates)')
    ok((await headFiles(a.page, 'r03b')).length > 0, 'a HEAD was published by the resume')
    same(await settled(a.c), 'advanced-by-other', 'the resumed folder is adopted only after an explicit confirmation')
    same((await stateOf(a.page, a.projectId)).head, 3, 'HEAD is generation 3')
    noConsoleErrors(a)
    return `permission lost / dialog cancelled / other folder / double click: no write until the right folder with permission; the resume then published HEAD (generation 3), phase advanced-by-other`
  })

  // ---- R04: a published HEAD, a corrupt HEAD and a partial recovery never resume
  scenario('R04', 'TD-02', 'a folder with a published HEAD, or a partial-recovery package: no resume (nothing written); partial recovery stays inspection only', async () => {
    const a = await prepared('P1-06e no reanudar')
    // a complete import: HEAD published → importing again is refused
    await E.emptyFolder(a.page, 'r04a')
    await E.pick(a.page, 'r04a')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'empty folder linked')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await a.pk.importInto('r04a')
    await a.c.waitPhase('advanced-by-other', 'imported')
    const done = await folderState(E, a.page, 'r04a')
    await a.pk.importInto('r04a')
    same(await folderState(E, a.page, 'r04a'), done, 'a folder with a published HEAD is not a destination: nothing written')
    // partial recovery: no import button, also while a folder is waiting to be resumed
    await a.pk.pickPackage(a.partial.bytes, 'partial.unifc.zip')
    same((await a.pk.actions()).includes('import'), false, 'a partial recovery is inspection only')
    noConsoleErrors(a)
    return 'published HEAD refused (nothing written); partial recovery has no import button'
  })

  // ---- R06: a corrupt HEAD slot in a cut import is not resumed
  scenario('R06', 'TD-02', 'a corrupt HEAD slot in a cut import is not resumed: the click writes nothing and the card does not present an import', async () => {
    const a = await prepared('P1-06e HEAD corrupto')
    await interrupted(a, 'r06b')
    await writeFileIn(a.page, 'r06b', 'unifc/HEAD.a.json', '{"this is":"not a HEAD"')
    for (const id of ['reconnect', 'check']) if (await a.c.action(id).count()) { await a.c.action(id).click(); break }
    await settled(a.c)
    const damagedState = await stateOf(a.page, a.projectId)
    const before = await folderState(E, a.page, 'r06b')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await a.pk.importInto('r06b')
    same(await folderState(E, a.page, 'r06b'), before, 'a corrupt HEAD slot: the click wrote nothing')
    same(damagedState.blockers, ['head-damaged-slot'], 'the card is NOT in the recoverable state (another blocker)')
    same(await lastMessage(a.pk), E.t('packages.fail.import.not-ready'), 'the section refused at its door with the not-ready message (the gate, not a lucky failure)')
    ok((await a.c.phase()) !== 'advanced-by-other', 'a corrupt HEAD is not completed as an import')
    noConsoleErrors(a)
    return `corrupt HEAD slot: card ${damagedState.phase} [${damagedState.blockers.join(',')}], head ${damagedState.head}; the click wrote nothing`
  })

  // ---- R07: a folder already linked and EMPTY (connected) plus a CANCELLED dialog: the click must not import
  scenario('R07', 'TD-02', 'empty folder already linked (connected) and the folder dialog of the click CANCELLED: no import starts, nothing is written, the card stays connected; with the dialog answering it imports', async () => {
    const a = await prepared('P1-06e diálogo cancelado')
    await E.emptyFolder(a.page, 'r07b')
    await E.pick(a.page, 'r07b')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'an empty folder is linked')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    const before = await folderState(E, a.page, 'r07b')
    await a.page.evaluate(() => { window.__realPicker = window.showDirectoryPicker; window.showDirectoryPicker = async () => { throw new DOMException('closed by the person', 'AbortError') } })
    await a.pk.action('import').click()
    await a.pk.waitIdle()
    await a.page.waitForTimeout(800)
    same(await folderState(E, a.page, 'r07b'), before, 'a cancelled dialog wrote nothing to the linked empty folder')
    same(await headFiles(a.page, 'r07b'), [], 'no HEAD')
    same(await commitDirs(a.page, 'r07b'), [], 'no commit')
    same((await stateOf(a.page, a.projectId)).phase, 'connected', 'the card is still connected')
    ok(!(await a.pk.text()).includes(E.t('packages.import.done', { generations: '3' })), 'the section does not say the import was done')
    await a.page.evaluate(() => { window.showDirectoryPicker = window.__realPicker })
    await a.pk.importInto('r07b')
    await a.c.waitPhase('advanced-by-other', 'with the dialog answering, the same click imports')
    same((await commitDirs(a.page, 'r07b')).length, 3, 'three commits')
    noConsoleErrors(a)
    return 'cancelled dialog with a connected empty folder: nothing written, still connected; then the normal import works'
  })

  // ---- R05: the tab is closed and reopened: the card is recoverable and a new import resumes (permission asked again where it applies)
  scenario('R05', 'TD-02', 'tab closed during the import: the new session offers the resume; it completes with the same package; the permission is the browser\'s, not skipped', async () => {
    const a = await prepared('P1-06e reinicio')
    await interrupted(a, 'r05b')
    const ifcFile = join(await mkdtemp(join(tmpdir(), 'unifc-p1-06e-')), 'project.ifc')
    await writeFile(ifcFile, a.ifcs[2])
    await a.page.close()
    const again = await a.context.newPage()
    await again.goto(E.env.url)
    await again.setInputFiles('input[type=file]', ifcFile)
    await again.getByRole('button', { name: message(E.env.lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await E.openSection(again, 'export.title')
    const c = E.card(again)
    await c.root.waitFor()
    const pk = E.packages(again)
    const phase = await settled(c)
    same(await headFiles(again, 'r05b'), [], 'the new session sees no published HEAD')
    ok(phase !== 'advanced-by-other', `the new session does not present a published version (${phase})`)
    await pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    await E.pick(again, 'r05b')
    await pk.action('import').click()
    await pk.waitIdle()
    await again.waitForTimeout(800)
    for (let i = 0; i < 20 && (await headFiles(again, 'r05b')).length === 0; i++) await again.waitForTimeout(500)
    same((await commitDirs(again, 'r05b')).length, 3, 'the three original commits')
    ok((await headFiles(again, 'r05b')).length > 0, 'a HEAD exists after the resume through the interface')
    same((await c.actions()).includes('saveVersion'), false, 'unseen: no save before the confirmation')
    return `new session first saw "${phase}"; resumed through the interface; HEAD present; no save before confirmation`
  })

  // ---- P01…P04: the size is checked BEFORE reading (TD-05). The page's `File.prototype.arrayBuffer` is instrumented: the reads of each file are counted.
  async function sized(name, files) {
    const a = await E.ready({ name })
    await E.openSection(a.page, 'export.title')
    await a.page.evaluate(() => {
      window.__reads = []
      const original = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = function () {
        window.__reads.push({ name: this.name, size: this.size })
        return original.call(this)
      }
    })
    const dir = await mkdtemp(join(tmpdir(), 'unifc-p1-06e-size-'))
    const out = []
    try {
      for (const [label, size] of files) {
        const path = join(dir, `${label}.unifc.zip`)
        const handle = await open(path, 'w')
        await handle.truncate(size)
        await handle.close()
        await a.pk.root.locator('[data-packages-input="package"]').setInputFiles(path)
        await a.pk.waitIdle()
        await a.page.waitForTimeout(300)
        const reads = await a.page.evaluate(name => window.__reads.filter(read => read.name === name).length, `${label}.unifc.zip`)
        const alert = await a.pk.root.locator('[role=alert]').count()
        const text = (await a.pk.root.locator('[role=alert]').first().innerText().catch(() => '')).replace(/\s+/g, ' ')
        out.push({ label, size, reads, alert, text, actions: await a.pk.actions() })
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
    noConsoleErrors(a)
    return out
  }

  scenario('P01', 'TD-05', 'a file one byte over the budget (and the 138,7 MiB of the P1-06d measurement) is refused WITHOUT being read: zero calls to arrayBuffer, a visible cause, no import offered', async () => {
    const results = await sized('P1-06e tamaño', [['over-by-one', BOUND + 1], ['p1-06d-40x3r', Math.round(138.7 * 1024 * 1024)], ['huge-300mib', 300 * 1024 * 1024]])
    for (const r of results) {
      same(r.reads, 0, `${r.label}: arrayBuffer was never called (${r.size} bytes)`)
      ok(r.alert > 0 && /too-large/.test(r.text), `${r.label}: a visible cause (${r.text})`)
      same(r.actions.includes('import'), false, `${r.label}: no import offered`)
    }
    return results.map(r => `${r.label} ${r.size} B: reads=${r.reads} «${r.text.slice(0, 60)}»`).join(' | ')
  })

  scenario('P02', 'TD-05', 'at the exact bound the file IS read (once) and the whole verification still decides (not a package → refused by the engine, not by the preflight); an empty file reaches the verification', async () => {
    const results = await sized('P1-06e límite', [['exact-bound', BOUND], ['empty', 0], ['tiny-garbage', 10]])
    const cause = { 'exact-bound': 'bad-end', empty: 'too-short', 'tiny-garbage': 'too-short' }
    for (const r of results) {
      same(r.reads, 1, `${r.label}: read once (${r.size} bytes)`)
      ok(r.text.includes(`container: ${cause[r.label]}`), `${r.label}: refused by the engine's own verification with «container: ${cause[r.label]}» (${r.text})`)
      same(r.actions.includes('import'), false, `${r.label}: no import offered`)
    }
    return results.map(r => `${r.label} ${r.size} B: reads=${r.reads} «${r.text.slice(0, 70)}»`).join(' | ')
  })

  scenario('P03', 'TD-05', 'a normal package is still inspected and imported after the preflight (regression of the happy path through the same input)', async () => {
    const a = await prepared('P1-06e camino feliz')
    await E.emptyFolder(a.page, 'p03b')
    await E.pick(a.page, 'p03b')
    await a.c.click('choose')
    await a.c.waitPhase('connected', 'empty folder linked')
    await a.pk.pickPackage(a.pack.bytes, a.pack.fileNameSuffix)
    ok((await a.pk.actions()).includes('import'), 'a normal package is inspected and the import is offered')
    await a.pk.importInto('p03b')
    await a.c.waitPhase('advanced-by-other', 'imported')
    same((await commitDirs(a.page, 'p03b')).length, 3, 'three commits')
    noConsoleErrors(a)
    return 'normal package: inspected, imported, three commits'
  })
}
