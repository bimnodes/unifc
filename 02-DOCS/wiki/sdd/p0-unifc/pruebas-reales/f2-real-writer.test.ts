// P0-F2 — pruebas sobre el CÓDIGO REAL de UniFC (src/projectSetup/ifcCatalogWrite.ts, ifcPlans.ts, ...).
// Ejecutar:  node --test 02-DOCS/wiki/sdd/p0-unifc/pruebas-reales/f2-real-writer.test.ts
// Los tests "REPRODUCE-*" afirman que el DEFECTO existe hoy: si alguien corrige el writer, fallarán a propósito.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { seedRandom, fixedDate } from './seed.ts'
import { CATALOG_SELECTION, legacyBytes } from './fixture.ts'
import { diff, inventory } from './inventory.ts'
import { writeCatalogPreserving } from './preservingCatalogWriter.ts'
import { writeCatalog } from '../../../../../src/projectSetup/ifcCatalogWrite.ts'
import { readCatalogSelection } from '../../../../../src/projectSetup/ifcCatalog.ts'
import { readPlanRefs, readProjectId, writePlanPlacements } from '../../../../../src/projectSetup/ifcPlans.ts'
import { decodeBytes, encodeText } from '../../../../../src/projectSetup/ifcSetup.ts'
import { readDocuments } from '../../../../../src/projectSetup/ifcStructure.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'evidencia', 'fixtures-ifc')
mkdirSync(OUT, { recursive: true })
const results: Record<string, unknown> = {}
const save = (name: string, bytes: Uint8Array) => writeFileSync(join(OUT, name), Buffer.from(bytes))
const make = (catalog?: string[]) => {
  seedRandom(20261118)
  return encodeText(fixedDate(decodeBytes(legacyBytes(catalog))))
}
const inv = (b: Uint8Array) => inventory(decodeBytes(b))
const catalogKeys = (i: ReturnType<typeof inv>) => [...i.guidByKey.keys()].filter(k => k.startsWith('IFCGROUP:'))
const maxId = (t: string) => Math.max(...[...t.matchAll(/^#(\d+)=/gm)].map(m => Number(m[1])))
const append = (t: string, extra: string) => encodeText(t.replace(/ENDSEC;\s*END-ISO/, extra + 'ENDSEC;\nEND-ISO'))
const groupStep = (t: string, code: string) => new RegExp(`#(\\d+)=IFCGROUP\\('[^']*',\\$,'${code} [^']*','${code}'`).exec(t)![1]

after(() => writeFileSync(join(HERE, '..', 'evidencia', 'f2-resultados.json'), JSON.stringify(results, null, 2) + '\n'))

test('fixture: generación real, 7 líneas de catálogo, planos, actores y documentos', () => {
  const b = make()
  save('01-legacy.ifc', b)
  const i = inv(b)
  assert.equal(readCatalogSelection(b).sort().join(), [...CATALOG_SELECTION].sort().join())
  assert.equal(readPlanRefs(b).length, 2)
  assert.equal(i.dangling.length, 0)
  results.fixture = { statements: i.statementCount, catalogGroups: catalogKeys(i).length, plans: [...i.plans.entries()], projectId: readProjectId(b), documents: readDocuments(b).length }
})

test('REPRODUCE-1: guardar el MISMO catálogo con el writer real regenera TODOS los GlobalId del catálogo', () => {
  const b0 = make()
  const b1 = writeCatalog(b0, readCatalogSelection(b0))
  save('02-after-real-writer-1.ifc', b1)
  const d = diff(inv(b0), inv(b1))
  const groupsChanged = d.changedGuids.filter(k => k.startsWith('IFCGROUP:'))
  const total = catalogKeys(inv(b0)).length
  assert.equal(groupsChanged.length, total)
  assert.equal(d.keptGuids, inv(b0).guidByKey.size - total, 'objetos no catálogo conservan GlobalId')
  const b2 = writeCatalog(b1, readCatalogSelection(b1))
  const b3 = writeCatalog(b2, readCatalogSelection(b2))
  const g = (b: Uint8Array) => inv(b).guidByKey.get('IFCGROUP:unifc:hlsk|410')
  assert.notEqual(g(b0), g(b1))
  assert.notEqual(g(b1), g(b2))
  assert.notEqual(g(b2), g(b3))
  results.reproduce1_guidRegeneration = {
    catalogGroups: total,
    groupsWithNewGuidAfterNoopSave: groupsChanged.length,
    relationsWithNewGuid: d.changedRelationGuids.filter(k => k.startsWith('GRP ')).length,
    nonCatalogObjectsKept: d.keptGuids,
    nonCatalogRelationsKept: d.keptRelations,
    sampleGroup_410: [g(b0), g(b1), g(b2), g(b3)],
  }
})

test('REPRODUCE-2: una relación EXTERNA hacia un grupo del catálogo se borra en silencio', () => {
  const t = decodeBytes(make())
  const n = maxId(t)
  const ext = `#${n + 1}=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);\n#${n + 2}=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#${n + 1}),$,#${groupStep(t, '410')});\n`
  const withExt = append(t, ext)
  save('03-external-relation-before.ifc', withExt)
  assert.ok(decodeBytes(withExt).includes('0extRelGuid00000000000'))
  const out = writeCatalog(withExt, readCatalogSelection(withExt))
  save('04-external-relation-after-real-writer.ifc', out)
  assert.ok(!decodeBytes(out).includes('0extRelGuid00000000000'))
  assert.ok(decodeBytes(out).includes("'Ajeno'"))
  results.reproduce2_externalRelationLost = { relationGuid: '0extRelGuid00000000000', survives: false }
})

test('REPRODUCE-3: referencia externa (IfcRelAssociatesDocument) a un grupo eliminado queda COLGANTE', () => {
  const t = decodeBytes(make())
  const doc = /#(\d+)=IFCDOCUMENTREFERENCE\('EG_Grundriss.pdf'/.exec(t)![1]
  const rel = `#${maxId(t) + 1}=IFCRELASSOCIATESDOCUMENT('0docRelGuid00000000000',$,$,$,(#${groupStep(t, '430')}),#${doc});\n`
  const withRef = append(t, rel)
  assert.equal(inv(withRef).dangling.length, 0)
  const out = writeCatalog(withRef, ['410.0.1'])
  save('05-dangling-after-real-writer.ifc', out)
  const i = inv(out)
  assert.ok(i.dangling.length > 0, 'colgante: ' + i.dangling.join('; '))
  results.reproduce3_dangling = { danglingReferences: i.dangling }
})

test('POSITIVO: GlobalId de proyecto, planos, actores y documentos sobreviven al writer real y a 5 ciclos guardar/reabrir', () => {
  const b0 = make()
  const plans0 = readPlanRefs(b0)
  const b1 = writeCatalog(b0, ['410.0.1', '420.0.0'])
  assert.equal(readProjectId(b1), readProjectId(b0))
  assert.deepEqual(readPlanRefs(b1), plans0)
  const d = diff(inv(b0), inv(b1))
  assert.deepEqual(d.lostObjects.filter(k => !k.startsWith('IFCGROUP:')), [])
  assert.equal(readDocuments(b1).length, readDocuments(b0).length)
  let b = b1
  for (let n = 0; n < 5; n++) {
    const [p, q] = readPlanRefs(b)
    b = writePlanPlacements(b, { [p.id]: { page: 3, scale: 0.0125 + n, offset: { x: 2.5 + n, y: -1 } }, [q.id]: { page: null, scale: 0.002, offset: { x: 0, y: 4 } } })
    b = writeCatalog(b, readCatalogSelection(b))
  }
  const [p, q] = readPlanRefs(b)
  assert.deepEqual([p.page, p.scale, p.offset], [3, 4.0125, { x: 6.5, y: -1 }])
  assert.deepEqual([q.page, q.scale, q.offset], [null, 0.002, { x: 0, y: 4 }])
  assert.equal(readProjectId(b), readProjectId(b0))
  results.positive_plansAndProject = { projectIdStable: true, planIdsAreStepNumbers: plans0.map(x => x.id), after5Cycles: [[p.page, p.scale, p.offset], [q.page, q.scale, q.offset]] }
})

test('HALLAZGO: IfcDocumentReference no tiene GlobalId; el id de plano es un número STEP no persistente', () => {
  const t = decodeBytes(make())
  assert.ok(/#\d+=IFCDOCUMENTREFERENCE\('EG_Grundriss\.pdf',\$,/.test(t), 'Identification (2.º atributo) vacío')
  results.finding_planIdentity = { identificationAttribute: '$ (vacío)', consequence: 'PlanRef.id = número STEP (#n); cambia si un tercero renumera el archivo; usar Identification como ID estable' }
})

test('PROTOTIPO: misma selección => archivo idéntico byte a byte (GlobalId conservados)', () => {
  const b0 = make()
  const r1 = writeCatalogPreserving(b0, readCatalogSelection(b0))
  assert.deepEqual(r1.bytes, b0)
  const d = diff(inv(b0), inv(r1.bytes))
  assert.equal(d.changedGuids.length + d.lostObjects.length + d.newObjects.length + d.changedRelationGuids.length + d.lostRelations.length, 0)
  results.prototype_noop = { identicalBytes: true, report: r1.report }
})

test('PROTOTIPO: cambio de selección conserva lo inalterado, añade/retira lo necesario, idempotente', () => {
  const b0 = make()
  const g0 = inv(b0).guidByKey
  const sel = ['410.0.1', '420.0.0', '470.0.0']
  let k = 0
  const r = writeCatalogPreserving(b0, sel, () => '0NEWGUID' + String(++k).padStart(14, '0'))
  save('06-after-preserving-writer.ifc', r.bytes)
  const i = inv(r.bytes)
  assert.deepEqual(readCatalogSelection(r.bytes).sort(), [...sel].sort())
  for (const key of ['IFCGROUP:unifc:hlsk|400|400', 'IFCGROUP:unifc:hlsk|410', 'IFCGROUP:unifc:hlsk|410.0.1', 'IFCGROUP:unifc:hlsk|420.0.0']) {
    if (g0.has(key)) assert.equal(i.guidByKey.get(key), g0.get(key), key)
  }
  assert.equal(i.dangling.length, 0)
  const r2 = writeCatalogPreserving(r.bytes, sel)
  assert.deepEqual(r2.bytes, r.bytes)
  const d = diff(inv(b0), i)
  results.prototype_change = { selection: sel, report: r.report, keptGuidsOverall: d.keptGuids, changedGuids: d.changedGuids, secondRunIdentical: true }
})

test('PROTOTIPO: conserva relaciones externas; retiene grupos referenciados desde fuera; sin colgantes', () => {
  const t = decodeBytes(make())
  const n = maxId(t)
  const doc = /#(\d+)=IFCDOCUMENTREFERENCE\('EG_Grundriss.pdf'/.exec(t)![1]
  const extra =
    `#${n + 1}=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);\n` +
    `#${n + 2}=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#${n + 1}),$,#${groupStep(t, '410')});\n` +
    `#${n + 3}=IFCRELASSOCIATESDOCUMENT('0docRelGuid00000000000',$,$,$,(#${groupStep(t, '430')}),#${doc});\n`
  const r = writeCatalogPreserving(append(t, extra), ['410.0.1'])
  const out = decodeBytes(r.bytes)
  assert.ok(out.includes('0extRelGuid00000000000'))
  assert.ok(out.includes('0docRelGuid00000000000'))
  assert.equal(inv(r.bytes).dangling.length, 0)
  assert.ok(r.report.retainedBecauseReferenced.some(s => s.startsWith('430')))
  save('07-external-refs-after-preserving-writer.ifc', r.bytes)
  results.prototype_externalRefs = { report: r.report, danglingAfter: 0 }
})

test('PROTOTIPO: grupo duplicado/ambiguo => needs_mapping_review, no se borra ni se asigna en silencio', () => {
  const t = decodeBytes(make())
  const withDup = append(t, `#${maxId(t) + 1}=IFCGROUP('0dupGuid00000000000000',$,'410 dup','410','unifc:hlsk');\n`)
  const r = writeCatalogPreserving(withDup, readCatalogSelection(withDup))
  assert.equal(r.report.needsMappingReview.length, 1)
  assert.ok(decodeBytes(r.bytes).includes('0dupGuid00000000000000'))
  results.prototype_ambiguous = r.report
})

test('MIGRACIÓN: idempotente sobre variantes sintéticas IFC4 (sin catálogo, 1 línea, completo, CRLF)', () => {
  const variants: Record<string, Uint8Array> = {
    sinCatalogo: make([]),
    unaLinea: make(['410.0.1']),
    completo: make(CATALOG_SELECTION),
    crlf: encodeText(decodeBytes(make()).replace(/\n/g, '\r\n')),
  }
  const report: Record<string, unknown> = {}
  for (const [name, b] of Object.entries(variants)) {
    const sel = readCatalogSelection(b)
    const m1 = writeCatalogPreserving(b, sel)
    const m2 = writeCatalogPreserving(m1.bytes, readCatalogSelection(m1.bytes))
    assert.deepEqual(m2.bytes, m1.bytes, `${name}: segunda migración idéntica`)
    assert.deepEqual(m1.bytes, b, `${name}: misma selección no altera el archivo`)
    assert.equal(inv(m2.bytes).dangling.length, 0)
    report[name] = { selection: sel.length, identicalToOriginal: true, idempotent: true }
  }
  results.migration_idempotent = report
})
