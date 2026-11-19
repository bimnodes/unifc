// P1-04f-1b — browser checks with a REAL background plan (the vector PDF fixture of `pdf-snap`), over the successive saves:
//   S29  a save rebases the editor on what it wrote: the plan is NOT asked for again, NOT drawn again, and the scale and the measurement in progress are kept
//   S11  the placement saved survives a later save that does not touch it, and survives adding a level between saves
//   S22  the placement of a plan changed WHILE a write is running stays pending (no boolean clears it) and the next save holds both changes
// It reuses the way `pdf-snap.mjs` drives the scale tool (that file and its evidence are NOT modified). Needs the dev server (`npm run dev`).
//
//   node scripts/e2e/successive-saves-plans.mjs [--url http://localhost:5173] [--out <folder>] [--case S29,S11,S22]

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { readPlanRefs } from '../../src/projectSetup/ifcPlans.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { makeAll } from './fixtures/make.mjs'
import { eventually, goToStep, message, openApp, startJourney } from './lib.mjs'
import { NAME } from './phase1.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const out = option('--out', null)
const wanted = option('--case', null)?.split(',').map(item => item.trim().toUpperCase())
const lang = 'en'
const report = []
const fail = text => {
  throw new Error(text)
}
const near = (a, b, tolerance, what) => {
  if (Math.abs(a - b) > tolerance) fail(`${what}: ${a} is not within ${tolerance} of ${b}`)
}
const note = text => {
  report.push(text)
  console.log(`  ${text}`)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const editorButton = page => page.getByRole('button', { name: message(lang, 'downloadIfc') })

// ---- the page: both pickers played in memory (files are Blobs), a delay hook for close(), and counters of what the plan drawing does -----------------------------------------
const installFakes = () => {
  window.__files = new Map()
  window.__log = []
  window.__hooks = { closeDelayMs: 0 }
  const make = name => ({
    kind: 'file',
    name,
    __name: name,
    isSameEntry: async other => other?.__name === name,
    getFile: async () => {
      const entry = window.__files.get(name)
      return new File(entry ? [entry.blob] : [], name, { lastModified: entry ? entry.lastModified : 0 })
    },
    createWritable: async () => {
      const chunks = []
      window.__log.push('create')
      return {
        write: async data => void chunks.push(data),
        abort: async () => window.__log.push('abort'),
        close: async () => {
          window.__log.push('close-start')
          if (window.__hooks.closeDelayMs > 0) await new Promise(resolve => setTimeout(resolve, window.__hooks.closeDelayMs))
          window.__files.set(name, { blob: new Blob(chunks), lastModified: Date.now() })
          window.__log.push('committed')
        },
      }
    },
  })
  window.showSaveFilePicker = async options => {
    const name = options?.suggestedName ?? 'saved.ifc'
    if (!window.__files.has(name)) window.__files.set(name, { blob: new Blob([]), lastModified: Date.now() })
    return make(name)
  }
  window.showOpenFilePicker = async () => [make('opened.ifc')]
  // What drawing a plan costs: it reads the PDF file (arrayBuffer / FileReader) and it toggles data-plans on the viewer
  window.__pdfReads = 0
  const arrayBuffer = Blob.prototype.arrayBuffer
  Blob.prototype.arrayBuffer = function (...rest) {
    if (/\.pdf$/i.test(this.name ?? '')) window.__pdfReads++
    return arrayBuffer.apply(this, rest)
  }
  const readAs = FileReader.prototype.readAsArrayBuffer
  FileReader.prototype.readAsArrayBuffer = function (blob) {
    if (/\.pdf$/i.test(blob?.name ?? '')) window.__pdfReads++
    return readAs.call(this, blob)
  }
  window.__plansChanges = []
  new MutationObserver(records => {
    for (const record of records) window.__plansChanges.push(record.target.getAttribute('data-plans'))
  }).observe(document, { attributes: true, attributeFilter: ['data-plans'], subtree: true })
}

const bytesOf = async (page, name) => {
  const data = await page.evaluate(async file => {
    const entry = window.__files.get(file)
    return entry ? Array.from(new Uint8Array(await entry.blob.arrayBuffer())) : null
  }, name)
  return data ? Uint8Array.from(data) : null
}
const commits = page => page.evaluate(() => window.__log.filter(line => line === 'committed').length)
const waitCommit = (page, count, timeout = 30000) => page.waitForFunction(count => window.__log.filter(line => line === 'committed').length >= count, count, { timeout })
const counters = page => page.evaluate(() => ({ pdfReads: window.__pdfReads, plansChanges: window.__plansChanges.length, plans: document.querySelector('[data-testid="viewer-container"]')?.getAttribute('data-plans') }))

// ---- the plan, as pdf-snap drives it ------------------------------------------------------------------------------------------------------------------------------------
const FIND_RUNS = (data, width, height) => {
  const dark = (x, y) => {
    const i = (y * width + x) * 4
    return data[i + 3] > 0 && data[i] < 200 && data[i] + data[i + 1] + data[i + 2] < 3 * 200
  }
  let horizontal = { length: 0 }
  for (let y = 0; y < height; y++) {
    let start = -1
    for (let x = 0; x <= width; x++) {
      if (x < width && dark(x, y)) start = start < 0 ? x : start
      else if (start >= 0) {
        if (x - start > horizontal.length) horizontal = { length: x - start, y, x0: start, x1: x - 1 }
        start = -1
      }
    }
  }
  let vertical = { length: 0 }
  for (let x = 0; x < width; x++) {
    let start = -1
    for (let y = 0; y <= height; y++) {
      if (y < height && dark(x, y)) start = start < 0 ? y : start
      else if (start >= 0) {
        if (y - start > vertical.length) vertical = { length: y - start, x, y0: start, y1: y - 1 }
        start = -1
      }
    }
  }
  return { horizontal, vertical }
}
const longestRuns = (page, png) =>
  page.evaluate(
    async ({ base64, source }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
      return new Function(`return ${source}`)()(data, width, height)
    },
    { base64: png.toString('base64'), source: FIND_RUNS.toString() }
  )

async function toEditorWithPlan(page, file) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  await page.locator('[data-step="files"]').waitFor()
  await goToStep(page, 'levels')
  await page.getByTestId('journey-level-file-input').last().setInputFiles(file)
  await page.getByTestId('journey-plan').waitFor()
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  await editorButton(page).waitFor({ timeout: 60000 })
}
async function openFloorPlan(page) {
  const views = page.locator('[data-testid^="plans-view-400|"]:not([data-testid$="|3d"])')
  if (!(await views.first().isVisible().catch(() => false))) await page.getByText(message(lang, 'plans.title'), { exact: true }).first().click()
  if (!(await views.first().isVisible().catch(() => false))) await page.getByTestId('plans-set-400').locator('button').first().click()
  await views.first().waitFor()
  await views.first().click()
  await eventually(async () => (await page.getByTestId('viewer-container').getAttribute('data-plans')) === '1', 'the plan is drawn', 15000)
}

