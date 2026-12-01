// The search box of the Vorlage view: which rows to show for a text. Pure.
import { classLabel } from './classNames.ts'
import { subtreeIds, type AnlState } from './model.ts'
import type { Language } from '../hooks/useLanguage'

export interface SearchResult {
  // What matches by name
  matches: ReadonlySet<string>
  // What is shown: the matches, everything inside them and the rows they sit in
  visible: ReadonlySet<string>
  // The rows that must be open for the matches to be seen (the ones they sit in)
  ancestors: ReadonlySet<string>
}

// An IFC type is also found by the name it has in the language («Pumpe») and by its IFC name («IfcPumpType»)
const namesOf = (state: AnlState, id: string, language: Language): string[] => {
  const node = state.nodes[id]
  if (!node) return []
  return node.kind === 'type' && node.ifcClass ? [classLabel(node.ifcClass, language), node.ifcClass] : [node.name]
}

// null: no search (an empty text, or only blanks)
export function searchRows(state: AnlState, query: string, language: Language): SearchResult | null {
  const wanted = query.trim().toLowerCase()
  if (wanted === '') return null
  const matches = new Set(Object.keys(state.nodes).filter(id => namesOf(state, id, language).some(name => name.toLowerCase().includes(wanted))))
  const visible = new Set<string>()
  const ancestors = new Set<string>()
  for (const id of matches) {
    for (const inside of subtreeIds(state, id)) visible.add(inside)
    for (let parent = state.nodes[id]?.parentId; parent; parent = state.nodes[parent]?.parentId ?? null) {
      visible.add(parent)
      ancestors.add(parent)
    }
  }
  return { matches, visible, ancestors }
}
