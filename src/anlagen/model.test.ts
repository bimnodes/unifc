import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addInstance,
  addNode,
  associationOf,
  childrenOf,
  applyInstancePlan,
  applyVorlage,
  assignRoom,
  CATEGORY_PALETTE,
  categoryColorOf,
  shadeAtDepth,
  countsOf,
  deleteCascade,
  duplicateNode,
  instancesUnder,
  EMPTY,
  foldableIds,
  EMPTY_FLAT,
  canContain,
  findHierarchyViolations,
  findOrphans,
  subtreeIds,
  fullCode,
  instanceLabel,
  instancesInRoom,
  withTypeLevel,
  instancesOfNode,
  moveNode,
  placedCount,
  previewDelete,
  removeInstance,
  renameNode,
  segmentOf,
  setInstanceCount,
  setNodeCode,
  VORLAGEN,
  type AnlState,
} from './model.ts'
import { KEY_V1, KEY_V2, loadState } from './persist.ts'

let n = 0
const id = () => `id${++n}`
const ok = <T>(r: { ok: true; state: AnlState; value: T } | { ok: false; reason: string }) => {
  assert.ok(r.ok, r.ok ? '' : r.reason)
  return r
}
const find = (s: AnlState, name: string) => Object.values(s.nodes).find(x => x.name === name)!
const UG = { id: 'r1', label: 'UG / Technik' }
const EG = { id: 'r2', label: 'EG / Büro' }

// The demo of the owner: Wasseranlagen > Trinkwasseranlage 01 > Verteilnetz > a pump Objekt
function demo() {
  let s = applyVorlage(VORLAGEN[0], id)
  const net = find(s, 'Verteilnetz')
  const r = ok(addNode(s, net.id, { kind: 'family', name: 'Wilo Stratos MAXO', ifcClass: 'IfcPumpType' }, id))
  s = r.state
  return { s, net, pump: r.value }
}

test('every Vorlage builds Kategorie > Anlage > Untergruppe, respects the hierarchy and leaves nothing orphaned', () => {
  for (const vorlage of VORLAGEN) {
    const s = applyVorlage(vorlage, id)
    assert.deepEqual(findOrphans(s), [], vorlage.id)
    assert.deepEqual(findHierarchyViolations(s), [], vorlage.id)
  }
  const s = applyVorlage(VORLAGEN[0], id)
  assert.equal(find(s, 'Wasseranlagen').kind, 'category')
  assert.equal(find(s, 'Trinkwasseranlage 01').kind, 'system')
  assert.equal(find(s, 'Verteilnetz').kind, 'group')
  assert.equal(find(s, 'Verteilnetz').parentId, find(s, 'Trinkwasseranlage 01').id)
})

test('the model allows exactly four levels, whatever the interface does', () => {
  const { s, pump } = demo()
  const cat = find(s, 'Wasseranlagen').id
  const sys = find(s, 'Trinkwasseranlage 01').id
  const grp = find(s, 'Verteilnetz').id
  const allowed = (parent: string | null, kind: 'category' | 'system' | 'group' | 'family') => addNode(s, parent, kind === 'family' ? { kind, name: 'x', ifcClass: 'IfcPumpType' } : { kind, name: 'x' }, id).ok
  // Kategorie only takes Anlagen
  assert.equal(allowed(null, 'category'), true)
  assert.equal(allowed(cat, 'system'), true)
  assert.equal(allowed(cat, 'category'), false)
  assert.equal(allowed(cat, 'group'), false)
  assert.equal(allowed(cat, 'family'), false)
  // Anlage takes Untergruppen only
  assert.equal(allowed(sys, 'group'), true)
  assert.equal(allowed(sys, 'family'), false)
  assert.equal(allowed(sys, 'system'), false)
  // Untergruppe takes Objekte only, never another Untergruppe
  assert.equal(allowed(grp, 'family'), true)
  assert.equal(allowed(grp, 'group'), false)
  // the top level takes Kategorien only
  assert.equal(allowed(null, 'system'), false)
  assert.equal(allowed(null, 'group'), false)
  assert.equal(allowed(null, 'family'), false)
  // a Objekt takes no catalogue child (a reused definition included)
  assert.equal(allowed(pump, 'group'), false)
  assert.equal(allowed(pump, 'family'), false)
  assert.equal(addNode(s, pump, { kind: 'family-ref', familyId: s.nodes[pump].familyId! }, id).ok, false)
  assert.equal(addNode(s, grp, { kind: 'group', name: ' ' }, id).ok, false)
})

test('moves obey the same four levels; ids and Exemplare stay', () => {
  let { s, pump } = demo()
  s = ok(addInstance(s, pump, UG, id)).state
  const zentral = find(s, 'Zentraltechnik')
  s = ok(moveNode(s, pump, zentral.id)).state
  assert.equal(s.nodes[pump].parentId, zentral.id)
  assert.equal(placedCount(s, pump), 1)
  s = ok(renameNode(s, pump, 'Wilo Stratos MAXO 30')).state
  assert.equal(s.nodes[pump].id, pump)
  assert.equal(Object.values(s.families)[0].name, 'Wilo Stratos MAXO 30')
  const sys = find(s, 'Trinkwasseranlage 01')
  const cat = find(s, 'Wasseranlagen')
  assert.equal(moveNode(s, sys.id, find(s, 'Verteilnetz').id).ok, false) // cycle
  assert.equal(moveNode(s, pump, pump).ok, false)
  assert.equal(moveNode(s, find(s, 'Verteilnetz').id, pump).ok, false)
  assert.equal(moveNode(s, pump, sys.id).ok, false) // Objekt straight under an Anlage
  assert.equal(moveNode(s, pump, cat.id).ok, false)
  assert.equal(moveNode(s, pump, null).ok, false)
  assert.equal(moveNode(s, find(s, 'Verteilnetz').id, cat.id).ok, false) // Untergruppe straight under a Kategorie
  assert.equal(moveNode(s, find(s, 'Verteilnetz').id, zentral.id).ok, false) // Untergruppe under an Untergruppe
  assert.equal(moveNode(s, sys.id, null).ok, false)
  assert.deepEqual(findHierarchyViolations(s), [])
  assert.deepEqual(findOrphans(s), [])
})

