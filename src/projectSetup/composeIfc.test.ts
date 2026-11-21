import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { composeDeterministic, deterministicGuid, fixtureCases, legacyCompose } from './composeIfcFixture.ts'
import { withSeededRandom } from './ifcIdentityFixture.ts'
import { newGuid } from '../ifcGuid.ts'
import { composeIfcBytes } from './composeIfc.ts'
import { readCatalogSelection } from './ifcCatalog.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { encodeText } from './ifcSetup.ts'

// P1-04f-1 · F01 — pruebas de CARACTERIZACIÓN de la composición de bytes del guardado IFC (escritas ANTES del refactor).
// Los hashes dorados se calcularon con la cadena original de saveIfc() sobre el código base (3f2d1a5), con el generador de GlobalId inyectado y
// crypto.getRandomValues fijados (ver composeIfcFixture.ts: writeCatalog usa el generador global). Si alguno cambia, el guardado IFC cambió:
// no es una actualización de «snapshot», es una regresión.

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

// nombre del caso → [SHA-256 de los bytes, longitud]
const GOLDEN: Record<string, [string, number]> = {
  'empty-none': ['bc417cd3fd0c963b042a294513214551f2ac73049677a64acd620b69b948dd03', 6482],
  'empty-catalog': ['30e721c970da114c10ec130b9ef1d9bee6d746a72a38408cf591b0cc308f8db7', 5249],
  'empty-plans': ['9a43d7a9ffc656673a1104d4bf3dd461496df1dfeeb69daece33793ff209a54d', 6482],
  'empty-catalog+plans': ['cda515f445de0dd3795ef3ef5abb56a6217cd5dfd37be2a71d3d142ffb2d3ef9', 5249],
  'empty-units': ['e3bd7f097e7d5400287344353eb924e4d2cc4baad0a836899339ef374506311f', 7394],
  'empty-catalog+units': ['e7b1771e7fa7a284877e6ce8ea2d866ee50d01b048e358d0afbd0d9e095a2877', 6161],
  'empty-plans+units': ['4fe176203037173e9c39aa35daba36c63dba04c1719fe54513afd7bb9b282180', 7394],
  'empty-catalog+plans+units': ['10e57b9debdc21a2fec4f72f205cff4f977df9b4c3501857865ad51783c6413c', 6161],
  'empty-views': ['48e13e2d0717ecfae0313c7c0eb1245f24232761e3de38310e402b78368a33aa', 7783],
  'empty-catalog+views': ['26ef843332e9de0f917608ca5bb8402237b9f1dc6d365cef51381babfdbc8054', 6550],
  'empty-plans+views': ['b5e214343e0a2d7456c6f50ef6ced1613ef63ce5a354954162bc4647e2a785fd', 7783],
  'empty-catalog+plans+views': ['1e8c9f44d62f02e130b8d8c7d6e471f2280d24e7aac0590e26478a5ac6d1dee6', 6550],
  'empty-units+views': ['86b76ea155a707ff0a839db25e974daa0f8598d3d2765623349f3c12e9eed92a', 8726],
  'empty-catalog+units+views': ['a4f9d8c22c168a292b085ee520a1593aa4301616a8c3d6fb4a0e38d8e38c4e60', 7469],
  'empty-plans+units+views': ['caf3ab7a314baf63ecac245bdab661b6d70e2c956df9fd3e78c38f091f91a847', 8726],
  'empty-catalog+plans+units+views': ['2ed344961f258e4ece12e71f3aaf2d387c8c03b9681eedc962b917f5b30e5fbf', 7469],
  'full-none': ['5355d4635034f22930d15c11b68dc87eb67360cde65b8b61bd15856fd04816a6', 7795],
  'full-catalog': ['b186d5ed1e2ad60a92734b57889db08c3fefe0db24517e576d98b0a1d0f65261', 6573],
  'full-plans': ['4e7895e672fe61599830cf85b8398ce2d722e95f1bca51ca4dea67ba49ab8bc3', 7795],
  'full-catalog+plans': ['a7b5e2fd27aad1d50742bc7b67fd2e16673775e2e85c02de8e5257c1ef395ef1', 6573],
  'full-units': ['c69ad2e70cc692577eab7afa390e2e3cbec3463ad6fbe60b8432c7806c4c3cc1', 8724],
  'full-catalog+units': ['6f8cda5879288c3fa5b7cd5cb94e826dadeb5498cd12f5a11b5e1aca4a340008', 7516],
  'full-plans+units': ['a1b7eb537d269440c646c36446a5fba0ddb5f1fda012a8328ce40b79cb3444e0', 8724],
  'full-catalog+plans+units': ['39abb0d01943207e4f821c86e7922899420ea1f1305272365f03791596de1f75', 7516],
  'full-views': ['eed1c83d26214ac3ea341d6d44f6bbbd5a6ba79b456c61fed8993e4c841d8f0e', 9119],
  'full-catalog+views': ['9b2cb22f8164379acfeef0f40396d2bdbd48d3ff32be45e34f350484865a8ec4', 7911],
  'full-plans+views': ['10c96df4b55e4208ba66b87de3f7718c04f35121a021ce21a2a48e0e4daaa75a', 9119],
  'full-catalog+plans+views': ['ec00e9407c802841f87bf682a47997c4e83a353fba5059c468d14ad10493257e', 7911],
  'full-units+views': ['b89d34cbbb64addf2b542afab3c6a15d2407149226817015a24999f48e56640f', 10062],
  'full-catalog+units+views': ['e17f632d22653f336e5fbcc2e556f31f919708215d5c62cda85826bb4dbe8cb4', 8854],
  'full-plans+units+views': ['3bd8409596e3d3e408050269e9d356161f5a416d130a41a8ed23910dbdbc31fd', 10062],
  'full-catalog+plans+units+views': ['b9b08ed1cf7daecb1c117eedebcb5e35f49321f756ca34f189a285eb0d31bef5', 8854],
  'full-catalog-emptied': ['ef01cf25bed69f646d8bea95136c45af7f3c2925c79cbf80813a85eb40886049', 5052],
}

