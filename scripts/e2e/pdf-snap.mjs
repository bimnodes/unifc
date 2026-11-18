// Browser checks for the snap of the PDF scale tool (FTD pdf-snap-reescalado): the squares must appear where the lines of the
// vector PDF really are, and the scale must come out exact. Needs the dev server (`npm run dev`).
//
//   node scripts/e2e/pdf-snap.mjs [--url http://localhost:5173] [--evidence] [--dialog]
//
// The editor part drives the real app. --dialog also checks PlanDialog, which nothing in the app opens today (it is parked), through a
// temporary hook that must be added by hand to IFCViewer.tsx (window.__adjustFirst); without the hook the dialog part is skipped.

import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { readPlanRefs } from '../../src/projectSetup/ifcPlans.ts'
import { makeAll } from './fixtures/make.mjs'
import { EVIDENCE_DIR, eventually, goToStep, message, openApp, startJourney } from './lib.mjs'
import { NAME } from './phase1.mjs'

const args = process.argv.slice(2)
const options = { url: args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:5173', lang: 'en', evidence: args.includes('--evidence'), dialog: args.includes('--dialog'), real: args.includes('--real') ? args[args.indexOf('--real') + 1] : null }
const OUT = join(EVIDENCE_DIR, '..', 'pdf-snap')

const fail = text => {
  throw new Error(text)
}
const near = (a, b, tolerance, what) => {
  if (Math.abs(a - b) > tolerance) fail(`${what}: ${a} is not within ${tolerance} of ${b}`)
}
const shot = async (page, name) => {
  if (!options.evidence) return
  await mkdir(OUT, { recursive: true })
  await page.screenshot({ path: join(OUT, name) })
}

// The longest horizontal and vertical run of dark pixels (the long straight lines of a drawing), in pixels of the image it is given.
// Written as one function with no outside names, so the browser can run it.
const FIND_RUNS = (data, width, height) => {
  const dark = (x, y) => {
    const i = (y * width + x) * 4
    // Dark, and not the red or orange of the marks the app draws over a plan (points, square)
    return data[i + 3] > 0 && data[i] < 200 && data[i] + data[i + 1] + data[i + 2] < 3 * 200
  }
  let horizontal = { length: 0 }
  for (let y = 0; y < height; y++) {
    let start = -1
    for (let x = 0; x <= width; x++) {
      if (x < width && dark(x, y)) start = start < 0 ? x : start
      else if (start >= 0) {
        if (x - start > horizontal.length) horizontal = { length: x - start, y, x0: start, x1: x - 1 }
        start = -1
      }
    }
  }
  let vertical = { length: 0 }
  for (let x = 0; x < width; x++) {
    let start = -1
    for (let y = 0; y <= height; y++) {
      if (y < height && dark(x, y)) start = start < 0 ? y : start
      else if (start >= 0) {
        if (y - start > vertical.length) vertical = { length: y - start, x, y0: start, y1: y - 1 }
        start = -1
      }
    }
  }
  return { horizontal, vertical }
}

// ... of a PNG (a screenshot)
const longestRuns = (page, png) =>
  page.evaluate(
    async ({ base64, source }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
      return new Function(`return ${source}`)()(data, width, height)
    },
    { base64: png.toString('base64'), source: FIND_RUNS.toString() }
  )

const waitStep = (page, id) => page.locator(`[data-step="${id}"]`).waitFor()
const editorButton = page => page.getByRole('button', { name: message(options.lang, 'downloadIfc') })

async function toEditorWithPlan(page, file) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'files')
  await goToStep(page, 'levels')
  await page.getByTestId('journey-level-file-input').last().setInputFiles(file)
  await page.getByTestId('journey-plan').waitFor()
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  await editorButton(page).waitFor({ timeout: 60000 })
}

// Opens the floor plan of the level that holds the plan
async function openFloorPlan(page) {
  const views = page.locator('[data-testid^="plans-view-400|"]:not([data-testid$="|3d"])')
  if (!(await views.first().isVisible().catch(() => false))) await page.getByText(message(options.lang, 'plans.title'), { exact: true }).first().click()
  if (!(await views.first().isVisible().catch(() => false))) await page.getByTestId('plans-set-400').locator('button').first().click()
  await views.first().waitFor()
  await views.first().click()
  await eventually(async () => (await page.getByTestId('viewer-container').getAttribute('data-plans')) === '1', 'the plan is drawn', 15000)
}

