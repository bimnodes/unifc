// Phase 2 of the new-project journey: files. A linked IFC (its floors, its drawing, replacing it),
// attached documents, a file that cannot be read, reopening a project that was linked, and opening
// existing files as before.

import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { readLinkedReference } from '../../src/newProject/linkedReference.ts'
import { bigIfc, makeAll, smallIfc } from './fixtures/make.mjs'
import { cases, currentStep, eventually, goToStep, message, openApp, phases, shot, startJourney } from './lib.mjs'
import { NAME, regression } from './phase1.mjs'

const fail = text => {
  throw new Error(text)
}

const waitStep = (page, id) => page.locator(`[data-step="${id}"]`).waitFor()
const home = page => page.locator('.home-screen')
const editorButton = (page, lang) => page.getByRole('button', { name: message(lang, 'downloadIfc') })
const attr = (page, name) => page.getByTestId('building-preview').getAttribute(name)
const dialog = page => page.getByRole('dialog')

// Opens a journey on the files screen
async function toFiles(page) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(NAME)
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'files')
}

// Goes back, one screen at a time, until the wanted one shows
async function backTo(page, id) {
  for (let guard = 0; guard < 12 && (await currentStep(page)) !== id; guard++) await page.getByTestId('journey-back').click()
  await waitStep(page, id)
}

async function give(page, ...files) {
  await page.getByTestId('journey-file-input').setInputFiles(files)
}

const levelRows = page =>
  page.getByTestId('journey-level-row').evaluateAll(rows =>
    rows.map(row => ({ name: row.querySelector('input[type=text]').value, elevation: row.querySelector('input[type=number]').value }))
  )

async function finishJourney(page, lang) {
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  await editorButton(page, lang).waitFor({ timeout: 60000 })
}

async function download(page, lang) {
  const [file] = await Promise.all([page.waitForEvent('download'), editorButton(page, lang).click()])
  const path = join(await mkdtemp(join(tmpdir(), 'unifc-linked-')), file.suggestedFilename())
  await file.saveAs(path)
  return path
}

