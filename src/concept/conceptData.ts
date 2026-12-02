// P2.0 prototype: what the Concepto screens offer, read from the Vorlage «HLS» (src/anlagen/vorlageTga.ts; the same content as vorlagen/Vorlage-Anlagenstruktur-HLS.ifc).
// Kategorie > Untergruppe > IFC-Typ > Objekt; an Objekt is picked by its key (category / group / name).
import { VORLAGE_TGA } from '../anlagen/vorlageTga.ts'
import type { AnlState, TemplateNode } from '../anlagen/model.ts'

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

// What a saved concept held, read back from its structure: the Kategorien, Untergruppen and Objekte of the Vorlage that it still contains
export function conceptSelectionOf(state: AnlState): { selected: Set<string>; groupsOn: Set<string>; picked: Set<string> } {
  const nameOf = (id: string | null): string | null => (id ? (state.nodes[id]?.name ?? null) : null)
  const known = new Set(CONCEPT_CATEGORIES.flatMap(category => category.keys))
  const selected = new Set<string>()
  const groupsOn = new Set<string>()
  const picked = new Set<string>()
  for (const node of Object.values(state.nodes)) {
    if (node.kind !== 'family') continue
    // Objekt > IFC-Typ > Untergruppe > Kategorie
    const type = state.nodes[node.parentId ?? '']
    const group = state.nodes[type?.parentId ?? '']
    const category = nameOf(group?.parentId ?? null)
    if (!group || !category) continue
    const key = `${category}/${group.name}/${node.name}`
    if (!known.has(key)) continue
    picked.add(key)
    groupsOn.add(`${category}/${group.name}`)
    selected.add(category)
  }
  return { selected, groupsOn, picked }
}

// The Vorlage reduced to the Objekte picked (keys): Untergruppen, IFC-Typen and Kategorien left empty are dropped
export function pickedVorlage(picked: ReadonlySet<string>): TemplateNode[] {
  const prune = (nodes: TemplateNode[], path: string[]): TemplateNode[] =>
    nodes.flatMap(node => {
      if (node.kind === 'family') return picked.has([...path, node.name].join('/')) ? [node] : []
      // Kategorie and Untergruppe name the key; the IFC-Typ node in between does not
      const next = node.kind === 'type' ? path : [...path, node.name]
      const children = prune(node.children ?? [], next)
      return children.length > 0 ? [{ ...node, children }] : []
    })
  return prune(VORLAGE_TGA, [])
}

export const CONCEPT_CATEGORIES:ConceptCategory[] = VORLAGE_TGA.filter(node => node.kind === 'category').map(category => {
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
