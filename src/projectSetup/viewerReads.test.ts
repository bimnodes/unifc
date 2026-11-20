import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import v8 from 'node:v8'
import vm from 'node:vm'
import { condenseForReading, decodeForReading } from './ifcSetup.ts'
import { legacyProject } from './ifcIdentityFixture.ts'
import { DEFAULT_UNITS } from './units.ts'
import { EMPTY_VIEW_CONFIG } from './viewSettings.ts'
import { TEXT_READERS, readFreshSrcInputs, readStructureSummary, readViewerReads, type TextReaders, type ViewerReads } from './viewerReads.ts'
import { corpus, countDecodes, legacyFreshSrcInputs, legacyViewerReads, sha, type LegacyReads } from './viewerReadsLegacyFixture.ts'

// P1-04f-1b · E4 — Equivalencia de la lectura compartida con el visor de ecaf587 (la copia congelada `legacyViewerReads` y los hashes dorados de la caracterización, que NO se
// regeneran): mismos valores, mismos respaldos individuales, mismos errores, UNA decodificación, y el texto decodificado no se retiene. Con controles negativos que demuestran
// que estas pruebas detectan una lectura de los bytes equivocados, una reutilización obsoleta, la pérdida del respaldo individual y una decodificación de más.

const KEYS = ['projectId', 'planRefs', 'fileViews', 'levels', 'structureLevels', 'fileCatalog', 'fileUnits'] as const
const GOLDEN = JSON.parse(readFileSync(new URL('./viewerReadsGolden.json', import.meta.url), 'utf8')) as Record<string, string>

const shapeOf = (reads: ViewerReads): LegacyReads => ({
  projectId: { value: reads.projectId },
  planRefs: { value: reads.planRefs },
  fileViews: { value: reads.fileViews },
  levels: { value: reads.levels },
  structureLevels: { value: reads.structureLevels },
  fileCatalog: { value: reads.fileCatalog },
  fileUnits: { value: reads.fileUnits },
})

// The first value of the viewer's order that failed in the old code: the one whose exception stops the render
const firstError = (legacy: LegacyReads): string | null => {
  for (const key of KEYS) {
    const result = legacy[key] as { error?: string }
    if (result.error !== undefined) return result.error
  }
  return null
}

// Whether `read()` (the new reading) gives, for these bytes, exactly what the old viewer gave: the same values, or the same first exception
function sameAsLegacy(read: () => ViewerReads, legacy: LegacyReads, label: string) {
  const expected = firstError(legacy)
  if (expected !== null) {
    assert.throws(read, error => (error as Error).message === expected, `${label}: expected the exception «${expected}»`)
    return
  }
  assert.deepEqual(shapeOf(read()), legacy, label)
}

test('E4 · los valores son los de ecaf587 en todo el corpus (copia congelada y hashes dorados)', () => {
  let compared = 0
  for (const file of corpus()) {
    const legacy = legacyViewerReads(file.bytes, false)
    sameAsLegacy(() => readViewerReads(file.bytes, false), legacy, file.name)
    if (firstError(legacy) === null) assert.equal(sha(shapeOf(readViewerReads(file.bytes, false))), GOLDEN[`reads/${file.name}`], `${file.name}: golden`)
    compared++
  }
  assert.ok(compared > 170)
})

test('E4 · lo que cuelga de la apertura (catálogo, unidades y claves de vistas del origen) también es el de ecaf587', () => {
  for (const file of corpus()) {
    const legacy = legacyFreshSrcInputs(file.bytes)
    const keys = Object.values(legacy).filter(entry => 'error' in entry)
    if (keys.length > 0) {
      assert.throws(() => readFreshSrcInputs(file.bytes), error => (error as Error).message === (keys[0] as { error: string }).error, file.name)
      continue
    }
    const now = readFreshSrcInputs(file.bytes)
    assert.deepEqual({ catalog: { value: now.catalog }, units: { value: now.units }, viewsKey: { value: now.viewsKey } }, legacy, file.name)
    assert.equal(sha(legacy), GOLDEN[`fresh/${file.name}`], `${file.name}: golden`)
  }
})

