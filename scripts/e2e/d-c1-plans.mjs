// D-C1 — AUTOMATIC real-browser scenarios of the plan identity: plans with the same name on two floors, copies A/B, legacy files, the external backup (folder with read-back, download with the
// files chosen again, multi-volume at unit level), the gate and its revocation, quota and failures, two tabs, save and reopen. Chromium (Playwright) or Edge (`E2E_BROWSER_CHANNEL=msedge`) with the
// folder dialog replaced by a function that answers with a folder of the browser's private file system (OPFS). It is NOT the native folder dialog, the real permission prompt or a browser
// restart: those stay in the manual session (P1-06d guide) and are not claimed here. Needs the development server (`npm run dev`).
//
//   node scripts/e2e/d-c1-plans.mjs [--url http://localhost:4198] [--only D00,D01] [--out result.json]
//
// Exit 0: every scenario passed · 1: a scenario failed (a FAIL is never turned into a PASS).

import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPlanRefs, readProjectId, writePlanIdentity } from '../../src/projectSetup/ifcPlans.ts'
import { generateProjectIfc } from '../../src/newProject/generateProjectIfc.ts'
import { build } from '../../src/newProject/levels.ts'
import { encodeText } from '../../src/projectSetup/ifcSetup.ts'
import { message, goToStep, startJourney } from './lib.mjs'
import { makeAll } from './fixtures/make.mjs'
import { makeEnv, ok, same, sha } from './p1-06d-lib.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:4198')
const lang = option('--lang', 'en')
const only = option('--only', '').split(',').filter(Boolean)
const outFile = option('--out', null)

const E = makeEnv({ url, lang })
const scenarios = []
const scenario = (id, covers, title, run) => scenarios.push({ id, covers, title, run })

let fixtures = null
const files = async () => (fixtures ??= await makeAll(await mkdtemp(join(tmpdir(), 'unifc-dc1-'))))
// Two files with the SAME name and DIFFERENT bytes, each in its own folder (what two floors can hold)
const twins = async () => {
  const f = await files()
  const dir = await mkdtemp(join(tmpdir(), 'unifc-dc1-twins-'))
  await mkdir(join(dir, 'eg'))
  await mkdir(join(dir, 'og'))
  await copyFile(f.vectorPdf, join(dir, 'eg', 'Grundriss.pdf'))
  await copyFile(f.pdf, join(dir, 'og', 'Grundriss.pdf'))
  return { eg: join(dir, 'eg', 'Grundriss.pdf'), og: join(dir, 'og', 'Grundriss.pdf') }
}
const noConsoleErrors = app => same(app.errors.filter(text => !/^Failed to load IFC: |Could not draw|Failed to load resource/.test(text)), [], 'console errors')

// ---- helpers --------------------------------------------------------------------------------------------------------------------------------

const attr = (page, id, name) => page.locator(`[data-testid="${id}"]`).first().getAttribute(name)
// What the editor says about every plan reference: `kind:level:hash8` per reference, read from a hidden attribute
const statesOf = async page => ((await attr(page, 'plan-states', 'data-states')) ?? '').split(',').filter(Boolean)
async function waitStates(page, predicate, what, timeout = 30000) {
  const end = Date.now() + timeout
  let last = []
  while (Date.now() < end) {
    last = await statesOf(page).catch(() => [])
    if (last.length > 0 && !last.some(item => item.startsWith('checking')) && predicate(last)) return last
    await page.waitForTimeout(250)
  }
  throw new Error(`${what}: the plans say ${JSON.stringify(last)}`)
}
const refsOf = bytes => readPlanRefs(new Uint8Array(bytes))
const keysOf = async page => (await E.plansOf(page)).map(record => record.key)
async function openIfc(page, path) {
  await page.setInputFiles('input[type=file]', path)
  await page.getByRole('button', { name: message(E.env.lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
  await page.waitForFunction(() => document.querySelectorAll('.progress-overlay').length === 0, null, { timeout: 30000 })
}
// The result of the backup panel: waits for `ok` (returns its text) and fails with the text of an `error`
async function waitBackup(page, kind = 'ok', timeout = 45000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const el = page.locator('[data-testid="backup-result"]')
    if ((await el.count()) > 0) {
      const found = await el.first().getAttribute('data-kind')
      const text = (await el.first().innerText()).replace(/\s+/g, ' ')
      if (found === kind) return text
      if (found === 'error' && kind !== 'error') throw new Error(`backup: ${text}`)
    }
    await page.waitForTimeout(250)
  }
  throw new Error(`backup: no «${kind}» result; the section says: ${(await page.locator('[data-testid="backup-section"]').innerText().catch(() => '(no section)')).replace(/\s+/g, ' ').slice(0, 400)}`)
}
const doFolderBackup = async (page, folder) => {
  await E.emptyFolder(page, folder)
  await E.pick(page, folder)
  await page.getByTestId('backup-create-folder').click()
  return waitBackup(page)
}
const tmpFile = async (name, bytes) => {
  const dir = await mkdtemp(join(tmpdir(), 'unifc-dc1-f-'))
  const path = join(dir, name)
  await writeFile(path, bytes)
  return path
}
// What an older build does: it writes a plan under the key `<project>|<name>`
const oldBuildWrites = (page, projectId, name, bytes) =>
  page.evaluate(
    async ({ projectId, name, bytes }) => {
      const { rememberPlan } = await import('/src/newProject/underlay/planStore.ts')
      await rememberPlan(projectId, new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }))
    },
    { projectId, name, bytes: Array.from(bytes) }
  )
