// P2.0 (experimental prototype) — the Anlagenstruktur model: category (IfcGroup) > Anlage (IfcDistributionSystem) > groups (IfcGroup) > families (IFC types) > instances (physical
// elements placed in a room, no geometry). Pure and immutable: every operation returns a new state, nothing here touches the IFC, the disk or React.
//
// Identity is kept apart from membership: a node / family / instance id never changes when it is renamed or moved, and the room an instance sits in is a plain reference
// (`roomId`), not part of its identity. A family DEFINITION (name, IFC class) is separate from the NODES that place it in the tree, so one definition can sit in several
// branches; an instance remembers the node it was made from, so deleting one branch never destroys the instances of another.

export type NodeKind = 'category' | 'system' | 'group' | 'family'

// The IFC classes a family may stand for (physical element types; the prototype writes none of them yet)
export const IFC_CLASSES = ['IfcPump', 'IfcValve', 'IfcPipeSegment', 'IfcTank', 'IfcFlowMeter', 'IfcBoiler', 'IfcSensor', 'IfcDistributionElement'] as const
export type IfcClass = (typeof IFC_CLASSES)[number]

export interface AnlNode {
  id: string
  kind: NodeKind
  name: string
  parentId: string | null
  // Families only: the shared definition this node places in the tree
  familyId?: string
}

export interface FamilyDef {
  id: string
  name: string
  ifcClass: IfcClass
}

export interface Instance {
  id: string
  familyId: string
  // The tree node (family placement) it was created from
  nodeId: string
  roomId: string
  // What the room was called when it was placed: shown if the room is not in the file any more
  roomLabel: string
  label: string
}

export interface AnlState {
  nodes: Record<string, AnlNode>
  families: Record<string, FamilyDef>
  instances: Record<string, Instance>
  // Sibling order, by insertion
  order: string[]
}

export const EMPTY: AnlState = { nodes: {}, families: {}, instances: {}, order: [] }

export type IdMaker = () => string
export const makeId: IdMaker = () => `anl-${globalThis.crypto.randomUUID()}`

// What each kind may sit under (null: the root of the tree)
const PARENTS: Record<NodeKind, readonly (NodeKind | null)[]> = {
  category: [null],
  system: ['category'],
  group: ['category', 'system', 'group'],
  family: ['category', 'system', 'group'],
}

export function canContain(parent: NodeKind | null, child: NodeKind): boolean {
  return PARENTS[child].includes(parent)
}

export function childrenOf(state: AnlState, parentId: string | null): AnlNode[] {
  return state.order.map(id => state.nodes[id]).filter((node): node is AnlNode => node !== undefined && node.parentId === parentId)
}

// The node and everything below it
export function subtreeIds(state: AnlState, id: string): string[] {
  const found = [id]
  for (let i = 0; i < found.length; i++) for (const child of childrenOf(state, found[i])) found.push(child.id)
  return found
}

export type AddInput = { kind: 'family'; name: string; ifcClass: IfcClass } | { kind: 'family-ref'; familyId: string } | { kind: Exclude<NodeKind, 'family'>; name: string }

export type Result<T> = { ok: true; state: AnlState; value: T } | { ok: false; reason: string }

export function addNode(state: AnlState, parentId: string | null, input: AddInput, newId: IdMaker = makeId): Result<string> {
  const parent = parentId === null ? null : state.nodes[parentId]
  if (parentId !== null && !parent) return { ok: false, reason: 'parent-missing' }
  const kind: NodeKind = input.kind === 'family-ref' ? 'family' : input.kind
  if (!canContain(parent?.kind ?? null, kind)) return { ok: false, reason: 'not-allowed' }

  const id = newId()
  if (input.kind === 'family-ref') {
    const def = state.families[input.familyId]
    if (!def) return { ok: false, reason: 'family-missing' }
    const node: AnlNode = { id, kind, name: def.name, parentId, familyId: def.id }
    return { ok: true, value: id, state: { ...state, nodes: { ...state.nodes, [id]: node }, order: [...state.order, id] } }
  }
  const name = input.name.trim()
  if (name === '') return { ok: false, reason: 'name-empty' }
  if (input.kind === 'family') {
    const familyId = newId()
    const node: AnlNode = { id, kind, name, parentId, familyId }
    return {
      ok: true,
      value: id,
      state: { ...state, nodes: { ...state.nodes, [id]: node }, families: { ...state.families, [familyId]: { id: familyId, name, ifcClass: input.ifcClass } }, order: [...state.order, id] },
    }
  }
  const node: AnlNode = { id, kind, name, parentId }
  return { ok: true, value: id, state: { ...state, nodes: { ...state.nodes, [id]: node }, order: [...state.order, id] } }
}

