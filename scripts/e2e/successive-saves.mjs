// P1-04f-1b — successive IFC saves without loss. Drives the REAL app (Playwright) through the cases S01-S40 of the plan
// `02-DOCS/wiki/sdd/p1-04/UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md` that need the interface, and checks the saved files with the app's own readers (the «oracle»):
// every piece of data the editor holds must be in the file it just wrote.
//
//   node scripts/e2e/successive-saves.mjs [--case S01,S02,...] [--url http://localhost:5173] [--lang en] [--out <folder>]
//
// Exit: 0 every selected case passed · 1 some case failed · 2 usage. Needs the dev server (`npm run dev`).
// The cases are written FIRST and run against the code without the correction: S01-S05 must fail there (the loss); they pass with the correction.

import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { toggleCatalogNode } from '../../src/newProject/catalog/hlsk.ts'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { readProjectValues } from '../../src/projectSetup/ifcNative.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { readViews } from '../../src/projectSetup/ifcViews.ts'
import { eventually, goToStep, message, startJourney } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const lang = option('--lang', 'en')
const out = option('--out', null)
const wanted = option('--case', null)?.split(',').map(item => item.trim().toUpperCase())

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const DEFAULT_UNITS = { length: 'mm', area: 'm2', volume: 'm3', angle: 'deg' }

// ---- the page: Chrome's pickers played in memory, with hooks to delay or break each stage of a write -----------------------------------------------------
// Every file lives in `window.__files` (name → bytes + lastModified). A write only changes it when close() succeeds, like the browser's swap file.
const installFakes = () => {
  window.__files = new Map()
  window.__log = []
  window.__hooks = { failCreate: false, failWrite: false, failClose: false, closeDelayMs: 0, closeNever: false, closeCommitsThenFails: false, pickDelayMs: 0, pickFails: false, nextName: null, keepStat: false, failGetFile: false, pickAbort: false, closeFailsOnce: false, failGetFileAfterCommit: false, writeDelayMs: 0 }
  window.__draws = 0
  const hooks = () => window.__hooks
  const make = name => {
    const handle = {
      kind: 'file',
      name,
      isSameEntry: async other => other?.__name === name,
      __name: name,
      getFile: async () => {
        if (window.__hooks.failGetFile) throw new DOMException('cannot read', 'NotReadableError')
        const entry = window.__files.get(name)
        return new File([entry ? new Uint8Array(entry.bytes) : new Uint8Array(0)], name, { lastModified: entry ? entry.lastModified : 0 })
      },
      createWritable: async () => {
        const h = hooks()
        window.__log.push(`createWritable ${name}`)
        if (h.failCreate) {
          h.failCreate = false
          throw new DOMException('cannot open', 'NotAllowedError')
        }
        const chunks = []
        return {
          write: async data => {
            if (hooks().writeDelayMs > 0) await new Promise(resolve => setTimeout(resolve, hooks().writeDelayMs))
            if (hooks().failWrite) {
              hooks().failWrite = false
              throw new DOMException('disk full', 'QuotaExceededError')
            }
            chunks.push(data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array(data))
          },
          abort: async () => window.__log.push(`abort ${name}`),
          close: async () => {
            const h2 = hooks()
            window.__log.push(`close-start ${name}`)
            const commit = () => {
              const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
              const bytes = new Uint8Array(size)
              let at = 0
              for (const chunk of chunks) {
                bytes.set(chunk, at)
                at += chunk.length
              }
              const previous = window.__files.get(name)
              window.__files.set(name, { bytes: Array.from(bytes), lastModified: h2.keepStat && previous ? previous.lastModified : Date.now() })
              window.__log.push(`committed ${name}`)
            }
            if (h2.closeNever) {
              window.__log.push(`close-hangs ${name}`)
              await new Promise(() => {})
            }
            if (h2.closeDelayMs > 0) await new Promise(resolve => setTimeout(resolve, h2.closeDelayMs))
            if (h2.failClose) {
              h2.failClose = false
              if (h2.closeCommitsThenFails) commit()
              throw new DOMException('close failed', 'InvalidStateError')
            }
            commit()
            if (h2.failGetFileAfterCommit) window.__hooks.failGetFile = true
            window.__log.push(`close-end ${name}`)
          },
        }
      },
    }
    return handle
  }
  window.__make = make
  window.__put = (name, bytes) => window.__files.set(name, { bytes: Array.from(bytes), lastModified: Date.now() })
  window.showSaveFilePicker = async options => {
    const h = hooks()
    window.__log.push('picker-open')
    if (h.pickDelayMs > 0) await new Promise(resolve => setTimeout(resolve, h.pickDelayMs))
    if (h.pickAbort) throw new DOMException('user closed the dialog', 'AbortError')
    if (h.pickFails) throw new DOMException('picker broke', 'UnknownError')
    const name = h.nextName ?? options?.suggestedName ?? 'saved.ifc'
    if (!window.__files.has(name)) window.__files.set(name, { bytes: [], lastModified: Date.now() })
    window.__log.push(`picker-resolved ${name}`)
    return make(name)
  }
  window.showOpenFilePicker = async () => [make(window.__hooks.openName ?? 'opened.ifc')]
}

// ---- helpers --------------------------------------------------------------------------------------------------------------------------------------------
const editorButton = page => page.getByRole('button', { name: message(lang, 'downloadIfc') })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const bytesOf = async (page, name) => {
  const data = await page.evaluate(file => window.__files.get(file)?.bytes ?? null, name)
  return data ? Uint8Array.from(data) : null
}
const logOf = page => page.evaluate(() => window.__log.slice())

