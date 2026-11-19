# P1-04f-1b — Diagnóstico de la pérdida de datos en guardados IFC sucesivos

Evidencia del plan `UniFC_P1-04f-1b_Plan_Guardados_Sucesivos_v0.1.md`. Fecha: 2026-11-19. Código medido: `main` @ `ae443bc7bce41de2ed99bd07f2f821b5aa623f78`, sin ningún cambio. **Los scripts de este documento son de diagnóstico: no están en el repositorio ni se ejecutan desde él** (se reproducen aquí para poder repetir las mediciones; el marcador `{REPO}` sustituye la ruta del repositorio en el equipo). Las mediciones usan IFC **sintéticos** (el proyecto de `composeIfcFixture.ts` y el fixture de 5 plantas de `scripts/e2e/fixtures`): no se ha probado con un IFC de otro programa.

## 1. Reproducción con la aplicación real y un IFC abierto desde archivo
Script (se ejecutaría desde `scripts/e2e/`, con `npm run dev`): abre el fixture de 5 plantas con el campo de archivo, cambia las unidades y descarga; cambia solo el catálogo y descarga de nuevo; lee cada archivo.

Salida real:
```
save 1 (units changed): {"unitsPset":true,"lengthUnit":"cm","catalogGroups":0,"setupPset":true,"projectNumber":null}
save 2 (catalog changed, units untouched): {"unitsPset":false,"lengthUnit":null,"catalogGroups":40,"setupPset":true,"projectNumber":null}
```
Lectura: el guardado 2 **no tiene** el conjunto de unidades que escribió el guardado 1, aunque nadie las cambió de nuevo. (El tercer paso del script, cambiar un campo del panel de proyecto, no llegó a completarse: el selector genérico `input[id^="setup-"]` no encontró un campo editable en un archivo abierto; no afecta a la conclusión y no se investigó. El script de abajo conserva ese tercer paso tal como se ejecutó.)

```js
// Scratch reproduction (not part of the repository): open a real IFC file, change a group, save, change ANOTHER group, save again, and read
// what the second file holds. Download mode (no pickers), so each save is a file we can read.
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { makeAll } from './fixtures/make.mjs'
import { eventually, message } from './lib.mjs'

const lang = 'en'
const files = await makeAll(await mkdtemp(join(tmpdir(), 'unifc-repro-')))
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1400, height: 850 }, acceptDownloads: true })
await context.addInitScript(l => localStorage.setItem('unifc.language', l), lang)
await context.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker })
const page = await context.newPage()
await page.goto('http://localhost:5173')
await page.setInputFiles('input[type=file]', files.ifc5)
const button = page.getByRole('button', { name: message(lang, 'downloadIfc') })
await button.waitFor({ timeout: 30000 })
await eventually(async () => (await page.locator('.progress-overlay').count()) === 0, 'loaded', 60000)

async function openSection(key) {
  const title = message(lang, key)
  if ((await page.locator('.ps-edge').count()) > 0) await page.locator('.ps-edge').click()
  await page.locator(`button.ps-icon[aria-label="${title}"]`).click()
  await page.locator('.ps-body:not([hidden])').first().waitFor()
}
async function save(name) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  const path = join(await mkdtemp(join(tmpdir(), 'unifc-repro-save-')), name)
  await download.saveAs(path)
  return readFile(path, 'latin1')
}
const facts = text => ({
  unitsPset: text.includes('Pset_UniFC_ProjectUnits'),
  lengthUnit: /'LengthUnit',\$,IFCLABEL\('([^']*)'/.exec(text)?.[1] ?? null,
  catalogGroups: (text.match(/IFCGROUP\(/g) ?? []).length,
  setupPset: text.includes('Pset_UniFC_ProjectSetup'),
  projectNumber: /'ProjectNumber',[^;]*IFCTEXT\('([^']*)'/.exec(text)?.[1] ?? /'ProjectNumber'[^;]*'([^']*)'/.exec(text)?.[1] ?? null,
})

// Save 1: only the units change
await openSection('settings.title')
await page.getByTestId('settings-units-head').click()
await page.getByTestId('unit-length').selectOption('cm')
const first = await save('first.ifc')
console.log('save 1 (units changed):', JSON.stringify(facts(first)))

// Save 2: only the catalog changes (units are NOT touched again; the screen still shows cm)
await openSection('structure.title')
await page.getByTestId('structure-tab-catalog').click()
await page.getByTestId('structure-catalog-tree-box-470').click()
const unitOnScreen = await page.getByTestId('unit-length').inputValue().catch(() => 'n/a')
const second = await save('second.ifc')
console.log('save 2 (catalog changed, units untouched):', JSON.stringify(facts(second)))

// Save 3: a project field changes (the setup values are written in full every time)
await openSection('setup.panelTitle')
const field = page.locator('input[id^="setup-"]').first()
await field.fill('Reproduction ä')
const third = await save('third.ifc')
console.log('save 3 (a setup field changed):', JSON.stringify(facts(third)))
await browser.close()
```

