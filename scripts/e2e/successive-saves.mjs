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
import { CATALOG_TREE, toggleCatalogNode } from '../../src/newProject/catalog/hlsk.ts'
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
  window.__hooks = { failCreate: false, failWrite: false, failClose: false, closeDelayMs: 0, closeNever: false, closeCommitsThenFails: false, pickDelayMs: 0, pickFails: false, nextName: null, keepStat: false }
  window.__draws = 0
  const hooks = () => window.__hooks
  const make = name => {
    const handle = {
      kind: 'file',
      name,
      isSameEntry: async other => other?.__name === name,
      __name: name,
      getFile: async () => {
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
    if (item.type() === 'error' && !/Could not write IFC|Save dialog failed|Failed to load IFC|mergeBufferGeometries|Could not read the IFC/.test(item.text())) errors.push(item.text().slice(0, 300))
  })
  await page.goto(url)
  return { context, page, errors }
}

async function newProject(page, name = 'Successive saves') {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(name)
  await goToStep(page, 'summary', name)
  await page.getByTestId('journey-finish').click()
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

// ---- runner ---------------------------------------------------------------------------------------------------------------------------------------------
export { cases, check, apply, freshExpect, edits, launch, newProject, openSection, download, installFakes, bytesOf, logOf, pending, editorButton, sleep, sha, lang, url, out }

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('successive-saves.mjs')) {
  const names = Object.keys(cases).filter(name => !wanted || wanted.some(item => name === item || name.startsWith(`${item}-`)))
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
      result = { problems: [`threw: ${String(error.message ?? error).split('\n')[0]}`], errors: [], files: {} }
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
