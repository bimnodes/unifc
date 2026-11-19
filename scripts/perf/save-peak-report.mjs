// P1-04f-1b — D37: turns the JSON files of the sweeps into the tables of the report (medians, with min..max over the repetitions).
//   node scripts/perf/save-peak-report.mjs <folder with profile-*.json and/or browser-*.json>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const cell = list => (list.length === 0 ? '-' : `${Math.round(median(list))} [${Math.round(Math.min(...list))}..${Math.round(Math.max(...list))}]`)
const files = readdirSync(dir).filter(name => name.endsWith('.json') && name !== 'sweep-index.json')

const node = files.filter(name => name.startsWith('profile-')).map(name => JSON.parse(readFileSync(join(dir, name), 'utf8')))
if (node.length > 0) {
  console.log('## Node: pico extra por guardado (MiB sobre el RSS al empezar ese guardado) · mediana [min..max]\n')
  const groups = Map.groupBy(node, run => `${run.requestedMiB}|${run.variant === 'base' ? 'base' : run.chain === 'text-once' ? 'fixed-text-once' : 'fixed'}`)
  const keys = [...groups.keys()].sort((a, b) => Number(a.split('|')[0]) - Number(b.split('|')[0]) || a.localeCompare(b))
  const nSaves = Math.max(...node.map(run => run.saves.length))
  console.log(`| Pedido | Abierto | Variante | ${Array.from({ length: nSaves }, (_, i) => `Guardado ${i + 1}`).join(' | ')} | RSS pico absoluto (MiB) | ms por guardado (1.º / resto) |`)
  console.log(`|---|---|---|${Array(nSaves).fill('---').join('|')}|---|---|`)
  for (const key of keys) {
    const runs = groups.get(key)
    const [size, name] = key.split('|')
    const cols = Array.from({ length: nSaves }, (_, i) => cell(runs.map(run => run.saves[i]?.peakExtraOverStartMiB).filter(value => value !== undefined)))
    const absolute = cell(runs.map(run => Math.max(...run.saves.map(save => save.peakRssMiB))))
    const first = median(runs.map(run => run.saves[0].msTotal))
    const rest = median(runs.flatMap(run => run.saves.slice(1).map(save => save.msTotal)))
    console.log(`| ${size} | ${runs[0].openedMiB} | ${name} | ${cols.join(' | ')} | ${absolute} | ${first} / ${rest} |`)
  }
  console.log('\n## Node: memoria retenida tras GC (MiB sobre la línea base, tras cada guardado: RSS / heap+arrayBuffers) · mediana\n')
  console.log('| Pedido | Variante | tras 1 | tras último |')
  console.log('|---|---|---|---|')
  for (const key of keys) {
    const runs = groups.get(key)
    const [size, name] = key.split('|')
    const sum = save => save.retainedAfterGc.heapExtraMiB + save.retainedAfterGc.arrayBuffersExtraMiB
    const f = pick => `${Math.round(median(runs.map(run => pick(run.saves[0]))))}`
    const l = pick => `${Math.round(median(runs.map(run => pick(run.saves.at(-1)))))}`
    console.log(`| ${size} | ${name} | RSS ${f(save => save.retainedAfterGc.rssExtraMiB)} / vivo ${f(sum)} | RSS ${l(save => save.retainedAfterGc.rssExtraMiB)} / vivo ${l(sum)} |`)
  }
  console.log('\n## Node: reparto por etapa del guardado más caro (mediana de los máximos por etapa, MiB extra sobre el inicio de ese guardado y ms)\n')
  for (const key of keys.filter(item => item.endsWith('|fixed'))) {
    const runs = groups.get(key)
    const worst = runs.map(run => run.saves.reduce((a, b) => (b.peakExtraOverStartMiB > a.peakExtraOverStartMiB ? b : a)))
    console.log(`- ${key.split('|')[0]} MiB: ` + worst[0].stages.map((stage, i) => `${stage.name} ${Math.round(median(worst.map(save => save.stages[i]?.peakExtraOverStartMiB ?? 0)))} MiB / ${Math.round(median(worst.map(save => save.stages[i]?.ms ?? 0)))} ms`).join(' → '))
  }
}

const browser = files.filter(name => name.startsWith('browser-')).map(name => JSON.parse(readFileSync(join(dir, name), 'utf8'))).filter(run => !run.skipped)
if (browser.length > 0) {
  console.log('\n## Chromium: pico extra del proceso renderer por guardado (MiB sobre su working set al empezar ese guardado) · mediana [min..max]\n')
  const groups = Map.groupBy(browser, run => `${run.requestedMiB}|${run.label}`)
  const keys = [...groups.keys()].sort((a, b) => Number(a.split('|')[0]) - Number(b.split('|')[0]) || a.localeCompare(b))
  const nSaves = Math.max(...browser.map(run => run.saves.length))
  console.log(`| Pedido | Abierto | Variante | RSS base (MiB) | ${Array.from({ length: nSaves }, (_, i) => `Guardado ${i + 1}`).join(' | ')} | RSS pico absoluto | ms (1.º / resto) | retenido tras GC al final (RSS extra / heap extra) |`)
  console.log(`|---|---|---|---|${Array(nSaves).fill('---').join('|')}|---|---|---|`)
  for (const key of keys) {
    const runs = groups.get(key)
    const [size, label] = key.split('|')
    const cols = Array.from({ length: nSaves }, (_, i) => cell(runs.map(run => run.saves[i]?.peakExtraOverStartMiB).filter(value => value !== undefined)))
    const first = median(runs.map(run => run.saves[0].msClickToCommit))
    const rest = median(runs.flatMap(run => run.saves.slice(1).map(save => save.msClickToCommit)))
    const last = runs.map(run => run.saves.at(-1).retainedAfterGc)
    console.log(`| ${size} | ${runs[0].openedMiB} | ${label} | ${Math.round(median(runs.map(run => run.baseline.rssMiB)))} | ${cols.join(' | ')} | ${cell(runs.map(run => Math.max(...run.saves.map(save => save.peakRssMiB))))} | ${first} / ${rest} | ${Math.round(median(last.map(item => item.rssExtraOverBaselineMiB)))} / ${Math.round(median(last.map(item => item.jsHeapExtraMiB)))} |`)
  }
}