## 2. Reproducción en el escenario de F02 de f-1
Ya registrada en `evidence/p1-04f-1/README.md` (hallazgo 3): del primer guardado al de sobrescribir, de 122 a 83 líneas `IFCGROUP` y de 5 a 0 de vistas; el de «guardar como» pierde además el conjunto de unidades. Las sumas están en `evidence/p1-04f-1/f02/*/manifest.json`.

## 3. Mediciones sobre `composeIfcBytes` (E1-E7)
Salida real:
```
--- E1 successive saves as saveIfc does them today (source bytes + only the groups changed since the last save)
save1 {units}       {"units":"cm","catalog":7,"views":0,"plans":"2/0.0125 null/0.002","project":"07FJGjQDIuM62N3bjfNdHS"}
save2 {catalog}     {"units":"mm","catalog":2,"views":0,"plans":"2/0.0125 null/0.002","project":"07FJGjQDIuM62N3bjfNdHS"} <- units of save 1 are gone
save1 {plans}       {"units":"mm","catalog":7,"views":0,"plans":"3/0.01 3/0.02","project":"07FJGjQDIuM62N3bjfNdHS"}
save2 {units}       {"units":"cm","catalog":7,"views":0,"plans":"2/0.0125 null/0.002","project":"07FJGjQDIuM62N3bjfNdHS"} <- plan placements of save 1 are gone
save1 {views}, save2 {plans}: views kept in save 2 = 0 (save 1 had 1 )
--- E2 structure edits are applied to the bytes themselves and survive
level in save 2 (no group changed): true
--- E3 the writers read back their own output (needed to rebase on the saved bytes)
{"units":"cm","catalog":2,"views":1,"plans":"3/0.01 3/0.02","project":"07FJGjQDIuM62N3bjfNdHS"}
--- E4 rebase (A): next save over the SAVED bytes, only a field changed -> what changes in the file?
lines new in save 2: 11 | they mention: IFCPROPERTYSINGLEVALUE,IFCPROPERTYSET,IFCRELDEFINESBYPROPERTIES
IFCGROUP GlobalIds unchanged after rebase save: true (7 groups)
IFCPROPERTYSET GlobalIds of units/views unchanged: true
setup property set GlobalId changes on every save (existing behaviour): true
IfcProject GlobalId unchanged: true
--- E5 compose from the origin with the full differences every time (B): GlobalIds of groups already in the file
IFCGROUP GlobalIds unchanged between two B saves: false
units/views property-set GlobalIds unchanged between two B saves: false
same content, B vs A, differ only in GlobalIds? B2 length 7766 A2 length 7788
--- E6 growth: ten saves in each mode, same logical state
entities per save, A (rebase): 102 102 102 102 102 102 102 102 102 102
entities per save, B (origin) : 102 102 102 102 102 102 102 102 102 102
kinds that differ after 10 saves (A vs B): []
--- E7 why do A2 and B2 differ in length?
lines A2/B2: 111 111
only in A2: [
  "#130=IFCPROPERTYSINGLEVALUE('projectName',$,IFCTEXT('Proyecto Reforma Stra\\X2\\00DF\\X0\\e \\X2\\00F1\\X0\\'),$);",
  "#131=IFCPROPERTYSINGLEVALUE('projectNumber',$,IFCTEXT('P-9'),$);",
  "#132=IFCPROPERTYSINGLEVALUE('projectDescription',$,IFCTEXT('Descripci\\X2\\00F3\\X0\\n: \\X2\\00F6\\X0\\ \\X2\\00FC\\X0\\ "
]
only in B2: [
  "#82=IFCPROPERTYSINGLEVALUE('projectName',$,IFCTEXT('Proyecto Reforma Stra\\X2\\00DF\\X0\\e \\X2\\00F1\\X0\\'),$);",
  "#83=IFCPROPERTYSINGLEVALUE('projectNumber',$,IFCTEXT('P-9'),$);",
  "#84=IFCPROPERTYSINGLEVALUE('projectDescription',$,IFCTEXT('Descripci\\X2\\00F3\\X0\\n: \\X2\\00F6\\X0\\ \\X2\\00FC\\X0\\ \\"
]
```

