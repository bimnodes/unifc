// Phase 1 of the new-project journey: the whole path from "Create project" to the editor, in the
// three languages, plus keyboard, leaving, the unsaved-work warning and opening existing files.

import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readProjectValues } from '../../src/projectSetup/ifcNative.ts'
import { SETUP_FIELD_IDS } from '../../src/projectSetup/fields.ts'
import { readCatalogFromText } from '../../src/projectSetup/ifcCatalog.ts'
import { readStructureFromText } from '../../src/projectSetup/ifcStructure.ts'
import { makeAll } from './fixtures/make.mjs'
import { STEP_IDS, cases, currentStep, eventually, message, openApp, phases, shot, startJourney } from './lib.mjs'

const NAME = 'Residencial Los Almendros'
const LANGUAGES = ['de', 'en', 'es']

// What the IFC must hold for 2 floors below and 3 above, per language (bottom to top)
const EXPECTED = {
  de: { floors: ['-2. Untergeschoss', '-1. Untergeschoss', 'Erdgeschoss', '1. Obergeschoss', '2. Obergeschoss', '3. Obergeschoss'], site: 'Grundstück', building: 'Gebäude' },
  en: { floors: ['-2. Basement', '-1. Basement', 'Ground floor', '1. Floor', '2. Floor', '3. Floor'], site: 'Site', building: 'Building' },
  es: { floors: ['-2. Sótano', '-1. Sótano', 'Planta baja', '1. Planta', '2. Planta', '3. Planta'], site: 'Parcela', building: 'Edificio' },
}

const ELEVATIONS = [-6, -3, 0, 3, 6, 9]

const fail = text => {
  throw new Error(text)
}

const waitStep = (page, id) => page.locator(`[data-step="${id}"]`).waitFor()
const home = page => page.locator('.home-screen')
const editorButton = (page, lang) => page.getByRole('button', { name: message(lang, 'downloadIfc') })

async function tabTo(page, testIdStart, max = 80) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const id = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '')
    if (id.startsWith(testIdStart)) return id
  }
  return fail(`Tab never reached ${testIdStart}`)
}

