// Folding a tree one level at a time (the Konzept page): each press of «expand» opens the next level of what is shown,
// each press of «collapse» closes the deepest level that is open. `closed` holds the folded rows; `foldable` the rows that can be folded.
import type { AnlState } from './model.ts'

// `parentOf` says where a row hangs (null: at the top)
export type ParentOf = (id: string) => string | null

const depthOf = (parentOf: ParentOf, id: string): number => {
  let depth = 0
  for (let at = parentOf(id); at; at = parentOf(at)) depth++
  return depth
}

// A row is reached when none of the rows above it is folded
const reached = (parentOf: ParentOf, closed: ReadonlySet<string>, id: string): boolean => {
  for (let at = parentOf(id); at; at = parentOf(at)) if (closed.has(at)) return false
  return true
}

function step(parentOf: ParentOf, foldable: string[], closed: ReadonlySet<string>, wantClosed: boolean): Set<string> | null {
  const rows = foldable.filter(id => closed.has(id) === wantClosed && reached(parentOf, closed, id))
  if (rows.length === 0) return null
  const depths = rows.map(id => depthOf(parentOf, id))
  const level = wantClosed ? Math.min(...depths) : Math.max(...depths)
  const next = new Set(closed)
  rows.forEach((id, index) => {
    if (depths[index] !== level) return
    if (wantClosed) next.delete(id)
    else next.add(id)
  })
  return next
}

// The folded rows after one press of «expand» (the shallowest folded level that is reached opens), or null when nothing is left to open
export const expandLevel = (parentOf: ParentOf, foldable: string[], closed: ReadonlySet<string>) => step(parentOf, foldable, closed, true)
// ... and after one press of «collapse» (the deepest open level that is reached closes), or null when nothing is left to close
export const collapseLevel = (parentOf: ParentOf, foldable: string[], closed: ReadonlySet<string>) => step(parentOf, foldable, closed, false)

const ofState = (state: AnlState): ParentOf => id => state.nodes[id]?.parentId ?? null
export const expandStep = (state: AnlState, foldable: string[], closed: ReadonlySet<string>) => expandLevel(ofState(state), foldable, closed)
export const collapseStep = (state: AnlState, foldable: string[], closed: ReadonlySet<string>) => collapseLevel(ofState(state), foldable, closed)
