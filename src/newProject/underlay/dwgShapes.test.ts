import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shapesFromDwg } from './dwgShapes.ts'

const model = { name: '*Model_Space', handle: '1F' }
const db = (entities: any[], blocks: Array<{ name: string; handle: string; entities: any[] }> = [], layers: any[] = []) => ({
  entities,
  tables: { BLOCK_RECORD: { entries: [model, ...blocks] }, LAYER: { entries: layers } },
})
const base = { ownerBlockRecordSoftId: '1F', layer: '0', isVisible: true }
const line = (x1: number, y1: number, x2: number, y2: number, extra = {}) => ({ ...base, type: 'LINE', startPoint: { x: x1, y: y1, z: 0 }, endPoint: { x: x2, y: y2, z: 0 }, ...extra })

test('lines of the model space become paths with their box', () => {
  const { paths, box } = shapesFromDwg(db([line(0, 0, 10, 0), line(10, 0, 10, 6)]))
  assert.equal(paths.length, 2)
  assert.deepEqual(box, { minX: 0, minY: 0, maxX: 10, maxY: 6 })
})

test('paper space, hidden entities and layers that are off are left out', () => {
  const { paths } = shapesFromDwg(
    db(
      [line(0, 0, 1, 0), line(0, 0, 5, 5, { ownerBlockRecordSoftId: '50' }), line(0, 0, 7, 7, { isVisible: false }), line(0, 0, 9, 9, { layer: 'Off' })],
      [],
      [{ name: 'Off', off: true }],
    ),
  )
  assert.equal(paths.length, 1)
})

test('a closed polyline comes back closed and a bulge becomes an arc', () => {
  const square = { ...base, type: 'LWPOLYLINE', flag: 512, vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }] }
  const half = { ...base, type: 'LWPOLYLINE', flag: 0, vertices: [{ x: 0, y: 0, bulge: 1 }, { x: 2, y: 0 }] }
  const { paths, box } = shapesFromDwg(db([square, half]))
  assert.deepEqual(paths[0][0], paths[0][paths[0].length - 1])
  assert.ok(paths[1].length > 4)
  // a half circle from (0,0) to (2,0), counter-clockwise, bulges below the chord
  assert.ok(Math.abs(Math.min(...paths[1].map(point => point.y)) + 1) < 1e-6)
  assert.ok(box.minY < -0.99)
})

test('a block is drawn where it is inserted, moved, scaled and turned', () => {
  const block = { name: 'door', handle: 'A', entities: [line(0, 0, 1, 0)] }
  const insert = { ...base, type: 'INSERT', name: 'door', insertionPoint: { x: 10, y: 20, z: 0 }, xScale: 2, rotation: Math.PI / 2 }
  const { paths } = shapesFromDwg(db([insert], [block]))
  assert.equal(paths.length, 1)
  assert.ok(Math.abs(paths[0][0].x - 10) < 1e-9 && Math.abs(paths[0][0].y - 20) < 1e-9)
  assert.ok(Math.abs(paths[0][1].x - 10) < 1e-9 && Math.abs(paths[0][1].y - 22) < 1e-9)
})

test('a block that contains itself stops instead of looping', () => {
  const insert = { ...base, type: 'INSERT', name: 'loop', insertionPoint: { x: 0, y: 0, z: 0 }, xScale: 1, rotation: 0 }
  const block = { name: 'loop', handle: 'B', entities: [line(0, 0, 1, 1), insert] }
  const { paths } = shapesFromDwg(db([insert], [block]))
  assert.ok(paths.length > 0 && paths.length <= 10)
})

test('a drawing without anything to draw says so as a DWG', () => {
  assert.throws(() => shapesFromDwg(db([])), /DWG has nothing to draw/)
})