test('E4 · archivo grande (hugeFile): sin id de proyecto ni planos, el resto se lee; bytes condensados como los entrega el camino de archivos grandes', async () => {
  const files = corpus()
  for (const name of ['rich', 'legacy-project', 'rich-crlf', 'corrupt-3', 'truncated-0.4']) {
    const file = files.find(item => item.name === name)!
    const legacy = legacyViewerReads(file.bytes, true)
    sameAsLegacy(() => readViewerReads(file.bytes, true), legacy, `huge/${name}`)
    if (firstError(legacy) === null) {
      assert.equal(sha(shapeOf(readViewerReads(file.bytes, true))), GOLDEN[`huge/${name}`], `huge/${name}: golden`)
      assert.equal(readViewerReads(file.bytes, true).projectId, '')
      assert.deepEqual(readViewerReads(file.bytes, true).planRefs, [])
    }
  }
  const rich = files.find(item => item.name === 'rich')!
  const condensed = await condenseForReading(new Blob([rich.bytes as BlobPart]))
  assert.equal(sha(shapeOf(readViewerReads(condensed, true))), GOLDEN['condensed/rich'])
  assert.equal(sha(shapeOf(readViewerReads(condensed, false))), GOLDEN['condensed/rich-not-huge'])
})

test('E4 · modelo vinculado: su estructura se lee de SUS bytes (una decodificación), la del archivo principal de los suyos', () => {
  const linked = legacyProject()
  for (const name of ['rich', 'rich-ifc2x3', 'empty', 'corrupt-7']) {
    const file = corpus().find(item => item.name === name)!
    const legacy = legacyViewerReads(file.bytes, false, linked)
    const summary = (legacy.structureLevels as { value?: unknown }).value
    assert.deepEqual(readStructureSummary(linked), summary, `linked/${name}`)
    // the main file's own values are the ones of the main file, not of the linked model
    if (firstError(legacy) === null) assert.equal(sha({ ...shapeOf(readViewerReads(file.bytes, false)), structureLevels: { value: summary } }), GOLDEN[`linked/${name}`], `linked/${name}: golden`)
  }
  assert.equal(countDecodes(() => readStructureSummary(linked)).decodes, 1)
})

test('E4 · una sola decodificación por cambio de bytes (ecaf587 hacía 8, 6 con hugeFile y 3 al abrir)', () => {
  const rich = corpus().find(file => file.name === 'rich')!
  assert.equal(countDecodes(() => readViewerReads(rich.bytes, false)).decodes, 1)
  assert.equal(countDecodes(() => readViewerReads(rich.bytes, true)).decodes, 1)
  assert.equal(countDecodes(() => readFreshSrcInputs(rich.bytes)).decodes, 1)
  // control: the old integration is detected by the same counter
  assert.equal(countDecodes(() => legacyViewerReads(rich.bytes, false)).decodes, 8)
})