async function launch(browser, { pickers }) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true })
  await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
  await context.addInitScript(pickers ? installFakes : () => (delete window.showSaveFilePicker, delete window.showOpenFilePicker))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error).slice(0, 300)))
  page.on('console', item => {
    if (item.type() === 'error' && !/Could not write IFC|Save dialog failed|Saved, but the saved file could not be reopened|Failed to load IFC|mergeBufferGeometries|Could not read the IFC/.test(item.text())) errors.push(item.text().slice(0, 300))
  })
  await page.goto(url)
  return { context, page, errors }
}

async function newProject(page, name = 'Successive saves', { leaveAnyway = false } = {}) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(name)
  await goToStep(page, 'summary', name)
  await page.getByTestId('journey-finish').click()
  // With a write still running the gate holds the new session; «leave anyway» is the way to open it now
  if (leaveAnyway) {
    await page.getByTestId('save-gate').waitFor({ timeout: 10000 })
    await page.getByTestId('save-gate-leave').click()
  }
  await editorButton(page).waitFor({ timeout: 30000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'the loading notice goes away', 30000)
}

// The dock shows the open section and the next one only: to open another, fold it to its icon strip and click the icon
async function openSection(page, key) {
  const title = message(lang, key)
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
}

// What the person can change, one group at a time; each helper tells the oracle what the file must hold afterwards
const edits = {
  async units(page, want) {
    await openSection(page, 'settings.title')
    if ((await page.getByTestId('unit-length').count()) === 0 || !(await page.getByTestId('unit-length').isVisible())) await page.getByTestId('settings-units-head').click()
    for (const [kind, id] of Object.entries(want)) await page.getByTestId(`unit-${kind}`).selectOption(id)
    return { units: { ...DEFAULT_UNITS, ...want } }
  },
  async catalog(page, group = '470') {
    await openSection(page, 'structure.title')
    await page.getByTestId('structure-tab-catalog').click()
    await page.getByTestId(`structure-catalog-tree-box-${group}`).click()
    return { toggled: group }
  },
  async views(page, chip = 2) {
    await openSection(page, 'settings.title')
    if (!(await page.getByTestId('settings-views-config-400').isVisible().catch(() => false))) await page.getByTestId('settings-views-head').click()
    await page.getByTestId('settings-views-config-400').click()
    await page.getByTestId('view-scale').locator('button').nth(chip).click()
    await page.getByTestId('view-apply').click()
    return { views: true }
  },
  async field(page, value) {
    await openSection(page, 'setup.panelTitle')
    await page.locator('#setup-projectNumber').fill(value)
    return { projectNumber: value }
  },
  async level(page, name) {
    await openSection(page, 'structure.title')
    await page.getByTestId('structure-add-level').click()
    await page.getByTestId('structure-level-name').fill(name)
    await page.getByTestId('structure-level-elevation').fill('9.5')
    await page.getByTestId('structure-level-confirm').click()
    return { level: name }
  },
}

// The expected state of the editor, built from what the test did (the oracle for the saved file)
const freshExpect = () => ({ units: { ...DEFAULT_UNITS }, catalog: [], views: false, projectNumber: undefined, levels: [] })
function apply(expected, change) {
  if (change.units) expected.units = { ...change.units }
  if (change.toggled) expected.catalog = toggleCatalogNode(expected.catalog, change.toggled)
  if (change.views) expected.views = true
  if (change.projectNumber !== undefined) expected.projectNumber = change.projectNumber
  if (change.level) expected.levels.push(change.level)
}

// The oracle: the app's own readers over the saved file must give back the editor's state
function check(bytes, expected, label) {
  const problems = []
  if (!bytes || bytes.length === 0) return [`${label}: the file is empty or missing`]
  const units = readUnits(bytes)
  for (const kind of Object.keys(DEFAULT_UNITS)) if (units[kind] !== expected.units[kind]) problems.push(`${label}: ${kind} unit is ${units[kind]}, the editor has ${expected.units[kind]}`)
  const selection = readCatalogSelection(bytes)
  const lacking = expected.catalog.filter(id => !selection.includes(id))
  if (lacking.length > 0) problems.push(`${label}: ${lacking.length} catalog lines of the editor are missing in the file (${lacking.slice(0, 3).join(', ')}…)`)
  const extra = selection.filter(id => !expected.catalog.includes(id))
  if (extra.length > 0) problems.push(`${label}: ${extra.length} catalog lines in the file are not in the editor`)
  if (Boolean(readViews(bytes).defaults['400']) !== expected.views) problems.push(`${label}: view settings ${expected.views ? 'are missing in' : 'appear in'} the file`)
  const values = readProjectValues(bytes, new Set(['projectNumber']))
  if ((values.projectNumber ?? '') !== (expected.projectNumber ?? '')) problems.push(`${label}: project number is ${JSON.stringify(values.projectNumber ?? '')}, the editor has ${JSON.stringify(expected.projectNumber ?? '')}`)
  const text = Buffer.from(bytes).toString('latin1')
  for (const level of expected.levels) if (!text.includes(level)) problems.push(`${label}: the level «${level}» is missing in the file`)
  return problems
}

async function download(page) {
  const [saved] = await Promise.all([page.waitForEvent('download'), editorButton(page).click()])
  const path = join(out ?? '.', `.dl-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`)
  await mkdir(out ?? '.', { recursive: true })
  await saved.saveAs(path)
  const bytes = Uint8Array.from(await readFile(path))
  await (await import('node:fs/promises')).rm(path)
  return bytes
}

const pending = page =>
  page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })

// ---- cases ----------------------------------------------------------------------------------------------------------------------------------------------
const cases = {}
const GROUPS = ['units', 'catalog', 'views']
const doEdit = (name, page) => (name === 'units' ? edits.units(page, { length: 'cm', area: 'ft2' }) : name === 'catalog' ? edits.catalog(page, '470') : edits.views(page, 2))

// S01 (red first): save the units, change ONLY the catalog, save again — the second file must still hold the units
cases.S01 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: false })
  await newProject(page)
  const expected = freshExpect()
  apply(expected, await edits.units(page, { length: 'cm' }))
  const first = await download(page)
  const problems = check(first, expected, 'save 1')
  apply(expected, await edits.catalog(page, '470'))
  const second = await download(page)
  problems.push(...check(second, expected, 'save 2'))
  await context.close()
  return { problems, errors, files: { 'S01-1.ifc': first, 'S01-2.ifc': second } }
}

// S02: two consecutive saves changing different groups — every ordered pair
for (const first of GROUPS)
  for (const second of GROUPS) {
    if (first === second) continue
    cases[`S02-${first}-${second}`] = async ({ browser }) => {
      const { context, page, errors } = await launch(browser, { pickers: false })
      await newProject(page)
      const expected = freshExpect()
      apply(expected, await doEdit(first, page))
      const one = await download(page)
      const problems = check(one, expected, 'save 1')
      apply(expected, await doEdit(second, page))
      const two = await download(page)
      problems.push(...check(two, expected, 'save 2'))
      await context.close()
      return { problems, errors, files: {} }
    }
  }

// S03: three or more consecutive saves, alternating groups and fields
cases.S03 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: false })
  await newProject(page)
  const expected = freshExpect()
  const problems = []
  const steps = [
    () => doEdit('units', page),
    () => doEdit('catalog', page),
    () => edits.field(page, 'P-77'),
    () => doEdit('views', page),
    () => edits.level(page, 'Dachterrasse'),
  ]
  let n = 0
  for (const step of steps) {
    apply(expected, await step())
    problems.push(...check(await download(page), expected, `save ${++n}`))
  }
  await context.close()
  return { problems, errors, files: {} }
}

// S05: save a group, change another, save; and change the SAME group twice (the last value wins)
cases.S05 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: false })
  await newProject(page)
  const expected = freshExpect()
  apply(expected, await edits.units(page, { length: 'cm' }))
  const problems = check(await download(page), expected, 'save 1')
  apply(expected, await edits.field(page, 'P-1'))
  problems.push(...check(await download(page), expected, 'save 2 (another group)'))
  apply(expected, await edits.units(page, { length: 'm', volume: 'l' }))
  problems.push(...check(await download(page), expected, 'save 3 (same group twice: last value wins)'))
  await context.close()
  return { problems, errors, files: {} }
}

// S08: successive downloads (no picker) — each file holds everything edited so far (covered by S01-S05; this one adds a structure edit between saves)
cases.S08 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: false })
  await newProject(page)
  const expected = freshExpect()
  apply(expected, await edits.catalog(page, '430'))
  const problems = check(await download(page), expected, 'download 1')
  apply(expected, await edits.level(page, 'Galerie'))
  problems.push(...check(await download(page), expected, 'download 2 (a level added)'))
  apply(expected, await edits.units(page, { area: 'ft2' }))
  problems.push(...check(await download(page), expected, 'download 3'))
  await context.close()
  return { problems, errors, files: {} }
}

// S10: a failed write followed by a retry: nothing is marked saved, the unsaved-work prompt stays, and the retry holds everything
cases.S10 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: true })
  await newProject(page)
  const expected = freshExpect()
  apply(expected, await edits.units(page, { length: 'cm' }))
  await editorButton(page).click()
  await eventually(async () => (await bytesOf(page, 'Successive saves.ifc')) !== null && (await bytesOf(page, 'Successive saves.ifc')).length > 0, 'first save written')
  const problems = check(await bytesOf(page, 'Successive saves.ifc'), expected, 'save 1')
  apply(expected, await edits.catalog(page, '470'))
  await page.evaluate(() => (window.__hooks.failWrite = true))
  await editorButton(page).click()
  await eventually(async () => (await page.locator('[role=alert]').count()) > 0, 'the failed write is shown')
  if (!(await pending(page))) problems.push('after a failed write the unsaved-work prompt is OFF (changes were marked saved)')
  await editorButton(page).click()
  await sleep(600)
  problems.push(...check(await bytesOf(page, 'Successive saves.ifc'), expected, 'retry'))
  if (await pending(page)) problems.push('after the retry succeeded the unsaved-work prompt is still on')
  await context.close()
  return { problems, errors, files: {} }
}

// ---- more cases: the fake pickers (a save writes into memory; every stage can be delayed or broken) ------------------------------------------------------------------

const NAME = 'Successive saves.ifc'
const hook = (page, patch) => page.evaluate(patch => Object.assign(window.__hooks, patch), patch)
const waitLog = (page, text, what = text) => eventually(async () => (await logOf(page)).some(line => line.includes(text)), what, 20000)
const count = async (page, text) => (await logOf(page)).filter(line => line.includes(text)).length

// A project in a browser with pickers, one change saved to the first file
async function withFirstSave(browser, change) {
  const env = await launch(browser, { pickers: true })
  await newProject(env.page)
  const expected = freshExpect()
  apply(expected, await change(env.page))
  await editorButton(env.page).click()
  await eventually(async () => ((await bytesOf(env.page, NAME))?.length ?? 0) > 0, 'the first file is written')
  return { ...env, expected }
}

// A copy of the editor's work through the «download a copy» action offered when a save is blocked
const downloadCopy = async page => {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save-download-copy').click()])
  const path = join(out ?? '.', `.dl-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`)
  await mkdir(out ?? '.', { recursive: true })
  await saved.saveAs(path)
  const bytes = Uint8Array.from(await readFile(path))
  await (await import('node:fs/promises')).rm(path)
  return bytes
}

