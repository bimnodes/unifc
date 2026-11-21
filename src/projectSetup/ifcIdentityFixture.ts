// Herramientas de SOLO LECTURA para los tests de identidad IFC (P1-01): un proyecto ficticio generado con el
// generador real, un PRNG con semilla para que los GlobalId sean reproducibles y un inventario de identidades.
// No se usa en producción: solo lo importa ifcIdentity.test.ts.

import { resolveCatalogRef } from '../newProject/catalog/catalogIds.ts'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { EMPTY_CONTACT } from '../newProject/journeyState.ts'
import { build } from '../newProject/levels.ts'
import { str } from './ifcNative.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'

// Líneas de servicio válidas del catálogo, repartidas en varios grupos y subgrupos
export const CATALOG_SELECTION = ['410.0.1', '410.0.2', '410.1.0', '420.0.0', '430.4.3', '490.6.1', '490.6.0']

// Ejecuta `run` con crypto.getRandomValues sustituido por un PRNG con semilla (mulberry32) para que newGuid() sea
// reproducible. Restaura el descriptor original de globalThis.crypto al terminar, incluso si `run` lanza.
export function withSeededRandom<T>(seed: number, run: () => T): T {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: (array: Uint8Array) => (array.forEach((_value, i) => (array[i] = Math.floor(next() * 256))), array)
    }
  })
  try {
    return run()
  } finally {
    if (original) Object.defineProperty(globalThis, 'crypto', original)
    else delete (globalThis as { crypto?: unknown }).crypto
  }
}

// Proyecto ficticio: 1 sótano + 2 plantas, 2 planos con escala/página/offset, un adjunto, un modelo vinculado,
// 2 actores y el catálogo elegido. Se genera con generateProjectIfc, o sea, con el formato real de UniFC.
export function legacyProject(catalog: string[] = CATALOG_SELECTION): Uint8Array {
  return withSeededRandom(20261118, () =>
    encodeText(
      generateProjectIfc({
        name: 'Proyecto Sintético P0',
        language: 'de',
        levels: build(1, 2, 'de'),
        references: [
          {
            name: 'EG_Grundriss.pdf',
            kind: 'attachment',
            levelName: 'Erdgeschoss',
            plan: { page: 2, scale: 0.0125, offset: { x: 2.5, y: -1.25 } }
          },
          {
            name: 'OG1_Grundriss.dxf',
            kind: 'attachment',
            levelName: '1. Obergeschoss',
            plan: { page: null, scale: 0.002, offset: { x: 0, y: 4 } }
          },
          {
            name: "Gutachten d'Arc.docx",
            kind: 'attachment',
            levelName: 'Erdgeschoss'
          },
          { name: 'Modelo_Arquitectura.ifc', kind: 'linked-model' }
        ],
        team: [
          {
            ...EMPTY_CONTACT,
            role: 'client',
            roleLabel: 'Bauherr',
            name: 'Muster GmbH',
            city: 'Heidelberg',
            email: 'info@example.invalid'
          },
          {
            ...EMPTY_CONTACT,
            role: 'architect',
            roleLabel: 'Architekt',
            name: 'Büro Beispiel',
            phone: '+49 000 000'
          }
        ],
        catalog
      })
    )
  )
}

const ROOTED = ['IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCGROUP', 'IFCACTOR'] as const

export interface Inventory {
  // GlobalId de cada objeto con identidad, por clave estable (clase + nombre; para grupos del catálogo, su id de catálogo)
  guids: Map<string, string>
  // GlobalId de cada relación, por firma (clase + extremos resueltos a claves, no a números STEP)
  relations: Map<string, string>
  // Referencias #n que apuntan a una entidad que no existe
  dangling: string[]
  statements: number
}