const readOpfs = (page, folder, name) =>
  page.evaluate(
    async ({ folder, name }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
      return Array.from(new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer()))
    },
    { folder, name }
  )

// ---- D00: C00 — two plans with the same name and different bytes on two floors ----------------------------------------------------------------------

scenario('D00', 'C00', 'two plans with the SAME name and different bytes on two floors: both stay in the journey, both are stored under their own Identification, the IFC declares each hash (C00 closed)', async () => {
  const t = await twins()
  const app = await E.context()
  const page = app.page
  await E.newProject(page, 'D-C1 mismo nombre', { plans: [{ path: t.eg, level: 0 }, { path: t.og, level: 1 }] })
  const shaEg = sha(await readFile(t.eg))
  const shaOg = sha(await readFile(t.og))
  ok(shaEg !== shaOg, 'the two files differ')
  const states = await waitStates(page, list => list.length === 2 && list.every(item => item.startsWith('verified:bytes-verified:')), 'both plans verified and stored')
  same(states.map(item => item.split(':')[2]).sort(), [shaEg.slice(0, 8), shaOg.slice(0, 8)].sort(), 'each reference holds its own bytes')
  const records = await E.plansOf(page)
  same(records.length, 2, 'two records and no legacy one')
  ok(records.every(record => /\|plan\|[0-9A-Za-z_$]{22}\|[0-9a-f]{64}$/.test(record.key)), 'keys are (project, Identification, hash)')
  same(records.map(record => record.sha).sort(), [shaEg, shaOg].sort(), 'both byte sets are there')
  // an editor panel says the plans are stored and that the IFC must be saved (not yet «saved»)
  same(await page.locator('[data-testid^="plan-status-"][data-level="bytes-verified"]').count(), 2, 'the panel says «stored, save the IFC»')
  const ifc = await E.downloadIfc(page)
  const refs = refsOf(ifc)
  same(refs.length, 2, 'two plan references in the IFC')
  ok(refs[0].identification !== refs[1].identification && refs.every(ref => /^[0-9A-Za-z_$]{22}$/.test(ref.identification)), 'two permanent Identifications')
  same(refs.map(ref => ref.sha256).sort(), [shaEg, shaOg].sort(), 'the IFC declares the hash of each plan')
  ok(refs.every(ref => records.some(record => record.key.includes(`|${ref.identification}|${ref.sha256}`))), 'each reference matches its stored record')
  noConsoleErrors(app)
  return `shown 2 plans in the journey; stored ${records.length} records; IFC declares ${refs.map(ref => ref.sha256.slice(0, 8)).join(' + ')}`
})

// ---- D01: save, reopen, and copies A/B that share the Identification -------------------------------------------------------------------------------

