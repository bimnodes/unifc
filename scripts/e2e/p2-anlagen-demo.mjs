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

// 4-5. + on the Objekt opens the Exemplare panel: quantity 3, one row each, a room for two and "Im Modell" for the third
const ex = name => `${T}-ex-${name}`
await page.getByTestId(`${T}-plus-Wilo Stratos MAXO`).click()
check(await page.getByTestId(ex('panel')).isVisible(), '+ opens the Exemplare panel (no one-click instance)')
check((await count('Wilo Stratos MAXO')) === '0', 'opening the panel creates nothing')
await page.getByTestId(ex('count')).fill('3')
check((await page.locator(`[data-testid^="${T}-ex-newrow-"]`).count()) === 3, 'quantity 3: three separate rows')
await page.getByTestId(ex('room-0')).selectOption('demo:ug-technik')
await page.getByTestId(ex('room-1')).selectOption('demo:eg-buero')
await shot('4-exemplare-panel')
await page.getByTestId(ex('apply')).click()
check((await iconState('Wilo Stratos MAXO')) === 'placed' && (await count('Wilo Stratos MAXO')) === '3', 'applied: green icon, counter 3')
check((await page.getByTestId(`${T}-split-Wilo Stratos MAXO`).innerText()).startsWith('2'), 'separate counters: 2 with room, 1 without')
check((await page.locator(`[data-testid^="${T}-instance-"][data-room=""]`).count()) === 1, 'the Exemplar without a room stays visible under its Objekt')
check((await page.locator(`[data-testid^="${T}-instance-"]`).first().innerText()).includes('001'), 'Exemplar 001 numbering')

// 6. reassign without duplicating: Exemplar 003 goes to 1.OG / Besprechung, the count stays 3
await page.getByTestId(`${T}-plus-Wilo Stratos MAXO`).click()
await page.getByTestId(ex('room-2')).selectOption('demo:og1-besprechung')
await page.getByTestId(ex('apply')).click()
check((await count('Wilo Stratos MAXO')) === '3' && (await page.locator(`[data-testid^="${T}-instance-"][data-room=""]`).count()) === 0, 'reassigned: still 3, none without room')

// reduce the quantity: the panel asks which Exemplar goes, and confirms
await page.getByTestId(`${T}-plus-Wilo Stratos MAXO`).click()
await page.getByTestId(ex('count')).fill('2')
check(await page.getByTestId(ex('pick')).isVisible(), 'reducing: the panel asks which Exemplar to delete (none is chosen for the user)')
check(await page.getByTestId(ex('apply')).isDisabled(), 'reducing: apply stays disabled until the choice is made')
await page.locator(`[data-testid^="${T}-ex-mark-"]`).nth(2).check()
await page.getByTestId(ex('apply')).click()
check(await page.getByTestId(ex('confirm-panel')).isVisible(), 'reducing: the Exemplare to delete are listed for confirmation')
await shot('4b-reduce-confirm')
await page.getByTestId(ex('apply')).click()
check((await count('Wilo Stratos MAXO')) === '2', 'confirmed: counter 2')

// The same instances appear in Projektstruktur, inside their rooms
await page.getByTestId('structure-tab-levels').click()
check((await page.getByTestId('room-instances-demo:ug-technik').count()) === 1, 'Projektstruktur: instance shows inside UG / Technik')
check((await page.getByTestId('room-instances-demo:eg-buero').count()) === 1, 'Projektstruktur: instance shows inside EG / Büro')
await shot('5-rooms')

// 7. delete one from the room: counter back to 1, Objekt intact
await page.getByTestId('room-instances-demo:eg-buero').getByRole('button').first().click()
await page.getByTestId('structure-tab-catalog').click()
check((await count('Wilo Stratos MAXO')) === '1' && (await iconState('Wilo Stratos MAXO')) === 'placed', 'deleted from the room: counter 1, Objekt still there')

// category colour: stable after a reload, shown on the rows below
const colorOf = () => page.getByTestId(`${T}-node-Wasseranlagen`).getAttribute('data-category-color')
const blue = await colorOf()
check(blue === '#0072B2', 'Wasseranlagen is blue')
await page.reload()
await startJourney(page)
await goToStep(page, 'catalog')
const J = 'journey-anlagen-tree'
check((await page.getByTestId(`${J}-node-Wasseranlagen`).getAttribute('data-category-color')) === blue, 'reopened: the category colour is the same')
check((await page.getByTestId(`${J}-count-Wilo Stratos MAXO`).innerText()) === '1', 'reopened: the Exemplar is still there')
await page.getByTestId('journey-next').click()
await page.getByTestId('journey-finish').click()
await page.getByRole('button', { name: 'Struktur' }).first().click()
await page.getByTestId('structure-tab-catalog').click()

// 8. delete the Objekt: warning with the consequences first
await page.getByTestId(`${T}-delete-Wilo Stratos MAXO`).click()
check((await page.getByTestId(`${T}-delete-instances`).innerText()).endsWith('1'), 'delete warning lists 1 affected instance')
await shot('6-delete-warning')
await page.getByTestId(`${T}-delete-confirm`).click()
check((await page.getByTestId(`${T}-node-Wilo Stratos MAXO`).count()) === 0, 'confirmed: Objekt gone')
await page.getByTestId('structure-tab-levels').click()
check((await page.locator('[data-testid^="room-instance-"]').count()) === 0, 'confirmed: no orphan instance left in any room')
console.log('errors:', errors)
await browser.close()
