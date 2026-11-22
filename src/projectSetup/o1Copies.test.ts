import assert from 'node:assert/strict'
import { test } from 'node:test'
import { label, replacePset, type PsetProperty } from './ifcProjectPset.ts'
import { writeSetupText } from './ifcSetup.ts'
import { writeUnitsText } from './ifcUnits.ts'
import { writeViewsText } from './ifcViews.ts'
import { blindGuids, legacyReplacePset, legacyWriteSetupText } from './ifcWritersLegacyFixture.ts'
import { UNIT_KINDS, UNIT_PROPERTY, UNITS_PSET, addUnitEntities, type ProjectUnits } from './units.ts'
import { STANDARD_VIEW_DEFAULTS } from './viewSettings.ts'
// @ts-expect-error the generator is a plain script with no types
import { smallIfc } from '../../scripts/e2e/fixtures/make.mjs'

// P1-04f-1b · O1 — Qué hace O1 y por qué: quitar un conjunto anterior ya no reconstruye el texto IFC completo una vez por entidad. Se cuenta cuántas veces
// `String.prototype.replace` recibe un texto de más de 1 MiB (cada llamada con coincidencia es una copia completa). La copia congelada de 8e081e7 las hace;
// los escritores actuales, sobre un archivo normal, ninguna: la ruta de una sola pasada atiende el caso sin recurrir a la cadena antigua.

const MiB = 1024 * 1024

function big(): string {
  const head = smallIfc({ unit: 'mm', levels: 3 }) as string
  const filler: string[] = []
  let size = 0
  for (let id = 100000; size < 3 * MiB; id++) {
    const line = `#${id}=IFCCARTESIANPOINT((${id}.,2.,3.));`
    filler.push(line)
    size += line.length + 1
  }
  return head.replace('ENDSEC;\nEND-ISO', `${filler.join('\n')}\nENDSEC;\nEND-ISO`)
}

function countReplaces<T>(run: () => T): { result: T; calls: number } {
  const original = String.prototype.replace
  let calls = 0
  String.prototype.replace = function (this: string, ...args: Parameters<typeof original>) {
    if (this.length > MiB) calls++
    return original.apply(this, args)
  } as typeof original
  try {
    return { result: run(), calls }
  } finally {
    String.prototype.replace = original
  }
}

const guid = () => {
  let n = 0
  return () => `G${String(++n).padStart(21, '0')}`
}
const unitProps = (units: ProjectUnits): PsetProperty[] =>
  UNIT_KINDS.map(kind => ({ name: UNIT_PROPERTY[kind], value: label(units[kind]), unit: add => addUnitEntities(add, kind, units[kind]) }))
const U1: ProjectUnits = { length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' }
const U2: ProjectUnits = { length: 'ft', area: 'm2', volume: 'ft3', angle: 'deg' }

test('O1 · rescribir las unidades sobre un IFC ya guardado: 0 sustituciones completas (antes, una por entidad)', () => {
  const g = guid()
  const once = writeUnitsText(big(), U1, g)
  assert.ok(once.length > 3 * MiB)

  const now = countReplaces(() => writeUnitsText(once, U2, g))
  const before = countReplaces(() => legacyReplacePset(once, UNITS_PSET, unitProps(U2), guid()))
  assert.equal(now.calls, 0)
  assert.ok(before.calls >= 10, `la referencia congelada hizo ${before.calls}`)
})

test('O1 · rescribir las vistas y el panel sobre un IFC ya guardado: 0 sustituciones completas', () => {
  const g = guid()
  const config = { defaults: { '400': { ...STANDARD_VIEW_DEFAULTS, cut: 1.5 } }, views: {} }
  const once = writeViewsText(writeSetupText(big(), { projectNumber: 'P-1' }, g), config, g)

  const views = countReplaces(() => writeViewsText(once, { defaults: { '400': { ...STANDARD_VIEW_DEFAULTS, cut: 2 } }, views: {} }, g))
  assert.equal(views.calls, 0)

  const setup = countReplaces(() => writeSetupText(once, { projectNumber: 'P-2' }, g))
  const before = countReplaces(() => legacyWriteSetupText(once, { projectNumber: 'P-2' }, guid()))
  assert.equal(setup.calls, 0)
  assert.ok(before.calls >= 2, `la referencia congelada hizo ${before.calls}`)
})

test('O1 · un archivo irregular (conjunto compartido) usa la cadena antigua y da los mismos bytes', () => {
  const g = guid()
  const once = writeUnitsText(big(), U1, g)
  const property = /^#(\d+)=IFCPROPERTYSINGLEVALUE\('LengthUnit',/m.exec(once)![1]
  const last = Math.max(...[...once.matchAll(/^#(\d+)=/gm)].map(match => Number(match[1])))
  const shared = once.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `#${last + 1}=IFCPROPERTYSET('0dddddddddddddddddddd1',$,'${UNITS_PSET}',$,(#${property}));\nENDSEC;`)

  const now = countReplaces(() => replacePset(shared, UNITS_PSET, unitProps(U2), guid()))
  assert.ok(now.calls > 0, 'debería haber recurrido a la cadena antigua')
  assert.equal(blindGuids(now.result), blindGuids(legacyReplacePset(shared, UNITS_PSET, unitProps(U2), guid())))
})
