import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nodeIdOf } from '../newProject/catalog/catalogIds.ts'
import { CATALOG_TREE, catalogLabel, isService, normalizeCatalog, type CatalogNode } from '../newProject/catalog/hlsk.ts'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { readCatalog, readCatalogSelection, type CatalogGroup } from './ifcCatalog.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'
import { decodeBytes, encodeStepString, encodeText } from './ifcSetup.ts'

// P1-05a — The catalog is read by the identity its groups carry (the Description: a catalogNodeId or the path of older files), and by name only when they carry none.

const make = (catalog: string[]) => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog }))

// The reading as it was BEFORE P1-05a (by name only), kept here as the oracle of the files that exist today
function readByNameOnly(groups: CatalogGroup[]): string[] {
  const found: string[] = []
  const walk = (read: CatalogGroup, node: CatalogNode) => {
    if (node.children.length === 0) found.push(node.id)
    for (const child of read.children) {
      const match = node.children.find(candidate => catalogLabel(candidate) === child.name)
      if (match) walk(child, match)
    }
  }
  for (const root of groups) if (root.name === catalogLabel(CATALOG_TREE)) walk(root, CATALOG_TREE)
  return found
}

const services: string[] = []
const collect = (node: CatalogNode) => {
  if (isService(node.id)) services.push(node.id)
  node.children.forEach(collect)
}
collect(CATALOG_TREE)

// A small deterministic generator (the choice must be the same on every run)
function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (seed: number, count: number) => {
  const next = seeded(seed)
  return [...new Set(Array.from({ length: count }, () => services[Math.floor(next() * services.length)]))]
}

// Changes one attribute of the group that stands for `pathId` in the file
const STRING = String.raw`'(?:[^']|'')*'`
function editGroup(bytes: Uint8Array, pathId: string, change: { name?: string; description?: string | null }): Uint8Array {
  const text = decodeBytes(bytes)
  const pattern = new RegExp(String.raw`(#\d+=IFCGROUP\('[^']*',\$,)(${STRING})(,)(${STRING}|\$)(,'unifc:hlsk'\);)`, 'g')
  let touched = 0
  const out = text.replace(pattern, (all, head: string, name: string, comma: string, description: string, tail: string) => {
    if (description !== `'${pathId}'`) return all
    touched++
    const newName = change.name === undefined ? name : `'${encodeStepString(change.name)}'`
    const newDescription = change.description === undefined ? description : change.description === null ? '$' : `'${encodeStepString(change.description)}'`
    return `${head}${newName}${comma}${newDescription}${tail}`
  })
  assert.equal(touched, 1, `el grupo de ${pathId} debe aparecer una vez`)
  return encodeText(out)
}

test('P1-05a · EQUIVALENCIA: en archivos escritos hoy, leer por identidad da lo mismo que leer por nombre (selecciones deterministas, varias del tamaño del catálogo)', () => {
  for (const [seed, count] of [[1, 1], [2, 5], [3, 20], [4, 60], [5, 150], [6, 400]] as const) {
    const selection = pick(seed, count)
    const bytes = writeCatalog(make([]), selection)
    const expected = normalizeCatalog(selection).sort()
    assert.deepEqual(readCatalogSelection(bytes).sort(), expected, `semilla ${seed}`)
    assert.deepEqual(readByNameOnly(readCatalog(bytes)).sort(), expected, `oráculo por nombre, semilla ${seed}`)
  }
  // Todo el catálogo y el vacío
  const full = writeCatalog(make([]), services)
  assert.deepEqual(readCatalogSelection(full).sort(), [...services].sort())
  assert.deepEqual(readCatalogSelection(make([])), [])
})

test('P1-05a · los grupos que escribe hoy el generador llevan la ruta antigua, y el lector la resuelve a su nodo', () => {
  const groups = readCatalog(make(['410.0.1', '430.4.3']))
  const walk = (group: CatalogGroup): CatalogGroup[] => [group, ...group.children.flatMap(walk)]
  const all = groups.flatMap(walk)
  assert.ok(all.length >= 6)
  for (const group of all) assert.ok(group.nodeId !== undefined, `el grupo ${group.name} no resuelve su identidad`)
})

