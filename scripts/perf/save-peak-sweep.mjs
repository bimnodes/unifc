// P1-04f-1b — D37: progressive sweep of save-peak-profile.mjs (base vs corrected, production chain vs the text-once EXPERIMENT), per save, with safety limits.
//   node scripts/perf/save-peak-sweep.mjs --out <folder> [--sizes 10,50,100,200,400] [--reps 3] [--saves 5] [--ram-fraction 0.4]
// Safety: before every size, the estimated peak (18x the size: the worst measured is ~17x) must stay under --ram-fraction of the FREE RAM; the sweep STOPS at the first size that does not
// (recorded as skipped, never attempted). Each child has its own process (its own RSS), a 12 GiB heap cap and a 15 minute timeout.
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const out = option('--out', null)
const sizes = option('--sizes', '10,50,100,200,400').split(',').map(Number)
const reps = Number(option('--reps', '3'))
const saves = Number(option('--saves', '5'))
const ramFraction = Number(option('--ram-fraction', '0.4'))
const MiB = 1024 * 1024
const allConfigs = [
  { name: 'base', variant: 'base', chain: 'production' },
  { name: 'fixed', variant: 'fixed', chain: 'production' },
  { name: 'fixed-text-once (experiment)', variant: 'fixed', chain: 'text-once' },
  { name: 'fixed-text-all (O2 estimate)', variant: 'fixed', chain: 'text-all' },
]
// O1: --configs base,fixed runs only those (default: all three, as in D37). Run it from the root of the tree to measure: it starts that tree's own save-peak-profile.mjs.
const wanted = option('--configs', null)
const configs = wanted === null ? allConfigs : allConfigs.filter(config => wanted.split(',').includes(config.name.split(' ')[0]))
await mkdir(out, { recursive: true })
const all = { platform: `${os.platform()} ${os.release()}`, cpu: os.cpus()[0].model, logicalCpus: os.cpus().length, node: process.version, totalRamMiB: Math.round(os.totalmem() / MiB), freeRamAtStartMiB: Math.round(os.freemem() / MiB), reps, saves, ramFraction, runs: [], skipped: [] }
for (const mb of sizes) {
  const estimated = mb * 18 * MiB
  if (estimated > os.freemem() * ramFraction) {
    const note = `size ${mb} MiB: SKIPPED, estimated peak ${Math.round(estimated / MiB)} MiB > ${ramFraction * 100}% of the free RAM ${Math.round(os.freemem() / MiB)} MiB; larger sizes not attempted`
    console.log(note)
    all.skipped.push({ requestedMiB: mb, note })
    break
  }
  for (const config of configs) {
    for (let rep = 0; rep < reps; rep++) {
      const file = join(out, `profile-${mb}-${config.name.split(' ')[0]}-${rep}.json`)
      const t0 = Date.now()
      await run(process.execPath, ['--expose-gc', '--max-old-space-size=12288', 'scripts/perf/save-peak-profile.mjs', '--mb', String(mb), '--saves', String(saves), '--variant', config.variant, '--chain', config.chain, '--scenario', option('--scenario', 'plain'), '--out', file], { maxBuffer: 1 << 26, timeout: 900000 })
      all.runs.push({ requestedMiB: mb, config: config.name, rep, file: file.split(/[\/]/).pop() })
      console.log(`${mb} MiB ${config.name} rep ${rep} done in ${Math.round((Date.now() - t0) / 1000)} s (free RAM ${Math.round(os.freemem() / MiB)} MiB)`)
    }
  }
}
await writeFile(join(out, 'sweep-index.json'), `${JSON.stringify(all, null, 2)}\n`)
