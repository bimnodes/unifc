import { LibreDwg, Dwg_File_Type, createModule } from '@mlightcad/libredwg-web'
import { readFileSync, writeFileSync } from 'node:fs'
const inst = await createModule({ locateFile: n => n.endsWith('.wasm') ? new URL('../../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', import.meta.url).pathname.slice(1) : n })
const lib = LibreDwg.createByWasmInstance(inst)
const data = lib.dwg_read_data(new Uint8Array(readFileSync(process.argv[2])), Dwg_File_Type.DWG)
const db = lib.convert(data)
const by = {}
for (const e of db.entities) { const k = e.layer + ' | ' + e.type; by[k] = (by[k] || 0) + 1 }
console.log('INSUNITS', db.header?.INSUNITS, 'entities', db.entities.length)
console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, v]) => v + '  ' + k).join('\n'))
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(db.entities))
