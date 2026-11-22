// A property set of the IfcProject that the app owns (units, view settings...), read and written as text like the
// rest of the project data. Each property is an IfcPropertySingleValue whose Unit attribute can point at a real IFC
// unit entity written together with it. Writing replaces every earlier set of the same name, and the unit entities
// that belonged to it, so nothing is left over.

import { guidsOfOldSet, reuseGuids } from './psetIdentity.ts'
import { findEntity, splitArgs } from './stepText.ts'
import { Cuts, Irregular, decodeStepString, encodeStepString } from './ifcSetup.ts'

export interface PsetProperty {
  name: string
  // The typed value as STEP writes it: IFCLABEL('x'), IFCLENGTHMEASURE(2.), IFCBOOLEAN(.T.)...
  value: string
  // Writes the unit entities of the property (`add` writes one statement and returns its number) and returns the unit's
  unit?: (add: (entity: string) => number) => number
}

interface FoundPset {
  id: string
  statement: string
  properties: string[]
}

function psetsNamed(text: string, name: string): FoundPset[] {
  if (!text.includes(`'${name}'`)) return []

  const pattern = new RegExp(String.raw`(?<![^;\s])#(\d+)\s*=\s*IFCPROPERTYSET\s*\([^;]*'${name}'[^;]*;`, 'gi')
  return [...text.matchAll(pattern)].map(found => {
    const list = /\(((?:\s*#\d+\s*,?)+)\s*\)\s*\)\s*;\s*$/.exec(found[0])
    return { id: found[1], statement: found[0], properties: list?.[1].match(/#\d+/g) ?? [] }
  })
}

// Property name -> typed value, of the last set with that name in the file
export function readPsetProperties(text: string, psetName: string): Map<string, string> {
  const result = new Map<string, string>()
  const pset = psetsNamed(text, psetName).pop()
  if (!pset) return result

  for (const ref of pset.properties) {
    const entity = findEntity(text, 'IFCPROPERTYSINGLEVALUE', ref.slice(1), true)
    const match = entity && /^#\d+\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(\s*'((?:[^']|'')*)'\s*,[^,]*,\s*(IFC[A-Z0-9]+\s*\((?:[^()']|'(?:[^']|'')*')*\))/i.exec(entity.statement)
    if (match) result.set(decodeStepString(match[1]), match[2])
  }

  return result
}

export const labelOf = (typed: string | undefined): string | null => {
  const match = typed && /IFCLABEL\s*\(\s*'((?:[^']|'')*)'\s*\)/i.exec(typed)
  return match ? decodeStepString(match[1]) : null
}

export const numberOf = (typed: string | undefined): number | null => {
  const match = typed && /\(\s*([-+]?[0-9.]+(?:[eE][-+]?\d+)?)\s*\)/.exec(typed)
  const value = match ? Number(match[1]) : NaN
  return Number.isFinite(value) ? value : null
}

export const booleanOf = (typed: string | undefined): boolean | null => {
  const match = typed && /IFCBOOLEAN\s*\(\s*\.([TF])\.\s*\)/i.exec(typed)
  return match ? match[1].toUpperCase() === 'T' : null
}

export const label = (value: string) => `IFCLABEL('${encodeStepString(value)}')`
export const real = (type: string, value: number) => `${type}(${Number.isInteger(value) ? `${value}.` : String(value)})`
export const bool = (value: boolean) => `IFCBOOLEAN(${value ? '.T.' : '.F.'})`

// Takes out every set with that name: its properties, the unit entities they reach, the set and its relation (the old chain of replacements, unchanged: one full copy
// of the text per entity; kept as the answer for files the one-pass version below cannot promise to read the same way)
function removeOldStepwise(source: string, psetName: string): string {
  let text = source

  for (const old of psetsNamed(source, psetName)) {
    const drop = (id: string) => {
      text = text.replace(new RegExp(String.raw`(?<![^;\s])#${id}\s*=[^;]*;\s*`), '')
    }

    // The unit entities one property reaches (its unit and what that unit is built from)
    const unitsOf = (id: string, seen: Set<string>) => {
      if (seen.has(id)) return
      seen.add(id)
      const entity = new RegExp(String.raw`(?<![^;\s])#${id}\s*=\s*(IFCSIUNIT|IFCCONVERSIONBASEDUNIT|IFCMEASUREWITHUNIT|IFCDIMENSIONALEXPONENTS)\b[^;]*;`, 'i').exec(text)
      if (!entity) return
      for (const ref of entity[0].slice(entity[0].indexOf('(')).matchAll(/#(\d+)/g)) unitsOf(ref[1], seen)
    }

    const doomed = new Set<string>()
    for (const ref of old.properties) {
      const entity = findEntity(text, 'IFCPROPERTYSINGLEVALUE', ref.slice(1), true)
      const unit = entity ? /,\s*#(\d+)\s*\)\s*;\s*$/.exec(entity.statement)?.[1] : undefined
      if (unit) unitsOf(unit, doomed)
    }

    for (const ref of old.properties) drop(ref.slice(1))
    for (const id of doomed) drop(id)

    text = text.replace(new RegExp(String.raw`(?<![^;\s])#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\([^;]*,#${old.id}\)\s*;\s*`, 'g'), '')
    text = text.replace(old.statement, '')
  }

  return text
}

// O1: the same removal, with the result built once from ranges of the original text (see `Cuts` in ifcSetup.ts). Every search of the old chain runs on the original
// text here; any result that touches a range already cut (shared entities, duplicate sets, odd formatting) throws `Irregular` and the old chain answers instead.
function removeOldCut(source: string, psetName: string): string {
  const cuts = new Cuts(source)

  for (const old of psetsNamed(source, psetName)) {
    const drop = (id: string) => {
      const found = new RegExp(String.raw`(?<![^;\s])#${id}\s*=[^;]*;\s*`).exec(source)
      if (found) cuts.add(found.index, found.index + found[0].length)
    }

    const unitsOf = (id: string, seen: Set<string>) => {
      if (seen.has(id)) return
      seen.add(id)
      const entity = new RegExp(String.raw`(?<![^;\s])#${id}\s*=\s*(IFCSIUNIT|IFCCONVERSIONBASEDUNIT|IFCMEASUREWITHUNIT|IFCDIMENSIONALEXPONENTS)\b[^;]*;`, 'i').exec(source)
      if (!entity) return
      cuts.free(entity.index, entity.index + entity[0].length)
      for (const ref of entity[0].slice(entity[0].indexOf('(')).matchAll(/#(\d+)/g)) unitsOf(ref[1], seen)
    }

    const doomed = new Set<string>()
    for (const ref of old.properties) {
      const entity = findEntity(source, 'IFCPROPERTYSINGLEVALUE', ref.slice(1), true)
      if (entity) cuts.free(entity.start, entity.start + entity.statement.length)
      const unit = entity ? /,\s*#(\d+)\s*\)\s*;\s*$/.exec(entity.statement)?.[1] : undefined
      if (unit) unitsOf(unit, doomed)
    }

    for (const ref of old.properties) drop(ref.slice(1))
    for (const id of doomed) drop(id)

    const relation = new RegExp(String.raw`(?<![^;\s])#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\([^;]*,#${old.id}\)\s*;\s*`, 'g')
    for (const found of source.matchAll(relation)) cuts.add(found.index, found.index + found[0].length)

    const at = source.indexOf(old.statement)
    if (at < 0) throw new Irregular()
    cuts.add(at, at + old.statement.length)
  }

  return cuts.apply()
}

function removeOld(source: string, psetName: string): string {
  try {
    return removeOldCut(source, psetName)
  } catch (error) {
    if (error instanceof Irregular) return removeOldStepwise(source, psetName)
    throw error
  }
}

// Replaces the set of that name by one with these properties (none: the set is only removed)
export function replacePset(source: string, psetName: string, properties: PsetProperty[], fresh: () => string): string {
  const previous = psetsNamed(source, psetName).pop()
  const newGuid = previous ? reuseGuids(guidsOfOldSet(source, previous.statement, previous.id), fresh) : fresh
  const text = removeOld(source, psetName)
  if (properties.length === 0) return text

  const project = findEntity(text, 'IFCPROJECT')
  const projectId = project?.statement.match(/^#(\d+)/)?.[1]
  if (!project || !projectId || text.lastIndexOf('ENDSEC;') < 0) throw new Error('No IfcProject found in the IFC file')

  // IFC2x3 requires an OwnerHistory on every rooted entity: borrow one if the project has none
  const projectOwner = splitArgs(project.statement)[1]
  const fallback = findEntity(text, 'IFCOWNERHISTORY')?.statement.match(/^#(\d+)/)?.[1]
  const owner = projectOwner === '$' && fallback ? `#${fallback}` : projectOwner

  let last = 0
  for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) last = Math.max(last, Number(match[1]))

  const lines: string[] = []
  const add = (entity: string) => {
    last++
    lines.push(`#${last}=${entity};`)
    return last
  }

  const ids = properties.map(property => {
    const unit = property.unit ? `#${property.unit(add)}` : '$'
    return add(`IFCPROPERTYSINGLEVALUE('${encodeStepString(property.name)}',$,${property.value},${unit})`)
  })
  const pset = add(`IFCPROPERTYSET('${newGuid()}',${owner},'${psetName}',$,(${ids.map(id => `#${id}`).join(',')}))`)
  add(`IFCRELDEFINESBYPROPERTIES('${newGuid()}',${owner},$,$,(#${projectId}),#${pset})`)

  const end = text.lastIndexOf('ENDSEC;')
  return `${text.slice(0, end)}${lines.join('\n')}\n${text.slice(end)}`
}