test('P1-05a · la identidad manda sobre el texto: un grupo con otra etiqueta se reconoce igualmente por su Description', () => {
  const bytes = make(['410.0.1', '430.4.3'])
  const renamed = editGroup(bytes, '410.0.1', { name: 'Etiqueta cambiada a mano' })
  assert.deepEqual(readCatalogSelection(renamed).sort(), ['410.0.1', '430.4.3'])
  // El oráculo por nombre sí lo habría perdido: es la fragilidad que cierra P1-05a
  assert.deepEqual(readByNameOnly(readCatalog(renamed)).sort(), ['430.4.3'])
})

test('P1-05a · un catalogNodeId en la Description se reconoce igual que la ruta antigua', () => {
  const bytes = make(['410.0.1', '430.4.3'])
  const withIds = editGroup(editGroup(bytes, '410.0.1', { description: nodeIdOf('410.0.1')! }), '430.4.3', { description: nodeIdOf('430.4.3')!, name: 'Otro texto' })
  assert.deepEqual(readCatalogSelection(withIds).sort(), ['410.0.1', '430.4.3'])
})

test('P1-05a · sin identidad utilizable se vuelve al nombre: Description vacía, desconocida o de otra herramienta', () => {
  const bytes = make(['410.0.1', '430.4.3', '490.6.1'])
  const mixed = editGroup(editGroup(editGroup(bytes, '410.0.1', { description: null }), '430.4.3', { description: 'hlsk.9999' }), '490.6.1', { description: 'texto libre' })
  assert.deepEqual(readCatalogSelection(mixed).sort(), ['410.0.1', '430.4.3', '490.6.1'])
})

test('P1-05a · si la identidad y el texto discrepan, gana la identidad (el grupo representa a otro nodo)', () => {
  const bytes = make(['410.0.1'])
  const other = editGroup(bytes, '410.0.1', { description: '420.0.0' })
  // El grupo lleva el texto del nodo 410.0.1 pero la identidad del 420.0.0
  assert.deepEqual(readCatalogSelection(other), ['420.0.0'])
})

test('P1-05a · un grupo que no es del catálogo (otra marca) o un archivo sin catálogo no se interpretan', () => {
  const other = ["#900=IFCGROUP('x',$,'Mine','410.0.1','other');", "#901=IFCRELASSIGNSTOGROUP('y',$,$,$,(#900),$,#900);"].join('\n')
  const base = decodeBytes(make([])).replace('ENDSEC;\nEND-ISO', other + '\nENDSEC;\nEND-ISO')
  assert.deepEqual(readCatalogSelection(encodeText(base)), [])
  assert.deepEqual(readCatalogSelection(encodeText('ISO-10303-21;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n')), [])
})

test('P1-05b · el generador de proyectos sigue escribiendo la ruta antigua en la Description (no cambia la salida de un proyecto nuevo); el writer escribe el catalogNodeId', () => {
  const selection = ['410.0.1', '430.4.3', '490.6.1']
  const generated = decodeBytes(make(selection))
  assert.match(generated, /IFCGROUP\('[^']*',\$,'[^']*','410\.0\.1','unifc:hlsk'\)/)
  assert.doesNotMatch(generated, /hlsk\.\d{4}/)
  const written = decodeBytes(writeCatalog(make([]), selection))
  assert.match(written, new RegExp(String.raw`IFCGROUP\('[^']*',\$,'[^']*','${nodeIdOf('410.0.1')}','unifc:hlsk'\)`))
  assert.doesNotMatch(written, /'410\.0\.1'/)
})

test('P1-05a · EQUIVALENCIA con archivos del generador: leer por identidad da lo mismo que leer por nombre', () => {
  for (const [seed, count] of [[7, 3], [8, 40], [9, 300]] as const) {
    const selection = pick(seed, count)
    const bytes = make(selection)
    assert.deepEqual(readCatalogSelection(bytes).sort(), normalizeCatalog(selection).sort(), `semilla ${seed}`)
    assert.deepEqual(readByNameOnly(readCatalog(bytes)).sort(), normalizeCatalog(selection).sort(), `oráculo por nombre, semilla ${seed}`)
  }
})