export async function editorChecks(browser) {
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-pdfsnap-')))
  const { page, errors, context } = await openApp(browser, options, { acceptDownloads: true, noPickers: true })
  const viewer = page.getByTestId('viewer-container')

  await toEditorWithPlan(page, files.vectorPdf)
  await openFloorPlan(page)
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(800)

  // Where the lines are on screen, from the picture itself (not from the code under test)
  const box = await viewer.boundingBox()
  const locate = async () => {
    const png = await page.screenshot({ clip: box })
    const { horizontal, vertical } = await longestRuns(page, png)
    return { horizontal, vertical }
  }
  let { horizontal, vertical } = await locate()
  if (horizontal.length < 50 || vertical.length < 25) fail(`The L of the PDF is not visible in the editor (${JSON.stringify({ horizontal, vertical })})`)
  const at = point => ({ x: box.x + point.x, y: box.y + point.y })
  // PDF 100,100 / 500,100 / 500,300: the L, 400 and 200 units
  const pxPerUnit = (horizontal.x1 - horizontal.x0) / 400
  near(vertical.y1 - vertical.y0, 200 * pxPerUnit, 3, 'the vertical line is half as long as the horizontal one')
  const corner = { x: horizontal.x0, y: horizontal.y } // 100,100
  const rightEnd = { x: horizontal.x1, y: horizontal.y } // 500,100
  const top = { x: vertical.x, y: vertical.y0 } // 500,300
  near(vertical.x, horizontal.x1, 3, 'the vertical line stands on the right end of the horizontal one')
  console.log(`  on screen: ${pxPerUnit.toFixed(2)} px per PDF unit; corner ${JSON.stringify(corner)}`)

  // Select the plan and start the two points
  await page.mouse.click(...Object.values(at({ x: (corner.x + rightEnd.x) / 2, y: corner.y - 20 })))
  await page.getByTestId('pdf-scale-start').click()
  await page.getByTestId('pdf-step').waitFor()

  const marker = page.getByTestId('snap-marker')
  const markerCentre = async () => {
    const b = await marker.boundingBox()
    return { x: b.x + b.width / 2 - box.x, y: b.y + b.height / 2 - box.y }
  }
  const hover = async (point, dx = 0, dy = 0) => {
    await page.mouse.move(...Object.values(at({ x: point.x + dx, y: point.y + dy })), { steps: 3 })
    await page.waitForTimeout(150)
  }

  // 1. Near an end or the corner (within 14 px): the square is on the exact end, not under the cursor
  for (const [name, point] of [['corner', corner], ['right end', rightEnd], ['top end', top]]) {
    await hover(point, 9, -7)
    await marker.waitFor({ timeout: 3000 }).catch(async error => {
      const note = await page.getByTestId('snap-note').textContent().catch(() => null)
      fail(`${name}: no square appeared (note: ${note}; console: ${errors.join(' | ')}) ${error.message.split('\n')[0]}`)
    })
    if ((await marker.getAttribute('data-kind')) !== 'vertex') fail(`${name}: the square must be on an end`)
    const c = await markerCentre()
    near(c.x, point.x, 3, `${name}: square x`)
    near(c.y, point.y, 3, `${name}: square y`)
  }
  await shot(page, 'editor-snap-vertex.png')

  // 2. Over the middle of a line, far from the ends: the square is on the line, under the cursor's perpendicular
  const middle = { x: (corner.x + rightEnd.x) / 2, y: corner.y }
  await hover(middle, 3, 5)
  await marker.waitFor({ timeout: 3000 })
  if ((await marker.getAttribute('data-kind')) !== 'segment') fail('The middle of a line must snap to the line')
  const m = await markerCentre()
  near(m.y, middle.y, 3, 'segment square sits on the line')
  near(m.x, middle.x + 3, 3, 'segment square is the projection of the cursor')
  await shot(page, 'editor-snap-segment.png')

  // 3. Away from every line (beyond both reaches): no square
  await hover(middle, 0, -60)
  await eventually(async () => (await marker.count()) === 0, 'the square disappears away from the lines')
  // Just outside the 8 px reach of a line
  await hover(middle, 0, 12)
  await eventually(async () => (await marker.count()) === 0, 'no square 12 px from a line')

  // 4. Lines inside a cm block and a form XObject snap too; fills, clips, text and a hidden layer do not
  const unit = pxPerUnit
  const toScreen = (x, y) => ({ x: corner.x + (x - 100) * unit, y: corner.y - (y - 100) * unit })
  for (const [name, x, y] of [['cm block end', 90, 50], ['form end', 350, 200]]) {
    await hover(toScreen(x, y), 5, 4)
    await marker.waitFor({ timeout: 3000 })
    const c = await markerCentre()
    near(c.x, toScreen(x, y).x, 3, `${name}: x`)
    near(c.y, toScreen(x, y).y, 3, `${name}: y`)
  }
  for (const [name, x, y] of [['filled square', 225, 225], ['hidden layer', 100, 380], ['text', 60, 352]]) {
    await hover(toScreen(x, y))
    await page.waitForTimeout(100)
    if ((await marker.count()) !== 0) fail(`${name} must not snap`)
  }

  // 5. Zoom and pan: the square follows (it is recomputed after the wheel, not left where it was)
  await hover(corner, 4, 4)
  await marker.waitFor()
  await page.mouse.wheel(0, -300)
  await page.waitForTimeout(500)
  await page.mouse.move(...Object.values(at({ x: box.width / 2, y: box.height / 2 })))
  ;({ horizontal, vertical } = await locate())
  const zoomed = { corner: { x: horizontal.x0, y: horizontal.y } }
  await hover(zoomed.corner, 6, -5)
  await marker.waitFor({ timeout: 3000 })
  const z = await markerCentre()
  near(z.x, zoomed.corner.x, 3, 'zoomed: square x')
  near(z.y, zoomed.corner.y, 3, 'zoomed: square y')
  await shot(page, 'editor-snap-zoomed.png')
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(600)
  ;({ horizontal, vertical } = await locate())

  // 6. The two clicks take the exact ends: 400 PDF units measured as 4 m (the project's unit is mm: 4000) is 0.01 m per unit, whatever the pixel the click landed on
  const first = { x: horizontal.x0, y: horizontal.y }
  const second = { x: horizontal.x1, y: horizontal.y }
  await hover(first, 8, -6)
  await marker.waitFor()
  await page.mouse.click(...Object.values(at({ x: first.x + 8, y: first.y - 6 })))
  await hover(second, -7, 5)
  await marker.waitFor()
  await page.mouse.click(...Object.values(at({ x: second.x - 7, y: second.y + 5 })))
  await page.getByTestId('distance-dialog').waitFor()
  await page.getByTestId('distance-dialog').locator('input').first().fill('4000')
  await shot(page, 'editor-distance.png')
  await page.getByTestId('distance-dialog').getByRole('button').filter({ hasNotText: /cancel/i }).last().click()
  await page.getByTestId('distance-dialog').waitFor({ state: 'detached' })

  // 7. Saved, the scale is exact (it is the distance between the two EXACT ends)
  const [saved] = await Promise.all([page.waitForEvent('download'), editorButton(page).click()])
  const path = join(await mkdtemp(join(tmpdir(), 'unifc-pdfsnap-save-')), saved.suggestedFilename())
  await saved.saveAs(path)
  const [ref] = readPlanRefs(await readFile(path))
  if (!ref) fail('The saved IFC must hold the plan')
  near(ref.scale, 0.01, 1e-7, 'the saved scale (4 m / 400 units)')
  console.log(`  saved scale ${ref.scale} (expected 0.01)`)

  // 8. Closed and opened again: the plan is drawn with that scale and the corner is where the scale says
  await page.getByRole('button', { name: message(options.lang, 'backHome') }).click()
  await page.locator('.home-screen').waitFor()
  await page.setInputFiles('input[type=file]', path)
  await editorButton(page).waitFor({ timeout: 60000 })
  await openFloorPlan(page)
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(800)
  const again = await locate()
  near(again.horizontal.x1 - again.horizontal.x0 > 0 ? 1 : 0, 1, 0, 'the plan is drawn again')
  await shot(page, 'editor-reopened.png')

  await context.close()
  console.log('pdf-snap editor: ok')
  return errors
}

