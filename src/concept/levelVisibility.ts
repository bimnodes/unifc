// What is shown in the view of an Ebene, a Gebäude or a Gelände (the eye menu of the plan and of the 3D): the categories of what is drawn, each of which can be hidden, shown or isolated.
// Pure: no React, no three.js. LevelView.tsx keeps the set of hidden keys; this module says which keys there are, what a click does to them and what the views draw because of them.
//
// A key names one thing that can be hidden (a «leaf»); only leaves are ever in the set:
//   walls:exterior · walls:interior   the walls, by kind          perimeter   the red outline of the building        plan   the attached plan
//   room:<id>                         one Raum (plan only)        level:<id>  one Ebene (3D of a Gebäude or Gelände)
// A category groups leaves (the Räume, the two kinds of wall, the Ebenen). Hiding a category hides all its leaves; it counts as hidden when all of them are.
// The menu has two sections. «Elemente»: what the view draws (the plan, the Räume, the perimeter, the walls) and the Ebenen. «Kategorien»: the Kategorien of the project's Anlagenstruktur (the
// ones in its Kategorien view, with their systems), key cat:<node id>; a Kategorie with systems stands for them, one without stands for itself.
// Three dimensions, each isolated on its own: the Elemente, the Ebenen and the Kategorien. A wall is shown when its kind and its Ebene are both shown. Isolating a Raum hides every other Raum, the
// walls, the perimeter and the plan, and leaves the Ebenen and the Kategorien as they are.

export type Hidden = ReadonlySet<string>

export const WALLS_EXTERIOR = 'walls:exterior'
export const WALLS_INTERIOR = 'walls:interior'
export const PERIMETER = 'perimeter'
export const PLAN = 'plan'
export const roomKey = (id: string): string => `room:${id}`
export const levelKey = (id: string): string => `level:${id}`
export const instanceKey = (id: string): string => `inst:${id}`
export const categoryKey = (id: string): string => `cat:${id}`
type Dimension = 'level' | 'category' | 'element'
const dimensionOf = (key: string): Dimension => (key.startsWith('level:') ? 'level' : key.startsWith('cat:') ? 'category' : 'element')

export interface VisNode {
  // Unique in the menu (the leaf's key for a leaf)
  id: string
  label: string
  // The colour of a Kategorie (a dot beside its name)
  color?: string
  // Greyed out: nothing of it in the view. Its eye and isolate are locked (it has no leaves), but it can still be opened to browse what is under it
  disabled?: boolean
  // An Exemplar in a Raum of the view (its id): its row can be selected and deleted
  instance?: string
  // An Objekt of a Kategorie: a new Exemplar of it can be inserted into the view (the id of its node in the Anlagenstruktur)
  insert?: string
  // The leaves it stands for (a leaf: itself); none for a disabled node
  leaves: string[]
  children: VisNode[]
}

export interface VisInput {
  // What the view draws
  hasPlan: boolean
  hasPerimeter: boolean
  // The Exemplare in the Räume of the view (listed in Elemente, each can be hidden, isolated, selected and deleted)
  instances?: { id: string; label: string }[]
  // Which kinds of wall there are
  exteriorWalls: boolean
  interiorWalls: boolean
  // Räume with an outline (drawn in the plan only)
  rooms: { id: string; label: string }[]
  // The Ebenen with walls, when there is more than one (3D of a Gebäude or a Gelände)
  levels: { id: string; label: string }[]
  // The Kategorien of the project and their systems
  // `present`: there are Exemplare of it in what the view shows; a Kategorie (or anything under it) that has none is listed, greyed out, and can be browsed down to its Objekte
  // `insertable`: an Objekt, of which a new Exemplar can be put into the view
  categories: { id: string; label: string; color?: string; present: boolean; children: VisCategoryNode[] }[]
}

export interface VisCategoryNode {
  id: string
  label: string
  present: boolean
  insertable?: boolean
  children?: VisCategoryNode[]
}

export interface VisLabels {
  plan: string
  rooms: string
  perimeter: string
  walls: string
  exterior: string
  interior: string
  levels: string
  instances?: string
}

export interface VisMenu {
  elements: VisNode[]
  categories: VisNode[]
}

const leaf = (key: string, label: string): VisNode => ({ id: key, label, leaves: [key], children: [] })
const group = (id: string, label: string, children: VisNode[]): VisNode => ({ id, label, leaves: children.flatMap(child => child.leaves), children })

