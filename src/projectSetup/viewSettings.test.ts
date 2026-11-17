import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_VIEW_SETTINGS, defaultsFor, effectiveSettings, settingsFromDefaults, viewRange } from './viewSettings.ts'

const levels = [
  { name: 'EG', elevation: 0 },
  { name: 'OG1', elevation: 3 },
  { name: 'OG2', elevation: 6 },
]

test('the standard range starts at the floor and cuts 2 m over it', () => {
  const range = viewRange(DEFAULT_VIEW_SETTINGS, levels[1], levels)
  assert.equal(range.base.name, 'OG1')
  assert.equal(range.bottom, 3)
  assert.equal(range.top, 5)
})

test('the top level and its offset limit the cut', () => {
  const range = viewRange({ ...DEFAULT_VIEW_SETTINGS, cut: 5, topLevel: 'OG1', topOffset: -0.5 }, levels[0], levels)
  assert.equal(range.top, 2.5)
})

test('a chosen base level moves the whole range', () => {
  const range = viewRange({ ...DEFAULT_VIEW_SETTINGS, baseLevel: 'OG2', bottomOffset: -1 }, levels[0], levels)
  assert.equal(range.bottom, 5)
  assert.equal(range.top, 8)
})

test('the range never collapses', () => {
  const range = viewRange({ ...DEFAULT_VIEW_SETTINGS, cut: -2 }, levels[0], levels)
  assert.ok(range.top > range.bottom)
})

test('a view the user did not change follows the defaults of its set; a changed one keeps its own', () => {
  const config = {
    defaults: { '410': { cut: 1.2, bottomOffset: -0.1, topOffset: 0.3, scale: 100 } },
    views: { '410|L1': { ...settingsFromDefaults({ cut: 0.9, bottomOffset: 0, topOffset: 0, scale: null }), locked: true } },
  }

  assert.equal(effectiveSettings(config, '400|L0').cut, 2)
  assert.equal(effectiveSettings(config, '410|L0').cut, 1.2)
  assert.equal(effectiveSettings(config, '410|L0').scale, 100)
  assert.equal(effectiveSettings(config, '410|L1').cut, 0.9)
  assert.equal(effectiveSettings(config, '410|L1').locked, true)
  // Changing the defaults later moves the first and leaves the second alone
  const later = { ...config, defaults: { '410': { cut: 1.8, bottomOffset: 0, topOffset: 0, scale: null } } }
  assert.equal(effectiveSettings(later, '410|L0').cut, 1.8)
  assert.equal(effectiveSettings(later, '410|L1').cut, 0.9)
})

test('a group without defaults takes its parent\'s, up to 400 and the standard', () => {
  const rule = (cut: number) => ({ cut, bottomOffset: 0, topOffset: 0, scale: null })

  assert.equal(defaultsFor({}, '410.0.2').cut, 2)
  assert.equal(defaultsFor({ '400': rule(1.1) }, '410.0.2').cut, 1.1)
  assert.equal(defaultsFor({ '400': rule(1.1), '410': rule(1.3) }, '410.0.2').cut, 1.3)
  assert.equal(defaultsFor({ '400': rule(1.1), '410': rule(1.3), '410.0': rule(1.4) }, '410.0.2').cut, 1.4)
  // The views of set 420 take what 400 says, not what 410 says
  const config = { defaults: { '400': rule(1.1), '410': rule(1.3) }, views: {} }
  assert.equal(effectiveSettings(config, '420|L0').cut, 1.1)
  assert.equal(effectiveSettings(config, '410|L0').cut, 1.3)
})
