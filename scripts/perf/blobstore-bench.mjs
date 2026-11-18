// OPT-IN benchmark of the blob store with synthetic files (never run by `npm test`, never uses real projects).
//
//   npm run dev                       (the browsers load the TypeScript modules from the dev server)
//   node scripts/perf/blobstore-bench.mjs [--url http://localhost:5173] [--sizes 1,10,50,100,250] [--targets node,chromium,firefox]
//                                         [--out <folder>] [--ram-fraction 0.4]
//
// For every size (MiB) and target it measures, in milliseconds: filling the buffer (excluded from the rest), SHA-256, the raw
// write, the read back, the verification (a second SHA-256), then the whole store.put (new), store.put (already there: lookup +
// read + verify) and store.get. Memory: Node reports `maxRSS` and `arrayBuffers`; the browsers report the growth of the PEAK
// working set of the whole browser process tree (Windows only; the browser is new for every size, so the peak belongs to it).
//
// Safety: sizes go up one by one and the run STOPS climbing at the first failure, a crash, or a run longer than --max-seconds.
// A size whose estimated peak (6 x size) is over --ram-fraction of the free RAM is skipped and recorded as such. The page is never
// pushed on purpose until it dies.

import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { chromium, firefox } from 'playwright'
import { createBlobStore } from '../../src/projectFolder/storage/blobStore.ts'
import { memoryLocks } from '../../src/projectFolder/storage/locks.ts'
import { sha256 } from '../../src/projectFolder/storage/sha256.ts'
import { SimFs } from '../../src/projectFolder/storage/simFs.ts'
import { measure } from './blobstore-measure.mjs'

const run = promisify(execFile)
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const sizes = option('--sizes', '1,10,50,100,250').split(',').map(Number)
const targets = option('--targets', 'node,chromium,firefox').split(',')
const out = option('--out', '02-DOCS/wiki/sdd/evidence/p1-04b-almacen-blobs')
const ramFraction = Number(option('--ram-fraction', '0.4'))
const maxSeconds = Number(option('--max-seconds', '120'))
const MiB = 1024 * 1024

// ---- Environment-specific pieces ----------------------------------------------------------------------------------------

