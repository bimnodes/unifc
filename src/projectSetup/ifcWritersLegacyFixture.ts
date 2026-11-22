// P1-04f-1b · O1 — Herramienta de SOLO PRUEBA: COPIA CONGELADA, sin cambios de comportamiento, de los dos puntos de los escritores IFC que quitan un conjunto de propiedades
// anterior (`removeOld` + `replacePset` de ifcProjectPset.ts y `writeSetupText` + `removeRelation` + `findPset` de ifcSetup.ts) tal como estaban en 8e081e7 (PR #94), antes de O1.
// No se importa desde producción y NO se debe «arreglar»: es la referencia con la que se comparan, byte a byte, los escritores actuales. Solo usa ayudantes que O1 no toca
// (stepText.ts, encodeStepString). Las sustituciones secuenciales `text.replace(...)` son exactamente las originales.

import { AT_START, STATEMENT, findEntity, splitArgs, statementEnd } from './stepText.ts'
import { PSET_NAME, encodeStepString, type SetupValues } from './ifcSetup.ts'

// ---------------------------------------------------------------- ifcProjectPset.ts (8e081e7)
interface LegacyFoundPset {
  id: string
  statement: string
  properties: string[]
}

export interface LegacyPsetProperty {
  name: string
  value: string
  unit?: (add: (entity: string) => number) => number
}

