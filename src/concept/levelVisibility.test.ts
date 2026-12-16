import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allLeaves, buildMenu, isolate, perimeterShown, roomKey, stateOf, toggle, wallShown, WALLS_EXTERIOR, WALLS_INTERIOR, PERIMETER, levelKey, type VisInput, type VisLabels } from './levelVisibility.ts'

const labels: VisLabels = { plan: 'Plan', rooms: 'Rooms', perimeter: 'Perimeter', walls: 'Walls', exterior: 'Exterior', interior: 'Interior', levels: 'Levels' }
const input: VisInput = { hasPlan: true, hasPerimeter: true, exteriorWalls: true, interiorWalls: true, rooms: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], levels: [], categories: [] }

test('the menu lists only the categories the view has', () => {
  assert.deepEqual(buildMenu(input, labels).elements.map(node => node.id), ['plan', 'rooms', 'perimeter', 'walls'])
  assert.deepEqual(buildMenu({ ...input, hasPlan: false, rooms: [], interiorWalls: false, levels: [{ id: 'L1', label: '1' }] }, labels).elements.map(node => node.id), ['perimeter', 'walls'])
  assert.deepEqual(buildMenu({ ...input, levels: [{ id: 'L1', label: '1' }, { id: 'L2', label: '2' }] }, labels).elements.at(-1)?.leaves, [levelKey('L1'), levelKey('L2')])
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
  assert.deepEqual(menu.categories.map(node => node.label), ['Wasser', 'Gas'])
  assert.deepEqual(menu.categories[0].leaves, ['cat:s1', 'cat:s2'])
  assert.deepEqual(menu.categories[1].leaves, ['cat:k2'])
  assert.equal(menu.categories[0].color, '#00f')
  const everything = allLeaves(menu)
  const hidden = isolate(new Set([PERIMETER]), menu.categories[1].leaves, everything)
  assert.deepEqual([...hidden].sort(), [PERIMETER, 'cat:s1', 'cat:s2'].sort())
})

test('a Kategorie with nothing in the view is greyed out and locked, and a half-present one only offers what is there', () => {
  const menu = buildMenu({ ...input, categories: [{ id: 'k1', label: 'Wasser', present: false, children: [{ id: 's1', label: 'A', present: false }] }, { id: 'k2', label: 'Gas', present: true, children: [{ id: 's2', label: 'B', present: true }, { id: 's3', label: 'C', present: false }] }, { id: 'k3', label: 'Luft', present: false, children: [] }] }, labels)
  assert.equal(menu.categories[0].disabled, true)
  assert.deepEqual(menu.categories[0].leaves, [])
  assert.deepEqual(menu.categories[0].children.map(child => child.disabled), [true])
  assert.deepEqual(menu.categories[1].leaves, ['cat:s2'])
  assert.deepEqual(menu.categories[1].children.map(child => child.disabled ?? false), [false, true])
  assert.equal(menu.categories[2].disabled, true)
  assert.deepEqual(allLeaves(menu).filter(key => key.startsWith('cat:')), ['cat:s2'])
})
