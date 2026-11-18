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

// Keys the journey state can hand to the screens (errorKey, and `journey.notice.<notice>`)
test('every message the journey state can show exists in all three languages', () => {
  const emitted = ['journey.error.unsupported', 'journey.error.unreadable', 'journey.error.unsupportedLevel', 'journey.notice.noLevels']

  for (const [language, messages] of Object.entries({ de, en, es })) {
    assert.deepEqual(emitted.filter(key => !(key in messages)), [], `${language} lacks a message`)
  }
})

// Every state the project folder card can show (src/projectFolder): the codes of a failed folder, and the messages around them
test('every message of the project folder card exists in all three languages', () => {
  const keys = ['folder.title', 'folder.hint', 'folder.choose', 'folder.change', 'folder.working', 'folder.unsupported', 'folder.note', 'folder.ready.created', 'folder.ready.existing', 'folder.ready.kept']
  const failed = ['denied', 'name-taken', 'foreign-manifest', 'write-failed', 'no-project'].map(code => `folder.error.${code}`)

  for (const [language, messages] of Object.entries({ de, en, es })) {
    assert.deepEqual([...keys, ...failed].filter(key => !(key in messages)), [], `${language} lacks a message`)
  }
})