// The whole journey in one language, ending with the downloaded IFC read back
async function fullJourney(browser, options, lang, dir) {
  const { page, errors, context } = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })
  const snap = async (n, id) => options.evidence && shot(page, dir, `phase1-${lang}-step-${n}-${id}.png`)

  if ((await home(page).count()) !== 1) fail('The home screen must open first')
  await startJourney(page)

  // 1 name, typed with the keyboard only, Enter goes on
  await snap(1, 'name')
  await page.keyboard.type(NAME)
  // The address is asked on the same screen, in separate boxes
  await page.getByTestId('journey-street').fill('Calle de los Almendros')
  await page.getByTestId('journey-houseNumber').fill('12')
  await page.getByTestId('journey-postalCode').fill('28001')
  await page.getByTestId('journey-city').fill('Madrid')
  await page.getByTestId('journey-country').fill('España')
  await eventually(async () => (await page.getByTestId('journey-map').getAttribute('data-query')) === 'Calle de los Almendros 12, 28001 Madrid, España', 'the map follows the address')
  await page.getByTestId('journey-name').press('Enter')

  // 2 files: nothing to add here, so on
  await waitStep(page, 'files')
  await snap(2, 'files')
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'type')

  // 3 type and 4 use
  await page.getByTestId('journey-type-newBuild').click()
  await snap(3, 'type')
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'use')
  await page.getByTestId('journey-use-residential').click()
  await snap(4, 'use')
  await page.getByTestId('journey-next').click()

  // 5 floors: 2 below and 3 above
  await waitStep(page, 'levels')
  await page.getByTestId('journey-below-more').click()
  await page.getByTestId('journey-below-more').click()
  await page.getByTestId('journey-above-more').click()
  await eventually(async () => (await page.getByTestId('building-preview').getAttribute('data-levels')) === '6', 'six floors in the preview')
  await snap(5, 'levels')
  await page.getByTestId('journey-next').click()

  // 6 team; back keeps the floors counters
  await waitStep(page, 'team')
  await page.getByTestId('journey-back').click()
  await waitStep(page, 'levels')
  if ((await page.getByTestId('journey-below-value').textContent()) !== '2') fail('Back lost the floors counters')
  await page.getByTestId('journey-next').click()

  await waitStep(page, 'team')
  await page.getByTestId('journey-team-client-name').fill('Inmobiliaria Los Almendros S.L.')
  await page.getByTestId('journey-team-client-street').fill('Calle Mayor')
  await page.getByTestId('journey-team-client-houseNumber').fill('1')
  await page.getByTestId('journey-team-client-postalCode').fill('28013')
  await page.getByTestId('journey-team-client-city').fill('Madrid')
  await page.getByTestId('journey-team-client-phone').fill('+34 91 000 00 00')
  await page.getByTestId('journey-team-client-email').fill('info@almendros.example')
  await page.getByTestId('journey-team-client-web').fill('https://almendros.example')
  // The planner comes filled in; the optional panel offers the disciplines, and the lab one gets a phone number
  await page.getByTestId('journey-team-open-planner').click()
  if ((await page.getByTestId('journey-team-planner-name').inputValue()) !== 'IBV Defièbre-Stefan') fail('The planner must come filled in')
  await page.getByTestId('journey-team-open-more').click()
  await page.getByTestId('journey-planner-lab').click()
  await page.getByTestId('journey-team-lab-phone').fill('+34 91 111 11 11')
  await snap(6, 'team')
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'phase')
  // The first phase is selected from the start; choosing another moves the choice
  if ((await page.getByTestId('journey-phase-lp0').getAttribute('aria-pressed')) !== 'true') fail('The first phase (0) must be selected by default')
  await page.getByTestId('journey-phase-lp2').click()
  await snap(7, 'phase')
  await page.getByTestId('journey-next').click()

  // 8 catalog: a subgroup with all its services, and a whole group
  await waitStep(page, 'catalog')
  // Every node folds and ends in a square: 400 and the groups too
  await page.getByTestId('journey-catalog-fold-400').click()
  await page.getByTestId('journey-catalog-fold-400').click()
  await page.getByTestId('journey-catalog-fold-410').click()
  await page.getByTestId('journey-catalog-box-410.1').click()
  await page.getByTestId('journey-catalog-box-430').click()
  if ((await page.getByTestId('journey-catalog-box-410.1').getAttribute('aria-checked')) !== 'true') fail('A ticked subgroup must show its tick')
  if ((await page.getByTestId('journey-catalog-box-410').getAttribute('aria-checked')) !== 'mixed') fail('A group with part of its lines ticked must show the dash')
  if ((await page.getByTestId('journey-catalog-box-420').getAttribute('aria-checked')) !== 'false') fail('Nothing ticked: grey square')
  await eventually(async () => Number.parseInt(await page.getByTestId('journey-catalog-count').textContent(), 10) > 20, 'the lines ticked are counted')
  await snap(8, 'catalog')
  await page.getByTestId('journey-next').click()

  // 9 summary
  await waitStep(page, 'summary')
  const summary = await page.getByTestId('journey-summary').textContent()
  for (const text of [NAME, 'Calle de los Almendros 12', 'Inmobiliaria Los Almendros S.L.']) {
    if (!summary.includes(text)) fail(`The summary lacks "${text}"`)
  }
  await snap(9, 'summary')
  await page.getByTestId('journey-finish').click()

  // The editor opens on the new project
  await editorButton(page, lang).waitFor({ timeout: 30000 })
  const title = await page.locator('header').first().innerText()
  if (!title.includes(NAME)) fail(`The editor title lacks the project name: ${title.slice(0, 80)}`)
  await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'the loading notice goes away', 30000)

  // Structure lists the six floors
  await page.getByText(message(lang, 'structure.title'), { exact: true }).first().click()
  await eventually(async () => {
    const body = await page.locator('body').innerText()
    return EXPECTED[lang].floors.every(name => body.includes(name))
  }, `Structure lists ${EXPECTED[lang].floors.join(', ')}`)
  if (options.evidence) await shot(page, dir, `phase1-${lang}-editor.png`)

  // The catalog is in Structure too (its own tab), with what was ticked, and it can be changed from there
  await page.getByTestId('structure-tab-catalog').click()
  if ((await page.getByTestId('structure-catalog-tree-box-430').getAttribute('aria-checked')) !== 'true') fail('Structure must show the ticked group')
  if ((await page.getByTestId('structure-catalog-tree-box-470').getAttribute('aria-checked')) !== 'false') fail('Structure must show the rest as not ticked')
  await page.getByTestId('structure-catalog-tree-box-470').click()
  if ((await page.getByTestId('structure-catalog-tree-box-470').getAttribute('aria-checked')) !== 'true') fail('Ticking in Structure must show the tick')

  // What was answered is unsaved work: going back asks first, and staying keeps the editor
  let asked = null
  page.once('dialog', async dialog => {
    asked = dialog.message()
    await dialog.dismiss()
  })
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await eventually(async () => asked !== null, 'the unsaved-work question')
  if (asked !== message(lang, 'unsavedConfirm')) fail(`Unexpected question: ${asked}`)
  if ((await editorButton(page, lang).count()) !== 1) fail('Staying must keep the editor open')

  // Download, and read the file back
  const [download] = await Promise.all([page.waitForEvent('download'), editorButton(page, lang).click()])
  const path = join(await mkdtemp(join(tmpdir(), 'unifc-journey-')), download.suggestedFilename())
  await download.saveAs(path)
  const text = await readFile(path, 'utf8')

  // Team: organisation with role and addresses, assigned to the project; catalog: nested groups
  for (const needle of ['IFCACTORROLE(.CLIENT.', "IFCACTORROLE(.USERDEFINED.,'Laborplanung'", 'IFCPOSTALADDRESS', 'IFCTELECOMADDRESS', 'IFCRELASSIGNSTOACTOR', 'IFCRELASSIGNSTOGROUP']) {
    if (!text.includes(needle)) fail(`The IFC lacks ${needle}`)
  }
  const catalog = readCatalogFromText(text)
  if (catalog.length !== 1 || catalog[0].children.map(group => group.name).join() !== '410 Abwasser-, Wasser- und Gasanlagen,430 Lüftung- und Klimatechnik,470 Nutzungsspezifische und verfahrenstechnische Anlagen') {
    fail('The catalog was not written as the user ticked it')
  }

  const project = readStructureFromText(text)[0]
  if (project?.name !== NAME) fail(`The IFC project is called "${project?.name}"`)
  const site = project.children[0]
  const building = site.children[0]
  if (site.name !== EXPECTED[lang].site || building.name !== EXPECTED[lang].building) fail(`Site and building are "${site.name}" and "${building.name}"`)
  const floors = building.children
  if (floors.map(floor => floor.name).join() !== EXPECTED[lang].floors.join()) fail(`Floors are ${floors.map(floor => floor.name).join(', ')}`)
  if (floors.map(floor => floor.elevation).join() !== ELEVATIONS.join()) fail(`Elevations are ${floors.map(floor => floor.elevation).join(', ')}`)

  const values = readProjectValues(new TextEncoder().encode(text), SETUP_FIELD_IDS)
  const wanted = {
    projectName: NAME,
    projectType: 'newBuild',
    buildingUse: 'residential',
    street: 'Calle de los Almendros 12',
    postalCity: '28001 Madrid',
    stateCountry: 'España',
    client: 'Inmobiliaria Los Almendros S.L.',
    hoaiPhase: 'lp2',
    projectLanguage: lang,
  }
  for (const [id, value] of Object.entries(wanted)) {
    if (values[id] !== value) fail(`The IFC holds ${id} = "${values[id]}", expected "${value}"`)
  }

  // Saved: leaving no longer asks
  let askedAgain = false
  page.on('dialog', async dialog => {
    askedAgain = true
    await dialog.dismiss()
  })
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await home(page).waitFor()
  if (askedAgain) fail('After saving, leaving must not ask again')

  await context.close()
  console.log(`journey ${lang}: ok`)
  return errors
}