test('quantity creates distinct Exemplare, each with its own room or none', () => {
  let { s, pump } = demo()
  assert.equal(placedCount(s, pump), 0)
  const made = ok(applyInstancePlan(s, pump, { add: [UG, EG, null] }, id))
  s = made.state
  assert.equal(made.value.added.length, 3)
  assert.equal(new Set(made.value.added).size, 3)
  const list = instancesOfNode(s, pump)
  assert.deepEqual(list.map(i => i.serial), [1, 2, 3])
  assert.deepEqual(list.map(i => i.roomId), ['r1', 'r2', null])
  assert.deepEqual(list.map(i => instanceLabel(s, i)), ['Wilo Stratos MAXO 001', 'Wilo Stratos MAXO 002', 'Wilo Stratos MAXO 003'])
  assert.deepEqual(countsOf(s, pump), { total: 3, withRoom: 2, withoutRoom: 1, pending: 0 })
  // later additions continue the numbering; "Anzahl" going up adds Exemplare without a room
  s = ok(setInstanceCount(s, pump, 5, {}, id)).state
  assert.deepEqual(instancesOfNode(s, pump).map(i => i.serial), [1, 2, 3, 4, 5])
  assert.deepEqual(countsOf(s, pump), { total: 5, withRoom: 2, withoutRoom: 3, pending: 2 })
  assert.equal(setInstanceCount(s, pump, -1).ok, false)
  assert.equal(setInstanceCount(s, pump, 2.5).ok, false)
  assert.deepEqual(findOrphans(s), [])
})

test('changing the room keeps the identity; a room can be taken away and given back', () => {
  let { s, pump } = demo()
  const made = ok(applyInstancePlan(s, pump, { add: [UG, null] }, id))
  s = made.state
  const [a, b] = made.value.added
  const before = s.instances[a]
  s = ok(assignRoom(s, a, EG)).state
  assert.deepEqual({ ...s.instances[a], roomId: before.roomId, roomLabel: before.roomLabel }, before)
  assert.equal(s.instances[a].roomId, 'r2')
  assert.equal(s.instances[a].serial, before.serial)
  assert.equal(Object.keys(s.instances).length, 2)
  s = ok(assignRoom(s, a, null)).state
  assert.equal(s.instances[a].roomId, null)
  assert.equal(s.instances[a].roomLabel, null)
  s = ok(assignRoom(s, b, UG)).state
  assert.equal(s.instances[b].roomId, 'r1')
  assert.equal(instancesInRoom(s, 'r1').length, 1)
  assert.equal(Object.keys(s.instances).length, 2)
  assert.equal(assignRoom(s, 'nope', UG).ok, false)
  assert.deepEqual(findOrphans(s), [])
})

test('an Exemplar without a room exists in the model but has no IfcSpace and shows no fake room', () => {
  let { s, pump } = demo()
  s = ok(addInstance(s, pump, null, id)).state
  const only = instancesOfNode(s, pump)[0]
  assert.equal(only.roomId, null)
  assert.equal(only.roomLabel, null)
  assert.equal(placedCount(s, pump), 1)
  assert.deepEqual(Object.values(s.instances).filter(i => i.roomId !== null), [])
  assert.deepEqual(findOrphans(s), [])
  // one without a room and a label that disagree is a broken state
  assert.ok(findOrphans({ ...s, instances: { [only.id]: { ...only, roomLabel: 'x' } } }).length > 0)
})

test('reducing the quantity never picks Exemplare for the caller', () => {
  let { s, pump } = demo()
  s = ok(applyInstancePlan(s, pump, { add: [UG, EG, null, null] }, id)).state
  const [i1, i2, i3, i4] = instancesOfNode(s, pump).map(i => i.id)
  // without a choice (or with the wrong number of ids) nothing changes
  const refused = setInstanceCount(s, pump, 2, {}, id)
  assert.deepEqual(refused, { ok: false, reason: 'removal-choice-required' })
  assert.equal(setInstanceCount(s, pump, 2, { removeIds: [i1] }, id).ok, false)
  assert.equal(setInstanceCount(s, pump, 2, { removeIds: [i1, i2, i3] }, id).ok, false)
  assert.equal(placedCount(s, pump), 4)
  // ids that belong to another placement are refused
  const other = ok(addNode(s, find(s, 'Zentraltechnik').id, { kind: 'family-ref', familyId: s.nodes[pump].familyId! }, id))
  s = other.state
  const foreign = ok(addInstance(s, other.value, UG, id))
  s = foreign.state
  assert.equal(setInstanceCount(s, pump, 2, { removeIds: [i1, foreign.value] }, id).ok, false)
  // the named ones go, the rest keeps identity and numbering
  s = ok(setInstanceCount(s, pump, 2, { removeIds: [i2, i3] }, id)).state
  assert.deepEqual(instancesOfNode(s, pump).map(i => i.id), [i1, i4])
  assert.deepEqual(instancesOfNode(s, pump).map(i => i.serial), [1, 4])
  assert.equal(placedCount(s, other.value), 1)
  assert.ok(s.nodes[pump])
  assert.deepEqual(findOrphans(s), [])
})

