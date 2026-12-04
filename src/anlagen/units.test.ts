import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_UNITS, formatHeight, LENGTH_UNITS, parseLength, plainLength } from './units.ts'

test('a height is written with its sign and unit, in each unit', () => {
  assert.equal(formatHeight(3, 'mm', 'de'), '+3000 mm')
  assert.equal(formatHeight(-3.5, 'mm', 'de'), '−3500 mm')
  assert.equal(formatHeight(3, 'cm', 'de'), '+300 cm')
  assert.equal(formatHeight(3.5, 'm', 'de'), '+3,5 m')
  assert.equal(formatHeight(3.5, 'm', 'en'), '+3.5 m')
  assert.equal(formatHeight(0, 'm', 'en'), '+0 m')
  assert.equal(formatHeight(12, 'mm', 'de'), '+12000 mm')
  assert.equal(formatHeight(3, 'km', 'en'), '+0.003 km')
  assert.equal(formatHeight(3.048, 'ft', 'en'), '+10 ft')
  assert.equal(formatHeight(0.0254, 'in', 'en'), '+1 in')
  assert.equal(formatHeight(0.9144, 'yd', 'en'), '+1 yd')
  assert.equal(formatHeight(1609.344, 'mi', 'en'), '+1 mi')
  assert.equal(formatHeight(3, 'ft', 'en'), '+9.8425 ft')
})

test('a value is written no finer than its unit allows, and never as -0', () => {
  assert.equal(plainLength(3.0000004, 'm', 'en'), '3')
  assert.equal(plainLength(0.1234, 'cm', 'en'), '12.34')
  assert.equal(plainLength(-0.000001, 'mm', 'en'), '0')
  assert.equal(formatHeight(-0.000001, 'mm', 'en'), '+0 mm')
})

test('what is typed is read in the unit chosen, or in the one written after it', () => {
  assert.equal(parseLength('3000', 'mm', true), 3)
  assert.equal(parseLength('-3500', 'mm', true), -3.5)
  assert.equal(parseLength('−3500 mm', 'mm', true), -3.5)
  assert.equal(parseLength('300', 'cm', true), 3)
  assert.equal(parseLength('3,5', 'm', true), 3.5)
  assert.equal(parseLength('+3000 mm', 'm', true), 3)
  assert.equal(parseLength('3 m', 'mm', true), 3)
  assert.equal(parseLength('25 cm', 'mm', true), 0.25)
  assert.equal(parseLength('10 ft', 'm', true), 3.048)
  assert.equal(parseLength('10', 'ft', true), 3.048)
  assert.equal(parseLength('1 in', 'mm', true), 0.0254)
  assert.equal(parseLength("10'", 'm', true), 3.048)
  assert.equal(parseLength('4"', 'm', true), 0.1016)
  assert.equal(parseLength('1 yd', 'm', true), 0.9144)
  assert.equal(parseLength('1 mi', 'm', true), 1609.344)
  assert.equal(parseLength('2 km', 'm', true), 2000)
})

test('a value typed in inches or feet is not rounded to a whole millimetre', () => {
  assert.equal(parseLength('1', 'in', true), 0.0254)
  assert.equal(plainLength(parseLength('1', 'in', true)!, 'in', 'en'), '1')
  assert.equal(plainLength(parseLength('9.8425', 'ft', true)!, 'ft', 'en'), '9.8425')
})

test('every unit reads back what it wrote, and the same length is converted when the unit changes', () => {
  for (const unit of LENGTH_UNITS) {
    const metres = 3.048
    const back = parseLength(plainLength(metres, unit, 'en'), unit, true)!
    // a unit that writes few decimals (km, mi) cannot say a few metres more finely than its own step
    assert.ok(Math.abs(back - metres) < (unit === 'km' ? 0.5 : unit === 'mi' ? 0.5 : 0.001), unit)
  }
  assert.equal(formatHeight(parseLength('10 ft', 'mm', true)!, 'mm', 'en'), '+3048 mm')
  assert.equal(formatHeight(parseLength('3048 mm', 'ft', true)!, 'ft', 'en'), '+10 ft')
})

test('a strict reading refuses what follows the number; a lenient one ignores it; no number is null', () => {
  assert.equal(parseLength('12abc', 'mm', true), null)
  assert.equal(parseLength('112.7 m üNN', 'm', false), 112.7)
  assert.equal(parseLength('112.7 üNN', 'm', false), 112.7)
  assert.equal(parseLength('', 'mm', true), null)
  assert.equal(parseLength('abc', 'm', false), null)
})

test('the defaults are the units used before the setting existed', () => {
  assert.deepEqual(DEFAULT_UNITS, { height: 'mm', altitude: 'm' })
})
