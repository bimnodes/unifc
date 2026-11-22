// P1-05d · D-6 — the Structure panel tells the person which catalog lines the file keeps although they are not ticked. Drives the real app (Playwright).
//
//   node scripts/e2e/retained-notice.mjs [--url http://localhost:5173]      (a production build served with `vite preview` works too)
//
// Two files are opened from Home: a plain one (no notice) and one in which a third-party relation refers to a catalog group that was then unticked, so the writer retired it. The
// notice must show in DE, EN and ES, name the line, and go away when that line is ticked again. Exit 0 = every check passed · 1 = a check failed.

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { resolveCatalogRef } from '../../src/newProject/catalog/catalogIds.ts'
import { generateProjectIfc } from '../../src/newProject/generateProjectIfc.ts'
import { build } from '../../src/newProject/levels.ts'
import { writeCatalog } from '../../src/projectSetup/ifcCatalogWrite.ts'
import { str } from '../../src/projectSetup/ifcNative.ts'
import { decodeBytes, encodeText } from '../../src/projectSetup/ifcSetup.ts'
import { entities } from '../../src/projectSetup/ifcStructure.ts'
import { eventually, message } from './lib.mjs'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:5173'

const make = catalog => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog }))
const plain = writeCatalog(make([]), ['410.0.1', '430.4.3'])
// Something outside the catalog refers to the group of 430.4.3; then the choice drops it, so the writer retires it instead of deleting it
const step = entities(decodeBytes(plain), 'IFCGROUP').find(group => resolveCatalogRef(str(group.args[3])) === '430.4.3').id
const referenced = decodeBytes(plain).replace(
  /ENDSEC;\s*END-ISO/,
  `#9001=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);\n#9002=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#9001),$,#${step});\nENDSEC;\nEND-ISO`
)
const retained = writeCatalog(encodeText(referenced), ['410.0.1'])

const problems = []
const expect = (ok, what) => {
  if (!ok) problems.push(what)
  console.log((ok ? 'ok   ' : 'FAIL ') + what)
}

async function openFile(browser, lang, bytes) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 850 } })
  await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
  const page = await context.newPage()
  page.on('pageerror', error => problems.push('page error: ' + String(error).slice(0, 200)))
  await page.goto(url)
  const dir = await mkdtemp(join(tmpdir(), 'unifc-ret-'))
  const path = join(dir, 'retained.ifc')
  await writeFile(path, bytes)
  await eventually(async () => (await page.locator('input[type=file]').count()) > 0, 'home is showing', 10000)
  await page.setInputFiles('input[type=file]', path)
  await page.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 30000 })
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'loaded', 30000)
  await rm(dir, { recursive: true, force: true })
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator('button.ps-icon[aria-label="' + message(lang, 'structure.title') + '"]').click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
  await page.getByTestId('structure-tab-catalog').click()
  return { context, page }
}

const browser = await chromium.launch()
try {
  for (const lang of ['de', 'en', 'es']) {
    {
      const { context, page } = await openFile(browser, lang, plain)
      expect((await page.getByTestId('structure-catalog-retained').count()) === 0, lang + ': no notice for a file with nothing retained')
      await context.close()
    }
    {
      const { context, page } = await openFile(browser, lang, retained)
      const note = page.getByTestId('structure-catalog-retained')
      await note.waitFor({ timeout: 10000 })
      const text = (await note.textContent()) ?? ''
      const template = message(lang, 'structure.catalogRetained').split('{names}')[0]
      expect(text.startsWith(template) && text.length > template.length && !text.includes('{names}'), lang + ': the notice shows in its language and names the line (' + text.slice(template.length, template.length + 40) + ')')
      // Ticked again: it is not retained any more
      await page.getByTestId('structure-catalog-tree-box-430').click()
      expect((await page.getByTestId('structure-catalog-retained').count()) === 0, lang + ': the notice goes away when the line is ticked again')
      await context.close()
    }
  }
} finally {
  await browser.close()
}
console.log(problems.length === 0 ? '\nretained-notice: all checks passed' : '\nretained-notice: ' + problems.length + ' problem(s)')
process.exit(problems.length === 0 ? 0 : 1)