test('deleting one Exemplar keeps the Objekt and updates the counts', () => {
  let { s, pump } = demo()
  s = ok(applyInstancePlan(s, pump, { add: [UG, EG, null] }, id)).state
  const [a, , c] = instancesOfNode(s, pump).map(i => i.id)
  s = ok(removeInstance(s, a)).state
  assert.deepEqual(countsOf(s, pump), { total: 2, withRoom: 1, withoutRoom: 1, pending: 0 })
  s = ok(removeInstance(s, c)).state
  assert.deepEqual(countsOf(s, pump), { total: 1, withRoom: 1, withoutRoom: 0, pending: 0 })
  assert.ok(s.nodes[pump])
  assert.equal(removeInstance(s, c).ok, false)
  assert.deepEqual(findOrphans(s), [])
})

test('cascade deletion removes Exemplare with and without a room and previews both', () => {
  let { s, pump } = demo()
  s = ok(applyInstancePlan(s, pump, { add: [UG, EG, null, null] }, id)).state
  const preview = previewDelete(s, find(s, 'Trinkwasseranlage 01').id)!
  assert.equal(preview.instances.length, 4)
  assert.equal(preview.unassigned, 2)
  assert.deepEqual(preview.rooms.map(r => r.id).sort(), ['r1', 'r2'])
  const done = ok(deleteCascade(s, pump))
  assert.equal(Object.keys(done.state.instances).length, 0)
  assert.equal(Object.keys(done.state.families).length, 0)
  assert.deepEqual(findOrphans(done.state), [])
  assert.ok(done.state.nodes[find(done.state, 'Verteilnetz').id])
  assert.deepEqual(ok(deleteCascade(s, find(s, 'Wasseranlagen').id)).state, EMPTY)
})

test('a definition reused in several branches keeps its Exemplare isolated per placement', () => {
  let { s, pump } = demo()
  const familyId = s.nodes[pump].familyId!
  const zentral = find(s, 'Zentraltechnik')
  const ref = ok(addNode(s, zentral.id, { kind: 'family-ref', familyId }, id))
  s = ref.state
  s = ok(applyInstancePlan(s, pump, { add: [UG, null] }, id)).state
  s = ok(applyInstancePlan(s, ref.value, { add: [EG, null, null] }, id)).state
  // numbering is per placement, the counts do not mix
  assert.deepEqual(instancesOfNode(s, ref.value).map(i => i.serial), [1, 2, 3])
  assert.deepEqual(countsOf(s, pump), { total: 2, withRoom: 1, withoutRoom: 1, pending: 0 })
  assert.deepEqual(countsOf(s, ref.value), { total: 3, withRoom: 1, withoutRoom: 2, pending: 0 })
  // reducing one placement leaves the other
  const keep = instancesOfNode(s, ref.value).map(i => i.id)
  s = ok(setInstanceCount(s, ref.value, 1, { removeIds: keep.slice(1) }, id)).state
  assert.equal(placedCount(s, pump), 2)
  // deleting one branch removes only its Exemplare and keeps the shared definition
  const net = find(s, 'Verteilnetz')
  const preview = previewDelete(s, net.id)!
  assert.equal(preview.instances.length, 2)
  assert.equal(preview.unassigned, 1)
  assert.deepEqual(preview.orphanedFamilies, [])
  const done = ok(deleteCascade(s, net.id)).state
  assert.equal(placedCount(done, ref.value), 1)
  assert.ok(done.families[familyId])
  assert.equal(done.nodes[pump], undefined)
  assert.deepEqual(findOrphans(done), [])
  assert.deepEqual(ok(deleteCascade(done, find(done, 'Wasseranlagen').id)).state, EMPTY)
})

test('category colours: the four known ones, a new one is distinct, and they stay on rename and move', () => {
  let s = applyVorlage(VORLAGEN[1], id)
  const color = (name: string) => find(s, name).color
  assert.equal(color('Wasseranlagen'), CATEGORY_PALETTE[0]) // blue
  assert.equal(color('Wärmeversorgungsanlagen'), CATEGORY_PALETTE[1]) // orange
  assert.equal(color('Lüftungsanlagen'), CATEGORY_PALETTE[2]) // green
  assert.equal(color('Elektroanlagen'), CATEGORY_PALETTE[3]) // violet
  const fresh = ok(addNode(s, null, { kind: 'category', name: 'Gebäudeautomation' }, id))
  s = fresh.state
  const used = Object.values(s.nodes).filter(x => x.kind === 'category').map(x => x.color)
  assert.equal(new Set(used).size, used.length)
  // every palette colour gets used before one repeats
  for (let i = 0; i < CATEGORY_PALETTE.length; i++) s = ok(addNode(s, null, { kind: 'category', name: `Neu ${i}` }, id)).state
  const counts = new Map<string | undefined, number>()
  for (const node of Object.values(s.nodes)) if (node.kind === 'category') counts.set(node.color, (counts.get(node.color) ?? 0) + 1)
  assert.ok([...counts.keys()].every(c => c && (CATEGORY_PALETTE as readonly string[]).includes(c)))
  assert.ok(Math.max(...counts.values()) - Math.min(...counts.values()) <= 1)
  // a second water category does not copy the first one's colour while others are free
  const second = ok(addNode(applyVorlage(VORLAGEN[0], id), null, { kind: 'category', name: 'Wasser 2' }, id))
  assert.notEqual(find(second.state, 'Wasser 2').color, find(second.state, 'Wasseranlagen').color)
  // renaming and moving below the category keep colour; the subordinate rows resolve to it
  const net = find(s, 'Verteilnetz')
  const pump = ok(addNode(s, net.id, { kind: 'family', name: 'Pumpe', ifcClass: 'IfcPumpType' }, id))
  s = pump.state
  const blue = color('Wasseranlagen')
  assert.equal(categoryColorOf(s, pump.value), blue)
  s = ok(renameNode(s, find(s, 'Wasseranlagen').id, 'Wasser und Abwasser')).state
  assert.equal(find(s, 'Wasser und Abwasser').color, blue)
  s = ok(moveNode(s, pump.value, find(s, 'Zentraltechnik').id)).state
  assert.equal(categoryColorOf(s, pump.value), blue)
  const lueftungSystem = find(s, 'Lüftungsanlage 01')
  s = ok(moveNode(s, lueftungSystem.id, find(s, 'Elektroanlagen').id)).state
  assert.equal(categoryColorOf(s, lueftungSystem.id), CATEGORY_PALETTE[3])
  assert.equal(find(s, 'Lüftungsanlagen').color, CATEGORY_PALETTE[2])
})

