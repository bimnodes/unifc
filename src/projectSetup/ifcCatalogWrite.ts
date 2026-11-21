// Changes the HLSK catalog choice of an IFC and PRESERVES what is already there (P1-05b; spec §12 M-02, AC-02/AC-03, ADR-02).
//
// The groups marked "unifc:hlsk" are brought in line with the new choice instead of being taken out and written again:
//  - A group that stays chosen keeps its GlobalId. Only what must change is changed in place (its label, and its Description, which becomes the catalogNodeId).
//  - A group that is no longer chosen is removed ONLY when nothing outside the catalog points at it. When something does (a relation of another tool, a document
//    association...), the group is RETIRED, not deleted: it keeps its GlobalId and its place in the file, and its ObjectType becomes `unifc:hlsk:retired`, which no
//    reader takes as a choice. Nothing is left dangling and nothing outside the catalog is touched. Choosing the node again revives the same group.
//  - The relations between catalog groups are rewritten in place (same GlobalId); the others are not touched.
//  - New entities are numbered after the highest number of the file as it was received: a number that is freed is never reused.
//  - It is idempotent: writing the same choice twice gives the same bytes.
//  - Groups that cannot be tied to a catalog node, or that appear twice for the same node, are not touched or assigned by guess: they are reported.
// Everything else in the file is left exactly as it is.

import { CATALOG_MARK } from '../newProject/catalog/catalogIfc.ts'
import { nodeIdOf, resolveCatalogRef } from '../newProject/catalog/catalogIds.ts'
import { CATALOG_TREE, catalogLabel, catalogNode, nodesToWrite, parentId, type CatalogNode } from '../newProject/catalog/hlsk.ts'
import { newGuid as globalGuid } from '../ifcGuid.ts'
import { readCatalogFromText, type CatalogGroup } from './ifcCatalog.ts'
import { str } from './ifcNative.ts'
import { decodeBytes, encodeStepString, encodeText } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'
import { findEntity, splitArgRanges } from './stepText.ts'

// ObjectType of a group that no longer stands for a choice but is kept because something outside the catalog points at it
export const CATALOG_RETIRED_MARK = 'unifc:hlsk:retired'

export interface CatalogWriteReport {
  keptGroups: number
  addedGroups: number
  removedGroups: number
  // The catalog nodes whose group was kept (hidden) because something outside the catalog references it
  retired: string[]
  revived: string[]
  // Groups left untouched because they could not be tied to one catalog node: «#step (reason)»
  needsMappingReview: string[]
  // Groups whose Description was written as the catalogNodeId
  rewrittenIdentities: number
  keptRelations: number
  addedRelations: number
  removedRelations: number
}

interface Group {
  step: string
  retired: boolean
  nodeId?: string
}

interface Edit {
  start: number
  end: number
  text: string
}

const quoted = (value: string) => `'${encodeStepString(value)}'`
const stepNumber = (step: string) => Number(step)

// Which catalog node each active group stands for: the identity it carries first, then its name among the children of the node its parent stands for
// (the same rules as the reader, see matchCatalog in hlsk.ts)
function assignActive(roots: CatalogGroup[]): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (read: CatalogGroup, node: CatalogNode) => {
    out.set(read.id, node.id)
    for (const child of read.children) {
      const match = (child.nodeId === undefined ? undefined : catalogNode(child.nodeId)) ?? node.children.find(candidate => catalogLabel(candidate) === child.name)
      if (match) walk(child, match)
    }
  }
  for (const root of roots) {
    const match = (root.nodeId === undefined ? undefined : catalogNode(root.nodeId)) ?? (root.name === catalogLabel(CATALOG_TREE) ? CATALOG_TREE : undefined)
    if (match) walk(root, match)
  }
  return out
}