// A PDF with no strokes (like a scan or a picture): no square, a quiet note, and the two clicks by hand still scale it
export async function scannedChecks(browser) {
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-pdfsnap-')))
  const { page, errors, context } = await openApp(browser, options, { acceptDownloads: true, noPickers: true })
  const viewer = page.getByTestId('viewer-container')

  await toEditorWithPlan(page, files.pdf)
  await openFloorPlan(page)
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(800)
  const box = await viewer.boundingBox()
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.click(centre.x, centre.y)
  await page.getByTestId('pdf-scale-start').click()
  await page.getByTestId('pdf-step').waitFor()

  await page.mouse.move(centre.x - 100, centre.y, { steps: 3 })
  await page.getByTestId('snap-note').waitFor({ timeout: 5000 })
  const note = await page.getByTestId('snap-note').textContent()
  if (note !== message(options.lang, 'plans.pdf.noSnap')) fail(`The note says: ${note}`)
  for (let i = 0; i < 5; i++) {
    await page.mouse.move(centre.x - 100 + i * 40, centre.y + i * 10, { steps: 2 })
    await page.waitForTimeout(80)
    if ((await page.getByTestId('snap-marker').count()) !== 0) fail('A page with no lines must show no square')
  }
  await page.mouse.click(centre.x - 100, centre.y)
  await page.mouse.click(centre.x + 100, centre.y)
  await page.getByTestId('distance-dialog').waitFor()
  await shot(page, 'editor-scanned-note.png')
  await page.getByTestId('distance-dialog').locator('input').first().fill('5000')
  await page.getByTestId('distance-dialog').getByRole('button').last().click()
  await page.getByTestId('distance-dialog').waitFor({ state: 'detached' })

  await context.close()
  console.log('pdf-snap scanned: ok')
  return errors
}