test('status stays separate from category colour: grey at 0 Exemplare, green at 1 or more (with or without a room)', () => {
  let { s, pump } = demo()
  const status = () => (placedCount(s, pump) > 0 ? 'placed' : 'empty')
  assert.equal(status(), 'empty')
  s = ok(addInstance(s, pump, null, id)).state
  assert.equal(status(), 'placed')
  s = ok(removeInstance(s, instancesOfNode(s, pump)[0].id)).state
  assert.equal(status(), 'empty')
  assert.equal(categoryColorOf(s, pump), CATEGORY_PALETTE[0])
})

// ── reopening the prototype ──

class Memory {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

test('reopening keeps everything: nodes, colours, Exemplare, rooms and no-room Exemplare', () => {
  let { s, pump } = demo()
  s = ok(applyInstancePlan(s, pump, { add: [UG, null, EG] }, id)).state
  const memory = new Memory()
  memory.setItem(KEY_V2, JSON.stringify(s))
  const loaded = loadState(memory)
  assert.deepEqual(loaded.state, s)
  assert.equal(loaded.legacy, null)
  assert.deepEqual(findOrphans(loaded.state), [])
})

test('an empty or unreadable storage starts from the first Vorlage', () => {
  assert.deepEqual(Object.values(loadState(new Memory()).state.nodes).map(x => x.name), Object.values(applyVorlage(VORLAGEN[0]).nodes).map(x => x.name))
  const broken = new Memory()
  broken.setItem(KEY_V2, '{not json')
  assert.ok(Object.keys(loadState(broken).state.nodes).length > 0)
  assert.ok(Object.keys(loadState(undefined).state.nodes).length > 0)
})

test('a first-prototype state that already fits the four levels is adopted with its instances intact', () => {
  const old = {
    nodes: {
      c: { id: 'c', kind: 'category', name: 'Wasseranlagen', parentId: null },
      a: { id: 'a', kind: 'system', name: 'Anlage 1', parentId: 'c' },
      g: { id: 'g', kind: 'group', name: 'Netz', parentId: 'a' },
      f: { id: 'f', kind: 'family', name: 'Pumpe', parentId: 'g', familyId: 'fd' },
    },
    families: { fd: { id: 'fd', name: 'Pumpe', ifcClass: 'IfcPumpType' } },
    instances: {
      i1: { id: 'i1', familyId: 'fd', nodeId: 'f', roomId: 'r1', roomLabel: 'UG / Technik', label: 'Pumpe 1' },
      i2: { id: 'i2', familyId: 'fd', nodeId: 'f', roomId: 'r2', roomLabel: 'EG / Büro', label: 'Pumpe 2' },
    },
    order: ['c', 'a', 'g', 'f'],
  }
  const memory = new Memory()
  memory.setItem(KEY_V1, JSON.stringify(old))
  const loaded = loadState(memory)
  assert.equal(loaded.legacy, null)
  assert.deepEqual(Object.keys(loaded.state.nodes), ['c', 'a', 'g', 'f'])
  assert.deepEqual(Object.values(loaded.state.instances).map(i => [i.id, i.roomId, i.roomLabel, i.serial]), [['i1', 'r1', 'UG / Technik', 1], ['i2', 'r2', 'EG / Büro', 2]])
  assert.equal(loaded.state.nodes.c.color, CATEGORY_PALETTE[0])
  assert.deepEqual(findOrphans(loaded.state), [])
  assert.equal(memory.getItem(KEY_V1), JSON.stringify(old))
})

test('a first-prototype state that breaks the four levels is neither converted nor lost', () => {
  const old = {
    nodes: {
      c: { id: 'c', kind: 'category', name: 'Wasseranlagen', parentId: null },
      f: { id: 'f', kind: 'family', name: 'Pumpe', parentId: 'c', familyId: 'fd' },
      g: { id: 'g', kind: 'group', name: 'Gruppe', parentId: 'c' },
      h: { id: 'h', kind: 'group', name: 'Untergruppe', parentId: 'g' },
    },
    families: { fd: { id: 'fd', name: 'Pumpe', ifcClass: 'IfcPumpType' } },
    instances: { i1: { id: 'i1', familyId: 'fd', nodeId: 'f', roomId: 'r1', roomLabel: 'UG / Technik', label: 'Pumpe 1' } },
    order: ['c', 'f', 'g', 'h'],
  }
  const raw = JSON.stringify(old)
  const memory = new Memory()
  memory.setItem(KEY_V1, raw)
  const loaded = loadState(memory)
  assert.equal(loaded.legacy?.raw, raw)
  assert.equal(loaded.legacy?.violations, 3)
  assert.equal(memory.getItem(KEY_V1), raw)
  assert.deepEqual(findHierarchyViolations(loaded.state), [])
  assert.deepEqual(findOrphans(loaded.state), [])
  assert.equal(loaded.state.nodes.f, undefined)
})

test('an Exemplar can be in a room, in the model without a room, or not assigned yet; none invents an IfcSpace', () => {
  let { s, pump } = demo()
  const made = ok(applyInstancePlan(s, pump, { add: [UG, null, 'pending'] }, id))
  s = made.state
  assert.deepEqual(instancesOfNode(s, pump).map(i => [i.placement, i.roomId, i.roomLabel]), [['room', 'r1', 'UG / Technik'], ['model', null, null], ['pending', null, null]])
  assert.deepEqual(countsOf(s, pump), { total: 3, withRoom: 1, withoutRoom: 2, pending: 1 })
  // moving between the three keeps the identity
  const [a, b, c] = made.value.added
  s = ok(assignRoom(s, c, EG)).state
  s = ok(assignRoom(s, a, 'pending')).state
  s = ok(assignRoom(s, b, 'pending')).state
  assert.deepEqual(instancesOfNode(s, pump).map(i => i.id), [a, b, c])
  assert.deepEqual(instancesOfNode(s, pump).map(i => i.placement), ['pending', 'pending', 'room'])
  assert.deepEqual(findOrphans(s), [])
  // "Anzahl" going up leaves the new Exemplare not assigned yet
  s = ok(setInstanceCount(s, pump, 4, {}, id)).state
  assert.equal(instancesOfNode(s, pump)[3].placement, 'pending')
  // a placement that disagrees with its room is a broken state
  const bad = { ...s, instances: { ...s.instances, [a]: { ...s.instances[a], placement: 'room' as const } } }
  assert.ok(findOrphans(bad).length > 0)
})

test('duplicate copies the node and everything below it with new ids, without Exemplare', () => {
  let { s, pump } = demo()
  s = ok(applyInstancePlan(s, pump, { add: [UG, null] }, id)).state
  const before = Object.keys(s.nodes).length
  // a Objekt: an independent definition, no Exemplare, same IFC class, beside the original
  const copy = ok(duplicateNode(s, pump, ' (Kopie)', id))
  s = copy.state
  assert.equal(s.nodes[copy.value].parentId, s.nodes[pump].parentId)
  assert.equal(s.nodes[copy.value].name, 'Wilo Stratos MAXO (Kopie)')
  assert.notEqual(s.nodes[copy.value].familyId, s.nodes[pump].familyId)
  assert.equal(s.families[s.nodes[copy.value].familyId!].ifcClass, 'IfcPumpType')
  assert.equal(s.families[s.nodes[copy.value].familyId!].name, 'Wilo Stratos MAXO (Kopie)')
  assert.equal(placedCount(s, copy.value), 0)
  assert.equal(placedCount(s, pump), 2)
  // a Anlage: its subtree is copied, ids are all new, the original is untouched
  const sys = find(s, 'Trinkwasseranlage 01')
  const sysCopy = ok(duplicateNode(s, sys.id, ' (Kopie)', id))
  const after = sysCopy.state
  const copiedIds = Object.keys(after.nodes).filter(key => !(key in s.nodes))
  assert.equal(copiedIds.length, 5) // Anlage, 2 Untergruppen, 2 Objekte (the pump and its copy)
  assert.equal(after.nodes[sysCopy.value].name, 'Trinkwasseranlage 01 (Kopie)')
  assert.equal(after.nodes[sysCopy.value].parentId, sys.parentId)
  assert.equal(Object.keys(after.instances).length, 2)
  assert.deepEqual(findOrphans(after), [])
  assert.deepEqual(findHierarchyViolations(after), [])
  assert.ok(Object.keys(after.nodes).length > before)
  // a Kategorie: a colour of its own, and the copy deletes without touching the original
  const catCopy = ok(duplicateNode(after, find(after, 'Wasseranlagen').id, ' (Kopie)', id))
  const cats = Object.values(catCopy.state.nodes).filter(x => x.kind === 'category')
  assert.equal(cats.length, 2)
  assert.notEqual(cats[0].color, cats[1].color)
  const removed = ok(deleteCascade(catCopy.state, catCopy.value)).state
  assert.equal(Object.keys(removed.instances).length, 2)
  assert.deepEqual(findOrphans(removed), [])
  assert.equal(duplicateNode(s, 'nope').ok, false)
})

test('hierarchical numbers: automatic by position, typed segments are inherited by what is below', () => {
  let { s, pump } = demo()
  const code = (name: string) => fullCode(s, find(s, name).id)
  assert.equal(code('Wasseranlagen'), '1')
  assert.equal(code('Trinkwasseranlage 01'), '1.1')
  // siblings are alphabetical, so Verteilnetz comes before Zentraltechnik
  assert.equal(code('Verteilnetz'), '1.1.1')
  assert.equal(code('Zentraltechnik'), '1.1.2')
  assert.equal(fullCode(s, pump), '1.1.1.1')
  s = ok(setNodeCode(s, find(s, 'Wasseranlagen').id, ' 410 ')).state
  assert.equal(segmentOf(s, find(s, 'Wasseranlagen').id), '410')
  assert.equal(fullCode(s, pump), '410.1.1.1')
  s = ok(setNodeCode(s, find(s, 'Trinkwasseranlage 01').id, 'TW')).state
  assert.equal(fullCode(s, pump), '410.TW.1.1')
  // moving a Objekt makes it take the numbers of its new place; an empty text gives the automatic one back
  s = ok(moveNode(s, pump, find(s, 'Zentraltechnik').id)).state
  assert.equal(fullCode(s, pump), '410.TW.2.1')
  s = ok(setNodeCode(s, find(s, 'Wasseranlagen').id, '')).state
  assert.equal(fullCode(s, pump), '1.TW.2.1')
  assert.equal(find(s, 'Wasseranlagen').code, undefined)
  assert.equal(setNodeCode(s, 'nope', 'x').ok, false)
  // the typed text is not copied by a duplicate
  s = ok(setNodeCode(s, pump, 'P1')).state
  const copy = ok(duplicateNode(s, pump, ' (Kopie)', id))
  assert.equal(copy.state.nodes[copy.value].code, undefined)
})

test('Vorlage: a duplicate goes last in its group by default, and the user can change its number', () => {
  const flat = ok(addNode(EMPTY_FLAT, null, { kind: 'category', name: 'Wärme' }, id)).state
  const cat = find(flat, 'Wärme').id
  let s = ok(addNode(flat, cat, { kind: 'group', name: 'Zeta' }, id)).state
  s = ok(addNode(s, cat, { kind: 'group', name: 'Alpha' }, id)).state
  s = ok(addNode(s, cat, { kind: 'group', name: 'Mitte' }, id)).state
  // alphabetically the copy of Alpha would sit right after it; by default it goes last instead
  const copy = ok(duplicateNode(s, find(s, 'Alpha').id, ' (Kopie)', id))
  const names = childrenOf(copy.state, cat).map(node => node.name)
  assert.deepEqual(names, ['Alpha', 'Mitte', 'Zeta', 'Alpha (Kopie)'])
  assert.equal(segmentOf(copy.state, copy.value), '4')
  // a second copy goes after the first one
  const again = ok(duplicateNode(copy.state, find(copy.state, 'Alpha').id, ' (Kopie)', id))
  assert.equal(childrenOf(again.state, cat).at(-1)?.id, again.value)
  assert.equal(segmentOf(again.state, again.value), '5')
  // the user decides otherwise: an empty text gives the automatic number back, a typed one moves it
  const auto = ok(setNodeCode(copy.state, copy.value, '')).state
  assert.equal(auto.nodes[copy.value].code, undefined)
  const first = ok(setNodeCode(copy.state, copy.value, '0')).state
  assert.equal(childrenOf(first, cat)[0].id, copy.value)
  assert.deepEqual(findHierarchyViolations(copy.state), [])
})

test('numbers are unique among siblings; the same number on another level is fine', () => {
  let { s } = demo()
  s = ok(addNode(s, null, { kind: 'category', name: 'Luft' })).state
  const wasser = find(s, 'Wasseranlagen').id
  const luft = find(s, 'Luft').id
  // two Kategorien, alphabetical: Luft shows 1 and Wasseranlagen 2, so typing 1 on the second (or 2 on the first) is refused; its own number is not a clash
  assert.equal(segmentOf(s, luft), '1')
  assert.equal(segmentOf(s, wasser), '2')
  assert.deepEqual(setNodeCode(s, wasser, ' 1 '), { ok: false, reason: 'code-taken' })
  assert.deepEqual(setNodeCode(s, luft, '2'), { ok: false, reason: 'code-taken' })
  assert.equal(setNodeCode(s, wasser, '2').ok, true)
  // a written number is accepted when it is free, and an automatic sibling skips it
  s = ok(setNodeCode(s, wasser, '3')).state
  s = ok(addNode(s, null, { kind: 'category', name: 'Strom' })).state
  s = ok(addNode(s, null, { kind: 'category', name: 'Gas' })).state
  assert.deepEqual(['Gas', 'Luft', 'Strom'].map(name => segmentOf(s, find(s, name).id)), ['1', '2', '4'])
  // case does not matter
  s = ok(setNodeCode(s, wasser, 'A1')).state
  assert.deepEqual(setNodeCode(s, luft, 'a1'), { ok: false, reason: 'code-taken' })
  // the same segment under another parent is allowed
  const tw = find(s, 'Trinkwasseranlage 01').id
  s = ok(addNode(s, luft, { kind: 'system', name: 'Lüftung' })).state
  const lueftung = find(s, 'Lüftung').id
  assert.equal(setNodeCode(s, lueftung, segmentOf(s, tw)).ok, true)
  // moving a node whose written number is taken in its new place gives it the automatic number back
  s = ok(setNodeCode(s, tw, '1')).state
  s = ok(setNodeCode(s, lueftung, '1')).state
  s = ok(moveNode(s, tw, luft)).state
  assert.equal(find(s, 'Trinkwasseranlage 01').code, undefined)
  const segs = childrenOf(s, luft).map(node => segmentOf(s, node.id))
  assert.equal(new Set(segs.map(x => x.toLowerCase())).size, segs.length)
})

test('siblings are listed by number: digits numerically, then letters; automatic numbers follow the alphabetical order of the names', () => {
  let { s } = demo()
  const names = (parent: string | null) => childrenOf(s, parent).map(node => node.name)
  for (const name of ['Zeta', 'Alfa', 'Mitte']) s = ok(addNode(s, null, { kind: 'category', name })).state
  // alphabetical names give the automatic numbers 1..n, and the list follows those numbers
  assert.deepEqual(names(null), ['Alfa', 'Mitte', 'Wasseranlagen', 'Zeta'])
  // written numbers sort numerically (2 < 10), numbers before letters, and mix with the automatic ones
  s = ok(setNodeCode(s, find(s, 'Zeta').id, '10')).state
  s = ok(setNodeCode(s, find(s, 'Mitte').id, 'B')).state
  s = ok(setNodeCode(s, find(s, 'Alfa').id, 'A')).state
  assert.deepEqual(names(null), ['Wasseranlagen', 'Zeta', 'Alfa', 'Mitte'])
  assert.deepEqual(names(null).map(name => segmentOf(s, find(s, name).id)), ['1', '10', 'A', 'B'])
})

test('colours get lighter level by level, always from the category colour', () => {
  assert.equal(shadeAtDepth('#0072B2', 0), '#0072B2')
  const lum = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16)
  const shades = [0, 1, 2, 3, 4, 5].map(depth => shadeAtDepth('#0072B2', depth))
  for (let i = 1; i < shades.length; i++) assert.ok(lum(shades[i]) > lum(shades[i - 1]), `level ${i} is lighter than ${i - 1}`)
  assert.equal(shadeAtDepth('#000000', 1), '#4d4d4d')
  assert.equal(shadeAtDepth('not-a-colour', 2), 'not-a-colour')
})

