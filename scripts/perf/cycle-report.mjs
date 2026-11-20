// P1-04f-1b · O1e — Full-cycle tables (click → write confirmed → fixed window after it, no forced GC) from save-peak-browser.mjs --post-ms runs.
// Phases come from the SAME run and save (never summed from different runs). In the JSON `base` = 8e081e7 (before O1) and `fixed` = the current HEAD.
//   node scripts/perf/cycle-report.mjs <folder with <scenario>/browser-<size>-<label>-<rep>.json>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const sorted = list => [...list].sort((a, b) => a - b)
const median = list => sorted(list)[Math.floor(list.length / 2)]
const stat = list => (list.length === 0 ? '-' : `${Math.round(median(list))} (máx ${Math.round(Math.max(...list))}; rango ${Math.round(Math.min(...list))}–${Math.round(Math.max(...list))})`)
const runsOf = scenario => readdirSync(join(dir, scenario)).filter(name => name.endsWith('.json')).map(name => ({ name, ...JSON.parse(readFileSync(join(dir, scenario, name), 'utf8')) }))
const scenarios = readdirSync(dir).filter(name => !name.includes('.'))
const versions = { base: 'antes (8e081e7)', fixed: 'HEAD (O1 corregida)' }

console.log('## Ciclo completo: pico adicional por ejecución (MiB; el peor guardado de cada ejecución), mediana (máximo; rango)\n')
console.log('| Escenario | Abierto | Versión | n | Definición de los informes anteriores (clic → sondeo + 200 ms) | Fase de escritura (clic → `close()` en la página) | Fase posterior (3 s, sin GC) | **Conjunto** | Guardados con pico posterior > escritura | RSS absoluto conjunto | Retenida tras GC: RSS extra / heap JS extra |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|')
const validity = []
const phases = []
for (const scenario of scenarios) {
  const all = runsOf(scenario)
  for (const size of [...new Set(all.filter(run => !run.skipped).map(run => run.requestedMiB))].sort((a, b) => a - b)) {
    for (const label of ['base', 'fixed']) {
      const runs = all.filter(run => run.requestedMiB === size && run.label === label && !run.skipped)
      if (runs.length === 0) continue
      const cycles = run => run.saves.map(save => save.cycle).filter(Boolean)
      const worst = pick => runs.map(run => Math.max(...cycles(run).map(pick)))
      const total = runs.reduce((sum, run) => sum + cycles(run).length, 0)
      const postHigher = runs.reduce((sum, run) => sum + cycles(run).filter(cycle => cycle.postPeakAbovePhaseOfWrite).length, 0)
      const end = run => run.saves.at(-1).retainedAfterGc
      console.log(`| ${scenario} | ${runs[0].openedMiB} | ${versions[label]} | ${runs.length} | ${stat(runs.map(run => Math.max(...run.saves.map(save => save.peakExtraOverStartMiB))))} | ${stat(worst(cycle => cycle.writePhasePeakExtraMiB))} | ${stat(worst(cycle => cycle.postPhasePeakExtraOverStartMiB))} | **${stat(worst(cycle => cycle.jointPeakExtraMiB))}** | ${postHigher} de ${total} | ${stat(worst(cycle => cycle.jointPeakRssMiB))} | ${stat(runs.map(run => end(run).rssExtraOverBaselineMiB))} / ${stat(runs.map(run => end(run).jsHeapExtraMiB))} |`)
      // per save index
      const row = index => stat(runs.map(run => cycles(run)[index]?.jointPeakExtraMiB).filter(value => value !== undefined))
      const rowWrite = index => stat(runs.map(run => cycles(run)[index]?.writePhasePeakExtraMiB).filter(value => value !== undefined))
      const rowPost = index => stat(runs.map(run => cycles(run)[index]?.postPhasePeakExtraOverStartMiB).filter(value => value !== undefined))
      phases.push(`| ${scenario} | ${runs[0].openedMiB} | ${versions[label]} | ${[0, 1, 2, 3, 4].map(i => `${rowWrite(i)} / ${rowPost(i)}`).join(' | ')} |`)
      const saves = runs.flatMap(run => cycles(run))
      const longs = saves.filter(cycle => cycle.longTasksAfterConfirmation > 0)
      validity.push(`| ${scenario} | ${runs[0].openedMiB} | ${versions[label]} | ${runs.length} | ${runs.reduce((sum, run) => sum + run.navigations - 1, 0)} | ${runs.reduce((sum, run) => sum + run.crashes, 0)} | ${runs.filter(run => run.rendererPid !== run.rendererPidAtEnd).length} | ${runs.reduce((sum, run) => sum + run.errors.length, 0)} | ${saves.filter(cycle => cycle.beforeunloadListenersAfter === 0).length} de ${saves.length} | ${saves.filter(cycle => cycle.saveNotices === 0 && cycle.saveButtonEnabled).length} de ${saves.length} | ${stat(saves.map(cycle => cycle.msClickToConfirmation))} | ${stat(saves.map(cycle => cycle.msCommitToPlaywrightNoticed))} | ${longs.length} de ${saves.length} (más larga ${Math.max(0, ...saves.map(cycle => cycle.longestTaskAfterConfirmationMs))} ms) | ${stat(saves.map(cycle => cycle.longTaskBusyMsAfterConfirmation))} | ${stat(saves.map(cycle => cycle.msCommitToLastLongTaskEnd).filter(value => value !== null))} | ${stat(saves.map(cycle => cycle.msCommitToBytesAdopted).filter(value => value !== null))} | ${stat(saves.map(cycle => cycle.animationFrameLatencyAfterMs))} |`)
    }
  }
}
console.log('\n## Por guardado (G1…G5): pico adicional de la fase de escritura / de la fase posterior (MiB), mediana (máximo; rango)\n')
console.log('| Escenario | Abierto | Versión | G1 | G2 | G3 | G4 | G5 |')
console.log('|---|---|---|---|---|---|---|---|')
for (const line of phases) console.log(line)
console.log('\n## Validez de las ejecuciones\n')
console.log('Adoptado = la app quitó su aviso de salida (`beforeunload`) al terminar, o sea, adoptó los bytes y no queda nada pendiente. «Interfaz utilizable» = sin aviso de error de guardado y botón de guardar habilitado al final de la ventana. Estabilización observable = fin de la última tarea larga del hilo principal desde el clic (ventana fija, no el final del render de React).\n')
console.log('| Escenario | Abierto | Versión | Ejecuciones | Recargas | Cierres del renderer | Cambio de renderer | Errores de consola | Guardados adoptados | Interfaz utilizable | ms clic → `close()` (en la página) | ms `close()` → lo nota Playwright | Tareas largas tras `close()` (guardados) | ms ocupados en tareas largas tras `close()` | ms `close()` → fin de la última tarea larga | ms `close()` → adoptado | Latencia de fotograma tras la ventana (ms) |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const line of validity) console.log(line)
const skipped = scenarios.flatMap(scenario => runsOf(scenario).filter(run => run.skipped).map(run => `${scenario} ${run.requestedMiB} MiB (${run.label}): ${run.reason}`))
if (skipped.length > 0) console.log(`\nOmitidas por el límite de seguridad (no se modificó): ${[...new Set(skipped.map(line => line.replace(/ \((base|fixed)\)/, '')))].join(' · ')}`)
