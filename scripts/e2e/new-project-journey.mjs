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

import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { EVIDENCE_DIR, STEP_IDS, cases, goToStep, openApp, phases, shot, startJourney, stepChecks } from './lib.mjs'

const HELP = `Browser checks for the new-project journey.

Usage:
  node scripts/e2e/new-project-journey.mjs --step <n,n>          screenshot steps (1 name, 2 files, 3 type, 4 use,
                                                                 5 floors, 6 team, 7 phase, 8 catalog, 9 summary)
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
    else if (arg === '--lang') {
      options.lang = next()
      options.langExplicit = true
    }
    else if (arg === '--url') options.url = next()
    else throw new Error(`Unknown option ${arg}`)
  }

  return options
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
  // The phase files import TypeScript straight from the source, which needs Node 22.18 or later
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) {
    console.error(`These checks need Node 22.18 or later (this is ${process.versions.node}).`)
    process.exit(2)
  }

  // Loaded here, not at the top: on an older Node this import is what would fail
  await import('./phase1.mjs')
  await import('./phase2.mjs')
  await import('./phase3.mjs')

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
  const browser = await chromium.launch({ ...(process.env.E2E_BROWSER_CHANNEL ? { channel: process.env.E2E_BROWSER_CHANNEL } : {}), args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] })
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
    if (process.env.DEBUG) console.error(error.stack)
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

await main()
