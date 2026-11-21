// P1-05b — COPIA CONGELADA del writer del catálogo ANTERIOR a P1-05b (el que borraba y recreaba todos los grupos con GlobalId nuevos: defectos D1–D3 del informe P0).
// Solo la usan las pruebas: es la referencia de la cadena original de `saveIfc()` (F01) y el control «con este writer el defecto se reproduce». NO es código de producto
// y no se importa desde `src/` fuera de los ficheros de prueba.

// Changes the HLSK catalog choice of an IFC: the groups marked "unifc:hlsk" (and the relations that
// tie them together) are taken out and the ones for the new choice are added at the end of DATA.
// Anything else in the file is left as it is.

import { CATALOG_MARK, addCatalogGroups } from '../newProject/catalog/catalogIfc.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'

const GROUP = /#(\d+)=IFCGROUP\([^;]*'unifc:hlsk'\);\r?\n?/g
const RELATION = /#\d+=IFCRELASSIGNSTOGROUP\([^;]*\);\r?\n?/g

export function legacyWriteCatalog(bytes: Uint8Array, selected: string[]): Uint8Array {
  let text = decodeBytes(bytes)

  const removed = new Set<string>()
  if (text.includes(CATALOG_MARK)) {
    text = text.replace(GROUP, (_all, id: string) => (removed.add(id), ''))
    // A relation between catalog groups goes with them
    text = text.replace(RELATION, statement => ([...statement.matchAll(/#(\d+)/g)].slice(1).some(match => removed.has(match[1])) ? '' : statement))
  }

  // New entities continue the numbering after the highest one in the file
  let last = 0
  for (const match of text.matchAll(/^#(\d+)=/gm)) last = Math.max(last, Number(match[1]))

  const added: string[] = []
  addCatalogGroups(entity => {
    last++
    added.push(`#${last}=${entity};`)
    return last
  }, selected)

  if (added.length > 0) {
    // The DATA section ends with the last ENDSEC; before END-ISO
    const end = text.lastIndexOf('ENDSEC;')
    if (end < 0) throw new Error('Not a STEP file: no ENDSEC')
    text = `${text.slice(0, end)}${added.join('\n')}\n${text.slice(end)}`
  }

  return encodeText(text)
}
