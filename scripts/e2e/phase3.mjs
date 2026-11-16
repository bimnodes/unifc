// Phase 3 of the new-project journey: background plans. A PDF or DXF is added to a floor in the floors table (no
// window asks for anything there), is drawn in the editor, where its scale and position are set afterwards
// (with zoom), and comes back by itself when the saved project is opened again.

import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readLinkedReference } from '../../src/newProject/linkedReference.ts'
import { readPlanRefs } from '../../src/projectSetup/ifcPlans.ts'
import { makeAll } from './fixtures/make.mjs'
import { cases, eventually, goToStep, message, openApp, phases, shot, startJourney } from './lib.mjs'
import { NAME, regression } from './phase1.mjs'

const fail = text => {
  throw new Error(text)
}

const waitStep = (page, id) => page.locator(`[data-step="${id}"]`).waitFor()
const editorButton = (page, lang) => page.getByRole('button', { name: message(lang, 'downloadIfc') })
const dialog = page => page.getByTestId('plan-dialog')

// A plan goes to a floor in the floors table (default: the last row is the ground floor, the first the top one)
async function givePlan(page, file, row = 'last') {
  if ((await page.locator('[data-step]').first().getAttribute('data-step')) !== 'levels') await goToStep(page, 'levels')
  const inputs = page.getByTestId('journey-level-file-input')
  await (row === 'last' ? inputs.last() : inputs.nth(row)).setInputFiles(file)
}

async function toFiles(page) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'files')
}

async function finishToEditor(page, lang) {
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  await editorButton(page, lang).waitFor({ timeout: 60000 })
}

async function download(page, lang, prefix) {
  const [saved] = await Promise.all([page.waitForEvent('download'), editorButton(page, lang).click()])
  const path = join(await mkdtemp(join(tmpdir(), prefix)), saved.suggestedFilename())
  await saved.saveAs(path)
  return path
}

// The share of dark pixels on a canvas (a drawn DXF has some, a blank page has none)
const darkShare = (page, testId) =>
  page.getByTestId(testId).evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    let dark = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] < 250 && data[i + 3] > 0) dark++
    return dark / (canvas.width * canvas.height)
  })

const drawn = page => page.getByTestId('viewer-container').getAttribute('data-plans')

// Adjusting a plan from the viewer (the "Plan anpassen" notices) is parked: the dialog stays in the code, but nothing opens it
// yet. Its checks are kept here, switched off, for when it comes back.
const ADJUST_IN_VIEWER = false

// The files under the floors are not drawn in 3D: each shows only in the floor plan of its own level (Plans section)
const planViews = page => page.locator('[data-testid^="plans-view-400|"]:not([data-testid$="|3d"])')
async function openPlans(page, lang) {
  if (!(await planViews(page).first().isVisible().catch(() => false))) await page.getByText(message(lang, 'plans.title'), { exact: true }).first().click()
  if (!(await planViews(page).first().isVisible().catch(() => false))) await page.getByTestId('plans-set-400').locator('button').first().click()
  await planViews(page).first().waitFor()
}
// How many plans are drawn once every floor plan has been looked at, one by one
async function drawnAcross(page, lang) {
  await openPlans(page, lang)
  let total = 0
  const count = await planViews(page).count()
  for (let i = 0; i < count; i++) {
    await planViews(page).nth(i).click()
    let value = '0'
    for (let waited = 0; waited < 8000 && value === '0'; waited += 250) {
      await page.waitForTimeout(250)
      value = await drawn(page)
    }
    total += Number(value)
  }
  // Fold the section again so every other section is within reach
  await page.getByText(message(lang, 'plans.title'), { exact: true }).first().click()
  return total
}

async function planRender(browser, options, dir) {
  const lang = 'en'
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-phase3-')))
  const { page, errors, context } = await openApp(browser, { ...options, lang })

  await toFiles(page)

  // Adding a plan to a floor asks nothing: no window opens, the name shows in the floor's row
  await givePlan(page, files.pdf)
  if ((await dialog(page).count()) !== 0) fail('Adding a plan must not open a window')
  const chip = page.getByTestId('journey-plan')
  await eventually(async () => (await chip.count()) === 1, 'the plan is listed in its floor row')
  if ((await chip.textContent()).replace('×', '').trim() !== 'plan-3-pages.pdf') fail('The row must show only the name of the file')

  // Rows keep one height, with or without a file
  const heights = await page.getByTestId('journey-level-row').evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().height)))
  if (new Set(heights).size !== 1) fail(`Floor rows must have the same height: ${heights}`)

  await finishToEditor(page, lang)
  if (ADJUST_IN_VIEWER) {
    await page.getByTestId('plan-adjust').click()
    await dialog(page).waitFor()
    await eventually(async () => (await page.getByTestId('plan-page').locator('option').count()) === 3, 'the three pages of the PDF are offered')
    await eventually(async () => (await page.getByTestId('plan-measure').evaluate(canvas => canvas.width)) === 520, 'the page is drawn')
    await page.getByTestId('plan-page').selectOption('2')
    await eventually(async () => (await page.getByTestId('plan-measure').evaluate(canvas => canvas.height)) > 0, 'page 2 is drawn')
    if ((await page.getByTestId('plan-error').count()) !== 0) fail('The PDF could not be drawn')

    // Zoom makes the measuring picture bigger
    await page.getByTestId('plan-zoom-in').click()
    await page.getByTestId('plan-zoom-in').click()
    await eventually(async () => (await page.getByTestId('plan-measure').evaluate(canvas => canvas.width)) === 1040, 'the picture is enlarged')
    await page.getByTestId('plan-zoom-out').click()
    await page.getByTestId('plan-zoom-out').click()

    await page.getByTestId('plan-done').click()
    await dialog(page).waitFor({ state: 'detached' })
  }

  await context.close()
  console.log('plan-render: ok')
  return errors
}

