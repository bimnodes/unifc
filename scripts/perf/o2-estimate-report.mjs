// P1-04f-1b · O2 (diseño) — Production chain (O1 corrected) against the `text-all` ESTIMATE (one decode, one encode; not an implementation), per save, median (max).
//   node scripts/perf/o2-estimate-report.mjs <folder with s<size>/profile-*.json>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const cell = list => `${Math.round(median(list))} (${Math.round(Math.max(...list))})`
console.log('| Abierto | Cadena | n | G1 | G2 (cat.) | G3 (vistas) | **G4 (unid.)** | G5 (cat.) | **Peor guardado** | RSS abs. máx. | ms por guardado (mediana) |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|')
for (const folder of readdirSync(dir).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))) {
  const runs = readdirSync(join(dir, folder)).filter(name => name.startsWith('profile-')).map(name => JSON.parse(readFileSync(join(dir, folder, name), 'utf8')))
  for (const chain of ['production', 'text-all']) {
    const group = runs.filter(run => run.chain === chain)
    if (group.length === 0) continue
    const per = i => group.map(run => run.saves[i].peakExtraOverStartMiB)
    const worst = group.map(run => Math.max(...run.saves.map(save => save.peakExtraOverStartMiB)))
    const abs = group.map(run => Math.max(...run.saves.map(save => save.peakRssMiB)))
    const ms = group.flatMap(run => run.saves.map(save => save.msTotal))
    console.log(`| ${group[0].openedMiB} | ${chain === 'production' ? 'producción (O1)' : 'text-all (estimación O2)'} | ${group.length} | ${[0, 1, 2, 3, 4].map(i => cell(per(i))).join(' | ')} | ${cell(worst)} | ${cell(abs)} | ${Math.round(median(ms))} |`)
  }
}
