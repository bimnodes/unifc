import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CATALOG, catalogNode, catalogState, normalizeCatalog, nodesToWrite, toggleCatalogNode } from './hlsk.ts'

test('the catalog has the five groups of the HLSK list, with their subgroups and services', () => {
  assert.deepEqual(CATALOG.map(group => group.code), ['410', '420', '430', '470', '490'])
  assert.equal(catalogNode('410')?.children.length, 7)
  assert.equal(catalogNode('410.0')?.children.length, 11)
  assert.equal(catalogNode('490')?.children.length, 7)
})

test('ids are unique, even where the same cost group code repeats', () => {
  const ids: string[] = []
  const walk = (nodes: typeof CATALOG) => nodes.forEach(node => (ids.push(node.id), walk(node.children)))
  walk(CATALOG)

  assert.equal(new Set(ids).size, ids.length)
  assert.notEqual(catalogNode('410.0')?.name, catalogNode('410.1')?.name)
})

test('toggling, state and normalising', () => {
  let selected = toggleCatalogNode([], '410.4')
  assert.equal(catalogState(selected, '410.4'), 'all')
  assert.equal(catalogState(selected, '410'), 'some')
  assert.equal(catalogState(selected, '420'), 'none')

  selected = toggleCatalogNode(selected, '410.4.0')
  assert.equal(catalogState(selected, '410.4'), 'some')
  selected = toggleCatalogNode(selected, '410.4')
  assert.equal(catalogState(selected, '410.4'), 'all')
  selected = toggleCatalogNode(selected, '410.4')
  assert.deepEqual(selected, [])

  assert.deepEqual(normalizeCatalog(['430', '430', 'unknown']), ['430'])
})

test('what is written is the ticked nodes with their ancestors, in catalog order', () => {
  assert.deepEqual(nodesToWrite(['490.2.0']).map(node => node.id), ['490', '490.2', '490.2.0'])
  assert.deepEqual(nodesToWrite([]), [])
})
