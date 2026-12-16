// P2.0 prototype: reading the temporary browser state back (pure: the storage is passed in, so a test can reopen it).
//
// The first prototype kept its state under KEY_V1 with a three-level hierarchy and one room per instance. This version writes KEY_V2 and never touches KEY_V1:
//   - a V1 state that already follows the four levels is adopted (additive normalisation only: category colours, instance serials);
//   - a V1 state that breaks the four levels is NOT converted (that would silently move or drop the owner's nodes). It stays in the browser untouched,
//     the prototype starts from the first Vorlage, and the legacy report lets the interface say so and offer the old state as a JSON download.
import { applyVorlage, asIfcType, withTypeLevel, findHierarchyViolations, findOrphans, pickCategoryColor, VORLAGEN, type AnlNode, type AnlState, type Instance } from './model.ts'

export const KEY_V2 = 'unifc-p2-anlagen-prototype-v2'
export const KEY_V1 = 'unifc-p2-anlagen-prototype-v1'

export interface LegacyReport {
  // How many nodes of the old state sit where the four-level hierarchy does not allow
  violations: number
  // The old state exactly as it was stored
  raw: string
}

export interface Loaded {
  state: AnlState
  legacy: LegacyReport | null
}

export interface StorageLike {
  getItem(key: string): string | null
}

// Fills in what an older state lacks (a colour for each category, a serial for each instance) and changes nothing else. Null: not a state at all.
export function normalize(value: unknown): AnlState | null {
  if (!value || typeof value !== 'object') return null
  const parsed = value as Partial<AnlState>
  if (!parsed.nodes || !parsed.families || !parsed.instances || !Array.isArray(parsed.order)) return null
  let state: AnlState = { nodes: { ...parsed.nodes }, families: { ...parsed.families }, instances: {}, order: [...parsed.order], ...(parsed.levels === 'flat' ? { levels: 'flat' as const } : {}) }
  for (const [key, family] of Object.entries(state.families)) if (family && family.ifcClass !== asIfcType(family.ifcClass)) state = { ...state, families: { ...state.families, [key]: { ...family, ifcClass: asIfcType(family.ifcClass) } } }
  for (const id of state.order) {
    const node = state.nodes[id] as AnlNode | undefined
    if (node && node.kind === 'category' && !node.color) state = { ...state, nodes: { ...state.nodes, [id]: { ...node, color: pickCategoryColor(state, node.name) } } }
  }
  const next = new Map<string, number>()
  const known = Object.values(parsed.instances as Record<string, Partial<Instance>>)
  for (const instance of known) if (typeof instance.serial === 'number' && instance.nodeId) next.set(instance.nodeId, Math.max(next.get(instance.nodeId) ?? 0, instance.serial))
  const instances: Record<string, Instance> = {}
  for (const [key, old] of Object.entries(parsed.instances as Record<string, Partial<Instance> & { label?: string }>)) {
    const nodeId = old.nodeId ?? ''
    let serial = old.serial
    if (typeof serial !== 'number') {
      serial = (next.get(nodeId) ?? 0) + 1
      next.set(nodeId, serial)
    }
    const hasRoom = typeof old.roomId === 'string'
    const placement = hasRoom ? 'room' : old.placement === 'pending' ? 'pending' : 'model'
    instances[key] = { id: old.id ?? key, familyId: old.familyId ?? '', nodeId, serial, placement, roomId: hasRoom ? (old.roomId as string) : null, roomLabel: hasRoom ? (old.roomLabel ?? (old.roomId as string)) : null, ...(hasRoom && old.position && Number.isFinite(old.position.x) && Number.isFinite(old.position.y) ? { position: { x: old.position.x, y: old.position.y } } : {}) }
  }
  return withTypeLevel({ ...state, instances })
}

function parse(raw: string | null): AnlState | null {
  if (!raw) return null
  try {
    return normalize(JSON.parse(raw))
  } catch {
    return null
  }
}

const sound = (state: AnlState | null): state is AnlState => state !== null && findOrphans(state).length === 0 && findHierarchyViolations(state).length === 0

export function loadState(storage: StorageLike | undefined): Loaded {
  let current: AnlState | null = null
  let legacy: LegacyReport | null = null
  try {
    const v2 = parse(storage?.getItem(KEY_V2) ?? null)
    if (sound(v2)) current = v2
    const rawV1 = storage?.getItem(KEY_V1) ?? null
    const v1 = parse(rawV1)
    if (rawV1 && v1 && findOrphans(v1).length === 0) {
      const violations = findHierarchyViolations(v1).length
      if (violations === 0) current ??= v1
      else legacy = { violations, raw: rawV1 }
    }
  } catch {
    // unreadable or blocked storage: start from the first Vorlage
  }
  return { state: current ?? applyVorlage(VORLAGEN[0]), legacy }
}
