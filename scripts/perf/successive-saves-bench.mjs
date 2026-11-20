// P1-04f-1b — S16 / G3 / D37: memory and time of successive saves, the code BEFORE the correction against the correction, over generated IFC files of growing size.
//
//   node scripts/perf/successive-saves-bench.mjs [--sizes 1,10,50,100,200] [--reps 3] [--saves 5] [--out <folder>] [--ram-fraction 0.4]
//
// For every size and variant it runs `successive-saves-child.mjs` in a fresh process (so the peak belongs to it) `--reps` times and reports the MEDIAN and the range of:
//  - peak RSS of the process (maxRSS) and the extra over the baseline (the opened bytes, after a forced GC)
//  - what stays retained after the FIRST save and after the LAST (after forced GCs: arrayBuffers and JS heap), as the growth over the baseline
//  - milliseconds per save
// The expected cost of the correction is ONE buffer retained (the written bytes are kept as the origin): about 1x the file size. The relative budget of the plan §4.3 is a
// PROVISIONAL target (retained <= base + 1.1x size; retained after 5 saves <= retained after 1 + 5 %; peak <= base + 1.5x size; time <= base + 15 %); it is NOT an acceptance
// criterion and no absolute budget is set here. Safety: a size whose estimated peak (10x the size) exceeds --ram-fraction of the free RAM is skipped and recorded as skipped.

import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const sizes = option('--sizes', '1,10,50,100,200').split(',').map(Number)
const reps = Number(option('--reps', '3'))
const saves = Number(option('--saves', '5'))
const out = option('--out', null)
const ramFraction = Number(option('--ram-fraction', '0.4'))
const MiB = 1024 * 1024

const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const range = list => [Math.min(...list), Math.max(...list)]
const fmt = (value, digits = 0) => value.toFixed(digits)

const results = []
for (const mb of sizes) {
  const estimated = mb * 10 * MiB
  if (estimated > os.freemem() * ramFraction) {
    console.log(`size ${mb} MiB: SKIPPED (estimated peak ${fmt(estimated / MiB)} MiB over ${ramFraction * 100}% of the free RAM ${fmt(os.freemem() / MiB)} MiB)`)
    results.push({ requestedMiB: mb, skipped: true, reason: 'estimated peak over the RAM fraction' })
    continue
  }
  const row = { requestedMiB: mb, variants: {} }
  for (const variant of ['base', 'fixed']) {
    const runs = []
    for (let i = 0; i < reps; i++) {
      const { stdout } = await run(process.execPath, ['--expose-gc', '--max-old-space-size=12288', 'scripts/perf/successive-saves-child.mjs', '--variant', variant, '--mb', String(mb), '--saves', String(saves)], { maxBuffer: 1 << 24, timeout: 900000 })
      runs.push(JSON.parse(stdout.trim().split('\n').pop()))
    }
    const delta = pick => runs.map(item => pick(item))
    row.variants[variant] = {
      sourceMiB: runs[0].sourceMiB,
      finalMiB: runs[0].finalMiB,
      peakExtraMiB: delta(item => item.peakRssMiB - item.baseline.rssMiB),
      peakFirstSaveExtraMiB: delta(item => item.peakAfterSaveMiB[0] - item.baseline.rssMiB),
      retainedAfter1MiB: delta(item => item.retainedAfter1.arrayBuffersMiB + item.retainedAfter1.heapMiB - item.baseline.arrayBuffersMiB - item.baseline.heapMiB),
      retainedAfterNMiB: delta(item => item.retainedAfterN.arrayBuffersMiB + item.retainedAfterN.heapMiB - item.baseline.arrayBuffersMiB - item.baseline.heapMiB),
      msPerSave: runs.map(item => median(item.msPerSave)),
      msFirst: runs.map(item => item.msPerSave[0]),
      raw: runs,
    }
  }
  results.push(row)
  const b = row.variants.base
  const f = row.variants.fixed
  console.log(`size ${mb} MiB (opened ${b.sourceMiB} MiB, written ${f.finalMiB} MiB)`)
  for (const [label, key] of [['peak RSS extra, first save MiB', 'peakFirstSaveExtraMiB'], ['peak RSS extra, all saves MiB', 'peakExtraMiB'], ['retained after save 1 MiB', 'retainedAfter1MiB'], [`retained after save ${saves} MiB`, 'retainedAfterNMiB'], ['ms per save (median of the saves)', 'msPerSave']]) {
    console.log(`  ${label.padEnd(36)} base ${fmt(median(b[key]))} [${range(b[key]).map(v => fmt(v)).join('..')}]   fixed ${fmt(median(f[key]))} [${range(f[key]).map(v => fmt(v)).join('..')}]   ratio to the opened size: base ${fmt(median(b[key]) / b.sourceMiB, 2)}x, fixed ${fmt(median(f[key]) / f.sourceMiB, 2)}x`)
  }
}

if (out) {
  await mkdir(out, { recursive: true })
  const compact = results.map(row => (row.skipped ? row : { requestedMiB: row.requestedMiB, variants: Object.fromEntries(Object.entries(row.variants).map(([name, v]) => [name, { ...v, raw: undefined }])) }))
  await writeFile(join(out, 'bench.json'), `${JSON.stringify({ platform: `${os.platform()} ${os.release()}`, node: process.version, totalRamMiB: Math.round(os.totalmem() / MiB), freeRamMiB: Math.round(os.freemem() / MiB), sizes, reps, saves, provisional: 'relative budget of plan §4.3, not an acceptance criterion', results: compact }, null, 2)}\n`)
  await writeFile(join(out, 'bench-raw.json'), `${JSON.stringify(results, null, 2)}\n`)
}
