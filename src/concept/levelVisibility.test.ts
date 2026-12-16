import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isolatedRoom, isolateRoom, allLeaves, buildMenu, isolate, perimeterShown, roomKey, stateOf, toggle, wallShown, WALLS_EXTERIOR, WALLS_INTERIOR, PERIMETER, levelKey, type VisInput, type VisLabels } from './levelVisibility.ts'

const labels: VisLabels = { plan: 'Plan', rooms: 'Rooms', perimeter: 'Perimeter', walls: 'Walls', exterior: 'Exterior', interior: 'Interior', levels: 'Levels' }
const input: VisInput = { hasPlan: true, hasPerimeter: true, exteriorWalls: true, interiorWalls: true, rooms: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], levels: [], categories: [] }

test('the menu lists only the categories the view has, in alphabetical order', () => {
  assert.deepEqual(buildMenu(input, labels).elements.map(node => node.id), ['perimeter', 'plan', 'rooms', 'walls'])
  assert.deepEqual(buildMenu({ ...input, hasPlan: false, rooms: [], interiorWalls: false, levels: [{ id: 'L1', label: '1' }] }, labels).elements.map(node => node.id), ['perimeter', 'walls'])
  assert.deepEqual(buildMenu({ ...input, levels: [{ id: 'L1', label: '1' }, { id: 'L2', label: '2' }] }, labels).elements.find(node => node.id === 'levels')?.leaves, [levelKey('L1'), levelKey('L2')])
})

test('the things inside an element are in alphabetical order, numbers by value', () => {
  const menu = buildMenu({ ...input, rooms: [{ id: 'x', label: '10 Bad' }, { id: 'y', label: '2 Küche' }, { id: 'z', label: '1 Flur' }] }, labels)
  assert.deepEqual(menu.elements.find(node => node.id === 'rooms')?.children.map(node => node.label), ['1 Flur', '2 Küche', '10 Bad'])
})

test('the Kategorien and their systems are in alphabetical order too', () => {
  const sys = (id: string, label: string) => ({ id, label, present: true })
  const menu = buildMenu({ ...input, categories: [{ id: 'c2', label: 'Lüftung', present: true, children: [sys('s2', 'Zuluft'), sys('s1', 'Abluft')] }, { id: 'c1', label: 'Heizung', present: true, children: [] }] }, labels)
  assert.deepEqual(menu.categories.map(node => node.label), ['Heizung', 'Lüftung'])
  assert.deepEqual(menu.categories[1].children.map(node => node.label), ['Abluft', 'Zuluft'])
})

test('the eye hides a category, shows it again, and shows one that is half hidden', () => {
  const walls = [WALLS_EXTERIOR, WALLS_INTERIOR]
  const hidden = toggle(new Set(), walls)
  assert.equal(stateOf(hidden, walls), 'hidden')
  assert.equal(stateOf(toggle(hidden, walls), walls), 'shown')
  const mixed = toggle(new Set(), [WALLS_EXTERIOR])
  assert.equal(stateOf(mixed, walls), 'mixed')
  assert.equal(stateOf(toggle(mixed, walls), walls), 'hidden')
})

test('isolating a room hides every other room, the walls, the perimeter and the plan; again shows all', () => {
  const everything = allLeaves(buildMenu(input, labels))
  const hidden = isolate(new Set(), [roomKey('a')], everything)
  assert.deepEqual([...hidden].sort(), everything.filter(key => key !== roomKey('a')).sort())
  assert.equal(isolate(hidden, [roomKey('a')], everything).size, 0)
})

test('isolating a level leaves the categories as they are, and the levels as the other dimension', () => {
  const two = { ...input, levels: [{ id: 'L1', label: '1' }, { id: 'L2', label: '2' }] }
  const everything = allLeaves(buildMenu(two, labels))
  const start = new Set([PERIMETER])
  const hidden = isolate(start, [levelKey('L1')], everything)
  assert.ok(hidden.has(PERIMETER) && hidden.has(levelKey('L2')) && !hidden.has(levelKey('L1')))
  const back = isolate(hidden, [levelKey('L1')], everything)
  assert.deepEqual([...back], [PERIMETER])
})

test('a wall is drawn when its kind and its level are both shown', () => {
  assert.equal(wallShown(new Set([WALLS_EXTERIOR]), 'L1', true), false)
  assert.equal(wallShown(new Set([WALLS_EXTERIOR]), 'L1', false), true)
  assert.equal(wallShown(new Set([levelKey('L1')]), 'L1', false), false)
  assert.equal(perimeterShown(new Set([levelKey('L1')]), 'L2'), true)
})

