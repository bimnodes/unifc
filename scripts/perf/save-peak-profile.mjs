// P1-04f-1b — D37 memory investigation: WHERE the transient peak of a save on an IFC that was already saved comes from. Measurement only: no production module is changed.
//
//   node --expose-gc --max-old-space-size=12288 scripts/perf/save-peak-profile.mjs --mb 50 --saves 5 [--variant fixed|base] [--count-replace] [--out file.json]
//
// It runs the SAME chain as composeIfcBytes (writeProject → writeCatalog → writeUnits → writeViews, same order, same arguments) but stage by stage, so each stage has its own
// numbers. A worker thread samples the RSS of the whole process every ~1 ms (the main thread is busy in synchronous code, so a sampler on it would see nothing), which gives the
// peak of EACH save and of EACH stage, not only the process-wide maxRSS. Per save it reports:
//   requestedMiB / openedMiB (real size of the file generated) / inputMiB (size handed to this save) / outputMiB
//   rssStartMiB (total RSS when the save starts) and the peak RSS and the extra over it, per save and per stage
//   ms per stage; garbage collections inside the stage (count, ms, kinds); heap and arrayBuffers growth at the end of the stage
//   --count-replace: counts String.prototype.replace/replaceAll calls on strings over 1 MiB (each is a full copy of the text) and the regular expressions used
// After every save the transient memory is measured after forced GCs («retained»), and after the last one «released» (what the GCs gave back).

import { PerformanceObserver, constants } from 'node:perf_hooks'
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import v8 from 'node:v8'
import { newGuid } from '../../src/ifcGuid.ts'
import { decodeBytes, encodeText, writeSetupText } from '../../src/projectSetup/ifcSetup.ts'
import { writeProject } from '../../src/projectSetup/ifcNativeWrite.ts'
import { writeCatalog } from '../../src/projectSetup/ifcCatalogWrite.ts'
import { writeUnits, writeUnitsText } from '../../src/projectSetup/ifcUnits.ts'
import { writeViews, writeViewsText } from '../../src/projectSetup/ifcViews.ts'
import { adoptAfterSave, groupsToCompose, makeSrc, originOf } from '../../src/projectSetup/saveSession.ts'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { readViews } from '../../src/projectSetup/ifcViews.ts'
import { configKey, EMPTY_VIEW_CONFIG } from '../../src/projectSetup/viewSettings.ts'
import { bigIfc } from '../e2e/fixtures/make.mjs'
import { applyScenario, setupValue } from './o1-scenarios.mjs'
import { CATALOG_MARK, addCatalogGroups } from '../../src/newProject/catalog/catalogIfc.ts'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const variant = option('--variant', 'fixed')
const mb = Number(option('--mb', '10'))
const saves = Number(option('--saves', '5'))
const out = option('--out', null)
const countReplace = args.includes('--count-replace')
// O1: --scenario plain|semicolon|existing-regular|existing-shared (see o1-scenarios.mjs); default plain = as in D37
const scenario = option('--scenario', 'plain')
// `chain`: «production» = the real chain (decode + encode inside EVERY writer). «text-once» = EXPERIMENT ONLY, not an implementation: the same edits through the writers' *Text
// variants over ONE decoded string, encoded once (writeNative places are skipped, the catalog keeps its bytes writer): an estimate of what removing the repeated decode/encode could save.
const chain = option('--chain', 'production')
if (typeof global.gc !== 'function') {
  console.error('run with --expose-gc')
  process.exit(2)
}
const MiB = 1024 * 1024
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const round = (value, digits = 0) => +value.toFixed(digits)

// ---- RSS sampler (worker) -------------------------------------------------------------------------------------------------------------------------------------------
const shared = new Float64Array(new SharedArrayBuffer(8 * 4)) // [0] peak since the last reset · [1] last sample · [2] stop flag · [3] samples taken
const worker = new Worker(
  `const { workerData } = require('node:worker_threads'); const s = workerData; const nap = new Int32Array(new SharedArrayBuffer(4));
   while (s[2] === 0) { const rss = process.memoryUsage.rss(); s[1] = rss; if (rss > s[0]) s[0] = rss; s[3]++; Atomics.wait(nap, 0, 0, 1) }`,
  { eval: true, workerData: shared }
)
await sleep(100)
const resetPeak = () => {
  shared[0] = shared[1]
}
const peakNow = () => Math.max(shared[0], process.memoryUsage.rss()) / MiB