export function renameNode(state: AnlState, id: string, name: string): Result<null> {
  const node = state.nodes[id]
  const next = name.trim()
  if (!node) return { ok: false, reason: 'missing' }
  if (next === '') return { ok: false, reason: 'name-empty' }
  const nodes = { ...state.nodes, [id]: { ...node, name: next } }
  // A family's name is the definition's name: every placement of it shows the new name, the ids stay
  if (node.kind === 'family' && node.familyId) {
    const def = state.families[node.familyId]
    const renamed = Object.fromEntries(Object.entries(nodes).map(([key, other]) => [key, other.familyId === node.familyId ? { ...other, name: next } : other]))
    return { ok: true, value: null, state: { ...state, nodes: renamed, families: { ...state.families, [def.id]: { ...def, name: next } } } }
  }
  return { ok: true, value: null, state: { ...state, nodes } }
}

// Moves a node (with all it holds) under another one. A cycle, a wrong kind or a move onto itself is refused; the ids and the instances stay as they are.
export function moveNode(state: AnlState, id: string, newParentId: string | null): Result<null> {
  const node = state.nodes[id]
  if (!node) return { ok: false, reason: 'missing' }
  const parent = newParentId === null ? null : state.nodes[newParentId]
  if (newParentId !== null && !parent) return { ok: false, reason: 'parent-missing' }
  if (newParentId !== null && subtreeIds(state, id).includes(newParentId)) return { ok: false, reason: 'cycle' }
  if (!canContain(parent?.kind ?? null, node.kind)) return { ok: false, reason: 'not-allowed' }
  if (node.parentId === newParentId) return { ok: true, value: null, state }
  // A moved node goes last among its new siblings
  const order = [...state.order.filter(other => other !== id), id]
  return { ok: true, value: null, state: { ...state, nodes: { ...state.nodes, [id]: { ...node, parentId: newParentId } }, order } }
}

export function instancesOfNode(state: AnlState, nodeId: string): Instance[] {
  return Object.values(state.instances).filter(instance => instance.nodeId === nodeId)
}

export function instancesInRoom(state: AnlState, roomId: string): Instance[] {
  return Object.values(state.instances).filter(instance => instance.roomId === roomId)
}

// The "placed" count shown beside a family: how many instances that placement has
export function placedCount(state: AnlState, nodeId: string): number {
  return instancesOfNode(state, nodeId).length
}

export function addInstance(state: AnlState, nodeId: string, room: { id: string; label: string }, newId: IdMaker = makeId): Result<string> {
  const node = state.nodes[nodeId]
  if (!node || node.kind !== 'family' || !node.familyId) return { ok: false, reason: 'not-a-family' }
  if (!state.families[node.familyId]) return { ok: false, reason: 'family-missing' }
  const id = newId()
  const label = `${node.name} ${Object.values(state.instances).filter(instance => instance.familyId === node.familyId).length + 1}`
  const instance: Instance = { id, familyId: node.familyId, nodeId, roomId: room.id, roomLabel: room.label, label }
  return { ok: true, value: id, state: { ...state, instances: { ...state.instances, [id]: instance } } }
}

// Deleting one instance (from its room, or from the family) touches nothing else
export function removeInstance(state: AnlState, id: string): Result<null> {
  if (!state.instances[id]) return { ok: false, reason: 'missing' }
  const { [id]: _gone, ...rest } = state.instances
  void _gone
  return { ok: true, value: null, state: { ...state, instances: rest } }
}

export interface DeletePreview {
  // The node asked for and everything below it, in tree order
  nodes: AnlNode[]
  families: AnlNode[]
  instances: Instance[]
  // Distinct rooms that lose an instance
  rooms: { id: string; label: string }[]
  // Family definitions that no other branch still uses: they go with the subtree
  orphanedFamilies: string[]
}

export function previewDelete(state: AnlState, id: string): DeletePreview | null {
  if (!state.nodes[id]) return null
  const ids = new Set(subtreeIds(state, id))
  const nodes = [...ids].map(key => state.nodes[key])
  const instances = Object.values(state.instances).filter(instance => ids.has(instance.nodeId))
  const rooms = new Map<string, string>()
  for (const instance of instances) rooms.set(instance.roomId, instance.roomLabel)
  const families = nodes.filter(node => node.kind === 'family')
  const stillUsed = new Set(Object.values(state.nodes).filter(node => !ids.has(node.id) && node.familyId).map(node => node.familyId as string))
  const orphanedFamilies = [...new Set(families.map(node => node.familyId as string))].filter(familyId => !stillUsed.has(familyId))
  return { nodes, families, instances, rooms: [...rooms].map(([roomId, label]) => ({ id: roomId, label })), orphanedFamilies }
}

