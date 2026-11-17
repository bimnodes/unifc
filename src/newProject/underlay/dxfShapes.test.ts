import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readDxfShapes } from './dxfShapes.ts'

const line = (x1: number, y1: number, x2: number, y2: number) => `0\nLINE\n8\n0\n10\n${x1}\n20\n${y1}\n30\n0\n11\n${x2}\n21\n${y2}\n31\n0\n`
const dxf = (entities: string) => `0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`

test('four lines make a rectangle with its bounding box', () => {
  const { paths, box } = readDxfShapes(dxf(line(0, 0, 10000, 0) + line(10000, 0, 10000, 6000) + line(10000, 6000, 0, 6000) + line(0, 6000, 0, 0)))

  assert.equal(paths.length, 4)
  assert.deepEqual(box, { minX: 0, minY: 0, maxX: 10000, maxY: 6000 })
})

test('a circle and an arc are drawn as many short segments inside their box', () => {
  const circle = '0\nCIRCLE\n8\n0\n10\n5\n20\n5\n30\n0\n40\n2\n'
  const arc = '0\nARC\n8\n0\n10\n0\n20\n0\n30\n0\n40\n1\n50\n0\n51\n90\n'
  const { paths, box } = readDxfShapes(dxf(circle + arc))

  assert.equal(paths.length, 2)
  assert.ok(paths[0].length > 16)
  assert.ok(Math.abs(box.minX - 0) < 1e-6 && Math.abs(box.maxX - 7) < 1e-6)
  // the quarter arc stays in the first quadrant
  assert.ok(paths[1].every(point => point.x >= -1e-9 && point.y >= -1e-9))
})

test('a closed polyline comes back closed', () => {
  const poly = '0\nLWPOLYLINE\n8\n0\n90\n3\n70\n1\n10\n0\n20\n0\n10\n4\n20\n0\n10\n4\n20\n3\n'
  const { paths } = readDxfShapes(dxf(poly))

  assert.equal(paths.length, 1)
  assert.equal(paths[0].length, 4)
  assert.deepEqual(paths[0][0], paths[0][3])
})

test('a drawing with nothing to draw, or text that is not a DXF, is refused', () => {
  assert.throws(() => readDxfShapes(dxf('')), /nothing/i)
  assert.throws(() => readDxfShapes('this is not a dxf'), /nothing|DXF/i)
})

test('non-finite coordinates are dropped instead of spoiling the box', () => {
  const { box } = readDxfShapes(dxf(line(0, 0, 4, 3) + line(Number.NaN, 0, 1, 1)))

  assert.deepEqual(box, { minX: 0, minY: 0, maxX: 4, maxY: 3 })
})

test('an arc with an enormous or infinite angle does not hang and is left out', () => {
  const arcWith = (start: string, end: string) => `0\nARC\n8\n0\n10\n0\n20\n0\n30\n0\n40\n1\n50\n${start}\n51\n${end}\n`
  const ok = line(0, 0, 1, 1)
  for (const [start, end] of [['1e20', '10'], ['0', '1e999'], ['0', '36000000'], ['-1e999', '5']]) {
    const { paths } = readDxfShapes(dxf(arcWith(start, end) + ok))
    assert.ok(paths.every(path => path.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))))
    assert.ok(paths.every(path => path.length <= 100))
  }
})

test('a circle with an infinite or enormous radius is left out', () => {
  const circle = (radius: string) => `0\nCIRCLE\n8\n0\n10\n0\n20\n0\n30\n0\n40\n${radius}\n`
  const { paths } = readDxfShapes(dxf(circle('1e999') + circle('1e300') + line(0, 0, 2, 2)))
  assert.equal(paths.length, 1)
})

test('paper-space and hidden entities are not part of the plan', () => {
  const paper = '0\nLINE\n8\n0\n67\n1\n10\n0\n20\n0\n30\n0\n11\n9999\n21\n9999\n31\n0\n'
  const { box } = readDxfShapes(dxf(line(0, 0, 4, 3) + paper))
  assert.deepEqual(box, { minX: 0, minY: 0, maxX: 4, maxY: 3 })
})

test('the unit a file declares gives metres per unit, and a file that says nothing gets a plausible size', async () => {
  const { guessMetresPerUnit, metresPerUnit } = await import('./dxfShapes.ts')
  assert.equal(metresPerUnit(4), 0.001)
  assert.equal(metresPerUnit(5), 0.01)
  assert.equal(metresPerUnit(6), 1)
  assert.equal(metresPerUnit(0), undefined)
  assert.equal(metresPerUnit(undefined), undefined)
  // a 20 m house: 20 units in metres, 20 000 in millimetres
  assert.equal(guessMetresPerUnit(20), 1)
  assert.equal(guessMetresPerUnit(20_000), 0.001)
  assert.equal(guessMetresPerUnit(2_880_000), 0.001)
  assert.equal(guessMetresPerUnit(0), 1)
  // a 30 m building in centimetres
  assert.equal(guessMetresPerUnit(3000), 0.01)
})
