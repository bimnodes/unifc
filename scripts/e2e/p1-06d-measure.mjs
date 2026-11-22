// P1-06d — MEASUREMENT of the package engines and the experimental section in a real Chromium, with progressively larger synthetic projects. Nothing is invented: every number printed is
// read from an instrument, and what no instrument gave is said «not measured».
//
// A case is `<MiB per version>x<versions>`: the project's own IFC (the page's) padded with plain entities to the size, a different padding per version so no two versions are equal.
// Per case, in a FRESH browser: the package is built outside the page with the real engine (Node, timed), then in the page: inspect (verifyPackage), import into an empty OPFS folder
// (the controller's import: verifies again, then writes), confirm, verify the whole history (openVerified), export the versions again (the package must come back byte-identical).
//
// Instruments: wall time (performance clock around each operation, includes Playwright's hand-over of the file for «inspect»); JS heap + ArrayBuffer backing stores read through the
// DevTools protocol (`Runtime.getHeapUsage`) every ~15 ms, peak minus the level right before the operation (a long synchronous burst can fall between two samples: the OS figure
// below does not have that gap); the peak working set and peak commit of the browser's processes as the operating system reports them (`PeakWorkingSet64`, `PeakPagefileUsage`), which
// only grow, so each case has its own browser. Tab crashes and refusals are recorded as such.
//
//   node scripts/e2e/p1-06d-measure.mjs [--url http://localhost:4198] [--cases 1x3,8x3,16x3,30x3,40x3,44x3,49x1,51x1] [--out file.json]

import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import os from 'node:os'
import { makeEnv, sha, sleep } from './p1-06d-lib.mjs'
import { historyOf, versionsPackage } from './p1-06d-build.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:4198')
const cases = option('--cases', '1x3,8x3,16x3,30x3,35x3,37x3,42x1,44x1,40x3r').split(',').map(item => {
  const raised = item.endsWith('r')
  const [size, count] = item.replace(/r$/, '').split('x').map(Number)
  return { size, count, label: item, raised }
})
const outFile = option('--out', null)
const MiB = 1024 * 1024
const mib = bytes => (bytes === null || bytes === undefined ? null : Math.round((bytes / MiB) * 10) / 10)

const projectIdOf = ifc => /IFCPROJECT\('([^']+)'/.exec(ifc.toString('latin1'))?.[1]

