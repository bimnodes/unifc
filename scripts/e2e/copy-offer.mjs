// P1-05c · D-5 (b), AC-04 — the copy of the original offered before an old file is rewritten IN PLACE. Drives the real app (Playwright) with the browser pickers played in memory.
//
//   node scripts/e2e/copy-offer.mjs [--url http://localhost:5173] [--lang en]      (a production build served with `vite preview` works too)
//
// How an old file gets a handle here: the Home screen opens files with a plain <input>, which has no handle, so the first save is a «save as» and never overwrites the original. That save
// writes a file in the OLD catalog format (the catalog was not touched, so its groups are left as they were) and the session continues on it with a handle. From then on «Save IFC» is an
// overwrite of an old file, which is the case the offer exists for. The copy offered is the file as it is on disk at that moment. Exit 0 = every check passed · 1 = a check failed.

import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { legacyProject } from '../../src/projectSetup/ifcIdentityFixture.ts'
import { eventually, message } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const lang = option('--lang', 'en')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const legacy = legacyProject()
const NAME = 'old-project.ifc'

const installFakes = () => {
  window.__files = new Map()
  window.__log = []
  const make = name => ({
    kind: 'file',
    name,
    __name: name,
    isSameEntry: async other => other?.__name === name,
    getFile: async () => {
      const entry = window.__files.get(name)
      return new File([new Uint8Array(entry ? entry.bytes : [])], name, { lastModified: entry ? entry.lastModified : 0 })
    },
    createWritable: async () => {
      window.__log.push('createWritable ' + name)
      const chunks = []
      return {
        write: async data => chunks.push(data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array(data)),
        abort: async () => {},
        close: async () => {
          const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
          const bytes = new Uint8Array(size)
          let at = 0
          for (const chunk of chunks) {
            bytes.set(chunk, at)
            at += chunk.length
          }
          window.__files.set(name, { bytes: Array.from(bytes), lastModified: Date.now() })
          window.__log.push('committed ' + name)
        },
      }
    },
  })
  window.showSaveFilePicker = async () => {
    if (!window.__files.has('old-project.ifc')) window.__files.set('old-project.ifc', { bytes: [], lastModified: 1 })
    return make('old-project.ifc')
  }
  window.showOpenFilePicker = async () => [make('old-project.ifc')]
}

const problems = []
const expect = (ok, what) => {
  if (!ok) problems.push(what)
  console.log((ok ? 'ok   ' : 'FAIL ') + what)
}
const saveButton = page => page.getByRole('button', { name: message(lang, 'downloadIfc') })
const filesOf = (page, name) => page.evaluate(file => window.__files.get(file)?.bytes ?? null, name).then(data => (data ? Uint8Array.from(data) : null))
const count = (page, word) => page.evaluate(w => window.__log.filter(line => line.startsWith(w)).length, word)
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

async function openSection(page, key) {
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator('button.ps-icon[aria-label="' + message(lang, key) + '"]').click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
}

// A change that is not the catalog: the length unit
async function changeUnit(page, id) {
  await openSection(page, 'settings.title')
  if (!(await page.getByTestId('unit-length').isVisible().catch(() => false))) await page.getByTestId('settings-units-head').click()
  await page.getByTestId('unit-length').selectOption(id)
}

async function openOld(browser) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true })
  await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
  await context.addInitScript(installFakes)
  const page = await context.newPage()
  page.on('pageerror', error => problems.push('page error: ' + String(error).slice(0, 200)))
  await page.goto(url)
  const dir = await mkdtemp(join(tmpdir(), 'unifc-copy-'))
  const path = join(dir, NAME)
  await writeFile(path, legacy)
  await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home is showing', 10000)
  await page.setInputFiles('input[type=file]', path)
  await saveButton(page).waitFor({ timeout: 30000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'loaded', 30000)
  await rm(dir, { recursive: true, force: true })
  // A harmless edit (not the catalog) and the first save: with no handle yet it is a save as, which never overwrites the original
  await changeUnit(page, 'cm')
  await saveButton(page).click()
  await eventually(async () => (await count(page, 'committed')) === 1, 'the first save wrote the file')
  await pause(1500)
  return { context, page }
}