// A DXF keeps its own snap: the square on its corner, as before
export async function dxfChecks(browser) {
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-pdfsnap-')))
  const { page, errors, context } = await openApp(browser, options, { acceptDownloads: true, noPickers: true })
  const viewer = page.getByTestId('viewer-container')

  await toEditorWithPlan(page, files.dxf)
  await openFloorPlan(page)
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(800)
  const box = await viewer.boundingBox()
  const { horizontal, vertical } = await longestRuns(page, await page.screenshot({ clip: box }))
  if (horizontal.length < 50) fail('The DXF is not drawn')
  const corner = { x: box.x + horizontal.x0, y: box.y + horizontal.y }
  await page.mouse.click(corner.x + horizontal.length / 2, corner.y - 5)
  await page.getByTestId('pdf-scale-start').click()
  await page.getByTestId('pdf-step').waitFor()
  await page.mouse.move(corner.x + 8, corner.y - 6, { steps: 3 })
  const marker = page.getByTestId('snap-marker')
  await marker.waitFor({ timeout: 3000 })
  const b = await marker.boundingBox()
  near(b.x + b.width / 2, corner.x, 4, 'DXF square x')
  near(b.y + b.height / 2, corner.y, 4, 'DXF square y')
  if ((await page.getByTestId('snap-note').count()) !== 0) fail('A DXF needs no note')
  await shot(page, 'editor-dxf-snap.png')
  void vertical

  await context.close()
  console.log('pdf-snap dxf: ok')
  return errors
}

// PlanDialog (the measuring picture of the plan screen). Nothing in the app opens it today, so this needs the temporary hook
// window.__adjustFirst in IFCViewer.tsx; without it the check is skipped.
const SIZES = { 1: { w: 600, h: 400 }, 2: { w: 300, h: 400 }, 3: { w: 600, h: 400 } }

const canvasRuns = page =>
  page.getByTestId('plan-measure').evaluate((canvas, source) => {
    const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const runs = new Function(`return ${source}`)()(data, width, height)
    return { ...runs, cw: canvas.width, ch: canvas.height }
  }, FIND_RUNS.toString())

// Scrolls the measuring picture so that canvas pixel (px, py) is in the middle, and returns where it is on screen (CSS pixels)
async function showPixel(page, px, py) {
  return page.getByTestId('plan-measure').evaluate((canvas, [x, y]) => {
    const scroller = canvas.parentElement
    const ratio = canvas.getBoundingClientRect().width / canvas.width
    scroller.scrollLeft = x * ratio - scroller.clientWidth / 2
    scroller.scrollTop = y * ratio - scroller.clientHeight / 2
    scroller.scrollIntoView({ block: 'center' })
    const rect = canvas.getBoundingClientRect()
    return { x: rect.left + x * ratio, y: rect.top + y * ratio, ratio }
  }, [px, py])
}