async function linkedLevels(browser, options, dir) {
  const lang = 'en'
  const folder = await mkdtemp(join(tmpdir(), 'unifc-phase2-'))
  const files = await makeAll(folder)
  const { page, errors, context } = await openApp(browser, { ...options, lang })

  await toFiles(page)
  if (options.evidence) await shot(page, dir, 'phase2-files-empty.png')
  await give(page, files.ifc5)
  await page.getByTestId('journey-linked').waitFor()
  if (!(await page.getByTestId('journey-linked').textContent()).includes('levels-m.ifc')) fail('The linked file is not listed')
  if (options.evidence) await shot(page, dir, 'phase2-files-linked.png')

  // Its five floors replace the default ones, highest first, with the counters following
  await goToStep(page, 'levels')
  let rows = await levelRows(page)
  if (rows.map(row => row.name).join() !== 'Level 4,Level 3,Level 2,Level 1,Level 0') fail(`Floors are ${rows.map(row => row.name).join(', ')}`)
  if (!rows[0].elevation.includes('12')) fail(`Top floor elevation is ${rows[0].elevation}`)
  if ((await page.getByTestId('journey-above-value').textContent()) !== '4') fail('The counter above must follow the model')
  if (options.evidence) await shot(page, dir, 'phase2-levels-linked.png')

  // The model's floors cannot be changed while it is linked: counters, names and heights are locked
  for (const id of ['below-less', 'below-more', 'above-less', 'above-more']) {
    if (!(await page.getByTestId(`journey-${id}`).isDisabled())) fail(`The ${id} button must be locked with a linked model`)
  }
  const boxes = page.getByTestId('journey-level-row').locator('input:not([type=checkbox])')
  for (let i = 0; i < (await boxes.count()); i++) {
    if (!(await boxes.nth(i).isDisabled())) fail('A floor box must be locked with a linked model')
  }

  // Another model simply replaces the current one (no question), and its floors replace the others
  await backTo(page, 'files')
  await give(page, files.ifc5mm)
  await page.getByTestId('journey-linked').filter({ hasText: basename(files.ifc5mm) }).waitFor()
  if ((await dialog(page).count()) !== 0) fail('Replacing the linked model must not ask anything')
  if (options.evidence) await shot(page, dir, 'phase2-replace-ifc.png')
  await goToStep(page, 'levels')
  if ((await levelRows(page)).length !== 5) fail('The new model did not bring its five floors')

  // Removing the model frees the floors: the defaults are back and can be edited
  await backTo(page, 'files')
  await page.getByTestId('journey-unlink').click()
  await goToStep(page, 'levels')
  rows = await levelRows(page)
  if (rows.length !== 3) fail(`Removing the model must bring back the default floors: ${rows.map(row => row.name).join(', ')}`)
  await page.getByTestId('journey-level-row').first().locator('input[type=text]').fill('Galerie')

  // A floor edited by hand, then a model: it asks, and keeping mine keeps it
  await backTo(page, 'files')
  await give(page, files.ifc5)
  await dialog(page).waitFor()
  if (options.evidence) await shot(page, dir, 'phase2-replace-levels.png')
  await page.getByTestId('journey-dialog-stay').click()
  await dialog(page).waitFor({ state: 'detached' })
  await goToStep(page, 'levels')
  if (!(await levelRows(page)).some(row => row.name === 'Galerie')) fail('Keeping my floors lost the edited one')

  // And replacing them: the model's floors come back
  await backTo(page, 'files')
  await give(page, files.ifc5mm)
  await dialog(page).waitFor()
  await page.getByTestId('journey-dialog-confirm').click()
  await dialog(page).waitFor({ state: 'detached' })
  await goToStep(page, 'levels')
  rows = await levelRows(page)
  if (rows.some(row => row.name === 'Galerie') || rows.length !== 5) fail(`Replacing did not bring back the model's floors: ${rows.map(row => row.name).join(', ')}`)
  await context.close()

  // A model in millimetres reads as metres
  {
    const app = await openApp(browser, { ...options, lang })
    await toFiles(app.page)
    await give(app.page, files.ifc5mm)
    await app.page.getByTestId('journey-linked').waitFor()
    await goToStep(app.page, 'levels')
    const mm = await levelRows(app.page)
    if (mm.length !== 5 || Number(mm[0].elevation) !== 12000) fail(`Millimetres were not converted: ${mm[0]?.elevation}`)
    errors.push(...app.errors)
    await app.context.close()
  }

  // A model with no floors: a notice, and the default floors stay
  {
    const app = await openApp(browser, { ...options, lang })
    const empty = join(folder, 'no-floors.ifc')
    await writeFile(empty, smallIfc({ levels: 0 }))
    await toFiles(app.page)
    await give(app.page, empty)
    await app.page.getByTestId('journey-notice').waitFor()
    if ((await app.page.getByTestId('journey-notice').textContent()) !== message(lang, 'journey.notice.noLevels')) fail('Wrong notice for a model with no floors')
    await goToStep(app.page, 'levels')
    if ((await levelRows(app.page)).length !== 3) fail('The default floors must stay')
    errors.push(...app.errors)
    await app.context.close()
  }

  console.log('linked-levels: ok')
  return errors
}

async function linkedOnlyModel(browser, options, dir) {
  const lang = 'en'
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-phase2-')))
  const { page, errors, context } = await openApp(browser, { ...options, lang })

  await toFiles(page)
  await give(page, files.ifc5)
  await page.getByTestId('journey-linked').waitFor()
  await goToStep(page, 'levels')

  await eventually(async () => (await attr(page, 'data-mode')) === 'linked', 'the preview shows the linked model')
  if ((await attr(page, 'data-blocks')) !== '0') fail('The generated blocks must not be drawn next to the linked model')
  await eventually(async () => (await attr(page, 'data-linked')) === 'ready', 'the linked model is drawn', 60000)
  if (options.evidence) await shot(page, dir, 'phase2-preview-linked.png')
  if (page.workers().length < 1) fail('The linked model must be read by a worker')

  // Taking it away brings the blocks back, with the default floors (the model's floors leave with it)
  await backTo(page, 'files')
  await page.getByRole('button', { name: `${message(lang, 'journey.files.remove')} levels-m.ifc` }).click()
  await goToStep(page, 'levels')
  await eventually(async () => (await attr(page, 'data-mode')) === 'building' && (await attr(page, 'data-blocks')) === '3', 'the default blocks come back')
  await eventually(async () => page.workers().length === 0, 'the worker ends when the model is removed')

  // Link again and leave: the worker ends with the journey
  await backTo(page, 'files')
  await give(page, files.ifc5)
  await page.getByTestId('journey-linked').waitFor()
  await goToStep(page, 'levels')
  await eventually(async () => (await attr(page, 'data-linked')) === 'ready', 'the linked model is drawn again', 60000)
  await page.getByTestId('journey-close').click()
  await page.getByTestId('journey-dialog-confirm').click()
  await home(page).waitFor()
  await eventually(async () => page.workers().length === 0, 'the worker ends when the journey is left')

  await context.close()
  console.log('linked-only-model: ok')
  return errors
}

