// Adds and removes levels (IfcBuildingStorey) in the text of an IFC. Removing a level takes with it everything that
// belongs to it: the rooms it aggregates, the elements it contains (and what is nested in or voided from them), and the
// relationships that only existed for them (properties, materials, plans attached to the level...). A relationship that
// also reaches other objects stays, minus the removed ones.

import { newGuid } from '../ifcGuid.ts'
import { decodeBytes, encodeStepString, encodeText } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'
import { splitArgs, statementEnd } from './stepText.ts'

const real = (value: number): string => {
  const rounded = String(Number((Number.isFinite(value) ? value : 0).toFixed(4)))
  return rounded.includes('.') ? rounded : `${rounded}.`
}

// Every statement of one entity family as it sits in the text: id, where it starts and ends, its arguments
interface Statement {
  id: string
  type: string
  start: number
  end: number
  args: string[]
}

function statementsOf(text: string, pattern: RegExp, accept?: (id: string, type: string) => boolean): Statement[] {
  const found: Statement[] = []
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const open = match.index + match[0].length - 1
    const end = statementEnd(text, open)
    if (end < 0) break
    // Only what is wanted is cut into arguments: a big file has millions of entities
    if (accept && !accept(match[1], match[2].toUpperCase())) {
      pattern.lastIndex = end
      continue
    }
    found.push({ id: match[1], type: match[2].toUpperCase(), start: match.index, end, args: splitArgs(text.slice(open, end)) })
    pattern.lastIndex = end
  }
  return found
}

const RELATIONSHIPS = /(?<![^;\s])#(\d+)\s*=\s*(IFCREL[A-Z0-9]*)\s*\(/gi