test('the circle of a Objekt: green when every Exemplar is in a room or the model, orange when some are not assigned, grey when none is', () => {
  let { s, pump } = demo()
  assert.equal(associationOf(s, pump), 'empty')
  s = ok(addInstance(s, pump, 'pending', id)).state
  assert.equal(associationOf(s, pump), 'empty')
  s = ok(addInstance(s, pump, null, id)).state
  assert.equal(associationOf(s, pump), 'partial')
  const pending = Object.values(s.instances).find(instance => instance.placement === 'pending')
  s = ok(assignRoom(s, (pending as { id: string }).id, null)).state
  assert.equal(associationOf(s, pump), 'placed')
})

test('an Objekt and a Untergruppe can be moved into another Kategorie (under one of its Untergruppen / Anlagen)', () => {
  let { s, pump } = demo()
  s = ok(addNode(s, null, { kind: 'category', name: 'Luft' })).state
  const luft = find(s, 'Luft').id
  s = ok(addNode(s, luft, { kind: 'system', name: 'Zuluft' })).state
  const zuluft = find(s, 'Zuluft').id
  s = ok(addNode(s, zuluft, { kind: 'group', name: 'Kanäle' })).state
  const kanaele = find(s, 'Kanäle').id
  s = ok(moveNode(s, pump, kanaele)).state
  assert.equal(categoryColorOf(s, pump), find(s, 'Luft').color)
  s = ok(moveNode(s, find(s, 'Zentraltechnik').id, zuluft)).state
  assert.equal(categoryColorOf(s, find(s, 'Zentraltechnik').id), find(s, 'Luft').color)
})