// ---- garbage collections, as the runtime reports them ------------------------------------------------------------------------------------------------------------------
const gcEvents = []
const observer = new PerformanceObserver(list => {
  for (const entry of list.getEntries()) gcEvents.push({ at: entry.startTime, ms: entry.duration, kind: entry.detail?.kind ?? entry.kind })
})
observer.observe({ entryTypes: ['gc'] })
const KINDS = { [constants.NODE_PERFORMANCE_GC_MAJOR]: 'major', [constants.NODE_PERFORMANCE_GC_MINOR]: 'minor', [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: 'incremental', [constants.NODE_PERFORMANCE_GC_WEAKCB]: 'weakcb' }

// ---- optional: count the full-text copies made by String.prototype.replace ------------------------------------------------------------------------------------------
const replaceStats = { calls: 0, matched: 0, charsCopied: 0, patterns: new Map(), detail: [] }
if (countReplace) {
  for (const name of ['replace', 'replaceAll']) {
    const original = String.prototype[name]
    String.prototype[name] = function (pattern, replacement) {
      const rss0 = process.memoryUsage.rss()
      const t0 = performance.now()
      const result = original.call(this, pattern, replacement)
      if (this.length > MiB) {
        replaceStats.detail.push({ pattern: (pattern instanceof RegExp ? pattern.source.replace(/#\d+/g, '#N') : String(pattern)).slice(0, 48), ms: round(performance.now() - t0, 1), matched: result !== this, rssDeltaMiB: round((process.memoryUsage.rss() - rss0) / MiB), textMiB: round(this.length / MiB, 1) })
        replaceStats.calls++
        const key = (pattern instanceof RegExp ? pattern.source.replace(/#\d+/g, '#N').slice(0, 60) : String(pattern).slice(0, 40)) + (pattern instanceof RegExp ? '' : ' (string)')
        replaceStats.patterns.set(key, (replaceStats.patterns.get(key) ?? 0) + 1)
        if (result !== this) {
          replaceStats.matched++
          replaceStats.charsCopied += result.length
        }
      }
      return result
    }
  }
}

const memory = () => {
  const usage = process.memoryUsage()
  return { rssMiB: usage.rss / MiB, heapMiB: usage.heapUsed / MiB, arrayBuffersMiB: usage.arrayBuffers / MiB, externalMiB: usage.external / MiB }
}
const snapshot = async () => {
  ;/x/.test('x') // V8 keeps the input of the LAST regexp match alive (a measurement artifact): any other match releases it
  global.gc()
  await sleep(250)
  global.gc()
  await sleep(100)
  return memory()
}

// O2 ESTIMATE ONLY (not an implementation, equivalence is not claimed): the catalog writer's logic (ifcCatalogWrite.ts) over a text instead of bytes, so a `--chain text-all` run
// decodes ONCE and encodes ONCE for every group. The bytes it would write are not compared with anything: it exists to measure memory and time of the idea.
function catalogText(text, selected) {
  const removed = new Set()
  if (text.includes(CATALOG_MARK)) {
    text = text.replace(/#(\d+)=IFCGROUP\([^;]*'unifc:hlsk'\);\r?\n?/g, (_all, id) => (removed.add(id), ''))
    text = text.replace(/#\d+=IFCRELASSIGNSTOGROUP\([^;]*\);\r?\n?/g, statement => ([...statement.matchAll(/#(\d+)/g)].slice(1).some(match => removed.has(match[1])) ? '' : statement))
  }
  let last = 0
  for (const match of text.matchAll(/^#(\d+)=/gm)) last = Math.max(last, Number(match[1]))
  const added = []
  addCatalogGroups(entity => {
    last++
    added.push(`#${last}=${entity};`)
    return last
  }, selected)
  const end = text.lastIndexOf('ENDSEC;')
  return `${text.slice(0, end)}${added.join('\n')}\n${text.slice(end)}`
}

const path = join(tmpdir(), `unifc-peak-${process.pid}-${mb}.ifc`)
await bigIfc(path, mb)
const source = applyScenario(new Uint8Array(await readFile(path)), scenario)
await rm(path)
const openedMiB = source.length / MiB
const baseline = await snapshot()

const UNITS = [{ length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' }, { length: 'm', area: 'm2', volume: 'm3', angle: 'deg' }]
const CATALOGS = [['410.0.1', '430.4.3'], ['410.0.1'], ['420.0.0']]
const VIEWS = [{ defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: {} }, { defaults: { '400': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: 50 } }, views: {} }]
let groups = { catalog: readCatalogSelection(source), units: readUnits(source), viewConfig: EMPTY_VIEW_CONFIG, planChanges: {} }
let src = makeSrc(source, { catalog: groups.catalog, units: groups.units, viewsKey: configKey(readViews(source)) })
let saved = { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig) }
const edit = i => {
  const which = i % 3
  groups = { ...groups, ...(which === 0 ? { units: UNITS[(i >> 1) % 2] } : which === 1 ? { catalog: CATALOGS[(i >> 1) % 3] } : { viewConfig: VIEWS[(i >> 1) % 2] }) }
}

const report = []
for (let i = 0; i < saves; i++) {
  edit(i)
  const sameCat = JSON.stringify([...groups.catalog].sort()) === JSON.stringify([...saved.catalog].sort())
  let input
  let inputBytes
  let inputMiB = 0
  if (variant === 'fixed') {
    input = groupsToCompose(groups, src.origin, {})
    inputBytes = src.bytes
  } else {
    input = { ...(sameCat ? {} : { catalog: groups.catalog }), ...(JSON.stringify(groups.units) === JSON.stringify(saved.units) ? {} : { units: groups.units }), ...(configKey(groups.viewConfig) === saved.viewsKey ? {} : { views: groups.viewConfig }) }
    inputBytes = source
  }
  inputMiB = inputBytes.length / MiB
  const gcFrom = gcEvents.length
  const rssStart = process.memoryUsage.rss() / MiB
  const stages = []
  const stage = (name, fn) => {
    const before = memory()
    const gcBefore = gcEvents.length
    resetPeak()
    const t0 = performance.now()
    const result = fn()
    const ms = performance.now() - t0
    const peak = peakNow()
    const after = memory()
    stages.push({ name, ms: round(ms), peakRssMiB: round(peak), peakExtraOverStartMiB: round(peak - rssStart), heapDeltaMiB: round(after.heapMiB - before.heapMiB), arrayBuffersDeltaMiB: round(after.arrayBuffersMiB - before.arrayBuffersMiB), gcDuring: gcEvents.length - gcBefore })
    return result
  }
  replaceStats.calls = replaceStats.matched = replaceStats.charsCopied = 0
  replaceStats.patterns.clear()
  replaceStats.detail = []
  resetPeak()
  const t0 = performance.now()
  // The same chain as composeIfcBytes
  let data
  if (chain === 'text-all') {
    // O2 estimate: one decode, every group through its text variant, one encode (the native places of writeProject are not applied: a small part of the work)
    let text = stage('decodeBytes', () => decodeBytes(inputBytes))
    text = stage('writeSetupText', () => writeSetupText(text, { projectNumber: setupValue(scenario, i) }, newGuid))
    if (input.catalog !== undefined) text = stage('catalogText', () => catalogText(text, input.catalog))
    if (input.units !== undefined) text = stage('writeUnitsText', () => writeUnitsText(text, input.units, newGuid))
    if (input.views !== undefined) text = stage('writeViewsText', () => writeViewsText(text, input.views, newGuid))
    data = stage('encodeText', () => encodeText(text))
    text = null
  } else if (chain === 'text-once') {
    let text = stage('decodeBytes', () => decodeBytes(inputBytes))
    text = stage('writeSetupText', () => writeSetupText(text, { projectNumber: setupValue(scenario, i) }, newGuid))
    if (input.catalog !== undefined) {
      const bytesIn = stage('encodeText(before catalog)', () => encodeText(text))
      data = stage('writeCatalog', () => writeCatalog(bytesIn, input.catalog))
      text = stage('decodeBytes(after catalog)', () => decodeBytes(data))
    }
    if (input.units !== undefined) text = stage('writeUnitsText', () => writeUnitsText(text, input.units, newGuid))
    if (input.views !== undefined) text = stage('writeViewsText', () => writeViewsText(text, input.views, newGuid))
    data = stage('encodeText', () => encodeText(text))
    text = null
  } else {
    data = stage('writeProject', () => writeProject(inputBytes, { projectNumber: setupValue(scenario, i) }, newGuid).data)
    if (input.catalog !== undefined) data = stage('writeCatalog', () => writeCatalog(data, input.catalog))
    if (input.units !== undefined) data = stage('writeUnits', () => writeUnits(data, input.units, newGuid))
    if (input.views !== undefined) data = stage('writeViews', () => writeViews(data, input.views, newGuid))
  }
  const totalMs = performance.now() - t0
  const peak = peakNow()
  // Finer split of one writer: decode, then encode, over the same text (what each writer does around its edit)
  const outputMiB = data.length / MiB
  if (variant === 'fixed') {
    src = adoptAfterSave(src, { bytes: src.bytes, origin: originOf(groups) }, data)
  } else saved = { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig) }
  data = null
  // the application drops the previous origin once the written bytes are adopted: do not keep it alive here, or «retained» would count it twice
  inputBytes = null
  await sleep(50) // let the observer deliver the GC entries of this save
  const mine = gcEvents.slice(gcFrom).map(event => ({ ...event, kind: KINDS[event.kind] ?? event.kind }))
  const afterSave = memory()
  const retained = await snapshot()
  report.push({
    save: i + 1,
    requestedMiB: mb,
    openedMiB: round(openedMiB, 1),
    inputMiB: round(inputMiB, 1),
    outputMiB: round(outputMiB, 1),
    groupsWritten: Object.keys(input),
    rssStartMiB: round(rssStart),
    rssStartExtraOverBaselineMiB: round(rssStart - baseline.rssMiB),
    peakRssMiB: round(peak),
    peakOverBaselineMiB: round(peak - baseline.rssMiB),
    peakExtraOverStartMiB: round(peak - rssStart),
    peakExtraOverStartInFileSizes: round((peak - rssStart) / openedMiB, 2),
    msTotal: round(totalMs),
    stages,
    gc: { count: mine.length, ms: round(mine.reduce((sum, event) => sum + event.ms, 0)), major: mine.filter(event => event.kind === 'major').length, minor: mine.filter(event => event.kind === 'minor').length },
    replace: countReplace ? { calls: replaceStats.calls, copiesOfTheText: replaceStats.matched, MiBWrittenByReplace: round(replaceStats.charsCopied / MiB), patterns: Object.fromEntries(replaceStats.patterns), detail: replaceStats.detail } : undefined,
    rssAfterSaveBeforeGcMiB: round(afterSave.rssMiB),
    retainedAfterGc: { rssExtraMiB: round(retained.rssMiB - baseline.rssMiB), heapExtraMiB: round(retained.heapMiB - baseline.heapMiB), arrayBuffersExtraMiB: round(retained.arrayBuffersMiB - baseline.arrayBuffersMiB) },
  })
}
// Primitives every writer is built from, over the bytes of the LAST output (an IFC that was already saved), each alone, with its own peak
const primitives = []
{
  const bytes = variant === 'fixed' ? src.bytes : source
  const prim = async (name, fn) => {
    await snapshot()
    const start = process.memoryUsage.rss() / MiB
    resetPeak()
    const t0 = performance.now()
    const kept = fn()
    const ms = performance.now() - t0
    const peak = peakNow()
    const heapKept = memory().heapMiB
    primitives.push({ name, ms: round(ms), peakExtraOverStartMiB: round(peak - start), peakExtraInFileSizes: round((peak - start) / openedMiB, 2) })
    return kept
  }
  let text = await prim('decodeBytes (TextDecoder windows-1252 + REMAPPED test), text kept', () => decodeBytes(bytes))
  await prim('encodeText (charCodeAt loop), result dropped', () => (encodeText(text), null))
  await prim('scan of the highest #id (matchAll /^#(\d+)=/gm)', () => {
    let last = 0
    for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) last = Math.max(last, Number(match[1]))
    return last
  })
  await prim('one text.replace that removes one statement (a full copy)', () => text.replace(/#\d+=IFCPROPERTYSET\([^;]*;\s*/, ''))
  await prim('text.slice + insert before the last ENDSEC (what each writer ends with)', () => {
    const end = text.lastIndexOf('ENDSEC;')
    return `${text.slice(0, end)}#9999999=IFCLABEL('x');
${text.slice(end)}`
  })
  text = null
}
const heap = v8.getHeapStatistics()
const result = {
  variant,
  chain,
  scenario,
  requestedMiB: mb,
  openedMiB: round(openedMiB, 1),
  baselineRssMiB: round(baseline.rssMiB),
  baseline: { heapMiB: round(baseline.heapMiB), arrayBuffersMiB: round(baseline.arrayBuffersMiB) },
  samplerSamples: shared[3],
  maxRssProcessMiB: round(process.resourceUsage().maxRSS / 1024),
  heapLimitMiB: round(heap.heap_size_limit / MiB),
  primitives,
  saves: report,
}
shared[2] = 1
await worker.terminate()
if (out) {
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, `${JSON.stringify(result, null, 2)}\n`)
}
console.log(JSON.stringify(result))