async function treePeakBytes() {
  if (process.platform !== 'win32') return null
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${process.pid}); $again = $true
while ($again) { $again = $false; foreach ($p in $all) { if (($ids -contains $p.ParentProcessId) -and -not ($ids -contains $p.ProcessId)) { $ids += $p.ProcessId; $again = $true } } }
# PeakWorkingSetSize is reported in KiB; the PowerShell that runs this is also a child of ours and is left out
$kib = ($all | Where-Object { ($ids -contains $_.ProcessId) -and $_.ProcessId -ne ${process.pid} -and $_.Name -notlike 'powershell*' } | Measure-Object PeakWorkingSetSize -Sum).Sum
$kib * 1024`
  try {
    const { stdout } = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script])
    return Number(stdout.trim())
  } catch {
    return null
  }
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const summarize = rows => {
  const keys = ['hashMs', 'writeMs', 'readBackMs', 'verifyMs', 'putNewMs', 'putExistsMs', 'getMs']
  return Object.fromEntries(keys.map(key => [key, Math.round(median(rows.map(row => row[key])))]))
}

// ---- Run ------------------------------------------------------------------------------------------------------------------

const results = []
const freeMemory = os.freemem()
console.log(`free RAM ${(freeMemory / MiB) | 0} MiB, total ${(os.totalmem() / MiB) | 0} MiB, ${os.cpus().length} CPUs, ${os.platform()}`)

async function sweep(target, one) {
  let stopped = null
  for (const megabytes of sizes) {
    if (stopped) {
      results.push({ target, megabytes, status: 'not run', reason: stopped })
      continue
    }
    if (megabytes * 6 * MiB > freeMemory * ramFraction) {
      results.push({ target, megabytes, status: 'skipped', reason: `estimated peak ${megabytes * 6} MiB is over ${ramFraction * 100}% of the free RAM (${(freeMemory / MiB) | 0} MiB)` })
      stopped = 'a smaller size was skipped for memory; not climbing further'
      continue
    }
    const repetitions = megabytes <= 10 ? 3 : 1
    const started = Date.now()
    try {
      const row = await one(megabytes, repetitions)
      const seconds = (Date.now() - started) / 1000
      results.push({ target, megabytes, status: 'ok', repetitions, seconds: Math.round(seconds), ...row })
      console.log(`${target} ${megabytes} MiB: ${JSON.stringify(row.timesMs)} ${row.memory ?? ''}`)
      if (seconds > maxSeconds) stopped = `the ${megabytes} MiB run took ${Math.round(seconds)} s (> ${maxSeconds} s); not climbing further`
    } catch (error) {
      const reason = String(error).split('\n')[0].slice(0, 300)
      results.push({ target, megabytes, status: 'failed', reason })
      console.log(`${target} ${megabytes} MiB: FAILED ${reason}`)
      stopped = `the ${megabytes} MiB run failed; not climbing further`
    }
  }
}

if (targets.includes('node')) {
  await sweep('Node (simulated file system: software cost only, no disk)', async (megabytes, repetitions) => {
    const modules = {
      sha256,
      createFsaAdapter: null,
      createBlobStore,
      memoryLocks,
      makeAdapter: async () => new SimFs().adapter(),
    }
    const rows = await measure({ megabytes, repetitions, modules })
    const usage = process.memoryUsage()
    return { timesMs: summarize(rows), memory: `maxRSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MiB (process so far), arrayBuffers now ${Math.round(usage.arrayBuffers / MiB)} MiB`, maxRssMiB: Math.round(process.resourceUsage().maxRSS / 1024) }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  if (!targets.includes(name)) continue
  await sweep(`OPFS in ${name}`, async (megabytes, repetitions) => {
    const browser = await type.launch()
    try {
      const page = await browser.newPage()
      await page.goto(url)
      const baseline = await treePeakBytes()
      const rows = await page.evaluate(
        async ({ megabytes, repetitions }) => {
          const modules = {
            ...(await import('/src/projectFolder/storage/sha256.ts')),
            ...(await import('/src/projectFolder/storage/fsaAdapter.ts')),
            ...(await import('/src/projectFolder/storage/blobStore.ts')),
            ...(await import('/src/projectFolder/storage/locks.ts')),
          }
          modules.makeAdapter = async createFsaAdapter => {
            const root = await navigator.storage.getDirectory()
            return createFsaAdapter(await root.getDirectoryHandle(`unifc-bench-${crypto.randomUUID()}`, { create: true }))
          }
          const { measure } = await import('/scripts/perf/blobstore-measure.mjs')
          return measure({ megabytes, repetitions, modules })
        },
        { megabytes, repetitions }
      )
      const peak = await treePeakBytes()
      const growth = peak !== null && baseline !== null ? Math.round((peak - baseline) / MiB) : null
      return { timesMs: summarize(rows), memory: growth === null ? 'memory not measurable here' : `peak working set grew ${growth} MiB (whole browser)`, peakGrowthMiB: growth }
    } finally {
      await browser.close()
    }
  })
}

// ---- Evidence ---------------------------------------------------------------------------------------------------------------
await mkdir(out, { recursive: true })
await writeFile(join(out, 'rendimiento.json'), `${JSON.stringify({ when: new Date().toISOString(), machine: { platform: os.platform(), cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, totalRamMiB: Math.round(os.totalmem() / MiB), freeRamMiBAtStart: Math.round(freeMemory / MiB), node: process.version }, results }, null, 2)}\n`)

const lines = [
  '# Blob store — measurements with synthetic files',
  '',
  `Generated by \`scripts/perf/blobstore-bench.mjs\` (opt-in, outside CI). Machine: ${os.cpus()[0]?.model}, ${os.cpus().length} CPUs, ${Math.round(os.totalmem() / MiB)} MiB RAM (${Math.round(freeMemory / MiB)} MiB free at start), ${os.platform()}, Node ${process.version}.`,
  'Times in milliseconds (median of the repetitions: 3 up to 10 MiB, 1 above). Synthetic, incompressible data; no real project.',
  '',
  '| Target | MiB | hash | raw write | read back | verify | **put (new)** | put (exists) | get | memory | status |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...results.map(row =>
    row.status === 'ok'
      ? `| ${row.target} | ${row.megabytes} | ${row.timesMs.hashMs} | ${row.timesMs.writeMs} | ${row.timesMs.readBackMs} | ${row.timesMs.verifyMs} | **${row.timesMs.putNewMs}** | ${row.timesMs.putExistsMs} | ${row.timesMs.getMs} | ${row.memory} | ok |`
      : `| ${row.target} | ${row.megabytes} | | | | | | | | | ${row.status}: ${row.reason} |`
  ),
  '',
  'How to read it: `put (new)` is what a save costs (hash + lookup + write + read back + verify). `put (exists)` is a repeated save of the same content (lookup + read + verify). `get` is a verified read.',
]
await writeFile(join(out, 'rendimiento.md'), `${lines.join('\n')}\n`)
console.log(results.some(row => row.status === 'failed') ? 'DONE with failures (recorded)' : 'DONE')
