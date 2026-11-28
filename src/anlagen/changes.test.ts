import test from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_FLAT, addNode, renameNode, moveNode, deleteCascade, setNodeCode } from './model.ts'
import { diffStates } from './changes.ts'

let n = 0
const id = () => `t-${++n}`

function base() {
  let s = EMPTY_FLAT
  const a = addNode(s, null, { kind: 'category', name: 'A' }, id)
  if (!a.ok) throw new Error('a')
  s = a.state
  const b = addNode(s, null, { kind: 'category', name: 'B' }, id)
  if (!b.ok) throw new Error('b')
  s = b.state
  const g = addNode(s, a.value, { kind: 'group', name: 'G' }, id)
  if (!g.ok) throw new Error('g')
  return { s: g.state, a: a.value, b: b.value, g: g.value }
}

test('the same state has no changes', () => {
  const { s } = base()
  assert.deepEqual(diffStates(s, s), [])
})

test('an added node, a rename, a move and a removal are each reported once, in the order of the state', () => {
  const { s, a, b, g } = base()
  let t = s
  const added = addNode(t, b, { kind: 'group', name: 'New' }, id)
  assert.ok(added.ok)
  t = (added as { state: typeof s }).state
  const renamed = renameNode(t, a, 'A2')
  assert.ok(renamed.ok)
  t = (renamed as { state: typeof s }).state
  const moved = moveNode(t, g, b)
  assert.ok(moved.ok)
  t = (moved as { state: typeof s }).state
  const changes = diffStates(s, t)
  assert.deepEqual(changes.map(c => c.type), ['renamed', 'added', 'moved'])
  assert.deepEqual(changes[2], { type: 'moved', kind: 'group', name: 'G', from: 'A', to: 'B' })
})

test('deleting a branch reports the branch and everything that was in it', () => {
  const { s, a } = base()
  const del = deleteCascade(s, a)
  assert.ok(del.ok)
  const changes = diffStates(s, (del as { state: typeof s }).state)
  assert.deepEqual(changes, [
    { type: 'removed', kind: 'category', name: 'A' },
    { type: 'removed', kind: 'group', name: 'G' },
  ])
})

test('undoing a change by hand leaves nothing to report', () => {
  const { s, a } = base()
  const there = renameNode(s, a, 'X')
  assert.ok(there.ok)
  const back = renameNode((there as { state: typeof s }).state, a, 'A')
  assert.ok(back.ok)
  assert.deepEqual(diffStates(s, (back as { state: typeof s }).state), [])
})

test('a hand-written number is reported', () => {
  const { s, a } = base()
  const coded = setNodeCode(s, a, '7')
  assert.ok(coded.ok)
  assert.deepEqual(diffStates(s, (coded as { state: typeof s }).state), [{ type: 'numbered', kind: 'category', name: 'A' }])
})

test('objects made inside a new branch are reported too', () => {
  const { s } = base()
  const cat = addNode(s, null, { kind: 'category', name: 'C' }, id)
  assert.ok(cat.ok)
  const grp = addNode((cat as { state: typeof s }).state, (cat as { value: string }).value, { kind: 'group', name: 'H' }, id)
  assert.ok(grp.ok)
  const typ = addNode((grp as { state: typeof s }).state, (grp as { value: string }).value, { kind: 'type', ifcClass: 'IfcPumpType' }, id)
  assert.ok(typ.ok)
  const obj = addNode((typ as { state: typeof s }).state, (typ as { value: string }).value, { kind: 'family', name: 'Pumpe', ifcClass: 'IfcPumpType' }, id)
  assert.ok(obj.ok)
  const changes = diffStates(s, (obj as { state: typeof s }).state)
  assert.deepEqual(changes.map(c => (c.type === 'added' ? `${c.kind}:${c.name}` : c.type)), ['category:C', 'group:H', 'type:IfcPumpType', 'family:Pumpe'])
})
