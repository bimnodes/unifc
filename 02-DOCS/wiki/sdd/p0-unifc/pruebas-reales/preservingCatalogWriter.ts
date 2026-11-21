// P0 — PROTOTIPO de writer de catálogo que preserva GlobalId (propuesta de P1-04). NO sustituye a
// src/projectSetup/ifcCatalogWrite.ts. Reglas:
//  1. Identidad = legacyPathId (el ObjectType/Description 'ids de hlsk.ts' ya escritos en args[3]); se conserva el GlobalId del grupo.
//  2. Solo se eliminan grupos que dejan de estar elegidos Y no los referencia ninguna entidad ajena al catálogo;
//     si los referencia algo ajeno, se RETIENEN y se informan (needsReview): nunca se borra ni se deja colgante.
//  3. Las relaciones internas del catálogo (grupo padre -> grupos hijos) se reescriben EN SU SITIO conservando su GlobalId.
//  4. Los números STEP nuevos siguen tras el máximo del archivo ORIGINAL: un id liberado jamás se reutiliza.
//  5. Idempotente: aplicar dos veces la misma selección da bytes idénticos.
import { CATALOG_MARK } from '../../../../../src/newProject/catalog/catalogIfc.ts'
import { catalogLabel, nodesToWrite, parentId } from '../../../../../src/newProject/catalog/hlsk.ts'
import { decodeBytes, encodeStepString, encodeText } from '../../../../../src/projectSetup/ifcSetup.ts'
import { newGuid } from '../../../../../src/ifcGuid.ts'
import { entities, ref, refs } from '../../../../../src/projectSetup/ifcStructure.ts'
import { str } from '../../../../../src/projectSetup/ifcNative.ts'

export interface CatalogWriteReport {
  keptGroups: number
  addedGroups: number
  removedGroups: number
  retainedBecauseReferenced: string[]
  needsMappingReview: string[]
  keptRelations: number
  addedRelations: number
  removedRelations: number
}

const STATEMENT = (id: string, type: string) => new RegExp(String.raw`#${id}=${type}\((?:'(?:[^']|'')*'|[^';])*\);\r?\n?`)
const q = (v: string) => `'${encodeStepString(v)}'`

