// P1-06d — isolation of the packages section: in the production build (served by `vite preview`) the section does not exist and none of its chunks or texts is requested; in the
// development server (positive control) it does. Same ways of switching it on that `folder-gate.mjs` tries are tried here too.
//   node scripts/e2e/p1-06d-isolation.mjs --prod http://localhost:4197 --dev http://localhost:4198
import { chromium } from 'playwright'
import { goToStep, message, openApp, startJourney } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const prod = option('--prod', 'http://localhost:4197')
const dev = option('--dev', 'http://localhost:4198')
const fail = text => { throw new Error(text) }

async function toExport(page, lang) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill('aislamiento')
  await page.getByTestId('journey-next').click()
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  await page.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
  if (!(await page.locator('[data-folder-phase], [data-folder-store-phase]').first().isVisible().catch(() => false))) await page.getByRole('button', { name: message(lang, 'export.title'), exact: true }).first().click()
  await page.locator('[data-folder-phase], [data-folder-store-phase]').first().waitFor({ timeout: 15000 })
}

const lines = []
const browser = await chromium.launch()
try {
  for (const [label, url, expectSection] of [['production', prod, false], ['development (positive control)', dev, true]]) {
    for (const probe of [false, true]) {
      const { page, context } = await openApp(browser, { url: probe ? `${url}?experimental=1&packages=1&folderStore=1` : url, lang: 'en' }, { acceptDownloads: true, noPickers: true })
      if (probe) await context.addInitScript(() => { for (const k of ['experimental', 'packages', 'folderStore', 'unifc.experimental', 'unifc.packages']) { localStorage.setItem(k, '1'); sessionStorage.setItem(k, '1') } })
      const requested = []
      const scripts = []
      page.on('request', r => requested.push(r.url()))
      page.on('response', async r => {
        if (/\.(m?js|ts|tsx)(\?|$)/.test(r.url())) scripts.push(await r.text().catch(() => ''))
      })
      await page.reload()
      await toExport(page, 'en')
      const count = await page.locator('[data-packages-section]').count()
      const chunks = requested.filter(u => /PackagesSection|packagesView|packagesFlow|restorePlan|partialPolicy|locales\/packages/i.test(u))
      const MARKERS = ['unifc-package', 'data-packages-section', 'packages.relink.confirm', 'partial-read-only', 'store-has-different-file']
      const inScripts = MARKERS.filter(marker => scripts.some(body => body.includes(marker)))
      if (expectSection) {
        if (count < 1) fail(`${label}: the packages section is not in the experimental page`)
        if (chunks.length === 0 || inScripts.length < MARKERS.length) fail(`${label}: the positive control does not see the section's code (chunks ${chunks.length}, markers found in scripts: ${inScripts.join(',') || 'none'}): the production check below would mean nothing`)
        lines.push(`${label}${probe ? ' + probes' : ''}: section present (${count}), ${chunks.length} chunk request(s), all ${MARKERS.length} markers found in the scripts served`)
      } else {
        if (count !== 0) fail(`${label}${probe ? ' + probes' : ''}: the packages section is in production (${count})`)
        if (chunks.length) fail(`${label}: a chunk of the packages section was requested: ${chunks.join(', ')}`)
        const body = await page.content()
        if (/unifc-package|data-packages|packages\.relink/.test(body)) fail(`${label}: markers of the section are in the page`)
        if (inScripts.length) fail(`${label}: markers of the section are in the scripts served: ${inScripts.join(', ')}`)
        lines.push(`${label}${probe ? ' + URL/storage probes' : ''}: no section, no chunk requested, none of the ${MARKERS.length} markers in the page or in the ${scripts.length} script(s) served`)
      }
      await page.close()
      await context.close()
    }
  }
} finally {
  await browser.close()
}
console.log(lines.join('\n'))
console.log('isolation: ok')
