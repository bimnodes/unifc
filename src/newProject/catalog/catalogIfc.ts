// The HLSK catalog as IFC entities: one IfcGroup per ticked node (and per ancestor that holds one),
// each assigned to its parent group with IfcRelAssignsToGroup. Used when a project is generated and
// when the Structure section changes the choice of an open file.

import { newGuid } from '../../ifcGuid.ts'
import { encodeStepString } from '../../projectSetup/ifcSetup.ts'
import { catalogLabel, nodesToWrite, parentId } from './hlsk.ts'

// Set in the ObjectType of the IfcGroup entities of the catalog, so they can be told from other groups
export const CATALOG_MARK = 'unifc:hlsk'

const text = (value: string) => `'${encodeStepString(value)}'`

// `add` writes one entity and returns its number
export function addCatalogGroups(add: (entity: string) => number, selected: string[]): void {
  const groups = new Map<string, number>()
  for (const node of nodesToWrite(selected)) {
    groups.set(node.id, add(`IFCGROUP('${newGuid()}',$,${text(catalogLabel(node))},${text(node.id)},${text(CATALOG_MARK)})`))
  }

  const children = new Map<number, number[]>()
  for (const [id, group] of groups) {
    const parent = parentId(id)
    const holder = parent === undefined ? undefined : groups.get(parent)
    if (holder !== undefined) children.set(holder, [...(children.get(holder) ?? []), group])
  }

  for (const [holder, members] of children) {
    add(`IFCRELASSIGNSTOGROUP('${newGuid()}',$,$,$,(${members.map(n => `#${n}`).join(',')}),$,#${holder})`)
  }
}
