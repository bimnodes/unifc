// P1-04f-1b · E4 — Comparison of the full save cycle in Chromium: ecaf587 (`base` in the JSON) against E4 (`fixed`), both with O1, from save-peak-browser.mjs --post-ms 3000 --seed N runs.
// Every figure is median (max; range) over runs, or over saves where it says so. Phases come from the same run and save.
//   node scripts/perf/e4-report.mjs <folder with <scenario>/browser-<size>-<base|fixed>-<rep>.json>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const stat = list => (list.length === 0 ? '-' : `${Math.round(median(list))} (máx ${Math.round(Math.max(...list))}; rango ${Math.round(Math.min(...list))}–${Math.round(Math.max(...list))})`)
const versions = { base: 'ecaf587', fixed: 'E4' }
const scenarios = readdirSync(dir).filter(name => !name.includes('.'))
const load = scenario => readdirSync(join(dir, scenario)).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(join(dir, scenario, name), 'utf8')))

const rows = []
const gains = []
const bytes = []
const validity = []
const skipped = []
for (const scenario of scenarios) {
  const all = load(scenario)
  for (const run of all.filter(item => item.skipped)) skipped.push(`${scenario} ${run.requestedMiB} MiB ${run.label}: ${run.reason}`)
  const runsAll = all.filter(item => !item.skipped)
  for (const size of [...new Set(runsAll.map(run => run.requestedMiB))].sort((a, b) => a - b)) {
    const summary = {}
    for (const label of ['base', 'fixed']) {
      const runs = runsAll.filter(run => run.requestedMiB === size && run.label === label)
      if (runs.length === 0) continue
      const cycles = run => run.saves.map(save => save.cycle)
      const worst = pick => runs.map(run => Math.max(...cycles(run).map(pick)))
      const saves = runs.flatMap(run => cycles(run))
      const end = run => run.saves.at(-1).retainedAfterGc
      summary[label] = { joint: worst(cycle => cycle.jointPeakExtraMiB), runs }
      rows.push(
        `| ${scenario} | ${runs[0].openedMiB} | ${versions[label]} | ${runs.length} | ${stat(worst(cycle => cycle.writePhasePeakExtraMiB))} | ${stat(worst(cycle => cycle.postPhasePeakExtraOverStartMiB))} | **${stat(summary[label].joint)}** | ${stat(worst(cycle => cycle.jointPeakRssMiB))} | ${stat(saves.map(cycle => cycle.msClickToConfirmation))} | ${stat(saves.map(cycle => cycle.longTaskBusyMsAfterConfirmation))} | ${stat(runs.map(run => Math.max(...cycles(run).map(cycle => cycle.longestTaskAfterConfirmationMs))))} | ${stat(saves.map(cycle => cycle.bigDecodesFromClickToEndOfWindow))} (antes de \`close()\`: ${stat(saves.map(cycle => cycle.bigDecodesBeforeClose))}) | ${stat(runs.map(run => end(run).rssExtraOverBaselineMiB))} | ${stat(runs.map(run => end(run).jsHeapExtraMiB))} |`
      )
      validity.push(
        `| ${scenario} | ${runs[0].openedMiB} | ${versions[label]} | ${runs.length} | ${runs.reduce((sum, run) => sum + run.navigations - 1, 0)} | ${runs.reduce((sum, run) => sum + run.crashes, 0)} | ${runs.filter(run => run.rendererPid !== run.rendererPidAtEnd).length} | ${runs.reduce((sum, run) => sum + run.errors.length, 0)} | ${saves.filter(cycle => cycle.beforeunloadListenersAfter === 0).length} de ${saves.length} | ${saves.filter(cycle => cycle.saveNotices === 0 && cycle.saveButtonEnabled).length} de ${saves.length} | ${stat(saves.map(cycle => cycle.animationFrameLatencyAfterMs))} |`
      )
    }
    if (summary.base && summary.fixed) {
      const m = (a, b) => `${(((a - b) / a) * 100).toFixed(1)} %`
      const bm = median(summary.base.joint)
      const fm = median(summary.fixed.joint)
      const bx = Math.max(...summary.base.joint)
      const fx = Math.max(...summary.fixed.joint)
      gains.push(`| ${scenario} | ${summary.base.runs[0].openedMiB} | ${Math.round(bm)} → ${Math.round(fm)} | **${m(bm, fm)}** | ${Math.round(bx)} → ${Math.round(fx)} | **${m(bx, fx)}** |`)
    }
    // the same bytes: one SHA per save index across every run and both versions
    const withSha = runsAll.filter(run => run.requestedMiB === size && run.saves.every(save => save.writtenSha256))
    if (withSha.length > 0) {
      const perSave = [0, 1, 2, 3, 4].map(index => new Set(withSha.map(run => run.saves[index]?.writtenSha256)).size)
      const sameBetweenVersions = [0, 1, 2, 3, 4].every(index => {
        const base = new Set(withSha.filter(run => run.label === 'base').map(run => run.saves[index].writtenSha256))
        const fixed = new Set(withSha.filter(run => run.label === 'fixed').map(run => run.saves[index].writtenSha256))
        return base.size === 1 && fixed.size === 1 && [...base][0] === [...fixed][0]
      })
      bytes.push(`| ${scenario} | ${withSha[0].openedMiB} | ${withSha.length} | ${perSave.join(' / ')} | ${sameBetweenVersions ? '**idénticos**' : '**DIFIEREN**'} | ${[...new Set(withSha.map(run => run.saves[3].writtenSha256))].map(sha => sha.slice(0, 12)).join(', ')} |`)
    }
  }
}
console.log('## Ciclo completo (pico adicional del peor guardado de cada ejecución, MiB; duraciones en ms; decodificaciones por guardado)\n')
console.log('| Escenario | Abierto | Versión | n | Pico en escritura | Pico posterior (3 s) | **Pico conjunto** | RSS absoluta conjunta | ms clic → `close()` (guardados) | ms ocupados tras `close()` (guardados) | Tarea larga máxima tras `close()` (por ejecución) | Decodificaciones de más de 1 MiB de clic al fin de la ventana | RSS retenida tras GC (extra) | Heap JS retenido (extra) |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const row of rows) console.log(row)
console.log('\n## Objetivo experimental: reducción del pico conjunto (mediana y máximo individual, ecaf587 → E4)\n')
console.log('| Escenario | Abierto | Mediana (MiB) | Reducción de la mediana | Máximo individual (MiB) | Reducción del máximo |')
console.log('|---|---|---|---|---|---|')
for (const row of gains) console.log(row)
console.log('\n## Bytes escritos (semilla fija: SHA-256 del archivo tras cada guardado, en todas las ejecuciones de ambas versiones)\n')
console.log('| Escenario | Abierto | Ejecuciones | SHA distintos por guardado G1…G5 | Entre versiones | SHA de G4 |')
console.log('|---|---|---|---|---|---|')
for (const row of bytes) console.log(row)
console.log('\n## Validez\n')
console.log('| Escenario | Abierto | Versión | Ejecuciones | Recargas | Cierres del renderer | Cambio de renderer | Errores de consola | Guardados adoptados | Interfaz utilizable | Latencia de fotograma tras la ventana (ms) |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|')
for (const row of validity) console.log(row)
if (skipped.length > 0) console.log(`\nOmitidas por el límite de seguridad (no se modificó): ${[...new Set(skipped)].join(' · ')}`)