test('E4 · un valor ilegible conserva su respaldo individual (unidades y vistas), sin convertirlo en un fallo de toda la lectura', () => {
  const rich = corpus().find(file => file.name === 'rich')!
  const failing = (name: keyof TextReaders): TextReaders => ({ ...TEXT_READERS, [name]: () => { throw new Error(`broken ${name}`) } }) as TextReaders
  const good = readViewerReads(rich.bytes, false)

  const noViews = readViewerReads(rich.bytes, false, failing('views'))
  assert.deepEqual(noViews.fileViews, EMPTY_VIEW_CONFIG)
  assert.deepEqual({ ...noViews, fileViews: good.fileViews }, good, 'everything else is read')
  assert.notStrictEqual(noViews.fileViews, EMPTY_VIEW_CONFIG, 'a copy, as readViews gave')

  const noUnits = readViewerReads(rich.bytes, false, failing('units'))
  assert.deepEqual(noUnits.fileUnits, DEFAULT_UNITS)
  assert.deepEqual({ ...noUnits, fileUnits: good.fileUnits }, good)

  // the same fallbacks when the file is opened
  assert.equal(readFreshSrcInputs(rich.bytes, failing('views')).viewsKey, readFreshSrcInputs(new Uint8Array(0)).viewsKey)
  assert.deepEqual(readFreshSrcInputs(rich.bytes, failing('units')).units, DEFAULT_UNITS)

  // the readers that had no fallback still fail, with their own error, and stop the ones after them (as the render did)
  for (const name of ['projectId', 'planRefs', 'structure', 'lengthUnit', 'catalog'] as const) {
    assert.throws(() => readViewerReads(rich.bytes, false, failing(name)), { message: `broken ${name}` }, name)
  }
  // hugeFile never asks for the project id or the plan references
  assert.doesNotThrow(() => readViewerReads(rich.bytes, true, failing('projectId')))
  assert.doesNotThrow(() => readViewerReads(rich.bytes, true, failing('planRefs')))
})

test('E4 · si la decodificación falla, responde cada lector de bytes como antes: unidades y vistas por omisión, el resto con su error', () => {
  const broken = null as unknown as Uint8Array
  const legacy = legacyViewerReads(broken, false)
  sameAsLegacy(() => readViewerReads(broken, false), legacy, 'null bytes')
  // with hugeFile the project id and the plans are not read: the first failure is the structure's
  sameAsLegacy(() => readViewerReads(broken, true), legacyViewerReads(broken, true), 'null bytes, hugeFile')
  assert.throws(() => readStructureSummary(broken), error => (error as Error).message === (legacy.structureLevels as { error: string }).error)
  // opening a file whose bytes cannot be decoded: the catalog throws first, as before
  assert.throws(() => readFreshSrcInputs(broken), error => (error as Error).message === (legacyFreshSrcInputs(broken).catalog as { error: string }).error)
})

// ------------------------------------------------------------------------------------------------------------ memoria: el texto no se retiene
test('E4 · el texto decodificado no queda retenido por los valores derivados (la memoria viva no sube)', () => {
  v8.setFlagsFromString('--expose-gc')
  const gc = vm.runInNewContext('gc') as () => void
  // ~24 MiB of statements the readers skip, before ENDSEC (built in its own function so neither the text nor the filler stays alive in this scope)
  const makeBytes = (): Uint8Array => {
    const rich = corpus().find(file => file.name === 'rich')!
    const filler: string[] = []
    let size = 0
    for (let id = 900000; size < 24 * 1024 * 1024; id++) {
      const line = `#${id}=IFCCARTESIANPOINT((${id}.,2.,3.));`
      filler.push(line)
      size += line.length + 1
    }
    const text = Buffer.from(rich.bytes).toString('latin1').replace(/ENDSEC;\s*END-ISO-10303-21;\s*$/, `${filler.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`)
    return new Uint8Array(Buffer.from(text, 'latin1'))
  }
  const bytes = makeBytes()

  // long strings may live outside the JS heap (external): both are counted
  // V8 keeps the subject of the LAST regular expression match alive until another match replaces it: a harmless match first, or the text would look retained
  const heap = () => {
    ;/x/.test('x')
    gc()
    gc()
    const usage = process.memoryUsage()
    return (usage.heapUsed + usage.external) / 1024 / 1024
  }
  const base = heap()
  const kept = readViewerReads(bytes, false)
  const afterGood = heap()
  assert.ok(afterGood - base < 4, `the derived values hold ${(afterGood - base).toFixed(1)} MiB (the text is ${(bytes.length / 1024 / 1024).toFixed(0)} MiB)`)

  // control 1: a derived string that is NOT detached keeps the whole decoded text alive (a view into it): the hazard detach() exists for
  const undetached = TEXT_READERS.projectId(decodeForReading(bytes))
  const afterView = heap()
  assert.ok(afterView - afterGood > 20, `an undetached derived string should retain the text (${(afterView - afterGood).toFixed(1)} MiB)`)
  assert.ok(undetached.length > 0)
  // control 2: the code before E4 kept several decoded copies alive through its derived values (three of the eight decodings, measured)
  const before = heap()
  const oldReads = legacyViewerReads(bytes, false)
  const afterOld = heap()
  assert.ok(afterOld - before > 40, `ecaf587 should have retained several copies (${(afterOld - before).toFixed(1)} MiB)`)
  assert.ok(Object.keys(oldReads).length > 0)

  // control 3: keeping the decoded text in a closure IS detected by the same measurement
  const closure = (() => {
    const t = decodeForReading(bytes)
    return () => t.length
  })()
  const afterLeak = heap()
  assert.ok(afterLeak - afterOld > 20, `the leak was not detected (${(afterLeak - afterGood).toFixed(1)} MiB)`)
  assert.ok(closure() > 0)
  assert.ok(kept.projectId.length > 0)
})