// Only the keyboard: Enter on the name, Tab to the buttons, a card chosen with Space
async function keyboardJourney(browser, options) {
  const lang = 'en'
  const { page, errors, context } = await openApp(browser, { ...options, lang })
  await startJourney(page)

  await page.keyboard.type(NAME)
  await page.keyboard.press('Enter')
  await waitStep(page, 'files')
  await tabTo(page, 'journey-next')
  await page.keyboard.press('Enter')
  await waitStep(page, 'type')

  await tabTo(page, 'journey-type-newBuild')
  await page.keyboard.press('Space')
  if ((await page.locator('[data-testid^="journey-type-"][aria-pressed="true"]').count()) !== 1) fail('A card could not be chosen with Space')

  for (let guard = 0; guard < 10; guard++) {
    const step = await currentStep(page)
    if (step === 'summary') break
    await tabTo(page, 'journey-next')
    await page.keyboard.press('Enter')
    await eventually(async () => (await currentStep(page)) !== step, `leave step ${step} with the keyboard`)
  }

  await tabTo(page, 'journey-finish')
  await page.keyboard.press('Enter')
  await editorButton(page, lang).waitFor({ timeout: 30000 })

  await context.close()
  console.log('keyboard: ok')
  return errors
}

// Leaving: nothing to lose leaves at once; with answers it asks, and leaving creates nothing
async function exitJourney(browser, options) {
  const lang = 'en'
  const { page, errors, context } = await openApp(browser, { ...options, lang })

  await startJourney(page)
  await page.getByTestId('journey-close').click()
  await home(page).waitFor()
  if ((await page.getByRole('dialog').count()) !== 0) fail('With nothing answered, leaving must not ask')

  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-close').click()
  await page.getByRole('dialog').waitFor()
  await page.getByTestId('journey-dialog-confirm').click()
  await home(page).waitFor()
  if ((await editorButton(page, lang).count()) !== 0) fail('Leaving must not open the editor')

  // And what was answered is gone: a new journey starts empty
  await startJourney(page)
  if ((await page.getByTestId('journey-name').inputValue()) !== '') fail('A new journey must start empty')

  await context.close()
  console.log('exit: ok')
  return errors
}

