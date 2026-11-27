import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addNode, applyVorlage, childrenOf, EMPTY_FLAT, findHierarchyViolations, findOrphans, subtreeIds, type AnlState } from './model.ts'
import { VORLAGE_TGA, VORLAGE_TGA_TITLE } from './vorlageTga.ts'
import { readVorlageIfc, writeVorlageIfc } from './vorlageIfc.ts'

let n = 0
const tga = (): AnlState => applyVorlage({ id: 'hls-flat', name: VORLAGE_TGA_TITLE, nodes: VORLAGE_TGA }, () => `v${++n}`, EMPTY_FLAT)

// the structure as text, ignoring ids: «Kategorie/Untergruppe/Objekt (class)», sorted
const shape = (state: AnlState): string[] =>
  Object.values(state.nodes)
    .filter(node => node.kind === 'family')
    .map(node => {
      const group = state.nodes[node.parentId as string]
      const category = state.nodes[group.parentId as string]
      return `${category.name}/${group.name}/${node.name} (${state.families[node.familyId as string].ifcClass})`
    })
    .sort()

test('the HLS Vorlage follows Kategorie > Untergruppe > Objekt: no Anlage, nothing out of place, no Exemplare', () => {
  const state = tga()
  assert.equal(state.levels, 'flat')
  assert.deepEqual(findHierarchyViolations(state), [])
  assert.deepEqual(findOrphans(state), [])
  assert.equal(Object.values(state.nodes).some(node => node.kind === 'system'), false)
  assert.equal(Object.keys(state.instances).length, 0)
  const names = childrenOf(state, null).map(node => node.name)
  // HLS only: DIN 276 KG 410, 420, 430 and the openings; no Elektro (440), no Gebäudeautomation (480)
  assert.deepEqual(names.map(name => name.split(' ')[0]), ['410', '420', '430', 'Aussparungen'])
  assert.equal(names.some(name => /elektro|automation/i.test(name)), false)
  // the Untergruppen of KG 410, 420, 430 carry their DIN 276 number
  const numbers = (category: string) => childrenOf(state, childrenOf(state, null).find(node => node.name.startsWith(category))!.id).map(node => node.name.split(' ')[0])
  assert.deepEqual(numbers('410'), ['411', '412', '413'])
  assert.deepEqual(numbers('420'), ['421', '422', '423'])
  assert.deepEqual(numbers('430'), ['431', '433', '434'])
  // every Kategorie holds Untergruppen and every Untergruppe holds Objekte
  for (const category of childrenOf(state, null)) {
    const groups = childrenOf(state, category.id)
    assert.ok(groups.length > 0 && groups.every(group => group.kind === 'group' && childrenOf(state, group.id).length > 0), category.name)
  }
  assert.ok(subtreeIds(state, childrenOf(state, null)[0].id).length > 3)
})

test('written as IFC and read back: the same structure, with the classes', () => {
  const state = tga()
  const ifc = writeVorlageIfc(state, VORLAGE_TGA_TITLE, 'x.ifc')
  assert.match(ifc, /^ISO-10303-21;/)
  assert.match(ifc, /FILE_SCHEMA\(\('IFC4'\)\)/)
  assert.equal(/IFCDISTRIBUTIONSYSTEM/i.test(ifc), false)
  const back = readVorlageIfc(ifc)
  assert.ok(back.ok)
  if (!back.ok) return
  assert.equal(back.skipped, 0)
  assert.equal(back.state.levels, 'flat')
  assert.deepEqual(findHierarchyViolations(back.state), [])
  assert.deepEqual(shape(back.state), shape(state))
  assert.equal(back.objects, shape(state).length)
})

test('writing twice gives the same file (stable ids), whatever the ids of the nodes', () => {
  n = 0
  const first = writeVorlageIfc(tga(), VORLAGE_TGA_TITLE, 'x.ifc')
  n = 500
  assert.equal(writeVorlageIfc(tga(), VORLAGE_TGA_TITLE, 'x.ifc'), first)
})

test('names with umlauts, ß, quotes and semicolons survive the file', () => {
  let state = EMPTY_FLAT
  const add = (parent: string | null, input: Parameters<typeof addNode>[2]) => {
    const r = addNode(state, parent, input, (() => { let k = 0; return () => `t${++n}-${++k}` })())
    assert.ok(r.ok)
    if (r.ok) state = r.state
    return r.ok ? r.value : ''
  }
  const category = add(null, { kind: 'category', name: "Lüftung; (Größe) 'A'" })
  const group = add(category, { kind: 'group', name: 'Straße \\ Weg' })
  add(group, { kind: 'family', name: 'Ölpumpe ) Ü', ifcClass: 'IfcPump' })
  const back = readVorlageIfc(writeVorlageIfc(state, 'Prüfung', 'p.ifc'))
  assert.ok(back.ok)
  if (back.ok) assert.deepEqual(shape(back.state), ["Lüftung; (Größe) 'A'/Straße \\ Weg/Ölpumpe ) Ü (IfcPump)"])
})

test('what is not a Vorlage is refused, and what does not fit is counted, not invented', () => {
  assert.deepEqual(readVorlageIfc('hello'), { ok: false, reason: 'not-ifc' })
  const plain = "ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#1=IFCPROJECT('a',$,'P',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n"
  assert.deepEqual(readVorlageIfc(plain), { ok: false, reason: 'no-structure' })
  const extra =
    "ISO-10303-21;\nDATA;\n#1=IFCGROUP('a',$,'K',$,'UniFC.Kategorie');\n#2=IFCGROUP('b',$,'U',$,'UniFC.Untergruppe');\n#3=IFCPUMPTYPE('c',$,'Pumpe',$,$,$,$,$,$,.NOTDEFINED.);\n" +
    "#4=IFCPUMPTYPE('d',$,'Lose',$,$,$,$,$,$,.NOTDEFINED.);\n#5=IFCRELASSIGNSTOGROUP('e',$,$,$,(#2),$,#1);\n#6=IFCRELASSIGNSTOGROUP('f',$,$,$,(#3),$,#2);\nENDSEC;\nEND-ISO-10303-21;\n"
  const read = readVorlageIfc(extra)
  assert.ok(read.ok)
  if (read.ok) {
    assert.deepEqual(shape(read.state), ['K/U/Pumpe (IfcPump)'])
    assert.equal(read.skipped, 1)
  }
})

test('vorlagen/Vorlage-Anlagenstruktur-HLS.ifc is what the script writes today (regenerate: node scripts/make-vorlage-ifc.mjs)', () => {
  n = 0
  const file = readFileSync(new URL('../../vorlagen/Vorlage-Anlagenstruktur-HLS.ifc', import.meta.url), 'utf8')
  assert.equal(file, writeVorlageIfc(tga(), VORLAGE_TGA_TITLE, 'Vorlage-Anlagenstruktur-HLS.ifc'))
})
