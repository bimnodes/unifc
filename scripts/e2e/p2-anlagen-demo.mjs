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
const act = async (name, key) => { await page.getByTestId(`${T}-menu-${name}`).click(); await page.getByTestId(`${T}-menu-${name}-${key}`).click() }
const iconState = name => page.getByTestId(`${T}-family-icon-${name}`).getAttribute('data-state')

// 2-3. Wasseranlagen > Trinkwasseranlage 01 > Verteilnetz exists (from the Vorlage); add a pump family
await act('Verteilnetz', 'add-family')
await page.getByTestId('anl-name-input').fill('Wilo Stratos MAXO')
await page.getByTestId('anl-class-select').selectOption('IfcPumpType')
await page.getByTestId('anl-add-confirm').click()
check((await iconState('Wilo Stratos MAXO')) === 'empty' && (await count('Wilo Stratos MAXO')) === '0', 'family added: grey icon, counter 0')
await shot('3-family')

// 4-5. + on the Objekt opens the Exemplare panel: quantity 3, one row each, a room for two and "Im Modell" for the third
const ex = name => `${T}-ex-${name}`
await act('Wilo Stratos MAXO', 'exemplare')
check(await page.getByTestId(ex('panel')).isVisible(), '+ opens the Exemplare panel (no one-click instance)')
check((await count('Wilo Stratos MAXO')) === '0', 'opening the panel creates nothing')
await page.getByTestId(ex('count')).fill('3')
check((await page.locator(`[data-testid^="${T}-ex-newrow-"]`).count()) === 3, 'quantity 3: three separate rows')
await page.getByTestId(ex('room-0')).selectOption('demo:ug-technik')
await page.getByTestId(ex('room-1')).selectOption('demo:eg-buero')
await shot('4-exemplare-panel')
await page.getByTestId(ex('apply')).click()
check((await iconState('Wilo Stratos MAXO')) === 'placed' && (await count('Wilo Stratos MAXO')) === '3', 'applied: green icon, counter 3')
check((await page.locator(`[data-testid^="${T}-instance-"][data-placement="pending"]`).count()) === 1, 'the third Exemplar is "noch nicht zugeordnet" (the default for a new row)')
check((await page.locator(`[data-testid^="${T}-instance-"][data-room=""]`).count()) === 1, 'the Exemplar without a room stays visible under its Objekt')
check((await page.locator(`[data-testid^="${T}-instance-"]`).first().innerText()).includes('001'), 'Exemplar 001 numbering')

// the Exemplar can also be put "Im Modell" (no room) as a separate choice
await act('Wilo Stratos MAXO', 'exemplare')
check((await page.getByTestId(ex('room-2')).locator('option').allInnerTexts()).slice(0, 2).join('|') === 'Noch nicht zugeordnet|Im Modell (ohne Raumzuordnung)', 'options: noch nicht zugeordnet, Im Modell, then the rooms')
check((await page.getByTestId(ex('panel')).innerText()).includes('Demo-Räume') === false && (await page.getByTestId(ex('panel')).innerText()).includes('gesamt') === false, 'no demo-rooms note and no totals line in the panel')
await page.getByTestId(ex('room-2')).selectOption('')
await page.getByTestId(ex('apply')).click()
check((await page.locator(`[data-testid^="${T}-instance-"][data-placement="model"]`).count()) === 1, 'one Exemplar is Im Modell (no room)')

// 6. reassign without duplicating: Exemplar 003 goes to 1.OG / Besprechung, the count stays 3
await act('Wilo Stratos MAXO', 'exemplare')
await page.getByTestId(ex('room-2')).selectOption('demo:og1-besprechung')
await page.getByTestId(ex('apply')).click()
check((await count('Wilo Stratos MAXO')) === '3' && (await page.locator(`[data-testid^="${T}-instance-"][data-room=""]`).count()) === 0, 'reassigned: still 3, none without room')

// the stepper: minus on the left, plus on the right of the number
await act('Wilo Stratos MAXO', 'exemplare')
await page.getByTestId(ex('plus')).click()
check((await page.getByTestId(ex('count')).inputValue()) === '4', 'stepper + raises the quantity')
await page.getByTestId(ex('minus')).click()
check((await page.getByTestId(ex('count')).inputValue()) === '3', 'stepper - lowers it again')
await page.getByRole('button', { name: 'Schließen' }).click()

// reduce the quantity: the panel asks which Exemplar goes, and confirms
await act('Wilo Stratos MAXO', 'exemplare')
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

// the number rectangles: typed segment is inherited by what is below; duplicate beside the original
const codeOf = name => page.getByTestId(`${T}-code-${name}`).inputValue()
check((await codeOf('Wasseranlagen')) === '1' && (await codeOf('Wilo Stratos MAXO')) === '1', 'automatic numbers by position')
await page.getByTestId(`${T}-code-Wasseranlagen`).fill('410')
await page.getByTestId(`${T}-code-Wasseranlagen`).press('Enter')
check((await page.getByTestId(`${T}-node-Wilo Stratos MAXO`).locator('.anl-code-prefix').first().innerText()).startsWith('410.'), 'below it takes the typed 410 as prefix')
await act('Verteilnetz', 'duplicate')
check((await page.getByTestId(`${T}-node-Verteilnetz (Kopie)`).count()) === 1, 'duplicate: Untergruppe copy beside the original')
check((await page.getByTestId(`${T}-count-Wilo Stratos MAXO`).count()) === 2, 'duplicate: the Objekt inside is copied (without Exemplare)')
await act('Verteilnetz (Kopie)', 'delete')
await page.getByTestId(`${T}-delete-confirm`).click()

// 8. delete the Objekt: warning with the consequences first
await act('Wilo Stratos MAXO', 'delete')
check((await page.getByTestId(`${T}-delete-instances`).innerText()).endsWith('1'), 'delete warning lists 1 affected instance')
await shot('6-delete-warning')
await page.getByTestId(`${T}-delete-confirm`).click()
check((await page.getByTestId(`${T}-node-Wilo Stratos MAXO`).count()) === 0, 'confirmed: Objekt gone')
await page.getByTestId('structure-tab-levels').click()
check((await page.locator('[data-testid^="room-instance-"]').count()) === 0, 'confirmed: no orphan instance left in any room')
console.log('errors:', errors)
await browser.close()