// Existing files open as before: no journey, no stuck loading notice
async function regression(browser, options) {
  const lang = 'en'
  const dir = await mkdtemp(join(tmpdir(), 'unifc-regression-'))
  const files = await makeAll(dir, { big: true })
  const errors = []

  // An existing file opened right after a journey is not unsaved work: leaving it must not ask
  {
    const app = await openApp(browser, { ...options, lang }, { noPickers: true })
    await startJourney(app.page)
    await app.page.getByTestId('journey-name').fill(NAME)
    await app.page.getByTestId('journey-next').click()
    for (let guard = 0; guard < 10 && (await currentStep(app.page)) !== 'summary'; guard++) await app.page.getByTestId('journey-skip').click()
    await app.page.getByTestId('journey-finish').click()
    await editorButton(app.page, lang).waitFor({ timeout: 30000 })

    app.page.once('dialog', dialog => dialog.accept())
    await app.page.getByRole('button', { name: message(lang, 'backHome') }).click()
    await home(app.page).waitFor()

    await app.page.setInputFiles('input[type=file]', files.ifc5)
    await editorButton(app.page, lang).waitFor({ timeout: 60000 })
    let asked = false
    app.page.on('dialog', dialog => {
      asked = true
      dialog.dismiss()
    })
    await app.page.getByRole('button', { name: message(lang, 'backHome') }).click()
    await home(app.page).waitFor()
    if (asked) fail('A file opened after a journey must not inherit its unsaved state')

    errors.push(...app.errors)
    await app.context.close()
    console.log('regression after-journey: ok')
  }

  for (const [name, file] of [['small', files.ifc5], ['huge', files.big]]) {
    const app = await openApp(browser, { ...options, lang })
    await app.page.setInputFiles('input[type=file]', file)
    await editorButton(app.page, lang).waitFor({ timeout: 60000 })
    if ((await app.page.locator('.journey').count()) !== 0) fail(`Opening a ${name} file must not show the journey`)

    if (name === 'huge') {
      // The huge file builds its view in the background and ends read-only
      await eventually(
        async () => ((await app.page.locator('[role=status]').last().textContent().catch(() => '')) ?? '') === message(lang, 'hugeFileNoSave'),
        'the huge file finishes building',
        120000
      )
    } else {
      await eventually(async () => (await app.page.locator('.progress-overlay').count()) === 0, 'the small file finishes loading', 30000)
      if ((await app.page.locator('canvas').count()) < 1) fail('The viewer must draw')
    }

    errors.push(...app.errors)
    await app.context.close()
    console.log(`regression ${name}: ok`)
  }

  return errors
}

