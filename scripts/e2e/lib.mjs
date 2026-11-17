// Shared pieces of the new-project journey checks: the browser, the steps, what each screen must do.
// The command line is new-project-journey.mjs; each phase registers its checks from its own file.

import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
export const EVIDENCE_DIR = resolve(HERE, '../../02-DOCS/wiki/sdd/evidence/new-project-journey')
export const ROOT = resolve(HERE, '../..')

// Step numbers are those of the approved sketch and never change, even while a screen is missing
export const STEP_IDS = { 1: 'name', 2: 'files', 3: 'type', 4: 'use', 5: 'levels', 6: 'team', 7: 'phase', 8: 'catalog', 9: 'summary' }
const ORDER = Object.values(STEP_IDS)

// Phases and cases register themselves here as their screens are built
export const phases = {}
export const cases = {}

// Console errors that are known and harmless, written down so they are not silently ignored:
// the IFC loader cannot build a mesh from a model with no geometry (every new project), and the
// editor shows its empty grid instead
// The files screen logs the file it could not read, and shows the message: that case is tested on purpose
const KNOWN_ERRORS = [
  /Failed to load IFC: TypeError: Cannot read properties of undefined \(reading 'index'\)[\s\S]*mergeBufferGeometries/,
  /^Could not read the IFC: Error: Not an IFC file/,
  // The DWG of the file tests is a stand-in, not a drawing: it is listed and attached, and cannot be drawn
  /^Could not draw a plan: Error: (Not a readable DWG|The DWG has nothing to draw)/,
]
const isKnown = text => KNOWN_ERRORS.some(pattern => pattern.test(text))

// A browser with the language preset, that remembers every console error
export async function openApp(browser, { url, lang }, { viewport = { width: 1400, height: 850 }, acceptDownloads = false, noPickers = false } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads })
  await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
  // Without the file pickers the app saves with an ordinary download, which a test can catch
  if (noPickers) await context.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error).slice(0, 300)))
  page.on('console', message => {
    if (message.type() === 'error' && !isKnown(message.text())) errors.push(message.text().slice(0, 300))
  })

  await page.goto(url)
  return { page, errors, context }
}

export const currentStep = page => page.locator('[data-step]').first().getAttribute('data-step')

export async function startJourney(page) {
  await page.getByRole('button').filter({ has: page.locator('.card-icon') }).first().click()
  await page.locator('[data-step="name"]').waitFor()
}

// The text of an interface key in a language, from the translation files themselves
export const message = (lang, key) => JSON.parse(readFileSync(join(ROOT, 'src/locales', `${lang}.json`), 'utf8'))[key]

// Moves forward (typing the name when it is asked) until the wanted step is showing
export async function goToStep(page, id, name = 'Residencial Los Almendros') {
  for (let guard = 0; guard < 12; guard++) {
    const now = await currentStep(page)
    if (now === id) return

    if (ORDER.indexOf(now) > ORDER.indexOf(id)) throw new Error(`Already past step ${id} (on ${now})`)

    if (now === 'name') {
      await page.getByTestId('journey-name').fill(name)
      await page.getByTestId('journey-next').click()
    } else {
      await page.getByTestId('journey-skip').click()
    }
  }

  throw new Error(`Could not reach step ${id}`)
}

// Polls until a condition holds (the preview redraws a moment after the state changes)
export async function eventually(check, what, timeout = 5000) {
  const start = Date.now()
  let last

  while (Date.now() - start < timeout) {
    try {
      last = await check()
      if (last === true) return
    } catch (error) {
      last = error
    }
    await new Promise(resolve => setTimeout(resolve, 100))
  }

  throw new Error(`Timed out waiting for: ${what}${last instanceof Error ? ` (${last.message})` : ''}`)
}

const attr = (page, name) => page.getByTestId('building-preview').getAttribute(name)

// What each screen must do, beyond looking right. They run on the screen they belong to.
const focusedTestId = page => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName)
const focusInsideDialog = page => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))

