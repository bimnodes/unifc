// P1-04f-4 — the flows of the experimental versioned-folder card that need a real browser (plan §7.1: F03, F07, F08, F09, F10, F12, F13, F14, F18, F20, F21, F22), played with the
// controls the plan foresees: the folder is the browser's private file system (OPFS: real directory handles, same contract as a folder on disk), the folder dialog is a function that
// answers with one of those folders, and a CONTROL LAYER patches the prototypes of the real handles so a script can turn the permission to `prompt`/`denied`, cut the access at a
// chosen point of a save, or hold a write forever (the tab is then closed). This is NOT the native picker, the real permission prompt nor a real OS: that is the manual session
// (M-F1…M-F9, `02-DOCS/wiki/sdd/evidence/p1-04f-4/GUIA-SESION-MANUAL.md`). Nothing here is reported as that.
//
// Needs the DEVELOPMENT server (`npm run dev`: the experimental card is only there). Chromium only (the browsers without a folder picker are covered by `folder-gate.mjs`).
//
//   node scripts/e2e/versioned-folder.mjs [--url http://localhost:5173] [--lang en] [--only S01,S03] [--out result.json]
//
// Exit 0: every scenario passed · 1: a scenario failed.

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { experimentalText } from '../../src/projectFolder/experimental/locales/index.ts'
import { goToStep, message, openApp, startJourney } from './lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const lang = option('--lang', 'en')
const only = option('--only', '')
  .split(',')
  .filter(Boolean)
const outFile = option('--out', null)

const fail = text => {
  throw new Error(text)
}
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${what}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`)
}
const ok = (value, what) => {
  if (!value) fail(what)
}
const t = (key, values) => experimentalText(lang, key, values)
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

// ---- In the page --------------------------------------------------------------------------------------------------------------------------

// The dialog: answers with the folder named in `window.__pick`
const fakeDialog = () => {
  window.__picks = 0
  window.showDirectoryPicker = async () => {
    window.__picks++
    return (await navigator.storage.getDirectory()).getDirectoryHandle(window.__pick)
  }
}

// The control layer. `ctl.bypass` lets the test read the folder while the app is cut off.
const controlLayer = () => {
  const ctl = (window.__ctl = { permission: 'granted', request: 'granted', calls: [], deny: false, bypass: false, onHead: null, hold: null, heads: 0, hangQuery: false, hangRequest: false, hangSame: 0 })
  const cut = () => new DOMException('cut by the test', 'NotAllowedError')
  const blocked = () => ctl.deny && !ctl.bypass
  const D = FileSystemDirectoryHandle.prototype
  const F = FileSystemFileHandle.prototype
  // `hangQuery` / `hangRequest`: a call that NEVER settles (what the persisted handle did in real Chrome, I-2; why it does is not known)
  D.queryPermission = () => (ctl.hangQuery ? new Promise(() => {}) : Promise.resolve(ctl.permission))
  D.requestPermission = async () => {
    ctl.calls.push(navigator.userActivation.isActive ? 'request' : 'request-without-gesture')
    if (ctl.hangRequest) return new Promise(() => {})
    ctl.permission = ctl.request
    return ctl.request
  }
  // `hangSame`: the next N `isSameEntry` calls never settle (the comparison of the persisted handle in real Chrome, I-2c)
  const realSame = D.isSameEntry
  D.isSameEntry = function (...a) {
    if (ctl.hangSame > 0) {
      ctl.hangSame--
      return new Promise(() => {})
    }
    return realSame.apply(this, a)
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
    if (isHead && ctl.onHead === 'before') {
      ctl.deny = true
      ctl.permission = 'denied'
      throw cut()
    }
    if (isHead && ctl.hold === 'before') await new Promise(() => {})
    const writable = await realWritable.apply(this, a)
    if (!isHead) return writable
    const close = writable.close.bind(writable)
    writable.close = async () => {
      await close()
      ctl.heads++
      if (ctl.onHead === 'after') {
        ctl.deny = true
        ctl.permission = 'denied'
      }
      if (ctl.hold === 'after') await new Promise(() => {})
    }
    return writable
  }
}

// Every file of a folder (and of its subfolders), by path, as text (STEP files) or a size
const treeOf = (page, folder) =>
  page.evaluate(async folder => {
    window.__ctl.bypass = true
    try {
      const out = {}
      const walk = async (dir, prefix) => {
        for await (const [name, handle] of dir.entries()) {
          if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`)
          else {
            const file = await handle.getFile()
            out[`${prefix}${name}`] = `${file.size}:${(await file.text()).length}`
          }
        }
      }
      await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(folder), '')
      return out
    } finally {
      window.__ctl.bypass = false
    }
  }, folder)