// The menu: the categories that exist in this view, each with its children (a category with nothing in it is not listed)
export function buildMenu(input: VisInput, labels: VisLabels): VisMenu {
  const menu: VisNode[] = []
  if (input.hasPlan) menu.push(leaf(PLAN, labels.plan))
  if (input.rooms.length > 0) menu.push(group('rooms', labels.rooms, input.rooms.map(room => leaf(roomKey(room.id), room.label))))
  if (input.hasPerimeter) menu.push(leaf(PERIMETER, labels.perimeter))
  const walls = [...(input.exteriorWalls ? [leaf(WALLS_EXTERIOR, labels.exterior)] : []), ...(input.interiorWalls ? [leaf(WALLS_INTERIOR, labels.interior)] : [])]
  if (walls.length > 0) menu.push(group('walls', labels.walls, walls))
  if ((input.instances?.length ?? 0) > 0) menu.push(group('instances', labels.instances ?? 'Objects', (input.instances ?? []).map(item => ({ ...leaf(instanceKey(item.id), item.label), instance: item.id }))))
  if (input.levels.length > 1) menu.push(group('levels', labels.levels, input.levels.map(level => leaf(levelKey(level.id), level.label))))
  // A node of a Kategorie: with things under it it stands for those that are present; without any present (or with nothing under it and not present) it is greyed and has no leaves, yet stays open to browse
  const categoryNode = (node: VisCategoryNode): VisNode => {
    const children = (node.children ?? []).map(categoryNode)
    const insert = node.insertable ? { insert: node.id } : {}
    if (children.length > 0) {
      const made = group(categoryKey(node.id), node.label, children)
      return { ...made, ...(made.leaves.length === 0 ? { disabled: true } : {}), ...insert }
    }
    return { ...leaf(categoryKey(node.id), node.label), ...(node.present ? {} : { disabled: true, leaves: [] }), ...insert }
  }
  const categories = input.categories.map(category => ({ ...categoryNode({ id: category.id, label: category.label, present: category.present, children: category.children }), ...(category.color ? { color: category.color } : {}) }))
  // Elemente and Kategorien in alphabetical order (numbers by value), and so the things inside each of them
  const byLabel = (list: VisNode[]): VisNode[] => [...list].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })).map(node => ({ ...node, children: byLabel(node.children) }))
  return { elements: byLabel(menu), categories: byLabel(categories) }
}

export const allLeaves = (menu: VisMenu): string[] => [...menu.elements, ...menu.categories].flatMap(node => node.leaves)

// 'shown', 'hidden' or 'mixed' (some of its leaves are hidden)
export function stateOf(hidden: Hidden, leaves: readonly string[]): 'shown' | 'hidden' | 'mixed' {
  const count = leaves.filter(key => hidden.has(key)).length
  return count === 0 ? 'shown' : count === leaves.length ? 'hidden' : 'mixed'
}

// The eye: a category with anything shown is hidden; one with everything hidden is shown
export function toggle(hidden: Hidden, leaves: readonly string[]): Set<string> {
  const next = new Set(hidden)
  const hide = stateOf(hidden, leaves) !== 'hidden'
  for (const key of leaves) (hide ? next.add(key) : next.delete(key))
  return next
}

// Isolate: of the same dimension as `leaves` (Elemente, Ebenen or Kategorien), only these stay shown. Isolating what is already isolated shows everything again.
export function isolate(hidden: Hidden, leaves: readonly string[], everything: readonly string[]): Set<string> {
  const dimension = dimensionOf(leaves[0] ?? '')
  const sameDimension = everything.filter(key => dimensionOf(key) === dimension)
  const others = sameDimension.filter(key => !leaves.includes(key))
  const next = new Set([...hidden].filter(key => dimensionOf(key) !== dimension))
  const alreadyIsolated = leaves.every(key => !hidden.has(key)) && others.every(key => hidden.has(key)) && others.length > 0
  if (!alreadyIsolated) for (const key of others) next.add(key)
  return next
}

// What the views draw because of the hidden keys
export const wallShown = (hidden: Hidden, levelId: string, exterior: boolean): boolean => !hidden.has(exterior ? WALLS_EXTERIOR : WALLS_INTERIOR) && !hidden.has(levelKey(levelId))
export const perimeterShown = (hidden: Hidden, levelId: string): boolean => !hidden.has(PERIMETER) && !hidden.has(levelKey(levelId))
export const roomShown = (hidden: Hidden, id: string): boolean => !hidden.has(roomKey(id))
export const planShown = (hidden: Hidden): boolean => !hidden.has(PLAN)

// Isolating a Raum (from the Räume list, in the plan and in 3D) touches the Räume only: the others are hidden, and the walls, the perimeter and the plan stay as the Elemente have them.
// Isolating the one already isolated shows all the Räume again.
export function isRoomIsolated(hidden: Hidden, ids: readonly string[], id: string): boolean {
  const others = ids.filter(other => other !== id)
  return !hidden.has(roomKey(id)) && others.length > 0 && others.every(other => hidden.has(roomKey(other)))
}
export function isolateRoom(hidden: Hidden, ids: readonly string[], id: string): Set<string> {
  const next = new Set([...hidden].filter(key => !key.startsWith('room:')))
  if (!isRoomIsolated(hidden, ids, id)) for (const other of ids) if (other !== id) next.add(roomKey(other))
  return next
}
// The Raum that is the only one left shown (when there are several), or null
export function isolatedRoom(hidden: Hidden, ids: readonly string[]): string | null {
  return ids.find(id => isRoomIsolated(hidden, ids, id)) ?? null
}