const fileProblems = async (page, expected, label, name = NAME) => check(await bytesOf(page, name), expected, label)

// S06: save as with another name — every group the editor holds is in the new file, the reopened session shows them, and what is saved after it keeps them
cases.S06 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  apply(expected, await edits.catalog(page, '470'))
  await editorButton(page).click()
  await eventually(async () => (await bytesOf(page, NAME)).length > 0 && (await count(page, 'committed')) >= 2, 'the overwrite is committed')
  apply(expected, await edits.field(page, 'P-6'))
  await hook(page, { nextName: 'Renamed project.ifc' })
  await page.getByTestId('save-as').click()
  await eventually(async () => ((await bytesOf(page, 'Renamed project.ifc'))?.length ?? 0) > 0, 'the renamed file is written')
  const problems = await fileProblems(page, expected, 'save as (renamed)', 'Renamed project.ifc')
  // The app reopens the saved file: the title is the new name and the groups are on screen
  await eventually(async () => (await page.locator('header').first().innerText()).includes('Renamed project'), 'the renamed project is open')
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'loaded', 30000)
  await openSection(page, 'settings.title')
  if ((await page.getByTestId('unit-length').count()) === 0 || !(await page.getByTestId('unit-length').isVisible())) await page.getByTestId('settings-units-head').click()
  if ((await page.getByTestId('unit-length').inputValue()) !== 'cm') problems.push('the reopened project does not show the length unit cm')
  apply(expected, await edits.units(page, { length: 'cm', volume: 'l' }))
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 3, 'the next save is committed')
  problems.push(...(await fileProblems(page, expected, 'after save as, next save', 'Renamed project.ifc')))
  await context.close()
  return { problems, errors, files: {} }
}

// S07: a project opened from a file, saved with the dialog, then overwritten: the file on disk keeps every group
cases.S07 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: true })
  const { makeAll } = await import('./fixtures/make.mjs')
  const { mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-succ-')))
  await page.setInputFiles('input[type=file]', files.ifc5)
  await editorButton(page).waitFor({ timeout: 30000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'loaded', 60000)
  const expected = freshExpect()
  expected.catalog = []
  apply(expected, await edits.units(page, { length: 'cm' }))
  await editorButton(page).click()
  const name = (await logOf(page)).find(line => line.startsWith('picker-resolved'))?.slice('picker-resolved '.length) ?? ''
  await eventually(async () => ((await bytesOf(page, name))?.length ?? 0) > 0, 'first file written')
  apply(expected, await edits.catalog(page, '430'))
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'overwrite committed')
  const problems = (await fileProblems(page, expected, 'overwrite of a project opened from a file', name)).filter(item => !/project number/.test(item))
  await context.close()
  return { problems, errors, files: {} }
}

// S09: the file saved after several saves, opened again from the same dialog flow, shows what was saved
cases.S09 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm', area: 'ft2' }))
  apply(expected, await edits.catalog(page, '470'))
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'second save')
  const saved = await bytesOf(page, NAME)
  // Home, then open the file just saved (the plain file input: the same bytes the browser holds)
  await page.getByRole('button', { name: message(lang, 'backHome') }).click().catch(() => {})
  page.once('dialog', dialog => void dialog.accept())
  await sleep(400)
  const { mkdtemp, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = join(await mkdtemp(join(tmpdir(), 'unifc-succ-')), 'reopened.ifc')
  await writeFile(path, saved)
  await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home is showing', 10000)
  await page.setInputFiles('input[type=file]', path)
  await editorButton(page).waitFor({ timeout: 30000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'loaded', 30000)
  const problems = []
  await openSection(page, 'settings.title')
  if (!(await page.getByTestId('unit-length').isVisible().catch(() => false))) await page.getByTestId('settings-units-head').click()
  if ((await page.getByTestId('unit-length').inputValue()) !== 'cm' || (await page.getByTestId('unit-area').inputValue()) !== 'ft2') problems.push('the reopened file does not show the saved units')
  await openSection(page, 'structure.title')
  await page.getByTestId('structure-tab-catalog').click()
  if ((await page.getByTestId('structure-catalog-tree-box-470').getAttribute('aria-checked')) !== 'true') problems.push('the reopened file does not show the saved catalog group')
  if (await pending(page)) problems.push('a file just opened must not count as unsaved work')
  await context.close()
  return { problems, errors, files: {} }
}

// S12 / S20 / S21 / S23: a write delayed on purpose while the person keeps editing
cases.S20 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  // The snapshot of the second save: units cm and the catalog group 470
  apply(expected, await edits.catalog(page, '470'))
  const atSnapshot = structuredClone(expected)
  await hook(page, { closeDelayMs: 2500 })
  await editorButton(page).click()
  await waitLog(page, 'close-start', 'the second write started')
  // While the file is being written: another group, a field, a new level
  apply(expected, await edits.units(page, { length: 'cm', area: 'ft2' }))
  apply(expected, await edits.field(page, 'P-20'))
  apply(expected, await edits.level(page, 'Dachterrasse'))
  await eventually(async () => (await count(page, 'close-end')) >= 1 && (await page.getByTestId('save-status').count()) === 0, 'the write ended', 20000)
  await hook(page, { closeDelayMs: 0 })
  // The file holds the snapshot, not the later edits; the later edits are still pending
  problems.push(...(await fileProblems(page, { ...atSnapshot, levels: [] }, 'file written during the edits (the snapshot)')))
  if (!(await pending(page))) problems.push('edits made during the write are not pending afterwards (the unsaved-work prompt is off)')
  if ((await page.locator('#setup-projectNumber').inputValue().catch(() => 'P-20')) !== 'P-20') problems.push('the field typed during the write was overwritten')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 3, 'next save committed')
  problems.push(...(await fileProblems(page, expected, 'the save after the edits made during the write')))
  if (await pending(page)) problems.push('after the next save the prompt is still on')
  await context.close()
  return { problems, errors, files: {} }
}