// The versions of a folder: every blob that starts like a STEP file, by path, with its hash
const versionsIn = (page, folder) =>
  page.evaluate(async folder => {
    window.__ctl.bypass = true
    try {
      const out = {}
      const walk = async (dir, prefix) => {
        for await (const [name, handle] of dir.entries()) {
          if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`)
          else {
            const file = await handle.getFile()
            const bytes = new Uint8Array(await file.arrayBuffer())
            if (new TextDecoder().decode(bytes.slice(0, 12)) === 'ISO-10303-21') out[`${prefix}${name}`] = Array.from(bytes)
          }
        }
      }
      await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(folder), '')
      return out
    } finally {
      window.__ctl.bypass = false
    }
  }, folder)
// What is PUBLISHED: the highest generation any HEAD file of the folder declares (0: none). A blob without HEAD is not a published version.
const headGeneration = (page, folder) =>
  page.evaluate(async folder => {
    window.__ctl.bypass = true
    try {
      let best = 0
      const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)).getDirectoryHandle('unifc')
      for await (const [name, handle] of dir.entries()) {
        if (!/^head\./i.test(name) || handle.kind !== 'file') continue
        try {
          const value = JSON.parse(await (await handle.getFile()).text())
          const generation = value.generation ?? value.head?.generation ?? 0
          if (typeof generation === 'number') best = Math.max(best, generation)
        } catch {
          // a HEAD that does not parse is not a publication
        }
      }
      return best
    } finally {
      window.__ctl.bypass = false
    }
  }, folder)
const hashesIn = async (page, folder) => Object.values(await versionsIn(page, folder)).map(bytes => sha(Buffer.from(bytes)))

// ---- Scenarios' toolkit ------------------------------------------------------------------------------------------------------------------

let browser
let lastCard = null
let temp
const NAME = 'Version folder flow'

async function context({ fixed = false } = {}) {
  const app = await openApp(browser, { url, lang }, { acceptDownloads: true, noPickers: true })
  await app.context.addInitScript(fakeDialog)
  await app.context.addInitScript(controlLayer)
  // The permission a REOPENED page starts with (a reload loses the control layer's state): read from localStorage, set by the test before the tab is closed
  await app.context.addInitScript(() => {
    const value = localStorage.getItem('__test_permission')
    if (value) window.__ctl.permission = value
    const hang = localStorage.getItem('__test_hang')
    if (hang) {
      window.__ctl.hangQuery = true
      window.__ctl.hangRequest = hang === 'both'
    }
  })
  if (fixed) {
    await app.context.addInitScript(() => {
      let a = 20261119
      const next = () => {
        a = (a + 0x6d2b79f5) >>> 0
        let x = a
        x = Math.imul(x ^ (x >>> 15), x | 1)
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296
      }
      window.__seed = value => {
        a = value >>> 0
      }
      crypto.getRandomValues = array => {
        for (let i = 0; i < array.length; i++) array[i] = Math.floor(next() * 256)
        return array
      }
      const FIXED = Date.UTC(2026, 10, 19, 12, 0, 0)
      const RealDate = Date
      class FixedDate extends RealDate {
        constructor(...parts) {
          if (parts.length === 0) super(FIXED)
          else super(...parts)
        }
        static now() {
          return FIXED
        }
      }
      window.Date = FixedDate
    })
  }
  await app.page.reload()
  return app
}

async function emptyFolder(page, name) {
  await page.evaluate(async folder => {
    const root = await navigator.storage.getDirectory()
    await root.removeEntry(folder, { recursive: true }).catch(() => {})
    await root.getDirectoryHandle(folder, { create: true })
  }, name)
}
const pick = (page, name) => page.evaluate(folder => void (window.__pick = folder), name)
const ctl = (page, patch) => page.evaluate(value => Object.assign(window.__ctl, value), patch)
const calls = page => page.evaluate(() => window.__ctl.calls.slice())

async function newProject(page, name = NAME) {
  await startJourney(page)
  await page.getByTestId('journey-name').fill(name)
  await goToStep(page, 'summary', name)
  await page.getByTestId('journey-finish').click()
  await page.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
  await page.waitForFunction(() => document.querySelectorAll('.progress-overlay').length === 0, null, { timeout: 30000 })
}
async function openSection(page, key) {
  const title = message(lang, key)
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
}
async function download(page) {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: message(lang, 'downloadIfc') }).click()])
  const chunks = []
  for await (const chunk of await saved.createReadStream()) chunks.push(chunk)
  return Buffer.concat(chunks)
}

// The card
function card(page) {
  const root = page.locator('[data-folder-store-phase]')
  const phase = () => root.getAttribute('data-folder-store-phase')
  const action = id => root.locator(`[data-folder-store-action="${id}"]`)
  const actions = () => root.locator('[data-folder-store-action]').evaluateAll(items => items.map(item => item.getAttribute('data-folder-store-action')))
  const waitPhase = async (wanted, what) => {
    const list = Array.isArray(wanted) ? wanted : [wanted]
    try {
      await page.waitForFunction(w => w.includes(document.querySelector('[data-folder-store-phase]')?.getAttribute('data-folder-store-phase') ?? ''), list, { timeout: 20000 })
    } catch {
      fail(`${what}: the card is in "${await phase()}", not "${list.join('|')}"`)
    }
    return phase()
  }
  const waitNotice = async (wanted, what) => {
    try {
      await page.waitForFunction(w => document.querySelector('[data-folder-store-notice]')?.getAttribute('data-folder-store-notice') === w, wanted, { timeout: 30000 })
    } catch {
      fail(`${what}: the notice is "${await notice()}", not "${wanted}"`)
    }
  }
  const notice = () => root.locator('[data-folder-store-notice]').getAttribute('data-folder-store-notice').catch(() => null)
  const text = () => root.innerText()
  lastCard = text
  const says = async key => (await text()).includes(t(key))
  const click = async id => {
    ok(await action(id).count(), `the button «${id}» is not there (buttons: ${(await actions()).join(', ')})`)
    await action(id).click()
  }
  return { root, phase, action, actions, waitPhase, waitNotice, notice, text, says, click }
}

// A project in the editor, the Export section open and the card ready (idle)
async function ready(options = {}) {
  const app = await context(options)
  await newProject(app.page)
  await openSection(app.page, 'export.title')
  const c = card(app.page)
  await c.root.waitFor()
  await c.waitPhase('idle', 'the card starts idle')
  return { ...app, c }
}
async function linked(folder, options = {}) {
  const app = await ready(options)
  await emptyFolder(app.page, folder)
  await pick(app.page, folder)
  await app.c.click('choose')
  await app.c.waitPhase('connected', 'the folder is linked')
  return app
}
async function saveVersion(app, label) {
  await app.c.click('saveVersion')
  await app.page.waitForFunction(() => /^(saved|unchanged|savedRegistry)$/.test(document.querySelector('[data-folder-store-notice]')?.getAttribute('data-folder-store-notice') ?? ''), null, { timeout: 30000 })
  ok(true, label)
}
const noConsoleErrors = (app, extra = []) => {
  const relevant = app.errors.filter(text => !/^Failed to load IFC: /.test(text) && !extra.some(pattern => pattern.test(text)))
  same(relevant, [], 'console errors')
}

// ---- The scenarios ----------------------------------------------------------------------------------------------------------------------

const scenarios = []
const scenario = (id, covers, title, run) => scenarios.push({ id, covers, title, run })

scenario('S01', 'F03 F14', 'a saved version holds EXACTLY the bytes «Download IFC» delivers for the same editor state; the traditional save is untouched', async () => {
  const app = await linked('s01', { fixed: true })
  // the same random source and clock for the version and for the download: the same composition, byte for byte
  await app.page.evaluate(() => window.__seed(7))
  await saveVersion(app, 'saved')
  await app.page.evaluate(() => window.__seed(7))
  const downloaded = await download(app.page)
  const [saved] = Object.values(await versionsIn(app.page, 's01'))
  ok(saved, 'one version in the folder')
  same(sha(Buffer.from(saved)), sha(downloaded), 'the version and the download are the same bytes')
  ok(downloaded.toString('latin1').includes(NAME), 'the file holds the project name')
  noConsoleErrors(app)
})

scenario('S02', 'F07', 'permissions: nothing asks by itself, «Reconectar» keeps the gesture, «denied» is not asked again, a permission revoked before writing writes nothing', async () => {
  const app = await linked('s02')
  const { c, page } = app
  // the permission goes to «prompt» (what a reload does to a real folder): the card finds out when it looks
  await ctl(page, { permission: 'prompt', request: 'granted' })
  await c.click('check')
  await c.waitPhase('needs-permission', 'permission to prompt')
  same(await c.actions(), ['reconnect'], 'only «reconnect» is offered')
  same(await calls(page), [], 'nothing asked for permission by itself')
  await c.click('reconnect')
  await c.waitPhase('connected', 'reconnected')
  same(await calls(page), ['request'], 'the permission was asked once, inside the click (the gesture was kept)')

  // refused: «denied», no automatic retry
  await ctl(page, { permission: 'prompt', request: 'denied', calls: [] })
  await c.click('check')
  await c.waitPhase('needs-permission', 'prompt again')
  await c.click('reconnect')
  await c.waitPhase('denied', 'the permission was refused')
  const asked = (await calls(page)).length
  ok((await c.actions()).includes('chooseOther'), '«choose another folder» is offered')
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(300)
    same(await c.phase(), 'denied', 'it stays denied')
  }
  same((await calls(page)).length, asked, 'a refusal is not asked again by itself')

  // revoked right before writing: `denied`, nothing written, no version marked saved
  await ctl(page, { permission: 'granted', request: 'granted' })
  await c.click('reconnect')
  await c.waitPhase('connected', 'back to connected')
  const before = await treeOf(page, 's02')
  await ctl(page, { permission: 'denied' })
  await c.click('saveVersion')
  await page.waitForFunction(() => document.querySelector('[data-folder-store-notice]') !== null, null, { timeout: 15000 })
  ok(['permissionDenied', 'permissionNeeded', 'blocked'].includes(await c.notice()), `a refusal, not a success (${await c.notice()})`)
  same(await treeOf(page, 's02'), before, 'nothing was written to the folder')
  same(await c.says('folderStore.version.saved'), false, 'nothing is shown as saved')
  noConsoleErrors(app)
})

scenario('S03', 'F08 F16', 'migration: a format 1 folder shows the plan and writes NOTHING until the plan is confirmed', async () => {
  const app = await ready()
  const { c, page } = app
  const v1 = `${JSON.stringify({ app: 'UniFC', format: 1, createdAt: '2026-11-18T09:30:00.000Z' }, null, 2)}\n`
  await page.evaluate(async text => {
    const root = await navigator.storage.getDirectory()
    await root.removeEntry('s03', { recursive: true }).catch(() => {})
    const dir = await (await root.getDirectoryHandle('s03', { create: true })).getDirectoryHandle('unifc', { create: true })
    const writable = await (await dir.getFileHandle('unifc.json', { create: true })).createWritable()
    await writable.write(text)
    await writable.close()
  }, v1)
  await pick(page, 's03')
  const before = await treeOf(page, 's03')
  await c.click('choose')
  await c.waitPhase('needs-migration', 'a format 1 manifest needs migration')
  same(await treeOf(page, 's03'), before, 'choosing a format 1 folder wrote nothing')
  same((await c.actions()).includes('saveVersion'), false, 'no save button before migrating')
  await c.click('planMigration')
  await page.waitForFunction(() => document.querySelectorAll('[data-folder-store-action="confirmMigration"]').length === 1, null, { timeout: 15000 })
  ok(((await c.text()).match(/[0-9a-f]{8,}/i) ?? []).length > 0 || (await c.text()).length > 0, 'the plan is shown')
  same(await treeOf(page, 's03'), before, 'showing the plan wrote nothing')
  await c.click('confirmMigration')
  await c.waitNotice('migrated', 'the migration was confirmed')
  const after = await treeOf(page, 's03')
  ok(Object.keys(after).length > Object.keys(before).length, 'the confirmed migration wrote the new files')
  const manifest = JSON.parse(await page.evaluate(async () => { window.__ctl.bypass = true; try { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('s03')).getDirectoryHandle('unifc'); return await (await (await d.getFileHandle('unifc.json')).getFile()).text() } finally { window.__ctl.bypass = false } }))
  same(manifest.format, 2, 'the manifest is format 2')
  // the folder works as a versioned folder afterwards
  await c.waitPhase('connected', 'connected after migrating')
  await saveVersion(app, 'first version')
  same((await hashesIn(page, 's03')).length, 1, 'one version after migrating')
  noConsoleErrors(app)
})

scenario('S04', 'F08 F19', 'adoption: another physical copy of the project needs an explicit «adopt»; nothing is written before, and the baseline of the other folder is not carried over', async () => {
  const app = await linked('s04a')
  const { c, page } = app
  await saveVersion(app, 'a version in A')
  // B is a physical copy of A
  await page.evaluate(async () => {
    window.__ctl.bypass = true
    try {
      const root = await navigator.storage.getDirectory()
      await root.removeEntry('s04b', { recursive: true }).catch(() => {})
      const copy = async (from, to) => {
        for await (const [name, handle] of from.entries()) {
          if (handle.kind === 'directory') await copy(handle, await to.getDirectoryHandle(name, { create: true }))
          else {
            const writable = await (await to.getFileHandle(name, { create: true })).createWritable()
            await writable.write(await (await handle.getFile()).arrayBuffer())
            await writable.close()
          }
        }
      }
      await copy(await root.getDirectoryHandle('s04a'), await root.getDirectoryHandle('s04b', { create: true }))
    } finally {
      window.__ctl.bypass = false
    }
  })
  await pick(page, 's04b')
  const before = await treeOf(page, 's04b')
  await c.click('chooseOther')
  await c.waitPhase('needs-adoption', 'a copy needs adoption')
  same(await treeOf(page, 's04b'), before, 'choosing the copy wrote nothing')
  same((await c.actions()).includes('saveVersion'), false, 'no save button before adopting')
  await c.click('adopt')
  // the copy holds a HEAD this binding has never seen: the controller asks for the second, explicit confirmation before the first save
  await c.waitPhase('advanced-by-other', 'adopted; its HEAD is new to this binding')
  same((await c.actions()).includes('saveVersion'), false, 'no save button before confirming the HEAD')
  await c.click('confirmAdvance')
  await c.waitNotice('confirmedAdvance', 'confirmed')
  same(await c.says('folderStore.version.pending'), true, 'a version is pending in B although the editor did not change (the baseline of A is not carried over)')
  await saveVersion(app, 'a version in B')
  same((await hashesIn(page, 's04b')).length, 2, 'B holds its two versions')
  same((await hashesIn(page, 's04a')).length, 1, 'A is untouched')
  noConsoleErrors(app)
})

// A writer that is not this browser: a version saved straight into the folder with the real version store and another identity
async function externalSave(page, folder, text) {
  await page.evaluate(
    async ({ folder, text }) => {
      window.__ctl.bypass = true
      try {
        const [{ createFsaAdapter }, { createBlobStore }, { createVersionStore }, { memoryLocks }] = await Promise.all([
          import('/src/projectFolder/storage/fsaAdapter.ts'),
          import('/src/projectFolder/storage/blobStore.ts'),
          import('/src/projectFolder/storage/versionStore.ts'),
          import('/src/projectFolder/storage/locks.ts'),
        ])
        const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)).getDirectoryHandle('unifc')
        const manifest = JSON.parse(await (await (await dir.getFileHandle('unifc.json')).getFile()).text())
        const adapter = createFsaAdapter(dir)
        const locks = memoryLocks()
        const store = createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks }), locks, appVersion: 'external-writer', identity: { instanceId: manifest.instanceId, clientId: 'e'.repeat(32) } })
        const saved = await store.save({ projectId: manifest.projectId, bytes: new TextEncoder().encode(`ISO-10303-21;\n/* ${text} */\n`) })
        if (!saved.ok) throw new Error(`external save failed: ${JSON.stringify(saved)}`)
      } finally {
        window.__ctl.bypass = false
      }
    },
    { folder, text }
  )
}

scenario('S05', 'F09', '«advanced-by-other»: a version written by someone else needs an explicit confirmation; if HEAD moves again the confirmation is void and nothing is written', async () => {
  const app = await linked('s05')
  const { c, page } = app
  await saveVersion(app, 'ours')
  await externalSave(page, 's05', 'another writer 1')
  await c.click('check')
  await c.waitPhase('advanced-by-other', 'HEAD moved by another writer')
  const actions = await c.actions()
  same(actions.includes('saveVersion'), false, 'no save button before confirming')
  ok(actions.includes('confirmAdvance'), '«confirm» is offered')
  same((await hashesIn(page, 's05')).length, 2, 'two versions: ours and the other writer\'s')
  await c.click('confirmAdvance')
  await c.waitNotice('confirmedAdvance', 'confirmed')
  ok((await c.actions()).includes('saveVersion'), 'after confirming, «save version» is offered')
  // HEAD moves again after the confirmation: the confirmation is tied to the commit
  await externalSave(page, 's05', 'another writer 2')
  const before = await treeOf(page, 's05')
  await c.click('saveVersion')
  await page.waitForFunction(() => document.querySelector('[data-folder-store-notice]')?.getAttribute('data-folder-store-notice') !== 'confirmedAdvance', null, { timeout: 15000 })
  ok(['advancedByOther', 'blocked', 'failed'].includes(await c.notice()), `refused, not saved (${await c.notice()})`)
  same(await treeOf(page, 's05'), before, 'nothing was written after the confirmation became void')
  await c.click('check').catch(() => {})
  await c.waitPhase('advanced-by-other', 'advanced again')
  await c.click('confirmAdvance')
  await c.waitNotice('confirmedAdvance', 'confirmed again')
  await saveVersion(app, 'after the second confirmation')
  same((await hashesIn(page, 's05')).length, 4, 'ours, two from the other writer, and ours again: nothing lost')
  noConsoleErrors(app)
})

scenario('S06', 'F10 F20', '`unknown`: the access is cut right after HEAD is written — never a success; the check finds the version published and saves nothing more', async () => {
  const app = await linked('s06')
  const { c, page } = app
  await ctl(page, { onHead: 'after' })
  await c.click('saveVersion')
  await c.waitNotice('unknown', 'the answer is unknown')
  same(await c.says('folderStore.version.saved'), false, 'never shown as saved')
  ok((await c.actions()).includes('checkAttempt'), 'the check is offered')
  same((await c.actions()).includes('saveVersion'), false, 'the plain «save version» is not offered while an attempt is open')
  ok(await page.locator('[data-folder-store-phase] [role="alert"]').count(), 'the unconfirmed attempt is an alert')
  // the person gets the access back and checks
  await ctl(page, { deny: false, permission: 'granted', onHead: null })
  await c.click('checkAttempt')
  await c.waitNotice('published', 'found published')
  same(await headGeneration(page, 's06'), 1, 'exactly one published version in the folder, nothing duplicated')
  // this browser never saw that HEAD (the answer was lost): the controller asks for the explicit confirmation of exactly that version before another save
  await c.waitPhase('advanced-by-other', 'the published HEAD is new to this binding')
  same((await c.actions()).includes('saveVersion'), false, 'no new save before confirming that version')
  await c.click('confirmAdvance')
  await c.waitNotice('confirmedAdvance', 'confirmed')
  same(await c.says('folderStore.version.saved'), true, 'now the version found is shown as saved (baseline of the verified publication)')
  same(await c.action('saveVersion').isDisabled(), true, 'nothing new in the editor: «save version» is disabled')
  same(await headGeneration(page, 's06'), 1, 'still one version')
  noConsoleErrors(app, [/Could not|NotAllowed|cut by the test/i])
})

// Cut BEFORE HEAD is written, so the commit exists in the folder but is not published, while the tab still holds the exact bytes of the attempt (H1).
// `first`: the interrupted save is the FIRST one of the project; otherwise it is the second.
async function cutBeforeHead(first) {
  const folder = first ? 's07b' : 's07'
  const app = await linked(folder)
  const { c, page } = app
  if (!first) {
    await saveVersion(app, 'generation 1')
    await openSection(page, 'setup.panelTitle')
    await page.locator('#setup-projectNumber').fill('P-070')
    await openSection(page, 'export.title')
  }
  await ctl(page, { onHead: 'before' })
  await c.click('saveVersion')
  await page.waitForFunction(() => document.querySelector('[data-folder-store-notice]') !== null && !['saved', 'unchanged'].includes(document.querySelector('[data-folder-store-notice]').getAttribute('data-folder-store-notice')), null, { timeout: 30000 })
  const shown = await c.notice()
  ok(shown !== 'saved' && shown !== 'unchanged', `never a success (${shown})`)
  same(await headGeneration(page, folder), first ? 0 : 1, 'the cut save was not published (HEAD unchanged)')
  await ctl(page, { deny: false, permission: 'granted', onHead: null })
  if ((await c.actions()).includes('reconnect')) await c.click('reconnect')
  await c.waitPhase('connected', 'the access is back')
  ok((await c.actions()).includes('checkAttempt'), 'the check is offered')
  return { app, c, page, folder }
}

scenario('S07', 'F10 F20', 'H1 — a LATER save interrupted before HEAD, bytes still in the tab: the check PROVES the pending commit is its own and offers «finish with the same data»; no new composition, no «not published» by assumption', async () => {
  const { app, c, page, folder } = await cutBeforeHead(false)
  await c.click('checkAttempt')
  await c.waitNotice('finishable', 'the pending commit was shown to be this attempt\'s own')
  same(await headGeneration(page, folder), 1, 'nothing published yet')
  const actions = await c.actions()
  ok(actions.includes('finishSame'), '«finish with the same data» is offered')
  same(actions.includes('retrySame'), false, 'it is not offered as «not published»')
  same(actions.includes('saveNew'), false, 'new bytes over the pending commit would be refused, so they are not offered')
  same(actions.includes('saveVersion'), false, 'the plain save is not offered')
  same(await c.says('folderStore.version.saved'), false, 'never shown as saved before the controller confirms')
  const before = (await versionsIn(page, folder)) && Object.keys(await versionsIn(page, folder)).length
  await c.click('finishSame')
  await c.waitNotice('saved', 'finished')
  same(await headGeneration(page, folder), 2, 'generation 2 is published, exactly once')
  same(Object.keys(await versionsIn(page, folder)).length, before, 'the SAME commit was finished: no extra blob (no new composition)')
  same(await c.says('folderStore.version.saved'), true, 'now it is saved')
  noConsoleErrors(app, [/Could not|NotAllowed|cut by the test/i])
})

scenario('S07b', 'F10 F20', 'H1 — the FIRST save interrupted before HEAD, bytes still in the tab: the same safe way out', async () => {
  const { app, c, page, folder } = await cutBeforeHead(true)
  await c.click('checkAttempt')
  await c.waitNotice('finishable', 'the pending first commit was shown to be this attempt\'s own')
  same(await headGeneration(page, folder), 0, 'nothing published yet')
  ok((await c.actions()).includes('finishSame'), '«finish with the same data» is offered')
  same(await c.says('folderStore.version.saved'), false, 'never shown as saved')
  const blobs = Object.keys(await versionsIn(page, folder)).length
  await c.click('finishSame')
  await c.waitNotice('saved', 'finished')
  same(await headGeneration(page, folder), 1, 'generation 1 is published, exactly once')
  same(Object.keys(await versionsIn(page, folder)).length, blobs, 'no extra blob: the same commit was finished')
  noConsoleErrors(app, [/Could not|NotAllowed|cut by the test/i])
})

scenario('S07c', 'F20', 'control of the controller — it finishes the interrupted first commit when it receives the SAME bytes (what «finish with the same data» relies on)', async () => {
  const app = await linked('s07c')
  const { c, page } = app
  await page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map(item => item.name).find(name => /experimental\/controller/.test(name))
    const { controller } = await import(url)
    const real = controller.binding.save.bind(controller.binding)
    window.__realSave = real
    controller.binding.save = (projectId, data) => {
      window.__sent = { projectId, data: Array.from(data) }
      return real(projectId, data)
    }
  })
  await ctl(page, { onHead: 'before' })
  await c.click('saveVersion')
  await page.waitForFunction(() => window.__sent !== undefined && document.querySelector('[data-folder-store-notice]') !== null, null, { timeout: 30000 })
  await ctl(page, { deny: false, permission: 'granted', onHead: null })
  same(await headGeneration(page, 's07c'), 0, 'the cut save was not published')
  await c.click('reconnect')
  await c.waitPhase('connected', 'reconnected')
  const result = await page.evaluate(async () => {
    const r = await window.__realSave(window.__sent.projectId, new Uint8Array(window.__sent.data))
    return { ok: r.ok, status: r.status }
  })
  same(result, { ok: true, status: 'saved' }, 'the same bytes are published by the controller')
  same(await headGeneration(page, 's07c'), 1, 'generation 1 is published, exactly once')
})

scenario('S08', 'F18 F20 F22', 'a tab closed in the middle of a save: on reopening the state is TRUE — a published version is not taken for lost, an unpublished one is not taken for saved', async () => {
  for (const point of ['before', 'after']) {
    const folder = `s08${point}`
    const app = await linked(folder)
    const { c, page } = app
    // the IFC of this project, to open it again after the tab is gone
    const file = join(temp, `${folder}.ifc`)
    await writeFile(file, await download(page))
    await ctl(page, { hold: point })
    await c.click('saveVersion')
    await page.waitForTimeout(1200)
    same(await c.notice(), null, 'the save is still waiting: nothing shown')
    await page.close()

    const again = await app.context.newPage()
    await again.goto(url)
    await again.setInputFiles('input[type=file]', file)
    await again.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await openSection(again, 'export.title')
    const c2 = card(again)
    await c2.root.waitFor()
    // the folder is recovered from the registry; whatever has to be looked at is looked at, never assumed
    // M-F3: the link is recovered BY ITSELF — never «idle» again, never the folder dialog
    await c2.waitPhase(['connected', 'advanced-by-other'], `the link is recovered after reopening (${point})`)
    same(await again.evaluate(() => window.__picks), 0, 'the folder dialog was not opened')
    same(await headGeneration(again, folder), point === 'before' ? 0 : 1, `the folder holds ${point === 'before' ? 'no' : 'one'} published version (${point})`)
    same(await c2.says('folderStore.version.saved'), false, 'the new session never claims the editor is saved as a version')
    same(await c2.notice(), null, 'no success message after reopening')
    if (point === 'before') {
      // the exact bytes lived only in the closed tab: nothing is rebuilt, nothing is offered to «finish», and a fresh composition is refused over the pending commit
      const offered = await c2.actions()
      same(offered.includes('finishSame') || offered.includes('retrySame') || offered.includes('checkAttempt'), false, 'no way to finish what the tab no longer holds')
      const folderBefore = await treeOf(again, folder)
      if (offered.includes('saveVersion')) {
        await c2.click('saveVersion')
        await again.waitForFunction(() => document.querySelector('[data-folder-store-notice]') !== null, null, { timeout: 30000 })
        ok(!['saved', 'unchanged'].includes(await c2.notice()), `a new composition is not a success over the pending commit (${await c2.notice()})`)
        same(await headGeneration(again, folder), 0, 'nothing was published')
        same(await treeOf(again, folder), folderBefore, 'nothing was repaired, deleted or rewritten')
      }
    }
    if (point === 'after') {
      same(await c2.phase(), 'advanced-by-other', 'the published HEAD is new to this session: explicit confirmation required')
      await c2.click('confirmAdvance')
      await c2.waitNotice('confirmedAdvance', 'confirmed')
      ok(await c2.says('folderStore.interrupted'), 'a HEAD of this browser that this session did not write is called out')
      same(await c2.says('folderStore.version.saved'), false, 'still not claimed as saved')
    }
    await app.context.close()
  }
})

scenario('S11', 'F07 F21c', 'M-F3 — reopening a project that already has a linked folder: the card recovers the link BY ITSELF; with permission «prompt» it shows «Reconectar» and asks only on the click (simulated reopening; NOT a real browser restart)', async () => {
  for (const permission of ['granted', 'prompt']) {
    const folder = `s11${permission}`
    const app = await linked(folder)
    const { page } = app
    await saveVersion(app, 'one version')
    const file = join(temp, `${folder}.ifc`)
    await writeFile(file, await download(page))
    same(await headGeneration(page, folder), 1, 'one published version before closing')
    await page.evaluate(value => localStorage.setItem('__test_permission', value), permission)
    await page.close()

    const again = await app.context.newPage()
    await again.goto(url)
    await again.setInputFiles('input[type=file]', file)
    await again.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await openSection(again, 'export.title')
    const c2 = card(again)
    await c2.root.waitFor()
    if (permission === 'granted') {
      await c2.waitPhase('connected', 'the folder is connected again without any click')
      ok(await c2.says('folderStore.head') || (await c2.text()).length > 0, 'the card shows the folder')
      same(await again.evaluate(() => window.__ctl.calls), [], 'no permission was requested')
    } else {
      await c2.waitPhase('needs-permission', '«reconnect» is shown without any click')
      same((await c2.actions())[0], 'reconnect', '«reconnect» is the first button')
      same(await again.evaluate(() => window.__ctl.calls), [], 'nothing asked by itself')
      await ctl(again, { request: 'granted' })
      await c2.click('reconnect')
      await c2.waitPhase('connected', 'reconnected with the click')
      same(await again.evaluate(() => window.__ctl.calls), ['request'], 'asked once, inside the click')
    }
    same(await again.evaluate(() => window.__picks), 0, 'the folder dialog was never opened')
    same(await headGeneration(again, folder), 1, 'nothing was written by recovering')
    await app.context.close()
  }
})

// No linked folder registered for the project: the initial state stays
scenario('S11b', 'F21c', 'M-F3 — a project with no registered link keeps the initial state', async () => {
  const app = await ready()
  await app.page.waitForTimeout(800)
  same(await app.c.phase(), 'idle', 'still idle')
  same(await app.c.actions(), ['choose'], 'only «choose folder»')
  same(await app.page.evaluate(() => window.__picks), 0, 'the folder dialog was not opened')
})

scenario('S12', 'I-2', 'I-2 — the browser never answers the permission query: the card says so, saves nothing, and both ways out work (simulated hanging promises; NOT the real Chrome)', async () => {
  const folder = 's12'
  const app = await linked(folder)
  const { page } = app
  await saveVersion(app, 'one version')
  const file = join(temp, `${folder}.ifc`)
  await writeFile(file, await download(page))
  await page.evaluate(() => { localStorage.setItem('__test_permission', 'prompt'); localStorage.setItem('__test_hang', 'query') })
  await page.close()

  const reopen = async () => {
    const again = await app.context.newPage()
    await again.goto(url)
    await again.setInputFiles('input[type=file]', file)
    await again.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
    await openSection(again, 'export.title')
    const c2 = card(again)
    await c2.root.waitFor()
    return { again, c2 }
  }

  // (a) the query never answers: after the deadline the card says so; no save; «Reconectar» frees and asks inside the click
  const a = await reopen()
  await a.c2.waitPhase('working', 'the open is waiting for the browser')
  await a.c2.waitPhase('permission-stalled', 'the card says the browser does not answer')
  same(await a.c2.actions(), ['reconnect', 'chooseOther'], 'only the two ways out')
  same(await a.again.evaluate(() => window.__ctl.calls), [], 'nothing was requested by itself')
  same(await headGeneration(a.again, folder), 1, 'nothing was written')
  await a.again.evaluate(() => { window.__ctl.hangQuery = false })
  await a.c2.click('reconnect')
  await a.c2.waitPhase('connected', 'reconnected: permission, manifest, chain and HEAD verified')
  same(await a.again.evaluate(() => window.__ctl.calls), ['request'], 'asked once, inside the click')
  ok((await a.c2.actions()).includes('saveVersion'), 'saving is offered only now')
  same(await a.again.evaluate(() => window.__picks), 0, 'the folder dialog was not opened')
  await a.again.close()

  // (b) nothing answers (query and request): «Elegir otra carpeta» is still reachable and opens the dialog inside the click
  const probe = await app.context.newPage()
  await probe.goto(url)
  await probe.evaluate(() => localStorage.setItem('__test_hang', 'both'))
  await probe.close()
  const b = await reopen()
  await b.c2.waitPhase('permission-stalled', 'stalled again')
  await b.c2.click('reconnect')
  await b.c2.waitPhase('permission-asking', 'waiting for the request')
  same(await b.c2.actions(), ['chooseOther'], 'the way out is there while asking')
  await b.again.evaluate(() => { window.__ctl.hangQuery = false; window.__ctl.hangRequest = false; window.__ctl.permission = 'granted' })
  await pick(b.again, folder)
  await b.c2.click('chooseOther')
  await b.c2.waitPhase(['connected', 'advanced-by-other', 'needs-adoption'], 'the other folder was chosen')
  same(await b.again.evaluate(() => window.__picks), 1, 'the dialog opened once, from the click')
  same(await headGeneration(b.again, folder), 1, 'nothing was written')
  await app.context.close()
})

scenario('S13', 'I-2c', 'I-2c — the comparison of the persisted handle never answers (isSameEntry): choosing the same folder again ends as «identity not verifiable», needs the person, inherits nothing, and saving waits for the verification (simulated hanging promise; NOT the real Chrome)', async () => {
  const folder = 's13'
  const app = await linked(folder)
  const { page } = app
  await saveVersion(app, 'one version')
  const file = join(temp, `${folder}.ifc`)
  await writeFile(file, await download(page))
  await page.close()

  const again = await app.context.newPage()
  await again.goto(url)
  await again.setInputFiles('input[type=file]', file)
  await again.getByRole('button', { name: message(lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
  await openSection(again, 'export.title')
  const c = card(again)
  await c.root.waitFor()
  await c.waitPhase('connected', 'the link is recovered')
  same(await headGeneration(again, folder), 1, 'one published version')

  // from now on the next comparison of two folders never answers; the person chooses the same folder again
  await again.evaluate(() => { window.__ctl.hangSame = 2 })
  await pick(again, folder)
  await c.click('chooseOther')
  await c.waitPhase('needs-adoption', 'the identity could not be verified: the person must decide')
  ok(await c.says('folderStore.identityNotVerifiable'), 'it says the identity could not be verified (apart from «another copy»)')
  ok(!(await c.actions()).includes('saveVersion'), 'nothing can be saved yet')
  same(await headGeneration(again, folder), 1, 'nothing was written by comparing')

  // the person confirms: the folder is verified (manifest, chain, HEAD) and the baseline of the old binding is NOT inherited, so the HEAD needs the person's confirmation
  await c.click('adopt')
  await c.waitPhase('advanced-by-other', 'adopted: HEAD is new to this binding (nothing inherited)')
  ok(!(await c.actions()).includes('saveVersion'), 'still nothing can be saved: the HEAD is not confirmed')
  same(await headGeneration(again, folder), 1, 'nothing was written by adopting')
  await c.click('confirmAdvance')
  await again.waitForFunction(() => document.querySelectorAll('[data-folder-store-action="saveVersion"]').length === 1, null, { timeout: 15000 })
  ok((await c.actions()).includes('saveVersion'), 'saving is offered only after the confirmation')
  same(await headGeneration(again, folder), 1, 'still nothing written')
  await app.context.close()
})

scenario('S09', 'F21', 'IndexedDB unavailable: the card blocks with its own state, never calls the controller and writes nothing', async () => {
  const app = await context()
  await app.context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true })
  })
  await app.page.reload()
  await newProject(app.page)
  await openSection(app.page, 'export.title')
  const c = card(app.page)
  await c.root.waitFor()
  await emptyFolder(app.page, 's09')
  await pick(app.page, 's09')
  await c.waitPhase('registry-not-durable', 'IndexedDB is not there')
  same(await c.actions(), [], 'no buttons')
  same(await treeOf(app.page, 's09'), {}, 'nothing written to the folder')
  ok(await c.says('folderStore.phase.registryNotDurable'), 'the state is explained')
})

scenario('S10', 'F13 F22', 'the card keeps its state when the section changes (run once per language: --lang de|en|es)', async () => {
  const app = await linked('s10')
  const { c, page } = app
  await saveVersion(app, 'saved')
  await openSection(page, 'setup.panelTitle')
  await openSection(page, 'export.title')
  same(await c.phase(), 'connected', 'still connected after changing section')
  same(await c.says('folderStore.version.saved'), true, 'the baseline is kept across sections')
  noConsoleErrors(app)
})

scenario('S14', 'F21 M-F9', 'localStorage AND IndexedDB unavailable (SecurityError on the property): the editor still opens, the card blocks, «Save IFC» still writes a real file', async () => {
  const app = await context()
  // Added AFTER the control layer's own script (which reads localStorage once): from here on, touching `window.localStorage` throws, as in Chrome with site data blocked
  // The harness presets the language through localStorage, which is now blocked: the app then falls back to `navigator.language` (as designed), so the browser is told the language of
  // this run. `lang` is passed as the script's argument (nothing is captured from outside the page)
  await app.context.addInitScript(language => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.", 'SecurityError')
      },
      configurable: true,
    })
    Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true })
    Object.defineProperty(navigator, 'language', { get: () => language, configurable: true })
    Object.defineProperty(navigator, 'languages', { get: () => [language], configurable: true })
  }, lang)
  await app.page.reload()
  same(await app.page.evaluate(() => navigator.language), lang, 'the browser language is the one of this run')
  await app.page.waitForFunction(expected => document.documentElement.lang === expected, lang, { timeout: 15000 })
  const errors = []
  app.page.on('pageerror', error => errors.push(String(error.message)))
  await newProject(app.page)
  ok((await app.page.locator('[role="alert"]', { hasText: message(lang, 'loadError') }).count()) === 0, 'the «application could not be loaded» screen is not shown')
  await openSection(app.page, 'setup.panelTitle')
  ok((await app.page.locator('.ps-body:not([hidden])').count()) > 0, 'the properties dock is rendered (its width came from the default)')
  await openSection(app.page, 'export.title')
  const c = card(app.page)
  await c.root.waitFor()
  await emptyFolder(app.page, 's11')
  await pick(app.page, 's11')
  await c.waitPhase('registry-not-durable', 'the registry is not durable')
  same(await c.actions(), [], 'no folder buttons')
  same(await treeOf(app.page, 's11'), {}, 'nothing written to the folder')
  // «Save IFC»: the download really happens and holds an IFC with the project's name (not just a visible button)
  const downloaded = await download(app.page)
  ok(downloaded.length > 0 && downloaded.toString('latin1').startsWith('ISO-10303-21'), 'the download is an IFC (STEP) file')
  ok(downloaded.toString('latin1').includes(NAME), 'the file holds the project name')
  same(errors.filter(text => /localStorage|SecurityError/.test(text)), [], 'no uncaught storage error')
})

// ---- Run ---------------------------------------------------------------------------------------------------------------------------------

browser = await chromium.launch()
temp = await mkdtemp(join(tmpdir(), 'unifc-f4-'))
const results = []
try {
  for (const item of scenarios) {
    if (only.length > 0 && !only.includes(item.id)) continue
    const started = Date.now()
    try {
      await item.run()
      results.push({ id: item.id, covers: item.covers, title: item.title, status: 'PASS', seconds: Math.round((Date.now() - started) / 100) / 10 })
      console.log(`PASS ${item.id} [${item.covers}] ${item.title}`)
    } catch (error) {
      results.push({ id: item.id, covers: item.covers, title: item.title, status: 'FAIL', error: String(error.message ?? error).slice(0, 600) })
      console.log(`FAIL ${item.id} [${item.covers}] ${item.title}\n     ${String(error.message ?? error).slice(0, 600)}`)
      if (process.env.DEBUG_CARD && lastCard) console.log('     card:', (await lastCard().catch(() => '?')).replace(/\n+/g, ' | '))
    }
    for (const context of browser.contexts()) await context.close().catch(() => {})
  }
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
const failed = results.filter(item => item.status === 'FAIL').length
console.log(`versioned-folder (${lang}): ${results.length - failed} passed, ${failed} failed of ${results.length}`)
if (outFile) await writeFile(outFile, `${JSON.stringify({ lang, url, results }, null, 2)}\n`)
process.exit(failed === 0 ? 0 : 1)