// Deletes the subtree, its instances and the definitions nothing else uses. What sits in other branches is untouched.
export function deleteCascade(state: AnlState, id: string): Result<DeletePreview> {
  const preview = previewDelete(state, id)
  if (!preview) return { ok: false, reason: 'missing' }
  const gone = new Set(preview.nodes.map(node => node.id))
  const nodes = Object.fromEntries(Object.entries(state.nodes).filter(([key]) => !gone.has(key)))
  const instances = Object.fromEntries(Object.entries(state.instances).filter(([, instance]) => !gone.has(instance.nodeId)))
  const orphaned = new Set(preview.orphanedFamilies)
  const families = Object.fromEntries(Object.entries(state.families).filter(([key]) => !orphaned.has(key)))
  return { ok: true, value: preview, state: { nodes, families, instances, order: state.order.filter(key => !gone.has(key)) } }
}

// Every reference resolves: a list of what does not (empty: consistent). The tests run it after every operation.
export function findOrphans(state: AnlState): string[] {
  const problems: string[] = []
  for (const node of Object.values(state.nodes)) {
    if (node.parentId !== null && !state.nodes[node.parentId]) problems.push(`node ${node.id}: parent ${node.parentId} missing`)
    if (node.kind === 'family' && (!node.familyId || !state.families[node.familyId])) problems.push(`node ${node.id}: family definition missing`)
  }
  for (const instance of Object.values(state.instances)) {
    const node = state.nodes[instance.nodeId]
    if (!node) problems.push(`instance ${instance.id}: node ${instance.nodeId} missing`)
    else if (node.familyId !== instance.familyId) problems.push(`instance ${instance.id}: family differs from its node`)
    if (!state.families[instance.familyId]) problems.push(`instance ${instance.id}: family ${instance.familyId} missing`)
  }
  for (const id of state.order) if (!state.nodes[id]) problems.push(`order: ${id} missing`)
  return problems
}

// ── Vorlagen: the structure a project starts from (configurable; the user changes it afterwards like any other) ──

export interface TemplateNode {
  kind: NodeKind
  name: string
  ifcClass?: IfcClass
  children?: TemplateNode[]
}

export interface Vorlage {
  id: string
  name: string
  nodes: TemplateNode[]
}

export const VORLAGEN: Vorlage[] = [
  {
    id: 'wasser',
    name: 'Wasseranlagen',
    nodes: [
      {
        kind: 'category',
        name: 'Wasseranlagen',
        children: [{ kind: 'system', name: 'Trinkwasseranlage 01', children: [{ kind: 'group', name: 'Zentraltechnik' }, { kind: 'group', name: 'Verteilnetz' }] }],
      },
    ],
  },
  {
    id: 'tga',
    name: 'TGA (Wasser, Lüftung, Elektro)',
    nodes: [
      { kind: 'category', name: 'Wasseranlagen', children: [{ kind: 'system', name: 'Trinkwasseranlage 01', children: [{ kind: 'group', name: 'Zentraltechnik' }, { kind: 'group', name: 'Verteilnetz' }] }] },
      { kind: 'category', name: 'Lüftungsanlagen', children: [{ kind: 'system', name: 'Lüftungsanlage 01', children: [{ kind: 'group', name: 'Zentralgerät' }, { kind: 'group', name: 'Kanalnetz' }] }] },
      { kind: 'category', name: 'Elektroanlagen', children: [{ kind: 'system', name: 'Niederspannung 01', children: [{ kind: 'group', name: 'Verteiler' }] }] },
    ],
  },
  { id: 'leer', name: 'Leer', nodes: [] },
]

export function applyVorlage(vorlage: Vorlage, newId: IdMaker = makeId): AnlState {
  let state: AnlState = EMPTY
  const walk = (items: TemplateNode[], parentId: string | null) => {
    for (const item of items) {
      const input: AddInput = item.kind === 'family' ? { kind: 'family', name: item.name, ifcClass: item.ifcClass ?? 'IfcDistributionElement' } : { kind: item.kind, name: item.name }
      const added = addNode(state, parentId, input, newId)
      if (!added.ok) throw new Error(`Vorlage ${vorlage.id}: ${added.reason}`)
      state = added.state
      if (item.children) walk(item.children, added.value)
    }
  }
  walk(vorlage.nodes, null)
  return state
}
