import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { readPlanRefsFromText } from './ifcPlans.ts'

const make = (references: Parameters<typeof generateProjectIfc>[0]['references']) =>
  generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 2, 'de'), references })

test('a plan on a floor is read back with its floor, page, scale and position', () => {
  const plans = readPlanRefsFromText(
    make([
      { name: 'grundriss.pdf', kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: 2, scale: 0.0125, offset: { x: 1.5, y: -3.25 } } },
      { name: 'keller.dxf', kind: 'attachment', levelName: '-1. Untergeschoss', plan: { page: null, scale: 0.001, offset: { x: 0, y: 0 } } },
    ])
  )

  assert.equal(plans.length, 2)
  assert.deepEqual(
    plans.map(({ name, levelName, elevation, page, scale, offset }) => ({ name, levelName, elevation, page, scale, offset })),
    [
      { name: 'grundriss.pdf', levelName: '1. Obergeschoss', elevation: 3, page: 2, scale: 0.0125, offset: { x: 1.5, y: -3.25 } },
      { name: 'keller.dxf', levelName: '-1. Untergeschoss', elevation: -3, page: null, scale: 0.001, offset: { x: 0, y: 0 } },
    ]
  )
})

test('files without placement (a DWG, the linked model) are not plans', () => {
  const text = make([
    { name: 'a.dwg', kind: 'attachment', levelName: 'Erdgeschoss' },
    { name: 'm.ifc', kind: 'linked-model' },
    { name: 'b.pdf', kind: 'attachment' },
  ])

  assert.deepEqual(readPlanRefsFromText(text), [])
})

test('a mark with a broken scale is ignored', () => {
  const text = make([{ name: 'a.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 1, offset: { x: 0, y: 0 } } }]).replace('scale=1 ', 'scale=0 ')
  assert.deepEqual(readPlanRefsFromText(text), [])
})