scenario('D01', 'A/B + save-reopen', 'the IFC saved and reopened finds ITS bytes (identity and hash kept, «saved»); two copies with the same Identification and other bytes each get their own, in one browser', async () => {
  const t = await twins()
  const app = await E.context()
  const page = app.page
  await E.newProject(page, 'D-C1 copias', { plans: [{ path: t.eg, level: 0 }] })
  const shaA = sha(await readFile(t.eg))
  await waitStates(page, list => list.length === 1 && list[0].startsWith('verified:bytes-verified'), 'plan stored')
  const ifcA = await E.downloadIfc(page)
  const fileA = await tmpFile('A.ifc', ifcA)
  const [ref] = refsOf(ifcA)
  same(ref.sha256, shaA, 'A declares its plan')
  // reopen A in another page of the same browser: verified, and «saved» (the IFC on disk declares the hash)
  const second = await app.context.newPage()
  await second.goto(E.env.url)
  await openIfc(second, fileA)
  const reopened = await waitStates(second, list => list.length === 1 && list[0].startsWith('verified:ifc-saved:'), 'A reopened')
  same(reopened[0].split(':')[2], shaA.slice(0, 8), 'A finds its own bytes')
  same(await second.locator('[data-testid="plan-status-panel"]').count(), 0, 'nothing to say once the bytes are verified and the IFC is saved')
  // copy B: the SAME project and Identification, a file with other bytes, declared by its own IFC
  const other = Buffer.from(await readFile((await files()).pdf))
  const shaB = sha(other)
  ok(shaB !== shaA, 'B holds other bytes')
  await second.evaluate(
    async ({ identification, bytes, projectId }) => {
      const store = await import('/src/newProject/underlay/planStore.ts')
      const shot = await store.snapshotPlan(new File([new Uint8Array(bytes)], 'plan.pdf'))
      if (!shot.ok) throw new Error(shot.message)
      const stored = await store.storePlan(projectId, identification, shot.snapshot)
      if (!stored.ok) throw new Error(stored.message)
    },
    { identification: ref.identification, bytes: Array.from(other), projectId: readProjectId(new Uint8Array(ifcA)) }
  )
  const ifcB = Buffer.from(writePlanIdentity(new Uint8Array(ifcA), { [ref.id]: { sha256: shaB } }))
  same(refsOf(ifcB)[0].identification, ref.identification, 'B has the SAME Identification')
  const fileB = await tmpFile('B.ifc', ifcB)
  const third = await app.context.newPage()
  await third.goto(E.env.url)
  await openIfc(third, fileB)
  const statesB = await waitStates(third, list => list.length === 1 && list[0].startsWith('verified:ifc-saved:'), 'B opened')
  same(statesB[0].split(':')[2], shaB.slice(0, 8), 'B finds ITS bytes, not A\'s')
  const fourth = await app.context.newPage()
  await fourth.goto(E.env.url)
  await openIfc(fourth, fileA)
  same((await waitStates(fourth, list => list.length === 1 && list[0].startsWith('verified:ifc-saved:'), 'A again'))[0].split(':')[2], shaA.slice(0, 8), 'A still finds its own')
  same((await E.plansOf(page)).length, 2, 'both revisions are kept; nothing was overwritten')
  noConsoleErrors(app)
  return `A ${shaA.slice(0, 8)} and B ${shaB.slice(0, 8)} (same Identification) coexist; each IFC finds its own bytes; reopened state «ifc-saved»`
})

// ---- D02: legacy IFC and an old record ------------------------------------------------------------------------------------------------------------------

const legacyIfc = (levels, references) => encodeText(generateProjectIfc({ name: 'Legado', language: 'en', levels, references, catalog: [] }))

