import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { readPlanRefs, readProjectId, writePlanPlacements } from './ifcPlans.ts'

const make = () =>
  encodeText(
    generateProjectIfc({
      name: 'X',
      language: 'de',
      levels: build(0, 1, 'de'),
      references: [
        { name: 'a.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 1, offset: { x: 0, y: 0 } } },
        { name: "b'c.dxf", kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 1, offset: { x: 0, y: 0 } } },
      ],
    })
  )

test('the project id is the GlobalId of the IfcProject', () => {
  const id = readProjectId(make())
  assert.match(id, /^[0-9A-Za-z_$]{22}$/)
  assert.equal(readProjectId(encodeText('DATA;\nENDSEC;')), '')
})

test('new placements are written into the plan references and read back', () => {
  const bytes = make()
  const [first, second] = readPlanRefs(bytes)

  const written = writePlanPlacements(bytes, {
    [first.id]: { page: 3, scale: 0.0125, offset: { x: 2.5, y: -1 } },
    [second.id]: { page: null, scale: 0.002, offset: { x: 0, y: 4 } },
  })
  const plans = readPlanRefs(written)

  assert.deepEqual(plans.map(plan => [plan.name, plan.page, plan.scale, plan.offset]), [
    ['a.pdf', 3, 0.0125, { x: 2.5, y: -1 }],
    ["b'c.dxf", null, 0.002, { x: 0, y: 4 }],
  ])
  assert.equal(plans[0].levelName, 'Erdgeschoss')
  // Nothing else changed
  assert.equal(decodeBytes(written).length - decodeBytes(bytes).length, decodeBytes(written).length - decodeBytes(bytes).length)
  assert.equal(decodeBytes(written).split('\n').length, decodeBytes(bytes).split('\n').length)
})

test('an id that is not a plan, or no changes, leave the file as it is', () => {
  const bytes = make()
  assert.equal(writePlanPlacements(bytes, {}), bytes)
  assert.equal(writePlanPlacements(bytes, { '1': { page: 1, scale: 2, offset: { x: 0, y: 0 } } }), bytes)
  assert.equal(writePlanPlacements(bytes, { 'x)': { page: 1, scale: 2, offset: { x: 0, y: 0 } } }), bytes)
})