async function attachments(browser, options, dir) {
  const lang = 'en'
  const folder = await mkdtemp(join(tmpdir(), 'unifc-phase2-'))
  const files = await makeAll(folder)
  const second = join(folder, 'second.dwg')
  const third = join(folder, 'third.dwg')
  const fourth = join(folder, 'fourth.dwg')
  for (const path of [second, third, fourth]) await writeFile(path, await readFile(files.dwg))
  const names = ['plan.dwg', 'second.dwg', 'fourth.dwg']
  const { page, errors, context } = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })

  await toFiles(page)
  // One file per floor: the three floors of the default building get one each
  await goToStep(page, 'levels')
  const floorInputs = page.getByTestId('journey-level-file-input')
  await floorInputs.nth(0).setInputFiles(files.dwg)
  await floorInputs.nth(1).setInputFiles(second)
  await floorInputs.nth(2).setInputFiles(third)
  await eventually(async () => (await page.getByTestId('journey-attachment').count()) === 3, 'three attachments listed')
  // A floor with a file offers no button to add another: only to take it away
  if ((await page.getByTestId('journey-level-add-file').count()) !== 0) fail('A floor with a file must not offer to add another')

  // Choosing a file for a floor that has one (the input is still there for the dialog) replaces it
  await floorInputs.nth(2).setInputFiles(fourth)
  await eventually(async () => (await page.getByTestId('journey-attachment').count()) === 3, 'one file for the floor')
  if (!(await page.getByTestId('journey-level-files').nth(2).textContent()).includes('fourth.dwg')) fail('The new file must take the place of the old one')
  if ((await page.getByTestId('journey-level-files').nth(2).textContent()).includes('third.dwg')) fail('The old file must be gone')
  if ((await page.getByTestId('journey-plan').count()) !== 0) fail('A DWG is not drawn: it must not become a plan')
  if (options.evidence) await shot(page, dir, 'phase2-files-attached.png')

  // Take one away and put it back
  await page.getByRole('button', { name: `${message(lang, 'journey.files.remove')} second.dwg` }).click()
  await eventually(async () => (await page.getByTestId('journey-attachment').count()) === 2, 'one attachment removed')
  await floorInputs.nth(1).setInputFiles(second)
  await eventually(async () => (await page.getByTestId('journey-attachment').count()) === 3, 'attachment added again')

  await goToStep(page, 'summary')
  const summary = await page.getByTestId('journey-summary').textContent()
  for (const name of names) if (!summary.includes(name)) fail(`The summary lacks ${name}`)
  await page.getByTestId('journey-finish').click()
  await editorButton(page, lang).waitFor({ timeout: 60000 })

  // Objects list them by type (not Documentation); none is the linked model, and nothing is drawn
  await page.getByText(message(lang, 'objects.title'), { exact: true }).first().click()
  await page.locator('.ps-obj > summary').evaluateAll(rows => rows.forEach(row => row.click()))
  await eventually(async () => {
    const body = await page.locator('body').innerText()
    return names.every(name => body.includes(name))
  }, 'Objects list the three files')
  await page.getByText(message(lang, 'objects.title'), { exact: true }).first().click()
  await page.getByText(message(lang, 'docs.title'), { exact: true }).first().click()
  const docsBody = await page.locator('body').innerText()
  if (names.some(name => docsBody.includes(name))) fail('Documentation must not list the files')
  await page.getByText(message(lang, 'docs.title'), { exact: true }).first().click()
  if ((await page.getByTestId('linked-banner').count()) !== 0) fail('Attachments are not a linked model')
  if (options.evidence) await shot(page, dir, 'phase2-documentation.png')

  const saved = await readFile(await download(page, lang))
  if (readLinkedReference(saved) !== null) fail('Attachments must not be read back as a linked model')
  const text = saved.toString('latin1')
  // Each file is a document record and a reference (both marked), tied to the ground floor
  if ((text.match(/unifc:attachment/g) ?? []).length !== 6) fail('The IFC must hold three marked documents')
  if ((text.match(/IFCDOCUMENTINFORMATION/g) ?? []).length !== 3 || (text.match(/IFCRELASSOCIATESDOCUMENT/g) ?? []).length !== 3) fail('Each file needs its document information and association')

  await context.close()
  console.log('attachments-doc: ok')
  return errors
}