test('duplicate with the Exemplare: they are copied under the copy, the originals stay', () => {
  let { s, pump } = demo()
  s = ok(addInstance(s, pump, null, id)).state
  s = ok(addInstance(s, pump, 'pending', id)).state
  assert.equal(instancesUnder(s, pump), 2)
  assert.equal(instancesUnder(s, find(s, 'Wasseranlagen').id), 2)
  const without = ok(duplicateNode(s, pump, ' (Kopie)', id))
  assert.equal(Object.keys(without.state.instances).length, 2)
  const withCopies = ok(duplicateNode(s, find(s, 'Wasseranlagen').id, ' (Kopie)', id, true))
  assert.equal(Object.keys(withCopies.state.instances).length, 4)
  const copied = Object.values(withCopies.state.instances).filter(instance => !s.instances[instance.id])
  const copyNodes = new Set(subtreeIds(withCopies.state, withCopies.value))
  assert.ok(copied.every(instance => copyNodes.has(instance.nodeId) && withCopies.state.nodes[instance.nodeId].familyId === withCopies.state.instances[instance.id].familyId))
  assert.deepEqual(copied.map(instance => instance.placement).sort(), ['model', 'pending'])
  assert.deepEqual(findOrphans(withCopies.state), [])
})

test('flat levels (Vorlage view): Kategorie > Untergruppe > IFC-Typ > Objekt, no Anlage, and the mode survives every operation', () => {
  let s = ok(addNode(EMPTY_FLAT, null, { kind: 'category', name: 'Wasser' }, id)).state
  const cat = find(s, 'Wasser').id
  assert.equal(addNode(s, cat, { kind: 'system', name: 'Anlage 01' }, id).ok, false)
  assert.equal(addNode(s, null, { kind: 'group', name: 'Lose' }, id).ok, false)
  assert.equal(addNode(s, cat, { kind: 'family', name: 'Pumpe', ifcClass: 'IfcPumpType' }, id).ok, false)
  assert.equal(addNode(s, cat, { kind: 'type', ifcClass: 'IfcPumpType' }, id).ok, false)
  s = ok(addNode(s, cat, { kind: 'group', name: 'Zentraltechnik' }, id)).state
  const group = find(s, 'Zentraltechnik').id
  // an Objekt sits under an IFC type, never straight under the Untergruppe
  assert.equal(addNode(s, group, { kind: 'family', name: 'Pumpe', ifcClass: 'IfcPumpType' }, id).ok, false)
  s = ok(addNode(s, group, { kind: 'type', ifcClass: 'IfcPumpType' }, id)).state
  const typ = find(s, 'IfcPumpType').id
  s = ok(addNode(s, typ, { kind: 'family', name: 'Pumpe', ifcClass: 'IfcPumpType' }, id)).state
  assert.equal(s.levels, 'flat')
  assert.deepEqual(findHierarchyViolations(s), [])
  assert.equal(Object.values(s.nodes).some(node => node.kind === 'system'), false)
  s = ok(renameNode(s, group, 'Zentrale')).state
  s = ok(deleteCascade(s, find(s, 'Pumpe').id)).state
  assert.equal(s.levels, 'flat')
  // the four-level hierarchy is unchanged
  assert.equal(canContain('category', 'system'), true)
  assert.equal(canContain('category', 'group'), false)
  assert.equal(canContain('category', 'group', 'flat'), true)
  assert.equal(canContain('category', 'system', 'flat'), false)
  assert.equal(canContain('group', 'type', 'flat'), true)
  assert.equal(canContain('type', 'family', 'flat'), true)
  // the four-level tree has no IFC type level
  assert.equal(canContain('group', 'type'), false)
  assert.equal(EMPTY.levels, undefined)
})

