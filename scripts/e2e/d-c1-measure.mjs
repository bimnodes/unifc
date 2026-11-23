// D-C1 — MEASUREMENT of the provisional budget of persistence (64 MiB per plan) and of the external backup, in a real Chromium. Nothing is invented: every number is read from an instrument
// and what no instrument gave is said «not measured». The instruments are those of P1-06d (`p1-06d-measure.mjs`): wall time; JS heap + ArrayBuffer backing stores through the DevTools protocol
// (`Runtime.getHeapUsage`, every ~15 ms, peak minus the level right before the operation: a long synchronous burst can fall between samples); the peak working set of the browser's processes as
// Windows reports it (`PeakWorkingSet64`; it only grows, so each run has its own browser; the figure is the busiest single process).
//
//   plan:<MiB>    a plan file of that size given the way a person gives it (a file on the disk, not held by the page): the persistence path of the editor — snapshot (size checked, read once, hashed),
//                 store (`add`), read-back by hash — then a recall by Identification and hash.
//   backup:<MiB>  a browser whose store holds legacy plan records adding up to that size (written by a SEPARATE browser run on the same profile, so the seeding does not pollute the peak):
//                 the external backup into a folder of the browser's file system, one volume at a time, each read back; then the whole set verified (every record reassembled).
//
//   node scripts/e2e/d-c1-measure.mjs [--url http://localhost:4198] [--cases plan:8,plan:32,plan:64,backup:200] [--repeat 3] [--out file.json]

import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import os from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { sleep } from './p1-06d-lib.mjs'

const MiB = 1024 * 1024
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:4198')
const repeat = Number(option('--repeat', '3'))
const outFile = option('--out', null)
const cases = option('--cases', 'plan:8,plan:32,plan:64,backup:200').split(',').map(item => {
  const [kind, size] = item.split(':')
  return { kind, size: Number(size), label: item }
})
const mib = bytes => Math.round((bytes / MiB) * 10) / 10

function osPeaks() {
  if (process.platform !== 'win32') return null
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Process -Name chrome-headless-shell -ErrorAction SilentlyContinue | Select-Object Id,PeakWorkingSet64,WorkingSet64 | ConvertTo-Json -Compress'], { encoding: 'utf8' })
    const rows = [].concat(out.trim() ? JSON.parse(out) : [])
    if (rows.length === 0) return null
    return { processes: rows.length, peakWorkingSetMiB: mib(Math.max(...rows.map(row => row.PeakWorkingSet64))), sumWorkingSetMiB: mib(rows.reduce((sum, row) => sum + row.WorkingSet64, 0)) }
  } catch (error) {
    return { error: String(error).split('\n')[0] }
  }
}

async function instrument(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.enable')
  const level = async () => {
    const usage = await cdp.send('Runtime.getHeapUsage')
    return usage.usedSize + usage.backingStorageSize
  }
  return async function measure(work) {
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {})
    const before = await level()
    let peak = before
    let running = true
    const sampler = (async () => {
      while (running) {
        try {
          peak = Math.max(peak, await level())
        } catch {
          break
        }
        await sleep(15)
      }
    })()
    const started = Date.now()
    let result
    let error = null
    try {
      result = await work()
    } catch (caught) {
      error = String(caught.message ?? caught).slice(0, 300)
    }
    running = false
    await sampler
    peak = Math.max(peak, await level().catch(() => peak))
    return { ms: Date.now() - started, heapBeforeMiB: mib(before), heapExtraMiB: mib(peak - before), result, error }
  }
}

// ---- plan:N -----------------------------------------------------------------------------------------------------------------------------------------