export const stepChecks = {
  async name(page) {
    const next = page.getByTestId('journey-next')

    // Keyboard only: the name box has the focus when the step opens, so typing works at once
    if ((await focusedTestId(page)) !== 'journey-name') throw new Error(`The name box must have the focus; it is on ${await focusedTestId(page)}`)
    await page.keyboard.type('Hola')
    if ((await page.getByTestId('journey-name').inputValue()) !== 'Hola') throw new Error('Typing without clicking did not fill the name')
    await page.getByTestId('journey-name').fill('')
    if (!(await next.isDisabled())) throw new Error('Next must be disabled while the name is empty')

    await page.getByTestId('journey-name').fill('   ')
    if (!(await next.isDisabled())) throw new Error('A name of only spaces must not let the user go on')

    await page.getByTestId('journey-name').fill('Residencial Los Almendros')
    await eventually(async () => !(await next.isDisabled()), 'Next enabled with a name')
    if ((await page.getByTestId('journey-skip').count()) !== 0) throw new Error('The name step must not offer Skip')

    // Leaving: Escape asks, the question keeps the focus, and Escape keeps working afterwards
    const dialog = page.getByRole('dialog')
    await page.keyboard.press('Escape')
    await dialog.waitFor()
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab')
      if (!(await focusInsideDialog(page))) throw new Error('Tab left the leave dialog for the screen behind it')
    }
    await page.keyboard.press('Shift+Tab')
    if (!(await focusInsideDialog(page))) throw new Error('Shift+Tab left the leave dialog')

    await page.getByTestId('journey-dialog-stay').click()
    await dialog.waitFor({ state: 'detached' })
    if ((await focusedTestId(page)) === 'BODY') throw new Error('After staying, the focus fell to the page body')
    await page.keyboard.press('Escape')
    await dialog.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
  },

  async type(page) {
    await page.getByTestId('journey-type-newBuild').click()
    await eventually(async () => (await attr(page, 'data-foundation')) === 'yes', 'foundation drawn for a new build')
    await page.getByTestId('journey-type-refurbishment').click()
    await eventually(async () => (await attr(page, 'data-foundation')) === 'no', 'no foundation for an existing building')
    await page.getByTestId('journey-type-newBuild').click()
  },

  async use(page) {
    await page.getByTestId('journey-use-residential').click()
    if ((await page.getByTestId('journey-use-residential').getAttribute('aria-pressed')) !== 'true') throw new Error('Use not marked')
  },

  async levels(page) {
    const value = id => page.getByTestId(`journey-${id}-value`).textContent()
    const rows = () => page.getByTestId('journey-level-row').count()

    await eventually(async () => (await attr(page, 'data-levels')) === '3', 'default 0 + ground + 2 floors')

    await page.getByTestId('journey-below-more').click()
    await page.getByTestId('journey-below-more').click()
    await page.getByTestId('journey-above-more').click()
    await eventually(async () => (await value('below')) === '2' && (await value('above')) === '3', 'counters 2 and 3')
    await eventually(async () => (await attr(page, 'data-levels')) === '6', 'the preview shows 6 floors')
    if ((await rows()) !== 6) throw new Error(`Expected 6 table rows, found ${await rows()}`)

    // A floor edited by hand stays when a counter changes
    await page.getByTestId('journey-level-row').first().locator('input[type=text]').fill('Galerie')
    await page.getByTestId('journey-above-more').click()
    await eventually(async () => (await attr(page, 'data-levels')) === '7', 'the preview shows 7 floors')
    const names = await page.getByTestId('journey-level-row').locator('input[type=text]').evaluateAll(inputs => inputs.map(input => input.value))
    if (!names.includes('Galerie')) throw new Error(`The edited floor was lost: ${names.join(', ')}`)
    if (names.length !== 7) throw new Error(`Expected 7 floors, found ${names.length}`)

    // Enter inside the floors table edits, it does not jump to the next screen
    await page.getByTestId('journey-level-row').first().locator('input[type=text]').press('Enter')
    if ((await currentStep(page)) !== 'levels') throw new Error('Enter in the floors table left the screen')

    // A floor cannot be left without a name
    const firstName = page.getByTestId('journey-level-row').first().locator('input[type=text]')
    await firstName.fill('')
    await firstName.blur()
    if ((await firstName.inputValue()).trim() === '') throw new Error('A floor was left with an empty name')

    await page.getByTestId('journey-above-less').click()
    await page.getByTestId('journey-above-less').click()
    await eventually(async () => (await attr(page, 'data-levels')) === '5', 'the preview shrinks to 5 floors')
  },

  async team(page) {
    await page.getByTestId('journey-team-client').fill('Inmobiliaria Los Almendros S.L.')
    await page.getByTestId('journey-team-add').click()
    await page.getByTestId('journey-team-more').waitFor()
  },

  async phase(page) {
    await page.getByTestId('journey-phase-lp2').click()
    if ((await page.getByTestId('journey-phase-lp2').getAttribute('aria-pressed')) !== 'true') throw new Error('Phase not marked')
  },

  async summary(page) {
    const text = await page.getByTestId('journey-summary').textContent()
    if (!text.includes('Residencial Los Almendros')) throw new Error('The summary lacks the project name')
  },
}

export async function shot(page, dir, file) {
  await mkdir(dir, { recursive: true })
  const path = join(dir, file)
  await page.screenshot({ path })
  return path
}