export function writeCatalogPreserving(bytes: Uint8Array, selected: string[], guid: () => string = newGuid): { bytes: Uint8Array; report: CatalogWriteReport } {
  let text = decodeBytes(bytes)
  const report: CatalogWriteReport = { keptGroups: 0, addedGroups: 0, removedGroups: 0, retainedBecauseReferenced: [], needsMappingReview: [], keptRelations: 0, addedRelations: 0, removedRelations: 0 }

  // --- estado actual
  const current = new Map<string, { step: string; guid: string; name: string }>() // nodeId -> grupo
  const stepToNode = new Map<string, string>()
  for (const { id, args } of entities(text, 'IFCGROUP')) {
    if (str(args[4]) !== CATALOG_MARK) continue
    const nodeId = str(args[3])
    if (!nodeId || current.has(nodeId)) {
      report.needsMappingReview.push(`#${id} (${nodeId || 'sin legacyPathId'})`)
      continue // ambiguo: no se toca, no se asigna en silencio
    }
    current.set(nodeId, { step: id, guid: str(args[0]), name: str(args[2]) })
    stepToNode.set(id, nodeId)
  }
  const ambiguous = new Set(report.needsMappingReview.map(s => /#(\d+)/.exec(s)![1]))

  const relations = entities(text, 'IFCRELASSIGNSTOGROUP').map(e => ({ step: e.id, guid: str(e.args[0]), parent: ref(e.args[6]), members: refs(e.args[4]) }))
  const isInternal = (r: (typeof relations)[number]) => stepToNode.has(r.parent) && r.members.length > 0 && r.members.every(m => stepToNode.has(m))

  const wanted = nodesToWrite(selected)
  const wantedIds = new Set(wanted.map(n => n.id))
  const max = Math.max(0, ...[...text.matchAll(/^#(\d+)=/gm)].map(m => Number(m[1])))
  let next = max
  const added: string[] = []
  const add = (entity: string) => (added.push(`#${++next}=${entity};`), next)

  // --- quién referencia a cada grupo desde FUERA del catálogo
  const referencedOutside = (step: string) => {
    const re = new RegExp(String.raw`#${step}(?!\d)`)
    for (const line of text.split('\n')) {
      const own = /^#(\d+)=/.exec(line)?.[1]
      if (!own || own === step || !re.test(line.replace(/^#\d+=/, ''))) continue
      if (stepToNode.has(own)) continue // otro grupo del catálogo
      if (relations.some(r => r.step === own && isInternal(r))) continue // relación interna
      return true
    }
    return false
  }

  // --- 1) grupos: conservar, retener o eliminar
  const stepOf = new Map<string, number>() // nodeId -> número STEP final
  for (const [nodeId, g] of current) {
    if (wantedIds.has(nodeId)) {
      report.keptGroups++
      stepOf.set(nodeId, Number(g.step))
      const node = wanted.find(n => n.id === nodeId)!
      if (g.name !== catalogLabel(node)) {
        text = text.replace(new RegExp(String.raw`(#${g.step}=IFCGROUP\('(?:[^']|'')*',\$,)'(?:[^']|'')*'`), (_a, head: string) => `${head}${q(catalogLabel(node))}`)
      }
    } else if (referencedOutside(g.step)) {
      report.retainedBecauseReferenced.push(`${nodeId} (#${g.step})`)
      stepOf.set(nodeId, Number(g.step)) // sigue existiendo; no entra en la selección pero tampoco queda colgante
    } else {
      text = text.replace(STATEMENT(g.step, 'IFCGROUP'), '')
      report.removedGroups++
    }
  }
  // nuevos
  for (const node of wanted) {
    if (stepOf.has(node.id)) continue
    stepOf.set(node.id, add(`IFCGROUP('${guid()}',$,${q(catalogLabel(node))},${q(node.id)},${q(CATALOG_MARK)})`))
    report.addedGroups++
  }

  // --- 2) relaciones internas: se reescriben en su sitio por padre
  const desiredMembers = new Map<string, number[]>()
  for (const node of wanted) {
    const p = parentId(node.id)
    if (p !== undefined && wantedIds.has(p)) desiredMembers.set(p, [...(desiredMembers.get(p) ?? []), stepOf.get(node.id)!])
  }
  const handledParents = new Set<string>()
  for (const r of relations) {
    if (!isInternal(r) || ambiguous.has(r.parent)) continue
    const parentNode = stepToNode.get(r.parent)!
    const members = desiredMembers.get(parentNode)
    const gone = !text.includes(`#${r.parent}=IFCGROUP(`)
    if (gone || !members || handledParents.has(parentNode)) {
      text = text.replace(STATEMENT(r.step, 'IFCRELASSIGNSTOGROUP'), '')
      report.removedRelations++
      continue
    }
    handledParents.add(parentNode)
    const list = members.map(n => `#${n}`).join(',')
    const re = new RegExp(String.raw`(#${r.step}=IFCRELASSIGNSTOGROUP\('(?:[^']|'')*',\$,\$,\$,)\([^)]*\)`)
    text = text.replace(re, (_a, head: string) => `${head}(${list})`)
    report.keptRelations++
  }
  for (const [p, members] of desiredMembers) {
    if (handledParents.has(p)) continue
    add(`IFCRELASSIGNSTOGROUP('${guid()}',$,$,$,(${members.map(n => `#${n}`).join(',')}),$,#${stepOf.get(p)})`)
    report.addedRelations++
  }

  if (added.length > 0) {
    const end = text.lastIndexOf('ENDSEC;')
    if (end < 0) throw new Error('Not a STEP file: no ENDSEC')
    text = `${text.slice(0, end)}${added.join('\n')}\n${text.slice(end)}`
  }
  return { bytes: encodeText(text), report }
}