export function inventory(bytes: Uint8Array): Inventory {
  const text = decodeBytes(bytes)
  const defined = new Set([...text.matchAll(/^#(\d+)=/gm)].map(match => match[1]))
  const keyOf = new Map<string, string>()
  const guids = new Map<string, string>()

  for (const type of ROOTED) {
    for (const { id, args } of entities(text, type)) {
      // P1-05b: un grupo del catálogo se identifica por su nodo, tanto si la Description guarda la ruta antigua como el catalogNodeId
      const name = type === 'IFCGROUP' ? `${str(args[4])}|${resolveCatalogRef(str(args[3])) ?? (str(args[3]) || str(args[2]))}` : str(args[2])
      let key = `${type}:${name}`
      for (let n = 2; guids.has(key); n++) key = `${type}:${name}#${n}`
      keyOf.set(id, key)
      guids.set(key, str(args[0]))
    }
  }
  for (const { id, args } of entities(text, 'IFCDOCUMENTREFERENCE')) keyOf.set(id, `IFCDOCUMENTREFERENCE:${str(args[2]) || str(args[0])}`)

  const name = (id: string) => keyOf.get(id) ?? `#${id}`
  const set = (ids: string[]) => ids.map(name).sort().join(',')
  const relations = new Map<string, string>()
  for (const { args } of entities(text, 'IFCRELAGGREGATES')) relations.set(`AGG ${name(ref(args[4]))} -> ${set(refs(args[5]))}`, str(args[0]))
  for (const { args } of entities(text, 'IFCRELASSIGNSTOGROUP')) relations.set(`GRP ${name(ref(args[6]))} <- ${set(refs(args[4]))}`, str(args[0]))
  for (const { args } of entities(text, 'IFCRELASSOCIATESDOCUMENT')) relations.set(`DOC ${set(refs(args[4]))} -> ${name(ref(args[5]))}`, str(args[0]))
  for (const { args } of entities(text, 'IFCRELASSIGNSTOACTOR')) relations.set(`ACT ${set(refs(args[4]))} -> ${name(ref(args[6]))}`, str(args[0]))

  const dangling = new Set<string>()
  for (const line of text.slice(text.indexOf('DATA;')).split('\n')) {
    for (const match of line.replace(/^#\d+=/, '').matchAll(/#(\d+)/g)) {
      if (!defined.has(match[1])) dangling.add(`#${match[1]} en ${line.slice(0, 48)}`)
    }
  }

  return {
    guids,
    relations,
    dangling: [...dangling],
    statements: defined.size
  }
}

export interface Comparison {
  keptGuids: string[]
  changedGuids: string[]
  lostObjects: string[]
  keptRelations: string[]
  changedRelations: string[]
  lostRelations: string[]
}

export function compare(before: Inventory, after: Inventory): Comparison {
  const out: Comparison = {
    keptGuids: [],
    changedGuids: [],
    lostObjects: [],
    keptRelations: [],
    changedRelations: [],
    lostRelations: []
  }
  for (const [key, guid] of before.guids) {
    const now = after.guids.get(key)
    if (now === undefined) out.lostObjects.push(key)
    else if (now === guid) out.keptGuids.push(key)
    else out.changedGuids.push(key)
  }
  for (const [key, guid] of before.relations) {
    const now = after.relations.get(key)
    if (now === undefined) out.lostRelations.push(key)
    else if (now === guid) out.keptRelations.push(key)
    else out.changedRelations.push(key)
  }
  return out
}

// Añade entidades justo antes del ENDSEC final, con números por encima del máximo del archivo
export function append(bytes: Uint8Array, lines: (firstId: number) => string[]): Uint8Array {
  const text = decodeBytes(bytes)
  const max = Math.max(...[...text.matchAll(/^#(\d+)=/gm)].map(match => Number(match[1])))
  return encodeText(text.replace(/ENDSEC;\s*END-ISO/, `${lines(max + 1).join('\n')}\nENDSEC;\nEND-ISO`))
}

// Número STEP del grupo de catálogo de un id (410, 430, ...)
export function groupStep(bytes: Uint8Array, nodeId: string): string {
  const found = entities(decodeBytes(bytes), 'IFCGROUP').find(group => resolveCatalogRef(str(group.args[3])) === nodeId)
  if (!found) throw new Error(`No hay grupo ${nodeId}`)
  return found.id
}

// El mismo proyecto como lo escribía UniFC antes de P1-02: cabecera con `authorization` = $ y referencias sin Identification
export function preP102(bytes: Uint8Array): Uint8Array {
  const text = decodeBytes(bytes)
    .replace(/(FILE_NAME\([^;]*,)''\);/, '$1$);')
    .replace(/(IFCDOCUMENTREFERENCE\('(?:[^']|'')*',)'[^']*'/g, '$1$')
  return encodeText(text)
}
