// Smoke test of the P1-04e development harness in real browsers (it cannot drive the real folder picker: that is the manual session).
// It checks that the page loads on the development server without errors, that the controller answers with the real IndexedDB registry, that the
// browser without a picker is reported as such, and (with --prod <url>) that a production build does not serve the harness at all.
// Usage: node scripts/e2e/harness-smoke.mjs --url http://localhost:5199 [--prod http://localhost:4173] --out <evidence dir>
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, firefox } from 'playwright'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const prod = option('--prod', null)
const out = option('--out', '02-DOCS/wiki/sdd/evidence/p1-04e-3-controller')

const results = []
let failed = false
const check = (name, condition, detail = '') => {
  results.push({ name, ok: Boolean(condition), detail })
  if (!condition) failed = true
}

for (const [name, type] of [['Chromium', chromium], ['Firefox', firefox]]) {
  let browser
  try {
    browser = await type.launch()
  } catch (error) {
    results.push({ name: `${name}: browser available`, ok: false, detail: String(error).split('\n')[0] })
    failed = true
    continue
  }
  const page = await (await browser.newContext()).newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  await page.goto(`${url}/harness/p1-04e.html`)
  await page.waitForSelector('button')
  const buttons = await page.locator('button').count()
  check(`${name}: the harness page loads with its controls`, buttons >= 15, `${buttons} buttons`)

  await page.getByRole('button', { name: 'Open (after reload or restart)' }).click()
  await page.getByRole('button', { name: 'Show clientId' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('< Show clientId'), null, { timeout: 15000 })
  const body = await page.evaluate(() => document.body.innerText)
  check(`${name}: the controller answers (registry on IndexedDB, nothing bound yet)`, /"phase": "(idle|unsupported)"/.test(body), body.match(/"phase": "[a-z-]+"/)?.[0])
  check(`${name}: a clientId of 128 bits is created in IndexedDB`, /"value": "[0-9a-f]{32}"/.test(body))
  check(`${name}: the registry is the real IndexedDB (durable)`, /"kind": "indexeddb"/.test(body) && /"durable": true/.test(body))
  const hasPicker = await page.evaluate(() => typeof window.showDirectoryPicker === 'function')
  check(`${name}: the picker is ${hasPicker ? 'available' : 'absent'} and the state says so`, hasPicker ? /"picker": true/.test(body) : /"phase": "unsupported"/.test(body) || /"picker": false/.test(body))
  // A choose on a browser without picker is refused without opening anything
  if (!hasPicker) {
    await page.getByRole('button', { name: 'Choose folder (real picker)' }).click()
    await page.waitForFunction(() => document.body.innerText.includes('< Choose folder (real picker)'), null, { timeout: 15000 })
    check(`${name}: choosing without a picker is refused ("unsupported")`, (await page.evaluate(() => document.body.innerText)).includes('"status": "unsupported"'))
  }
  // A project without GlobalId is not bound
  await page.locator('input').first().fill('')
  await page.getByRole('button', { name: 'Open (after reload or restart)' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('"no-project"'), null, { timeout: 15000 })
  check(`${name}: a project without GlobalId is "no-project"`, true)
  check(`${name}: no console or page errors`, errors.length === 0, errors.join(' | ').slice(0, 300))
  await browser.close()
}

if (prod) {
  const response = await fetch(`${prod}/harness/p1-04e.html`).catch(() => null)
  const body = response ? await response.text() : ''
  check('production build: the harness page is not served (the index.html fallback has no harness)', !/UniFC P1-04e harness/.test(body) && !/p1-04e\.ts/.test(body), response ? `HTTP ${response.status}` : 'no response')
  const asset = await fetch(`${prod}/harness/p1-04e.ts`).catch(() => null)
  const assetBody = asset ? await asset.text() : ''
  check('production build: the harness script is not served', !/createFolderBinding/.test(assetBody))
}

await mkdir(out, { recursive: true })
await writeFile(join(out, 'harness-smoke.json'), `${JSON.stringify(results, null, 2)}\n`)
for (const item of results) console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.detail ? ` — ${item.detail}` : ''}`)
console.log(failed ? 'FAILED' : 'OK')
process.exitCode = failed ? 1 : 0
