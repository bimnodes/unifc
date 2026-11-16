// Changes the HLSK catalog choice of an IFC: the groups marked "unifc:hlsk" (and the relations that
// tie them together) are taken out and the ones for the new choice are added at the end of DATA.
// Anything else in the file is left as it is.

import { CATALOG_MARK, addCatalogGroups } from '../newProject/catalog/catalogIfc.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'

const GROUP = /#(\d+)=IFCGROUP\([^;]*'unifc:hlsk'\);\r?\n?/g
const RELATION = /#\d+=IFCRELASSIGNSTOGROUP\([^;]*\);\r?\n?/g

export function writeCatalog(bytes: Uint8Array, selected: string[]): Uint8Array {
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
