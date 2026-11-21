// P1-04f-1 · F02/F14 — the IFC save, byte for byte. Drives the real app through a fixed scenario (new project, edits in the editor, every save mode)
// with the random source and the clock FIXED inside the page, and writes the exact bytes of every saved file plus what the screen showed.
// Run it on the base code and on the refactored code with the same --seed and compare the two folders with `scripts/e2e/compare-save-bytes.mjs`.
//
//   node scripts/e2e/save-bytes.mjs --out <folder> [--url http://localhost:5173] [--lang en] [--seed 20261119]
//
// What is fixed: crypto.getRandomValues (a seeded generator: the app's newGuid() and writeCatalog's GlobalIds both come from it) and the date (the
// IFC header carries the time of creation). Nothing in the app is changed: both are replaced by an init script of the test browser only.
// What is NOT covered here (and is, by the unit tests F01): the plan placements (planDirty), which need a plan underlay.
// Needs the dev server (`npm run dev`).

import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { eventually, goToStep, message, startJourney } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const lang = option('--lang', 'en')
const seed = Number(option('--seed', '20261119'))
const out = option('--out', null)
// P1-05b: `--skip-catalog-edit` leaves the catalog choice alone in the editor, so no save of the run rewrites the catalog groups (by default the scenario changes it, as in f-1)
const skipCatalogEdit = args.includes('--skip-catalog-edit')
// A real browser's file handle reports a modification date that does not change between two reads and has isSameEntry(): the fake does the same with --realistic-handles (the
// save coordinator of P1-04f-1b needs both). Without the flag the fake keeps its f-1 behaviour (a fresh date on every read, no isSameEntry), so the f-1 runs stay reproducible.
const stableStat = args.includes('--realistic-handles')
if (!out) {
  console.error('save-bytes: --out <folder> is required')
  process.exit(2)
}

// Fixed random source and clock, installed before any page script runs
const fixEnvironment = ({ seed }) => {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  window.__draws = 0
  crypto.getRandomValues = array => {
    window.__draws++
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(next() * 256)
    return array
  }
  const FIXED = Date.UTC(2026, 10, 19, 12, 0, 0)
  const RealDate = Date
  class FixedDate extends RealDate {
    constructor(...parts) {
      if (parts.length === 0) super(FIXED)
      else super(...parts)
    }
    static now() {
      return FIXED
    }
  }
  window.Date = FixedDate
}

// Chrome's save dialog, played in the page: it "saves" into memory. `mode` decides what the next write does.
const fakeSavePickers = () => {
  window.__writes = []
  window.__nextName = null
  window.__failNextWrite = false
  const handleFor = name => {
    let last = new Uint8Array(0)
    let stat = Date.now()
    const handle = {
      kind: 'file',
      name,
      getFile: async () => new File([last], name, window.__stableStat ? { lastModified: stat } : {}),
      createWritable: async () => {
        if (window.__failNextWrite) {
          window.__failNextWrite = false
          throw new DOMException('disk full', 'QuotaExceededError')
        }
        const chunks = []
        return {
          write: async data => chunks.push(data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array(data)),
          close: async () => {
            const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
            last = new Uint8Array(size)
            let at = 0
            for (const chunk of chunks) {
              last.set(chunk, at)
              at += chunk.length
            }
            stat = Date.now()
            window.__writes.push({ name, bytes: Array.from(last) })
          },
        }
      },
    }
    if (window.__stableStat) handle.isSameEntry = async other => other?.name === name
    return handle
  }
  window.showSaveFilePicker = async options => handleFor(window.__nextName ?? options.suggestedName ?? 'saved.ifc')
  window.showOpenFilePicker = async () => {
    throw new DOMException('not used', 'AbortError')
  }
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const editorButton = page => page.getByRole('button', { name: message(lang, 'downloadIfc') })
// The dock shows the open section and the next one only: to open another, fold the dock to its icon strip and click the icon
async function openSection(page, key) {
  const title = message(lang, key)
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
}

// What the screen shows about unsaved work: the browser's leave prompt is on while there is something unsaved
const screenState = page =>
  page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    const alerts = Array.from(document.querySelectorAll('[role=alert]')).map(node => node.textContent?.trim())
    const status = Array.from(document.querySelectorAll('header [role=status]')).map(node => node.textContent?.trim())
    return { leavePrompt: event.defaultPrevented, alerts, status, saveAsButton: document.querySelectorAll('[data-testid=save-as]').length }
  })

async function newProject(page) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill('Straße Ärzte Ñandú')
  await page.getByTestId('journey-street').fill('Calle de los Almendros')
  await page.getByTestId('journey-houseNumber').fill('12')
  await page.getByTestId('journey-postalCode').fill('28001')
  await page.getByTestId('journey-city').fill('Madrid')
  await page.getByTestId('journey-country').fill('España')
  await goToStep(page, 'levels', 'Straße Ärzte Ñandú')
  await page.getByTestId('journey-below-more').click()
  await page.getByTestId('journey-above-more').click()
  await goToStep(page, 'catalog', 'Straße Ärzte Ñandú')
  await page.getByTestId('journey-catalog-fold-400').click()
  await page.getByTestId('journey-catalog-fold-400').click()
  await page.getByTestId('journey-catalog-fold-410').click()
  await page.getByTestId('journey-catalog-box-410.1').click()
  await page.getByTestId('journey-catalog-box-430').click()
  await goToStep(page, 'summary', 'Straße Ärzte Ñandú')
  await page.getByTestId('journey-finish').click()
  await editorButton(page).waitFor({ timeout: 30000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'the loading notice goes away', 30000)
}

