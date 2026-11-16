import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CATALOG_TREE, catalogLabel, catalogNode, catalogState, leavesOf, matchCatalog, normalizeCatalog, nodesToWrite, toggleCatalogNode } from './hlsk.ts'

test('the catalog is 400 with the five groups of the HLSK list, their subgroups and service lines', () => {
  assert.equal(catalogLabel(CATALOG_TREE), '400 Bauwerke - Technische Anlagen')
  assert.deepEqual(CATALOG_TREE.children.map(group => group.code), ['410', '420', '430', '470', '490'])
  assert.equal(catalogNode('410')?.children.length, 7)
  assert.equal(catalogNode('410.0')?.children.length, 11)
  assert.equal(catalogNode('410.1')?.children.length, 11)
  assert.equal(catalogNode('430')?.children.length, 12)
  assert.equal(catalogNode('470')?.children.length, 6)
  assert.equal(catalogNode('490')?.children.length, 7)
})

test('ids are unique, even where the same cost group code or the same line repeats', () => {
  const ids: string[] = []
  const walk = (node: typeof CATALOG_TREE) => (ids.push(node.id), node.children.forEach(walk))
  walk(CATALOG_TREE)

  assert.equal(new Set(ids).size, ids.length)
  assert.notEqual(catalogNode('410.0')?.name, catalogNode('410.1')?.name)
  // The same line text under two parents is two nodes
  assert.equal(catalogNode('430.3.3')?.name, catalogNode('430.4.3')?.name)
  assert.notEqual(catalogNode('430.3.3')?.id, catalogNode('430.4.3')?.id)
})

test('toggling works on service lines; groups stand for their lines', () => {
  let selected = toggleCatalogNode([], '410.4')
  assert.equal(selected.length, 9)
  assert.equal(catalogState(selected, '410.4'), 'all')
  assert.equal(catalogState(selected, '410'), 'some')
  assert.equal(catalogState(selected, '420'), 'none')

  selected = toggleCatalogNode(selected, '410.4.0')
  assert.equal(catalogState(selected, '410.4'), 'some')
  selected = toggleCatalogNode(selected, '410.4.0')
  assert.equal(catalogState(selected, '410.4'), 'all')
  selected = toggleCatalogNode(selected, '410.4')
  assert.deepEqual(selected, [])

  assert.equal(toggleCatalogNode(['x'], 'nope').length, 1)
  assert.deepEqual(normalizeCatalog(['430.1', '430.1.0', 'unknown']), ['430.1.0', '430.1.1'])
  assert.equal(normalizeCatalog(['400']).length, leavesOf('400').length)
})

test('what is written is the ticked lines with all their ancestors up to 400, in catalog order', () => {
  assert.deepEqual(nodesToWrite(['490.2.0']).map(node => node.id), ['400', '490', '490.2', '490.2.0'])
  assert.deepEqual(nodesToWrite([]), [])
})

test('groups read from a file are matched to the catalog, also where a line repeats under two parents', () => {
  const read = (name: string, ...children: { name: string; children: unknown[] }[]) => ({ name, children })
  const rund = (parent: string) => read(parent, read('Luftverteilung | Isolierung für Runde Kanäle'))
  const roots = [read('400 Bauwerke - Technische Anlagen', read('430 Lüftung- und Klimatechnik', rund('431 Luftverteilung - Rund (Kunststoff)')))]

  assert.deepEqual(matchCatalog(roots), ['430.4.3'])
  assert.deepEqual(matchCatalog([read('Something else')]), [])
})