// The IFC of the project padded to about `size` MiB with plain point entities; `salt` makes each version different
function padded(base, size, salt) {
  const text = base.toString('latin1')
  const end = text.lastIndexOf('ENDSEC;\r\nEND-ISO-10303-21;') >= 0 ? text.lastIndexOf('ENDSEC;\r\nEND-ISO-10303-21;') : text.lastIndexOf('ENDSEC;\nEND-ISO-10303-21;')
  if (end < 0) throw new Error('the IFC does not end as expected')
  const head = text.slice(0, end)
  const tail = text.slice(end)
  const ids = [...head.matchAll(/^#(\d+)=/gm)].map(m => Number(m[1]))
  let id = Math.max(...ids) + 1
  const line = n => `#${id + n}=IFCCARTESIANPOINT((${salt}.${n % 997},${n % 13}.5,${n % 7}.25));\n`
  const target = Math.max(0, size * MiB - base.length)
  const sample = line(0).length
  const lines = Math.floor(target / sample)
  const parts = [head]
  for (let n = 0; n < lines; n += 20000) {
    let chunk = ''
    for (let k = n; k < Math.min(lines, n + 20000); k++) chunk += line(k)
    parts.push(chunk)
  }
  parts.push(tail)
  return Buffer.from(parts.join(''), 'latin1')
}

// Peak memory of the browser's processes as the OS reports it (Windows only; elsewhere «not measured»)
function osPeaks(pids) {
  if (process.platform !== 'win32' || pids.length === 0) return null
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | Select-Object Id,PeakWorkingSet64,PeakPagefileUsage,WorkingSet64 | ConvertTo-Json -Compress`], { encoding: 'utf8' })
    const rows = [].concat(JSON.parse(out))
    return { processes: rows.length, peakWorkingSetMiB: mib(Math.max(...rows.map(r => r.PeakWorkingSet64))), peakCommitMiB: Math.max(...rows.map(r => r.PeakPagefileUsage)) > 0 ? mib(Math.max(...rows.map(r => r.PeakPagefileUsage))) : null, totalPeakWorkingSetMiB: mib(rows.reduce((a, r) => a + r.PeakWorkingSet64, 0)), nowWorkingSetMiB: mib(rows.reduce((a, r) => a + r.WorkingSet64, 0)) }
  } catch (error) {
    return { error: String(error).split('\n')[0] }
  }
}

async function measureCase({ size, count, label, raised }) {
  const E = makeEnv({ url, lang: 'en' })
  await E.launch()
  const record = { case: label, perVersionMiB: size, versions: count, ops: {}, notes: [] }
  try {
    const app = await E.ready({ name: `P1-06d medida ${label}` })
    const page = app.page
    let crashed = false
    page.on('crash', () => void (crashed = true))
    // the browser's own level with the app loaded and nothing else done (peaks only grow: this is the floor the case's peak is read against)
    {
      const procs0 = await (await E.env.browser.newBrowserCDPSession()).send('SystemInfo.getProcessInfo').catch(() => null)
      record.osBaseline = osPeaks((procs0?.processInfo ?? []).map(item => item.id))
    }
    const base = await E.downloadIfc(page)
    const projectId = projectIdOf(base)
    // ---- the package, built outside the page with the real engine
    let started = Date.now()
    const ifcs = []
    for (let i = 0; i < count; i++) ifcs.push(padded(base, size, i + 1))
    record.ifcMiB = ifcs.map(item => mib(item.length))
    record.fixtureBuildMs = Date.now() - started
    started = Date.now()
    const history = await historyOf(ifcs, projectId)
    let pack
    try {
      // `r`: the package is built with the format ceilings (256 MiB) so the PAGE, whose defaults are 128 MiB, is handed something over its budget and must refuse it cleanly
      pack = await versionsPackage(history.fs, projectId, raised ? { maxTotalBytes: 256 * MiB } : undefined)
    } catch (error) {
      record.ops.nodeExport = { status: 'refused', detail: String(error.message).slice(0, 200), ms: Date.now() - started }
      record.notes.push('the engine refused to build this package (limits): nothing to hand to the page')
      return record
    }
    record.ops.nodeExport = { status: 'ok', ms: Date.now() - started, packageMiB: mib(pack.bytes.length) }
    record.packageMiB = mib(pack.bytes.length)
    // ---- in the page
    await E.emptyFolder(page, 'measure')
    await E.pick(page, 'measure')
    await app.c.click('choose')
    await app.c.waitPhase('connected', 'folder linked')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('HeapProfiler.enable')
    const level = async () => {
      const u = await cdp.send('Runtime.getHeapUsage')
      return u.usedSize + u.backingStorageSize
    }
    const op = async (name, work) => {
      if (crashed) return void (record.ops[name] = { status: 'skipped', detail: 'the tab had crashed' })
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
      const t0 = Date.now()
      let status = 'ok'
      let detail = ''
      try {
        const result = await work()
        if (result && typeof result === 'object') {
          status = result.status ?? 'ok'
          detail = result.detail ?? ''
        }
      } catch (error) {
        status = crashed ? 'tab-crashed' : 'failed'
        detail = String(error.message ?? error).split('\n')[0].slice(0, 200)
      }
      const ms = Date.now() - t0
      running = false
      await sampler
      record.ops[name] = { status: crashed ? 'tab-crashed' : status, detail, ms, heapBeforeMiB: mib(before), peakAboveBeforeMiB: mib(peak - before), amplification: record.packageMiB ? Math.round(((peak - before) / MiB / record.packageMiB) * 100) / 100 : null }
    }
    const packFile = join(await mkdtemp(join(tmpdir(), 'unifc-measure-')), `package.${pack.fileNameSuffix}`)
    await writeFile(packFile, pack.bytes)
    // inspect
    await op('inspect', async () => {
      // from a real file on disk: the browser reads it itself, so the harness's own hand-over does not inflate the page's heap (a Buffer given to Playwright does)
      await app.pk.root.locator('[data-packages-input="package"]').setInputFiles(packFile)
      await app.pk.waitIdle()
      const alerts = await app.pk.root.locator('[role=alert]').count()
      return alerts ? { status: 'refused', detail: (await app.pk.root.locator('[role=alert]').first().innerText()).replace(/\s+/g, ' ').slice(0, 160) } : { status: 'ok' }
    })
    const offered = (await app.pk.actions()).includes('import')
    // import
    if (offered) {
      await op('import', async () => {
        await E.pick(page, 'measure')
        await app.pk.action('import').click()
        await app.pk.waitIdle()
        await page.waitForFunction(() => /^(advanced-by-other|blocked|connected)$/.test(document.querySelector('[data-folder-store-phase]')?.getAttribute('data-folder-store-phase') ?? ''), null, { timeout: 600000 })
        const phase = await app.c.phase()
        return phase === 'advanced-by-other' ? { status: 'ok' } : { status: 'failed', detail: `card ended in "${phase}"` }
      })
      if (record.ops.import?.status === 'ok') {
        await app.c.click('confirmAdvance')
        await op('verifyHistory', async () => {
          await app.pk.action('verifyHistory').click()
          await app.pk.waitIdle()
          const text = await app.pk.text()
          return /checked in this run/i.test(text) ? { status: 'ok' } : { status: 'failed', detail: text.replace(/\s+/g, ' ').slice(-200) }
        })
        await op('exportVersions', async () => {
          const exported = await app.pk.exportPackage('versions')
          const same = sha(exported.bytes) === sha(pack.bytes)
          return { status: same ? 'ok' : 'failed', detail: same ? 'the re-exported package is byte-identical to the imported one' : 'the re-exported package differs from the imported one' }
        })
      }
    } else {
      record.notes.push('no import was offered (the package was refused at inspection)')
    }
    record.crashed = crashed
    const procs = await (await E.env.browser.newBrowserCDPSession()).send('SystemInfo.getProcessInfo').catch(() => null)
    record.os = osPeaks((procs?.processInfo ?? []).map(item => item.id))
    return record
  } catch (error) {
    record.notes.push(`case aborted: ${String(error.message ?? error).split('\n')[0].slice(0, 240)}`)
    return record
  } finally {
    await E.close().catch(() => {})
  }
}

const environment = { node: process.version, platform: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, totalMemMiB: mib(os.totalmem()), freeMemMiB: mib(os.freemem()) }
const results = []
for (const item of cases) {
  const record = await measureCase(item)
  results.push(record)
  const ops = Object.entries(record.ops).map(([name, o]) => `${name}:${o.status}${o.ms !== undefined ? ` ${o.ms}ms` : ''}${o.peakAboveBeforeMiB !== undefined ? ` +${o.peakAboveBeforeMiB}MiB(x${o.amplification})` : ''}`).join(' | ')
  console.log(`case ${item.label}: package ${record.packageMiB ?? '—'} MiB · ${ops} · os peak ${record.os?.peakWorkingSetMiB ?? 'not measured'} MiB WS / ${record.os?.peakCommitMiB ?? '—'} MiB commit${record.crashed ? ' · TAB CRASHED' : ''}${record.notes.length ? ` · ${record.notes.join('; ')}` : ''}`)
}
if (outFile) await writeFile(outFile, JSON.stringify({ environment, url, results }, null, 2))