// S24: one save in flight: a second click while the write is pending changes nothing
cases.S24 = async ({ browser }) => {
  const { context, page, errors } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  await edits.catalog(page, '470')
  await hook(page, { closeDelayMs: 1800 })
  const before = await count(page, 'createWritable')
  await editorButton(page).click()
  await waitLog(page, 'close-start')
  if (!(await editorButton(page).isDisabled())) problems.push('the save button must be disabled while a save is in flight')
  if ((await page.getByTestId('save-status').count()) !== 1) problems.push('no «saving» status is shown')
  await editorButton(page).click({ force: true, timeout: 500 }).catch(() => {})
  await page.getByTestId('save-as').click({ force: true, timeout: 500 }).catch(() => {})
  await eventually(async () => (await page.getByTestId('save-status').count()) === 0, 'the save ended', 20000)
  if ((await count(page, 'createWritable')) - before !== 1) problems.push(`clicks during the write started ${(await count(page, 'createWritable')) - before} writes instead of one`)
  await context.close()
  return { problems, errors, files: {} }
}

// S25: leaving while a write runs: the gate waits (or «leave anyway»), the write is never cancelled and its late result changes nothing
cases.S25 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  apply(expected, await edits.catalog(page, '470'))
  await hook(page, { closeDelayMs: 2200 })
  await editorButton(page).click()
  await waitLog(page, 'close-start')
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await page.getByTestId('save-gate').waitFor({ timeout: 5000 }).catch(() => problems.push('leaving during a write did not show the gate'))
  if ((await page.locator('input[type=file]').count()) !== 0) problems.push('the session changed while the write was running (the gate did not hold it)')
  // «Stay» keeps the editor; then leaving again and waiting lets the gate continue by itself when the write ends
  await page.getByTestId('save-gate-stay').click().catch(() => {})
  if ((await page.getByTestId('save-gate').count()) !== 0) problems.push('«stay» did not close the gate')
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: message(lang, 'backHome') }).click().catch(() => {})
  await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home shows after the write ended', 20000)
  problems.push(...(await fileProblems(page, expected, 'the write of the session that was left')))
  if ((await count(page, 'close-end')) < 2) problems.push('the write of the left session did not finish')
  await context.close()
  return { problems, errors, files: {} }
}

// S25b: «leave anyway» goes home at once and the write still finishes
cases.S25b = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  apply(expected, await edits.catalog(page, '470'))
  await hook(page, { closeDelayMs: 2200 })
  await editorButton(page).click()
  await waitLog(page, 'close-start')
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await page.getByTestId('save-gate-leave').click()
  await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home shows at once', 3000)
  await eventually(async () => (await count(page, 'close-end')) >= 2, 'the write ended after the session was left', 20000)
  problems.push(...(await fileProblems(page, expected, 'the write was not cancelled by leaving')))
  await context.close()
  return { problems, errors, files: {} }
}

// S26 / S34: a write that fails (before close) with edits made meanwhile; and createWritable refused: nothing is marked saved and the retry holds everything
cases.S34 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  apply(expected, await edits.catalog(page, '470'))
  await hook(page, { failCreate: true })
  await editorButton(page).click()
  await eventually(async () => (await page.locator('[role=alert]').count()) > 0, 'the failure is shown')
  if (!(await pending(page))) problems.push('createWritable refused: the unsaved-work prompt is off')
  if ((await page.locator('[role=alert]').first().innerText()).toLowerCase().includes('intact') || /unchanged|unmodified/i.test(await page.locator('[role=alert]').first().innerText())) problems.push('the message claims the previous file is intact')
  apply(expected, await edits.field(page, 'P-34'))
  await hook(page, { failWrite: true })
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'abort')) >= 1, 'the writer was aborted after write() failed')
  if (!(await pending(page))) problems.push('write() refused: the unsaved-work prompt is off')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'the retry committed')
  problems.push(...(await fileProblems(page, expected, 'retry after both failures')))
  if (await pending(page)) problems.push('after the retry the prompt is still on')
  await context.close()
  return { problems, errors, files: {} }
}

// S35: close() fails (the content may or may not be published): not saved, not blocked silently, a reopen is the way out
for (const [variant, commitsThenFails] of [['not-published', false], ['published', true]]) {
  cases[`S35-${variant}`] = async ({ browser }) => {
    const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
    const problems = []
    apply(expected, await edits.catalog(page, '470'))
    await hook(page, { failClose: true, closeCommitsThenFails: commitsThenFails, keepStat: true })
    await editorButton(page).click()
    await page.getByTestId('save-notice').waitFor({ timeout: 10000 })
    if ((await page.getByTestId('save-notice').getAttribute('data-notice')) !== 'unconfirmed') problems.push('a failed close() must say the result could not be confirmed')
    if (!(await pending(page))) problems.push('a close() that failed marked the changes as saved')
    // The next save is blocked (the destination is uncertain even though size and date may match) and does not write
    const writes = await count(page, 'createWritable')
    await editorButton(page).click()
    await page.getByTestId('save-notice').waitFor({ timeout: 10000 })
    if ((await page.getByTestId('save-notice').getAttribute('data-notice')) !== 'blockedUncertain') problems.push(`the save after an unknown result was not blocked (notice ${await page.getByTestId('save-notice').getAttribute('data-notice')})`)
    if ((await count(page, 'createWritable')) !== writes) problems.push('a blocked save opened a writer')
    // Download a copy keeps the editor's work; reopening is the way back to a valid base
    const copy = await downloadCopy(page)
    problems.push(...check(copy, expected, 'copy downloaded from the blocked state'))
    page.once('dialog', dialog => void dialog.accept())
    await page.getByTestId('save-reopen').click()
    await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'reopened', 30000)
    await editorButton(page).waitFor()
    await context.close()
    return { problems, errors, files: {} }
  }
}

