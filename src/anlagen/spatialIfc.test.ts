import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyVorlage, EMPTY_FLAT } from './model.ts'
import { VORLAGE_TGA } from './vorlageTga.ts'
import { readVorlageIfc, writeVorlageIfc } from './vorlageIfc.ts'
import { appendSpatial, readSpatialIfc, type SpatialRow } from './spatialIfc.ts'

const rows: SpatialRow[] = [
  { id: 'a', kind: 'site', name: 'Baugrundstück', parentId: null, elevation: 112.7, orientation: 30 },
  { id: 'b', kind: 'building', name: 'Haus 1', parentId: 'a' },
  { id: 'c', kind: 'storey', name: 'UG', parentId: 'b', elevation: -3 },
  { id: 'd', kind: 'storey', name: 'EG', parentId: 'b', elevation: 0 },
  { id: 'e', kind: 'space', name: 'Technikzentrale', parentId: 'd', number: '1.01' },
  { id: 'f', kind: 'space', name: 'Hausanschluss Süd', parentId: 'd', number: '1.02' },
]
let n = 0
const base = writeVorlageIfc(applyVorlage({ id: 'x', name: 'x', nodes: VORLAGE_TGA.slice(0, 1) }, () => `v${++n}`, EMPTY_FLAT), 'Konzept', 'Konzept.ifc')

test('the structure written into a Vorlage file is read back as it was', () => {
  const back = readSpatialIfc(appendSpatial(base, rows))
  const plain = (list: SpatialRow[]) => list.map(({ kind, name, elevation, number, orientation }) => ({ kind, name, elevation, number, orientation }))
  assert.deepEqual(plain(back), plain(rows))
  // each row hangs under the same parent as before
  const nameOfParent = (list: SpatialRow[], row: SpatialRow) => list.find(item => item.id === row.parentId)?.name ?? null
  assert.deepEqual(back.map(row => nameOfParent(back, row)), rows.map(row => nameOfParent(rows, row)))
})

test('the Vorlage part still reads back without skipping anything, and no structure writes nothing', () => {
  const read = readVorlageIfc(appendSpatial(base, rows))
  assert.ok(read.ok && read.skipped === 0)
  assert.equal(appendSpatial(base, []), base)
  assert.deepEqual(readSpatialIfc(base), [])
})

test('the outline of a room is written as its footprint and read back', () => {
  const outline = [{ x: 0.5, y: 0.25 }, { x: 4.5, y: 0.25 }, { x: 4.5, y: 3.75 }, { x: 0.5, y: 3.75 }]
  const withShape = rows.map(row => (row.id === 'e' ? { ...row, outline } : row))
  const text = appendSpatial(base, withShape)
  assert.match(text, /IFCEXTRUDEDAREASOLID\(#\d+,#\d+,#\d+,3\.000000\)/)
  const back = readSpatialIfc(text)
  assert.deepEqual(back.find(row => row.name === 'Technikzentrale')?.outline, outline)
  assert.equal(back.find(row => row.name === 'Hausanschluss Süd')?.outline, undefined)
  // The Vorlage part is untouched
  const read = readVorlageIfc(text)
  assert.ok(read.ok && read.skipped === 0)
})

test('a clockwise outline is written counter-clockwise', () => {
  const clockwise = [{ x: 0, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 0 }]
  const back = readSpatialIfc(appendSpatial(base, rows.map(row => (row.id === 'e' ? { ...row, outline: clockwise } : row)))).find(row => row.name === 'Technikzentrale')?.outline ?? []
  const area = back.reduce((sum, p, i) => sum + p.x * back[(i + 1) % back.length].y - back[(i + 1) % back.length].x * p.y, 0)
  assert.ok(area > 0)
})

test('the perimeter of a building (the outline of its Ebene) is written and read back', () => {
  const storey = rows.find(row => row.kind === 'storey')!
  const perimeter = [{ x: -0.5, y: -0.5 }, { x: 20, y: -0.5 }, { x: 20, y: 15 }, { x: -0.5, y: 15 }]
  const back = readSpatialIfc(appendSpatial(base, rows.map(row => (row.id === storey.id ? { ...row, outline: perimeter } : row))))
  assert.deepEqual(back.find(row => row.name === storey.name)?.outline, perimeter)
  assert.equal(back.find(row => row.kind === 'site')?.outline, undefined)
})

test('the walls of an Ebene are written as IfcWalls of their type, contained in the Ebene, and read back', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
  const walls = [{ corners: rect(0, 0, 10, 0.3), exterior: true }, { corners: rect(4.9, 0.3, 5.1, 4.7), exterior: false }, { corners: rect(0, 4.7, 10, 5), exterior: true }]
  const text = appendSpatial(base, rows.map(row => (row.id === 'd' ? { ...row, walls } : row)))
  assert.equal((text.match(/=IFCWALL\(/g) ?? []).length, 3)
  assert.equal((text.match(/=IFCWALLTYPE\(/g) ?? []).length, 2)
  assert.match(text, /IFCWALLTYPE\('[^']+',\$,'Au.*wand 30 cm'/)
  assert.match(text, /IFCWALLTYPE\('[^']+',\$,'Innenwand 20 cm'/)
  assert.match(text, /IFCMATERIALLAYER\(#\d+,0\.2/)
  assert.match(text, /IFCRELCONTAINEDINSPATIALSTRUCTURE\(/)
  const back = readSpatialIfc(text).find(row => row.name === 'EG')!
  assert.equal(back.walls?.length, 3)
  assert.deepEqual(back.walls?.map(wall => wall.exterior), [true, false, true])
  assert.deepEqual(back.walls?.[1].corners, walls[1].corners)
  assert.equal(readSpatialIfc(text).find(row => row.name === 'UG')?.walls, undefined)
})
