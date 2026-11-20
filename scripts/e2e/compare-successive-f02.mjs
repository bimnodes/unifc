// P1-04f-1b — S13 / S32: the scenario of f-1's F02 (`save-bytes.mjs`) after the correction, judged the way the plan §6 says:
//  (a) the FIRST save must still be byte for byte the f-1 reference (its manifests stay untouched: they are only READ here);
//  (b) the later saves are NOT compared with f-1's hashes (they change on purpose: they no longer lose what an earlier save wrote); they are judged by the ORACLE
//      (every group the editor holds is in the file) and the intentional differences are listed against what the first save held.
//
//   node scripts/e2e/compare-successive-f02.mjs <folder of a corrected save-bytes run> [--reference <f-1 refactored manifest>] [--out <json>]
// Exit 0: all expectations hold · 1: something is wrong · 2: usage. The .ifc files are read from <folder> (they are not stored in the repository).

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readCatalogSelection } from '../../src/projectSetup/ifcCatalog.ts'
import { readProjectValues } from '../../src/projectSetup/ifcNative.ts'
import { readUnits } from '../../src/projectSetup/ifcUnits.ts'
import { readViews } from '../../src/projectSetup/ifcViews.ts'

const args = process.argv.slice(2)
const folder = args[0]
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const reference = option('--reference', '02-DOCS/wiki/sdd/evidence/p1-04f-1/f02/refactored/manifest.json')
const outFile = option('--out', null)
if (!folder) {
  console.error('usage: compare-successive-f02.mjs <folder> [--reference <manifest>] [--out <json>]')
  process.exit(2)
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const facts = bytes => {
  const text = Buffer.from(bytes).toString('latin1')
  return {
    size: bytes.length,
    units: readUnits(bytes),
    catalogLines: readCatalogSelection(bytes).length,
    groupEntities: (text.match(/=IFCGROUP\(/g) ?? []).length,
    viewsDefaults: Object.keys(readViews(bytes).defaults),
    projectNumber: readProjectValues(bytes, new Set(['projectNumber'])).projectNumber ?? '',
    levelDachterrasse: text.includes('Dachterrasse'),
    projectName: readProjectValues(bytes, new Set(['projectName'])).projectName ?? '',
  }
}

const problems = []
const ref = JSON.parse(await readFile(reference, 'utf8'))
const mine = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8'))
const files = {}
for (const name of ['A-download.ifc', 'B-1-first-save.ifc', 'B-2-overwrite.ifc', 'B-3-save-as-renamed.ifc']) files[name] = Uint8Array.from(await readFile(join(folder, name)))

// (a) the first saves: the f-1 reference, byte for byte (hash and size)
for (const name of ['A-download.ifc', 'B-1-first-save.ifc']) {
  const same = sha(files[name]) === ref.files[name].sha256 && files[name].length === ref.files[name].size
  console.log(`${same ? 'IDENTICAL' : 'DIFFERENT'}  ${name}  ${files[name].length} bytes  ${sha(files[name]).slice(0, 16)}  (f-1 reference ${ref.files[name].sha256.slice(0, 16)}, untouched)`)
  if (!same) problems.push(`${name}: the first save is no longer the f-1 reference`)
}

// (b) the later saves: the oracle. The scenario edits: project number, a level, catalog group 470 (via the journey's catalog), units length m + area ft2, view defaults of 400,
// then volume -> l, then «save as» with another name.
const first = facts(files['B-1-first-save.ifc'])
const second = facts(files['B-2-overwrite.ifc'])
const third = facts(files['B-3-save-as-renamed.ifc'])
const expectUnits2 = { ...first.units, volume: 'l' }
const check = (cond, text) => {
  if (!cond) problems.push(text)
}
check(JSON.stringify(second.units) === JSON.stringify(expectUnits2), `B-2: units are ${JSON.stringify(second.units)}, expected ${JSON.stringify(expectUnits2)}`)
check(second.catalogLines === first.catalogLines && second.groupEntities === first.groupEntities, `B-2: the catalog of the first save (${first.catalogLines} lines, ${first.groupEntities} groups) is ${second.catalogLines} lines, ${second.groupEntities} groups`)
check(JSON.stringify(second.viewsDefaults) === JSON.stringify(first.viewsDefaults) && first.viewsDefaults.length > 0, `B-2: view defaults ${JSON.stringify(second.viewsDefaults)} instead of ${JSON.stringify(first.viewsDefaults)}`)
check(second.projectNumber === first.projectNumber && first.projectNumber !== '', 'B-2: the project number was lost')
check(second.levelDachterrasse && first.levelDachterrasse, 'B-2: the level added before the first save is missing')
check(JSON.stringify(third.units) === JSON.stringify(expectUnits2), `B-3: units are ${JSON.stringify(third.units)}, expected ${JSON.stringify(expectUnits2)} (the units set was lost in f-1's B-3)`)
check(third.catalogLines === first.catalogLines && JSON.stringify(third.viewsDefaults) === JSON.stringify(first.viewsDefaults), 'B-3: catalog or views lost')
check(third.projectName === 'Renamed Project', `B-3: the project name is ${JSON.stringify(third.projectName)}, expected the new file name`)

console.log('\nOracle (every group the editor holds is in each file):')
for (const [name, f] of Object.entries({ 'B-1 (first save)': first, 'B-2 (overwrite)': second, 'B-3 (save as, renamed)': third })) console.log(`  ${name}: ${JSON.stringify(f)}`)
console.log('\nIntentional differences from f-1 (where the later files LOST data; f-1 hashes of B-2 and B-3 are not used here):')
console.log(`  B-2: catalog ${first.catalogLines} lines / ${first.groupEntities} IFCGROUP and ${first.viewsDefaults.length} view default(s) are now kept (f-1: 83 IFCGROUP lines and no views)`)
console.log('  B-3: the units property set is kept as well (f-1: none)')
console.log('  Entity numbering (#id) of the entities written after the first save differs (the origin was replaced by what was written)')

// Mutation of the verdict: the SAME oracle must call f-1's lossy second save a failure (a control that the oracle can see the loss)
const lossy = { ...second, catalogLines: 0, groupEntities: 0, viewsDefaults: [] }
check(!(lossy.catalogLines === first.catalogLines && lossy.groupEntities === first.groupEntities), 'control: the oracle would accept the lossy second save')
// And a one-byte change in a later file must be seen by hash
const altered = Uint8Array.from(files['B-2-overwrite.ifc'])
altered[100] ^= 1
check(sha(altered) !== sha(files['B-2-overwrite.ifc']), 'control: a one-byte change is not seen by the hash')

const report = { reference, firstSaves: Object.fromEntries(['A-download.ifc', 'B-1-first-save.ifc'].map(name => [name, { sha256: sha(files[name]), size: files[name].length, sameAsReference: sha(files[name]) === ref.files[name].sha256 }])), later: { 'B-2-overwrite.ifc': { sha256: sha(files['B-2-overwrite.ifc']), ...second }, 'B-3-save-as-renamed.ifc': { sha256: sha(files['B-3-save-as-renamed.ifc']), ...third } }, run: { seed: mine.seed, lang: mine.lang }, problems }
if (outFile) await writeFile(outFile, `${JSON.stringify(report, null, 2)}\n`)
if (problems.length > 0) {
  console.error(`\ncompare-successive-f02: ${problems.length} problem(s)\n${problems.map(item => `  - ${item}`).join('\n')}`)
  process.exit(1)
}
console.log('\ncompare-successive-f02: first saves identical to the f-1 reference; later saves hold every group (oracle)')
