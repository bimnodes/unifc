import assert from 'node:assert/strict'
import test from 'node:test'
import { CATALOG_TREE, leavesOf } from '../newProject/catalog/hlsk.ts'
import { planSets } from './planSets.ts'

const levels = [
  { name: 'EG', elevation: 0 },
  { name: 'OG 1', elevation: 3 },
]

test('with nothing ticked only the coordination set exists', () => {
  const sets = planSets([], levels)
  assert.deepEqual(sets.map(set => set.code), ['400'])
  assert.equal(sets[0].name, null)
})

test('a set has a 2D plan per level and one 3D view last', () => {
  const [coordination] = planSets([], levels)
  assert.deepEqual(coordination.views.map(view => view.kind), ['plan', 'plan', '3d'])
  assert.deepEqual(coordination.views.map(view => view.id), ['400|L0', '400|L1', '400|3d'])
})

test('a main group with one ticked line adds its set; the others do not', () => {
  const group = CATALOG_TREE.children[2]
  const sets = planSets([leavesOf(group.id)[0]], levels)
  assert.deepEqual(sets.map(set => set.code), ['400', group.code])
  assert.equal(sets[1].name, group.name)
})

test('sets follow the catalog order, not the ticking order', () => {
  const [a, b] = [CATALOG_TREE.children[3], CATALOG_TREE.children[1]]
  const sets = planSets([leavesOf(a.id)[0], leavesOf(b.id)[0]], levels)
  assert.deepEqual(sets.map(set => set.code), ['400', b.code, a.code])
})

test('without levels every set still has its 3D view', () => {
  const [coordination] = planSets([], [])
  assert.deepEqual(coordination.views.map(view => view.kind), ['3d'])
})

test('levels that share a name still get their own view ids', () => {
  const [coordination] = planSets([], [{ name: 'EG', elevation: 0 }, { name: 'EG', elevation: 3 }])
  assert.equal(new Set(coordination.views.map(view => view.id)).size, 3)
})
