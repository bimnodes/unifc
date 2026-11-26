import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addInstance, addNode, applyVorlage, deleteCascade, EMPTY, findOrphans, instancesInRoom, moveNode, placedCount, previewDelete, removeInstance, renameNode, VORLAGEN, type AnlState } from './model.ts'

let n = 0
const id = () => `id${++n}`
const ok = <T>(r: { ok: true; state: AnlState; value: T } | { ok: false; reason: string }) => {
  assert.ok(r.ok, r.ok ? '' : r.reason)
  return r
}
const find = (s: AnlState, name: string) => Object.values(s.nodes).find(x => x.name === name)!

// The demo of the owner: Wasseranlagen > Trinkwasseranlage 01 > Verteilnetz > a pump family
function demo() {
  let s = applyVorlage(VORLAGEN[0], id)
  const net = find(s, 'Verteilnetz')
  const r = ok(addNode(s, net.id, { kind: 'family', name: 'Wilo Stratos MAXO', ifcClass: 'IfcPump' }, id))
  s = r.state
  return { s, net, pump: r.value }
}

test('Vorlage builds category > Anlage > subgroups and nothing is orphaned', () => {
  const s = applyVorlage(VORLAGEN[0], id)
  assert.equal(find(s, 'Wasseranlagen').kind, 'category')
  assert.equal(find(s, 'Trinkwasseranlage 01').kind, 'system')
  assert.equal(find(s, 'Verteilnetz').parentId, find(s, 'Trinkwasseranlage 01').id)
  assert.deepEqual(findOrphans(s), [])
})

test('kinds are only allowed where the design puts them', () => {
  const s = applyVorlage(VORLAGEN[0], id)
  assert.equal(addNode(s, null, { kind: 'system', name: 'x' }, id).ok, false)
  assert.equal(addNode(s, find(s, 'Wasseranlagen').id, { kind: 'category', name: 'x' }, id).ok, false)
  const { s: s2, pump } = demo()
  // a family holds instances, never nodes
  assert.equal(addNode(s2, pump, { kind: 'group', name: 'x' }, id).ok, false)
  assert.equal(addNode(s2, find(s2, 'Verteilnetz').id, { kind: 'group', name: ' ' }, id).ok, false)
})

test('instances: count goes 0 -> 1 -> 2 -> 1, and deleting one touches nothing else', () => {
  let { s, pump } = demo()
  assert.equal(placedCount(s, pump), 0)
  const a = ok(addInstance(s, pump, { id: 'r1', label: 'UG / Technik' }, id))
  s = a.state
  const b = ok(addInstance(s, pump, { id: 'r2', label: 'EG / Büro' }, id))
  s = b.state
  assert.equal(placedCount(s, pump), 2)
  assert.equal(instancesInRoom(s, 'r1').length, 1)
  assert.notEqual(a.value, b.value)
  s = ok(removeInstance(s, a.value)).state
  assert.equal(placedCount(s, pump), 1)
  assert.equal(instancesInRoom(s, 'r2')[0].id, b.value)
  assert.ok(s.nodes[pump])
  assert.deepEqual(findOrphans(s), [])
})

test('rename and move keep ids and instances; cycles and wrong kinds are refused', () => {
  let { s, pump } = demo()
  s = ok(addInstance(s, pump, { id: 'r1', label: 'UG / Technik' }, id)).state
  const zentral = find(s, 'Zentraltechnik')
  s = ok(moveNode(s, pump, zentral.id)).state
  assert.equal(s.nodes[pump].parentId, zentral.id)
  assert.equal(placedCount(s, pump), 1)
  s = ok(renameNode(s, pump, 'Wilo Stratos MAXO 30')).state
  assert.equal(s.nodes[pump].id, pump)
  assert.equal(Object.values(s.families)[0].name, 'Wilo Stratos MAXO 30')
  const sys = find(s, 'Trinkwasseranlage 01')
  assert.equal(moveNode(s, sys.id, find(s, 'Verteilnetz').id).ok, false)
  assert.equal(moveNode(s, pump, pump).ok, false)
  assert.equal(moveNode(s, find(s, 'Verteilnetz').id, pump).ok, false)
  assert.deepEqual(findOrphans(s), [])
})

test('deleting a family previews and removes its instances, leaves no orphans', () => {
  let { s, pump } = demo()
  s = ok(addInstance(s, pump, { id: 'r1', label: 'UG / Technik' }, id)).state
  s = ok(addInstance(s, pump, { id: 'r2', label: 'EG / Büro' }, id)).state
  const preview = previewDelete(s, pump)!
  assert.equal(preview.instances.length, 2)
  assert.deepEqual(preview.rooms.map(r => r.id).sort(), ['r1', 'r2'])
  const done = ok(deleteCascade(s, pump))
  assert.equal(Object.keys(done.state.instances).length, 0)
  assert.equal(Object.keys(done.state.families).length, 0)
  assert.deepEqual(findOrphans(done.state), [])
  assert.ok(done.state.nodes[find(done.state, 'Verteilnetz').id])
})

test('deleting a group removes its subtree but not a family reused in another branch', () => {
  let { s, pump } = demo()
  const familyId = s.nodes[pump].familyId!
  const zentral = find(s, 'Zentraltechnik')
  const ref = ok(addNode(s, zentral.id, { kind: 'family-ref', familyId }, id))
  s = ref.state
  s = ok(addInstance(s, pump, { id: 'r1', label: 'UG / Technik' }, id)).state
  s = ok(addInstance(s, ref.value, { id: 'r2', label: 'EG / Büro' }, id)).state
  const net = find(s, 'Verteilnetz')
  const preview = previewDelete(s, net.id)!
  assert.equal(preview.instances.length, 1)
  assert.deepEqual(preview.orphanedFamilies, [])
  const done = ok(deleteCascade(s, net.id)).state
  assert.equal(placedCount(done, ref.value), 1)
  assert.ok(done.families[familyId])
  assert.equal(done.nodes[pump], undefined)
  assert.deepEqual(findOrphans(done), [])
  // and deleting the whole category clears everything
  const all = ok(deleteCascade(done, find(done, 'Wasseranlagen').id)).state
  assert.deepEqual(all, EMPTY)
})