// P1-05b — los casos CON catálogo cambiado dan bytes distintos a propósito: el catálogo ya no se borra y se recrea con GlobalId nuevos, se reescribe conservando los existentes
// (y con el catalogNodeId en la Description). Estos hashes se fijaron tras revisar el resultado (la selección se lee de vuelta, la cadena es idempotente y un catálogo vaciado da
// EXACTAMENTE los mismos bytes que antes). Los casos SIN catálogo siguen siendo los de GOLDEN: no cambian ni un byte.
const GOLDEN_P105B: Record<string, [string, number]> = {
  'empty-catalog': ['5069578802da50dda361d778cb5ed50f6105997f003e541cb40fd77ee01b909e', 5285],
  'empty-catalog+plans': ['81202224745d450eab735e4707447c717402ceaaa6362eae6cef4dfeaae112bf', 5285],
  'empty-catalog+units': ['711f15900dd45e9cd0d8ed3ad450a8d0971317247cf59a1deeb0232ba25609fb', 6197],
  'empty-catalog+plans+units': ['a7c403341a7c4d730d7042e65e9bf75202bf3a634607453c8c869b45e3d11c6a', 6197],
  'empty-catalog+views': ['afead1e2a3557eb1bd51103a79e977e2ff8ed1eb3d228a40f4cbdc97acb8e136', 6586],
  'empty-catalog+plans+views': ['46c1db08115fecd8ccb9d3576a2fc938cc0bff0b72b72f65419392a1159c2109', 6586],
  'empty-catalog+units+views': ['f6fdee7c52078649389d1134e248b09bcb188b3b5c0a8b737dd49932906ab601', 7525],
  'empty-catalog+plans+units+views': ['3c0a0e68d05a43d970b8cc605978324d181d63536c4ee33a0c091af86b439c4b', 7525],
  'full-catalog': ['184c4cc65d527b6637017462d0a348f2821528bd144f2186549b572eeca33193', 6598],
  'full-catalog+plans': ['cdedad91941987470b829ccfc669a63591e6fc27565ca453baf3f9ce0708feae', 6598],
  'full-catalog+units': ['709d7b1caf5195280be76f871ccd1ead32d9eca417bbfd61cbf43e796e2b38cf', 7527],
  'full-catalog+plans+units': ['b19079eaf07ea647b5cf1df8543877e7a24f8a9824960692b0f8c79c72e47bd1', 7527],
  'full-catalog+views': ['9604131a736c516e4ceb820e19de9991fb8d32a65136f343b070edc44907c503', 7922],
  'full-catalog+plans+views': ['c7b44c4cfd4ad2bec8fcdc40e8ba8f98d9babac1f9a71498513f7b2732d9c60b', 7922],
  'full-catalog+units+views': ['cb86beb33b558ba4f33f26f336940586fe4cfca30d7d7ccd3bba3897d453827e', 8865],
  'full-catalog+plans+units+views': ['31b5445f9ae31c9464bb601583712bc2d9e66406a273718a0d42a3e7f6242d85', 8865],
  'full-catalog-emptied': ['ef01cf25bed69f646d8bea95136c45af7f3c2925c79cbf80813a85eb40886049', 5052],
}

