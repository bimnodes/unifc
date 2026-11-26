// P2.0 prototype: walks the owner's first demonstration in the real app (needs `npm run dev:p2` running on port 5199).
//   node scripts/e2e/p2-anlagen-demo.mjs [--url http://localhost:5199/] [--shots <dir>]
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { goToStep, openApp, startJourney } from './lib.mjs'

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
const url = arg('--url') ?? 'http://localhost:5199/'
const shots = arg('--shots')
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch()
const { page, errors } = await openApp(browser, { url, lang: 'de' })
const check = (cond, what) => { if (!cond) throw new Error(`FAIL: ${what}`); console.log(`ok  ${what}`) }
const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png` })

await startJourney(page)
await goToStep(page, 'catalog')
check(await page.getByTestId('journey-anlagen').isVisible(), 'wizard step shows Anlagenstruktur (not Kostengruppen)')
check((await page.getByTestId('journey-catalog-count').count()) === 0, 'no Kostengruppe counter in the wizard')
check(await page.getByTestId('journey-anlagen-tree-node-Verteilnetz').isVisible(), 'Vorlage: Wasseranlagen > Trinkwasseranlage 01 > Verteilnetz present')
await shot('1-wizard')
await page.getByTestId('journey-next').click()
await page.getByTestId('journey-finish').click()
await page.getByRole('button', { name: 'Struktur' }).first().click()
check((await page.getByTestId('structure-tab-catalog').innerText()) === 'Anlagenstruktur', 'viewer: the Kostengruppen tab is now Anlagenstruktur')
await page.getByTestId('structure-tab-catalog').click()
const T = 'anlagen'
const count = name => page.getByTestId(`${T}-count-${name}`).innerText()
const iconState = name => page.getByTestId(`${T}-family-icon-${name}`).getAttribute('data-state')

// 2-3. Wasseranlagen > Trinkwasseranlage 01 > Verteilnetz exists (from the Vorlage); add a pump family
await page.getByTestId(`${T}-plus-Verteilnetz`).click()
await page.getByTestId(`${T}-plus-Verteilnetz-family`).click()
await page.getByTestId('anl-name-input').fill('Wilo Stratos MAXO')
await page.getByTestId('anl-class-select').selectOption('IfcPump')
await page.getByTestId('anl-add-confirm').click()
check((await iconState('Wilo Stratos MAXO')) === 'empty' && (await count('Wilo Stratos MAXO')) === '0', 'family added: grey icon, counter 0')
await shot('3-family')

// 4-5. + on the family, pick UG / Technik
await page.getByTestId(`${T}-plus-Wilo Stratos MAXO`).click()
await shot('4-room-picker')
await page.getByTestId(`${T}-room-demo:ug-technik`).click()
check((await iconState('Wilo Stratos MAXO')) === 'placed' && (await count('Wilo Stratos MAXO')) === '1', 'instance placed: green icon, counter 1')

// 6. second instance in another room
await page.getByTestId(`${T}-plus-Wilo Stratos MAXO`).click()
await page.getByTestId(`${T}-room-demo:eg-buero`).click()
check((await count('Wilo Stratos MAXO')) === '2', 'second room: counter 2')

// The same instances appear in Projektstruktur, inside their rooms
await page.getByTestId('structure-tab-levels').click()
check((await page.getByTestId('room-instances-demo:ug-technik').count()) === 1, 'Projektstruktur: instance shows inside UG / Technik')
check((await page.getByTestId('room-instances-demo:eg-buero').count()) === 1, 'Projektstruktur: instance shows inside EG / Büro')
await shot('5-rooms')

// 7. delete one from the room: counter back to 1, family intact
await page.getByTestId('room-instances-demo:eg-buero').getByRole('button').first().click()
await page.getByTestId('structure-tab-catalog').click()
check((await count('Wilo Stratos MAXO')) === '1' && (await iconState('Wilo Stratos MAXO')) === 'placed', 'deleted from the room: counter 1, family still there')

// 8. delete the family: warning with the consequences first
await page.getByTestId(`${T}-delete-Wilo Stratos MAXO`).click()
check((await page.getByTestId(`${T}-delete-instances`).innerText()).endsWith('1'), 'delete warning lists 1 affected instance')
check((await page.getByTestId(`${T}-delete-rooms`).innerText()).includes('UG / Technik'), 'delete warning names the affected room')
await shot('6-delete-warning')
await page.getByTestId(`${T}-delete-confirm`).click()
check((await page.getByTestId(`${T}-node-Wilo Stratos MAXO`).count()) === 0, 'confirmed: family gone')
await page.getByTestId('structure-tab-levels').click()
check((await page.locator('[data-testid^="room-instance-"]').count()) === 0, 'confirmed: no orphan instance left in any room')
console.log('errors:', errors)
await browser.close()
