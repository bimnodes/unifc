import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONCEPT_CATEGORIES, conceptSelectionOf, pickedVorlage } from './conceptData.ts'
import { applyVorlage, EMPTY_FLAT } from '../anlagen/model.ts'
import { VORLAGE_TGA } from '../anlagen/vorlageTga.ts'

test('every Kategorie of the Vorlage is offered, in the Vorlage order', () => {
  assert.deepEqual(
    CONCEPT_CATEGORIES.map(category => category.name),
    VORLAGE_TGA.filter(node => node.kind === 'category').map(node => node.name),
  )
})

test('every Untergruppe and every Objekt has a unique key, and the keys add up', () => {
  const groupKeys = CONCEPT_CATEGORIES.flatMap(category => category.groups.map(group => group.key))
  assert.equal(new Set(groupKeys).size, groupKeys.length)
  const objectKeys = CONCEPT_CATEGORIES.flatMap(category => category.keys)
  assert.equal(new Set(objectKeys).size, objectKeys.length)
  for (const category of CONCEPT_CATEGORIES) {
    assert.equal(category.keys.length, category.groups.reduce((sum, group) => sum + group.keys.length, 0))
    assert.ok(category.groups.every(group => group.keys.length > 0))
  }
})

test('pickedVorlage keeps exactly the Objekte picked and drops what is left empty', () => {
  const all = new Set(CONCEPT_CATEGORIES.flatMap(category => category.keys))
  const count = (nodes: { kind: string; children?: unknown[] }[]): number => nodes.reduce((sum, node) => sum + (node.kind === 'family' ? 1 : count((node.children ?? []) as never)), 0)
  assert.equal(count(pickedVorlage(all)), all.size)
  assert.deepEqual(pickedVorlage(new Set()), [])
  const one = CONCEPT_CATEGORIES[0].keys[0]
  const result = pickedVorlage(new Set([one]))
  assert.equal(result.length, 1)
  assert.equal(count(result), 1)
})

test('conceptSelectionOf reads back what pickedVorlage built', () => {
  const picked = new Set([CONCEPT_CATEGORIES[0].keys[0], CONCEPT_CATEGORIES[2].keys[1]])
  const state = applyVorlage({ id: 'k', name: 'k', nodes: pickedVorlage(picked) }, undefined, EMPTY_FLAT)
  const back = conceptSelectionOf(state)
  assert.deepEqual([...back.picked].sort(), [...picked].sort())
  assert.deepEqual([...back.selected].sort(), [CONCEPT_CATEGORIES[0].name, CONCEPT_CATEGORIES[2].name].sort())
  assert.equal(back.groupsOn.size, 2)
})
