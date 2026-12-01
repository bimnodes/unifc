import { chromium } from 'playwright'
const [, , ifc, out] = process.argv
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 850 } })
await p.goto('http://localhost:5175'); await p.waitForTimeout(1200)
await p.locator('input[type=file][accept=".ifc"]').first().setInputFiles(ifc); await p.waitForTimeout(6000)
await p.mouse.click(1297, 177); await p.waitForTimeout(1200); await p.mouse.move(900, 500); await p.mouse.down(); await p.mouse.move(820, 470, { steps: 12 }); await p.mouse.up(); await p.mouse.wheel(0, -400); await p.waitForTimeout(1200)
await p.screenshot({ path: out }); await b.close()
