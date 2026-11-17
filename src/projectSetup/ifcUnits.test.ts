import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { readStructureFromText } from './ifcStructure.ts'
import { readUnits, writeUnits } from './ifcUnits.ts'
import { DEFAULT_UNITS, UNIT_DEFINITIONS, UNIT_KINDS, formatUnit, parseUnit } from './units.ts'

const make = () => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog: [] }))
const guid = (() => {
  let n = 0
  return () => `G${String(++n).padStart(21, '0')}`
})()

test('a file without units reads as millimetres', () => {
  assert.deepEqual(readUnits(make()), DEFAULT_UNITS)
})

test('the chosen units are written as IFC unit entities and read back', () => {
  const chosen = { length: 'ft', area: 'ft2', volume: 'l', angle: 'rad' }
  const written = writeUnits(make(), chosen, guid)
  const text = decodeBytes(written)

  assert.deepEqual(readUnits(written), chosen)
  assert.match(text, /IFCCONVERSIONBASEDUNIT\(#\d+,\.LENGTHUNIT\.,'FOOT',#\d+\)/)
  assert.match(text, /IFCSIUNIT\(\*,\.PLANEANGLEUNIT\.,\$,\.RADIAN\.\)/)
  // The project's own unit assignment, and with it the geometry, is untouched
  assert.match(text, /IFCUNITASSIGNMENT/)
  assert.match(text, /ENDSEC;\s*END-ISO-10303-21;\s*$/)
})

test('millimetres use the milli prefix of the SI length unit', () => {
  const text = decodeBytes(writeUnits(make(), DEFAULT_UNITS, guid))
  assert.match(text, /IFCSIUNIT\(\*,\.LENGTHUNIT\.,\.MILLI\.,\.METRE\.\)/)
})

test('writing again replaces the old set, nothing is left over', () => {
  const once = writeUnits(make(), { ...DEFAULT_UNITS, length: 'in' }, guid)
  const twice = writeUnits(once, { ...DEFAULT_UNITS, length: 'cm' }, guid)
  const text = decodeBytes(twice)

  assert.equal(readUnits(twice).length, 'cm')
  assert.equal((text.match(/Pset_UniFC_ProjectUnits/g) ?? []).length, 1)
  assert.doesNotMatch(text, /'INCH'/)
  assert.equal((text.match(/IFCPROPERTYSINGLEVALUE\('(Length|Area|Volume|Angle)Unit'/g) ?? []).length, 4)
  // The structure still reads
  assert.ok(readStructureFromText(text).length > 0)
})

test('every unit writes without leaving a reference to a missing entity', () => {
  for (const kind of UNIT_KINDS) {
    for (const unit of UNIT_DEFINITIONS[kind]) {
      const text = decodeBytes(writeUnits(make(), { ...DEFAULT_UNITS, [kind]: unit.id }, guid))
      const ids = new Set([...text.matchAll(/^#(\d+)=/gm)].map(match => match[1]))
      for (const ref of text.matchAll(/#(\d+)/g)) assert.ok(ids.has(ref[1]), `${unit.id}: #${ref[1]} is missing`)
    }
  }
})

test('values are shown and read in the unit', () => {
  const mm = DEFAULT_UNITS
  assert.equal(formatUnit(1.5, mm, 'length'), '1500')
  assert.equal(parseUnit('1500', mm, 'length'), 1.5)
  assert.equal(parseUnit('-200,5', mm, 'length'), -0.2005)
  assert.equal(formatUnit(1, { ...mm, length: 'ft' }, 'length'), '3.281')
  assert.equal(parseUnit('abc', mm, 'length'), null)
})
