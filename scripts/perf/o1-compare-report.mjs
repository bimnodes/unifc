// P1-04f-1b · O1 — Tablas antes / O1 de las mediciones de Node por escenario, con mediana y máximo individual de cada cifra.
//   node scripts/perf/o1-compare-report.mjs <carpeta perf-o1c/node>   (espera <tree>/<scenario>/s<size>/profile-*.json con tree = before | o1)
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const cell = list => `${Math.round(median(list))} (máx ${Math.round(Math.max(...list))})`
const load = (tree, scenario, size) => {
  const folder = join(dir, tree, scenario, `s${size}`)
  return existsSync(folder) ? readdirSync(folder).filter(name => name.startsWith('profile-')).map(name => JSON.parse(readFileSync(join(folder, name), 'utf8'))) : []
}
const scenarios = ['plain', 'semicolon', 'existing-regular', 'existing-shared']
console.log('| Escenario | Abierto | Versión | n | G1 | G2 | G3 | **G4** | G5 | **Peor guardado** (por ejecución) | RSS abs. máx. | ms por guardado (mediana de todos) | Vivo tras GC (heap+buffers) | RSS retenida tras GC |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const scenario of scenarios) {
  for (const size of [50, 100, 200]) {
    for (const tree of ['before', 'o1']) {
      const runs = load(tree, scenario, size)
      if (runs.length === 0) continue
      const per = i => runs.map(run => run.saves[i].peakExtraOverStartMiB)
      const worst = runs.map(run => Math.max(...run.saves.map(save => save.peakExtraOverStartMiB)))
      const abs = runs.map(run => Math.max(...run.saves.map(save => save.peakRssMiB)))
      const ms = runs.flatMap(run => run.saves.map(save => save.msTotal))
      const last = run => run.saves.at(-1).retainedAfterGc
      console.log(`| ${scenario} | ${runs[0].openedMiB} | ${tree === 'before' ? 'antes (8e081e7)' : 'O1 corregida'} | ${runs.length} | ${[0, 1, 2, 3, 4].map(i => cell(per(i))).join(' | ')} | ${cell(worst)} | ${cell(abs)} | ${Math.round(median(ms))} (máx ${Math.round(Math.max(...ms))}) | ${cell(runs.map(run => last(run).heapExtraMiB + last(run).arrayBuffersExtraMiB))} | ${cell(runs.map(run => last(run).rssExtraMiB))} |`)
    }
  }
}
