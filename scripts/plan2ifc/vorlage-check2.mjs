import { chromium } from 'playwright'
const b = await chromium.launch()
for (const port of [5173]) {
  const p = await b.newPage({ viewport: { width: 1400, height: 850 } })
  await p.goto(`http://localhost:${port}`); await p.waitForTimeout(1500)
  await p.getByRole('button', { name: /Template/ }).first().click(); await p.waitForTimeout(800)
  await p.screenshot({ path: process.argv[2] + `/step2-${port}.png` })
  const txt = (await p.locator('body').innerText()).replace(/\n+/g, ' | ')
  console.log(port, 'paso 2:', txt.slice(0, 230))
  await p.getByTestId('create-template').click().catch(() => console.log(port, 'sin boton create-template'))
  await p.waitForTimeout(2000)
  await p.screenshot({ path: process.argv[2] + `/after-create-${port}.png` })
  console.log(port, 'tras crear plantilla:', (await p.locator('body').innerText()).replace(/\n+/g, ' | ').slice(0, 230)); await p.close()
}
await b.close()
