// P1-04f-1b — D37: progressive sweep of save-peak-browser.mjs, base (main) against the correction, sizes growing; STOPS at the first size that fails or is skipped.
//   node scripts/perf/save-peak-browser-sweep.mjs --base http://localhost:5199 --fixed http://localhost:5174 --out <folder> [--sizes 10,50,100,200] [--reps 3] [--saves 5]
import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const out = option('--out', '.')
const sizes = option('--sizes', '10,50,100,200').split(',').map(Number)
const reps = Number(option('--reps', '3'))
const saves = option('--saves', '5')
const fraction = option('--free-ram-fraction', '0.4') // O1: forwarded to every run (default as in D37)
const targets = [['base', option('--base', 'http://localhost:5199')], ['fixed', option('--fixed', 'http://localhost:5174')]]
await mkdir(out, { recursive: true })
sizes: for (const mb of sizes) {
  const repsHere = mb >= 200 ? Math.min(reps, 2) : reps
  for (let rep = 0; rep < repsHere; rep++) {
    for (const [label, url] of targets) {
      const file = join(out, `browser-${mb}-${label}-${rep}.json`)
      const t0 = Date.now()
      try {
        await run(process.execPath, ['scripts/perf/save-peak-browser.mjs', '--url', url, '--label', label, '--mb', String(mb), '--saves', saves, '--free-ram-fraction', fraction, '--scenario', option('--scenario', 'plain'), '--post-ms', option('--post-ms', '0'), ...(args.includes('--gc-at-commit') ? ['--gc-at-commit'] : []), ...(args.includes('--seed') ? ['--seed', option('--seed', '1')] : []), '--out', file], { maxBuffer: 1 << 26, timeout: 1500000 })
        console.log(`${mb} MiB ${label} rep ${rep} ok in ${Math.round((Date.now() - t0) / 1000)} s`)
      } catch (error) {
        console.log(`${mb} MiB ${label} rep ${rep} FAILED: ${String(error.message).split('\n').slice(0, 3).join(' | ').slice(0, 300)}; larger sizes not attempted`)
        break sizes
      }
    }
  }
}