async function measurePlan(size) {
  const dir = await mkdtemp(join(tmpdir(), 'unifc-dc1-m-'))
  const path = join(dir, 'Plan.pdf')
  // a file that is NOT held by the page: written to the disk, handed over like a chosen file
  const chunk = Buffer.alloc(MiB)
  for (let i = 0; i < chunk.length; i++) chunk[i] = (i * 31) & 0xff
  const parts = []
  for (let i = 0; i < size; i++) {
    const copy = Buffer.from(chunk)
    copy.writeUInt32LE(i + 1, 0)
    parts.push(copy)
  }
  await writeFile(path, Buffer.concat(parts))
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] })
  try {
    const page = await (await browser.newContext()).newPage()
    let crashed = false
    page.on('crash', () => void (crashed = true))
    await page.goto(url)
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.id = 'measure-file'
      document.body.appendChild(input)
    })
    await page.setInputFiles('#measure-file', path)
    const baseline = osPeaks()
    const measure = await instrument(page)
    // phase 1: what happens when a plan is attached and kept — read once, hashed, stored, read back and compared
    const persist = await measure(() =>
      page.evaluate(async () => {
        const store = await import('/src/newProject/underlay/planStore.ts')
        const file = document.getElementById('measure-file').files[0]
        const t0 = performance.now()
        const snapshot = await store.snapshotPlan(file)
        if (!snapshot.ok) return { status: snapshot.code }
        const t1 = performance.now()
        const stored = await store.storePlan('0AbCdEfGhIjKlMnOpQrStU', 'aBcDeFgHiJkLmNoPqRsTuV', snapshot.snapshot)
        return { status: stored.ok ? stored.status : stored.code, snapshotMs: Math.round(t1 - t0), storeMs: Math.round(performance.now() - t1) }
      })
    )
    const afterPersist = osPeaks()
    // phase 2: reopening a project: the stored bytes are found by Identification and hash and verified
    const recall = await measure(() =>
      page.evaluate(async () => {
        const store = await import('/src/newProject/underlay/planStore.ts')
        const recalled = await store.recallPlanVersion('0AbCdEfGhIjKlMnOpQrStU', 'aBcDeFgHiJkLmNoPqRsTuV', (await (async () => { const shot = await store.snapshotPlan(document.getElementById('measure-file').files[0]); return shot.ok ? shot.snapshot.sha256 : '' })()))
        return { status: recalled.status }
      })
    )
    const run = { ms: persist.ms, heapBeforeMiB: persist.heapBeforeMiB, heapExtraMiB: persist.heapExtraMiB, result: persist.result, error: persist.error ?? recall.error, recall: { ms: recall.ms, heapExtraMiB: recall.heapExtraMiB, result: recall.result }, osAfterPersist: afterPersist }
    const peaks = osPeaks()
    return { case: `plan:${size}`, sizeMiB: size, crashed, baselineOs: baseline, os: peaks, ...run, extraOverSizeFactor: run.error ? null : Math.round((run.heapExtraMiB / size) * 100) / 100 }
  } finally {
    await browser.close()
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- backup:N --------------------------------------------------------------------------------------------------------------------------------------

async function measureBackup(total) {
  const profile = await mkdtemp(join(tmpdir(), 'unifc-dc1-profile-'))
  // 1) another browser run writes the legacy records on a profile, then closes
  const sizes = []
  for (let left = total; left > 0; ) {
    const next = Math.min(left, sizes.length % 2 === 0 ? 60 : 40)
    sizes.push(next)
    left -= next
  }
  {
    const context = await chromium.launchPersistentContext(profile, {})
    const page = await context.newPage()
    await page.goto(url)
    for (const [index, size] of sizes.entries()) {
      await page.evaluate(
        async ({ index, size }) => {
          const { rememberPlan } = await import('/src/newProject/underlay/planStore.ts')
          const bytes = new Uint8Array(size * 1024 * 1024)
          for (let i = 0; i < bytes.length; i += 4096) bytes[i] = (i / 4096 + index * 7) & 0xff
          bytes[0] = index + 1
          await rememberPlan(`OLDPROJECT000000000000${index}`, new File([bytes], `Antiguo-${index}.pdf`, { type: 'application/pdf' }))
        },
        { index, size }
      )
    }
    await context.close()
    await sleep(1500)
  }
  // 2) a new browser run on the same profile: the backup, measured
  const context = await chromium.launchPersistentContext(profile, { args: ['--enable-precise-memory-info'] })
  try {
    const page = await context.newPage()
    let crashed = false
    page.on('crash', () => void (crashed = true))
    await page.goto(url)
    const baseline = osPeaks()
    const measure = await instrument(page)
    const run = await measure(() =>
      page.evaluate(async () => {
        const { createBackup } = await import('/src/newProject/underlay/backup/planBackupFlow.ts')
        const { folderSink } = await import('/src/newProject/underlay/backup/planBackupBrowser.ts')
        const { createIdbSource } = await import('/src/newProject/underlay/backup/planBackupIdb.ts')
        const root = await navigator.storage.getDirectory()
        const dir = await root.getDirectoryHandle('measure-backup', { create: true })
        const store = new Map()
        const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value), removeItem: key => void store.delete(key) }
        const started = performance.now()
        const outcome = await createBackup({ source: createIdbSource(), storage, sink: folderSink(dir) })
        const names = []
        for await (const [name, handle] of dir.entries()) names.push({ name, bytes: (await handle.getFile()).size })
        return { status: outcome.status, code: outcome.status === 'failed' ? outcome.code : null, message: outcome.status === 'failed' ? outcome.message : null, volumes: names.length, volumeMiB: names.map(item => Math.round((item.bytes / 1048576) * 10) / 10), totalMs: Math.round(performance.now() - started) }
      })
    )
    const peaks = osPeaks()
    return { case: `backup:${total}`, totalMiB: total, records: sizes.length, recordMiB: sizes, crashed, baselineOs: baseline, os: peaks, ...run, extraOverSetFactor: run.error ? null : Math.round((run.heapExtraMiB / total) * 100) / 100 }
  } finally {
    await context.close()
    await rm(profile, { recursive: true, force: true })
  }
}

// ---- run -----------------------------------------------------------------------------------------------------------------------------------------------

const results = []
for (const item of cases) {
  for (let run = 1; run <= (item.kind === 'plan' && item.size < 64 ? 1 : repeat); run++) {
    const started = Date.now()
    let record
    try {
      record = item.kind === 'plan' ? await measurePlan(item.size) : await measureBackup(item.size)
    } catch (error) {
      record = { case: item.label, error: String(error.message ?? error).slice(0, 300) }
    }
    record.run = run
    record.wallMs = Date.now() - started
    results.push(record)
    console.log(JSON.stringify(record))
    await sleep(1500)
  }
}
const machine = { platform: process.platform, release: os.release(), cpu: os.cpus()[0]?.model, threads: os.cpus().length, totalRamGiB: Math.round(os.totalmem() / 1024 ** 3), node: process.version }
if (outFile) await writeFile(outFile, JSON.stringify({ url, date: new Date().toISOString(), machine, repeat, results }, null, 2))