// Scale from two points and dragging, on the DXF (a 10 m wide rectangle drawn in millimetres), set in the editor,
// saved, and found again after opening the project
async function planAssign(browser, options, dir) {
  const lang = 'en'
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-phase3-')))
  const { page, errors, context } = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })

  await toFiles(page)
  await givePlan(page, files.dxf)
  await finishToEditor(page, lang)
  if ((await drawn(page)) !== '0') fail('The 3D view must not draw the files under the floors')
  if ((await drawnAcross(page, lang)) !== 1) fail('The floor plan of its level draws the plan')

  let scale = 0.001
  if (ADJUST_IN_VIEWER) {
    await page.getByTestId('plan-adjust').click()
    await dialog(page).waitFor()
    await eventually(async () => (await darkShare(page, 'plan-measure')) > 0.001, 'the DXF is drawn')
    if ((await page.getByTestId('plan-page').count()) !== 0) fail('A DXF has no pages')
    if (options.evidence) await shot(page, dir, 'phase3-plan-dialog-dxf.png')

    // The plan stays on its floor
    const floors = await page.getByTestId('plan-level').locator('option').allTextContents()
    if (floors.join() !== 'Ground floor') fail(`Floors on offer: ${floors.join(', ')}`)

    // Without two points or a distance there is no scale
    await page.getByTestId('plan-metres').fill('10')
    if (!(await page.getByTestId('plan-apply').isDisabled())) fail('Apply must wait for two points')
    const canvas = page.getByTestId('plan-measure')
    const box = await canvas.boundingBox()
    await canvas.click({ position: { x: 6, y: box.height / 2 } })
    await canvas.click({ position: { x: box.width - 8, y: box.height / 2 } })
    await eventually(async () => (await canvas.getAttribute('data-points')) === '2', 'two points marked')
    await page.getByTestId('plan-metres').fill('0')
    await page.getByTestId('plan-apply').click()
    await page.getByTestId('plan-scale-error').waitFor()

    // 10 m between the two sides of a rectangle 10 000 units wide: 0.001 metres per unit
    await page.getByTestId('plan-metres').fill('10')
    await page.getByTestId('plan-apply').click()
    scale = Number(await page.getByTestId('plan-scale').getAttribute('data-scale'))
    if (Math.abs(scale - 0.001) / 0.001 > 0.05) fail(`The scale is ${scale}, expected about 0.001`)
    if ((await page.getByTestId('plan-scale-error').count()) !== 0) fail('The error must go once the scale is applied')

    // Dragging moves the plan against the outline
    const place = page.getByTestId('plan-place')
    const before = (await place.getAttribute('data-offset')).split(',').map(Number)
    const area = await place.boundingBox()
    await page.mouse.move(area.x + 100, area.y + 100)
    await page.mouse.down()
    await page.mouse.move(area.x + 160, area.y + 70, { steps: 6 })
    await page.mouse.up()
    const after = (await place.getAttribute('data-offset')).split(',').map(Number)
    if (!(after[0] > before[0] + 1) || !(after[1] > before[1] + 1)) fail(`Dragging right and up must move the plan east and north: ${before} -> ${after}`)
    if (options.evidence) await shot(page, dir, 'phase3-plan-dialog-placed.png')

    await page.getByTestId('plan-done').click()
    await dialog(page).waitFor({ state: 'detached' })

    // Opening it again shows what was set
    await page.getByTestId('plan-adjust').click()
    await dialog(page).waitFor()
    if (Math.abs(Number(await page.getByTestId('plan-scale').getAttribute('data-scale')) - scale) > 1e-12) fail('The scale was not kept')
    await page.getByTestId('plan-done').click()
  }

  // The change is unsaved work: saving writes it into the file
  const path = await download(page, lang, 'unifc-plan-scale-')
  const [saved] = readPlanRefs(await readFile(path))
  if (!saved || (ADJUST_IN_VIEWER && Math.abs(saved.scale - scale) > 1e-9)) fail(`The saved IFC must hold the plan (${saved?.scale})`)

  // Back home and open it again: the plan is drawn by itself, with the scale that was set
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await page.locator('.home-screen').waitFor()
  await page.setInputFiles('input[type=file]', path)
  await editorButton(page, lang).waitFor({ timeout: 60000 })
  if ((await drawnAcross(page, lang)) !== 1) fail('The plan comes back without being asked')
  if ((await page.getByTestId('plan-banner').count()) !== 0) fail('No notice is needed when the file is remembered')
  if (ADJUST_IN_VIEWER) {
    await page.getByTestId('plan-adjust').click()
    await dialog(page).waitFor()
    if (Math.abs(Number(await page.getByTestId('plan-scale').getAttribute('data-scale')) - scale) > 1e-9) fail('The reopened plan lost its scale')
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'detached' })
  }
  if (options.evidence) await shot(page, dir, 'phase3-reopened-plan.png')

  await context.close()
  console.log('plan-assign: ok')
  return errors
}

