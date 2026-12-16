import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addInstance, applyVorlage, EMPTY_FLAT, type AnlState } from './model.ts'
import { VORLAGE_TGA } from './vorlageTga.ts'
import { readVorlageIfc, writeVorlageIfc } from './vorlageIfc.ts'
import { appendSpatial, readSpatialIfc, type SpatialRow } from './spatialIfc.ts'
import { spatialInstancesOf, withFileInstances } from './instanceFile.ts'

const rows: SpatialRow[] = [
  { id: 'a', kind: 'site', name: 'Gelände', parentId: null },
  { id: 'b', kind: 'building', name: 'Haus 1', parentId: 'a' },
  { id: 'd', kind: 'storey', name: 'EG', parentId: 'b', elevation: 3 },
  { id: 'e', kind: 'space', name: 'Technik', parentId: 'd', number: '1.01' },
  { id: 'f', kind: 'space', name: 'Lager', parentId: 'd', number: '1.02' },
]
let n = 0
const state0: AnlState = applyVorlage({ id: 'x', name: 'x', nodes: VORLAGE_TGA.slice(0, 1) }, () => `v${++n}`, EMPTY_FLAT)

test('the Exemplare in the Räume are written into the file and come back in the same Raum, at the same spot', () => {
  const families = Object.values(state0.nodes).filter(node => node.kind === 'family')
  assert.ok(families.length >= 2)
  let state = state0
  const put = (nodeId: string, room: string, position?: { x: number; y: number }) => {
    const result = addInstance(state, nodeId, { id: room, label: room }, () => `i${++n}`, position)
    assert.ok(result.ok)
    state = result.state
  }
  put(families[0].id, 'e', { x: 1.25, y: -3.5 })
  put(families[0].id, 'f')
  put(families[1].id, 'e', { x: 4, y: 2 })
  const text = appendSpatial(writeVorlageIfc(state, 'Konzept', 'Konzept.ifc'), rows, spatialInstancesOf(state, rows))
  const read = readVorlageIfc(text)
  assert.ok(read.ok && read.skipped === 0)
  const back = withFileInstances(read.state, text)
  const rooms = readSpatialIfc(text)
  const roomId = (name: string) => rooms.find(row => row.name === name)!.id
  const list = Object.values(back.instances)
  assert.equal(list.length, 3)
  const nodeName = (id: string) => back.nodes[id].name
  const summary = list.map(item => [nodeName(item.nodeId), item.serial, item.roomId, item.position ?? null]).sort((a, b) => String(a[0]) + a[1] < String(b[0]) + b[1] ? -1 : 1)
  assert.deepEqual(summary, [
    [families[0].name, 1, roomId('Technik'), { x: 1.25, y: -3.5 }],
    [families[0].name, 2, roomId('Lager'), null],
    [families[1].name, 1, roomId('Technik'), { x: 4, y: 2 }],
  ].sort((a, b) => String(a[0]) + a[1] < String(b[0]) + b[1] ? -1 : 1))
  assert.ok(list.every(item => item.placement === 'room' && item.roomLabel!.startsWith('EG / ')))
})

test('an Exemplar in a Raum that is no longer in the structure is not written', () => {
  const family = Object.values(state0.nodes).find(node => node.kind === 'family')!
  const result = addInstance(state0, family.id, { id: 'gone', label: 'gone' }, () => 'i-gone')
  assert.ok(result.ok)
  assert.deepEqual(spatialInstancesOf(result.state, rows), [])
})

test('an Exemplar of an Objekt with a shape is written with that shape (a mapped item of the type), so other programs draw it', () => {
  const family = Object.values(state0.nodes).find(node => node.kind === 'family')!
  const geometryId = 'g1'
  const withShape: AnlState = { ...state0, families: { ...state0.families, [family.familyId!]: { ...state0.families[family.familyId!], geometryId } } }
  const added = addInstance(withShape, family.id, { id: 'e', label: 'e' }, () => 'i-shape', { x: 2, y: 3 })
  assert.ok(added.ok)
  const mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3]) }
  const text = appendSpatial(writeVorlageIfc(added.state, 'Konzept', 'Konzept.ifc', undefined, new Map([[geometryId, mesh]])), rows, spatialInstancesOf(added.state, rows))
  assert.match(text, /IFCMAPPEDITEM\(#\d+,#\d+\)/)
  assert.match(text, /'MappedRepresentation'/)
  // the element has a representation (not $) and the spot it was put at
  const element = text.split('\n').find(line => /^#\d+=IFC[A-Z]+\('[^']+',\$,'[^']*',\$,\$,#\d+,#\d+,'1'/.test(line))
  assert.ok(element, 'an element with a placement and a representation')
  assert.equal(readVorlageIfc(text).ok, true)
  assert.equal(Object.keys(withFileInstances(readVorlageIfc(text).ok ? (readVorlageIfc(text) as { state: AnlState }).state : state0, text).instances).length, 1)
})
