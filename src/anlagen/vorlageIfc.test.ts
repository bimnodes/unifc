import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addNode, applyVorlage, asIfcType, childrenOf, EMPTY_FLAT, IFC_CLASSES, findHierarchyViolations, findOrphans, subtreeIds, type AnlState } from './model.ts'
import { VORLAGE_TGA, VORLAGE_TGA_TITLE } from './vorlageTga.ts'
import { readVorlageIfc, writeVorlageIfc } from './vorlageIfc.ts'

let n = 0
const tga = (): AnlState => applyVorlage({ id: 'hls-flat', name: VORLAGE_TGA_TITLE, nodes: VORLAGE_TGA }, () => `v${++n}`, EMPTY_FLAT)

// the structure as text, ignoring ids: «Kategorie/Untergruppe/IFC-Typ/Objekt (class)», with « CIRCULATOR» after the class when it has a PredefinedType, sorted
const shape = (state: AnlState): string[] =>
  Object.values(state.nodes)
    .filter(node => node.kind === 'family')
    .map(node => {
      const type = state.nodes[node.parentId as string]
      const group = state.nodes[type.parentId as string]
      const category = state.nodes[group.parentId as string]
      const def = state.families[node.familyId as string]
      return `${category.name}/${group.name}/${type.name}/${node.name} (${def.ifcClass}${def.predefined ? ' ' + def.predefined : ''})`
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
  // the Kategorie is the kind of Anlage, not a DIN 276 number; no openings (Aussparungen), no Elektro
  assert.equal(names.some(name => /^\d/.test(name) || /aussparung|durchbr|elektro/i.test(name)), false)
  for (const wanted of ['Abwasseranlagen', 'Wasseranlagen', 'Gasanlagen', 'Wärmeversorgungsanlagen', 'Lüftungsanlagen', 'Klimaanlagen', 'Kälteanlagen']) assert.ok(names.includes(wanted), wanted)
  // the Untergruppen of Abwasseranlagen as in the HLSK catalogue, with no numbers and no system level between
  const kids = (parent: string) => childrenOf(state, childrenOf(state, null).find(node => node.name === parent)!.id).map(node => node.name)
  assert.deepEqual(kids('Abwasseranlagen'), ['Abwasserbehandlung- und Hebeanlagen', 'Abwasserleitungen', 'Grundleitungen und Abläufe'])
  assert.deepEqual(kids('Wasseranlagen'), ['Installationswände', 'Sanitärräume', 'Verteilung', 'Zentraltechnik'])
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
  const type = add(group, { kind: 'type', ifcClass: 'IfcPumpType' })
  add(type, { kind: 'family', name: 'Ölpumpe ) Ü', ifcClass: 'IfcPumpType', predefined: 'CIRCULATOR' })
  const back = readVorlageIfc(writeVorlageIfc(state, 'Prüfung', 'p.ifc'))
  assert.ok(back.ok)
  if (back.ok) assert.deepEqual(shape(back.state), ["Lüftung; (Größe) 'A'/Straße \\ Weg/IfcPumpType/Ölpumpe ) Ü (IfcPumpType CIRCULATOR)"])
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
    // a file from before the IFC-Typ level: the Objekt goes under the IFC-Typ of its class
    assert.deepEqual(shape(read.state), ['K/U/IfcPumpType/Pumpe (IfcPumpType)'])
    assert.equal(read.skipped, 1)
  }
})