// S36: the write completed and a LATER step failed (reading the saved file back): it is a write that happened
cases.S36 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  apply(expected, await edits.catalog(page, '470'))
  // After the write is committed, reading the saved file fails (the renewal of the base and the reopen of «Save as»)
  await hook(page, { nextName: 'Elsewhere.ifc', failGetFileAfterCommit: true })
  await page.getByTestId('save-as').click()
  await page.getByTestId('save-notice').waitFor({ timeout: 10000 })
  if ((await page.getByTestId('save-notice').getAttribute('data-notice')) !== 'savedNotReopened') problems.push('an error after a completed write must say «saved, but not reopened»')
  if ((await page.getByText(message(lang, 'downloadError'), { exact: true }).count()) !== 0) problems.push('a completed write was reported as «could not be saved»')
  problems.push(...(await fileProblems(page, expected, 'the completed write', 'Elsewhere.ifc')))
  if (await pending(page)) problems.push('the write was completed and confirmed but the prompt is still on')
  await context.close()
  return { problems, errors, files: {} }
}

// S26: a write() that fails while the person keeps editing: nothing is cleared or adopted, the edits made during the failure stay, and the retry holds everything
cases.S26 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm' }))
  const problems = []
  apply(expected, await edits.catalog(page, '470'))
  await hook(page, { writeDelayMs: 2200, failWrite: true })
  await editorButton(page).click()
  await waitLog(page, 'createWritable')
  apply(expected, await edits.field(page, 'P-26'))
  apply(expected, await edits.level(page, 'Galerie'))
  await eventually(async () => (await page.locator('[role=alert]').count()) > 0, 'the failure is shown', 15000)
  await hook(page, { writeDelayMs: 0 })
  if (!(await pending(page))) problems.push('after a failed write the unsaved-work prompt is off')
  if ((await page.locator('#setup-projectNumber').inputValue().catch(() => 'P-26')) !== 'P-26') problems.push('the field typed during the failed write was overwritten')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'the retry committed', 15000)
  problems.push(...(await fileProblems(page, expected, 'retry after a failure with edits made during it')))
  if (await pending(page)) problems.push('after the retry the prompt is still on')
  await context.close()
  return { problems, errors, files: {} }
}

// S23: a field typed while a first save is being written, and the file name chosen in the dialog becomes the project name without giving the panel back its old values
cases.S23 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: true })
  const problems = []
  await newProject(page, 'Successive saves')
  const expected = freshExpect()
  apply(expected, await edits.units(page, { length: 'cm' }))
  await hook(page, { nextName: 'Chosen name.ifc', closeDelayMs: 2200 })
  await editorButton(page).click()
  await waitLog(page, 'close-start')
  apply(expected, await edits.field(page, 'P-23'))
  await eventually(async () => (await count(page, 'close-end')) >= 1, 'the write ended', 15000)
  await sleep(300)
  if ((await page.locator('#setup-projectNumber').inputValue().catch(() => '')) !== 'P-23') problems.push('the field typed during the write was given back its old value')
  if (!(await page.locator('header').first().innerText()).includes('Chosen name')) problems.push('the file name chosen in the dialog did not become the project name')
  if (!(await pending(page))) problems.push('the field typed during the write is not pending')
  await context.close()
  return { problems, errors, files: {} }
}

// S28/S30/S31: after the origin is replaced by what was written, what is on screen does not change and the 3D view is not reloaded
cases.S28 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.units(p, { length: 'cm', area: 'ft2' }))
  const problems = []
  apply(expected, await edits.catalog(page, '470'))
  await openSection(page, 'structure.title')
  await page.getByTestId('structure-tab-catalog').click()
  const boxes = () => page.locator('[data-testid^="structure-catalog-tree-box-"]').evaluateAll(nodes => nodes.map(node => `${node.getAttribute('data-testid')}=${node.getAttribute('aria-checked')}`).join('|'))
  const before = await boxes()
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas')
    if (canvas) canvas.__mark = 'same-canvas'
  })
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'second save')
  await sleep(500)
  if ((await boxes()) !== before) problems.push('the catalog tree changed on screen after a save')
  if ((await page.locator('.progress-overlay').count()) !== 0) problems.push('a loading notice appeared after a save (the model was reloaded?)')
  if ((await page.evaluate(() => document.querySelector('canvas')?.__mark ?? null)) !== 'same-canvas') problems.push('the 3D canvas was replaced by a save')
  await openSection(page, 'settings.title')
  if (!(await page.getByTestId('unit-length').isVisible().catch(() => false))) await page.getByTestId('settings-units-head').click()
  if ((await page.getByTestId('unit-length').inputValue()) !== 'cm' || (await page.getByTestId('unit-area').inputValue()) !== 'ft2') problems.push('the units shown changed after a save')
  // A new edit after the rebase is still seen as an edit and is saved
  apply(expected, await edits.field(page, 'P-28'))
  if (!(await pending(page))) problems.push('an edit after a save is not pending')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 3, 'third save')
  problems.push(...(await fileProblems(page, expected, 'edit after the origin was replaced')))
  await context.close()
  return { problems, errors, files: {} }
}

