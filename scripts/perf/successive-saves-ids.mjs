// P1-04f-1b — S15 / §4.3: how the highest entity number (#id), the number of entities and the size of the file grow with the number of saves, with the correction (what was
// written becomes the origin) and with what the code did before it (each save composes from the opened bytes with the groups changed since the last save; lossy).
//
//   node scripts/perf/successive-saves-ids.mjs [--max 500] [--out <folder>]
//
// Four scenarios, one change per save: only the project panel; units and views alternating; catalog alternating; plan placements alternating. The file is the synthetic project
// of composeIfcFixture.ts (never a real project). GlobalIds come from a seeded generator so the run is reproducible.

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { newGuid } from '../../src/ifcGuid.ts'
import { composeIfcBytes } from '../../src/projectSetup/composeIfc.ts'
import { frozenProject } from '../../src/projectSetup/composeIfcFixture.ts'
import { withSeededRandom } from '../../src/projectSetup/ifcIdentityFixture.ts'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { decodeBytes } from '../../src/projectSetup/ifcSetup.ts'
import { readPlanRefs } from '../../src/projectSetup/ifcPlans.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { readViews } from '../../src/projectSetup/ifcViews.ts'
import { adoptAfterSave, groupsToCompose, makeSrc, originOf, sameCatalog, samePlans } from '../../src/projectSetup/saveSession.ts'
import { configKey } from '../../src/projectSetup/viewSettings.ts'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const max = Number(option('--max', '500'))
const out = option('--out', null)
const CHECKPOINTS = [1, 2, 5, 10, 25, 50, 100, 250, 500].filter(n => n <= max)

const UNITS = [{ length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' }, { length: 'm', area: 'm2', volume: 'm3', angle: 'deg' }]
const VIEWS = [{ defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: {} }, { defaults: { '400': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: 50 } }, views: {} }]
const CATALOGS = [['410.0.1', '430.4.3'], ['410.0.1'], ['420.0.0', '490.6.1']]
const base = frozenProject()
const refs = readPlanRefs(base)
const placements = n => Object.fromEntries(refs.map((ref, i) => [ref.id, { page: 3, scale: 0.01 * (i + 1 + (n % 2)), offset: { x: 5 + (n % 2), y: -2 } }]))

const SCENARIOS = {
  panel: groups => groups,
  'units+views': (groups, i) => (i % 2 === 0 ? { ...groups, units: UNITS[(i >> 1) % 2] } : { ...groups, viewConfig: VIEWS[(i >> 1) % 2] }),
  catalog: (groups, i) => ({ ...groups, catalog: CATALOGS[i % 3] }),
  plans: (groups, i) => ({ ...groups, planChanges: placements(i) }),
}

const stats = bytes => {
  const text = decodeBytes(bytes)
  let maxId = 0
  let entities = 0
  for (const line of text.split('\n')) {
    const match = /^#(\d+)=/.exec(line)
    if (match) {
      entities++
      maxId = Math.max(maxId, Number(match[1]))
    }
  }
  return { maxId, entities, bytes: bytes.length }
}

function run(variant, scenario) {
  let groups = { catalog: readCatalogSelection(base), units: readUnits(base), viewConfig: readViews(base), planChanges: {} }
  let src = makeSrc(base, { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig) })
  let saved = { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig), plans: {} }
  const curve = []
  for (let i = 1; i <= max; i++) {
    groups = SCENARIOS[scenario](groups, i)
    let data
    if (variant === 'fixed') {
      const input = groupsToCompose(groups, src.origin, Object.fromEntries(readPlanRefs(src.bytes).map(ref => [ref.id, { page: ref.page, scale: ref.scale, offset: ref.offset }])))
      data = withSeededRandom(i, () => composeIfcBytes({ ifcBytes: src.bytes, values: { projectNumber: `P-${i}` }, ...input, newGuid }).data)
      src = adoptAfterSave(src, { bytes: src.bytes, origin: originOf(groups) }, data)
    } else {
      const input = {
        ...(sameCatalog(groups.catalog, saved.catalog) ? {} : { catalog: groups.catalog }),
        ...(JSON.stringify(groups.units) === JSON.stringify(saved.units) ? {} : { units: groups.units }),
        ...(configKey(groups.viewConfig) === saved.viewsKey ? {} : { views: groups.viewConfig }),
        ...(samePlans(groups.planChanges, saved.plans) ? {} : { plans: groups.planChanges }),
      }
      data = withSeededRandom(i, () => composeIfcBytes({ ifcBytes: base, values: { projectNumber: `P-${i}` }, ...input, newGuid }).data)
      saved = { catalog: groups.catalog, units: groups.units, viewsKey: configKey(groups.viewConfig), plans: groups.planChanges }
    }
    if (CHECKPOINTS.includes(i)) curve.push({ saves: i, ...stats(data) })
  }
  return curve
}

const result = { baseFile: stats(base), checkpoints: CHECKPOINTS, scenarios: {} }
for (const scenario of Object.keys(SCENARIOS)) {
  result.scenarios[scenario] = { base: run('base', scenario), fixed: run('fixed', scenario) }
  const f = result.scenarios[scenario].fixed
  const b = result.scenarios[scenario].base
  console.log(`scenario ${scenario}  (opened file: max #id ${result.baseFile.maxId}, ${result.baseFile.entities} entities)`)
  console.log('  saves   fixed: maxId  entities  bytes      base(lossy): maxId  entities  bytes')
  f.forEach((row, i) => console.log(`  ${String(row.saves).padStart(5)}          ${String(row.maxId).padStart(6)}  ${String(row.entities).padStart(8)}  ${String(row.bytes).padStart(7)}              ${String(b[i].maxId).padStart(6)}  ${String(b[i].entities).padStart(8)}  ${String(b[i].bytes).padStart(7)}`))
  const last = f[f.length - 1]
  const slope = (last.maxId - f.find(row => row.saves === 10)?.maxId) / (last.saves - 10)
  const counts = f.map(row => row.entities)
  console.log(`  fixed: entities stay between ${Math.min(...counts)} and ${Math.max(...counts)} over ${last.saves} saves (they follow what the file holds, they do not accumulate), #id slope after save 10 ≈ ${slope.toFixed(1)} per save; at 10 000 saves ≈ ${Math.round(last.maxId + slope * (10000 - last.saves)).toLocaleString('en-US')} (2^31 = 2 147 483 648)`)
}
if (out) {
  await mkdir(out, { recursive: true })
  await writeFile(join(out, 'ids-curve.json'), `${JSON.stringify(result, null, 2)}\n`)
}
