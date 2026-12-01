import { chromium } from 'playwright'
const b = await chromium.launch()
for (const port of [5175, 5199]) {
  const p = await b.newPage({ viewport: { width: 1400, height: 850 } })
  await p.goto(`http://localhost:${port}`); await p.waitForTimeout(1500)
  const t = p.getByTestId('create-template')
  if (!(await t.count())) { // first screen: choose project or Vorlage
    console.log(port, 'create-template aun no visible; textos:', (await p.locator('body').innerText()).slice(0, 200).replace(/\n/g, ' | '))
  }
  const cards = await p.locator('button, [role=button]').allInnerTexts()
  console.log(port, 'botones:', cards.map(s => s.replace(/\n/g, ' ')).slice(0, 8))
  await p.screenshot({ path: process.argv[2] + `/home-${port}.png` }); await p.close()
}
await b.close()