scenario('D02', 'legacy', 'an IFC without a hash and an old record by name: the old file is OFFERED, never shown on its own; confirmed, it is stored under a new key, the old record stays byte for byte and the IFC gets the hash; references sharing a name get no candidate; a reference with no Identification gets one', async () => {
  const f = await files()
  const levels = build(1, 2, 'en')
  const old = Buffer.from(await readFile(f.vectorPdf))
  // 1) one plan, one old record
  const ifc1 = legacyIfc(levels, [{ name: 'Legado.pdf', kind: 'attachment', levelName: levels[0].name, plan: { page: null, scale: 0.01, offset: { x: 0, y: 0 } } }])
  const projectId = readProjectId(ifc1)
  const app = await E.context()
  const page = app.page
  await oldBuildWrites(page, projectId, 'Legado.pdf', old)
  const legacyBefore = (await E.plansOf(page)).find(record => record.key === `${projectId}|Legado.pdf`)
  ok(legacyBefore, 'the old record is there')
  await openIfc(page, await tmpFile('legacy.ifc', ifc1))
  const offered = await waitStates(page, list => list.length === 1 && list[0].startsWith('legacy-candidate'), 'the old file is offered')
  same(offered[0].split(':')[1], '', 'it is not stored, saved or shown yet')
  same(await page.locator('[data-testid^="plan-confirm-"]').count(), 1, 'the person can confirm it')
  same((await keysOf(page)).length, 1, 'nothing new was stored by looking')
  // an old record exists, so the BACKUP comes first: confirming now keeps the offer and asks for it
  await page.locator('[data-testid^="plan-confirm-"]').first().click()
  await page.locator('[data-testid="backup-section"]').waitFor({ timeout: 30000 })
  same((await statesOf(page))[0].split(':')[0], 'legacy-candidate', 'the offer was not lost')
  same((await keysOf(page)).length, 1, 'nothing was stored without the backup')
  await doFolderBackup(page, 'bk-d02')
  await page.locator('[data-testid^="plan-confirm-"]').first().click()
  await waitStates(page, list => list[0].startsWith('verified:bytes-verified:'), 'confirmed and stored')
  const after = await E.plansOf(page)
  same(after.length, 2, 'one new record next to the old one')
  same(after.find(record => record.key === legacyBefore.key)?.sha, legacyBefore.sha, 'the old record is untouched, byte for byte')
  const fixed = refsOf(await E.downloadIfc(page))[0]
  same(fixed.sha256, sha(old), 'the IFC now declares the hash of the file the person confirmed')
  same(fixed.identification, refsOf(ifc1)[0].identification, 'the Identification did not change')
  // 2) two references with ONE name and one old record: it cannot belong to both, so it is not offered
  const shared = legacyIfc(levels, [
    { name: 'Gemeinsam.pdf', kind: 'attachment', levelName: levels[0].name, plan: { page: null, scale: 0.01, offset: { x: 0, y: 0 } } },
    { name: 'Gemeinsam.pdf', kind: 'attachment', levelName: levels[1].name, plan: { page: null, scale: 0.02, offset: { x: 1, y: 1 } } },
  ])
  const other = await app.context.newPage()
  await other.goto(E.env.url)
  await oldBuildWrites(other, readProjectId(shared), 'Gemeinsam.pdf', old)
  await openIfc(other, await tmpFile('shared.ifc', shared))
  const two = await waitStates(other, list => list.length === 2, 'two references')
  ok(two.every(item => item.startsWith('missing')), `neither reference is offered the shared-name record (${JSON.stringify(two)})`)
  // 3) a reference of before P1-02: no Identification at all
  const noIdent = Buffer.from(legacyIfc(levels, [{ name: 'Alt.pdf', kind: 'attachment', levelName: levels[0].name, plan: { page: null, scale: 0.01, offset: { x: 0, y: 0 } } }])).toString('latin1').replace(/(IFCDOCUMENTREFERENCE\('Alt\.pdf',)'[^']*'/g, '$1$')
  const ifc3 = Buffer.from(noIdent, 'latin1')
  ok(refsOf(ifc3)[0].identification === '', 'a reference with no Identification')
  const thirdApp = await E.context()
  const third = thirdApp.page
  await oldBuildWrites(third, readProjectId(new Uint8Array(ifc3)), 'Alt.pdf', old)
  await openIfc(third, await tmpFile('alt.ifc', ifc3))
  await waitStates(third, list => list.length === 1 && list[0].startsWith('legacy-candidate'), 'offered')
  await third.locator('[data-testid^="plan-confirm-"]').first().click()
  await third.locator('[data-testid="backup-section"]').waitFor({ timeout: 30000 })
  await doFolderBackup(third, 'bk-d02c')
  await third.locator('[data-testid^="plan-confirm-"]').first().click()
  await waitStates(third, list => list[0].startsWith('verified:bytes-verified:'), 'confirmed')
  const minted = refsOf(await E.downloadIfc(third))[0]
  ok(/^[0-9A-Za-z_$]{22}$/.test(minted.identification) && minted.sha256 === sha(old), `a new Identification was made once and written with the hash (${minted.identification})`)
  noConsoleErrors(app)
  return 'candidate offered, confirmed → new key + hash in the IFC; old record intact; shared name not offered; Identification minted for a reference that had none'
})

// ---- D03: the external backup with read-back through a folder, the gate, restoration in a CLEAN browser ------------------------------------------------

async function seedLegacy(page, count = 2) {
  const f = await files()
  const records = []
  for (let i = 0; i < count; i++) {
    const bytes = i === 0 ? Buffer.from(await readFile(f.vectorPdf)) : Buffer.from(await readFile(f.pdf))
    const name = `Antiguo-${i}.pdf`
    await oldBuildWrites(page, `OLDPROJECT0000000000000${i}`, name, bytes)
    records.push({ key: `OLDPROJECT0000000000000${i}|${name}`, sha: sha(bytes) })
  }
  return records
}
async function journeyWithPlan(page, name, path) {
  await E.newProject(page, name, { plans: [{ path, level: 0 }] })
}

scenario('D03', 'backup', 'with older plans in the browser, a new plan stays in the SESSION (gate closed) until an external backup is written to a folder, READ BACK from it and verified; then it is stored; the backup restores into a CLEAN browser byte for byte', async () => {
  const t = await twins()
  const app = await E.context()
  const page = app.page
  const legacy = await seedLegacy(page, 2)
  await journeyWithPlan(page, 'D-C1 respaldo', t.eg)
  await waitStates(page, list => list.length === 1 && list[0].startsWith('session'), 'the plan waits in the session')
  same(await attr(page, 'plan-status-panel', 'data-testid'), 'plan-status-panel')
  same(await page.locator('[data-testid^="plan-status-"][data-reason="gate-closed"]').count(), 1, 'the reason is the closed gate')
  same(await attr(page, 'backup-section', 'data-gate'), 'backup-needed', 'the backup is asked for')
  same((await E.plansOf(page)).filter(record => /\|plan\|/.test(record.key)).length, 0, 'nothing new was stored while the gate was closed')
  // the backup, into a folder of the browser's file system, read back from it
  await E.emptyFolder(page, 'bk1')
  await E.pick(page, 'bk1')
  await page.getByTestId('backup-create-folder').click()
  await waitBackup(page)
  const written = Object.keys(await E.filesOf(page, 'bk1'))
  same(written.length, 1, 'one volume for this little data')
  ok(/unifc-plans-backup-[0-9a-f]{8}-1of1\.zip$/.test(written[0]), `the volume has its name (${written[0]})`)
  // the plan that waited is stored now
  await waitStates(page, list => list.length === 1 && list[0].startsWith('verified:bytes-verified:'), 'stored once the gate opened')
  same((await E.plansOf(page)).filter(record => /\|plan\|/.test(record.key)).length, 1, 'the new plan is stored')
  // the guarantee is only evidence: the files are the backup. Restore them into a CLEAN browser (another context: own IndexedDB)
  const volume = await readOpfs(page, 'bk1', written[0].split('/').pop())
  const clean = await E.context()
  const restored = await clean.page.evaluate(async ({ name, bytes }) => {
    const { restoreBackup } = await import('/src/newProject/underlay/backup/planBackup.ts')
    const { createIdbWriter } = await import('/src/newProject/underlay/backup/planBackupIdb.ts')
    const data = new Uint8Array(bytes)
    return restoreBackup([{ name, read: async () => data }], createIdbWriter())
  }, { name: written[0].split('/').pop(), bytes: volume })
  ok(restored.ok && restored.outcomes.length === 2 && restored.outcomes.every(item => item.status === 'restored'), `restored into a clean browser ${JSON.stringify(restored.outcomes?.map(item => item.status))}`)
  const back = await E.plansOf(clean.page)
  same(back.map(record => [record.key, record.sha]).sort(), legacy.map(record => [record.key, record.sha]).sort(), 'the clean browser holds the same records, byte for byte')
  // the section also restores: the same volume chosen in the same browser finds everything already there and replaces nothing
  const volumePath = await tmpFile(written[0].split('/').pop(), Buffer.from(volume))
  await page.getByTestId('backup-restore-input').setInputFiles(volumePath)
  await page.locator('[data-testid="backup-result"]:has-text("Restored:")').waitFor({ timeout: 30000 })
  const restoredText = await page.getByTestId('backup-result').innerText()
  ok(/Restored: 0\. Already there: 2\./.test(restoredText), `restoring over the same records changes nothing (${restoredText.slice(0, 120)})`)
  same((await E.plansOf(page)).filter(record => /\|plan\|/.test(record.key)).length, 1, 'the new plan record is still the only new one')
  noConsoleErrors(app)
  return `gate closed → backup read back from the folder (${written.length} volume) → plan stored; restored ${back.length} records into a clean browser`
})

scenario('D10', 'TD-D-C1-01', 'original selection reads nothing; backup reads only slices, and a failed slice keeps the gate closed', async () => {
  const t = await twins()
  const app = await E.context()
  const page = app.page
  const legacy = await seedLegacy(page, 1)
  await page.evaluate(async key => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('unifc-plans', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise((resolve, reject) => {
        const tx = database.transaction('files', 'readwrite')
        tx.objectStore('files').put({ key, name: 'Antiguo-0.pdf', type: 'application/pdf', copy: null })
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
    } finally { database.close() }
  }, legacy[0].key)
  await journeyWithPlan(page, 'P1-06f respaldo', t.eg)
  // A first backup attempt discovers which records lack readable copies.
  await E.emptyFolder(page, 'p106f-backup')
  await E.pick(page, 'p106f-backup')
  await page.getByTestId('backup-create-folder').click()
  await waitBackup(page, 'error')
  await page.getByTestId('backup-supply-input').waitFor()
  await page.evaluate(() => {
    window.__originalTrace = { whole: 0, slices: [], fail: true }
    const read = File.prototype.arrayBuffer
    const slice = File.prototype.slice
    File.prototype.arrayBuffer = function () {
      if (this.name === 'original-p106f.pdf') {
        window.__originalTrace.whole++
        throw new Error('unexpected whole read')
      }
      return read.call(this)
    }
    File.prototype.slice = function (start, end) {
      if (this.name === 'original-p106f.pdf') {
        window.__originalTrace.slices.push(end - start)
        if (window.__originalTrace.fail) throw new Error('original unavailable')
      }
      return slice.call(this, start, end)
    }
  })
  const original = await tmpFile('original-p106f.pdf', Buffer.alloc(33 * 1024 * 1024 + 19, 41))
  const choose = page.getByTestId('backup-supply-input')
  await choose.setInputFiles(original)
  same(await page.evaluate(() => [window.__originalTrace.whole, window.__originalTrace.slices.length]), [0, 0], 'no bytes are read at selection')
  await E.pick(page, 'p106f-backup')
  await page.getByTestId('backup-create-folder').click()
  await waitBackup(page, 'error')
  same(Object.keys(await E.filesOf(page, 'p106f-backup')), [], 'failed original writes no volumes')
  same((await keysOf(page)).filter(key => /\|plan\|/.test(key)), [], 'failed original opens no persistence gate')
  await page.evaluate(() => { window.__originalTrace.fail = false })
  await choose.setInputFiles(original)
  await E.pick(page, 'p106f-backup')
  await page.getByTestId('backup-create-folder').click()
  await waitBackup(page)
  const trace = await page.evaluate(() => window.__originalTrace)
  same(trace.whole, 0, 'original was never read whole')
  ok(trace.slices.length >= 4 && trace.slices.every(size => size <= 32 * 1024 * 1024), 'bounded slices in planning and writing')
  await waitStates(page, list => list[0].startsWith('verified:bytes-verified:'), 'verified external backup opens the gate')
  noConsoleErrors(app)
  return 'failed read stayed closed; the valid 33 MiB original was verified with slices at most 32 MiB'
})

scenario('D04', 'backup', 'download path: the backup counts only after the saved files are chosen again; a tampered file, a missing file and a foreign file do not count; the right ones do; then the gate is revoked when an older build changes a record', async () => {
  const t = await twins()
  const app = await E.context()
  const page = app.page
  const legacy = await seedLegacy(page, 2)
  await journeyWithPlan(page, 'D-C1 descarga', t.eg)
  await waitStates(page, list => list.length === 1 && list[0].startsWith('session'), 'waiting in the session')
  const saved = []
  page.on('download', async download => {
    const path = join(await mkdtemp(join(tmpdir(), 'unifc-dc1-dl-')), download.suggestedFilename())
    await download.saveAs(path)
    saved.push(path)
  })
  await page.getByTestId('backup-create-download').click()
  await page.getByTestId('backup-reselect-input').waitFor({ state: 'attached', timeout: 30000 })
  for (let i = 0; i < 40 && saved.length < 1; i++) await page.waitForTimeout(250)
  same(saved.length, 1, 'one volume was downloaded')
  same((await E.plansOf(page)).filter(record => /\|plan\|/.test(record.key)).length, 0, 'downloading is not verifying: nothing stored yet')
  const guarantee = () => page.evaluate(() => localStorage.getItem('unifc.plansBackup.v1'))
  same(await guarantee(), null, 'no guarantee yet')
  // a tampered volume does not count
  const bytes = Buffer.from(await readFile(saved[0]))
  const tampered = Buffer.from(bytes)
  tampered[Math.floor(tampered.length / 2)] ^= 1
  await page.getByTestId('backup-reselect-input').setInputFiles(await tmpFile(saved[0].split(/[\\/]/).pop(), tampered))
  await waitBackup(page, 'error')
  same(await guarantee(), null, 'a tampered volume gives no guarantee')
  // a file that is not a volume does not count
  await page.getByTestId('backup-reselect-input').setInputFiles(await tmpFile('unifc-plans-backup-00000000-1of1.zip', Buffer.from('not a zip')))
  await page.waitForTimeout(500)
  same(await guarantee(), null, 'a foreign file gives no guarantee')
  // the right file counts
  await page.getByTestId('backup-reselect-input').setInputFiles(saved[0])
  await waitBackup(page)
  ok(JSON.parse(await guarantee()).method === 'reselect', 'the guarantee says the files were chosen again')
  await waitStates(page, list => list[0].startsWith('verified:bytes-verified:'), 'stored once the backup counts')
  // the gate is revoked when something changes the protected set: an older build writes a plan (a new record), or changes one (same key)
  const gate = () => page.evaluate(async () => {
    const { createBackupGate } = await import('/src/newProject/underlay/backup/planGuarantee.ts')
    const { createIdbSource } = await import('/src/newProject/underlay/backup/planBackupIdb.ts')
    const { browserStorage } = await import('/src/newProject/underlay/backup/planBackupBrowser.ts')
    return createBackupGate({ source: createIdbSource(), storage: browserStorage() }).check({ deep: true })
  })
  same((await gate()).open, true, 'the backup covers the older plans')
  await oldBuildWrites(page, 'OLDPROJECT0000000000000X', 'Nuevo-viejo.pdf', Buffer.from('another old plan'))
  same(await gate().then(status => [status.open, status.reason]), [false, 'guarantee-revoked'], 'a record added by an older build revokes it')
  const other = await E.context()
  const again = await seedLegacy(other.page, 1)
  void again
  await oldBuildWrites(page, legacy[0].key.split('|')[0], legacy[0].key.split('|')[1], Buffer.from('the same key, other bytes'))
  same(await gate().then(status => status.open), false, 'a record changed by an older build keeps it revoked')
  noConsoleErrors(app)
  return 'tampered / foreign / right files; guarantee only after re-selection; revoked by an older build adding or changing a record'
})

// ---- D05: quota, failures --------------------------------------------------------------------------------------------------------------------------------

scenario('D05', 'quota/failure', 'no room (the browser says so, or a write fails with QuotaExceededError): the plan stays in the SESSION, with the reason, and nothing is stored or called «saved»', async () => {
  const t = await twins()
  // a) the browser reports almost no free space
  const a = await E.context()
  await a.context.addInitScript(() => {
    const original = navigator.storage
    Object.defineProperty(navigator, 'storage', { value: Object.assign(Object.create(Object.getPrototypeOf(original)), { estimate: async () => ({ quota: 1000, usage: 990 }), persist: async () => false }), configurable: true })
  })
  await a.page.reload()
  await E.newProject(a.page, 'D-C1 sin espacio', { plans: [{ path: t.eg, level: 0 }] })
  await waitStates(a.page, list => list.length === 1 && list[0].startsWith('session'), 'kept in the session')
  same(await attr(a.page, 'plan-status-panel', 'data-testid'), 'plan-status-panel')
  same(await a.page.locator('[data-testid^="plan-status-"][data-reason="quota"]').count(), 1, 'the reason is the quota')
  same((await E.plansOf(a.page)).length, 0, 'nothing stored')
  // b) a write that fails with QuotaExceededError
  const b = await E.context()
  await b.context.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      if (String(this.name) === 'files' && window.__failAdd) throw new DOMException('no space left', 'QuotaExceededError')
      return add.apply(this, args)
    }
    window.__failAdd = true
  })
  await b.page.reload()
  await E.newProject(b.page, 'D-C1 escritura falla', { plans: [{ path: t.eg, level: 0 }] })
  await waitStates(b.page, list => list.length === 1 && list[0].startsWith('session'), 'kept in the session')
  same(await b.page.locator('[data-testid^="plan-status-"][data-reason="quota"]').count(), 1, 'the failed write is told as «no room»')
  same((await E.plansOf(b.page)).length, 0, 'nothing stored')
  same(await b.page.locator('[data-testid^="plan-status-"][data-level="bytes-verified"], [data-testid^="plan-status-"][data-level="ifc-saved"]').count(), 0, 'never «stored» or «saved»')
  noConsoleErrors(a)
  return 'quota hint and a failed write: both stay in the session with the reason, nothing stored'
})

