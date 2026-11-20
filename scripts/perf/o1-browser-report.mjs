// P1-04f-1b · O1 — Tablas antes / O1 de Chromium por escenario, con mediana y máximo individual (en los JSON, `base` = antes de O1 y `fixed` = O1 corregida).
//   node scripts/perf/o1-browser-report.mjs <carpeta con <scenario>/browser-*.json>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const cell = list => `${Math.round(median(list))} (máx ${Math.round(Math.max(...list))})`
console.log('| Escenario | Abierto | Versión | n | G1 | G2 | G3 | **G4** | G5 | **Peor guardado** (por ejecución) | RSS renderer abs. máx. | ms por guardado | Retenida tras GC: RSS / heap JS |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const scenario of readdirSync(dir).filter(name => !name.includes('.'))) {
  const runs = readdirSync(join(dir, scenario)).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(join(dir, scenario, name), 'utf8'))).filter(run => !run.skipped)
  for (const size of [...new Set(runs.map(run => run.requestedMiB))].sort((a, b) => a - b)) {
    for (const label of ['base', 'fixed']) {
      const group = runs.filter(run => run.requestedMiB === size && run.label === label)
      if (group.length === 0) continue
      const per = i => group.map(run => run.saves[i].peakExtraOverStartMiB)
      const worst = group.map(run => Math.max(...run.saves.map(save => save.peakExtraOverStartMiB)))
      const abs = group.map(run => Math.max(...run.saves.map(save => save.peakRssMiB)))
      const ms = group.flatMap(run => run.saves.map(save => save.msClickToCommit))
      const end = run => run.saves.at(-1).retainedAfterGc
      console.log(`| ${scenario} | ${group[0].openedMiB} | ${label === 'base' ? 'antes (8e081e7)' : 'O1 corregida'} | ${group.length} | ${[0, 1, 2, 3, 4].map(i => cell(per(i))).join(' | ')} | ${cell(worst)} | ${cell(abs)} | ${cell(ms)} | ${cell(group.map(run => end(run).rssExtraOverBaselineMiB))} / ${cell(group.map(run => end(run).jsHeapExtraMiB))} |`)
    }
  }
}
