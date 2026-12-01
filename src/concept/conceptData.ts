// P2.0 prototype: what the Concepto screens offer, read from the Vorlage «HLS» (src/anlagen/vorlageTga.ts; the same content as vorlagen/Vorlage-Anlagenstruktur-HLS.ifc).
// Kategorie > Untergruppe > IFC-Typ > Objekt; an Objekt is picked by its key (category / group / name).
import { VORLAGE_TGA } from '../anlagen/vorlageTga.ts'

export interface ConceptObject {
  key: string
  name: string
}
export interface ConceptType {
  ifcClass: string
  objects: ConceptObject[]
}
export interface ConceptGroup {
  // category / group: what marks the Untergruppe as taken
  key: string
  name: string
  types: ConceptType[]
  keys: string[]
}
export interface ConceptCategory {
  name: string
  groups: ConceptGroup[]
  keys: string[]
}

export const CONCEPT_CATEGORIES: ConceptCategory[] = VORLAGE_TGA.filter(node => node.kind === 'category').map(category => {
  const groups: ConceptGroup[] = (category.children ?? [])
    .filter(node => node.kind === 'group')
    .map(group => {
      const types: ConceptType[] = (group.children ?? []).map(type => ({
        ifcClass: type.ifcClass ?? type.name,
        objects: (type.children ?? []).map(object => ({ key: `${category.name}/${group.name}/${object.name}`, name: object.name })),
      }))
      return { key: `${category.name}/${group.name}`, name: group.name, types, keys: types.flatMap(type => type.objects.map(object => object.key)) }
    })
  return { name: category.name, groups, keys: groups.flatMap(group => group.keys) }
})