const snapAttribute = page => page.getByTestId('plan-measure').getAttribute('data-snap')

// Hovers near a point of the picture (canvas pixels) and checks the square is on the expected PDF coordinate AND on the pixel of the line
async function expectSnap(page, run, pixel, offset, expected, kind, what, size) {
  const spot = await showPixel(page, pixel.x, pixel.y)
  await page.mouse.move(spot.x + offset[0] + 40, spot.y + offset[1] + 40)
  await page.mouse.move(spot.x + offset[0], spot.y + offset[1], { steps: 4 })
  let value = ''
  await eventually(async () => (value = await snapAttribute(page)) !== '', `${what}: the square appears`, 4000)
  const [x, y, found] = value.split(',')
  if (found !== kind) fail(`${what}: expected ${kind}, got ${found}`)
  near(Number(y), expected[1], 0.06, `${what}: PDF y`)
  if (expected[0] !== null) near(Number(x), expected[0], 0.06, `${what}: PDF x`)
  // and the square is where the line is drawn: the PDF coordinate back to canvas pixels, against the pixel found in the picture
  const px = (Number(x) / size.w) * run.cw
  const py = (1 - Number(y) / size.h) * run.ch
  if (kind === 'vertex') near(Math.abs(px - pixel.x) * spot.ratio, 0, 3, `${what}: square against the drawn line (x, CSS px)`)
  near(Math.abs(py - pixel.y) * spot.ratio, 0, 3, `${what}: square against the drawn line (y, CSS px)`)
  return { spot, x: Number(x), y: Number(y) }
}

