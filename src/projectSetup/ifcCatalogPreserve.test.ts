import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nodeIdOf } from '../newProject/catalog/catalogIds.ts'
import { CATALOG_TREE, isService, normalizeCatalog, nodesToWrite, type CatalogNode } from '../newProject/catalog/hlsk.ts'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { readCatalogSelection } from './ifcCatalog.ts'
import { CATALOG_RETIRED_MARK, writeCatalog, writeCatalogDetailed } from './ifcCatalogWrite.ts'
import { str } from './ifcNative.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'

// P1-05b — The catalog writer keeps what is there (spec AC-02 and AC-03, ADR-02, D1–D3 of the P0 report).

// A project as the generator writes it today: Description = the path of the node (what every existing file holds)
const make = (catalog: string[]) => encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(1, 1, 'de'), references: [], catalog }))
const text = (bytes: Uint8Array) => decodeBytes(bytes)
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

interface GroupRow {
  step: string
  guid: string
  name: string
  description: string
  mark: string
}
const groupsOf = (bytes: Uint8Array): GroupRow[] =>
  entities(text(bytes), 'IFCGROUP').map(({ id, args }) => ({ step: id, guid: str(args[0]), name: str(args[2]), description: str(args[3]), mark: str(args[4]) }))
const active = (bytes: Uint8Array) => groupsOf(bytes).filter(group => group.mark === 'unifc:hlsk')
const relationsOf = (bytes: Uint8Array) => entities(text(bytes), 'IFCRELASSIGNSTOGROUP').map(({ id, args }) => ({ step: id, guid: str(args[0]), relating: ref(args[6]), members: refs(args[4]) }))
const byNode = (bytes: Uint8Array) => new Map(active(bytes).map(group => [group.description, group.guid]))
const dangling = (bytes: Uint8Array) => {
  const body = text(bytes)
  const defined = new Set([...body.matchAll(/^#(\d+)=/gm)].map(match => match[1]))
  const out: string[] = []
  // A `#12` inside a quoted text is not a reference
  const strings = /'(?:[^']|'')*'/g
  for (const line of body.slice(body.indexOf('DATA;')).split('\n')) for (const match of line.replace(/^#\d+=/, '').replace(strings, "''").matchAll(/#(\d+)/g)) if (!defined.has(match[1])) out.push(match[1])
  return out
}
const maxNumber = (bytes: Uint8Array) => Math.max(...[...text(bytes).matchAll(/^#(\d+)=/gm)].map(match => Number(match[1])))
const append = (bytes: Uint8Array, lines: string[]) => encodeText(text(bytes).replace(/ENDSEC;\s*END-ISO/, `${lines.join('\n')}\nENDSEC;\nEND-ISO`))
const stepOf = (bytes: Uint8Array, pathId: string) => {
  const found = groupsOf(bytes).find(group => group.description === pathId || group.description === nodeIdOf(pathId))
  assert.ok(found, `no hay grupo ${pathId}`)
  return found.step
}

const services: string[] = []
const collect = (node: CatalogNode) => {
  if (isService(node.id)) services.push(node.id)
  node.children.forEach(collect)
}
collect(CATALOG_TREE)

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
const pickSome = (next: () => number, count: number) => [...new Set(Array.from({ length: count }, () => services[Math.floor(next() * services.length)]))]

const S1 = ['410.0.1', '410.1.0', '430.4.3', '490.6.1', '420.0.0']
const S2 = ['410.0.1', '430.4.3', '470.0.0', '420.0.0']

test('P1-05b · AC-02: cambiar la selección conserva el GlobalId de cada nodo que continúa y de las relaciones entre nodos que continúan', () => {
  const first = writeCatalog(make(S1), S1)
  const before = byNode(first)
  const relationsBefore = relationsOf(first)
  const after = writeCatalog(first, S2)
  const afterNodes = byNode(after)

  const staying = nodesToWrite(S1).map(node => node.id).filter(id => nodesToWrite(S2).some(node => node.id === id))
  assert.ok(staying.length >= 6)
  for (const id of staying) assert.equal(afterNodes.get(nodeIdOf(id)!), before.get(nodeIdOf(id)!), `GlobalId de ${id}`)
  // Los que se van, ya no están; los nuevos, sí
  for (const id of nodesToWrite(S1).map(node => node.id).filter(id => !staying.includes(id))) assert.equal(afterNodes.has(nodeIdOf(id)!), false, id)
  assert.deepEqual(readCatalogSelection(after).sort(), normalizeCatalog(S2).sort())
  assert.deepEqual(dangling(after), [])
  // La relación de cada padre que sigue teniendo hijos conserva su GlobalId
  const stepToNode = new Map(active(first).map(group => [group.step, group.description]))
  const guidByParent = new Map(relationsBefore.map(relation => [stepToNode.get(relation.relating), relation.guid]))
  const stepToNodeAfter = new Map(active(after).map(group => [group.step, group.description]))
  for (const relation of relationsOf(after)) {
    const parent = stepToNodeAfter.get(relation.relating)
    if (guidByParent.has(parent)) assert.equal(relation.guid, guidByParent.get(parent), `relación de ${parent}`)
  }
})

test('P1-05b · AC-03: migrar un archivo del generador (rutas) conserva los GlobalId, escribe los catalogNodeId y repetir la migración no cambia ni un byte ni duplica nada', () => {
  const legacy = make(S1)
  const before = new Map(active(legacy).map(group => [group.description, group.guid]))
  const { bytes: first, report } = writeCatalogDetailed(legacy, S1)

  assert.equal(report.rewrittenIdentities, before.size)
  assert.equal(report.addedGroups, 0)
  assert.equal(report.removedGroups, 0)
  assert.deepEqual(report.needsMappingReview, [])
  for (const group of active(first)) {
    assert.match(group.description, /^hlsk\.\d{4}$/)
    assert.equal(group.guid, before.get(group.description === nodeIdOf(group.description) ? group.description : [...before.keys()].find(path => nodeIdOf(path) === group.description)!))
  }
  assert.equal(active(first).length, active(legacy).length, 'sin grupos duplicados')
  assert.equal(relationsOf(first).length, relationsOf(legacy).length, 'sin relaciones duplicadas')
  const second = writeCatalogDetailed(first, S1)
  assert.ok(same(second.bytes, first), 'la segunda pasada no cambia ni un byte')
  assert.equal(second.report.rewrittenIdentities, 0)
  assert.equal(second.report.keptGroups, active(first).length)
})

test('P1-05b · la misma selección sobre un archivo ya al día devuelve EXACTAMENTE los mismos bytes (también con finales de línea CRLF)', () => {
  const lf = writeCatalog(make(S1), S1)
  assert.ok(same(writeCatalog(lf, S1), lf))
  const crlf = encodeText(text(lf).replace(/\n/g, '\r\n'))
  const again = writeCatalog(crlf, S1)
  assert.ok(same(again, crlf), 'CRLF intacto')
  // Y un cambio sobre un archivo CRLF no toca el resto de las líneas
  const changed = text(writeCatalog(crlf, S2))
  assert.equal(/\r\n/.test(changed), true)
  assert.match(changed, /IFCPROJECT\(/)
})

test('P1-05b · en una misma escritura, los números STEP nuevos siguen tras el máximo del archivo recibido: un número que se libera en esa escritura no se reutiliza', () => {
  const first = writeCatalog(make(['410.0.1']), ['410.0.1', '430.4.3'])
  const max = maxNumber(first)
  // Se elimina todo lo que había (incluidos los grupos con los números más altos) y se crea otra cosa
  const out = writeCatalog(first, ['490.6.1'])
  const created = [...text(out).matchAll(/^#(\d+)=IFC(?:GROUP|RELASSIGNSTOGROUP)/gm)].map(match => Number(match[1])).filter(n => n > 0)
  const had = new Set([...active(first).map(group => group.step), ...relationsOf(first).map(relation => relation.step)])
  const newOnes = [...active(out).map(group => group.step), ...relationsOf(out).map(relation => relation.step)].filter(step => !had.has(step)).map(Number)
  assert.ok(created.length > 0 && newOnes.length > 0, 'se creó algo nuevo')
  assert.ok(newOnes.every(n => n > max), 'ningún grupo ni relación nuevos reutiliza un número del archivo recibido')
  const numbers = [...text(out).matchAll(/^#(\d+)=/gm)].map(match => match[1])
  assert.equal(new Set(numbers).size, numbers.length, 'números únicos')
})

test('P1-05b · los GlobalId nuevos salen del generador inyectado y solo se piden para lo que se crea', () => {
  const base = make([])
  let calls = 0
  const guid = () => `G${String(++calls).padStart(21, '0')}`
  const out = writeCatalog(base, ['410.0.1'], guid)
  // 4 grupos (400, 410, 410.0 y la línea) y 3 relaciones
  assert.equal(calls, 7)
  assert.match(text(out), /IFCGROUP\('G0{20}1'/)
  // Nada que crear: no se pide ninguno
  calls = 0
  writeCatalog(out, ['410.0.1'], guid)
  assert.equal(calls, 0)
})

test('P1-05b · retirar y reactivar: el informe distingue lo conservado, lo retirado y lo reactivado, y los números de grupos no cambian', () => {
  const proxy = (bytes: Uint8Array) => append(bytes, [`#9001=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);`, `#9002=IFCRELASSIGNSTOGROUP('0extRelGuid00000000000',$,$,$,(#9001),$,#${stepOf(bytes, '430.4.3')});`])
  const start = proxy(writeCatalog(make([]), ['410.0.1', '430.4.3']))
  const dropped = writeCatalogDetailed(start, ['410.0.1'])
  assert.ok(dropped.report.retired.includes('430.4.3'), 'la línea con la relación ajena es la que se retira')
  assert.ok(dropped.report.retired.length >= 1, 'el nodo con una relación ajena se retira')
  assert.ok(dropped.report.removedGroups >= 1, 'los grupos que nadie referencia se eliminan')
  assert.equal(groupsOf(dropped.bytes).filter(group => group.mark === CATALOG_RETIRED_MARK).length, dropped.report.retired.length)
  // Ya retirado y aún no elegido: no cambia nada
  assert.ok(same(writeCatalog(dropped.bytes, ['410.0.1']), dropped.bytes))
  const revived = writeCatalogDetailed(dropped.bytes, ['410.0.1', '430.4.3'])
  assert.ok(revived.report.revived.length >= 1)
  assert.equal(groupsOf(revived.bytes).filter(group => group.mark === CATALOG_RETIRED_MARK).length, 0)
  assert.deepEqual(readCatalogSelection(revived.bytes).sort(), ['410.0.1', '430.4.3'])
})

test('P1-05b · una relación ajena que mezcla un grupo del catálogo con otros objetos no se toca, y mantiene el grupo aunque ya no se elija', () => {
  const base = writeCatalog(make([]), ['410.0.1', '430.4.3'])
  const parent = stepOf(base, '430.4')
  const leaf = stepOf(base, '430.4.3')
  const mixed = append(base, [`#9001=IFCPROXY('0proxyGuid000000000000',$,'Ajeno',$,$,$,$,.PRODUCT.,$);`, `#9002=IFCRELASSIGNSTOGROUP('0mixedRel0000000000000',$,$,$,(#${leaf},#9001),$,#${parent});`])
  const out = writeCatalog(mixed, ['410.0.1'])
  assert.ok(text(out).includes('0mixedRel0000000000000'), 'la relación mixta sigue')
  assert.deepEqual(dangling(out), [])
  assert.equal(groupsOf(out).find(group => group.step === leaf)?.mark, CATALOG_RETIRED_MARK)
  assert.equal(groupsOf(out).find(group => group.step === parent)?.mark, CATALOG_RETIRED_MARK)
})

test('P1-05b · un `#n` dentro de un texto no es una referencia: el grupo se elimina si solo lo «nombra» una cadena', () => {
  const base = writeCatalog(make([]), ['410.0.1', '430.4.3'])
  const leaf = stepOf(base, '430.4.3')
  const named = append(base, [`#9001=IFCPROXY('0proxyGuid000000000000',$,'ver #${leaf}; y '';#${leaf}',$,$,$,$,.PRODUCT.,$);`])
  const out = writeCatalog(named, ['410.0.1'])
  assert.equal(groupsOf(out).some(group => group.step === leaf), false, 'el grupo se eliminó')
  assert.ok(text(out).includes('#9001='), 'el objeto ajeno sigue')
  assert.deepEqual(dangling(out).filter(n => n === leaf), [], 'el texto no cuenta como referencia, y no queda ninguna real')
})

test('P1-05b · grupos duplicados o sin nodo no se tocan ni se asignan por intuición: se informan', () => {
  const base = writeCatalog(make([]), ['410.0.1'])
  const original = active(base).find(group => group.description === nodeIdOf('410.0.1'))!
  const duplicate = `#9001=IFCGROUP('0dupGuid0000000000000',$,'${original.name}','${original.description}','unifc:hlsk');`
  const stranger = `#9002=IFCGROUP('0strangerGuid00000000',$,'Nombre desconocido','no-es-un-nodo','unifc:hlsk');`
  const messy = append(base, [duplicate, stranger])
  const { bytes, report } = writeCatalogDetailed(messy, ['410.0.1'])
  assert.ok(report.needsMappingReview.some(entry => entry.startsWith('#9001')), 'duplicado informado')
  assert.ok(report.needsMappingReview.some(entry => entry.startsWith('#9002')), 'sin nodo informado')
  assert.ok(text(bytes).includes('#9001=IFCGROUP') && text(bytes).includes('#9002=IFCGROUP'), 'ninguno se toca')
  assert.equal(groupsOf(bytes).find(group => group.step === original.step)?.guid, original.guid)
  // Si el nodo deja de estar elegido, el duplicado que nadie referencia se va con él; el desconocido sigue donde estaba
  const gone = writeCatalog(messy, [])
  assert.equal(text(gone).includes('#9001=IFCGROUP'), false)
  assert.ok(text(gone).includes('#9002=IFCGROUP'))
})

test('P1-05b · los grupos de otras marcas y todo lo demás del archivo no se tocan', () => {
  const base = make(['410.0.1'])
  const other = append(base, ["#9001=IFCGROUP('x',$,'Mine',$,'other');", "#9002=IFCRELASSIGNSTOGROUP('y',$,$,$,(#9001),$,#9001);"])
  const out = text(writeCatalog(other, S1))
  assert.match(out, /#9001=IFCGROUP\('x',\$,'Mine',\$,'other'\);/)
  assert.match(out, /#9002=IFCRELASSIGNSTOGROUP\('y',\$,\$,\$,\(#9001\),\$,#9001\);/)
  // Todo lo que está fuera del catálogo es idéntico línea a línea
  const rest = (body: string) => body.split('\n').filter(line => !/IFCGROUP\([^;]*unifc:hlsk|IFCRELASSIGNSTOGROUP/.test(line) || line.includes('#900')).filter(line => !/^ENDSEC|^END-ISO/.test(line))
  const restBase = rest(text(other))
  const restOut = rest(out)
  for (const line of restBase) assert.ok(restOut.includes(line), line.slice(0, 60))
})

test('P1-05b · un archivo que no es STEP falla como antes y no devuelve nada cuando hay algo que añadir', () => {
  assert.throws(() => writeCatalog(encodeText('no es un IFC'), ['410.0.1']), { message: 'Not a STEP file: no ENDSEC' })
})

test('P1-05b · PROPIEDAD: lector y escritor coinciden en 40 cambios de selección encadenados (lee lo pedido, sin colgantes, idempotente y GlobalId estables mientras el nodo sigue elegido)', () => {
  const next = seeded(20261121)
  let bytes = make([])
  let previous = new Map<string, string>()
  for (let step = 0; step < 40; step++) {
    const selection = pickSome(next, Math.floor(next() * 40))
    bytes = writeCatalog(bytes, selection)
    assert.deepEqual(readCatalogSelection(bytes).sort(), normalizeCatalog(selection).sort(), `paso ${step}`)
    assert.deepEqual(dangling(bytes), [], `paso ${step}`)
    assert.ok(same(writeCatalog(bytes, selection), bytes), `idempotente en el paso ${step}`)
    const guids = active(bytes).map(group => group.guid)
    assert.equal(new Set(guids).size, guids.length, `GlobalId repetidos en el paso ${step}`)
    // Un nodo que estaba en el paso anterior y sigue estándolo conserva su GlobalId
    const current = byNode(bytes)
    for (const [node, guid] of current) if (previous.has(node)) assert.equal(guid, previous.get(node), `el GlobalId de ${node} cambió en el paso ${step}`)
    previous = current
  }
})

test('P1-05b · rendimiento: un archivo con decenas de miles de entidades ajenas se procesa sin problema (humo, sin umbral de tiempo)', () => {
  const filler = Array.from({ length: 40000 }, (_value, index) => `#${20000 + index}=IFCPROXY('g${index}',$,'Relleno ${index} #${index}',$,$,$,$,.PRODUCT.,$);`)
  const big = append(writeCatalog(make([]), S1), filler)
  const out = writeCatalog(big, S2)
  assert.deepEqual(readCatalogSelection(out).sort(), normalizeCatalog(S2).sort())
  assert.deepEqual(dangling(out), [])
})

test('P1-05b · un IFCGROUP incompleto (con menos argumentos) no provoca una excepción y no se toca', () => {
  const base = writeCatalog(make([]), ['410.0.1'])
  const broken = append(base, ["#9001=IFCGROUP('0shortGuid000000000000',$,'Corto');"])
  assert.doesNotThrow(() => writeCatalog(broken, ['410.0.1', '430.4.3']))
  assert.ok(text(writeCatalog(broken, ['410.0.1', '430.4.3'])).includes("#9001=IFCGROUP('0shortGuid000000000000',$,'Corto');"))
})

// ---- Defectos hallados por la revisión independiente de P1-05b (cada uno reproducido antes de corregirlo) ---------------------------------------------------------

test('P1-05b · revisión: la numeración nueva respeta el máximo real aunque las entidades vengan con espacios, sangradas o varias en una línea', () => {
  const base = make(['410.0.1', '430.4.3'])
  const requested = ['410.0.1', '430.4.3', '420.0.0']
  const variants: Record<string, (body: string) => string> = {
    'con espacios (`#5 = IFC… (`)': body => body.replace(/^#(\d+)=(\w+)\(/gm, '#$1 = $2 ('),
    sangradas: body => body.replace(/^#/gm, '  #'),
    'todo en una línea': body => body.replace(/;\r?\n(?=#)/g, ';')
  }
  for (const [name, change] of Object.entries(variants)) {
    const input = encodeText(change(text(base)))
    const before = Math.max(...[...text(input).matchAll(/#(\d+)\s*=/g)].map(match => Number(match[1])))
    const out = text(writeCatalog(input, requested))
    const numbers = [...out.matchAll(/#(\d+)\s*=/g)].map(match => match[1])
    assert.equal(new Set(numbers).size, numbers.length, `${name}: números repetidos`)
    assert.ok(Math.max(...numbers.map(Number)) > before, `${name}: no se crearon números por encima del máximo`)
    // `entities` solo prueba el formato suelto si no encuentra NADA en el compacto: un archivo mixto (espaciado + las líneas nuevas, compactas) deja invisibles las
    // entidades espaciadas. Es una limitación previa del lector, no del writer; por eso en esa variante solo se comprueba la numeración.
    if (!name.startsWith('con espacios')) assert.deepEqual(readCatalogSelection(encodeText(out)).sort(), [...requested].sort(), name)
  }
})

test('P1-05b · revisión: un apóstrofo dentro de un comentario /* */ no hace perder una referencia ajena (el grupo se retira, no se elimina)', () => {
  const base = writeCatalog(make([]), ['410.0.1', '430.4.3'])
  const leaf = stepOf(base, '410.0.1')
  const other = stepOf(base, '430.4.3')
  const withComment = append(base, ["/* it's a comment */", `#9001=IFCRELASSOCIATESDOCUMENT('x',$,$,$,(#${leaf}),#${other});`])
  const out = writeCatalog(withComment, ['430.4.3'])
  assert.equal(groupsOf(out).find(group => group.step === leaf)?.mark, CATALOG_RETIRED_MARK, 'el grupo referenciado se retira')
  assert.deepEqual(dangling(out), [])
  // Un comentario delante de la definición tampoco hace perder la referencia
  const before = append(base, [`/*c*/#9001=IFCRELASSOCIATESDOCUMENT('x',$,$,$,(#${leaf}),#${other});`])
  assert.equal(groupsOf(writeCatalog(before, ['430.4.3'])).find(group => group.step === leaf)?.mark, CATALOG_RETIRED_MARK)
})

test('P1-05b · revisión: un `DATA;` dentro de una cadena de la cabecera no engaña al escáner de referencias', () => {
  const base = writeCatalog(make([]), ['410.0.1', '430.4.3'])
  const leaf = stepOf(base, '410.0.1')
  const other = stepOf(base, '430.4.3')
  const header = text(base).replace(/FILE_DESCRIPTION\(\(/, "FILE_DESCRIPTION(('x DATA; y',")
  assert.ok(header.includes("'x DATA; y'"), 'la cabecera de prueba se modificó')
  const tricky = append(encodeText(header), [`#9001=IFCRELASSOCIATESDOCUMENT('x',$,$,$,(#${leaf}),#${other});`])
  const out = writeCatalog(tricky, ['430.4.3'])
  assert.equal(groupsOf(out).find(group => group.step === leaf)?.mark, CATALOG_RETIRED_MARK)
  assert.deepEqual(dangling(out), [])
})

test('P1-05b · revisión: un duplicado referenciado de un nodo que deja de estar elegido se retira, y la escritura sigue siendo idempotente', () => {
  const base = writeCatalog(make([]), ['410.0.1', '430.4.3'])
  const original = active(base).find(group => group.description === nodeIdOf('410.0.1'))!
  const parent = stepOf(base, '410.0')
  const messy = append(base, [`#9001=IFCGROUP('0dupGuid0000000000000A',$,'dup','${original.description}','unifc:hlsk');`, `#9002=IFCRELASSIGNSTOGROUP('0dupRel00000000000000B',$,$,$,(#9001),$,#${parent});`])
  const first = writeCatalog(messy, ['430.4.3'])
  assert.deepEqual(readCatalogSelection(first), ['430.4.3'], 'el nodo deja de estar elegido aunque tenga un duplicado referenciado')
  assert.equal(groupsOf(first).find(group => group.step === '9001')?.mark, CATALOG_RETIRED_MARK)
  assert.deepEqual(dangling(first), [])
  assert.ok(same(writeCatalog(first, ['430.4.3']), first), 'idempotente: la segunda pasada no cambia nada')
})
