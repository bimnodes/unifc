import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { readCatalogFromText, readCatalogSelection } from './ifcCatalog.ts'
import { encodeText } from './ifcSetup.ts'

const make = (catalog: string[]) => generateProjectIfc({ name: 'X', language: 'de', levels: build(0, 0, 'de'), references: [], catalog })

test('reads back the groups the journey wrote, as a tree under the 400 group', () => {
  const roots = readCatalogFromText(make(['430.1.0', '410.1.0']))

  assert.equal(roots.length, 1)
  assert.equal(roots[0].name, '400 Bauwerke - Technische Anlagen')
  assert.deepEqual(roots[0].children.map(group => group.name), ['410 Abwasser-, Wasser- und Gasanlagen', '430 Lüftung- und Klimatechnik'])
  assert.deepEqual(roots[0].children[0].children.map(group => group.name), ['411 Abwasserleitungen'])
})

test('a file without a catalog has none', () => {
  assert.deepEqual(readCatalogFromText(make([])), [])
})

test('other IfcGroups are not part of the catalog', () => {
  const text = make(['430.1.0']).replace('ENDSEC;\nEND-ISO', "#999=IFCGROUP('x',$,'Mine',$,'other');\nENDSEC;\nEND-ISO")
  assert.deepEqual(readCatalogFromText(text)[0].children.map(group => group.name), ['430 Lüftung- und Klimatechnik'])
  assert.deepEqual(readCatalogSelection(encodeText(text)), ['430.1.0'])
})
