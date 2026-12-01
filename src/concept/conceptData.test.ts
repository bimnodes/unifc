import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONCEPT_CATEGORIES } from './conceptData.ts'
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
