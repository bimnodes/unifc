// P1-01 — Pruebas de regresión y diagnóstico de la IDENTIDAD IFC (GlobalId, relaciones, planos, documentos).
//
// Tipos de prueba:
//  - "CONSERVA": comportamiento correcto. Si falla, es una regresión.
//  - "P1-05": el writer del catálogo conserva los GlobalId y las relaciones ajenas y no deja referencias colgantes (informe P0 v0.2, D1-D3; spec AC-02). Antes de
//    P1-05b eran «DEFECTO CONOCIDO» (pasaban mientras el defecto existiera) y «OBJETIVO» (`todo`); con el writer nuevo son pruebas normales, y la copia congelada
//    del writer anterior (`ifcCatalogWriteLegacyFixture.ts`) demuestra que cada prueba detecta el defecto: con ella fallan.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCatalogSelection } from './ifcCatalog.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { legacyWriteCatalog } from './ifcCatalogWriteLegacyFixture.ts'
import { str } from './ifcNative.ts'
import { readPlanRefs, readProjectId, writePlanPlacements } from './ifcPlans.ts'
import { decodeBytes } from './ifcSetup.ts'
import { entities, readDocuments } from './ifcStructure.ts'
import { CATALOG_SELECTION, append, compare, groupStep, inventory, legacyProject, preP102 } from './ifcIdentityFixture.ts'

const isCatalog = (key: string) => key.startsWith('IFCGROUP:unifc:hlsk')
const isCatalogRelation = (key: string) => key.startsWith('GRP ')

test('el proyecto ficticio es coherente: catálogo, planos, documentos y ninguna referencia colgante', () => {
  const bytes = legacyProject()
  const found = inventory(bytes)

  assert.deepEqual(readCatalogSelection(bytes).sort(), [...CATALOG_SELECTION].sort())
  assert.equal(readPlanRefs(bytes).length, 2)
  assert.equal(readDocuments(bytes).length, 4)
  assert.deepEqual(found.dangling, [])
  assert.equal([...found.guids.keys()].filter(isCatalog).length, 17)
})

test('CONSERVA: el GlobalId del proyecto, plantas, actores, planos y documentos sobreviven al writer del catálogo', () => {
  const before = legacyProject()
  const after = writeCatalog(before, ['410.0.1', '420.0.0'])
  const change = compare(inventory(before), inventory(after))

  assert.equal(readProjectId(after), readProjectId(before))
  assert.deepEqual(
    change.lostObjects.filter(key => !isCatalog(key)),
    []
  )
  assert.deepEqual(
    change.changedGuids.filter(key => !isCatalog(key)),
    []
  )
  assert.deepEqual(
    change.lostRelations.filter(key => !isCatalogRelation(key)),
    []
  )
  assert.deepEqual(
    change.changedRelations.filter(key => !isCatalogRelation(key)),
    []
  )
  assert.deepEqual(readPlanRefs(after), readPlanRefs(before), 'mismos ids, página, escala y offset')
  assert.equal(readDocuments(after).length, 4)
  assert.deepEqual(inventory(after).dangling, [])
})

test('CONSERVA: escala, página y offset de los planos sobreviven a 5 ciclos de guardar y reabrir', () => {
  let bytes = legacyProject()
  const id = readProjectId(bytes)

  for (let n = 0; n < 5; n++) {
    const [first, second] = readPlanRefs(bytes)
    bytes = writePlanPlacements(bytes, {
      [first.id]: { page: 3, scale: 0.0125 + n, offset: { x: 2.5 + n, y: -1 } },
      [second.id]: { page: null, scale: 0.002, offset: { x: 0, y: 4 } }
    })
    bytes = writeCatalog(bytes, readCatalogSelection(bytes))
  }

  const [first, second] = readPlanRefs(bytes)
  assert.deepEqual([first.page, first.scale, first.offset], [3, 4.0125, { x: 6.5, y: -1 }])
  assert.deepEqual([second.page, second.scale, second.offset], [null, 0.002, { x: 0, y: 4 }])
  assert.equal(readProjectId(bytes), id)
})

test('el id de un plano sigue siendo el número STEP de su referencia (los archivos y la interfaz lo usan)', () => {
  for (const plan of readPlanRefs(legacyProject())) assert.match(plan.id, /^\d+$/)
})