test('an IFC type node: one per class in an Untergruppe, called as its class, its Objekte take the class and a valid PredefinedType', () => {
  let s = ok(addNode(EMPTY_FLAT, null, { kind: 'category', name: 'K' }, id)).state
  s = ok(addNode(s, find(s, 'K').id, { kind: 'group', name: 'U' }, id)).state
  const group = find(s, 'U').id
  s = ok(addNode(s, group, { kind: 'type', ifcClass: 'IfcPumpType' }, id)).state
  s = ok(addNode(s, group, { kind: 'type', ifcClass: 'IfcValveType' }, id)).state
  assert.deepEqual(addNode(s, group, { kind: 'type', ifcClass: 'IfcPumpType' }, id), { ok: false, reason: 'type-exists' })
  const pumps = find(s, 'IfcPumpType').id
  assert.deepEqual(renameNode(s, pumps, 'Pumpen'), { ok: false, reason: 'type-fixed' })
  assert.deepEqual(duplicateNode(s, pumps, ' (Kopie)', id), { ok: false, reason: 'not-allowed' })
  // the class asked for is ignored under a type node: the type's class wins
  s = ok(addNode(s, pumps, { kind: 'family', name: 'Nassläufer', ifcClass: 'IfcValveType', predefined: 'circulator' }, id)).state
  const wet = s.families[find(s, 'Nassläufer').familyId!]
  assert.equal(wet.ifcClass, 'IfcPumpType')
  assert.equal(wet.predefined, 'CIRCULATOR')
  // a PredefinedType the class does not have is dropped
  s = ok(addNode(s, pumps, { kind: 'family', name: 'Fremd', ifcClass: 'IfcPumpType', predefined: 'GRILLE' }, id)).state
  assert.equal(s.families[find(s, 'Fremd').familyId!].predefined, undefined)
  assert.deepEqual(findOrphans(s), [])
  assert.deepEqual(findHierarchyViolations(s), [])
  // moved under another type, an Objekt becomes an Objekt of that class and loses a PredefinedType the new class lacks
  s = ok(moveNode(s, find(s, 'Nassläufer').id, find(s, 'IfcValveType').id)).state
  const moved = s.families[find(s, 'Nassläufer').familyId!]
  assert.equal(moved.ifcClass, 'IfcValveType')
  assert.equal(moved.predefined, undefined)
  assert.deepEqual(findOrphans(s), [])
  // a copy of an Untergruppe keeps its IFC type nodes (with their class)
  const copy = ok(duplicateNode(s, group, ' (Kopie)', id))
  assert.equal(subtreeIds(copy.state, copy.value).filter(key => copy.state.nodes[key].kind === 'type' && copy.state.nodes[key].ifcClass).length, 2)
  assert.deepEqual(findOrphans(copy.state), [])
})

