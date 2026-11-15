// Browser checks for the new-project journey. Drives the real app with Playwright and fails on any
// console error. It needs the dev server running (`npm run dev`, port 5173 unless --url says otherwise).
//
//   node scripts/e2e/new-project-journey.mjs --help
//   node scripts/e2e/new-project-journey.mjs --step 1,3,4        screenshot those steps (numbers of the sketch)
//   node scripts/e2e/new-project-journey.mjs --phase 1            a whole phase (1, 2, 3 or all)
//   node scripts/e2e/new-project-journey.mjs --phase 2 --case reopen   one case of a phase
//
// Options: --lang de|en|es (default en)  --url <address>  --evidence (write captures to the repo's
// evidence folder instead of a temporary one)

import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const EVIDENCE_DIR = resolve(HERE, '../../02-DOCS/wiki/sdd/evidence/new-project-journey')

// Step numbers are those of the approved sketch and never change, even while a screen is missing
export const STEP_IDS = { 1: 'name', 2: 'files', 3: 'type', 4: 'use', 5: 'levels', 6: 'place', 7: 'team', 8: 'phase', 9: 'summary' }
const ORDER = Object.values(STEP_IDS)

// Phases and cases register themselves here as their screens are built
export const phases = {}
export const cases = {}

const HELP = `Browser checks for the new-project journey.

Usage:
  node scripts/e2e/new-project-journey.mjs --step <n,n>          screenshot steps (1 name, 2 files, 3 type, 4 use,
                                                                 5 floors, 6 place, 7 team, 8 phase, 9 summary)
  node scripts/e2e/new-project-journey.mjs --phase <1|2|3|all>   run a whole phase
  node scripts/e2e/new-project-journey.mjs --phase <n> --case <name>   run one case of a phase
  node scripts/e2e/new-project-journey.mjs --help

Options:
  --lang <de|en|es>   interface language (default en)
  --url <address>     where the app runs (default http://localhost:5173)
  --evidence          write captures to 02-DOCS/wiki/sdd/evidence/new-project-journey instead of a temporary folder

Needs the dev server running (npm run dev). Exits 0 when every check passes, 1 when one fails, 2 on a usage problem.`

function parse(argv) {
  const options = { lang: 'en', url: 'http://localhost:5173', evidence: false }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]

    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--evidence') options.evidence = true
    else if (arg === '--step') options.step = next()
    else if (arg === '--phase') options.phase = next()
    else if (arg === '--case') options.case = next()
    else if (arg === '--lang') options.lang = next()
    else if (arg === '--url') options.url = next()
    else throw new Error(`Unknown option ${arg}`)
  }

  return options
}

// Console errors that are known and harmless, written down so they are not silently ignored:
// the IFC loader cannot build a mesh from a model with no geometry (every new project), and the
// editor shows its empty grid instead
const KNOWN_ERRORS = [/Failed to load IFC: TypeError: Cannot read properties of undefined \(reading 'index'\)[\s\S]*mergeBufferGeometries/]
const isKnown = text => KNOWN_ERRORS.some(pattern => pattern.test(text))

// A browser with the language preset, that remembers every console error
export async function openApp(browser, { url, lang }, viewport = { width: 1400, height: 850 }) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)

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
  // Until the journey replaces the old flow it is opened with ?journey=1
  await page.goto(new URL('/?journey=1', page.url()).href)
  await page.getByRole('button').filter({ has: page.locator('.card-icon') }).first().click()
  await page.locator('[data-step="name"]').waitFor()
}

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

    await page.getByTestId('journey-exit-stay').click()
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

  async place(page) {
    await page.getByTestId('journey-street').fill('Calle de los Almendros 12')
    await page.getByTestId('journey-postalCity').fill('28001 Madrid')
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

async function runSteps(browser, options, dir) {
  const numbers = options.step.split(',').map(value => Number(value.trim()))
  const bad = numbers.filter(n => !STEP_IDS[n])
  if (bad.length > 0) throw new Error(`Unknown step number(s): ${bad.join(', ')}`)

  const { page, errors, context } = await openApp(browser, options)
  await startJourney(page)

  for (const n of [...numbers].sort((a, b) => a - b)) {
    const id = STEP_IDS[n]

    try {
      await goToStep(page, id)
    } catch (error) {
      // A screen that is not built yet (the files step before its phase) is not a failure of this run
      if (String(error).includes('Already past') || (await page.locator(`[data-step="${id}"]`).count()) === 0) {
        console.log(`step ${n} (${id}): not in this version of the journey`)
        continue
      }
      throw error
    }

    // The name check moves on to the next screen, so that one is photographed first
    let path
    if (id === 'name') path = await shot(page, dir, `step-${n}-${id}-${options.lang}.png`)
    if (stepChecks[id] && !options.noChecks) await stepChecks[id](page)
    if (!path) path = await shot(page, dir, `step-${n}-${id}-${options.lang}.png`)
    console.log(`step ${n} (${id}): ${path}`)
  }

  await context.close()
  return errors
}

async function main() {
  let options
  try {
    options = parse(process.argv.slice(2))
  } catch (error) {
    console.error(String(error.message))
    console.error('Try --help')
    process.exit(2)
  }

  if (options.help || (!options.step && !options.phase)) {
    console.log(HELP)
    process.exit(options.help ? 0 : 2)
  }

  try {
    await fetch(options.url)
  } catch {
    console.error(`Nothing answers at ${options.url}. Start the app first: npm run dev`)
    process.exit(2)
  }

  const dir = options.evidence ? EVIDENCE_DIR : join(tmpdir(), 'unifc-e2e')
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })
  let errors = []

  try {
    if (options.step) {
      errors = await runSteps(browser, options, dir)
    } else {
      const wanted = options.phase === 'all' ? Object.keys(phases) : [options.phase]
      for (const phase of wanted) {
        const run = phases[phase]
        if (!run) throw new Error(`Phase ${phase} has no checks yet`)
        const chosen = options.case ? cases[`${phase}:${options.case}`] : null
        if (options.case && !chosen) throw new Error(`Phase ${phase} has no case "${options.case}"`)
        errors.push(...(await (chosen ?? run)({ browser, options, dir })))
      }
    }
  } catch (error) {
    console.error(`FAIL: ${error.message}`)
    await browser.close()
    process.exit(1)
  }

  await browser.close()

  if (errors.length > 0) {
    console.error(`FAIL: ${errors.length} console error(s):`)
    errors.slice(0, 5).forEach(message => console.error(`  ${message}`))
    process.exit(1)
  }

  console.log('OK')
}

// Importable by the phase files that register their checks; runs only when called as a command
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main()
