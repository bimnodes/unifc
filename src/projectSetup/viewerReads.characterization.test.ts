import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { corpus, legacyFreshSrcInputs, legacyViewerReads, sha } from './viewerReadsLegacyFixture.ts'
import { condenseForReading } from './ifcSetup.ts'
import { legacyProject } from './ifcIdentityFixture.ts'

// P1-04f-1b · E4 — CARACTERIZACIÓN, escrita ANTES de tocar la integración del visor, de lo que el visor lee de los bytes del IFC en ecaf587: los valores derivados de cada
// archivo del corpus (hashes dorados generados con el código anterior) y el número de decodificaciones reales que hace. Si un hash dorado cambia, la lectura cambió: no es una
// actualización de «snapshot», es una regresión. Regenerar solo para AÑADIR casos: E4_WRITE_GOLDEN=1 node --test src/projectSetup/viewerReads.characterization.test.ts

const GOLDEN_URL = new URL('./viewerReadsGolden.json', import.meta.url)
const WRITE = process.env.E4_WRITE_GOLDEN === '1'

// Cuenta las decodificaciones REALES de más de 1 KiB (el decodificador de lectura es `TextDecoder('windows-1252')`; las de 1 byte son el remapeo de 0x80-0x9F)
export function countDecodes<T>(run: () => T): { result: T; decodes: number } {
  const original = TextDecoder.prototype.decode
  let decodes = 0
  TextDecoder.prototype.decode = function (this: TextDecoder, input?: AllowSharedBufferSource, options?: TextDecodeOptions) {
    if (input && (input as ArrayBufferView).byteLength > 1024) decodes++
    return original.call(this, input, options)
  }
  try {
    return { result: run(), decodes }
  } finally {
    TextDecoder.prototype.decode = original
  }
}

async function goldenValues(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const files = corpus()
  const linked = legacyProject()
  for (const file of files) {
    out[`reads/${file.name}`] = sha(legacyViewerReads(file.bytes, false))
    out[`fresh/${file.name}`] = sha(legacyFreshSrcInputs(file.bytes))
  }
  // hugeFile: no project id and no plan references, the rest is read
  for (const file of files.filter(item => ['rich', 'legacy-project', 'rich-crlf', 'corrupt-3', 'truncated-0.4'].includes(item.name))) out[`huge/${file.name}`] = sha(legacyViewerReads(file.bytes, true))
  // a linked model: its structure is read from its own bytes, the rest from the main file
  for (const file of files.filter(item => ['rich', 'rich-ifc2x3', 'empty', 'corrupt-7'].includes(item.name))) out[`linked/${file.name}`] = sha(legacyViewerReads(file.bytes, false, linked))
  // what the big-file path hands over: the condensed bytes, read with hugeFile set
  const rich = files.find(item => item.name === 'rich')!
  const condensed = await condenseForReading(new Blob([rich.bytes as BlobPart]))
  out['condensed/rich'] = sha(legacyViewerReads(condensed, true))
  out['condensed/rich-not-huge'] = sha(legacyViewerReads(condensed, false))
  return out
}

test('E4 · el corpus es amplio y cubre formatos, cadenas especiales, errores y truncados', () => {
  const names = corpus().map(file => file.name)
  assert.ok(names.length > 170, `solo ${names.length} archivos`)
  for (const part of ['f01/full-catalog+plans+units+views', 'rich-ifc2x3', 'rich-crlf', 'rich-oneLine', 'views-garbled', 'units-garbled', 'views-semicolon-in-level', 'empty', 'truncated-0.4', 'corrupt-0', 'high-bytes']) {
    assert.ok(names.includes(part), part)
  }
})

test('E4 · caracterización: los valores que lee el visor coinciden con los hashes dorados de ecaf587', async () => {
  const actual = await goldenValues()
  if (WRITE) {
    writeFileSync(GOLDEN_URL, `${JSON.stringify(actual, null, 1)}\n`)
    return
  }
  const golden = JSON.parse(readFileSync(GOLDEN_URL, 'utf8')) as Record<string, string>
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(golden).sort())
  for (const key of Object.keys(golden)) assert.equal(actual[key], golden[key], key)
})

test('E4 · el código anterior decodifica el archivo 8 veces por cambio de bytes (y 3 en freshSrc)', () => {
  const rich = corpus().find(file => file.name === 'rich')!
  // projectId, planRefs, views, structure, structureLevels (unit + structure: 2), catalog, units
  assert.equal(countDecodes(() => legacyViewerReads(rich.bytes, false)).decodes, 8)
  assert.equal(countDecodes(() => legacyViewerReads(rich.bytes, true)).decodes, 6)
  assert.equal(countDecodes(() => legacyFreshSrcInputs(rich.bytes)).decodes, 3)
})

test('E4 · un valor ilegible conserva su propio respaldo: unidades y vistas se quedan en su valor por omisión, el resto da su error (caracterización)', () => {
  // Bytes that cannot be decoded at all (null: reading its length fails): readUnits and readViews have a fallback of their own, the others throw
  const broken = null as unknown as Uint8Array
  const reads = legacyViewerReads(broken, false)
  assert.ok('value' in (reads.fileUnits as object), 'units fall back')
  assert.ok('value' in (reads.fileViews as object), 'views fall back')
  for (const key of ['projectId', 'planRefs', 'levels', 'structureLevels', 'fileCatalog'] as const) assert.ok('error' in (reads[key] as object), `${key} throws`)
})