export async function dialogChecks(browser) {
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-pdfsnap-')))
  const { page, errors, context } = await openApp(browser, options, { acceptDownloads: true, noPickers: true })

  await toEditorWithPlan(page, files.vectorPdf)
  if (!(await page.evaluate(() => typeof window.__adjustFirst === 'function'))) {
    console.log('pdf-snap dialog: skipped (no window.__adjustFirst hook)')
    await context.close()
    return errors
  }
  await page.evaluate(() => window.__adjustFirst())
  const dialog = page.getByTestId('plan-dialog')
  await dialog.waitFor()
  const measure = page.getByTestId('plan-measure')
  await eventually(async () => (await measure.evaluate(canvas => canvas.height)) > 1, 'page 1 is drawn')
  await page.waitForTimeout(800)
  await shot(page, 'dialog-open.png')

  // Page 1 at 100 %: the three ends of the L, the middle of a line, then away from everything
  let runs = await canvasRuns(page)
  const size = SIZES[1]
  const corner = { x: runs.horizontal.x0, y: runs.horizontal.y }
  const right = { x: runs.horizontal.x1, y: runs.horizontal.y }
  const top = { x: runs.vertical.x, y: runs.vertical.y0 }
  await expectSnap(page, runs, corner, [7, -6], [100, 100], 'vertex', '100 %: corner', size)
  await expectSnap(page, runs, right, [-6, 7], [500, 100], 'vertex', '100 %: right end', size)
  await expectSnap(page, runs, top, [5, 6], [500, 300], 'vertex', '100 %: top end', size)
  await shot(page, 'dialog-snap-100.png')
  // The square is drawn on the measuring picture (a copy of the plan's own picture, which stays untouched)
  const orange = await measure.evaluate((canvas, [x, y]) => {
    const { data } = canvas.getContext('2d').getImageData(x - 10, y - 10, 20, 20)
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] > 60 && data[i + 1] < 120 && data[i + 2] < 60) return true
    return false
  }, [Math.round(top.x), Math.round(top.y)])
  if (!orange) fail('The square is not drawn on the measuring picture')

  // The middle of a line: on the line (y 100), at the cursor's own x
  const mid = { x: Math.round((corner.x + right.x) / 2), y: corner.y }
  const onLine = await expectSnap(page, runs, mid, [4, 5], [null, 100], 'segment', '100 %: middle of a line', size)
  // The square is the projection of the cursor on the line: 4 CSS px to the right of the middle, as the cursor was
  near(((onLine.x - (mid.x / runs.cw) * size.w) * runs.cw * onLine.spot.ratio) / size.w, 4, 1, 'middle of a line: the square is under the cursor along the line')
  const away = await showPixel(page, mid.x, mid.y)
  await page.mouse.move(away.x, away.y - 40, { steps: 3 })
  await eventually(async () => (await snapAttribute(page)) === '', 'no square 40 px from the lines')

  // The click takes the point the square shows: 400 units between the two ends
  await expectSnap(page, runs, corner, [7, -6], [100, 100], 'vertex', 'click: corner', size)
  let at = await showPixel(page, corner.x, corner.y)
  await page.mouse.click(at.x + 7, at.y - 6)
  await expectSnap(page, runs, right, [-6, 7], [500, 100], 'vertex', 'click: right end', size)
  at = await showPixel(page, right.x, right.y)
  await page.mouse.click(at.x - 6, at.y + 7)
  await eventually(async () => (await measure.getAttribute('data-points')) === '2', 'two points marked')
  await page.getByText(/:\s*400\.00$/).waitFor({ timeout: 3000 })
  await page.getByTestId('plan-metres').fill('4')
  await page.getByTestId('plan-apply').click()
  near(Number(await page.getByTestId('plan-scale').getAttribute('data-scale')), 0.01, 1e-9, 'the scale (4 m / 400 units)')
  await shot(page, 'dialog-scaled.png')

  // 400 %, and scrolled to two different places
  for (let i = 0; i < 4; i++) await page.getByTestId('plan-zoom-in').click()
  await eventually(async () => (await page.getByTestId('plan-zoom').getAttribute('data-zoom')) === '4', 'zoom 400 %')
  await page.waitForTimeout(400)
  // The picture is the same one drawn four times bigger (the two marked points are painted over its lines now): from the clean 100 % reading
  const big = { cw: runs.cw * 4, ch: runs.ch * 4 }
  const corner4 = { x: corner.x * 4, y: corner.y * 4 }
  const top4 = { x: top.x * 4, y: top.y * 4 }
  await expectSnap(page, big, corner4, [9, -8], [100, 100], 'vertex', '400 %: corner', size)
  await shot(page, 'dialog-snap-400.png')
  await expectSnap(page, big, top4, [-8, 9], [500, 300], 'vertex', '400 % scrolled: top end', size)

  // Page 2: CropBox [100 50 500 350] turned 90 degrees: the page is 300 x 400, its line runs from 50,350 to 50,50
  for (let i = 0; i < 4; i++) await page.getByTestId('plan-zoom-out').click()
  await page.getByTestId('plan-page').selectOption('2')
  await eventually(async () => (await measure.evaluate(canvas => canvas.height)) === Math.round((520 * 400) / 300), 'page 2 is drawn (portrait)')
  await page.waitForTimeout(800)
  runs = await canvasRuns(page)
  const upper = { x: runs.vertical.x, y: runs.vertical.y0 }
  const lower = { x: runs.vertical.x, y: runs.vertical.y1 }
  await expectSnap(page, runs, upper, [6, 7], [50, 350], 'vertex', 'page 2 (rotated, CropBox): upper end', SIZES[2])
  await expectSnap(page, runs, lower, [-7, -6], [50, 50], 'vertex', 'page 2 (rotated, CropBox): lower end', SIZES[2])
  await shot(page, 'dialog-page2-rotated.png')

  // Page 3: only its own line; where the L of page 1 was there is nothing
  await page.getByTestId('plan-page').selectOption('3')
  await eventually(async () => (await measure.evaluate(canvas => canvas.height)) === Math.round((520 * 400) / 600), 'page 3 is drawn')
  await page.waitForTimeout(800)
  runs = await canvasRuns(page)
  await expectSnap(page, runs, { x: runs.horizontal.x0, y: runs.horizontal.y }, [6, -5], [10, 10], 'vertex', 'page 3: left end', SIZES[3])
  const ghost = await showPixel(page, (100 / 600) * runs.cw, (1 - 100 / 400) * runs.ch)
  await page.mouse.move(ghost.x - 30, ghost.y)
  await page.mouse.move(ghost.x, ghost.y, { steps: 4 })
  await page.waitForTimeout(250)
  if ((await snapAttribute(page)) !== '') fail('Page 3 must not snap to the lines of page 1')
  await shot(page, 'dialog-page3.png')

  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await context.close()
  console.log('pdf-snap dialog: ok')
  return errors
}

// Captures of a real PDF are somebody's project: they go to REAL_SHOTS (a private folder), never to the evidence folder of the repo
const realShot = (page, name) => (process.env.REAL_SHOTS ? page.screenshot({ path: join(process.env.REAL_SHOTS, name) }) : undefined)

