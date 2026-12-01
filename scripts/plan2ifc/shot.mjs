// Opens an IFC in the running dev app and saves screenshots. Usage: node shot.mjs <file.ifc> <outPrefix> [url]
import { chromium } from 'playwright'

const [, , ifc, prefix, url = 'http://localhost:5175'] = process.argv
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 850 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
await page.goto(url)
await page.waitForTimeout(1500)
await page.screenshot({ path: `${prefix}-0-home.png` })
const inputs = page.locator('input[type=file][accept=".ifc"]')
console.log('file inputs:', await inputs.count())
await inputs.first().setInputFiles(ifc)
await page.waitForTimeout(6000)
await page.screenshot({ path: `${prefix}-1-after-open.png` })
console.log('errors:', errors.slice(0, 5))
await browser.close()