async function session(browser) {
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-saveplans-')))
  const { page, errors, context } = await openApp(browser, { url, lang }, { acceptDownloads: true })
  await context.addInitScript(installFakes)
  await page.reload()
  await toEditorWithPlan(page, files.vectorPdf)
  await openFloorPlan(page)
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(800)
  const viewer = page.getByTestId('viewer-container')
  // The dock changes the viewer's width when a panel opens: the box is read again every time
  let box = await viewer.boundingBox()
  const refreshBox = async () => (box = await viewer.boundingBox())
  const locate = async () => (await refreshBox(), longestRuns(page, await page.screenshot({ clip: box })))
  const at = point => [box.x + point.x, box.y + point.y]
  const marker = page.getByTestId('snap-marker')
  const hover = async (point, dx = 0, dy = 0) => {
    await page.mouse.move(...at({ x: point.x + dx, y: point.y + dy }), { steps: 3 })
    await page.waitForTimeout(150)
  }
  // Starts the scale tool on the plan (select it by clicking next to its horizontal line), then picks the two exact ends of the horizontal line: the real distance is typed
  const startTool = async () => {
    await page.getByTestId('zoom-all').click()
    await page.waitForTimeout(800)
    const { horizontal } = await locate()
    await page.mouse.click(...at({ x: (horizontal.x0 + horizontal.x1) / 2, y: horizontal.y - 20 }))
    await page.getByTestId('pdf-scale-start').click()
    await page.getByTestId('pdf-step').waitFor()
    return horizontal
  }
  const pickEnd = async (end, dx, dy) => {
    await hover(end, dx, dy)
    await marker.waitFor({ timeout: 3000 })
    await page.mouse.click(...at({ x: end.x + dx, y: end.y + dy }))
  }
  const typeDistance = async value => {
    await page.getByTestId('distance-dialog').waitFor()
    await page.getByTestId('distance-dialog').locator('input').first().fill(String(value))
    await page.getByTestId('distance-dialog').getByRole('button').filter({ hasNotText: /cancel/i }).last().click()
    await page.getByTestId('distance-dialog').waitFor({ state: 'detached' })
  }
  const scaleTool = async value => {
    const horizontal = await startTool()
    await pickEnd({ x: horizontal.x0, y: horizontal.y }, 8, -6)
    await pickEnd({ x: horizontal.x1, y: horizontal.y }, -7, 5)
    await typeDistance(value)
  }
  const setUnits = async length => {
    const title = message(lang, 'settings.title')
    if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
    await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
    await page.locator('.ps-body:not([hidden])').first().waitFor()
    if ((await page.getByTestId('unit-length').count()) === 0 || !(await page.getByTestId('unit-length').isVisible())) await page.getByTestId('settings-units-head').click()
    await page.getByTestId('unit-length').selectOption(length)
  }
  const refs = async name => readPlanRefs(await bytesOf(page, name))
  return { page, errors, context, locate, hover, startTool, pickEnd, typeDistance, scaleTool, setUnits, refs, marker, at }
}