// The entities, outside the catalog, that point at one of the `targets`. The text is read once, entity by entity, skipping quoted strings and /* comments */ (a `#12`
// inside a name is not a reference, and neither is a quote inside a comment a string). The DATA section is found the same way, so a `DATA;` inside a string of the header
// does not start it. `ignore` holds the numbers of the statements that are the catalog's own and do not count.
function referencedFromOutside(text: string, targets: ReadonlySet<string>, ignore: ReadonlySet<string>): Set<string> {
  const hit = new Set<string>()
  if (targets.size === 0) return hit

  let inData = false
  let inString = false
  let atStart = true
  let current = ''
  for (let i = 0; i < text.length; i++) {
    const char = text.charCodeAt(i)
    if (inString) {
      if (char === 39) inString = false
      continue
    }
    if (char === 47 && text.charCodeAt(i + 1) === 42) {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) break
      i = end + 1
      continue
    }
    if (char === 39) {
      inString = true
      atStart = false
      continue
    }
    if (char === 59) {
      atStart = true
      current = ''
      continue
    }
    if (!inData) {
      if (atStart && char === 68 && text.startsWith('DATA;', i)) {
        inData = true
        i += 4
        atStart = true
      } else if (char !== 32 && char !== 10 && char !== 13 && char !== 9) atStart = false
      continue
    }
    if (char === 35) {
      let end = i + 1
      while (end < text.length && text.charCodeAt(end) >= 48 && text.charCodeAt(end) <= 57) end++
      if (end > i + 1) {
        const id = text.slice(i + 1, end)
        if (atStart) current = id
        else if (targets.has(id) && id !== current && !ignore.has(current)) hit.add(id)
        atStart = false
        i = end - 1
      }
      continue
    }
    if (atStart && char !== 32 && char !== 10 && char !== 13 && char !== 9) atStart = false
  }
  return hit
}