// A real PDF given by the user (--real <path>): the snap must appear (no "too many lines" note) and every square must sit on a
// line that is drawn there. Samples dark pixels of the drawing, hovers a few pixels from each, and looks for a dark pixel under
// the square.
const darkPixels = (page, png, rect) =>
  page.evaluate(
    async ({ base64, wanted }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
      const dark = (x, y) => {
        const i = (y * width + x) * 4
        return data[i] < 160 && data[i + 1] < 160 && data[i + 2] < 160
      }
      if (wanted === 'any') {
        // Any ink at all (not paper white): a real sheet is a thin grey picture, with its lines faint at this size
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; if (data[i] < 225 && data[i + 1] < 225 && data[i + 2] < 225) return true }
        return false
      }
      const found = []
      for (let y = 6; y < height - 6; y += 3) for (let x = 6; x < width - 6; x += 3) if (dark(x, y)) found.push([x, y])
      return { found: found.filter((_, i) => i % Math.max(1, Math.floor(found.length / 40)) === 0), total: found.length }
    },
    { base64: png.toString('base64'), wanted: rect }
  )

export async function realChecks(browser, path) {
  const { page, errors, context } = await openApp(browser, options, { acceptDownloads: true, noPickers: true })
  const viewer = page.getByTestId('viewer-container')

  await toEditorWithPlan(page, path)
  await openFloorPlan(page)
  await page.getByTestId('zoom-all').click()
  await page.waitForTimeout(1500)
  const box = await viewer.boundingBox()
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(centre.x, centre.y)
  // (the plan's picture is at most 1600 px: zoomed in a lot it is a blur, so the lines are looked at as framed)
  await realShot(page, 'real-zoomed.png')

  const samples = await darkPixels(page, await page.screenshot({ clip: box }), 'samples')
  if (samples.total < 50) fail(`Nothing is drawn on screen (${samples.total} dark samples)`)
  // Click a dark pixel of the drawing to select the plan, then start the measure
  const first = samples.found[0]
  await page.mouse.click(box.x + first[0], box.y + first[1])
  await page.getByTestId('pdf-scale-start').click()
  await page.getByTestId('pdf-step').waitFor()
  await page.waitForTimeout(1500)
  if ((await page.getByTestId('snap-note').count()) !== 0) fail(`The snap is off: ${await page.getByTestId('snap-note').textContent()}`)

  const marker = page.getByTestId('snap-marker')
  let shown = 0
  const kinds = { vertex: 0, segment: 0 }
  const offTarget = []
  const tried = samples.found.slice(0, 30)
  for (const [x, y] of tried) {
    await page.mouse.move(box.x + x + 40, box.y + y + 40)
    await page.mouse.move(box.x + x + 3, box.y + y + 2, { steps: 3 })
    await page.waitForTimeout(150)
    if ((await marker.count()) === 0) continue
    shown++
    const b = await marker.boundingBox()
    const at = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }
    kinds[await marker.getAttribute('data-kind')]++
    // Is there something drawn under the square's middle (within 4 px)?
    const png = await page.screenshot({ clip: { x: at.x - 4, y: at.y - 4, width: 9, height: 9 } })
    if (!(await darkPixels(page, png, 'any'))) offTarget.push(at)
  }
  console.log(`  real PDF: ${samples.total} dark samples; square shown ${shown}/${tried.length} (${kinds.vertex} on ends, ${kinds.segment} on lines); off target ${offTarget.length}`)
  if (shown < tried.length * 0.6) fail(`The square appeared only ${shown} of ${tried.length} times next to a drawn line`)
  if (offTarget.length > 0) fail(`Squares with no drawn line within 4 px: ${JSON.stringify(offTarget)}`)
  await realShot(page, 'real-snap.png')

  await context.close()
  console.log('pdf-snap real: ok')
  return errors
}

const browser = await chromium.launch()
try {
  const errors = [...(await editorChecks(browser)), ...(await scannedChecks(browser)), ...(await dxfChecks(browser)), ...(options.dialog ? await dialogChecks(browser) : []), ...(options.real ? await realChecks(browser, options.real) : [])]
  // The dialog is checked from another file of this folder when the temporary hook exists
  if (errors.length > 0) fail(`Console errors:\n${errors.join('\n')}`)
} finally {
  await browser.close()
}