const cases = {}

// S29 — the plan after the rebase: not asked for, not redrawn, scale and measurement in progress kept
cases.S29 = async browser => {
  const s = await session(browser)
  const { page } = s
  await s.scaleTool(4000) // 400 PDF units = 4 m (project unit mm)
  const before = await s.locate()
  const c0 = await counters(page)
  const startedCommits = await commits(page)
  await editorButton(page).click() // new project: the first save goes through the save picker
  await waitCommit(page, startedCommits + 1)
  await sleep(800) // time for the rebase (new planRefs, allPlans, effects) to settle
  const name = (await page.evaluate(() => [...window.__files.keys()]))[0]
  const [saved] = await s.refs(name)
  near(saved.scale, 0.01, 1e-7, 'the first save holds the scale (4 m / 400 units)')
  const c1 = await counters(page)
  if (c1.pdfReads !== c0.pdfReads) fail(`The plan file was read again after the save (${c0.pdfReads} → ${c1.pdfReads})`)
  const flips = c1.plansChanges - c0.plansChanges
  if (flips !== 0 || c1.plans !== '1') fail(`The plan was drawn again or dropped after the save: data-plans changed ${flips} times, now ${c1.plans}`)
  const after = await s.locate()
  near(after.horizontal.length, before.horizontal.length, 1, 'scale on screen: the line keeps its length')
  near(after.horizontal.x0, before.horizontal.x0, 1, 'position on screen: x')
  near(after.horizontal.y, before.horizontal.y, 1, 'position on screen: y')
  note(`S29a: after the first save the plan file was read ${c1.pdfReads - c0.pdfReads} more times, data-plans changed ${flips} times, the L keeps ${after.horizontal.length}px (was ${before.horizontal.length}px) at the same place; saved scale ${saved.scale}`)

  // A measurement in progress survives a save: first point picked, save (the placement of the first measure is still saved, nothing else is dirty → change the units first)
  await s.setUnits('cm') // makes the editor dirty without touching the plan
  const horizontal = await s.startTool()
  await s.pickEnd({ x: horizontal.x0, y: horizontal.y }, 8, -6)
  const stepsBefore = await page.getByTestId('pdf-step').count()
  const readsBeforeSave = (await counters(page)).pdfReads
  const n = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n + 1)
  await sleep(800)
  if ((await page.getByTestId('pdf-step').count()) !== stepsBefore || !(await page.getByTestId('pdf-step').isVisible())) fail('The measurement in progress (first point) was lost by the save')
  if ((await counters(page)).pdfReads !== readsBeforeSave) fail('The plan file was read again by the second save')
  await s.pickEnd({ x: horizontal.x1, y: horizontal.y }, -7, 5)
  await s.typeDistance(200) // units are cm now: 200 cm = 2 m over 400 units → 0.005
  const n2 = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n2 + 1)
  const [second] = await s.refs(name)
  near(second.scale, 0.005, 1e-7, 'the measurement finished after the save is saved by the next one')
  if (readUnits(await bytesOf(page, name)).length !== 'cm') fail('The units edited before the second save are missing')
  note(`S29b: a measurement in progress (first point picked) survived a save; finishing it and saving again gave scale ${second.scale}; the units of the second save are still there`)
  return s.errors
}