const runLanguages = async ({ browser, options, dir }) => {
  const errors = []
  const wanted = options.langExplicit ? [options.lang] : LANGUAGES
  for (const lang of wanted) errors.push(...(await fullJourney(browser, options, lang, dir)))
  return errors
}

// A file that already lives somewhere is saved in place, without asking: the dialog opens once (first save of a
// new project) and never again. The browser's file dialog is replaced by one that counts its calls.
async function saveInPlace(browser, options) {
  const lang = 'en'
  const { page, errors, context } = await openApp(browser, { ...options, lang })
  await page.evaluate(() => {
    window.__calls = { dialog: 0, writes: 0 }
    window.showSaveFilePicker = async options => {
      window.__calls.dialog++
      return {
        name: options.suggestedName,
        getFile: async () => new File([], options.suggestedName),
        createWritable: async () => ({ write: async () => window.__calls.writes++, close: async () => {} }),
      }
    }
  })

  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  for (let guard = 0; guard < 10 && (await currentStep(page)) !== 'summary'; guard++) await page.getByTestId('journey-skip').click()
  await page.getByTestId('journey-finish').click()
  await editorButton(page, lang).waitFor({ timeout: 30000 })

  await editorButton(page, lang).click()
  await eventually(async () => (await page.evaluate(() => window.__calls.writes)) === 1, 'the first save writes the file')

  // More work, saved again: no dialog, no question
  await page.getByText(message(lang, 'structure.title'), { exact: true }).first().click()
  await page.getByTestId('structure-tab-catalog').click()
  await page.getByTestId('structure-catalog-tree-box-470').click()
  await editorButton(page, lang).click()
  await eventually(async () => (await page.evaluate(() => window.__calls.writes)) === 2, 'the second save writes the same file')
  const calls = await page.evaluate(() => window.__calls)
  if (calls.dialog !== 1) fail(`The save dialog must open once, it opened ${calls.dialog} times`)
  if ((await page.getByRole('dialog').count()) !== 0) fail('Saving a file that already lives somewhere must not ask anything')
  if ((await page.getByTestId('save-as').count()) !== 1) fail('"Save as" stays available as its own button')

  await context.close()
  console.log('save-in-place: ok')
  return errors
}

cases['1:journey'] = runLanguages
cases['1:save-in-place'] = ({ browser, options }) => saveInPlace(browser, options)
cases['1:keyboard'] = ({ browser, options }) => keyboardJourney(browser, options)
cases['1:exit'] = ({ browser, options }) => exitJourney(browser, options)
cases['1:regression'] = ({ browser, options }) => regression(browser, options)

phases['1'] = async ctx => [
  ...(await runLanguages(ctx)),
  ...(await keyboardJourney(ctx.browser, ctx.options)),
  ...(await exitJourney(ctx.browser, ctx.options)),
  ...(await saveInPlace(ctx.browser, ctx.options)),
  ...(await regression(ctx.browser, ctx.options)),
]

export { STEP_IDS, regression, NAME }