async function editorPlan(browser, options, dir) {
  const lang = 'en'
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-phase3-')))
  const { page, errors, context } = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })

  await toFiles(page)
  await givePlan(page, files.dxf, 1)
  await givePlan(page, files.pdf)

  await goToStep(page, 'summary')
  const summary = await page.getByTestId('journey-summary').textContent()
  for (const name of ['plan.dxf', 'plan-3-pages.pdf']) if (!summary.includes(name)) fail(`The summary lacks ${name}`)
  await page.getByTestId('journey-finish').click()
  await editorButton(page, lang).waitFor({ timeout: 60000 })

  // Both plans are drawn in the editor
  if ((await drawn(page)) !== '0') fail('The 3D view must not draw the files under the floors')
  if ((await drawnAcross(page, lang)) !== 2) fail('The floor plans draw both plans')
  if (options.evidence) await shot(page, dir, 'phase3-editor-plans.png')

  // Objects list them by type, and the saved IFC keeps their names (and no linked model)
  await page.getByText(message(lang, 'objects.title'), { exact: true }).first().click()
  await page.locator('.ps-obj > summary').evaluateAll(rows => rows.forEach(row => row.click()))
  await eventually(async () => {
    const body = await page.locator('body').innerText()
    return body.includes('plan.dxf') && body.includes('plan-3-pages.pdf')
  }, 'Objects list both plans')
  if ((await page.getByTestId('objects-file').count()) !== 2) fail('Each file is one row in Objects')
  await page.getByText(message(lang, 'objects.title'), { exact: true }).first().click()
  await page.getByText(message(lang, 'docs.title'), { exact: true }).first().click()
  const docsBody = await page.locator('body').innerText()
  if (docsBody.includes('plan.dxf') || docsBody.includes('plan-3-pages.pdf')) fail('Documentation must not list the files')
  await page.getByText(message(lang, 'docs.title'), { exact: true }).first().click()

  const path = await download(page, lang, 'unifc-plans-')
  const bytes = await readFile(path)
  if (readLinkedReference(bytes) !== null) fail('Plans are not a linked model')
  if ((bytes.toString('latin1').match(/unifc:attachment/g) ?? []).length !== 4) fail('The IFC must name both plan files (document and reference each)')

  // The same browser opens it again: both plans come back by themselves
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await page.locator('.home-screen').waitFor()
  await page.setInputFiles('input[type=file]', path)
  await editorButton(page, lang).waitFor({ timeout: 60000 })
  if ((await drawnAcross(page, lang)) !== 2) fail('Both plans come back after reopening')
  await context.close()

  // Another browser has not seen the files: no notice (the notices are parked), nothing is drawn, and no error
  const other = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })
  await other.page.setInputFiles('input[type=file]', path)
  await editorButton(other.page, lang).waitFor({ timeout: 60000 })
  if ((await other.page.getByTestId('plan-banner').count()) !== 0) fail('The notices to point at a plan are parked')
  if ((await drawnAcross(other.page, lang)) !== 0) fail('Nothing is drawn when the files are not there')

  await other.context.close()
  console.log('editor-plan: ok')
  return [...errors, ...other.errors]
}

const wrap = run => ({ browser, options, dir }) => run(browser, options, dir)

cases['3:plan-render'] = wrap(planRender)
cases['3:plan-assign'] = wrap(planAssign)
cases['3:editor-plan'] = wrap(editorPlan)
cases['3:regression'] = ({ browser, options }) => regression(browser, options)

phases['3'] = async ctx => [
  ...(await wrap(planRender)(ctx)),
  ...(await wrap(planAssign)(ctx)),
  ...(await wrap(editorPlan)(ctx)),
  ...(await regression(ctx.browser, ctx.options)),
]