// S11 — the saved placement survives a later save that does not touch it, and adding a level between saves
cases.S11 = async browser => {
  const s = await session(browser)
  const { page } = s
  await s.scaleTool(4000)
  let n = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n + 1)
  const name = (await page.evaluate(() => [...window.__files.keys()]))[0]
  near((await s.refs(name))[0].scale, 0.01, 1e-7, 'save 1: the scale')
  // save 2: only the units change
  await s.setUnits('cm')
  n = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n + 1)
  const two = await s.refs(name)
  near(two[0].scale, 0.01, 1e-7, 'save 2 (units only): the placement saved before survives')
  if (readUnits(await bytesOf(page, name)).length !== 'cm') fail('save 2: units missing')
  // save 3: a level is added between saves
  const title = message(lang, 'structure.title')
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
  await page.getByTestId('structure-add-level').click()
  await page.getByTestId('structure-level-name').fill('Obergeschoss')
  await page.getByTestId('structure-level-elevation').fill('3')
  await page.getByTestId('structure-level-confirm').click()
  n = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n + 1)
  const three = await s.refs(name)
  near(three[0].scale, 0.01, 1e-7, 'save 3 (a level added): the placement survives')
  const text = Buffer.from(await bytesOf(page, name)).toString('latin1')
  if (!text.includes('Obergeschoss')) fail('save 3: the new level is missing')
  if (readUnits(await bytesOf(page, name)).length !== 'cm') fail('save 3: the units of save 2 were lost')
  note(`S11: scale ${two[0].scale} after a units-only save and ${three[0].scale} after adding a level; units and the level are in the file; ids of plan references: ${three.map(ref => ref.id).join(',')}`)
  return s.errors
}

// S22 — the placement changed WHILE a write runs stays pending; the next save holds both changes
cases.S22 = async browser => {
  const s = await session(browser)
  const { page } = s
  await s.scaleTool(4000)
  let n = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n + 1)
  const name = (await page.evaluate(() => [...window.__files.keys()]))[0]
  // save 2 (units) with a slow close(); while it is writing, the placement of the plan is changed again
  await s.setUnits('cm')
  await page.evaluate(() => (window.__hooks.closeDelayMs = 2500))
  n = await commits(page)
  await editorButton(page).click()
  await page.waitForFunction(() => window.__log.includes('close-start') && window.__log.filter(line => line === 'close-start').length >= 2, null, { timeout: 15000 })
  await s.scaleTool(200) // during the write (units are cm: 200 cm = 2 m → 0.005)
  await waitCommit(page, n + 1, 15000)
  await page.evaluate(() => (window.__hooks.closeDelayMs = 0))
  await sleep(600)
  const midway = (await s.refs(name))[0]
  note(`S22a: file after the slow write holds scale ${midway.scale} (the placement changed during the write is not in it, as it must not be)`)
  if (Math.abs(midway.scale - 0.01) > 1e-7) fail(`The write that was running must hold the placement it started with (0.01), it holds ${midway.scale}`)
  // pending: the next save is not «no changes» and holds the newer placement together with the units
  n = await commits(page)
  await editorButton(page).click()
  await waitCommit(page, n + 1, 15000)
  const last = (await s.refs(name))[0]
  near(last.scale, 0.005, 1e-7, 'the next save holds the placement changed during the write')
  if (readUnits(await bytesOf(page, name)).length !== 'cm') fail('the next save lost the units')
  note(`S22b: the placement changed while writing stayed pending (the next save wrote it): scale ${last.scale}, units kept`)
  return s.errors
}

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
try {
  for (const [name, run] of Object.entries(cases)) {
    if (wanted && !wanted.includes(name)) continue
    report.length = 0
    try {
      const errors = (await run(browser)).filter(text => !/Failed to load IFC|mergeBufferGeometries/.test(text))
      if (errors.length > 0) fail(`Console errors:\n${errors.join('\n')}`)
      results.push({ case: name, ok: true, notes: [...report] })
      console.log(`${name}: ok`)
    } catch (error) {
      results.push({ case: name, ok: false, error: String(error.message).slice(0, 600), notes: [...report] })
      console.log(`${name}: FAILED — ${String(error.message).split('\n')[0]}`)
    }
  }
} finally {
  await browser.close()
}
if (out) {
  await mkdir(out, { recursive: true })
  await writeFile(join(out, 'successive-saves-plans.json'), `${JSON.stringify({ url, browser: 'Chromium (Playwright)', results }, null, 2)}\n`)
}
if (results.some(result => !result.ok)) process.exit(1)
