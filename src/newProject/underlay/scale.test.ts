import assert from 'node:assert/strict'
import { test } from 'node:test'
import { distance, scaleFromTwoPoints } from './scale.ts'

test('the distance between two points', () => {
  assert.equal(distance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5)
})

test('metres per drawing unit: the real distance over the measured one', () => {
  // 200 units on the drawing are 5 m on site
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 200, y: 0 }, 5), 0.025)
  assert.equal(scaleFromTwoPoints({ x: 10, y: 10 }, { x: 10, y: 110 }, 2), 0.02)
})

test('the direction of the two points does not matter', () => {
  assert.equal(scaleFromTwoPoints({ x: 200, y: 0 }, { x: 0, y: 0 }, 5), 0.025)
})

test('two equal points, or a real distance that is not a positive number, give no scale', () => {
  assert.equal(scaleFromTwoPoints({ x: 1, y: 1 }, { x: 1, y: 1 }, 5), null)
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, 0), null)
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, -2), null)
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, Number.NaN), null)
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, Infinity), null)
  assert.equal(scaleFromTwoPoints({ x: Number.NaN, y: 0 }, { x: 1, y: 0 }, 2), null)
})

test('a scale that is absurd for a building is refused', () => {
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, 1e9), null)
  assert.equal(scaleFromTwoPoints({ x: 0, y: 0 }, { x: 1e9, y: 0 }, 1), null)
})