// ------------------------------------------------------------------------------------------------------------ controles negativos de las propias comprobaciones
test('E4 · controles negativos: la comparación detecta una lectura de los bytes equivocados, una reutilización obsoleta y la pérdida del respaldo individual', () => {
  const files = corpus()
  const a = files.find(file => file.name === 'rich')!
  const b = files.find(file => file.name === 'legacy-project')!
  const legacyA = legacyViewerReads(a.bytes, false)
  const legacyB = legacyViewerReads(b.bytes, false)
  sameAsLegacy(() => readViewerReads(a.bytes, false), legacyA, 'positive control A')
  sameAsLegacy(() => readViewerReads(b.bytes, false), legacyB, 'positive control B')

  // (1) reading from the WRONG bytes (the previous ones, as a reader that kept a stale reference would)
  assert.throws(() => sameAsLegacy(() => readViewerReads(b.bytes, false), legacyA, 'wrong bytes'))

  // (2) a stale reuse: a memo that does not notice the bytes changed
  let remembered: ViewerReads | null = null
  const staleMemo = (bytes: Uint8Array) => (remembered ??= readViewerReads(bytes, false))
  staleMemo(a.bytes)
  assert.throws(() => sameAsLegacy(() => staleMemo(b.bytes), legacyB, 'stale reuse'))

  // (3) losing the individual fallback: a reading that lets the failure of the views escape (the whole reading fails)
  const noFallback = (bytes: Uint8Array, readers: TextReaders): ViewerReads => {
    const text = readers.decode(bytes)
    readers.views(text)
    return readViewerReads(bytes, false, { ...readers, views: TEXT_READERS.views })
  }
  const brokenViews: TextReaders = { ...TEXT_READERS, views: () => { throw new Error('broken views') } }
  assert.doesNotThrow(() => readViewerReads(a.bytes, false, brokenViews), 'the real reading keeps its fallback')
  assert.throws(() => noFallback(a.bytes, brokenViews), { message: 'broken views' })

  // (4) a reading that swallows a failure that must stop the render (the structure) is detected too
  const swallowing = (bytes: Uint8Array, readers: TextReaders): ViewerReads => {
    try {
      return readViewerReads(bytes, false, readers)
    } catch {
      return readViewerReads(bytes, false)
    }
  }
  const brokenStructure: TextReaders = { ...TEXT_READERS, structure: () => { throw new Error('broken structure') } }
  assert.throws(() => readViewerReads(a.bytes, false, brokenStructure), { message: 'broken structure' })
  assert.doesNotThrow(() => swallowing(a.bytes, brokenStructure), 'the swallowing variant hides it')
  // so the rule «the failure of a reader without fallback reaches the viewer» is checked on the real function above, and this control shows it would have been missed otherwise
})