const hasCatalog = (item: { input: { catalog?: string[] } }) => item.input.catalog !== undefined
const expectedGolden = (item: { name: string; input: { catalog?: string[] } }) => (hasCatalog(item) ? GOLDEN_P105B[item.name] : GOLDEN[item.name])

test('F01 · la cadena original reproduce los bytes dorados en las 33 combinaciones (referencia congelada)', () => {
  const cases = fixtureCases()
  assert.deepEqual(cases.map(item => item.name).sort(), Object.keys(GOLDEN).sort())
  for (const item of cases) {
    const result = composeDeterministic(legacyCompose, item.input)
    assert.equal(sha(result.data), GOLDEN[item.name][0], item.name)
    assert.equal(result.data.length, GOLDEN[item.name][1], item.name)
    assert.equal(result.native, true, item.name)
  }
})

test('F01 · las combinaciones no son triviales: cada parte que cambia modifica los bytes y los juegos de valores difieren', () => {
  const hashes = Object.values(GOLDEN).map(([hash]) => hash)
  assert.equal(new Set(hashes).size, hashes.length, 'dos casos distintos dieron los mismos bytes')
  const base = GOLDEN['full-none'][0]
  for (const part of ['catalog', 'plans', 'units', 'views']) assert.notEqual(GOLDEN[`full-${part}`][0], base, part)
})

test('F01 · con el generador de GlobalId real y semilla la cadena es reproducible; sin semilla cada guardado difiere (no determinismo, D21)', () => {
  const item = fixtureCases().find(c => c.name === 'full-catalog+units')!
  const once = () => legacyCompose({ ...item.input, newGuid })
  const a = withSeededRandom(42, () => sha(once().data))
  const b = withSeededRandom(42, () => sha(once().data))
  assert.equal(a, b)
  assert.notEqual(sha(once().data), sha(once().data), 'dos composiciones con GlobalId aleatorios coincidieron')
})

test('F01 · un IFC sin IfcProject lanza el mismo error y no devuelve nada', () => {
  const bytes = encodeText("ISO-10303-21;\nDATA;\n#1=IFCWALL('x',$,$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n")
  assert.throws(() => legacyCompose({ ifcBytes: bytes, values: { projectName: 'X' }, newGuid: deterministicGuid() }), { message: 'No IfcProject found in the IFC file' })
})

// ---- F01 · la función compartida frente a la referencia congelada y a los hashes dorados ---------------------------------------------------------------

test('F01 · composeIfcBytes reproduce los hashes dorados en las 33 combinaciones: los 16 casos sin catálogo, los de la cadena original; los 17 con catálogo, los de P1-05b', () => {
  assert.equal(fixtureCases().filter(hasCatalog).length, 17)
  for (const item of fixtureCases()) {
    const result = composeDeterministic(composeIfcBytes, item.input)
    const [hash, length] = expectedGolden(item)
    assert.equal(sha(result.data), hash, item.name)
    assert.equal(result.data.length, length, item.name)
    assert.equal(result.native, true, item.name)
  }
})