// Removes the level and all that belongs to it. Unknown ids leave the text as it is.
export function removeStoreyText(text: string, storeyId: string): string {
  if (!entities(text, 'IFCBUILDINGSTOREY').some(storey => storey.id === storeyId)) return text

  const rels = statementsOf(text, new RegExp(RELATIONSHIPS))
  const dead = new Set<string>([storeyId])

  // Whatever hangs from something removed goes too, until nothing new falls
  for (let grew = true; grew; ) {
    grew = false
    const take = (ids: string[]) => {
      for (const id of ids) if (!dead.has(id)) (dead.add(id), (grew = true))
    }
    for (const rel of rels) {
      if (rel.type === 'IFCRELAGGREGATES' || rel.type === 'IFCRELNESTS') {
        if (dead.has(ref(rel.args[4]))) take(refs(rel.args[5]))
      } else if (rel.type === 'IFCRELVOIDSELEMENT') {
        if (dead.has(ref(rel.args[4]))) take([ref(rel.args[5])].filter(Boolean))
      } else if (rel.type === 'IFCRELCONTAINEDINSPATIALSTRUCTURE') {
        if (dead.has(ref(rel.args[5]))) take(refs(rel.args[4]))
      }
    }
  }

  const cuts: Array<{ start: number; end: number; text: string }> = []
  const gone = new Set<string>()
  const orphanDocuments: string[] = []

  for (const rel of rels) {
    if (dead.has(rel.id)) continue
    let touched = false
    let drop = false
    const args = [...rel.args]

    // From the fifth argument on, a relationship holds references (single or in a list): the first four are guid, history, name, description
    for (let index = 4; index < args.length; index++) {
      const arg = args[index]
      if (arg.startsWith('#')) {
        if (dead.has(ref(arg))) drop = true
      } else if (arg.startsWith('(')) {
        const members = splitArgs(arg)
        const kept = members.filter(member => !dead.has(ref(member)))
        if (kept.length !== members.length) {
          touched = true
          if (kept.length === 0) drop = true
          args[index] = `(${kept.join(',')})`
        }
      }
    }

    if (drop) {
      gone.add(rel.id)
      cuts.push({ start: rel.start, end: rel.end, text: '' })
      // A document attached only to the removed level goes with it
      if (rel.type === 'IFCRELASSOCIATESDOCUMENT') orphanDocuments.push(ref(rel.args[5]))
    } else if (touched) {
      cuts.push({ start: rel.start, end: rel.end, text: `#${rel.id}=${rel.type}(${args.join(',')});` })
    }
  }

  // Documents only the removed level pointed at: still used by another relationship, they stay
  for (const document of orphanDocuments) {
    if (!document) continue
    const stillUsed = rels.some(rel => !gone.has(rel.id) && rel.type === 'IFCRELASSOCIATESDOCUMENT' && ref(rel.args[5]) === document)
    if (!stillUsed) dead.add(document)
  }

  const entityStatements = statementsOf(text, /(?<![^;\s])#(\d+)\s*=\s*([A-Z][A-Z0-9]*)\s*\(/gi, id => dead.has(id))
  for (const statement of entityStatements) cuts.push({ start: statement.start, end: statement.end, text: '' })

  let out = ''
  let position = 0
  for (const cut of cuts.sort((a, b) => a.start - b.start)) {
    if (cut.start < position) continue
    out += text.slice(position, cut.start) + cut.text
    position = cut.end
  }
  return out + text.slice(position)
}

export function removeStorey(bytes: Uint8Array, storeyId: string): Uint8Array {
  const text = decodeBytes(bytes)
  const next = removeStoreyText(text, storeyId)
  return next === text ? bytes : encodeText(next)
}

// A new level in the building: name and elevation (in the file's own length unit). It goes under the building that
// holds the other levels, placed like them. null when the file has no building to put it in.
export function addStoreyText(text: string, name: string, elevation: number, guid: () => string = newGuid): string | null {
  const storeys = entities(text, 'IFCBUILDINGSTOREY')
  const buildings = entities(text, 'IFCBUILDING')
  const rels = entities(text, 'IFCRELAGGREGATES')
  const building = storeys.length > 0
    ? rels.find(rel => refs(rel.args[5]).includes(storeys[0].id))?.args[4].slice(1) ?? buildings[0]?.id
    : buildings[0]?.id
  if (!building) return null

  const parentPlacement = (storeys[0] ? ref(storeys[0].args[5]) : '')
    ? ref(entities(text, 'IFCLOCALPLACEMENT').find(placement => placement.id === ref(storeys[0].args[5]))?.args[0])
    : ref(buildings.find(candidate => candidate.id === building)?.args[5])
  const owner = storeys[0]?.args[1] ?? buildings.find(candidate => candidate.id === building)?.args[1] ?? '$'

  // The highest id in the file (a loop: spreading millions of numbers into Math.max overflows the stack)
  let highest = 0
  for (const match of text.matchAll(/(?<![^;\s])#(\d+)\s*=/g)) highest = Math.max(highest, Number(match[1]))
  let next = highest + 1
  const lines: string[] = []
  const add = (body: string) => {
    lines.push(`#${next}=${body};`)
    return next++
  }

  const point = add(`IFCCARTESIANPOINT((0.,0.,${real(elevation)}))`)
  const axis = add(`IFCAXIS2PLACEMENT3D(#${point},$,$)`)
  const placement = add(`IFCLOCALPLACEMENT(${parentPlacement ? `#${parentPlacement}` : '$'},#${axis})`)
  const storey = add(`IFCBUILDINGSTOREY('${guid()}',${owner},'${encodeStepString(name)}',$,$,#${placement},$,$,.ELEMENT.,${real(elevation)})`)

  // Joins the aggregation of the other levels; without one, a new aggregation
  const aggregation = rels.find(rel => ref(rel.args[4]) === building && refs(rel.args[5]).some(id => storeys.some(s => s.id === id)))
  let out = text
  if (aggregation) {
    const needle = `#${aggregation.id}=IFCRELAGGREGATES(`
    const at = out.indexOf(needle)
    const end = at < 0 ? -1 : statementEnd(out, at + needle.length)
    if (end < 0) return null
    const args = [...aggregation.args]
    args[5] = `(${[...splitArgs(args[5]), `#${storey}`].join(',')})`
    out = out.slice(0, at) + `${needle}${args.join(',')});` + out.slice(end)
  } else {
    add(`IFCRELAGGREGATES('${guid()}',${owner},$,$,#${building},(#${storey}))`)
  }

  const endsec = out.lastIndexOf('ENDSEC;')
  if (endsec < 0) return null
  return out.slice(0, endsec) + lines.join('\n') + '\n' + out.slice(endsec)
}

export function addStorey(bytes: Uint8Array, name: string, elevation: number, guid: () => string = newGuid): Uint8Array {
  const text = decodeBytes(bytes)
  const next = addStoreyText(text, name, elevation, guid)
  return next === null ? bytes : encodeText(next)
}

// A level or a room under another name. Only the Name changes (the LongName, the ids and everything that refers to it stay). Unknown ids, other types or an empty name leave the text as it is.
export function renameSpatialText(text: string, id: string, name: string): string {
  const next = name.trim()
  if (next === '') return text
  for (const type of ['IFCBUILDINGSTOREY', 'IFCSPACE']) {
    const needle = `#${id}=${type}(`
    const at = text.indexOf(needle)
    if (at < 0 || (at > 0 && /\d/.test(text[at - 1]))) continue
    const end = statementEnd(text, at + needle.length - 1)
    if (end < 0) return text
    const args = splitArgs(text.slice(at + needle.length - 1, end))
    if (args.length < 3) return text
    args[2] = `'${encodeStepString(next)}'`
    return text.slice(0, at) + `${needle}${args.join(',')});` + text.slice(end)
  }
  return text
}

export function renameSpatial(bytes: Uint8Array, id: string, name: string): Uint8Array {
  const text = decodeBytes(bytes)
  const next = renameSpatialText(text, id, name)
  return next === text ? bytes : encodeText(next)
}
