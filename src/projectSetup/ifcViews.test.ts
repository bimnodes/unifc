import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { readViews, writeViews } from './ifcViews.ts'
import { writeUnits } from './ifcUnits.ts'
import { readUnits } from './ifcUnits.ts'
import { DEFAULT_UNITS } from './units.ts'
import { STANDARD_VIEW_DEFAULTS, settingsFromDefaults } from './viewSettings.ts'

const make = () => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog: [] }))
const guid = (() => {
  let n = 0
  return () => `V${String(++n).padStart(21, '0')}`
})()

test('a file without view settings has none', () => {
  assert.deepEqual(readViews(make()), { defaults: {}, views: {} })
})

test('defaults and changed views are written as IFC properties and read back', () => {
  const config = {
    defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } },
    views: {
      '400|L1': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: null, baseLevel: 'Erdgeschoss', topLevel: 'Dachgeschoss', locked: true },
    },
  }
  const written = writeViews(make(), config, guid)
  const text = decodeBytes(written)

  assert.deepEqual(readViews(written), config)
  assert.match(text, /IFCPROPERTYSINGLEVALUE\('Default\.400\.CutHeight',\$,IFCLENGTHMEASURE\(1\.5\),#\d+\)/)
  assert.match(text, /IFCSIUNIT\(\*,\.LENGTHUNIT\.,\$,\.METRE\.\)/)
  assert.match(text, /IFCBOOLEAN\(\.T\.\)/)
})

test('a set with the standard writes nothing, and writing again replaces the old settings', () => {
  const standard = writeViews(make(), { defaults: { '410': STANDARD_VIEW_DEFAULTS }, views: {} }, guid)
  assert.doesNotMatch(decodeBytes(standard), /Pset_UniFC_ViewSettings/)

  const first = writeViews(make(), { defaults: { '410': { ...STANDARD_VIEW_DEFAULTS, cut: 1 } }, views: {} }, guid)
  const second = writeViews(first, { defaults: { '420': { ...STANDARD_VIEW_DEFAULTS, cut: 3 } }, views: { '420|L0': settingsFromDefaults({ ...STANDARD_VIEW_DEFAULTS, cut: 0.5 }) } }, guid)
  const text = decodeBytes(second)

  assert.deepEqual(Object.keys(readViews(second).defaults), ['420'])
  assert.equal((text.match(/Pset_UniFC_ViewSettings/g) ?? []).length, 1)
  assert.doesNotMatch(text, /Default\.410/)
})

test('units and view settings live side by side without touching each other', () => {
  let bytes = writeUnits(make(), { ...DEFAULT_UNITS, length: 'cm' }, guid)
  bytes = writeViews(bytes, { defaults: { '400': { ...STANDARD_VIEW_DEFAULTS, cut: 1 } }, views: {} }, guid)
  bytes = writeUnits(bytes, { ...DEFAULT_UNITS, length: 'ft' }, guid)

  assert.equal(readUnits(bytes).length, 'ft')
  assert.equal(readViews(bytes).defaults['400'].cut, 1)
  const text = decodeBytes(bytes)
  const ids = new Set([...text.matchAll(/^#(\d+)=/gm)].map(match => match[1]))
  for (const ref of text.matchAll(/#(\d+)/g)) assert.ok(ids.has(ref[1]), `#${ref[1]} is missing`)
})
