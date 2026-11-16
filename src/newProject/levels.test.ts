import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build, levelName, recompute, resize } from './levels.ts'

const names = (levels: { name: string }[]) => levels.map(level => level.name)
const elevations = (levels: { elevation: number }[]) => levels.map(level => level.elevation)

test('build: 2 below and 3 above gives six floors from top to bottom with their elevations', () => {
  const levels = build(2, 3, 'de')

  assert.deepEqual(names(levels), ['3. Obergeschoss', '2. Obergeschoss', '1. Obergeschoss', 'Erdgeschoss', '-1. Untergeschoss', '-2. Untergeschoss'])
  assert.deepEqual(elevations(levels), [9, 6, 3, 0, -3, -6])
  assert.ok(levels.every(level => level.height === 3))
})

test('build: names follow the project language', () => {
  assert.deepEqual(names(build(1, 1, 'en')), ['1. Floor', 'Ground floor', '-1. Basement'])
  assert.deepEqual(names(build(1, 1, 'es')), ['1. Planta', 'Planta baja', '-1. Sótano'])
  assert.equal(levelName('de', 'ground', 0), 'Erdgeschoss')
  assert.equal(levelName('es', 'below', 2), '-2. Sótano')
})

test('build: the ground floor always exists at elevation 0, even with no other floors', () => {
  const levels = build(0, 0, 'en')

  assert.deepEqual(names(levels), ['Ground floor'])
  assert.deepEqual(elevations(levels), [0])
})

test('build: counters are limited to 0..10 below and 0..50 above, and never fail', () => {
  assert.equal(build(99, 99, 'de').length, 10 + 50 + 1)
  assert.equal(build(-4, -1, 'de').length, 1)
  assert.equal(build(Number.NaN, 2.9, 'de').length, 3)
})

test('build: a custom height scales the elevations', () => {
  assert.deepEqual(elevations(build(1, 2, 'de', 2.5)), [5, 2.5, 0, -2.5])
})

test('recompute: elevations follow the heights, anchored on the ground floor', () => {
  const levels = build(1, 2, 'de')
  levels[2] = { ...levels[2], height: 4 } // EG is 4 m high
  levels[3] = { ...levels[3], height: 2 } // UG1 is 2 m high

  assert.deepEqual(elevations(recompute(levels)), [7, 4, 0, -2])
})

test('resize: keeps edited names and heights and only adds or removes at the ends', () => {
  const levels = build(1, 2, 'de')
  levels[1] = { ...levels[1], name: 'Galerie', height: 3.5 }

  const grown = resize(levels, 2, 3, 'de')
  assert.deepEqual(names(grown), ['3. Obergeschoss', '2. Obergeschoss', 'Galerie', 'Erdgeschoss', '-1. Untergeschoss', '-2. Untergeschoss'])
  assert.equal(grown.find(level => level.name === 'Galerie')?.height, 3.5)

  // Removing takes floors from the ends: the one next to the ground stays
  const shrunk = resize(grown, 0, 1, 'de')
  assert.deepEqual(names(shrunk), ['Galerie', 'Erdgeschoss'])
})

test('resize: edited floors keep their place when floors are added on top', () => {
  const levels = build(0, 1, 'en')
  levels[0] = { ...levels[0], name: 'Roof terrace' }

  const grown = resize(levels, 0, 3, 'en')
  assert.deepEqual(names(grown), ['3. Floor', '2. Floor', 'Roof terrace', 'Ground floor'])
})

test('resize: recomputes elevations after adding floors', () => {
  const grown = resize(build(1, 1, 'de'), 2, 2, 'de')

  assert.deepEqual(elevations(grown), [6, 3, 0, -3, -6])
})

test('build: infinite counters are limited to the maximum, not dropped', () => {
  assert.equal(build(Infinity, Infinity, 'en').length, 10 + 50 + 1)
  assert.equal(build(-Infinity, -Infinity, 'en').length, 1)
})

test('heights that are not a positive number fall back to the default instead of breaking the elevations', () => {
  for (const bad of [0, -2, Number.NaN, Infinity]) {
    const levels = build(1, 2, 'en', bad)

    assert.deepEqual(elevations(levels), [6, 3, 0, -3])
  }

  const levels = build(1, 1, 'en')
  levels[1] = { ...levels[1], height: Number.NaN }
  assert.ok(recompute(levels).every(level => Number.isFinite(level.elevation) && level.height > 0))
  assert.ok(resize(levels, 1, 2, 'en').every(level => Number.isFinite(level.elevation) && level.height > 0))
})
