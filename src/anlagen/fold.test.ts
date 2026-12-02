import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyVorlage, EMPTY_FLAT, foldableIds, childrenOf } from './model.ts'
import { VORLAGE_TGA } from './vorlageTga.ts'
import { collapseStep, expandStep } from './fold.ts'

let n = 0
const state = applyVorlage({ id: 'x', name: 'x', nodes: VORLAGE_TGA.slice(0, 1) }, () => `v${++n}`, EMPTY_FLAT)
const foldable = foldableIds(state, childrenOf(state, null).map(node => node.id))
const depthOf = (id: string): number => (state.nodes[id].parentId ? 1 + depthOf(state.nodes[id].parentId!) : 0)

test('expanding from all folded opens one level per press until nothing is left', () => {
  let closed: ReadonlySet<string> = new Set(foldable)
  const levels: number[] = []
  for (let press = 0; press < 10; press++) {
    const next = expandStep(state, foldable, closed)
    if (!next) break
    levels.push(...[...closed].filter(id => !next.has(id)).map(depthOf).slice(0, 1))
    closed = next
  }
  assert.deepEqual(levels, [0, 1, 2])
  assert.equal(closed.size, 0)
  assert.equal(expandStep(state, foldable, closed), null)
})

test('collapsing from all open closes the deepest level first, down to nothing open', () => {
  let closed: ReadonlySet<string> = new Set()
  const levels: number[] = []
  for (let press = 0; press < 10; press++) {
    const next = collapseStep(state, foldable, closed)
    if (!next) break
    levels.push(...[...next].filter(id => !closed.has(id)).map(depthOf).slice(0, 1))
    closed = next
  }
  assert.deepEqual(levels, [2, 1, 0])
  assert.equal(closed.size, foldable.length)
  assert.equal(collapseStep(state, foldable, closed), null)
})
