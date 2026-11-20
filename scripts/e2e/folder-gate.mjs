// P1-04f-2 (F15 runtime part, D19, D25): which folder card the Export section shows, in the app that is actually served.
//   node scripts/e2e/folder-gate.mjs --url http://localhost:5173 --expect experimental        (the development server: the card of the versioned folder REPLACES the P1-03 one)
//   node scripts/e2e/folder-gate.mjs --url http://localhost:4173 --expect production          (a production build served by `vite preview`: the P1-03 card, nothing else)
//   options: --browsers chromium,firefox,webkit (default chromium) · --lang de,en,es (default en) · --preview (the app is served by `vite preview`, which does not serve web-ifc's .wasm: that one error is ignored)
//
// production: the P1-03 card is there, the experimental one is not, no chunk of it is ever requested, and NOTHING a person can type or store switches it on: the same page is opened again
// with URL parameters (`?experimental=1`, `?folderStore=1`, the flag's own name) and with `localStorage`/`sessionStorage` entries, and the answer is the same.
// experimental: the card of the versioned folder is there (never both cards), it says what the controller knows (the initial state: «choose folder» only), in the three languages, and the rest of the Export section is intact.

import { chromium, firefox, webkit } from 'playwright'
import { experimentalText } from '../../src/projectFolder/experimental/locales/index.ts'
import { goToStep, message, openApp, startJourney } from './lib.mjs'
import { NAME } from './phase1.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const expect = option('--expect', 'experimental')
const languages = option('--lang', 'en').split(',')
const browsers = { chromium, firefox, webkit }
const wanted = option('--browsers', 'chromium').split(',')
if (!['experimental', 'production'].includes(expect)) throw new Error('--expect experimental | production')

const fail = text => {
  throw new Error(text)
}
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${what}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`)
}

// From the start screen to the editor, then the Export section (the cards live there)
async function toExportTab(page, lang, selector) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  const downloadButton = page.getByRole('button', { name: message(lang, 'downloadIfc') })
  await downloadButton.waitFor({ timeout: 60000 })
  const card = page.locator(selector)
  if (!(await card.isVisible().catch(() => false))) await page.getByRole('button', { name: message(lang, 'export.title'), exact: true }).first().click()
  await card.waitFor({ timeout: 15000 })
  return { card, downloadButton }
}

// A request for a file of the card: the probe URLs themselves (`?experimental=1`) are not chunks
const isChunkOfTheCard = item => /\/assets\/[^?]*(VersionedFolderCard|experimental)/i.test(item)

const results = []
for (const name of wanted) {
  const browser = await browsers[name].launch()
  try {
    for (const lang of languages) {
      const { page, errors } = await openApp(browser, { url, lang }, { acceptDownloads: true, noPickers: true })
      const requested = []
      page.on('request', request => requested.push(request.url()))

      if (expect === 'production') {
        await toExportTab(page, lang, '[data-folder-phase]')
        same(await page.locator('[data-folder-store-phase]').count(), 0, `${name}/${lang}: the experimental card is not in production`)
        same(requested.filter(isChunkOfTheCard), [], `${name}/${lang}: no experimental chunk requested`)
        await page.close()

        // Nothing a person can do switches it on: URL parameters and stored entries
        const probe = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true })
        await probe.addInitScript(() => {
          for (const key of ['experimental', 'folderStore', 'unifc.experimental', 'unifc.folderStore', 'VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE', 'unifc.experimental.folder.store']) {
            localStorage.setItem(key, '1')
            sessionStorage.setItem(key, '1')
          }
          localStorage.setItem('unifc.language', 'en')
        })
        const probed = await probe.newPage()
        const seen = []
        probed.on('request', request => seen.push(request.url()))
        await probed.goto(`${url}${url.includes('?') ? '&' : '?'}experimental=1&folderStore=1&VITE_UNIFC_EXPERIMENTAL_FOLDER_STORE=1`)
        await toExportTab(probed, 'en', '[data-folder-phase]')
        same(await probed.locator('[data-folder-store-phase]').count(), 0, `${name}/${lang}: URL parameters and stored entries do not switch it on`)
        same(seen.filter(isChunkOfTheCard), [], `${name}/${lang}: no experimental chunk requested with the probes`)
        await probe.close()
        results.push(`${name}/${lang}: production shows the P1-03 card only (also with URL parameters and stored entries; no experimental chunk requested)`)
      } else {
        const { card } = await toExportTab(page, lang, '[data-folder-store-phase]')
        same(await page.locator('[data-folder-phase]').count(), 0, `${name}/${lang}: never both cards`)
        // The registry probe (IndexedDB) answers a moment after the card shows: wait for the settled state
        if (name === 'chromium') await page.waitForFunction(() => document.querySelector('[data-folder-store-phase]')?.getAttribute('data-folder-store-phase') !== 'registry-checking', null, { timeout: 15000 })
        const phase = await card.getAttribute('data-folder-store-phase')
        same(['idle', 'unsupported'].includes(phase), true, `${name}/${lang}: initial phase (${phase})`)
        // P1-04f-3: with a folder picker the card offers «choose folder» and nothing else yet; without one, nothing at all
        same(await card.getByRole('button').count(), phase === 'idle' ? 1 : 0, `${name}/${lang}: buttons of the initial state`)
        same((await card.locator('h3').textContent()).trim(), experimentalText(lang, 'folderStore.title'), `${name}/${lang}: title`)
        same((await card.getByRole('status').first().textContent()).trim(), experimentalText(lang, phase === 'unsupported' ? 'folderStore.phase.unsupported' : 'folderStore.phase.idle'), `${name}/${lang}: message`)
        same(requested.some(item => /VersionedFolderCard/i.test(item)), true, `${name}/${lang}: the card arrived as its own chunk`)
        // the rest of the Export section is intact
        same(await page.locator('.ps-export-btn').count(), 5, `${name}/${lang}: the five export formats are still there`)
        results.push(`${name}/${lang}: experimental card replaces P1-03 (phase ${phase}, its own chunk, texts in ${lang})`)
      }
      // Firefox and WebKit word the known error of an empty new project (the loader finds no geometry) in a way lib.mjs does not list (same filter as project-folder.mjs)
      // `vite preview` does not serve web-ifc's .wasm from the path the app asks for (known since D37; the real deployment is another matter), so the 3D loader of a production build
      // served by preview reports a WebAssembly error: it has nothing to do with the folder card and is filtered only with --preview
      const previewWasm = /WebAssembly\.instantiate\(\): expected magic word/
      const served = args.includes('--preview')
      const relevant = errors.filter(text => !(served && previewWasm.test(text)) && (name === 'chromium' || !/^Failed to load IFC: /.test(text)))
      same(relevant, [], `${name}/${lang}: console errors`)
      if (!page.isClosed()) await page.close()
    }
  } finally {
    await browser.close()
  }
}
console.log(results.join('\n'))
console.log(`folder-gate (${expect}): ok`)
