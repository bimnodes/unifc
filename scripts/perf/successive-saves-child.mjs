// P1-04f-1b — one measurement of the memory and time of successive saves, in its own process (so that the peak belongs to it). Started by successive-saves-bench.mjs:
//   node --expose-gc scripts/perf/successive-saves-child.mjs --variant base|fixed --mb 50 --saves 5
// It prints one JSON line. «base»: what the code did before the correction (each save composes from the opened bytes with the groups changed since the LAST save; what was written is
// dropped). «fixed»: the correction (what was written becomes the origin: `adoptAfterSave`). Both call the real `composeIfcBytes` over a real generated IFC (synthetic: never a real project).

import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newGuid } from '../../src/ifcGuid.ts'
import { composeIfcBytes } from '../../src/projectSetup/composeIfc.ts'
import { adoptAfterSave, groupsToCompose, makeSrc, originOf } from '../../src/projectSetup/saveSession.ts'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { readViews } from '../../src/projectSetup/ifcViews.ts'
import { configKey, EMPTY_VIEW_CONFIG } from '../../src/projectSetup/viewSettings.ts'
import { bigIfc } from '../e2e/fixtures/make.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const variant = option('--variant', 'fixed')
const mb = Number(option('--mb', '10'))
const saves = Number(option('--saves', '5'))
if (typeof global.gc !== 'function') {
  console.error('run with --expose-gc')
  process.exit(2)
}

const MiB = 1024 * 1024
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
// Forced collections with a pause between them: the sweeper that frees the backing stores of dead buffers runs in the background
const snapshot = async () => {
  // V8 keeps the input string of the LAST regular expression match alive (a measurement artifact of about one decoded copy of the file): any other match lets it go
  ;/x/.test('x')
  global.gc()
  await sleep(250)
  global.gc()
  await sleep(100)
  const usage = process.memoryUsage()
  return { rssMiB: usage.rss / MiB, heapMiB: usage.heapUsed / MiB, arrayBuffersMiB: usage.arrayBuffers / MiB }
}

const path = join(tmpdir(), `unifc-bench-${process.pid}-${mb}.ifc`)
await bigIfc(path, mb)
const source = new Uint8Array(await readFile(path))
await rm(path)
const baseline = await snapshot()

const UNITS = [{ length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' }, { length: 'm', area: 'm2', volume: 'm3', angle: 'deg' }]
const CATALOGS = [['410.0.1', '430.4.3'], ['410.0.1'], ['420.0.0']]
const VIEWS = [{ defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: {} }, { defaults: { '400': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: 50 } }, views: {} }]

// The editor's state: what the person holds
let groups = { catalog: readCatalogSelection(source), units: readUnits(source), viewConfig: EMPTY_VIEW_CONFIG, planChanges: {} }
let src = makeSrc(source, { catalog: groups.catalog, units: groups.units, viewsKey: configKey(readViews(source)) })
// base: the baselines of the LAST save (the bug)
let saved = { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig) }

const edit = i => {
  const which = i % 3
  groups = { ...groups, ...(which === 0 ? { units: UNITS[(i >> 1) % 2] } : which === 1 ? { catalog: CATALOGS[(i >> 1) % 3] } : { viewConfig: VIEWS[(i >> 1) % 2] }) }
}

const perSave = []
const peakAfterSave = []
let retainedAfter1 = null
let lastSize = 0
for (let i = 0; i < saves; i++) {
  edit(i)
  const t0 = performance.now()
  let data
  if (variant === 'fixed') {
    const input = groupsToCompose(groups, src.origin, {})
    data = composeIfcBytes({ ifcBytes: src.bytes, values: { projectNumber: `P-${i}` }, ...input, newGuid }).data
    src = adoptAfterSave(src, { bytes: src.bytes, origin: originOf(groups) }, data)
  } else {
    const sameCat = JSON.stringify([...groups.catalog].sort()) === JSON.stringify([...saved.catalog].sort())
    const input = { ...(sameCat ? {} : { catalog: groups.catalog }), ...(JSON.stringify(groups.units) === JSON.stringify(saved.units) ? {} : { units: groups.units }), ...(configKey(groups.viewConfig) === saved.viewsKey ? {} : { views: groups.viewConfig }) }
    data = composeIfcBytes({ ifcBytes: source, values: { projectNumber: `P-${i}` }, ...input, newGuid }).data
    saved = { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig) }
  }
  perSave.push(Math.round(performance.now() - t0))
  peakAfterSave.push(Math.round(process.resourceUsage().maxRSS / 1024))
  lastSize = data.length
  data = null
  if (i === 0) retainedAfter1 = await snapshot()
}
const retainedAfterN = await snapshot()
const peakRssMiB = process.resourceUsage().maxRSS / 1024
console.log(JSON.stringify({ variant, requestedMiB: mb, sourceMiB: +(source.length / MiB).toFixed(1), saves, finalMiB: +(lastSize / MiB).toFixed(1), msPerSave: perSave, peakAfterSaveMiB: peakAfterSave, baseline, retainedAfter1, retainedAfterN, peakRssMiB: +peakRssMiB.toFixed(0) }))