test('F01 · composeIfcBytes y la cadena original dan EXACTAMENTE los mismos bytes (byte a byte, no solo por hash) en todo guardado que no cambia el catálogo', () => {
  assert.equal(fixtureCases().filter(item => !hasCatalog(item)).length, 16)
  for (const item of fixtureCases().filter(item => !hasCatalog(item))) {
    const legacy = composeDeterministic(legacyCompose, item.input)
    const shared = composeDeterministic(composeIfcBytes, item.input)
    assert.equal(shared.data.length, legacy.data.length, item.name)
    assert.equal(Buffer.compare(Buffer.from(shared.data), Buffer.from(legacy.data)), 0, item.name)
    assert.equal(shared.native, legacy.native, item.name)
  }
})

test('F01 · cada grupo cambiado llega al archivo y los no cambiados no se escriben', () => {
  const text = (name: string) => Buffer.from(composeDeterministic(composeIfcBytes, fixtureCases().find(c => c.name === name)!.input).data).toString('latin1')
  const all = text('full-catalog+plans+units+views')
  assert.ok(all.includes('Pset_UniFC_ProjectUnits'))
  assert.ok(all.includes('Default.400'))
  const none = text('full-none')
  assert.equal(none.includes('Pset_UniFC_ProjectUnits'), false, 'las unidades no cambiaron: no se escriben')
  assert.equal(none.includes('Default.400'), false, 'las vistas no cambiaron: no se escriben')
})

test('F01 · un grupo vacío es un cambio (catálogo vaciado) y la ausencia del grupo es «sin cambio»', () => {
  const emptied = composeDeterministic(composeIfcBytes, fixtureCases().find(c => c.name === 'full-catalog-emptied')!.input).data
  const none = composeDeterministic(composeIfcBytes, fixtureCases().find(c => c.name === 'full-none')!.input).data
  assert.notEqual(sha(emptied), sha(none))
  assert.equal(sha(emptied), GOLDEN_P105B['full-catalog-emptied'][0])
  // Vaciar el catálogo da EXACTAMENTE los mismos bytes que con el writer anterior (no hay nada que conservar ni que recrear)
  assert.equal(GOLDEN_P105B['full-catalog-emptied'][0], GOLDEN['full-catalog-emptied'][0])
})

test('F01 · es pura: no modifica la entrada y mismos datos de entrada dan los mismos bytes', () => {
  const item = fixtureCases().find(c => c.name === 'full-catalog+plans+units+views')!
  const before = sha(item.input.ifcBytes)
  const first = sha(composeDeterministic(composeIfcBytes, item.input).data)
  const second = sha(composeDeterministic(composeIfcBytes, item.input).data)
  assert.equal(first, second)
  assert.equal(sha(item.input.ifcBytes), before, 'composeIfcBytes modificó los bytes de entrada')
})

test('F01 · con el generador real: con semilla es el MISMO resultado que la cadena original; sin semilla difiere (D21 sigue igual)', () => {
  const item = fixtureCases().find(c => c.name === 'full-units')!
  const seeded = (compose: typeof composeIfcBytes) => withSeededRandom(42, () => sha(compose({ ...item.input, newGuid }).data))
  assert.equal(seeded(composeIfcBytes), seeded(legacyCompose))
  assert.notEqual(sha(composeIfcBytes({ ...item.input, newGuid }).data), sha(composeIfcBytes({ ...item.input, newGuid }).data))
})

test('F01 · los errores son los de los escritores: un IFC sin IfcProject lanza el mismo error y no devuelve nada', () => {
  const bytes = encodeText("ISO-10303-21;\nDATA;\n#1=IFCWALL('x',$,$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n")
  const input = { ifcBytes: bytes, values: { projectName: 'X' }, newGuid: deterministicGuid() }
  assert.throws(() => composeIfcBytes(input), { message: 'No IfcProject found in the IFC file' })
  assert.throws(() => composeIfcBytes({ ...input, catalog: ['410.0.1'], units: { length: 'm', area: 'm2', volume: 'm3', angle: 'deg' } }), { message: 'No IfcProject found in the IFC file' })
})