export function writeCatalogDetailed(bytes: Uint8Array, selected: string[], newGuid: () => string = globalGuid): { bytes: Uint8Array; report: CatalogWriteReport } {
  const original = decodeBytes(bytes)
  const report: CatalogWriteReport = {
    keptGroups: 0,
    addedGroups: 0,
    removedGroups: 0,
    retired: [],
    revived: [],
    needsMappingReview: [],
    rewrittenIdentities: 0,
    keptRelations: 0,
    addedRelations: 0,
    removedRelations: 0
  }

  // ---- What is in the file ------------------------------------------------------------------------------------------------------------------------
  const present = original.includes(CATALOG_MARK)
  const assigned = present ? assignActive(readCatalogFromText(original)) : new Map<string, string>()
  const groups: Group[] = []
  const catalogSteps = new Set<string>()
  if (present) {
    for (const { id, args } of entities(original, 'IFCGROUP')) {
      const mark = str(args[4])
      if (mark !== CATALOG_MARK && mark !== CATALOG_RETIRED_MARK) continue
      catalogSteps.add(id)
      const retired = mark === CATALOG_RETIRED_MARK
      const nodeId = retired ? resolveCatalogRef(str(args[3])) : assigned.get(id)
      if (nodeId === undefined) report.needsMappingReview.push(`#${id} (sin nodo del catálogo)`)
      else groups.push({ step: id, retired, nodeId })
    }
  }

  // The canonical group of each node: an active one before a retired one, then the lowest number; the rest are duplicates and are not touched
  const byNode = new Map<string, Group[]>()
  for (const group of groups) byNode.set(group.nodeId!, [...(byNode.get(group.nodeId!) ?? []), group])
  const canonical = new Map<string, Group>()
  const duplicates = new Set<string>()
  for (const [nodeId, list] of byNode) {
    list.sort((a, b) => Number(a.retired) - Number(b.retired) || stepNumber(a.step) - stepNumber(b.step))
    canonical.set(nodeId, list[0])
    for (const extra of list.slice(1)) {
      duplicates.add(extra.step)
      report.needsMappingReview.push(`#${extra.step} (${nodeId} aparece más de una vez)`)
    }
  }
  const canonicalSteps = new Set([...canonical.values()].map(group => group.step))

  const wanted = nodesToWrite(selected)
  const wantedIds = new Set(wanted.map(node => node.id))

  // The relations that belong to the catalog: from a canonical group to canonical groups only. Any other relation is not ours and is not touched.
  const allRelations = present ? entities(original, 'IFCRELASSIGNSTOGROUP').map(({ id, args }) => ({ step: id, relating: ref(args[6]), members: refs(args[4]) })) : []
  // A relation whose parent is already retired and still not chosen is frozen with it: it is not rewritten or removed (what the classification of a relation depends on must
  // not change between two writes of the same choice, or the second write would not be a no-op)
  const retiredParent = (step: string) => [...canonical.values()].some(group => group.step === step && group.retired && !wantedIds.has(group.nodeId!))
  const looksInternal = (relation: (typeof allRelations)[number]) =>
    canonicalSteps.has(relation.relating) && !retiredParent(relation.relating) && relation.members.length > 0 && relation.members.every(member => canonicalSteps.has(member))

  // ---- Who points at the groups that are going away -------------------------------------------------------------------------------------------------
  const leaving = [...canonical.values()].filter(group => !wantedIds.has(group.nodeId!) && !group.retired)
  const leavingDuplicates = [...duplicates].filter(step => !wantedIds.has(groups.find(group => group.step === step)!.nodeId!))
  const targets = new Set([...leaving.map(group => group.step), ...leavingDuplicates])
  const candidateRelations = allRelations.filter(looksInternal)
  // A relation of the catalog that something else points at is not rewritten either: it stays as it is
  const relationTargets = new Set(candidateRelations.map(relation => relation.step))
  const ignore = new Set([...catalogSteps, ...relationTargets])
  const outside = referencedFromOutside(original, new Set([...targets, ...relationTargets]), ignore)
  const internal = candidateRelations.filter(relation => !outside.has(relation.step))
  const internalSteps = new Set(internal.map(relation => relation.step))
  // Relations of the catalog that are not rewritable (a member that is a duplicate or not tied to a node, or referenced by something else) count as outside
  // references for the groups they mention
  const untouchedRelations = allRelations.filter(relation => !internalSteps.has(relation.step) && (catalogSteps.has(relation.relating) || relation.members.some(member => catalogSteps.has(member))))
  const kept = new Set<string>()
  for (const relation of untouchedRelations) for (const step of [relation.relating, ...relation.members]) if (targets.has(step)) kept.add(step)
  const referenced = new Set([...[...outside].filter(step => targets.has(step)), ...kept])

  // ---- The edits to what exists ---------------------------------------------------------------------------------------------------------------------
  const edits: Edit[] = []
  const removal = (found: { start: number; statement: string }): Edit => {
    let end = found.start + found.statement.length
    const atLineStart = found.start === 0 || original[found.start - 1] === '\n'
    if (atLineStart) {
      if (original[end] === '\r' && original[end + 1] === '\n') end += 2
      else if (original[end] === '\n') end += 1
    }
    return { start: found.start, end, text: '' }
  }
  const rewrite = (found: { start: number; statement: string }, replace: Map<number, string>): void => {
    const ranges = splitArgRanges(found.statement)
    // A malformed entity (fewer arguments than the type has) is left as it is
    if (ranges.length <= Math.max(...replace.keys())) return
    let changed = false
    let statement = found.statement
    for (const index of [...replace.keys()].sort((a, b) => b - a)) {
      const [start, end] = ranges[index]
      if (statement.slice(start, end).trim() === replace.get(index)) continue
      statement = statement.slice(0, start) + replace.get(index)! + statement.slice(end)
      changed = true
    }
    if (changed) edits.push({ start: found.start, end: found.start + found.statement.length, text: statement })
  }
  const locate = (type: string, step: string) => findEntity(original, type, step)

  // Any `#n =` counts, wherever it sits (indented, with spaces, several to a line): too high a maximum is harmless, too low would repeat a number
  const maxNumber = [...original.matchAll(/#(\d+)\s*=/g)].reduce((max, match) => Math.max(max, Number(match[1])), 0)
  let next = maxNumber
  const added: string[] = []
  const add = (entity: string): number => {
    next++
    added.push(`#${next}=${entity};`)
    return next
  }

  // Groups: keep (and bring in line), revive, retire, remove or add
  const stepOf = new Map<string, string>()
  for (const [nodeId, group] of canonical) {
    const found = locate('IFCGROUP', group.step)
    if (wantedIds.has(nodeId)) {
      const node = catalogNode(nodeId)!
      stepOf.set(nodeId, group.step)
      if (found) rewrite(found, new Map([[2, quoted(catalogLabel(node))], [3, quoted(nodeIdOf(nodeId)!)], [4, quoted(CATALOG_MARK)]]))
      report.keptGroups++
      if (group.retired) report.revived.push(nodeId)
    } else if (group.retired) {
      // Already retired and still not chosen: left as it is
      stepOf.set(nodeId, group.step)
    } else if (found && referenced.has(group.step)) {
      rewrite(found, new Map([[3, quoted(nodeIdOf(nodeId)!)], [4, quoted(CATALOG_RETIRED_MARK)]]))
      report.retired.push(nodeId)
    } else if (found) {
      edits.push(removal(found))
      report.removedGroups++
    }
  }
  // Duplicates of a node that is no longer chosen go with it unless something points at them; the rest are left as they are
  for (const step of leavingDuplicates) {
    const found = locate('IFCGROUP', step)
    if (!found) continue
    if (referenced.has(step)) {
      // Retired like the canonical group: otherwise a reader would still count the node as chosen
      const nodeId = groups.find(group => group.step === step)!.nodeId!
      rewrite(found, new Map([[3, quoted(nodeIdOf(nodeId)!)], [4, quoted(CATALOG_RETIRED_MARK)]]))
    } else edits.push(removal(found))
  }
  for (const node of wanted) {
    if (stepOf.has(node.id)) continue
    stepOf.set(node.id, String(add(`IFCGROUP('${newGuid()}',$,${quoted(catalogLabel(node))},${quoted(nodeIdOf(node.id)!)},${quoted(CATALOG_MARK)})`)))
    report.addedGroups++
  }

  // Relations: the parent → children relation of each chosen parent, in place when there is one
  const desired = new Map<string, string[]>()
  for (const node of wanted) {
    const parent = parentId(node.id)
    if (parent !== undefined && wantedIds.has(parent)) desired.set(parent, [...(desired.get(parent) ?? []), stepOf.get(node.id)!])
  }
  const byParent = new Map<string, typeof internal>()
  for (const relation of internal) {
    const node = [...canonical].find(([, group]) => group.step === relation.relating)?.[0]
    if (node !== undefined) byParent.set(node, [...(byParent.get(node) ?? []), relation])
  }
  for (const [parent, relations] of byParent) {
    relations.sort((a, b) => stepNumber(a.step) - stepNumber(b.step))
    const members = desired.get(parent)
    for (const [index, relation] of relations.entries()) {
      const found = locate('IFCRELASSIGNSTOGROUP', relation.step)
      if (!found) continue
      if (!members || index > 0) {
        edits.push(removal(found))
        report.removedRelations++
        continue
      }
      rewrite(found, new Map([[4, `(${members.map(step => `#${step}`).join(',')})`]]))
      report.keptRelations++
    }
  }
  for (const [parent, members] of desired) {
    if ((byParent.get(parent) ?? []).length > 0) continue
    add(`IFCRELASSIGNSTOGROUP('${newGuid()}',$,$,$,(${members.map(step => `#${step}`).join(',')}),$,#${stepOf.get(parent)})`)
    report.addedRelations++
  }

  // ---- Apply ----------------------------------------------------------------------------------------------------------------------------------------
  let text = original
  for (const edit of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  report.rewrittenIdentities = countIdentityRewrites(original, text)

  if (added.length > 0) {
    // The DATA section ends with the last ENDSEC; before END-ISO
    const end = text.lastIndexOf('ENDSEC;')
    if (end < 0) throw new Error('Not a STEP file: no ENDSEC')
    text = `${text.slice(0, end)}${added.join('\n')}\n${text.slice(end)}`
  }

  return { bytes: edits.length === 0 && added.length === 0 ? bytes : encodeText(text), report }
}

// How many catalog groups hold a catalogNodeId in their Description now and did not before
function countIdentityRewrites(before: string, after: string): number {
  const held = (text: string) => new Set(entities(text, 'IFCGROUP').filter(({ args }) => /^hlsk\.\d{4}$/.test(str(args[3]))).map(({ id }) => id))
  const old = held(before)
  let count = 0
  for (const id of held(after)) if (!old.has(id)) count++
  return count
}

export function writeCatalog(bytes: Uint8Array, selected: string[], newGuid: () => string = globalGuid): Uint8Array {
  return writeCatalogDetailed(bytes, selected, newGuid).bytes
}