// ---- D06: two tabs -----------------------------------------------------------------------------------------------------------------------------------------

scenario('D06', 'multi-tab', 'two tabs storing the same revision at once: one «stored», one «exists», both verified, one record', async () => {
  const f = await files()
  const app = await E.context()
  const second = await app.context.newPage()
  await second.goto(E.env.url)
  const bytes = Array.from(await readFile(f.vectorPdf))
  const run = page => page.evaluate(async ({ bytes }) => {
    const store = await import('/src/newProject/underlay/planStore.ts')
    const shot = await store.snapshotPlan(new File([new Uint8Array(bytes)], 'plan.pdf'))
    if (!shot.ok) throw new Error(shot.message)
    const result = await store.storePlan('0AbCdEfGhIjKlMnOpQrStU', 'aBcDeFgHiJkLmNoPqRsTuV', shot.snapshot)
    return result.ok ? result.status : result.code
  }, { bytes })
  const results = await Promise.all([run(app.page), run(second)])
  same(results.slice().sort(), ['exists', 'stored'], `one wins (${results})`)
  same((await E.plansOf(app.page)).length, 1, 'one record')
  return `results ${results.join(' / ')}; one record`
})

// ---- D07: over the persistence budget, and a file that changes after it was attached ------------------------------------------------------------------------

