// P1-06d — CEILING PROBE: does a real tab survive verifying a package at the format's ceiling (256 MiB) — the number the operating budget (128 MiB) is a safety margin against?
// The package is built outside the page with the ceilings raised, handed to the page as a real file (route → fetch, so the harness does not copy it into the JS heap), and verified IN the
// page by the engine's own `verifyPackage` with the ceilings (and, as a control, with the defaults, which must refuse it). Verification only: the import path costs about twice as much
// (see the ladder), so this is the LEAST that a ceiling-sized package would need. Same instruments as `p1-06d-measure.mjs`.
//   node scripts/e2e/p1-06d-ceiling.mjs [--url http://localhost:4198] [--versions 5] [--size 39] [--out file.json]

import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeEnv, sleep } from './p1-06d-lib.mjs'
import { historyOf, versionsPackage } from './p1-06d-build.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:4198')
const versions = Number(option('--versions', '5'))
const size = Number(option('--size', '39'))
const outFile = option('--out', null)
const MiB = 1024 * 1024
const mib = bytes => Math.round((bytes / MiB) * 10) / 10

function padded(base, sizeMiB, salt) {
  const text = base.toString('latin1')
  const end = Math.max(text.lastIndexOf('ENDSEC;\r\nEND-ISO-10303-21;'), text.lastIndexOf('ENDSEC;\nEND-ISO-10303-21;'))
  const head = text.slice(0, end)
  const id = Math.max(...[...head.matchAll(/^#(\d+)=/gm)].map(m => Number(m[1]))) + 1
  const line = n => `#${id + n}=IFCCARTESIANPOINT((${salt}.${n % 997},${n % 13}.5,${n % 7}.25));\n`
  const lines = Math.floor(Math.max(0, sizeMiB * MiB - base.length) / line(0).length)
  const parts = [head]
  for (let n = 0; n < lines; n += 20000) {
    let chunk = ''
    for (let k = n; k < Math.min(lines, n + 20000); k++) chunk += line(k)
    parts.push(chunk)
  }
  parts.push(text.slice(end))
  return Buffer.from(parts.join(''), 'latin1')
}
function osPeaks(pids) {
  if (process.platform !== 'win32') return null
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | Select-Object Id,PeakWorkingSet64 | ConvertTo-Json -Compress`], { encoding: 'utf8' })
    const rows = [].concat(JSON.parse(out))
    return { processes: rows.length, peakWorkingSetMiB: mib(Math.max(...rows.map(r => r.PeakWorkingSet64))) }
  } catch (error) {
    return { error: String(error).split('\n')[0] }
  }
}

const E = makeEnv({ url, lang: 'en' })
await E.launch()
const record = { versions, sizeParam: size, steps: [] }
try {
  const app = await E.ready({ name: 'P1-06d techo' })
  const page = app.page
  let crashed = false
  page.on('crash', () => void (crashed = true))
  {
    const p0 = await (await E.env.browser.newBrowserCDPSession()).send('SystemInfo.getProcessInfo')
    record.osBaseline = osPeaks(p0.processInfo.map(item => item.id))
  }
  const base = await E.downloadIfc(page)
  const projectId = /IFCPROJECT\('([^']+)'/.exec(base.toString('latin1'))[1]
  const ifcs = Array.from({ length: versions }, (_, i) => padded(base, size, i + 1))
  record.ifcMiB = ifcs.map(item => mib(item.length))
  const history = await historyOf(ifcs, projectId)
  const pack = await versionsPackage(history.fs, projectId, { maxTotalBytes: 256 * MiB })
  record.packageMiB = mib(pack.bytes.length)
  const file = join(await mkdtemp(join(tmpdir(), 'unifc-ceiling-')), 'probe.zip')
  await writeFile(file, pack.bytes)
  // the file reaches the page through a file input (the browser reads it from disk itself); `fetch` of a route-fulfilled 225 MiB body crashed the tab in a first attempt, which says
  // something about that hand-over and nothing about the engine
  await page.evaluate(() => { const input = document.createElement('input'); input.type = 'file'; input.id = '__probe'; document.body.appendChild(input) })
  await page.locator('#__probe').setInputFiles(file)
  const cdp = await page.context().newCDPSession(page)
  const level = async () => {
    const u = await cdp.send('Runtime.getHeapUsage')
    return u.usedSize + u.backingStorageSize
  }
  for (const [label, useCeilings] of [['READ ONLY: the page reads the file (no engine): the harness/page floor', null], ['verify with the DEFAULT limits (must refuse)', false], ['verify with the format CEILINGS', true]]) {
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
    let outcome
    try {
      outcome = await page.evaluate(async useCeilings => {
        const bytes = new Uint8Array(await document.querySelector('#__probe').files[0].arrayBuffer())
        if (useCeilings === null) return { ok: true, read: bytes.length }
        const { verifyPackage } = await import('/src/projectFolder/storage/importPackage.ts')
        const { ZIP_CEILINGS } = await import('/src/projectFolder/storage/zipStored.ts')
        const r = await verifyPackage(bytes, useCeilings ? { limits: ZIP_CEILINGS } : {})
        return r.ok ? { ok: true, versions: r.package.versions.length } : { ok: false, stage: r.stage, cause: r.cause }
      }, useCeilings)
    } catch (error) {
      outcome = { ok: false, crashed, error: String(error.message ?? error).split('\n')[0].slice(0, 160) }
    }
    const ms = Date.now() - t0
    running = false
    await sampler
    record.steps.push({ step: label, outcome, ms, peakAboveBeforeMiB: mib(peak - before), amplificationOfPackage: Math.round(((peak - before) / MiB / record.packageMiB) * 100) / 100, crashed })
    console.log(`${label}: ${JSON.stringify(outcome)} · ${ms} ms · +${mib(peak - before)} MiB (x${record.steps.at(-1).amplificationOfPackage}) of a ${record.packageMiB} MiB package${crashed ? ' · TAB CRASHED' : ''}`)
    if (crashed) break
  }
  const p1 = await (await E.env.browser.newBrowserCDPSession()).send('SystemInfo.getProcessInfo').catch(() => null)
  record.os = p1 ? osPeaks(p1.processInfo.map(item => item.id)) : null
  console.log(`os peak working set of the busiest browser process: ${record.os?.peakWorkingSetMiB ?? 'not measured'} MiB (idle app: ${record.osBaseline?.peakWorkingSetMiB ?? '—'} MiB)`)
} finally {
  await E.close().catch(() => {})
}
if (outFile) await writeFile(outFile, JSON.stringify(record, null, 2))
