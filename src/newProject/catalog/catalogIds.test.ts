import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { CATALOG_NODE_IDS, CATALOG_V1_FINGERPRINT, CATALOG_VERSION, legacyPathOf, nodeIdOf, resolveCatalogRef } from './catalogIds.ts'
import { CATALOG_TREE, catalogLabel, catalogNode, type CatalogNode } from './hlsk.ts'

const all: CatalogNode[] = []
const walk = (node: CatalogNode) => {
  all.push(node)
  node.children.forEach(walk)
}
walk(CATALOG_TREE)

test('P1-05a · la tabla da un catalogNodeId a cada nodo del catálogo, sin repetir y con forma estable', () => {
  assert.equal(CATALOG_VERSION, 'hlsk-1')
  assert.equal(all.length, 245)
  assert.equal(CATALOG_NODE_IDS.length, all.length)
  const paths = CATALOG_NODE_IDS.map(([path]) => path)
  const ids = CATALOG_NODE_IDS.map(([, id]) => id)
  assert.equal(new Set(paths).size, paths.length, 'una ruta aparece dos veces')
  assert.equal(new Set(ids).size, ids.length, 'un catalogNodeId aparece dos veces')
  for (const id of ids) assert.match(id, /^hlsk\.\d{4}$/)
  // Cada nodo del árbol tiene su id, y la tabla no nombra rutas que no existan
  for (const node of all) assert.ok(nodeIdOf(node.id), `sin catalogNodeId: ${node.id}`)
  for (const path of paths) assert.ok(catalogNode(path), `la tabla nombra una ruta inexistente: ${path}`)
})

test('P1-05a · la correspondencia ruta ↔ catalogNodeId es una biyección y respeta el orden del catálogo (padre antes que hijos)', () => {
  for (const [path, id] of CATALOG_NODE_IDS) {
    assert.equal(nodeIdOf(path), id)
    assert.equal(legacyPathOf(id), path)
  }
  assert.deepEqual(
    CATALOG_NODE_IDS.map(([path]) => path),
    all.map(node => node.id)
  )
  // 1..245 sin huecos
  assert.deepEqual(
    CATALOG_NODE_IDS.map(([, id]) => Number(id.slice(5))),
    all.map((_node, index) => index + 1)
  )
})

test('P1-05a · GUARDA: la forma del catálogo v1 está congelada; si cambia, hay que ampliar la tabla y subir la versión (nunca reasignar ids)', () => {
  const fingerprint = createHash('sha256')
    .update(all.map(node => `${node.id}\t${catalogLabel(node)}`).join('\n'))
    .digest('hex')
  assert.equal(
    fingerprint,
    CATALOG_V1_FINGERPRINT,
    'El catálogo ha cambiado respecto a la versión hlsk-1. NO reasignes los ids existentes: sube CATALOG_VERSION, conserva cada entrada de CATALOG_NODE_IDS, da ids nuevos a los nodos nuevos y actualiza la huella (ver la cabecera de catalogIds.ts).'
  )
})

test('P1-05a · los códigos DIN repetidos no son identidad: nodos con el mismo código tienen ids distintos', () => {
  const byCode = new Map<string, string[]>()
  for (const node of all) if (node.code) byCode.set(node.code, [...(byCode.get(node.code) ?? []), nodeIdOf(node.id)!])
  const repeated = [...byCode].filter(([, ids]) => ids.length > 1)
  assert.ok(repeated.length >= 7, 'el catálogo tiene códigos repetidos (411, 412, 422, 431, 434, 473, 494)')
  for (const [code, ids] of repeated) assert.equal(new Set(ids).size, ids.length, `código ${code}`)
})

test('P1-05a · resolveCatalogRef acepta un catalogNodeId o la ruta de archivos antiguos y rechaza lo desconocido', () => {
  assert.equal(resolveCatalogRef('410.0.3'), '410.0.3')
  assert.equal(resolveCatalogRef(nodeIdOf('410.0.3')!), '410.0.3')
  assert.equal(resolveCatalogRef('400'), '400')
  for (const unknown of ['', '999', '410.9.9', 'hlsk.0000', 'hlsk.0246', 'hlsk.1', 'HLSK.0001', ' 410.0.3', '410.0.3 ', 'unifc:hlsk', 'Mine']) {
    assert.equal(resolveCatalogRef(unknown), undefined, JSON.stringify(unknown))
  }
})