// Edits that make every part of the composition different: a setup field, a new level, a catalog change, units and a view default
async function editEverything(page) {
  await openSection(page, 'setup.panelTitle')
  await page.locator('#setup-projectNumber').fill('P-2026/77 ö')
  await openSection(page, 'structure.title')
  await page.getByTestId('structure-add-level').click()
  await page.getByTestId('structure-level-name').fill('Dachterrasse ß')
  await page.getByTestId('structure-level-elevation').fill('12.5')
  await page.getByTestId('structure-level-confirm').click()
  if (!skipCatalogEdit) {
    await page.getByTestId('structure-tab-catalog').click()
    await page.getByTestId('structure-catalog-tree-box-470').click()
  }
  await openSection(page, 'settings.title')
  await page.getByTestId('settings-units-head').click()
  await page.getByTestId('unit-length').selectOption('m')
  await page.getByTestId('unit-area').selectOption('ft2')
  await page.getByTestId('settings-views-head').click()
  await page.getByTestId('settings-views-config-400').click()
  await page.getByTestId('view-scale').locator('button').nth(2).click()
  await page.getByTestId('view-apply').click()
}

const writesOf = page => page.evaluate(() => window.__writes.map(item => ({ name: item.name, bytes: item.bytes })))

async function main() {
  await mkdir(out, { recursive: true })
  const browser = await chromium.launch()
  const manifest = { seed, lang, url, steps: [], files: {} }
  const record = async (step, page, extra = {}) => manifest.steps.push({ step, ...(await screenState(page)), ...extra })
  const keep = async (file, bytes) => {
    const buffer = Buffer.from(bytes)
    await writeFile(join(out, file), buffer)
    manifest.files[file] = { sha256: sha(buffer), size: buffer.length }
  }

  // ---- A. no file pickers: the save is an ordinary download ------------------------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true })
    await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
    await context.addInitScript(fixEnvironment, { seed })
    await context.addInitScript(() => {
      delete window.showSaveFilePicker
      delete window.showOpenFilePicker
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(String(error).slice(0, 300)))
    await page.goto(url)
    await newProject(page)
    await record('A0 new project, nothing edited', page)
    await editEverything(page)
    await record('A1 edited', page)
    const [download] = await Promise.all([page.waitForEvent('download'), editorButton(page).click()])
    const path = join(out, 'A-download.tmp')
    await download.saveAs(path)
    await keep('A-download.ifc', await (await import('node:fs/promises')).readFile(path))
    await (await import('node:fs/promises')).rm(path)
    await record('A2 after the download', page, { downloadName: download.suggestedFilename() })
    // Nothing changed since: the save says so and writes nothing
    await editorButton(page).click()
    await new Promise(resolve => setTimeout(resolve, 300))
    await record('A3 saving again without changes', page)
    manifest.errorsA = errors
    await context.close()
  }

  // ---- B. with the dialog: save as, overwrite, a failed write, save as with another name -----------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1400, height: 850 } })
    await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
    await context.addInitScript(fixEnvironment, { seed })
    await context.addInitScript(fakeSavePickers)
    if (stableStat) await context.addInitScript(() => (window.__stableStat = true))
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(String(error).slice(0, 300)))
    page.on('console', item => item.type() === 'error' && /Could not write IFC|Save dialog failed/.test(item.text()) && errors.push(`expected: ${item.text().slice(0, 80)}`))
    await page.goto(url)
    await newProject(page)
    await editEverything(page)
    await record('B0 edited', page)

    // First save: the project has no file yet, so the dialog opens ("save as")
    await editorButton(page).click()
    await eventually(async () => (await writesOf(page)).length === 1, 'the first save wrote the file')
    await record('B1 after the first save (dialog)', page)

    // A change, and the write fails: the warning shows and the unsaved work stays
    await page.getByTestId('unit-volume').selectOption('l')
    await record('B2 edited again', page)
    await page.evaluate(() => (window.__failNextWrite = true))
    await editorButton(page).click()
    await eventually(async () => (await screenState(page)).alerts.length > 0, 'the failed write is shown')
    await record('B3 after a FAILED write', page)

    // The same change saved in place (overwrite): no dialog now
    await editorButton(page).click()
    await eventually(async () => (await writesOf(page)).length === 2, 'the save in place wrote the file')
    await record('B4 after the overwrite', page)

    // Save as another name: the new name becomes the project name and the file is reopened
    await page.evaluate(() => (window.__nextName = 'Renamed Project.ifc'))
    await page.getByTestId('save-as').click()
    await eventually(async () => (await writesOf(page)).length === 3, 'save as wrote the file')
    await new Promise(resolve => setTimeout(resolve, 1500))
    await record('B5 after save as with another name', page)

    const writes = await writesOf(page)
    await keep('B-1-first-save.ifc', writes[0].bytes)
    await keep('B-2-overwrite.ifc', writes[1].bytes)
    await keep('B-3-save-as-renamed.ifc', writes[2].bytes)
    manifest.writeNames = writes.map(item => item.name)
    manifest.errorsB = errors
    await context.close()
  }

  await browser.close()
  manifest.drawsNote = 'getRandomValues is replaced in the page; its draw count is not compared (other code may draw)'
  await writeFile(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`save-bytes: ${Object.keys(manifest.files).length} files, ${manifest.steps.length} screen states -> ${out}`)
  for (const [file, info] of Object.entries(manifest.files)) console.log(`  ${file}  ${info.size} bytes  ${info.sha256}`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
