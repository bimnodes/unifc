// P1-06d — shared pieces of the real-browser checks of the experimental packages section (P1-06c) and of the engines under it (P1-06a/b/b′).
//
// What this is: Chromium driven by Playwright against the DEVELOPMENT server (`npm run dev`: the experimental card is only there). The folder is the browser's private file system
// (OPFS: real directory handles, the same contract as a folder on disk); the folder dialog is a function that answers with one of those folders; a CONTROL LAYER patches the
// handles' prototypes so a script can turn the permission to `prompt`/`denied` or cut the access at a chosen point. It is NOT the native picker, the real permission prompt or a real
// operating system. What needs those is the manual session and is reported as such (see the plan, §6) — nothing here is reported as manual.

import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { experimentalText } from '../../src/projectFolder/experimental/locales/index.ts'
import { goToStep, message, openApp, startJourney } from './lib.mjs'

export const sha = bytes => createHash('sha256').update(bytes).digest('hex')
export const fail = text => {
  throw new Error(text)
}
export const ok = (value, what) => {
  if (!value) fail(what)
}
export const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${what}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`)
}
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// ---- In the page --------------------------------------------------------------------------------------------------------------------------

// The dialog answers with the folder named in `window.__pick`
export const fakeDialog = () => {
  window.__picks = 0
  window.showDirectoryPicker = async () => {
    window.__picks++
    return (await navigator.storage.getDirectory()).getDirectoryHandle(window.__pick)
  }
}

// The control layer (same idea as `versioned-folder.mjs`, which is not modified). `ctl.bypass` lets the test read the folder while the app is cut off.
export const controlLayer = () => {
  const ctl = (window.__ctl = { permission: 'granted', request: 'granted', calls: [], deny: false, bypass: false, onHead: null, hold: null, heads: 0, writes: 0, denyAfterWrites: null })
  const cut = () => new DOMException('cut by the test', 'NotAllowedError')
  const blocked = () => ctl.deny && !ctl.bypass
  const D = FileSystemDirectoryHandle.prototype
  const F = FileSystemFileHandle.prototype
  D.queryPermission = () => Promise.resolve(ctl.permission)
  D.requestPermission = async () => {
    ctl.calls.push(navigator.userActivation.isActive ? 'request' : 'request-without-gesture')
    ctl.permission = ctl.request
    return ctl.request
  }
  for (const name of ['getDirectoryHandle', 'getFileHandle']) {
    const real = D[name]
    D[name] = function (...a) {
      if (blocked()) return Promise.reject(cut())
      return real.apply(this, a)
    }
  }
  const realEntries = D.entries
  D.entries = function () {
    if (blocked()) throw cut()
    return realEntries.call(this)
  }
  const realGetFile = F.getFile
  F.getFile = function () {
    if (blocked()) return Promise.reject(cut())
    return realGetFile.call(this)
  }
  const realWritable = F.createWritable
  F.createWritable = async function (...a) {
    if (blocked()) throw cut()
    const isHead = /^head\./i.test(this.name)
    if (!isHead && ctl.denyAfterWrites !== null && ctl.writes >= ctl.denyAfterWrites) {
      ctl.deny = true
      ctl.permission = 'denied'
      throw cut()
    }
    if (isHead && ctl.onHead === 'before') {
      ctl.deny = true
      ctl.permission = 'denied'
      throw cut()
    }
    if (isHead && ctl.hold === 'before') await new Promise(() => {})
    const writable = await realWritable.apply(this, a)
    if (!isHead) {
      const close = writable.close.bind(writable)
      writable.close = async () => {
        await close()
        ctl.writes++
      }
      return writable
    }
    const close = writable.close.bind(writable)
    writable.close = async () => {
      await close()
      ctl.heads++
      if (ctl.onHead === 'after') {
        ctl.deny = true
        ctl.permission = 'denied'
      }
    }
    return writable
  }
}

// ---- The environment ----------------------------------------------------------------------------------------------------------------------

export function makeEnv({ url, lang, browserType = chromium }) {
  const env = { url, lang, browser: null, browserType }
  const t = (key, values) => experimentalText(env.lang, key, values)

  async function launch() {
    // E2E_BROWSER_CHANNEL=msedge|chrome runs the same scenarios in the installed branded browser instead of Playwright's Chromium
    env.browser = await browserType.launch(process.env.E2E_BROWSER_CHANNEL && browserType === chromium ? { channel: process.env.E2E_BROWSER_CHANNEL } : {})
    env.version = env.browser.version()
    return env.browser
  }
  async function close() {
    await env.browser?.close()
  }

  // A browser context with the dialog, the control layer and (optionally) a fixed random source and clock. Contexts are separate browsers: own IndexedDB and own OPFS.
  // `fakes: false` leaves the browser as it is (no folder dialog, no control layer): what Firefox and WebKit really are
  async function context({ fakes = env.fakes ?? true } = {}) {
    const app = await openApp(env.browser, { url, lang: env.lang }, { acceptDownloads: true, noPickers: true })
    if (fakes) {
      await app.context.addInitScript(fakeDialog)
      await app.context.addInitScript(controlLayer)
      await app.page.reload()
    }
    return app
  }

  const pick = (page, name) => page.evaluate(folder => void (window.__pick = folder), name)
  const ctl = (page, patch) => page.evaluate(value => Object.assign(window.__ctl, value), patch)
  const calls = page => page.evaluate(() => window.__ctl.calls.slice())

  async function emptyFolder(page, name) {
    await page.evaluate(async folder => {
      const root = await navigator.storage.getDirectory()
      await root.removeEntry(folder, { recursive: true }).catch(() => {})
      await root.getDirectoryHandle(folder, { create: true })
    }, name)
  }

  // Every file of a folder by path with its size and SHA-256 (read with the control layer bypassed: the test looks, the app stays cut off)
  const filesOf = (page, folder) =>
    page.evaluate(async folder => {
      window.__ctl.bypass = true
      try {
        const out = {}
        const hex = async buffer => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(b => b.toString(16).padStart(2, '0')).join('')
        const walk = async (dir, prefix) => {
          for await (const [name, handle] of dir.entries()) {
            if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`)
            else {
              // a file of an attempt can be renamed or removed between the listing and the read while the app is writing: that entry is simply not there any more
              try {
                const buffer = await (await handle.getFile()).arrayBuffer()
                out[`${prefix}${name}`] = { size: buffer.byteLength, sha: await hex(buffer) }
              } catch (error) {
                if (error?.name !== 'NotFoundError') throw error
              }
            }
          }
        }
        await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(folder), '')
        return out
      } finally {
        window.__ctl.bypass = false
      }
    }, folder)

  // The text of one file of a folder
  const textOf = (page, folder, path) =>
    page.evaluate(
      async ({ folder, path }) => {
        window.__ctl.bypass = true
        try {
          let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
          const parts = path.split('/')
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
          return await (await (await dir.getFileHandle(parts.at(-1))).getFile()).text()
        } catch {
          return null
        } finally {
          window.__ctl.bypass = false
        }
      },
      { folder, path }
    )

  // ---- the editor's plan store (IndexedDB `unifc-plans`, store `files`): what the browser holds for this origin
  const plansOf = page =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('unifc-plans')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            if (!db.objectStoreNames.contains('files')) return resolve([])
            const q = db.transaction('files').objectStore('files').getAll()
            q.onsuccess = async () => {
              const out = []
              for (const record of q.result) {
                const copy = record.copy
                const buffer = copy instanceof Blob ? await copy.arrayBuffer() : copy instanceof ArrayBuffer ? copy : copy?.buffer ?? null
                const hex = buffer ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(b => b.toString(16).padStart(2, '0')).join('') : null
                out.push({ key: record.key, name: record.name, size: buffer ? buffer.byteLength : null, sha: hex, handle: Boolean(record.handle) })
              }
              db.close()
              resolve(out)
            }
          }
        })
    )
  const clearPlans = page =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('unifc-plans')
          open.onsuccess = () => {
            const tx = open.result.transaction('files', 'readwrite')
            tx.objectStore('files').clear()
            tx.oncomplete = () => {
              open.result.close()
              resolve(true)
            }
            tx.onerror = () => reject(tx.error)
          }
        })
    )

  // ---- the editor
  async function newProject(page, name, { plans = [] } = {}) {
    await startJourney(page)
    await page.getByTestId('journey-name').fill(name)
    if (plans.length === 0) {
      await goToStep(page, 'summary', name)
    } else {
      await page.getByTestId('journey-next').click()
      await page.locator('[data-step="files"]').waitFor()
      await goToStep(page, 'levels')
      for (const [index, file] of plans.entries()) {
        await page.getByTestId('journey-level-file-input').nth(file.level ?? index).setInputFiles(file.path)
        await page.waitForFunction(count => document.querySelectorAll('[data-testid="journey-plan"]').length >= count, index + 1, { timeout: 30000 })
      }
      await goToStep(page, 'summary')
    }
    await page.getByTestId('journey-finish').click()
    await page.getByRole('button', { name: message(env.lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await page.waitForFunction(() => document.querySelectorAll('.progress-overlay').length === 0, null, { timeout: 30000 })
  }
  async function openSection(page, key) {
    const title = message(env.lang, key)
    if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
    await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
    await page.locator('.ps-body:not([hidden])').first().waitFor()
  }
  async function downloadIfc(page) {
    const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: message(env.lang, 'downloadIfc') }).click()])
    return streamOf(saved)
  }
  async function setField(page, value) {
    await openSection(page, 'setup.panelTitle')
    await page.locator('#setup-projectNumber').fill(value)
  }

  // ---- the version card
  function card(page) {
    const root = page.locator('[data-folder-store-phase]')
    const phase = () => root.getAttribute('data-folder-store-phase')
    const action = id => root.locator(`[data-folder-store-action="${id}"]`)
    const actions = () => root.locator('[data-folder-store-action]').evaluateAll(items => items.map(item => item.getAttribute('data-folder-store-action')))
    const waitPhase = async (wanted, what, timeout = 20000) => {
      const list = Array.isArray(wanted) ? wanted : [wanted]
      try {
        await page.waitForFunction(w => w.includes(document.querySelector('[data-folder-store-phase]')?.getAttribute('data-folder-store-phase') ?? ''), list, { timeout })
      } catch {
        fail(`${what}: the card is in "${await phase()}", not "${list.join('|')}"`)
      }
      return phase()
    }
    const notice = () => root.locator('[data-folder-store-notice]').getAttribute('data-folder-store-notice').catch(() => null)
    const waitNotice = async (wanted, what) => {
      const list = Array.isArray(wanted) ? wanted : [wanted]
      try {
        await page.waitForFunction(w => w.includes(document.querySelector('[data-folder-store-notice]')?.getAttribute('data-folder-store-notice') ?? ''), list, { timeout: 30000 })
      } catch {
        fail(`${what}: the notice is "${await notice()}", not "${list.join('|')}"`)
      }
    }
    const text = () => root.innerText()
    const click = async id => {
      ok(await action(id).count(), `the button «${id}» is not there (buttons: ${(await actions()).join(', ')})`)
      await action(id).click()
    }
    return { root, phase, action, actions, waitPhase, notice, waitNotice, text, click }
  }

  async function ready({ plans = [], name = 'P1-06d ensayo' } = {}) {
    const app = await context()
    await newProject(app.page, name, { plans })
    await openSection(app.page, 'export.title')
    const c = card(app.page)
    await c.root.waitFor()
    await c.waitPhase(env.fakes === false ? ['idle', 'unsupported'] : 'idle', 'the card starts idle')
    return { ...app, c, pk: packages(app.page) }
  }
  // A project opened from an IFC file (the way a project made elsewhere, or by an older version, comes in)
  async function readyFromIfc(ifcFile) {
    const app = await context()
    await app.page.setInputFiles('input[type=file]', ifcFile)
    await app.page.getByRole('button', { name: message(env.lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await app.page.waitForFunction(() => document.querySelectorAll('.progress-overlay').length === 0, null, { timeout: 30000 })
    await openSection(app.page, 'export.title')
    const c = card(app.page)
    await c.root.waitFor()
    await c.waitPhase('idle', 'the card starts idle')
    return { ...app, c, pk: packages(app.page) }
  }
  // A project with a folder linked (empty folder `folder`)
  async function linked(folder, options = {}) {
    const app = await ready(options)
    await emptyFolder(app.page, folder)
    await pick(app.page, folder)
    await app.c.click('choose')
    await app.c.waitPhase('connected', 'the folder is linked')
    return app
  }
  async function saveVersion(app) {
    await app.c.click('saveVersion')
    await app.page.waitForFunction(() => /^(saved|savedRegistry)$/.test(document.querySelector('[data-folder-store-notice]')?.getAttribute('data-folder-store-notice') ?? ''), null, { timeout: 30000 })
  }
  // N versions, each different (the project number changes before each save)
  async function saveVersions(app, count, prefix = 'V') {
    for (let i = 1; i <= count; i++) {
      await setField(app.page, `${prefix}${i}`)
      await openSection(app.page, 'export.title')
      await app.c.root.waitFor()
      await saveVersion(app)
    }
  }

  // ---- the packages section
  function packages(page) {
    const root = page.locator('[data-packages-section]')
    const action = id => root.locator(`[data-packages-action="${id}"]`)
    const text = () => root.innerText()
    const actions = () => root.locator('[data-packages-action]').evaluateAll(items => items.map(item => item.getAttribute('data-packages-action')))
    // idle = the three buttons that are only ever disabled by «busy» (or by no project) are enabled again; the others (associate, import) can be disabled for their own reasons
    const waitIdle = () => page.waitForFunction(() => ['verifyHistory', 'exportVersions', 'exportProject'].every(id => { const b = document.querySelector(`[data-packages-action="${id}"]`); return b && !b.disabled }), null, { timeout: 120000 })
    async function exportPackage(kind) {
      const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), action(kind === 'project' ? 'exportProject' : 'exportVersions').click()])
      return { name: saved.suggestedFilename(), bytes: await streamOf(saved) }
    }
    async function pickPackage(bytes, name = 'package.unifc.zip') {
      await root.locator('[data-packages-input="package"]').setInputFiles({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) })
      await waitIdle()
    }
    async function importInto(folder) {
      await pick(page, folder)
      await action('import').click()
      await waitIdle()
    }
    return { root, action, text, actions, exportPackage, pickPackage, importInto, waitIdle }
  }

  return { env, t, launch, close, context, pick, ctl, calls, emptyFolder, filesOf, textOf, newProject, openSection, downloadIfc, setField, plansOf, clearPlans, card, ready, linked, saveVersion, saveVersions, packages, readyFromIfc }
}

export async function streamOf(download) {
  const chunks = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  return Buffer.concat(chunks)
}