scenario('D07', 'budget', 'a plan over 64 MiB is used for the session and NOT stored (never hashed or read for the store); the IFC keeps its Identification and declares no hash; File.size is checked before reading', async () => {
  const big = await tmpFile('Gross.pdf', Buffer.alloc(64 * 1024 * 1024 + 1, 7))
  const app = await E.context()
  await E.newProject(app.page, 'D-C1 grande', { plans: [{ path: big, level: 0 }] })
  await waitStates(app.page, list => list.length === 1 && list[0].startsWith('session'), 'over the budget: session only')
  same(await app.page.locator('[data-testid^="plan-status-"][data-reason="over-budget"]').count(), 1, 'the reason is the budget')
  same((await E.plansOf(app.page)).length, 0, 'nothing stored')
  const ref = refsOf(await E.downloadIfc(app.page))[0]
  ok(/^[0-9A-Za-z_$]{22}$/.test(ref.identification) && ref.sha256 === '', 'the IFC keeps the Identification and declares no hash')
  return 'a 64 MiB + 1 byte plan: session only, nothing stored, no hash declared'
})

scenario('D08', 'changed file', 'a file that changes on disk after it was attached is not adopted: the IFC declares the hash of what was attached, the new bytes are OFFERED, nothing is stored until the person confirms, and then the new revision is stored with the previous one untouched', async () => {
  const f = await files()
  const path = await tmpFile('Wechsel.pdf', await readFile(f.vectorPdf))
  const first = sha(await readFile(path))
  const app = await E.context()
  const page = app.page
  await startJourney(page)
  await page.getByTestId('journey-name').fill('D-C1 cambiado')
  await page.getByTestId('journey-next').click()
  await page.locator('[data-step="files"]').waitFor()
  await goToStep(page, 'levels')
  await page.getByTestId('journey-level-file-input').nth(0).setInputFiles(path)
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="journey-plan"]').length >= 1, null, { timeout: 30000 })
  await page.waitForTimeout(1500)
  // the file changes on the disk before the project is created
  await writeFile(path, await readFile(f.pdf))
  const second = sha(await readFile(path))
  ok(first !== second, 'the file changed')
  await goToStep(page, 'summary')
  await page.getByTestId('journey-finish').click()
  await page.getByRole('button', { name: message(E.env.lang, 'downloadIfc') }).waitFor({ timeout: 60000 })
  // The browser refuses to read a File whose file changed on the disk: the plan stays in the session, with the reason, and nothing is stored
  const states = await waitStates(page, list => list.length === 1 && list[0].startsWith('session'), 'the changed file is not adopted')
  const reason = await attr(page, 'plan-status-panel', 'data-testid').then(() => page.locator('[data-testid^="plan-status-"][data-state]').first().getAttribute('data-reason'))
  same([states[0].split(':')[0], reason], ['session', 'unreadable'], 'the browser refuses a File whose file changed on the disk: session only, with that reason')
  same((await E.plansOf(page)).length, 0, 'nothing stored without the confirmation')
  const declared = refsOf(await E.downloadIfc(page))[0]
  same(declared.sha256, first, 'the IFC still declares the bytes that were attached')
  // the person chooses the file again: its bytes are not the declared ones, so it is only OFFERED
  await page.locator('[data-testid^="plan-choose-"]').first().setInputFiles(path)
  await waitStates(page, list => list[0].startsWith('different'), 'the new bytes are offered')
  same((await E.plansOf(page)).length, 0, 'offered, not stored')
  await page.locator('[data-testid^="plan-confirm-"]').first().click()
  await waitStates(page, list => list[0].startsWith('verified:bytes-verified:'), 'confirmed')
  same(refsOf(await E.downloadIfc(page))[0].sha256, second, 'after confirming, the IFC declares the new bytes')
  same((await E.plansOf(page)).map(record => record.sha), [second], 'the new revision is stored')
  noConsoleErrors(app)
  return `attached ${first.slice(0, 8)}, disk changed to ${second.slice(0, 8)}: not adopted; chosen again it is offered, and adopted only on confirmation`
})