test('the IFC-Typ level is written as a group and the PredefinedType as the type entity value', () => {
  let state = EMPTY_FLAT
  const add = (parent: string | null, input: Parameters<typeof addNode>[2]) => {
    const r = addNode(state, parent, input, (() => { let k = 0; return () => `p${++n}-${++k}` })())
    assert.ok(r.ok)
    if (r.ok) state = r.state
    return r.ok ? r.value : ''
  }
  const group = add(add(null, { kind: 'category', name: 'K' }), { kind: 'group', name: 'U' })
  const pumps = add(group, { kind: 'type', ifcClass: 'IfcPumpType' })
  add(pumps, { kind: 'family', name: 'Wet', ifcClass: 'IfcPumpType', predefined: 'CIRCULATOR' })
  add(pumps, { kind: 'family', name: 'Allgemein', ifcClass: 'IfcPumpType' })
  add(add(group, { kind: 'type', ifcClass: 'IfcDistributionElementType' }), { kind: 'family', name: 'Etwas', ifcClass: 'IfcDistributionElementType' })
  const file = writeVorlageIfc(state, 'T', 'T.ifc')
  assert.match(file, /IFCGROUP\('[^']+',\$,'IfcPumpType',\$,'UniFC\.Typ'\)/)
  assert.match(file, /IFCPUMPTYPE\('[^']+',\$,'Wet'[^;]*\.CIRCULATOR\.\);/)
  assert.match(file, /IFCPUMPTYPE\('[^']+',\$,'Allgemein'[^;]*\.NOTDEFINED\.\);/)
  // the IFC-Typ group holds the types, the Untergruppe holds the IFC-Typ groups
  const back = readVorlageIfc(file)
  assert.ok(back.ok)
  if (back.ok) {
    assert.deepEqual(shape(back.state), ['K/U/IfcDistributionElementType/Etwas (IfcDistributionElementType)', 'K/U/IfcPumpType/Allgemein (IfcPumpType)', 'K/U/IfcPumpType/Wet (IfcPumpType CIRCULATOR)'])
    assert.equal(back.skipped, 0)
    assert.deepEqual(findHierarchyViolations(back.state), [])
    assert.deepEqual(findOrphans(back.state), [])
  }
})

test('vorlagen/Vorlage-Anlagenstruktur-HLS.ifc is what the script writes today (regenerate: node scripts/make-vorlage-ifc.mjs)', () => {
  n = 0
  const file = readFileSync(new URL('../../vorlagen/Vorlage-Anlagenstruktur-HLS.ifc', import.meta.url), 'utf8')
  assert.equal(file, writeVorlageIfc(tga(), VORLAGE_TGA_TITLE, 'Vorlage-Anlagenstruktur-HLS.ifc'))
})

test('every IFC type an Objekt may have survives the write and read of a Vorlage', () => {
  let state: AnlState = EMPTY_FLAT
  const category = addNode(state, null, { kind: 'category', name: 'K' })
  assert.ok(category.ok)
  const group = addNode(category.state, category.value, { kind: 'group', name: 'U' })
  assert.ok(group.ok)
  state = group.state
  for (const ifcClass of IFC_CLASSES) {
    const holder = addNode(state, group.value, { kind: 'type', ifcClass })
    assert.ok(holder.ok)
    const added = addNode(holder.state, holder.value, { kind: 'family', name: ifcClass, ifcClass })
    assert.ok(added.ok)
    state = added.state
  }
  const back = readVorlageIfc(writeVorlageIfc(state, 'T', 'T.ifc'))
  assert.ok(back.ok)
  if (back.ok) assert.equal(Object.values(back.state.families).filter(family => family.name === family.ifcClass).length, IFC_CLASSES.length)
})

test('an Objekt is written as the IFC type, never as an element', () => {
  assert.ok(IFC_CLASSES.every(ifcClass => ifcClass.endsWith('Type')))
  assert.equal(asIfcType('IfcPump'), 'IfcPumpType')
  assert.equal(asIfcType('IfcPumpType'), 'IfcPumpType')
  assert.equal(asIfcType('IfcNoSuchThing'), 'IfcDistributionElementType')
})

test('the HLS Vorlage has at least one Objekt for every IFC type the form offers', () => {
  const used = new Set(Object.values(tga().families).map(family => family.ifcClass))
  assert.deepEqual(IFC_CLASSES.filter(ifcClass => !used.has(ifcClass)), [])
})