// ---- F14 · el guardado de producción compone SOLO con la función compartida ----------------------------------------------------------------------------

test('F14 · IFCViewer.tsx llama a composeIfcBytes y ya no importa ni llama a los escritores (no hay una segunda copia de la cadena)', () => {
  const source = readFileSync(new URL('../IFCViewer.tsx', import.meta.url), 'utf8')
  assert.match(source, /import \{ composeIfcBytes \} from '\.\/projectSetup\/composeIfc'/)
  // P1-04f-3: exactly TWO callers, both the same function: «Save IFC» (`saveIfc`) and the version source the folder's «Save version» reads (`compose`, which changes no state of the editor)
  assert.equal((source.match(/composeIfcBytes\(/g) ?? []).length, 2)
  const versionSource = source.slice(source.indexOf('const versionSource = useMemo'), source.indexOf('async function saveIfc'))
  assert.match(versionSource, /composeIfcBytes\(/)
  assert.equal(/set[A-Z]\w*\(/.test(versionSource.slice(versionSource.indexOf('compose: () =>'))), false, 'composing a version sets no state of the editor (nothing adopted, nothing marked saved)')
  for (const writer of ['writeProject', 'writeCatalog', 'writePlanPlacements', 'writeUnits', 'writeViews']) assert.equal(source.includes(writer), false, writer)
  // The guard for huge files stays in the caller, before anything is composed
  assert.match(source, /if \(hugeFile\) \{\s+setDownloadFailed\(true\)\s+return\s+\}/)
})

test('F14 · el orden de la cadena en composeIfc.ts es el original (project → catalog → plans → units → views) y no lee el reloj ni el azar por su cuenta', () => {
  const source = readFileSync(new URL('./composeIfc.ts', import.meta.url), 'utf8')
  const order = ['writeProject(ifcBytes', 'writeCatalog(written.data', 'writePlanPlacements(withCatalog', 'writeUnits(withPlans', 'writeViews(withUnits'].map(needle => source.indexOf(needle))
  assert.ok(order.every(position => position > 0))
  assert.deepEqual([...order].sort((a, b) => a - b), order)
  assert.equal(/Date|Math\.random|crypto|performance/.test(source.replace(/\/\/.*$/gm, '')), false)
})

// ---- P1-05b · lo que garantiza el catálogo nuevo dentro de la composición -------------------------------------------------------------------------------

test('P1-05b · con catálogo cambiado, el archivo lee de vuelta la selección pedida y componer dos veces sobre el resultado no cambia ni un byte', () => {
  for (const item of fixtureCases().filter(hasCatalog)) {
    const first = composeDeterministic(composeIfcBytes, item.input).data
    assert.deepEqual(readCatalogSelection(first).sort(), [...(item.input.catalog ?? [])].sort(), item.name)
    // El catálogo ya está como se pide: escribirlo otra vez es un no-op
    assert.equal(Buffer.compare(Buffer.from(writeCatalog(first, item.input.catalog ?? [], deterministicGuid())), Buffer.from(first)), 0, item.name)
  }
})

test('P1-05b · composeIfcBytes pasa su generador de GlobalId inyectado al writer del catálogo (ya no usa el global)', () => {
  // Un proyecto sin catálogo al que se le pide una línea: 4 grupos (400, 410, 410.0 y la línea) y 3 relaciones = 7 GlobalId nuevos
  const ifcBytes = encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog: [] }))
  const calls = (catalog?: string[]) => {
    let count = 0
    const guid = deterministicGuid()
    composeIfcBytes({ ifcBytes, values: {}, ...(catalog ? { catalog } : {}), newGuid: () => (count++, guid()) })
    return count
  }
  assert.equal(calls(['410.0.1']) - calls(), 7)
})