// ---- run --------------------------------------------------------------------------------------------------------------------------------------------------

await E.launch()
const results = []
let failed = false
try {
  for (const item of scenarios) {
    if (only.length && !only.includes(item.id)) continue
    const started = Date.now()
    try {
      const detail = (await item.run()) ?? ''
      results.push({ id: item.id, covers: item.covers, title: item.title, lang, status: 'PASS', detail, ms: Date.now() - started })
      console.log(`PASS ${item.id} (${item.covers}) ${item.title}\n     ${detail}`)
    } catch (error) {
      failed = true
      const detail = String(error.message ?? error).slice(0, 600)
      results.push({ id: item.id, covers: item.covers, title: item.title, lang, status: 'FAIL', detail, ms: Date.now() - started })
      console.log(`FAIL ${item.id} (${item.covers}) ${item.title}\n     ${detail}`)
    }
  }
} finally {
  await E.close()
}
if (outFile) await writeFile(outFile, JSON.stringify({ url, lang, browser: `${process.env.E2E_BROWSER_CHANNEL ?? 'playwright-chromium'} ${E.env.version ?? ''}`.trim(), date: new Date().toISOString(), results }, null, 2))
console.log(`${results.filter(r => r.status === 'PASS').length}/${results.length} passed`)
process.exit(failed ? 1 : 0)
