import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { readCatalogSelection } from './ifcCatalog.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { readStructureFromText } from './ifcStructure.ts'

const make = (catalog: string[]) => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog }))

test('a file without a catalog gets the chosen lines, and reads them back', () => {
  const written = writeCatalog(make([]), ['410.0.1', '430.4.3', '490.6.1'])

  assert.deepEqual(readCatalogSelection(written).sort(), ['410.0.1', '430.4.3', '490.6.1'])
  // The rest of the file is where it was
  const text = decodeBytes(written)
  assert.equal(readStructureFromText(text)[0].children[0].children[0].children.length, 3)
  assert.match(text, /ENDSEC;\s*END-ISO-10303-21;\s*$/)
})

test('a new choice replaces the old one, nothing is left over', () => {
  const first = writeCatalog(make(['410.0.1', '410.0.2']), ['420.0.0'])
  assert.deepEqual(readCatalogSelection(first), ['420.0.0'])

  const text = decodeBytes(first)
  // 400, 420, the subgroup and the line
  assert.equal((text.match(/IFCGROUP/g) ?? []).length, 4)
  assert.equal((text.match(/IFCRELASSIGNSTOGROUP/g) ?? []).length, 3)
})

test('clearing the choice removes every catalog group and relation', () => {
  const cleared = decodeBytes(writeCatalog(make(['410.0.1', '470.0.0']), []))

  assert.doesNotMatch(cleared, /IFCGROUP|IFCRELASSIGNSTOGROUP/)
  assert.deepEqual(readCatalogSelection(encodeText(cleared)), [])
})

test('new entities continue the numbering, and other groups are not touched', () => {
  const other = ["#900=IFCGROUP('x',$,'Mine',$,'other');", '#901=IFCRELASSIGNSTOGROUP(' + "'y',$,$,$,(#900),$,#900);"].join('\n')
  const base = decodeBytes(make([])).replace('ENDSEC;\nEND-ISO', other + '\nENDSEC;\nEND-ISO')
  const text = decodeBytes(writeCatalog(encodeText(base), ['410.0.1']))

  assert.match(text, /#900=IFCGROUP\('x',\$,'Mine'/)
  assert.match(text, /#901=IFCRELASSIGNSTOGROUP/)
  assert.match(text, /#902=IFCGROUP/)
  // Numbers are unique
  const ids = [...text.matchAll(/^#(\d+)=/gm)].map(match => match[1])
  assert.equal(new Set(ids).size, ids.length)
})
