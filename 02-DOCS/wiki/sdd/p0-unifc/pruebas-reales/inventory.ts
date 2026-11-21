// P0 — herramientas de prueba de SOLO LECTURA sobre texto STEP (IFC4). Usa los lectores reales de UniFC (src/)
// sin modificarlos. No es código de producción: vive en la rama docs/p0-cierre-integracion.
import { entities, ref, refs } from '../../../../../src/projectSetup/ifcStructure.ts'
import { str } from '../../../../../src/projectSetup/ifcNative.ts'

export const ROOTED = ['IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCGROUP', 'IFCACTOR'] as const
export const RELATIONS = ['IFCRELAGGREGATES', 'IFCRELASSIGNSTOGROUP', 'IFCRELASSOCIATESDOCUMENT', 'IFCRELASSIGNSTOACTOR'] as const

export interface Inventory {
  /** GlobalId de cada objeto enraizado, por clase+nombre (descripción para grupos del catálogo) */
  guidByKey: Map<string, string>
  /** GlobalId de cada relación, indexado por una firma estable (clase + extremos resueltos a claves) */
  relationGuidBySignature: Map<string, string>
  /** Referencias #n que no apuntan a ninguna entidad (huérfanas) */
  dangling: string[]
  /** Descripción de cada IfcDocumentReference (plano: página/escala/offset), por nombre de fichero + planta */
  plans: Map<string, string>
  statementCount: number
}

export function inventory(text: string): Inventory {
  const ids = new Set([...text.matchAll(/^#(\d+)=/gm)].map(m => m[1]))
  const keyOf = new Map<string, string>()
  const guidByKey = new Map<string, string>()

  for (const type of ROOTED) {
    for (const { id, args } of entities(text, type)) {
      const base = type === 'IFCGROUP' ? `${str(args[4])}|${str(args[3]) || str(args[2])}` : str(args[2])
      let key = `${type}:${base}`
      let n = 1
      while (guidByKey.has(key)) key = `${type}:${base}#${++n}`
      keyOf.set(id, key)
      guidByKey.set(key, str(args[0]))
    }
  }
  for (const { id, args } of entities(text, 'IFCDOCUMENTREFERENCE')) keyOf.set(id, `IFCDOCUMENTREFERENCE:${str(args[2]) || str(args[0])}`)

  const relationGuidBySignature = new Map<string, string>()
  const members = (a: string[]) => (a.length ? a.map(m => keyOf.get(m) ?? `#${m}`).sort().join(',') : '')
  for (const { args, id } of entities(text, 'IFCRELAGGREGATES')) {
    relationGuidBySignature.set(`AGG ${keyOf.get(ref(args[4]))} -> ${members(refs(args[5]))} @${id}`.replace(/ @\d+$/, ''), str(args[0]))
  }
  for (const { args } of entities(text, 'IFCRELASSIGNSTOGROUP')) {
    relationGuidBySignature.set(`GRP ${keyOf.get(ref(args[6])) ?? '#' + ref(args[6])} <- ${members(refs(args[4]))}`, str(args[0]))
  }
  for (const { args } of entities(text, 'IFCRELASSOCIATESDOCUMENT')) {
    relationGuidBySignature.set(`DOC ${members(refs(args[4]))} -> ${keyOf.get(ref(args[5])) ?? '#' + ref(args[5])}`, str(args[0]))
  }
  for (const { args } of entities(text, 'IFCRELASSIGNSTOACTOR')) {
    relationGuidBySignature.set(`ACT ${members(refs(args[4]))} -> ${keyOf.get(ref(args[6])) ?? '#' + ref(args[6])}`, str(args[0]))
  }

  // Referencias colgantes: cualquier #n usado en el cuerpo de DATA que no se define
  const data = text.slice(text.indexOf('DATA;'))
  const dangling = new Set<string>()
  for (const line of data.split('\n')) {
    const body = line.replace(/^#\d+=/, '')
    for (const m of body.matchAll(/#(\d+)/g)) if (!ids.has(m[1])) dangling.add(`#${m[1]} en ${line.slice(0, 60)}`)
  }

  const plans = new Map<string, string>()
  const floorOfDoc = new Map<string, string>()
  for (const { args } of entities(text, 'IFCRELASSOCIATESDOCUMENT')) floorOfDoc.set(ref(args[5]), refs(args[4]).map(r => keyOf.get(r) ?? r).join(','))
  for (const { id, args } of entities(text, 'IFCDOCUMENTREFERENCE')) {
    if (str(args[3]).startsWith('unifc:attachment plan')) plans.set(`${str(args[2])}@${floorOfDoc.get(id)}`, str(args[3]))
  }

  return { guidByKey, relationGuidBySignature, dangling: [...dangling], plans, statementCount: ids.size }
}

export interface Diff {
  keptGuids: number
  changedGuids: string[]
  lostObjects: string[]
  newObjects: string[]
  keptRelations: number
  changedRelationGuids: string[]
  lostRelations: string[]
  newRelations: string[]
}

export function diff(before: Inventory, after: Inventory): Diff {
  const d: Diff = { keptGuids: 0, changedGuids: [], lostObjects: [], newObjects: [], keptRelations: 0, changedRelationGuids: [], lostRelations: [], newRelations: [] }
  for (const [k, g] of before.guidByKey) {
    const a = after.guidByKey.get(k)
    if (a === undefined) d.lostObjects.push(k)
    else if (a === g) d.keptGuids++
    else d.changedGuids.push(k)
  }
  for (const k of after.guidByKey.keys()) if (!before.guidByKey.has(k)) d.newObjects.push(k)
  for (const [k, g] of before.relationGuidBySignature) {
    const a = after.relationGuidBySignature.get(k)
    if (a === undefined) d.lostRelations.push(k)
    else if (a === g) d.keptRelations++
    else d.changedRelationGuids.push(k)
  }
  for (const k of after.relationGuidBySignature.keys()) if (!before.relationGuidBySignature.has(k)) d.newRelations.push(k)
  return d
}
