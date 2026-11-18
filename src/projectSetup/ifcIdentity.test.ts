// P1-01 — Pruebas de regresión y diagnóstico de la IDENTIDAD IFC (GlobalId, relaciones, planos, documentos).
//
// Dos tipos de prueba:
//  - "CONSERVA": comportamiento correcto de hoy. Si falla, es una regresión.
//  - "DEFECTO CONOCIDO": describe el comportamiento erróneo actual del writer del catálogo (informe P0 v0.2, D1-D3).
//    PASA mientras el defecto exista, para que la integración continua no falle. Cuando P1-05 lo corrija, estas pruebas
//    fallarán a propósito: hay que borrarlas y quitar el `todo` de su pareja "OBJETIVO".
//  - "OBJETIVO (todo)": el comportamiento que se quiere. Registrado como `todo` sin cuerpo (no se ejecuta); su aserción vive en
//    las funciones objective*, que cada prueba «DEFECTO CONOCIDO» exige que sigan fallando.
//
// No se corrige ni se toca ningún código de producción.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCatalogSelection } from './ifcCatalog.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { readPlanRefs, readProjectId, writePlanPlacements } from './ifcPlans.ts'
import { decodeBytes } from './ifcSetup.ts'
import { readDocuments } from './ifcStructure.ts'
import { CATALOG_SELECTION, append, compare, groupStep, inventory, legacyProject } from './ifcIdentityFixture.ts'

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

test('DIAGNÓSTICO: el id de un plano es un número STEP; IfcDocumentReference no tiene GlobalId y su Identification está vacío', () => {
  const bytes = legacyProject()
  const text = decodeBytes(bytes)

  for (const plan of readPlanRefs(bytes)) assert.match(plan.id, /^\d+$/)
  assert.match(text, /#\d+=IFCDOCUMENTREFERENCE\('EG_Grundriss\.pdf',\$,/)
})

test('DIAGNÓSTICO: la cabecera FILE_NAME deja `authorization` sin valor (el esquema IFC4 lo exige)', () => {
  const header = /FILE_NAME\([^;]*\);/.exec(decodeBytes(legacyProject()))?.[0] ?? ''
  assert.match(header, /,\$\);$/, 'último atributo (authorization) = $')
})

// ---- Comportamiento objetivo (P1-05) como funciones: hoy FALLAN, y cada prueba «DEFECTO CONOCIDO» lo comprueba ------

function objectiveKeepGuids(): void {
  const before = legacyProject()
  const after = writeCatalog(before, readCatalogSelection(before))
  const change = compare(inventory(before), inventory(after))

  assert.deepEqual(change.changedGuids, [])
  assert.deepEqual(change.changedRelations, [])
}

function withExternalRelation(): Uint8Array {
  const base = legacyProject()
  const group = groupStep(base, '410')
  return append(base, id => [`#${id}=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);`, `#${id + 1}=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#${id}),$,#${group});`])
}

function objectiveKeepExternalRelation(): void {
  const withExternal = withExternalRelation()
  assert.ok(decodeBytes(writeCatalog(withExternal, readCatalogSelection(withExternal))).includes('0extRelGuid00000000000'))
}

function withDocumentReference(): Uint8Array {
  const base = legacyProject()
  const plan = readPlanRefs(base)[0].id
  return append(base, id => [`#${id}=IFCRELASSOCIATESDOCUMENT('0docRelGuid00000000000',$,$,$,(#${groupStep(base, '430')}),#${plan});`])
}

function objectiveNoDanglingReferences(): void {
  assert.deepEqual(inventory(writeCatalog(withDocumentReference(), ['410.0.1'])).dangling, [])
}

// ---- Defectos conocidos del writer del catálogo (informe P0 v0.2, D1-D3) ------------------------------------------

test('DEFECTO CONOCIDO D1: guardar el MISMO catálogo regenera el GlobalId de todos los grupos y relaciones del catálogo', () => {
  const before = legacyProject()
  const first = writeCatalog(before, readCatalogSelection(before))
  const second = writeCatalog(first, readCatalogSelection(first))
  const change = compare(inventory(before), inventory(first))

  assert.equal(change.changedGuids.filter(isCatalog).length, 17, 'los 17 grupos cambian')
  assert.equal(change.changedRelations.filter(isCatalogRelation).length, 10, 'las 10 relaciones cambian')
  assert.equal(change.keptGuids.filter(key => !isCatalog(key)).length, 9, 'los demás objetos se conservan')
  assert.notEqual(inventory(first).guids.get('IFCGROUP:unifc:hlsk|410'), inventory(second).guids.get('IFCGROUP:unifc:hlsk|410'), 'y cada guardado vuelve a cambiarlos')
  assert.throws(objectiveKeepGuids, 'el comportamiento objetivo de P1-05 aún no se cumple')
})

test('DEFECTO CONOCIDO D2: una relación externa hacia un grupo del catálogo se borra en silencio', () => {
  const withExternal = withExternalRelation()
  assert.ok(decodeBytes(withExternal).includes('0extRelGuid00000000000'))

  const after = decodeBytes(writeCatalog(withExternal, readCatalogSelection(withExternal)))
  assert.ok(!after.includes('0extRelGuid00000000000'), 'la relación desaparece')
  assert.ok(after.includes("'Ajeno'"), 'el objeto sigue, pero desligado del grupo')
  assert.throws(objectiveKeepExternalRelation, 'el comportamiento objetivo de P1-05 aún no se cumple')
})

test('DEFECTO CONOCIDO D3: una referencia externa a un grupo eliminado queda colgante', () => {
  const withReference = withDocumentReference()
  assert.deepEqual(inventory(withReference).dangling, [])

  const after = inventory(writeCatalog(withReference, ['410.0.1']))
  assert.equal(after.dangling.length, 1)
  assert.match(after.dangling[0], /IFCRELASSOCIATESDOCUMENT/)
  assert.throws(objectiveNoDanglingReferences, 'el comportamiento objetivo de P1-05 aún no se cumple')
})

// ---- Objetivos pendientes (P1-05). `todo` SIN cuerpo: quedan registrados, no se ejecutan y no producen fallos --------
// Su aserción es la función objective* de arriba; la comprueba la prueba «DEFECTO CONOCIDO» correspondiente.

test('OBJETIVO P1-05: guardar el mismo catálogo conserva todos los GlobalId', {
  todo: 'P1-05: writer que conserve GlobalId'
})
test('OBJETIVO P1-05: una relación externa a un grupo del catálogo se conserva', { todo: 'P1-05' })
test('OBJETIVO P1-05: nunca quedan referencias colgantes tras cambiar la selección', { todo: 'P1-05' })
