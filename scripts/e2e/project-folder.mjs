// Browser checks for the project folder (FTD P1-03): the person chooses a folder, UniFC adds `unifc/` and keeps everything else,
// and a browser without folder access (Firefox, Safari) keeps working with the download. Needs the dev server (`npm run dev`).
//
//   node scripts/e2e/project-folder.mjs [--url http://localhost:5173] [--lang de,en,es]
//
// Chrome's folder dialog cannot be clicked by a script, so it is played with the browser's private file system (OPFS): its handles
// are real directory handles with the same contract as the ones of a folder on disk.

import { chromium, firefox, webkit } from 'playwright'
import { goToStep, message, openApp, startJourney } from './lib.mjs'
import { NAME } from './phase1.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const languages = option('--lang', 'de,en,es').split(',')

const fail = text => {
  throw new Error(text)
}
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${what}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`)
}

// The dialog is replaced by a function that, depending on the case, picks a prepared folder, is closed or is blocked
const fakeDialog = () => {
  window.__dialog = { mode: 'pick', folder: '', permission: 'granted' }
  window.showDirectoryPicker = async () => {
    const { mode, folder, permission } = window.__dialog
    if (mode === 'cancel') throw new DOMException('The user aborted a request.', 'AbortError')
    if (mode === 'block') throw new DOMException('Not allowed', 'SecurityError')
    const handle = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
    if (permission !== 'granted') {
      handle.queryPermission = async () => 'prompt'
      handle.requestPermission = async () => permission
    }
    return handle
  }
}

// A folder in the private file system with the files the test wants to find untouched afterwards
const prepare = (page, folder, files) =>
  page.evaluate(
    async ({ folder, files }) => {
      const root = await navigator.storage.getDirectory()
      await root.removeEntry(folder, { recursive: true }).catch(() => {})
      const dir = await root.getDirectoryHandle(folder, { create: true })
      for (const [path, text] of Object.entries(files)) {
        let target = dir
        const parts = path.split('/')
        for (const part of parts.slice(0, -1)) target = await target.getDirectoryHandle(part, { create: true })
        const writable = await (await target.getFileHandle(parts.at(-1), { create: true })).createWritable()
        await writable.write(text)
        await writable.close()
      }
    },
    { folder, files }
  )

// Every file under a folder, with its text, in a sorted list
const snapshot = (page, folder) =>
  page.evaluate(async folder => {
    const out = {}
    const walk = async (dir, prefix) => {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') {
          out[`${prefix}${name}/`] = null
          await walk(handle, `${prefix}${name}/`)
        } else out[`${prefix}${name}`] = await (await handle.getFile()).text()
      }
    }
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(folder), '')
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
  }, folder)

const setDialog = (page, settings) => page.evaluate(settings => Object.assign(window.__dialog, settings), settings)

// From the start screen to the editor, and open the Export section, where the folder card lives
async function toExportTab(page, lang) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  const downloadButton = page.getByRole('button', { name: message(lang, 'downloadIfc') })
  await downloadButton.waitFor({ timeout: 60000 })

  const title = message(lang, 'export.title')
  const card = page.locator('[data-folder-phase]')
  if (!(await card.isVisible().catch(() => false))) await page.getByRole('button', { name: title, exact: true }).first().click()
  await card.waitFor()
  return { card, downloadButton }
}

const phase = card => card.getAttribute('data-folder-phase')

// ---- Chromium: the folder is chosen, prepared and respected -------------------------------------------------------------------

async function chromiumCases(browser, lang) {
  // noPickers: the file dialogs of the IFC stay out of the way, so saving is the download that 7. catches
  const { page, errors, context } = await openApp(browser, { url, lang }, { acceptDownloads: true, noPickers: true })
  await page.addInitScript(fakeDialog) // for the next load only; reload to apply it to this page
  await page.reload()
  const { card, downloadButton } = await toExportTab(page, lang)
  const choose = card.getByRole('button')
  const say = key => message(lang, key)

  // 0. Nothing is chosen or written before the person acts
  same(await phase(card), 'idle', 'starts idle')
  same(await choose.textContent(), say('folder.choose'), 'button label')

  // 1. Closing the dialog changes nothing and is not an error
  await prepare(page, 'cancel-case', { 'keep.txt': 'x' })
  await setDialog(page, { mode: 'cancel' })
  await choose.click()
  await page.waitForTimeout(150)
  same(await phase(card), 'idle', 'cancelled dialog')
  same(await card.getByRole('alert').count(), 0, 'no alert after cancelling')

  // 2. The browser blocks the dialog: a message, and nothing is written
  await setDialog(page, { mode: 'block' })
  await choose.click()
  await page.waitForFunction(() => document.querySelector('[data-folder-phase]')?.getAttribute('data-folder-phase') === 'failed')
  same((await card.getByRole('alert').textContent()).trim(), say('folder.error.denied'), 'blocked dialog message')
  same(Object.keys(await snapshot(page, 'cancel-case')), ['keep.txt'], 'nothing written when blocked')

  // 3. Folder chosen but the permission to write is refused
  await prepare(page, 'refused', { 'keep.txt': 'x' })
  await setDialog(page, { mode: 'pick', folder: 'refused', permission: 'denied' })
  await choose.click()
  await page.waitForFunction(() => document.querySelector('[data-folder-phase]')?.getAttribute('data-folder-phase') === 'failed')
  same((await card.getByRole('alert').textContent()).trim(), say('folder.error.denied'), 'refused permission message')
  same(Object.keys(await snapshot(page, 'refused')), ['keep.txt'], 'nothing written when refused')

  // 4. A file called `unifc` is in the way: reported, and left as it is
  await prepare(page, 'name-taken', { unifc: 'soy un archivo' })
  await setDialog(page, { mode: 'pick', folder: 'name-taken', permission: 'granted' })
  await choose.click()
  await page.waitForFunction(() => document.querySelector('[data-folder-phase]')?.getAttribute('data-folder-phase') === 'failed')
  same((await card.getByRole('alert').textContent()).trim(), say('folder.error.name-taken'), 'name taken message')
  same(await snapshot(page, 'name-taken'), { unifc: 'soy un archivo' }, 'the file called unifc is untouched')

  // 5. A folder with the person's own files: unifc/ is added, nothing else changes
  const own = { 'Plano EG.pdf': 'PDF-original', 'Fotos/obra.txt': 'foto', 'Presupuesto.xlsx': 'XLSX-original' }
  await prepare(page, 'with-data', own)
  await setDialog(page, { mode: 'pick', folder: 'with-data', permission: 'granted' })
  await choose.click()
  await page.waitForFunction(() => document.querySelector('[data-folder-phase]')?.getAttribute('data-folder-phase') === 'ready')
  const after = await snapshot(page, 'with-data')
  same(Object.keys(after).sort(), ['Fotos/', 'Fotos/obra.txt', 'Plano EG.pdf', 'Presupuesto.xlsx', 'unifc/', 'unifc/unifc.json'], 'structure after preparing')
  for (const [path, text] of Object.entries(own)) same(after[path], text, `${path} is untouched`)
  if (JSON.parse(after['unifc/unifc.json']).app !== 'UniFC') fail('unifc.json is not UniFC\'s')
  const text = (await card.textContent()) ?? ''
  if (!text.includes('with-data')) fail('the message does not name the folder')
  same(await choose.textContent(), say('folder.change'), 'button label once ready')

  // 6. Choosing the same folder again keeps unifc.json byte for byte, and what was added to unifc/ meanwhile
  await page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('with-data')).getDirectoryHandle('unifc')
    const writable = await (await dir.getFileHandle('Modelo.ifc', { create: true })).createWritable()
    await writable.write('IFC-del-usuario')
    await writable.close()
  })
  const manifest = after['unifc/unifc.json']
  await choose.click()
  await page.waitForFunction(() => document.querySelector('[data-folder-phase]')?.getAttribute('data-folder-phase') === 'ready')
  const again = await snapshot(page, 'with-data')
  same(again['unifc/unifc.json'], manifest, 'unifc.json is not rewritten')
  same(again['unifc/Modelo.ifc'], 'IFC-del-usuario', 'files in unifc/ are kept')

  // 7. The current way of saving still works: the IFC is downloaded
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()])
  if (!download.suggestedFilename().endsWith('.ifc')) fail(`unexpected download ${download.suggestedFilename()}`)

  // 8. Another project in the same tab does not inherit the folder: it starts without one, and the button asks again
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  const second = await toExportTab(page, lang)
  same(await phase(second.card), 'idle', 'a new project starts without the folder of the previous one')
  same(await second.card.getByRole('button').textContent(), say('folder.choose'), 'button asks for a folder again')
  if (((await second.card.textContent()) ?? '').includes('with-data')) fail('the new project shows the folder of the previous one')

  await context.close()
  return errors
}

// ---- A browser without folder access: the card says so, offers no dead button, and the download keeps working ----------------

async function withoutFolders(browserType, label, lang, { remove }) {
  const browser = await browserType.launch()
  const { page, errors, context } = await openApp(browser, { url, lang }, { acceptDownloads: true, noPickers: remove })
  if (remove) {
    await page.addInitScript(() => delete window.showDirectoryPicker)
    await page.reload()
  }
  const { card, downloadButton } = await toExportTab(page, lang)

  same(await phase(card), 'unsupported', `${label}: phase`)
  same(await card.getByRole('button').count(), 0, `${label}: no folder button`)
  if (!((await card.textContent()) ?? '').includes(message(lang, 'folder.unsupported'))) fail(`${label}: the card does not explain the limit`)

  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()])
  if (!download.suggestedFilename().endsWith('.ifc')) fail(`${label}: unexpected download`)

  await context.close()
  await browser.close()
  return errors
}

const errors = []
const chrome = await chromium.launch()
for (const lang of languages) {
  errors.push(...(await chromiumCases(chrome, lang)))
  console.log(`folder chromium ${lang}: ok`)
}
await chrome.close()

errors.push(...(await withoutFolders(chromium, 'chromium without picker', 'en', { remove: true })))
console.log('folder without picker (chromium, picker removed): ok')

// Firefox words the known error of an empty new project (the loader finds no geometry) in a way lib.mjs does not list
const known = /^Failed to load IFC: /
for (const [type, label, lang] of [[firefox, 'firefox', 'es'], [webkit, 'webkit', 'de']]) {
  try {
    errors.push(...(await withoutFolders(type, label, lang, { remove: false })).filter(text => !known.test(text)))
    console.log(`folder ${label} (real, no picker): ok`)
  } catch (error) {
    if (/Executable doesn't exist|browserType\.launch/.test(String(error))) console.log(`folder ${label}: SKIPPED (browser not installed)`)
    else throw error
  }
}

if (errors.length > 0) fail(`console errors:\n${errors.join('\n')}`)
console.log('OK')