test('the Kategorien of the project are their own section, isolated on their own', () => {
  const withCategories: VisInput = { ...input, categories: [{ id: 'k1', label: 'Wasser', color: '#00f', present: true, children: [{ id: 's1', label: 'Trinkwasser', present: true }, { id: 's2', label: 'Abwasser', present: true }] }, { id: 'k2', label: 'Gas', present: true, children: [] }] }
  const menu = buildMenu(withCategories, labels)
  const named = (label: string) => menu.categories.find(node => node.label === label)!
  assert.deepEqual(menu.categories.map(node => node.label), ['Gas', 'Wasser'])
  assert.deepEqual([...named('Wasser').leaves].sort(), ['cat:s1', 'cat:s2'])
  assert.deepEqual(named('Gas').leaves, ['cat:k2'])
  assert.equal(named('Wasser').color, '#00f')
  const everything = allLeaves(menu)
  const hidden = isolate(new Set([PERIMETER]), named('Gas').leaves, everything)
  assert.deepEqual([...hidden].sort(), [PERIMETER, 'cat:s1', 'cat:s2'].sort())
})

test('a Kategorie with nothing in the view is greyed out and locked, and a half-present one only offers what is there', () => {
  const menu = buildMenu({ ...input, categories: [{ id: 'k1', label: 'Wasser', present: false, children: [{ id: 's1', label: 'A', present: false }] }, { id: 'k2', label: 'Gas', present: true, children: [{ id: 's2', label: 'B', present: true }, { id: 's3', label: 'C', present: false }] }, { id: 'k3', label: 'Luft', present: false, children: [] }] }, labels)
  const named = (label: string) => menu.categories.find(node => node.label === label)!
  assert.equal(named('Wasser').disabled, true)
  assert.deepEqual(named('Wasser').leaves, [])
  assert.deepEqual(named('Wasser').children.map(child => child.disabled), [true])
  assert.deepEqual(named('Gas').leaves, ['cat:s2'])
  assert.deepEqual(named('Gas').children.map(child => child.disabled ?? false), [false, true])
  assert.equal(named('Luft').disabled, true)
  assert.deepEqual(allLeaves(menu).filter(key => key.startsWith('cat:')), ['cat:s2'])
})

test('isolating a Raum from the list touches only the Räume, and is told apart from a plain hide', () => {
  const ids = ['a', 'b', 'c']
  const start = new Set([PERIMETER])
  const one = isolateRoom(start, ids, 'b')
  assert.deepEqual([...one].sort(), [PERIMETER, roomKey('a'), roomKey('c')].sort())
  assert.equal(isolatedRoom(one, ids), 'b')
  assert.equal(isolatedRoom(new Set([roomKey('a')]), ids), null)
  assert.deepEqual([...isolateRoom(one, ids, 'b')], [PERIMETER])
})

test('a Kategorie with nothing in the view is greyed but can be browsed down to its Objekte, which can be inserted', () => {
  const objekt = (id: string, present: boolean) => ({ id, label: id, present, insertable: true })
  const menu = buildMenu({ ...input, categories: [{ id: 'k', label: 'Wasser', present: false, children: [{ id: 'g', label: 'Pumpen', present: false, children: [{ id: 't', label: 'IfcPumpType', present: false, children: [objekt('o1', false), objekt('o2', true)] }] }] }] }, labels)
  const category = menu.categories[0]
  assert.equal(category.children[0].children[0].children.length, 2)
  const [a, b] = category.children[0].children[0].children
  assert.deepEqual([a.disabled, a.leaves, a.insert], [true, [], 'o1'])
  assert.deepEqual([b.disabled ?? false, b.insert], [false, 'o2'])
  // the parts above the present Objekt are not greyed any more; the Kategorie stands for it
  assert.deepEqual(category.leaves, ['cat:o2'])
  assert.equal(category.disabled ?? false, false)
  // nothing present at all: greyed, no leaves, yet still holds its children
  const none = buildMenu({ ...input, categories: [{ id: 'k', label: 'Wasser', present: false, children: [{ id: 'o1', label: 'o1', present: false, insertable: true }] }] }, labels).categories[0]
  assert.deepEqual([none.disabled, none.leaves, none.children.length], [true, [], 1])
})

test('the Exemplare in the view are listed in Elemente, each a leaf of its own that can be hidden and tells which Exemplar it is', () => {
  const menu = buildMenu({ ...input, instances: [{ id: 'i2', label: 'Pumpe 002' }, { id: 'i1', label: 'Pumpe 001' }] }, { ...labels, instances: 'Objekte' })
  const group = menu.elements.find(node => node.id === 'instances')!
  assert.deepEqual(group.children.map(node => [node.label, node.instance, node.leaves]), [['Pumpe 001', 'i1', ['inst:i1']], ['Pumpe 002', 'i2', ['inst:i2']]])
  assert.equal(buildMenu(input, labels).elements.some(node => node.id === 'instances'), false)
})
