import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const load = (language: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`./${language}.json`, import.meta.url), 'utf8'))

const [de, en, es] = ['de', 'en', 'es'].map(load)

test('German, English and Spanish have exactly the same keys', () => {
  const keys = (messages: Record<string, string>) => Object.keys(messages).sort()

  assert.deepEqual(keys(de), keys(en))
  assert.deepEqual(keys(es), keys(en))
})

test('no translation is empty', () => {
  for (const [language, messages] of Object.entries({ de, en, es })) {
    const empty = Object.entries(messages).filter(([, value]) => typeof value !== 'string' || value.trim() === '')

    assert.deepEqual(empty, [], `${language} has empty translations`)
  }
})
