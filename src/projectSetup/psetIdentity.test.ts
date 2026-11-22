import assert from 'node:assert/strict'
import { test } from 'node:test'
import { composeIfcBytes } from './composeIfc.ts'
import { legacyReplacePset, legacyWriteSetupText } from './ifcWritersLegacyFixture.ts'
import { legacyProject } from './ifcIdentityFixture.ts'
import { str } from './ifcNative.ts'
import { decodeBytes, encodeText, writeSetupText } from './ifcSetup.ts'
import { entities, ref } from './ifcStructure.ts'
import { reuseGuids } from './psetIdentity.ts'
import { label, type PsetProperty } from './ifcProjectPset.ts'
import { DEFAULT_UNITS, UNIT_KINDS, UNIT_PROPERTY, UNITS_PSET, addUnitEntities, type ProjectUnits } from './units.ts'
import { writeUnitsText } from './ifcUnits.ts'
import { writeViewsText } from './ifcViews.ts'
import type { ViewConfig } from './viewSettings.ts'

// P1-05b′ — the property sets the app owns (project setup, units, views) keep the GlobalId of the set and of its relation when they are rewritten (spec AC-02, plan D-4).

const unitProps = (units: ProjectUnits): PsetProperty[] => UNIT_KINDS.map(kind => ({ name: UNIT_PROPERTY[kind], value: label(units[kind]), unit: add => addUnitEntities(add, kind, units[kind]) }))
const OWNED = ['Pset_UniFC_ProjectSetup', UNITS_PSET, 'Pset_UniFC_ViewSettings']
let n = 0
const fresh = () => `F${String(++n).padStart(21, '0')}`

interface Ids {
  set: string
  relation: string
}
// GlobalId of the set called `name` and of the relation that attaches it
function idsOf(text: string, name: string): Ids | undefined {
  const set = entities(text, 'IFCPROPERTYSET').find(entity => str(entity.args[2]) === name)
  if (!set) return undefined
  const relation = entities(text, 'IFCRELDEFINESBYPROPERTIES').find(entity => ref(entity.args[5]) === set.id)
  return { set: str(set.args[0]), relation: relation ? str(relation.args[0]) : '' }
}
const views = (scale: number): ViewConfig => ({ defaults: { '400': { cut: 2, bottomOffset: 0, topOffset: 0, scale } }, views: {} })

const base = decodeBytes(legacyProject([]))

test('P1-05b′ · el conjunto del panel y su relación conservan el GlobalId al reescribirse con otros valores', () => {
  const first = writeSetupText(base, { projectNumber: 'A-1' }, fresh)
  const ids = idsOf(first, 'Pset_UniFC_ProjectSetup')!
  assert.ok(ids && ids.relation !== '')
  const second = writeSetupText(first, { projectNumber: 'A-2', clientName: 'X' }, fresh)
  assert.deepEqual(idsOf(second, 'Pset_UniFC_ProjectSetup'), ids)
  // Control: la copia congelada del escritor anterior los regeneraba (esta prueba detecta ese defecto)
  n = 0
  const old = legacyWriteSetupText(legacyWriteSetupText(base, { projectNumber: 'A-1' }, fresh), { projectNumber: 'A-2' }, fresh)
  assert.notDeepEqual(idsOf(old, 'Pset_UniFC_ProjectSetup'), ids)
})

test('P1-05b′ · unidades y vistas: lo mismo, y los valores nuevos sí se escriben', () => {
  const u1 = writeUnitsText(base, DEFAULT_UNITS, fresh)
  const unitIds = idsOf(u1, UNITS_PSET)!
  const u2 = writeUnitsText(u1, { ...DEFAULT_UNITS, length: 'cm' }, fresh)
  assert.deepEqual(idsOf(u2, UNITS_PSET), unitIds)
  assert.ok(u2.includes("IFCLABEL('cm')") && !u2.includes("IFCLABEL('mm')"))

  const v1 = writeViewsText(base, views(100), fresh)
  const viewIds = idsOf(v1, 'Pset_UniFC_ViewSettings')!
  const v2 = writeViewsText(v1, views(50), fresh)
  assert.deepEqual(idsOf(v2, 'Pset_UniFC_ViewSettings'), viewIds)
  assert.notEqual(v1, v2)

  n = 0
  const control = legacyReplacePset(legacyReplacePset(base, UNITS_PSET, unitProps(DEFAULT_UNITS), fresh), UNITS_PSET, unitProps({ ...DEFAULT_UNITS, length: 'cm' }), fresh)
  assert.notDeepEqual(idsOf(control, UNITS_PSET), unitIds)
})