Notas de lectura:
- **E1:** «catalog» es el número de líneas de servicio seleccionadas; en el guardado 2 vale 2 porque ése es el catálogo nuevo (no es una pérdida). Las pérdidas son las marcadas: unidades (`cm` → `mm`), planos (`3/0.01 3/0.02` → los valores del origen) y vistas (`1` → `0`).
- **E4 / E5:** con el origen rebasado (A) los GlobalId de los 7 grupos de catálogo y de los conjuntos de unidades y vistas **no cambian** entre guardados; componiendo siempre desde el origen (B) **cambian todos** en cada guardado. El conjunto del panel de proyecto cambia en cualquier caso (comportamiento previo).
- **E6:** 102 entidades en cada uno de 10 guardados, con A y con B; ninguna clase de entidad difiere.
- **E7:** la diferencia de longitud entre A2 y B2 es solo la numeración de entidades (`#id`) y los GlobalId; el contenido lógico es el mismo. La numeración **crece** con cada guardado en A (deducido: cada escritura toma el máximo `#id` + 1); no se midió el efecto con muchos guardados.
- **No medido:** memoria y tiempo con archivos grandes (puerta G3 del plan).

```ts
import { composeIfcBytes } from '{REPO}/src/projectSetup/composeIfc.ts'
import { frozenProject, FULL_VALUES } from '{REPO}/src/projectSetup/composeIfcFixture.ts'
import { withSeededRandom } from '{REPO}/src/projectSetup/ifcIdentityFixture.ts'
import { decodeBytes } from '{REPO}/src/projectSetup/ifcSetup.ts'
import { readPlanRefs, readProjectId } from '{REPO}/src/projectSetup/ifcPlans.ts'
import { readUnits } from '{REPO}/src/projectSetup/ifcUnits.ts'
import { readViews } from '{REPO}/src/projectSetup/ifcViews.ts'
import { readCatalogSelection } from '{REPO}/src/projectSetup/ifcCatalog.ts'
import { addStoreyText } from '{REPO}/src/projectSetup/ifcStructureWrite.ts'
import { encodeText } from '{REPO}/src/projectSetup/ifcSetup.ts'
import { newGuid } from '{REPO}/src/ifcGuid.ts'

const base = frozenProject()
const refs = readPlanRefs(base)
const plans = Object.fromEntries(refs.map((r, i) => [r.id, { page: 3, scale: 0.01 * (i + 1), offset: { x: 5 * (i + 1), y: -2 } }]))
const units = { length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' } as const
const catalog = ['410.0.1', '430.4.3']
const views = { defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: {} }
const compose = (seed: number, input: Parameters<typeof composeIfcBytes>[0] extends infer T ? Omit<Extract<T, object>, 'newGuid'> : never) => withSeededRandom(seed, () => composeIfcBytes({ ...input, newGuid }).data)
const facts = (b: Uint8Array) => ({ units: readUnits(b).length, catalog: readCatalogSelection(b).length, views: Object.keys(readViews(b).defaults).length, plans: readPlanRefs(b).map(p => `${p.page}/${p.scale}`).join(' '), project: readProjectId(b) })

console.log('--- E1 successive saves as saveIfc does them today (source bytes + only the groups changed since the last save)')
const s1 = compose(1, { ifcBytes: base, values: FULL_VALUES, units })
const s2 = compose(2, { ifcBytes: base, values: FULL_VALUES, catalog })
console.log('save1 {units}      ', JSON.stringify(facts(s1)))
console.log('save2 {catalog}    ', JSON.stringify(facts(s2)), '<- units of save 1 are gone')
const p1 = compose(3, { ifcBytes: base, values: FULL_VALUES, plans })
const p2 = compose(4, { ifcBytes: base, values: FULL_VALUES, units })
console.log('save1 {plans}      ', JSON.stringify(facts(p1)))
console.log('save2 {units}      ', JSON.stringify(facts(p2)), '<- plan placements of save 1 are gone')
const v1 = compose(5, { ifcBytes: base, values: FULL_VALUES, views })
const v2 = compose(6, { ifcBytes: base, values: FULL_VALUES, plans })
console.log('save1 {views}, save2 {plans}: views kept in save 2 =', Object.keys(readViews(v2).defaults).length, '(save 1 had', Object.keys(readViews(v1).defaults).length, ')')

console.log('--- E2 structure edits are applied to the bytes themselves and survive')
const withLevel = encodeText(addStoreyText(decodeBytes(base), 'Dachterrasse', 12.5) as string)
const st2 = compose(7, { ifcBytes: withLevel, values: FULL_VALUES })
console.log('level in save 2 (no group changed):', decodeBytes(st2).includes('Dachterrasse'))

console.log('--- E3 the writers read back their own output (needed to rebase on the saved bytes)')
const all = compose(8, { ifcBytes: base, values: FULL_VALUES, catalog, plans, units, views })
console.log(JSON.stringify(facts(all)))

console.log('--- E4 rebase (A): next save over the SAVED bytes, only a field changed -> what changes in the file?')
const a2 = compose(9, { ifcBytes: all, values: { ...FULL_VALUES, projectNumber: 'P-9' } })
const linesA = new Set(decodeBytes(all).split('\n')), linesB = decodeBytes(a2).split('\n')
const changed = linesB.filter(l => !linesA.has(l))
console.log('lines new in save 2:', changed.length, '| they mention:', [...new Set(changed.map(l => /=(IFC[A-Z]+)\(/.exec(l)?.[1]))].join(','))
const guidsOf = (b: Uint8Array, kind: string) => decodeBytes(b).split('\n').filter(l => l.includes(`=${kind}(`)).map(l => /\('([^']{22})'/.exec(l)?.[1]).sort()
const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b)
console.log('IFCGROUP GlobalIds unchanged after rebase save:', same(guidsOf(all, 'IFCGROUP'), guidsOf(a2, 'IFCGROUP')), `(${guidsOf(all, 'IFCGROUP').length} groups)`)
console.log('IFCPROPERTYSET GlobalIds of units/views unchanged:', same(decodeBytes(all).split('\n').filter(l => /Pset_UniFC_(ProjectUnits|Views)/.test(l)).map(l => /\('([^']{22})'/.exec(l)?.[1]) as string[], decodeBytes(a2).split('\n').filter(l => /Pset_UniFC_(ProjectUnits|Views)/.test(l)).map(l => /\('([^']{22})'/.exec(l)?.[1]) as string[]))
console.log('setup property set GlobalId changes on every save (existing behaviour):', !same(decodeBytes(all).split('\n').filter(l => l.includes('Pset_UniFC_ProjectSetup')).map(l => /\('([^']{22})'/.exec(l)?.[1]) as string[], decodeBytes(a2).split('\n').filter(l => l.includes('Pset_UniFC_ProjectSetup')).map(l => /\('([^']{22})'/.exec(l)?.[1]) as string[]))
console.log('IfcProject GlobalId unchanged:', readProjectId(all) === readProjectId(a2))

console.log('--- E5 compose from the origin with the full differences every time (B): GlobalIds of groups already in the file')
const b1 = compose(10, { ifcBytes: base, values: FULL_VALUES, catalog, units, views, plans })
const b2 = compose(11, { ifcBytes: base, values: { ...FULL_VALUES, projectNumber: 'P-9' }, catalog, units, views, plans })
console.log('IFCGROUP GlobalIds unchanged between two B saves:', same(guidsOf(b1, 'IFCGROUP'), guidsOf(b2, 'IFCGROUP')))
const psetIds = (b: Uint8Array) => decodeBytes(b).split('\n').filter(l => /Pset_UniFC_(ProjectUnits|Views)/.test(l)).map(l => /\('([^']{22})'/.exec(l)?.[1]) as string[]
console.log('units/views property-set GlobalIds unchanged between two B saves:', same(psetIds(b1), psetIds(b2)))
console.log('same content, B vs A, differ only in GlobalIds? B2 length', b2.length, 'A2 length', a2.length)

console.log('--- E6 growth: ten saves in each mode, same logical state')
const count = (b: Uint8Array) => decodeBytes(b).split('\n').filter(l => /^#\d+=/.test(l)).length
let a = base, bSize: number[] = [], aSize: number[] = []
for (let i = 0; i < 10; i++) {
  a = compose(100 + i, { ifcBytes: a, values: FULL_VALUES, ...(i === 0 ? { catalog, units, views, plans } : {}) })
  aSize.push(count(a))
  bSize.push(count(compose(200 + i, { ifcBytes: base, values: FULL_VALUES, catalog, units, views, plans })))
}
console.log('entities per save, A (rebase):', aSize.join(' '))
console.log('entities per save, B (origin) :', bSize.join(' '))
const kinds = (b: Uint8Array) => { const m: Record<string, number> = {}; for (const l of decodeBytes(b).split('\n')) { const k = /^#\d+=(IFC[A-Z0-9]+)\(/.exec(l)?.[1]; if (k) m[k] = (m[k] ?? 0) + 1 } return m }
const ka = kinds(a), kb = kinds(compose(300, { ifcBytes: base, values: FULL_VALUES, catalog, units, views, plans }))
console.log('kinds that differ after 10 saves (A vs B):', JSON.stringify(Object.keys({ ...ka, ...kb }).filter(k => ka[k] !== kb[k]).map(k => [k, ka[k], kb[k]])))

console.log('--- E7 why do A2 and B2 differ in length?')
const strip = (b: Uint8Array) => decodeBytes(b).split('\n').map(l => l.replace(/'[0-9A-Za-z_$]{22}'/g, "'G'")).filter(l => l.trim())
const sa = strip(a2), sb = strip(b2)
console.log('lines A2/B2:', sa.length, sb.length)
const setA = new Set(sa), setB = new Set(sb)
console.log('only in A2:', sa.filter(l => !setB.has(l)).slice(0, 3).map(l => l.slice(0, 110)))
console.log('only in B2:', sb.filter(l => !setA.has(l)).slice(0, 3).map(l => l.slice(0, 110)))
```