// S30: Structure after the origin is replaced: the same nodes, in the same state, and the level added before the save is still there
cases.S30 = async ({ browser }) => {
  const { context, page, errors, expected } = await withFirstSave(browser, p => edits.level(p, 'Galerie'))
  const problems = []
  await openSection(page, 'structure.title')
  const nodes = () => page.locator('[data-testid^="structure-node-"]').evaluateAll(list => list.map(node => `${node.getAttribute('data-testid')}:${node.getAttribute('aria-expanded') ?? ''}:${(node.textContent ?? '').trim().slice(0, 40)}`))
  const before = await nodes()
  if (before.length === 0) problems.push('no structure nodes were found to compare')
  apply(expected, await edits.units(page, { length: 'cm' }))
  await openSection(page, 'structure.title')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'second save')
  await sleep(500)
  const after = await nodes()
  if (JSON.stringify(after) !== JSON.stringify(before)) problems.push(`the structure changed after a save: before ${before.length} nodes, after ${after.length}`)
  if (!(await page.locator('body').innerText()).includes('Galerie')) problems.push('the level added before the save is not on screen after it')
  problems.push(...(await fileProblems(page, expected, 'after a structure edit and a save')))
  await context.close()
  return { problems, errors, files: {} }
}

// S33 (E2E): the session that was left is still writing the file; the next session tries to save onto the SAME file: it waits, is blocked, nothing is overwritten,
// its editable work stays, a copy can be downloaded, and after reopening the file its save keeps BOTH sessions' changes
cases.S33 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: true })
  const problems = []
  // Session A: a new project, units cm, saved with a close() that takes a while
  await newProject(page, 'Successive saves')
  const expectedA = freshExpect()
  apply(expectedA, await edits.units(page, { length: 'cm' }))
  // Long enough for session B to be created and to try to save while A's close() is still pending
  await hook(page, { closeDelayMs: 14000 })
  await editorButton(page).click()
  await waitLog(page, 'close-start')
  await hook(page, { closeDelayMs: 0 })
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await page.getByTestId('save-gate-leave').click()
  await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home shows', 5000)
  // Session B: another project, edited, saved onto the SAME file (the dialog picks it) while A's close() is still pending
  await hook(page, { nextName: NAME })
  await newProject(page, 'Another project', { leaveAnyway: true })
  const expectedB = freshExpect()
  apply(expectedB, await edits.units(page, { area: 'ft2' }))
  await editorButton(page).click()
  await page.getByTestId('save-status').waitFor({ timeout: 5000 })
  if ((await count(page, 'close-end')) >= 1) problems.push('the scenario did not hold: A had already finished when B saved')
  await eventually(async () => (await page.getByTestId('save-status').innerText()) === message(lang, 'save.waitingOther'), 'B shows that it waits for the other write', 4000).catch(() => problems.push('B did not show «waiting for another save to this file»'))
  await eventually(async () => (await count(page, 'close-end')) >= 1, 'A finished', 30000)
  await page.getByTestId('save-notice').waitFor({ timeout: 15000 })
  const notice = await page.getByTestId('save-notice').getAttribute('data-notice')
  if (notice !== 'blockedKnown') problems.push(`B should have been blocked (blockedKnown), the screen says ${notice}`)
  // Nothing of B was written: the file is A's
  const first = await bytesOf(page, NAME)
  problems.push(...check(first, expectedA, 'file after B was blocked (must be A\'s)'))
  if (readUnits(first).area !== 'm2') problems.push('B\'s units reached the file: B overwrote A')
  if ((await count(page, 'createWritable')) !== 1) problems.push(`more than one writer was opened (${await count(page, 'createWritable')}): B wrote`)
  // B's work is still there
  if (!(await pending(page))) problems.push('B\'s unsaved work is no longer pending after being blocked')
  const copy = await downloadCopy(page)
  problems.push(...check(copy, expectedB, 'copy downloaded by B'))
  // B reopens the file (a valid base), repeats its change and saves: both sessions' changes are in the file
  page.once('dialog', dialog => void dialog.accept())
  await page.getByTestId('save-reopen').click({ timeout: 5000 }).catch(() => problems.push('no «reopen» action was offered'))
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'reopened', 30000).catch(() => {})
  await editorButton(page).waitFor({ timeout: 30000 })
  const both = { ...expectedA, units: { ...expectedA.units, area: 'ft2' } }
  await edits.units(page, { area: 'ft2' })
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'the reopened session saved', 20000).catch(async () => problems.push(`the reopened session did not save: notice=${await page.getByTestId('save-notice').getAttribute('data-notice').catch(() => 'none')} log=${JSON.stringify((await logOf(page)).slice(-8))}`))
  problems.push(...check(await bytesOf(page, NAME), both, 'after B reopened and saved: A and B changes'))
  await context.close()
  return { problems, errors, files: {} }
}