async function unreadable(browser, options, dir) {
  const lang = 'en'
  const folder = await mkdtemp(join(tmpdir(), 'unifc-phase2-'))
  const files = await makeAll(folder)
  const notes = join(folder, 'notes.txt')
  await writeFile(notes, 'hello')
  const { page, errors, context } = await openApp(browser, { ...options, lang })

  await toFiles(page)
  await give(page, files.broken)
  await page.getByTestId('journey-file-error').waitFor()
  if ((await page.getByTestId('journey-file-error').textContent()) !== message(lang, 'journey.error.unreadable')) fail('Wrong message for a file that cannot be read')
  if ((await page.getByTestId('journey-linked').count()) !== 0) fail('A file that cannot be read must not be linked')
  if (options.evidence) await shot(page, dir, 'phase2-files-error.png')

  await give(page, notes)
  await eventually(async () => (await page.getByTestId('journey-file-error').textContent()) === message(lang, 'journey.error.unsupported'), 'message for an unsupported type')

  // The journey goes on, and a good file afterwards clears the message
  await give(page, files.ifc5)
  await page.getByTestId('journey-linked').waitFor()
  if ((await page.getByTestId('journey-file-error').count()) !== 0) fail('The message must go once a file is taken')
  await page.getByTestId('journey-next').click()
  await waitStep(page, 'type')

  await context.close()
  console.log('unreadable: ok')
  return errors
}

async function reopen(browser, options, dir) {
  const lang = 'en'
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-phase2-')))
  const { page, errors, context } = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })

  await toFiles(page)
  await give(page, files.ifc5)
  await page.getByTestId('journey-linked').waitFor()
  await finishJourney(page, lang)

  // The editor draws the linked model beside the project's own
  const banner = page.getByTestId('linked-banner')
  await eventually(async () => (await banner.getAttribute('data-state')) === 'ready', 'the editor draws the linked model', 60000)
  if (!(await banner.textContent()).includes('levels-m.ifc')) fail('The editor must name the linked model')
  if (options.evidence) await shot(page, dir, 'phase2-editor-linked.png')

  // The saved file says which one it was linked to, and not the attachment
  const path = await download(page, lang)
  if (readLinkedReference(await readFile(path)) !== 'levels-m.ifc') fail('The saved IFC must name the linked model')

  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await home(page).waitFor()

  // Reopened in the same browser: without handles (Safari, Firefox) the copy kept when it was linked is used
  await page.setInputFiles('input[type=file]', path)
  await editorButton(page, lang).waitFor({ timeout: 60000 })
  await banner.waitFor()
  await eventually(async () => (await banner.getAttribute('data-state')) === 'ready', 'the model comes back from the copy', 60000)
  if ((await page.getByTestId('linked-pick').count()) !== 0) fail('Nothing to point at once it is loaded')

  // Another browser knows nothing of it: the name shows, the model is missing, and the project opens all the same
  const other = await openApp(browser, { ...options, lang }, { acceptDownloads: true, noPickers: true })
  await other.page.setInputFiles('input[type=file]', path)
  await editorButton(other.page, lang).waitFor({ timeout: 60000 })
  const otherBanner = other.page.getByTestId('linked-banner')
  await otherBanner.waitFor()
  if ((await otherBanner.getAttribute('data-state')) !== 'missing') fail('Another browser has no linked model loaded')
  if (!(await otherBanner.textContent()).includes('levels-m.ifc')) fail('The reopened project must name its linked model')
  if (options.evidence) await shot(other.page, dir, 'phase2-reopen-missing.png')

  await other.page.getByTestId('linked-input').setInputFiles(files.ifc5)
  await eventually(async () => (await otherBanner.getAttribute('data-state')) === 'ready', 'the model is drawn once pointed at again', 60000)
  if ((await other.page.getByTestId('linked-pick').count()) !== 0) fail('Nothing to point at once it is loaded')
  errors.push(...other.errors)
  await other.context.close()

  await context.close()
  console.log('reopen: ok')
  return errors
}


// Chrome's file pickers, played with the browser's private file system: its handles are real ones, so the
// project can remember them. The test says which stored file the next dialog "picks".
const fakePickers = () => {
  window.__next = null
  const root = navigator.storage.getDirectory()
  window.showOpenFilePicker = async () => [await (await root).getFileHandle(window.__next)]
  window.showSaveFilePicker = async options => (await root).getFileHandle(options.suggestedName || 'saved.ifc', { create: true })
}

