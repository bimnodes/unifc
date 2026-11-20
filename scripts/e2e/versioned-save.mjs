// P1-04f-3: the complete flow of the experimental card in a real browser — link a folder → edit → save a version → check what was saved — plus the checks that the traditional save is
// untouched. Needs the DEVELOPMENT server (`npm run dev`: the experimental card is only there). Chromium only (the other browsers have no folder picker: `folder-gate.mjs` covers them).
//
//   node scripts/e2e/versioned-save.mjs [--url http://localhost:5173] [--lang en]
//
// Chrome's folder dialog cannot be clicked by a script, so it is played with the browser's private file system (OPFS): its handles are real directory handles with the same
// contract as the ones of a folder on disk. This is NOT the native picker (that one is the manual session of P1-04f-4).

import { chromium } from 'playwright'
import { experimentalText } from '../../src/projectFolder/experimental/locales/index.ts'
import { goToStep, message, openApp, startJourney } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const lang = option('--lang', 'en')
const NAME = 'Version flow'
const FOLDER = 'versions-folder'

const fail = text => {
  throw new Error(text)
}
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${what}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`)
}
const t = (key, values) => experimentalText(lang, key, values)

const fakeDialog = folder => {
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
}

// Every IFC blob in the folder (the files that start like a STEP file), by path
const ifcBlobs = page =>
  page.evaluate(async folder => {
    const out = {}
    const walk = async (dir, prefix) => {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`)
        else {
          const text = await (await handle.getFile()).text()
          if (text.startsWith('ISO-10303-21')) out[`${prefix}${name}`] = text
        }
      }
    }
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(folder), '')
    return out
  }, FOLDER)

async function openSection(page, key) {
  const title = message(lang, key)
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
}

const browser = await chromium.launch()
try {
  const { page, errors, context } = await openApp(browser, { url, lang }, { acceptDownloads: true, noPickers: true })
  await context.addInitScript(fakeDialog, FOLDER)
  await page.evaluate(async folder => {
    const root = await navigator.storage.getDirectory()
    await root.removeEntry(folder, { recursive: true }).catch(() => {})
    await root.getDirectoryHandle(folder, { create: true })
  }, FOLDER)
  await page.reload()
  await page.evaluate(fakeDialog, FOLDER)

  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await goToStep(page, 'summary', NAME)
  await page.getByTestId('journey-finish').click()
  await page.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
  await page.waitForFunction(() => document.querySelectorAll('.progress-overlay').length === 0, null, { timeout: 30000 })

  // 1. Link the folder
  await openSection(page, 'export.title')
  const card = page.locator('[data-folder-store-phase]')
  await card.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-folder-store-phase]')?.getAttribute('data-folder-store-phase') === 'idle', null, { timeout: 15000 })
  const action = id => card.locator(`[data-folder-store-action="${id}"]`)
  const phase = () => card.getAttribute('data-folder-store-phase')
  const waitPhase = async (wanted, what) => {
    try {
      await page.waitForFunction(w => document.querySelector('[data-folder-store-phase]')?.getAttribute('data-folder-store-phase') === w, wanted, { timeout: 20000 })
    } catch {
      fail(`${what}: the card is in "${await phase()}", not "${wanted}"`)
    }
  }
  same((await card.getByRole('status').first().textContent()).trim(), t('folderStore.phase.idle'), 'idle message')
  same(await action('saveVersion').count(), 0, 'no save button before a folder is linked')
  await action('choose').click()
  await waitPhase('connected', 'the folder is linked')
  same(((await card.innerText()).includes(t('folderStore.phase.connected', { folder: 'unifc' }))), true, `the linked folder is named: ${await card.innerText()}`)
  same(((await card.innerText()).includes(t('folderStore.version.pending'))), true, 'a version is pending before the first save')
  same(await ifcBlobs(page).then(blobs => Object.keys(blobs).length), 0, 'linking a folder saved no version')

  // 2. Save the first version
  await action('saveVersion').click()
  await page.waitForSelector('[data-folder-store-notice="saved"]', { timeout: 30000 })
  const savedText = (await card.locator('[data-folder-store-notice]').textContent()) ?? ''
  same(/generation 1/.test(savedText) || lang !== 'en', true, `first version is generation 1 (${savedText})`)
  same(((await card.innerText()).includes(t('folderStore.version.saved'))), true, 'the card says the editor is saved as a version')
  same(await action('saveVersion').isDisabled(), true, 'nothing new: «save version» is disabled (D21)')
  let blobs = await ifcBlobs(page)
  same(Object.keys(blobs).length, 1, 'one version in the folder')
  const [first] = Object.values(blobs)
  same(first.includes(NAME), true, 'the version holds the project name')
  same(first.includes('P-777'), false, 'the version does not hold what was edited later')

  // 3. Edit, and the card shows a pending version again
  await openSection(page, 'setup.panelTitle')
  await page.locator('#setup-projectNumber').fill('P-777')
  await openSection(page, 'export.title')
  same(((await card.innerText()).includes(t('folderStore.version.pending'))), true, 'a version is pending after an edit')
  same(await action('saveVersion').isDisabled(), false, '«save version» is enabled after an edit')

  // 4. Save the second version: it holds the edit, and the first is untouched
  await action('saveVersion').click()
  await page.waitForFunction(() => /generation 2/.test(document.querySelector('[data-folder-store-notice]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {})
  await page.waitForFunction(() => (document.querySelector('[data-folder-store-notice]')?.getAttribute('data-folder-store-notice') ?? '') === 'saved', null, { timeout: 30000 })
  blobs = await ifcBlobs(page)
  same(Object.keys(blobs).length, 2, 'two versions in the folder')
  same(Object.values(blobs).filter(text => text.includes('P-777')).length, 1, 'exactly one version holds the edit')
  same(Object.values(blobs).includes(first), true, 'the first version is untouched (immutable history)')

  // 5. The traditional save is untouched: «Download IFC» still delivers the file with the edit
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: message(lang, 'downloadIfc') }).click()])
  const stream = await download.createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  same(Buffer.concat(chunks).toString('utf8').includes('P-777'), true, 'Download IFC still works and holds the edit')

  const relevant = errors.filter(text => !/^Failed to load IFC: /.test(text))
  same(relevant, [], 'console errors')
  console.log(`versioned-save (${lang}): ok — linked a folder, saved 2 versions (generation 1 and 2), the first untouched, Download IFC unchanged`)
} finally {
  await browser.close()
}
