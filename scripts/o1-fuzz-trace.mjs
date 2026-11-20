// P1-04f-1b · O1 — Trazabilidad del fuzz: ejecuta, una tras otra, las tandas de archivos corrompidos (src/projectSetup/o1Writers.test.ts, prueba «azar») y escribe un JSON
// con la semilla, la cantidad, el comando, el código de salida, la duración y el hash de todos los resultados de cada tanda.
//   node scripts/o1-fuzz-trace.mjs --out <archivo.json> [--batches 1:8000,2:8000,...]
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const out = option('--out', 'o1-fuzz-trace.json')
const batches = option('--batches', '1:8000,2:8000,3:8000,4:8000,5:8000,11:15000,12:15000,13:15000,14:15000,15:15000,16:15000').split(',').map(item => item.split(':').map(Number))
const command = ['--test', '--test-name-pattern=azar', 'src/projectSetup/o1Writers.test.ts']
const runs = []
for (const [seed, n] of batches) {
  const t0 = Date.now()
  const result = spawnSync(process.execPath, command, { env: { ...process.env, O1_FUZZ_N: String(n), O1_FUZZ_SEED: String(seed) }, encoding: 'utf8', maxBuffer: 1 << 26 })
  const line = /O1_FUZZ_RESULT (\{.*\})/.exec(result.stdout)
  runs.push({ seed, n, command: `O1_FUZZ_N=${n} O1_FUZZ_SEED=${seed} node ${command.join(' ')}`, exitCode: result.status, seconds: Math.round((Date.now() - t0) / 1000), ...(line ? JSON.parse(line[1]) : { error: 'no result line' }) })
  console.log(JSON.stringify(runs.at(-1)))
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, `${JSON.stringify({ node: process.version, generatedAt: new Date().toISOString(), totalFiles: runs.reduce((sum, run) => sum + run.n, 0), allPassed: runs.every(run => run.exitCode === 0), runs }, null, 2)}\n`)