function psetsNamed(text: string, name: string): LegacyFoundPset[] {
  if (!text.includes(`'${name}'`)) return []

  const pattern = new RegExp(String.raw`(?<![^;\s])#(\d+)\s*=\s*IFCPROPERTYSET\s*\([^;]*'${name}'[^;]*;`, 'gi')
  return [...text.matchAll(pattern)].map(found => {
    const list = /\(((?:\s*#\d+\s*,?)+)\s*\)\s*\)\s*;\s*$/.exec(found[0])
    return { id: found[1], statement: found[0], properties: list?.[1].match(/#\d+/g) ?? [] }
  })
}

function removeOld(source: string, psetName: string): string {
  let text = source

  for (const old of psetsNamed(source, psetName)) {
    const drop = (id: string) => {
      text = text.replace(new RegExp(String.raw`(?<![^;\s])#${id}\s*=[^;]*;\s*`), '')
    }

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

export function legacyReplacePset(source: string, psetName: string, properties: LegacyPsetProperty[], newGuid: () => string): string {
  const text = removeOld(source, psetName)
  if (properties.length === 0) return text

  const project = findEntity(text, 'IFCPROJECT')
  const projectId = project?.statement.match(/^#(\d+)/)?.[1]
  if (!project || !projectId || text.lastIndexOf('ENDSEC;') < 0) throw new Error('No IfcProject found in the IFC file')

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

// ---------------------------------------------------------------- ifcSetup.ts (8e081e7)
function propertyIds(psetStatement: string): string[] {
  const list = psetStatement.match(/\(((?:\s*#\d+\s*,?)+)\s*\)\s*\)\s*;\s*$/)
  if (!list) return []

  return list[1].match(/#\d+/g) ?? []
}

function findPset(text: string): { id: string; statement: string } | null {
  const mark = `'${PSET_NAME}'`
  const at = text.lastIndexOf(mark)
  if (at < 0) return null

  const type = text.lastIndexOf('IFCPROPERTYSET(', at)
  if (type >= 0) {
    const head = /#(\d+)\s*=\s*$/.exec(text.slice(Math.max(0, type - 24), type))
    const end = head ? statementEnd(text, type + 15) : -1

    if (head && end > at) {
      return { id: head[1], statement: text.slice(type - head[0].length, end) }
    }
  }

  const pattern = new RegExp(AT_START + String.raw`#(\d+)\s*=\s*IFCPROPERTYSET\s*\(` + STATEMENT, 'gi')

  for (const match of text.matchAll(pattern)) {
    if (match[0].includes(mark)) return { id: match[1], statement: match[0] }
  }

  return null
}

function removeRelation(text: string, psetId: string): string {
  const needle = `,#${psetId});`
  let out = text

  while (out.includes(needle)) {
    const at = out.lastIndexOf(needle)
    const type = out.lastIndexOf('IFCRELDEFINESBYPROPERTIES(', at)
    const head = type < 0 ? null : /#\d+\s*=\s*$/.exec(out.slice(Math.max(0, type - 24), type))

    if (!head || statementEnd(out, type + 26) !== at + needle.length) break

    let end = at + needle.length
    while (end < out.length && /\s/.test(out[end])) end++
    out = out.slice(0, type - head[0].length) + out.slice(end)
  }

  if (!out.includes(needle)) return out

  const relation = new RegExp(AT_START + String.raw`#\d+\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
  const pointsAtOld = new RegExp(`#${psetId}(?![0-9])`)
  return out.replace(relation, rel => (pointsAtOld.test(rel) ? '' : rel))
}

export function legacyWriteSetupText(source: string, values: SetupValues, newGuid: () => string): string {
  let text = source

  const project = findEntity(text, 'IFCPROJECT')
  const projectId = project?.statement.match(/^#(\d+)/)?.[1]
  const projectOwner = project ? splitArgs(project.statement)[1] : undefined

  if (!project || !projectId || !/^(#\d+|\$)$/.test(projectOwner ?? '') || text.lastIndexOf('ENDSEC;') < 0) {
    throw new Error('No IfcProject found in the IFC file')
  }

  const old = findPset(text)

  if (old) {
    const ids = propertyIds(old.statement).map(ref => ref.slice(1))

    if (ids.length > 0) {
      const properties = new RegExp(String.raw`#(?:${ids.join('|')})\s*=\s*IFCPROPERTYSINGLEVALUE\s*\(` + STATEMENT + String.raw`\s*`, 'gi')
      const whole = text
      text = whole.replace(properties, (match, offset: number) =>
        offset === 0 || /[\s;]/.test(whole[offset - 1]) ? '' : match
      )
    }

    text = text.replace(old.statement, '')
    text = removeRelation(text, old.id)
  }

  const entries = Object.entries(values).filter(([, value]) => value.trim() !== '')
  if (entries.length === 0) return text

  let maxId = 0
  for (const match of text.matchAll(/^\s*#(\d+)\s*=/gm)) maxId = Math.max(maxId, Number(match[1]))

  const fallbackOwner = findEntity(text, 'IFCOWNERHISTORY')?.statement.match(/^#(\d+)/)?.[1]
  const owner = projectOwner === '$' && fallbackOwner ? `#${fallbackOwner}` : projectOwner
  const lines: string[] = []
  const props: string[] = []

  for (const [name, value] of entries) {
    const id = ++maxId
    props.push(`#${id}`)
    lines.push(
      `#${id}=IFCPROPERTYSINGLEVALUE('${encodeStepString(name)}',$,IFCTEXT('${encodeStepString(value)}'),$);`
    )
  }

  const psetId = ++maxId
  lines.push(`#${psetId}=IFCPROPERTYSET('${newGuid()}',${owner},'${PSET_NAME}',$,(${props.join(',')}));`)
  lines.push(
    `#${++maxId}=IFCRELDEFINESBYPROPERTIES('${newGuid()}',${owner},$,$,(#${projectId}),#${psetId});`
  )

  const end = text.lastIndexOf('ENDSEC;')
  return `${text.slice(0, end)}${lines.join('\n')}\n${text.slice(end)}`
}

// P1-05b′: the current writers keep the GlobalId of the set and relation they replace; the frozen copy above draws new ones. What the O1 tests pin is the REMOVAL and the
// text layout, so they compare both after this blinds those two GlobalIds. The reuse itself is tested in psetIdentity.test.ts.
// (Through the regular expression's own Symbol.replace, so it is not counted by the tests that spy on String.prototype.replace to detect the fallback chain.)
const GLOBAL_IDS = /(IFC(?:PROPERTYSET|RELDEFINESBYPROPERTIES)\s*\(\s*)'[^']*'/gi
export const blindGuids = (text: string): string => GLOBAL_IDS[Symbol.replace](text, "$1'G'")
