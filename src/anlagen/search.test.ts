import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addNode, EMPTY_FLAT, type AnlState } from './model.ts'
import { searchRows } from './search.ts'

let n = 0
const id = () => `s${++n}`
const ok = <T extends { ok: boolean }>(result: T) => {
  assert.ok(result.ok)
  return result as Extract<T, { ok: true }>
}

function demo() {
  let s: AnlState = EMPTY_FLAT
  const category = ok(addNode(s, null, { kind: 'category', name: 'Wärmeversorgung' }, id))
  s = category.state
  const group = ok(addNode(s, category.value, { kind: 'group', name: 'Zentraltechnik' }, id))
  s = group.state
  const type = ok(addNode(s, group.value, { kind: 'type', ifcClass: 'IfcPumpType' }, id))
  s = type.state
  const pump = ok(addNode(s, type.value, { kind: 'family', name: 'Nassläuferpumpe', ifcClass: 'IfcPumpType' }, id))
  s = pump.state
  const other = ok(addNode(s, null, { kind: 'category', name: 'Lüftung' }, id))
  s = other.state
  return { s, category: category.value, group: group.value, type: type.value, pump: pump.value, other: other.value }
}

test('no text, no search', () => {
  const { s } = demo()
  assert.equal(searchRows(s, '', 'de'), null)
  assert.equal(searchRows(s, '   ', 'de'), null)
})

test('a name is found whatever the case, with what it sits in and what is inside it', () => {
  const { s, category, group, type, pump, other } = demo()
  const found = searchRows(s, 'ZENTRAL', 'de')!
  assert.deepEqual([...found.matches], [group])
  // the Untergruppe, its Kategorie above and everything inside; not the other Kategorie
  assert.deepEqual([...found.visible].sort(), [category, group, type, pump].sort())
  assert.deepEqual([...found.ancestors], [category])
  assert.equal(found.visible.has(other), false)
})

test('an Objekt is found with the rows above it open', () => {
  const { s, category, group, type, pump } = demo()
  const found = searchRows(s, 'läufer', 'de')!
  assert.deepEqual([...found.matches], [pump])
  assert.deepEqual([...found.ancestors].sort(), [category, group, type].sort())
})

test('an IFC type is found by its name in the language and by its IFC name', () => {
  const { s, type } = demo()
  assert.deepEqual([...searchRows(s, 'pumpe', 'de')!.matches].includes(type), true)
  assert.deepEqual([...searchRows(s, 'bomba', 'es')!.matches], [type])
  assert.deepEqual([...searchRows(s, 'IfcPumpT', 'en')!.matches], [type])
  assert.equal(searchRows(s, 'bomba', 'de')!.matches.size, 0)
})

test('nothing found shows nothing', () => {
  const { s } = demo()
  const found = searchRows(s, 'xyz', 'de')!
  assert.equal(found.visible.size, 0)
})