// With the browser's own dialog the linked model comes with its handle: the project, saved and opened again,
// finds the model where it was and draws it with nobody asking
async function reopenFound(browser, options, dir) {
  const lang = 'en'
  const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-phase2-')))
  const context = await browser.newContext({ viewport: { width: 1400, height: 850 } })
  await context.addInitScript(language => localStorage.setItem('unifc.language', language), lang)
  await context.addInitScript(fakePickers)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error).slice(0, 300)))
  await page.goto(options.url)

  // The model lives in the private file system, and the journey picks it with the dialog
  const text = await readFile(files.ifc5, 'utf8')
  await page.evaluate(async content => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle('levels-m.ifc', { create: true })
    const writable = await handle.createWritable()
    await writable.write(content)
    await writable.close()
    window.__next = 'levels-m.ifc'
  }, text)

  await toFiles(page)
  await page.getByTestId('journey-choose-files').click()
  await page.getByTestId('journey-linked').waitFor()
  await finishJourney(page, lang)
  const banner = page.getByTestId('linked-banner')
  await eventually(async () => (await banner.getAttribute('data-state')) === 'ready', 'the editor draws the linked model', 60000)

  // Saved (the dialog writes into the private file system) and read back
  await editorButton(page, lang).click()
  let bytes = null
  await eventually(async () => {
    const data = await page.evaluate(async () => {
      const names = []
      for await (const [name] of (await navigator.storage.getDirectory()).entries()) names.push(name)
      const saved = names.find(name => name !== 'levels-m.ifc')
      if (!saved) return null
      return Array.from(new Uint8Array(await (await (await (await navigator.storage.getDirectory()).getFileHandle(saved)).getFile()).arrayBuffer()))
    })
    bytes = data
    return Boolean(data && data.length > 0)
  }, 'the project is saved')
  const path = join(await mkdtemp(join(tmpdir(), 'unifc-linked-')), 'project.ifc')
  await writeFile(path, Buffer.from(bytes))
  if (readLinkedReference(await readFile(path)) !== 'levels-m.ifc') fail('The saved IFC must name the linked model')

  // Opened again: the model is found where it was, with no button to press
  await page.getByRole('button', { name: message(lang, 'backHome') }).click()
  await home(page).waitFor()
  await page.setInputFiles('input[type=file]', path)
  await editorButton(page, lang).waitFor({ timeout: 60000 })
  await eventually(async () => (await page.getByTestId('linked-banner').getAttribute('data-state')) === 'ready', 'the linked model comes back by itself', 60000)
  if ((await page.getByTestId('linked-pick').count()) !== 0) fail('Nothing to point at when the model was found')

  await context.close()
  console.log('reopen-found: ok')
  return errors
}

// An IFC of more than 256 MB, linked: read for its floors without holding it, drawn by the worker
async function bigLinked(browser, options, dir) {
  const lang = 'en'
  const folder = await mkdtemp(join(tmpdir(), 'unifc-phase2-big-'))
  const big = join(folder, 'big.ifc')
  await bigIfc(big, 300)
  const { page, errors, context } = await openApp(browser, { ...options, lang })

  await toFiles(page)
  await give(page, big)
  await page.getByTestId('journey-linked').waitFor({ timeout: 180000 })
  await goToStep(page, 'levels')
  const rows = await levelRows(page)
  if (rows.length !== 1 || rows[0].name !== 'EG') fail(`The huge model's floor was not read: ${JSON.stringify(rows)}`)
  await eventually(async () => (await attr(page, 'data-linked')) === 'ready', 'the huge model is drawn', 240000)
  if (options.evidence) await shot(page, dir, 'phase2-preview-big.png')

  await finishJourney(page, lang)
  await eventually(async () => (await page.getByTestId('linked-banner').getAttribute('data-state')) === 'ready', 'the editor draws the huge model', 240000)

  await context.close()
  console.log('big-linked: ok')
  return errors
}

const wrap = run => ({ browser, options, dir }) => run(browser, options, dir)

cases['2:linked-levels'] = wrap(linkedLevels)
cases['2:linked-only-model'] = wrap(linkedOnlyModel)
cases['2:attachments-doc'] = wrap(attachments)
cases['2:unreadable'] = wrap(unreadable)
cases['2:reopen'] = wrap(reopen)
cases['2:reopen-found'] = wrap(reopenFound)
cases['2:big-linked'] = wrap(bigLinked)
cases['2:regression'] = ({ browser, options }) => regression(browser, options)

phases['2'] = async ctx => [
  ...(await wrap(linkedLevels)(ctx)),
  ...(await wrap(linkedOnlyModel)(ctx)),
  ...(await wrap(attachments)(ctx)),
  ...(await wrap(unreadable)(ctx)),
  ...(await wrap(reopen)(ctx)),
  ...(await wrap(reopenFound)(ctx)),
  ...(await wrap(bigLinked)(ctx)),
  ...(await regression(ctx.browser, ctx.options)),
]

