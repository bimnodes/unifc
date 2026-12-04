import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_UNITS } from './units.ts'
import { readUnits, UNITS_KEY, writeUnits } from './unitsStore.ts'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) }
}

test('nothing kept: the default units (mm for heights, m for the altitude)', () => {
  assert.deepEqual(readUnits(memory()), DEFAULT_UNITS)
  assert.deepEqual(readUnits(undefined), DEFAULT_UNITS)
})

test('the units written are read back, each one apart', () => {
  const storage = memory()
  writeUnits({ height: 'ft', altitude: 'km' }, storage)
  assert.deepEqual(readUnits(storage), { height: 'ft', altitude: 'km' })
})

test('an unknown unit or broken text falls back to the default, only for what is wrong', () => {
  const storage = memory()
  storage.setItem(UNITS_KEY, JSON.stringify({ height: 'cm', altitude: 'parsec' }))
  assert.deepEqual(readUnits(storage), { height: 'cm', altitude: DEFAULT_UNITS.altitude })
  storage.setItem(UNITS_KEY, '{no json')
  assert.deepEqual(readUnits(storage), DEFAULT_UNITS)
})

test('a storage that refuses to write does not throw', () => {
  assert.doesNotThrow(() => writeUnits({ height: 'in', altitude: 'yd' }, { setItem: () => { throw new Error('full') } }))
})