// S38: a selector that stays open: a second click is ignored; changing session invalidates the pending save; a late selector (accepting, cancelling or FAILING) writes
// nothing, downloads nothing and touches nothing of the new session
for (const outcome of ['accept', 'abort', 'fail']) {
  cases[`S38-${outcome}`] = async ({ browser }) => {
    const { context, page, errors } = await launch(browser, { pickers: true })
    const problems = []
    const downloads = []
    page.on('download', item => downloads.push(item.suggestedFilename()))
    await newProject(page, 'Successive saves')
    await edits.units(page, { length: 'cm' })
    await hook(page, { pickDelayMs: 1800, ...(outcome === 'abort' ? { pickAbort: true } : outcome === 'fail' ? { pickFails: true } : {}) })
    await editorButton(page).click()
    await waitLog(page, 'picker-open')
    if (!(await editorButton(page).isDisabled())) problems.push('the save button must be disabled while the selector is open')
    await editorButton(page).click({ force: true, timeout: 400 }).catch(() => {})
    if ((await count(page, 'picker-open')) !== 1) problems.push('a second click opened a second selector')
    // Change of session while the selector is open: back home, a different project
    page.once('dialog', dialog => void dialog.accept())
    await page.getByRole('button', { name: message(lang, 'backHome') }).click()
    await page.getByTestId('save-gate').waitFor({ timeout: 1500 }).then(() => problems.push('the gate must not hold the session while only a selector is open (nothing is being written)')).catch(() => {})
    await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home shows', 5000)
    await newProject(page, 'Second session')
    await edits.catalog(page, '470')
    const writtenBefore = await page.evaluate(() => window.__files.size)
    await sleep(2600)
    // The late selector wrote nothing, downloaded nothing and left the new session alone
    if ((await count(page, 'createWritable')) !== 0) problems.push('a selector of an abandoned session started a write')
    if ((await page.evaluate(() => window.__files.size)) !== writtenBefore && outcome !== 'accept') problems.push('files changed')
    if (downloads.length > 0) problems.push(`an abandoned session downloaded ${downloads.join(', ')}`)
    if (!(await pending(page))) problems.push('the new session lost its pending state')
    if ((await page.getByTestId('save-notice').count()) + (await page.locator('[role=alert]').count()) > 0) problems.push('the new session shows a message of the old save')
    await context.close()
    return { problems, errors, files: {} }
  }
}

// S38 (current session): accepting writes, cancelling frees the save, failing falls back to a download as before
cases['S38-current'] = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: true })
  const problems = []
  const downloads = []
  page.on('download', item => downloads.push(item.suggestedFilename()))
  await newProject(page, 'Successive saves')
  await edits.units(page, { length: 'cm' })
  await hook(page, { pickAbort: true, pickDelayMs: 200 })
  await editorButton(page).click()
  await eventually(async () => !(await editorButton(page).isDisabled()), 'cancelling the dialog frees the save', 5000)
  if ((await count(page, 'createWritable')) !== 0) problems.push('cancelling the dialog wrote something')
  await hook(page, { pickAbort: false, pickFails: true })
  await editorButton(page).click()
  await eventually(async () => downloads.length > 0, 'a failing dialog falls back to a download in the current session', 8000)
  await hook(page, { pickFails: false, pickDelayMs: 0 })
  // The download saved what there was; a new edit is something to save with the dialog
  await edits.catalog(page, '470')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 1, 'accepting writes', 8000)
  await context.close()
  return { problems, errors, files: {} }
}

// S12: the unsaved-work prompt through a whole sequence matches what the editor holds
cases.S12 = async ({ browser }) => {
  const { context, page, errors } = await launch(browser, { pickers: true })
  const problems = []
  await newProject(page, 'Successive saves')
  const want = async (expected, label) => {
    if ((await pending(page)) !== expected) problems.push(`${label}: the unsaved-work prompt is ${!expected}, expected ${expected}`)
  }
  await want(true, 'a new project is unsaved work')
  await edits.units(page, { length: 'cm' })
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 1, 'first save')
  await sleep(300)
  await want(false, 'after the first save')
  await edits.catalog(page, '470')
  await want(true, 'after an edit')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 2, 'second save')
  await sleep(300)
  await want(false, 'after the second save')
  await edits.level(page, 'Galerie')
  await want(true, 'after a level was added')
  await editorButton(page).click()
  await eventually(async () => (await count(page, 'committed')) >= 3, 'third save')
  await sleep(300)
  await want(false, 'after saving the level')
  await context.close()
  return { problems, errors, files: {} }
}

// ---- runner ---------------------------------------------------------------------------------------------------------------------------------------------
export { cases, check, apply, freshExpect, edits, launch, newProject, openSection, download, installFakes, bytesOf, logOf, pending, editorButton, sleep, sha, lang, url, out }

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('successive-saves.mjs')) {
  const names = Object.keys(cases).filter(name => !wanted || wanted.some(item => name.toUpperCase() === item || name.toUpperCase().startsWith(`${item}-`)))
  if (names.length === 0) {
    console.error(`successive-saves: no case matches ${wanted?.join(',')}`)
    process.exit(2)
  }
  const browser = await chromium.launch()
  let failed = 0
  const report = []
  for (const name of names) {
    let result
    try {
      result = await cases[name]({ browser })
    } catch (error) {
      result = { problems: [`threw: ${String(error.message ?? error).split('\n').slice(0, args.includes('--verbose') ? 14 : 1).join(' | ')}`], errors: [], files: {} }
    }
    const problems = [...result.problems, ...result.errors.map(item => `console error: ${item}`)]
    console.log(`${problems.length === 0 ? 'PASS' : 'FAIL'}  ${name}`)
    for (const item of problems) console.log(`      - ${item}`)
    if (problems.length > 0) failed++
    report.push({ case: name, pass: problems.length === 0, problems, files: Object.fromEntries(Object.entries(result.files ?? {}).map(([file, bytes]) => [file, { size: bytes.length, sha256: sha(bytes) }])) })
  }
  await browser.close()
  if (out) {
    await mkdir(out, { recursive: true })
    await writeFile(join(out, 'successive-saves.json'), `${JSON.stringify({ url, lang, report }, null, 2)}\n`)
  }
  console.log(`successive-saves: ${names.length - failed}/${names.length} passed`)
  process.exit(failed > 0 ? 1 : 0)
}