async function toggleCatalog(page, group) {
  await openSection(page, 'structure.title')
  await page.getByTestId('structure-tab-catalog').click()
  await page.getByTestId('structure-catalog-tree-box-' + group).click()
}

const browser = await chromium.launch()
try {
  // 1. a text change only: the catalog is not rewritten, so nothing is offered
  {
    const { context, page } = await openOld(browser)
    await changeUnit(page, 'm')
    await saveButton(page).click()
    await eventually(async () => (await count(page, 'committed')) === 2, 'a save without catalog change wrote the file')
    expect((await page.getByTestId('copy-offer').count()) === 0, 'no offer when the catalog is not rewritten')
    await context.close()
  }
  // 2. catalog change in place: the write waits; the copy is the original, byte for byte; then the write goes on
  {
    const { context, page } = await openOld(browser)
    await toggleCatalog(page, '470')
    const before = await filesOf(page, NAME)
    const writes = await count(page, 'createWritable')
    await saveButton(page).click()
    await page.getByTestId('copy-offer').waitFor({ timeout: 10000 })
    expect((await count(page, 'createWritable')) === writes, 'nothing is written while the offer is open')
    expect(sha(await filesOf(page, NAME)) === sha(before), 'the file on disk is untouched while the offer is open')
    const shown = (await page.getByTestId('copy-offer-hash').textContent()) ?? ''
    expect(shown.includes(sha(before)), 'the fingerprint shown is the SHA-256 of the file on disk')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('copy-offer-yes').click()])
    const path = join(await mkdtemp(join(tmpdir(), 'unifc-copy-')), 'copy.ifc')
    await download.saveAs(path)
    const copy = Uint8Array.from(await readFile(path))
    expect(sha(copy) === sha(before), 'the downloaded copy is the file on disk, byte for byte')
    const copyName = download.suggestedFilename()
    expect(/^old-project\.original-\d{8}-[0-9a-f]{8}\.ifc$/.test(copyName) && copyName.includes(sha(before).slice(0, 8)), 'the copy name carries date and fingerprint: ' + copyName)
    await eventually(async () => (await count(page, 'committed')) === 2, 'the save went on after the copy')
    expect((await page.getByTestId('copy-offer').count()) === 0, 'the offer is gone')
    const saved = await filesOf(page, NAME)
    expect(readCatalogSelection(saved).length > readCatalogSelection(legacy).length, 'the saved file holds the catalog change')
    // 3. asked once: another catalog change in the same file offers nothing
    await toggleCatalog(page, '420')
    await saveButton(page).click()
    await eventually(async () => (await count(page, 'committed')) === 3, 'the next catalog save wrote the file')
    expect((await page.getByTestId('copy-offer').count()) === 0, 'the offer is made once, not on every save')
    await context.close()
  }
  // 4. cancel, then save without a copy
  {
    const { context, page } = await openOld(browser)
    const onDisk = await filesOf(page, NAME)
    await toggleCatalog(page, '470')
    await saveButton(page).click()
    await page.getByTestId('copy-offer').waitFor({ timeout: 10000 })
    await page.getByTestId('copy-offer-cancel').click()
    await pause(500)
    expect((await count(page, 'committed')) === 1 && sha(await filesOf(page, NAME)) === sha(onDisk), 'cancel: nothing was written and the original is intact')
    await saveButton(page).click()
    await page.getByTestId('copy-offer').waitFor({ timeout: 10000 })
    await page.getByTestId('copy-offer-no').click()
    await eventually(async () => (await count(page, 'committed')) === 2, 'save without a copy wrote the file')
    await context.close()
  }
} finally {
  await browser.close()
}
console.log(problems.length === 0 ? '\ncopy-offer: all checks passed' : '\ncopy-offer: ' + problems.length + ' problem(s)')
process.exit(problems.length === 0 ? 0 : 1)