test('P1-05b′ · la primera escritura saca identificadores nuevos; los siguientes guardados no sacan ninguno', () => {
  let draws = 0
  const counting = () => {
    draws++
    return fresh()
  }
  const input = { values: { projectNumber: 'A' }, units: DEFAULT_UNITS, views: views(100), newGuid: counting }
  const once = composeIfcBytes({ ifcBytes: legacyProject([]), ...input }).data
  const drawnFirst = draws
  assert.ok(drawnFirst >= 6, 'tres conjuntos y tres relaciones')
  draws = 0
  const twice = composeIfcBytes({ ifcBytes: once, ...input, values: { projectNumber: 'B' } }).data
  assert.equal(draws, 0, 'reescribir los tres conjuntos no necesita ningún GlobalId nuevo')
  for (const name of OWNED) assert.deepEqual(idsOf(decodeBytes(twice), name), idsOf(decodeBytes(once), name), name)
  // Y es estable por muchos guardados
  let bytes = twice
  for (let i = 0; i < 5; i++) bytes = composeIfcBytes({ ifcBytes: bytes, ...input, values: { projectNumber: `C${i}` } }).data
  for (const name of OWNED) assert.deepEqual(idsOf(decodeBytes(bytes), name), idsOf(decodeBytes(once), name), name)
})

test('P1-05b′ · lo que no se puede conservar se genera nuevo: identificador mal formado, relación ausente, conjunto quitado y vuelto a poner', () => {
  const first = writeSetupText(base, { projectNumber: 'A-1' }, fresh)
  const ids = idsOf(first, 'Pset_UniFC_ProjectSetup')!
  // Un GlobalId que no tiene forma de GlobalId no se copia
  const broken = first.replace(`'${ids.set}'`, "'no-es-un-guid'")
  const fixed = writeSetupText(broken, { projectNumber: 'A-2' }, fresh)
  const after = idsOf(fixed, 'Pset_UniFC_ProjectSetup')!
  assert.notEqual(after.set, 'no-es-un-guid')
  assert.match(after.set, /^[0-9A-Za-z_$]{22}$/)
  assert.equal(after.relation, ids.relation, 'la relación sí conserva el suyo')
  // Sin relación: el conjunto conserva el suyo y la relación nueva sale nueva
  const noRelation = first.replace(/#\d+=IFCRELDEFINESBYPROPERTIES\([^;]*;\n?/, '')
  const again = idsOf(writeSetupText(noRelation, { projectNumber: 'A-3' }, fresh), 'Pset_UniFC_ProjectSetup')!
  assert.equal(again.set, ids.set)
  assert.notEqual(again.relation, ids.relation)
  // Quitado del todo y vuelto a poner: no queda nada que conservar
  const removed = writeSetupText(first, {}, fresh)
  assert.equal(idsOf(removed, 'Pset_UniFC_ProjectSetup'), undefined)
  assert.notDeepEqual(idsOf(writeSetupText(removed, { projectNumber: 'Z' }, fresh), 'Pset_UniFC_ProjectSetup'), ids)
})

test('P1-05b′ · reuseGuids entrega primero los conservados y después los nuevos', () => {
  let k = 0
  const next = reuseGuids(['0aaaaaaaaaaaaaaaaaaaaa', undefined], () => `N${++k}`)
  assert.equal(next(), '0aaaaaaaaaaaaaaaaaaaaa')
  assert.equal(next(), 'N1')
  assert.equal(next(), 'N2')
  assert.ok(encodeText(base).length > 0)
})
