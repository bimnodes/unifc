// P1-04f-1b · O2 (diseño) — Memory of the READERS that run on the written bytes right after a save is adopted (IFCViewer.tsx lines 195-338: `readProjectId`, `readPlanRefs`,
// `readViews`, `readStructure`, `readCatalogSelection`, `readUnits` are `useMemo`s on `ifcBytes`, and each one decodes the whole file again when it is <= 256 MiB).
// Measurement only: it is outside the window the save benchmarks measure (click → write confirmed). RSS of the whole process sampled every ~1 ms by a worker.
//   node --expose-gc scripts/perf/o2-readers-peak.mjs --mb 50 [--out file.json]
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { readPlanRefs, readProjectId } from '../../src/projectSetup/ifcPlans.ts'
import { readStructure } from '../../src/projectSetup/ifcStructure.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { readViews } from '../../src/projectSetup/ifcViews.ts'
import { bigIfc } from '../e2e/fixtures/make.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const mb = Number(option('--mb', '50'))
const out = option('--out', null)
if (typeof global.gc !== 'function') {
  console.error('run with --expose-gc')
  process.exit(2)
}
const MiB = 1024 * 1024
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const shared = new Float64Array(new SharedArrayBuffer(8 * 4))
const worker = new Worker(
  `const { workerData } = require('node:worker_threads'); const s = workerData; const nap = new Int32Array(new SharedArrayBuffer(4));
   while (s[2] === 0) { const rss = process.memoryUsage.rss(); s[1] = rss; if (rss > s[0]) s[0] = rss; s[3]++; Atomics.wait(nap, 0, 0, 1) }`,
  { eval: true, workerData: shared }
)
await sleep(100)
const settle = async () => {
  ;/x/.test('x')
  global.gc()
  await sleep(250)
  global.gc()
  await sleep(100)
}

const path = join(tmpdir(), `unifc-readers-${process.pid}-${mb}.ifc`)
await bigIfc(path, mb)
const bytes = new Uint8Array(await readFile(path))
await rm(path)
const openedMiB = bytes.length / MiB
await settle()

const readers = [
  ['readProjectId', () => readProjectId(bytes)],
  ['readPlanRefs', () => readPlanRefs(bytes)],
  ['readViews', () => readViews(bytes)],
  ['readStructure', () => readStructure(bytes)],
  ['readCatalogSelection', () => readCatalogSelection(bytes)],
  ['readUnits', () => readUnits(bytes)],
]
const measure = async fn => {
  await settle()
  const start = process.memoryUsage.rss()
  shared[0] = shared[1]
  const t0 = performance.now()
  fn()
  const ms = performance.now() - t0
  const peak = Math.max(shared[0], process.memoryUsage.rss())
  return { ms: Math.round(ms), peakExtraMiB: Math.round((peak - start) / MiB) }
}
const each = []
for (const [name, fn] of readers) each.push({ name, ...(await measure(fn)) })
// What React does after the adoption: every reader in a row, with no GC forced in between
const together = await measure(() => readers.forEach(([, fn]) => fn()))
shared[2] = 1
await worker.terminate()
const result = { requestedMiB: mb, openedMiB: +openedMiB.toFixed(1), each, together: { ...together, peakExtraInFileSizes: +(together.peakExtraMiB / openedMiB).toFixed(2) } }
if (out) {
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, `${JSON.stringify(result, null, 2)}\n`)
}
console.log(JSON.stringify(result))