test('P1-02: los planos nuevos llevan un Identification estable, único y con forma de GlobalId; los adjuntos sin plano no', () => {
  const bytes = legacyProject()
  const text = decodeBytes(bytes)
  const plans = readPlanRefs(bytes)

  assert.equal(plans.length, 2)
  for (const plan of plans) assert.match(plan.identification, /^[0-3][0-9A-Za-z_$]{21}$/)
  assert.notEqual(plans[0].identification, plans[1].identification)
  assert.match(text, /#\d+=IFCDOCUMENTREFERENCE\('EG_Grundriss\.pdf','[^']{22}','EG_Grundriss\.pdf',/)
  assert.match(text, /#\d+=IFCDOCUMENTREFERENCE\('Gutachten d''Arc\.docx',\$,/, 'adjunto sin plano: sin Identification')
})

test('P1-02: el Identification de los planos sobrevive al writer del catálogo y a guardar posiciones', () => {
  const before = legacyProject()
  const ids = readPlanRefs(before).map(plan => plan.identification)

  let after = writeCatalog(before, ['410.0.1'])
  const [first] = readPlanRefs(after)
  after = writePlanPlacements(after, { [first.id]: { page: 1, scale: 0.5, offset: { x: 1, y: 2 } } })

  assert.deepEqual(
    readPlanRefs(after).map(plan => plan.identification),
    ids
  )
})

test('P1-02: la cabecera FILE_NAME cumple IFC4: `authorization` es un texto, no $', () => {
  const header = /FILE_NAME\([^;]*\);/.exec(decodeBytes(legacyProject()))?.[0] ?? ''
  assert.match(header, /,'UniFC',''\);$/)
  assert.doesNotMatch(header, /\$/)
})

test('COMPATIBILIDAD: un archivo anterior a P1-02 (cabecera con $, planos sin Identification) se sigue leyendo igual', () => {
  const current = legacyProject()
  const old = preP102(current)
  const text = decodeBytes(old)

  assert.match(text, /FILE_NAME\([^;]*,\$\);/)
  assert.match(text, /#\d+=IFCDOCUMENTREFERENCE\('EG_Grundriss\.pdf',\$,/)
  assert.deepEqual(
    readPlanRefs(old).map(plan => ({ ...plan, identification: '' })),
    readPlanRefs(current).map(plan => ({ ...plan, identification: '' }))
  )
  assert.ok(readPlanRefs(old).every(plan => plan.identification === ''))
  assert.equal(readDocuments(old).length, 4)
  assert.equal(readProjectId(old), readProjectId(current))

  const saved = writePlanPlacements(old, { [readPlanRefs(old)[0].id]: { page: 4, scale: 0.01, offset: { x: 0, y: 0 } } })
  assert.equal(readPlanRefs(saved)[0].page, 4)
  assert.equal(readPlanRefs(saved)[0].identification, '')
})

// ---- P1-05: el writer del catálogo conserva identidad y relaciones (informe P0 v0.2, D1-D3) -------------------------------------------------------------

function withExternalRelation(): Uint8Array {
  const base = legacyProject()
  const group = groupStep(base, '410')
  return append(base, id => [`#${id}=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);`, `#${id + 1}=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#${id}),$,#${group});`])
}

function withDocumentReference(): Uint8Array {
  const base = legacyProject()
  const plan = readPlanRefs(base)[0].id
  return append(base, id => [`#${id}=IFCRELASSOCIATESDOCUMENT('0docRelGuid00000000000',$,$,$,(#${groupStep(base, '430')}),#${plan});`])
}

const objectType = (bytes: Uint8Array, step: string) => str(entities(decodeBytes(bytes), 'IFCGROUP').find(group => group.id === step)?.args[4])
const guidOf = (bytes: Uint8Array, step: string) => str(entities(decodeBytes(bytes), 'IFCGROUP').find(group => group.id === step)?.args[0])

test('P1-05 · D1: guardar el MISMO catálogo conserva el GlobalId de todos los grupos y relaciones; guardarlo otra vez no cambia ni un byte', () => {
  const before = legacyProject()
  const first = writeCatalog(before, readCatalogSelection(before))
  const second = writeCatalog(first, readCatalogSelection(first))
  const change = compare(inventory(before), inventory(first))

  assert.deepEqual(change.changedGuids, [])
  assert.deepEqual(change.changedRelations, [])
  assert.equal(change.keptGuids.filter(isCatalog).length, 17, 'los 17 grupos se conservan')
  assert.equal(change.keptRelations.filter(isCatalogRelation).length, 10, 'las 10 relaciones se conservan')
  assert.equal(change.keptGuids.filter(key => !isCatalog(key)).length, 9, 'los demás objetos se conservan')
  assert.equal(Buffer.compare(Buffer.from(first), Buffer.from(second)), 0, 'idempotente: la segunda vez no cambia ni un byte')
  assert.deepEqual(readCatalogSelection(first).sort(), readCatalogSelection(before).sort())
})

test('P1-05 · D1 (control): el writer ANTERIOR regeneraba los 17 grupos y las 10 relaciones; esta prueba detecta ese defecto', () => {
  const before = legacyProject()
  const old = legacyWriteCatalog(before, readCatalogSelection(before))
  const change = compare(inventory(before), inventory(old))
  assert.equal(change.changedGuids.filter(isCatalog).length, 17)
  assert.equal(change.changedRelations.filter(isCatalogRelation).length, 10)
})

test('P1-05 · D2: una relación externa hacia un grupo del catálogo se conserva, también cuando el grupo deja de estar elegido (se retira, no se borra)', () => {
  const withExternal = withExternalRelation()
  assert.ok(decodeBytes(withExternal).includes('0extRelGuid00000000000'))
  const group = groupStep(withExternal, '410')
  const guid = guidOf(withExternal, group)

  // Misma selección: la relación sigue
  const same = writeCatalog(withExternal, readCatalogSelection(withExternal))
  assert.ok(decodeBytes(same).includes('0extRelGuid00000000000'))
  assert.ok(decodeBytes(same).includes("'Ajeno'"))
  assert.deepEqual(inventory(same).dangling, [])

  // El grupo 410 y todo lo que cuelga de él deja de estar elegido: el grupo se RETIRA (mismo GlobalId, misma posición) y la relación ajena sigue intacta
  const without = writeCatalog(withExternal, ['420.0.0', '430.4.3'])
  const text = decodeBytes(without)
  assert.ok(text.includes('0extRelGuid00000000000'), 'la relación ajena sigue')
  assert.equal(objectType(without, group), 'unifc:hlsk:retired')
  assert.equal(guidOf(without, group), guid, 'el grupo conserva su GlobalId')
  assert.deepEqual(inventory(without).dangling, [])
  assert.deepEqual(readCatalogSelection(without).sort(), ['420.0.0', '430.4.3'], 'el grupo retirado no cuenta como elegido')

  // Volver a elegirlo reactiva EL MISMO grupo
  const back = writeCatalog(without, ['410.0.1', '420.0.0', '430.4.3'])
  assert.equal(objectType(back, group), 'unifc:hlsk')
  assert.equal(guidOf(back, group), guid)
  assert.ok(decodeBytes(back).includes('0extRelGuid00000000000'))
  assert.deepEqual(readCatalogSelection(back).sort(), ['410.0.1', '420.0.0', '430.4.3'])
})

test('P1-05 · D2 (control): el writer ANTERIOR borraba esa relación en silencio', () => {
  const withExternal = withExternalRelation()
  const old = decodeBytes(legacyWriteCatalog(withExternal, readCatalogSelection(withExternal)))
  assert.ok(!old.includes('0extRelGuid00000000000'))
})

test('P1-05 · D3: nunca quedan referencias colgantes tras cambiar la selección (el grupo referenciado desde fuera se retira, no se elimina)', () => {
  const withReference = withDocumentReference()
  assert.deepEqual(inventory(withReference).dangling, [])
  const group = groupStep(withReference, '430')

  const after = writeCatalog(withReference, ['410.0.1'])
  assert.deepEqual(inventory(after).dangling, [])
  assert.ok(decodeBytes(after).includes('0docRelGuid00000000000'), 'la asociación del documento sigue')
  assert.equal(objectType(after, group), 'unifc:hlsk:retired')
  assert.deepEqual(readCatalogSelection(after), ['410.0.1'])
})

test('P1-05 · D3 (control): el writer ANTERIOR dejaba la referencia colgante', () => {
  const old = inventory(legacyWriteCatalog(withDocumentReference(), ['410.0.1']))
  assert.equal(old.dangling.length, 1)
  assert.match(old.dangling[0], /IFCRELASSOCIATESDOCUMENT/)
})
