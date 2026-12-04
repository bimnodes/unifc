import assert from 'node:assert/strict'
import { test } from 'node:test'
import { APPEARANCE_KEY, DEFAULT_APPEARANCE, readAppearance, writeAppearance } from './appearance.ts'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) }
}

test('nothing kept: large cards, light', () => {
  assert.deepEqual(readAppearance(memory()), DEFAULT_APPEARANCE)
  assert.deepEqual(readAppearance(undefined), DEFAULT_APPEARANCE)
})

test('what was written is read back', () => {
  const storage = memory()
  writeAppearance({ cards: 'small', theme: 'dark' }, storage)
  assert.deepEqual(readAppearance(storage), { cards: 'small', theme: 'dark' })
})

test('broken or unknown values fall back to the default', () => {
  const storage = memory()
  storage.setItem(APPEARANCE_KEY, '{not json')
  assert.deepEqual(readAppearance(storage), DEFAULT_APPEARANCE)
  storage.setItem(APPEARANCE_KEY, JSON.stringify({ cards: 'huge', theme: 7 }))
  assert.deepEqual(readAppearance(storage), DEFAULT_APPEARANCE)
})

test('a storage that refuses to write does not throw', () => {
  assert.doesNotThrow(() => writeAppearance({ cards: 'small', theme: 'dark' }, { setItem: () => { throw new Error('full') } }))
})