test('a Vorlage state from before the IFC type level gets one: each Objekt under the type node of its class', () => {
  const group = 'g'
  const old: AnlState = {
    levels: 'flat',
    nodes: {
      c: { id: 'c', kind: 'category', name: 'K', parentId: null, color: '#000000' },
      [group]: { id: group, kind: 'group', name: 'U', parentId: 'c' },
      a: { id: 'a', kind: 'family', name: 'A', parentId: group, familyId: 'fa' },
      b: { id: 'b', kind: 'family', name: 'B', parentId: group, familyId: 'fb' },
      x: { id: 'x', kind: 'family', name: 'X', parentId: group, familyId: 'fx' },
    },
    families: { fa: { id: 'fa', name: 'A', ifcClass: 'IfcPumpType' }, fb: { id: 'fb', name: 'B', ifcClass: 'IfcPumpType' }, fx: { id: 'fx', name: 'X', ifcClass: 'IfcValveType' } },
    instances: {},
    order: ['c', group, 'a', 'b', 'x'],
  }
  assert.ok(findHierarchyViolations(old).length > 0)
  const fixed = withTypeLevel(old, (() => { let k = 0; return () => `n${++k}` })())
  assert.deepEqual(findHierarchyViolations(fixed), [])
  assert.deepEqual(findOrphans(fixed), [])
  assert.deepEqual(childrenOf(fixed, group).map(node => node.name), ['IfcPumpType', 'IfcValveType'])
  assert.equal(childrenOf(fixed, childrenOf(fixed, group)[0].id).length, 2)
  // a four-level state is left as it is
  assert.equal(withTypeLevel(EMPTY), EMPTY)
})

test('a flat state is not sound as a four-level one, and the other way round', () => {
  const flat = ok(addNode(ok(addNode(EMPTY_FLAT, null, { kind: 'category', name: 'A' }, id)).state, null, { kind: 'category', name: 'B' }, id)).state
  const withGroup = ok(addNode(flat, find(flat, 'A').id, { kind: 'group', name: 'G' }, id)).state
  assert.deepEqual(findHierarchyViolations(withGroup), [])
  assert.equal(findHierarchyViolations({ ...withGroup, levels: undefined }).length, 1)
})

test('foldableIds: only the rows that hold something, within the subtrees asked for', () => {
  let { s, pump } = demo()
  const wasser = find(s, 'Wasseranlagen').id
  const all = foldableIds(s, [wasser])
  assert.ok(all.includes(wasser) && !all.includes(pump))
  assert.deepEqual(foldableIds(s, []), [])
  // a Objekt with Exemplare folds too (they sit under it)
  s = ok(addInstance(s, pump, null, id)).state
  assert.ok(foldableIds(s, [wasser]).includes(pump))
  // another Kategorie is not counted
  const other = ok(addNode(s, null, { kind: 'category', name: 'Luft' }, id))
  assert.deepEqual(foldableIds(other.state, [other.value]), [])
})

test('an Exemplar put on the floor plan remembers its room and the spot; without a spot it has none', () => {
  const { s, pump } = demo()
  const withSpot = ok(addInstance(s, pump, UG, id, { x: 1.5, y: -2 }))
  assert.deepEqual(withSpot.state.instances[withSpot.value].position, { x: 1.5, y: -2 })
  assert.equal(withSpot.state.instances[withSpot.value].roomId, UG.id)
  const without = ok(addInstance(s, pump, UG, id))
  assert.equal('position' in without.state.instances[without.value], false)
  const bad = ok(addInstance(s, pump, UG, id, { x: Number.NaN, y: 0 }))
  assert.equal('position' in bad.state.instances[bad.value], false)
})
