// What differs between the last saved Vorlage and the one on screen, as plain data (the view words it). Pure: reads two states, touches nothing.
import type { AnlState, NodeKind } from './model.ts'

export type Change =
  | { type: 'added'; kind: NodeKind; name: string }
  | { type: 'removed'; kind: NodeKind; name: string }
  | { type: 'renamed'; kind: NodeKind; from: string; to: string }
  // from / to: the name of the parent it left / went under (null: the top level)
  | { type: 'moved'; kind: NodeKind; name: string; from: string | null; to: string | null }
  | { type: 'numbered'; kind: NodeKind; name: string }
  | { type: 'geometry'; kind: NodeKind; name: string }

// Every node counts, also the ones inside a new or a deleted branch. In the order of the state's sibling list (insertion order; a moved node goes last): roughly the order the work was done, not an exact history. What was removed comes last.
export function diffStates(before: AnlState, after: AnlState): Change[] {
  if (before === after) return []
  const changes: Change[] = []
  const parentName = (state: AnlState, id: string | null) => (id === null ? null : (state.nodes[id]?.name ?? null))
  for (const id of after.order) {
    const now = after.nodes[id]
    if (!now) continue
    const was = before.nodes[id]
    if (!was) {
      changes.push({ type: 'added', kind: now.kind, name: now.name })
      continue
    }
    if (was.name !== now.name) changes.push({ type: 'renamed', kind: now.kind, from: was.name, to: now.name })
    if (was.parentId !== now.parentId) changes.push({ type: 'moved', kind: now.kind, name: now.name, from: parentName(before, was.parentId), to: parentName(after, now.parentId) })
    if ((was.code ?? '') !== (now.code ?? '')) changes.push({ type: 'numbered', kind: now.kind, name: now.name })
    if (now.kind === 'family' && (before.families[was.familyId ?? '']?.geometryId ?? '') !== (after.families[now.familyId ?? '']?.geometryId ?? '')) changes.push({ type: 'geometry', kind: now.kind, name: now.name })
  }
  for (const id of before.order) {
    const was = before.nodes[id]
    if (!was || after.nodes[id]) continue
    changes.push({ type: 'removed', kind: was.kind, name: was.name })
  }
  return changes
}
