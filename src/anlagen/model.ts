// P2.0 (experimental prototype) — the Anlagenstruktur model, four levels: Kategorie (IfcGroup) > Anlage (IfcDistributionSystem) > Untergruppe (IfcGroup) > Objekt (an IFC type) >
// Exemplare (physical elements, no geometry; each in a room or, for now, only "in the model").
// Internally a Objekt is still called `family` (kind 'family', FamilyDef, familyId): the interface says Objekt, the code keeps its first names. Pure and immutable: every operation returns a new state, nothing here touches the IFC, the disk or React.
//
// Identity is kept apart from membership: a node / family / instance id never changes when it is renamed or moved, and the room an instance sits in is a plain reference
// (`roomId`, or null: in the model without a room yet), not part of its identity. A family DEFINITION (name, IFC class) is separate from the NODES that place it in the tree, so one definition can sit in several
// branches; an instance remembers the node it was made from, so deleting one branch never destroys the instances of another.

// 'type': only in the Vorlage view (levels 'flat'): the IFC type (IfcPumpType ...) that holds the Objekte of that class, between the Untergruppe and its Objekte
export type NodeKind = 'category' | 'system' | 'group' | 'type' | 'family'

// The IFC TYPES a family (Objekt) may stand for: an Objekt is a type (IfcPumpType), never an element (IfcPump). The elements are its Exemplare.
// Every entry is an IFC4 type entity (the written entity is the name in upper case); IfcDistributionElementType is the generic one without PredefinedType.
// All the IFC4 types a Heizung, Kälte, Lüftung, Gas or Sanitär Objekt can be, in the groups the form shows them in.
export const IFC_CLASS_GROUPS = [
  {
    id: 'general',
    classes: ['IfcPumpType', 'IfcValveType', 'IfcPipeSegmentType', 'IfcPipeFittingType', 'IfcTankType', 'IfcFlowMeterType', 'IfcVibrationIsolatorType', 'IfcDistributionChamberElementType', 'IfcBuildingElementProxyType', 'IfcDistributionElementType'],
  },
  {
    id: 'heatCool',
    classes: ['IfcBoilerType', 'IfcBurnerType', 'IfcChillerType', 'IfcCoilType', 'IfcCompressorType', 'IfcCondenserType', 'IfcCooledBeamType', 'IfcCoolingTowerType', 'IfcEngineType', 'IfcEvaporativeCoolerType', 'IfcEvaporatorType', 'IfcHeatExchangerType', 'IfcSolarDeviceType', 'IfcSpaceHeaterType', 'IfcTubeBundleType', 'IfcUnitaryEquipmentType'],
  },
  {
    id: 'air',
    classes: ['IfcAirTerminalType', 'IfcAirTerminalBoxType', 'IfcAirToAirHeatRecoveryType', 'IfcDamperType', 'IfcDuctFittingType', 'IfcDuctSegmentType', 'IfcDuctSilencerType', 'IfcFanType', 'IfcFilterType', 'IfcHumidifierType'],
  },
  { id: 'sanitary', classes: ['IfcSanitaryTerminalType', 'IfcWasteTerminalType', 'IfcStackTerminalType', 'IfcInterceptorType', 'IfcFireSuppressionTerminalType', 'IfcMedicalDeviceType'] },
  { id: 'control', classes: ['IfcSensorType', 'IfcActuatorType', 'IfcControllerType', 'IfcFlowInstrumentType', 'IfcAlarmType', 'IfcUnitaryControlElementType'] },
] as const
export const IFC_CLASSES = IFC_CLASS_GROUPS.flatMap(group => group.classes)
export type IfcClass = (typeof IFC_CLASSES)[number]
export type IfcClassGroup = (typeof IFC_CLASS_GROUPS)[number]['id']

// The IFC4 PredefinedType values (NOTDEFINED and USERDEFINED left out) of the types where an Objekt can say what kind it is
export const PREDEFINED_TYPES: Partial<Record<IfcClass, readonly string[]>> = {
  IfcPumpType: ['CIRCULATOR', 'ENDSUCTION', 'SPLITCASE', 'SUBMERSIBLEPUMP', 'SUMPPUMP', 'VERTICALINLINE', 'VERTICALTURBINE'],
  IfcValveType: ['AIRRELEASE', 'ANTIVACUUM', 'CHANGEOVER', 'CHECK', 'COMMISSIONING', 'DIVERTING', 'DOUBLECHECK', 'DOUBLEREGULATING', 'DRAWOFFCOCK', 'FAUCET', 'FLUSHING', 'GASCOCK', 'GASTAP', 'ISOLATING', 'MIXING', 'PRESSUREREDUCING', 'PRESSURERELIEF', 'REGULATING', 'SAFETYCUTOFF', 'STEAMTRAP', 'STRAINER'],
  IfcTankType: ['BASIN', 'BREAKPRESSURE', 'EXPANSION', 'FEEDANDEXPANSION', 'PRESSUREVESSEL', 'STORAGE', 'VESSEL'],
  IfcPipeSegmentType: ['CULVERT', 'FLEXIBLESEGMENT', 'RIGIDSEGMENT', 'GUTTER', 'SPOOL'],
  IfcPipeFittingType: ['BEND', 'CONNECTOR', 'ENTRY', 'EXIT', 'JUNCTION', 'OBSTRUCTION', 'TRANSITION'],
  IfcFlowMeterType: ['ENERGYMETER', 'GASMETER', 'OILMETER', 'WATERMETER'],
  IfcBoilerType: ['STEAM', 'WATER'],
  IfcSpaceHeaterType: ['CONVECTOR', 'RADIATOR'],
  IfcFanType: ['CENTRIFUGALFORWARDCURVED', 'CENTRIFUGALRADIAL', 'CENTRIFUGALBACKWARDINCLINEDCURVED', 'CENTRIFUGALAIRFOIL', 'TUBEAXIAL', 'VANEAXIAL', 'PROPELLORAXIAL'],
  IfcDamperType: ['BACKDRAFTDAMPER', 'BALANCINGDAMPER', 'BLASTDAMPER', 'CONTROLDAMPER', 'FIREDAMPER', 'FIRESMOKEDAMPER', 'FUMEHOODEXHAUST', 'GRAVITYDAMPER', 'GRAVITYRELIEFDAMPER', 'RELIEFDAMPER', 'SMOKEDAMPER'],
  IfcFilterType: ['AIRPARTICLEFILTER', 'COMPRESSEDAIRFILTER', 'ODORFILTER', 'OILFILTER', 'STRAINER', 'WATERFILTER'],
  IfcAirTerminalType: ['DIFFUSER', 'GRILLE', 'LOUVRE', 'REGISTER'],
  IfcSanitaryTerminalType: ['BATH', 'BIDET', 'CISTERN', 'SHOWER', 'SINK', 'SANITARYFOUNTAIN', 'TOILETPAN', 'URINAL', 'WASHHANDBASIN', 'WCSEAT'],
  IfcWasteTerminalType: ['FLOORTRAP', 'FLOORWASTE', 'GULLYSUMP', 'GULLYTRAP', 'ROOFDRAIN', 'WASTEDISPOSALUNIT', 'WASTETRAP'],
  IfcInterceptorType: ['CYCLONIC', 'GREASE', 'OIL', 'PETROL', 'ROCK', 'SAND', 'TRAP'],
}

// The PredefinedType to keep for a class: the value if that class has it, else undefined (written as NOTDEFINED)
export function validPredefined(ifcClass: IfcClass, value: string | undefined | null): string | undefined {
  const wanted = value?.toUpperCase()
  return wanted && PREDEFINED_TYPES[ifcClass]?.includes(wanted) ? wanted : undefined
}

// Older saved states name the element class (IfcPump); the Objekt is its type (IfcPumpType). Anything unknown stays as it is.
export function asIfcType(value: string): IfcClass {
  if ((IFC_CLASSES as readonly string[]).includes(value)) return value as IfcClass
  const typed = `${value}Type`
  return (IFC_CLASSES as readonly string[]).includes(typed) ? (typed as IfcClass) : 'IfcDistributionElementType'
}

export interface AnlNode {
  id: string
  kind: NodeKind
  name: string
  parentId: string | null
  // Families only: the shared definition this node places in the tree
  familyId?: string
  // Type nodes only: the IFC type it stands for (its name is that class); its Objekte all have this class
  ifcClass?: IfcClass
  // Categories only: the colour it keeps for good (chosen when it is created, never recomputed on rename / move)
  color?: string
  // The part of the hierarchical number this node writes itself (a number or any text); empty: the automatic one (its position among its siblings)
  code?: string
}

export interface FamilyDef {
  id: string
  name: string
  ifcClass: IfcClass
  // The IFC PredefinedType of the Objekt (CIRCULATOR for an IfcPumpType ...); absent: NOTDEFINED
  predefined?: string
  // The shape the Objekt looks like (Vorlage view): the id of a mesh kept beside the state, written into the IFC as the type's representation map. Absent: no shape.
  geometryId?: string
}

export type Placement = 'room' | 'model' | 'pending'
// Where an Exemplar goes: a room, null (in the model, no room) or 'pending' (not assigned yet)
export type Place = RoomRef | null | 'pending'

export function placeFields(place: Place): Pick<Instance, 'placement' | 'roomId' | 'roomLabel'> {
  if (place === 'pending') return { placement: 'pending', roomId: null, roomLabel: null }
  if (place === null) return { placement: 'model', roomId: null, roomLabel: null }
  return { placement: 'room', roomId: place.id, roomLabel: place.label }
}

export interface RoomRef {
  id: string
  label: string
}

export interface Instance {
  id: string
  familyId: string
  // The tree node (Objekt placement) it was created from
  nodeId: string
  // Stable number among the instances of that node (shown as 001, 002 ...); a new one takes the highest present + 1
  serial: number
  // null: the Exemplar exists in the logical model but has no IfcSpace yet (no fake space is invented for it)
  // 'room': in a room · 'model': in the model without a room · 'pending': not assigned yet. Only 'room' has a roomId; no IfcSpace is invented for the other two.
  placement: Placement
  roomId: string | null
  // What the room was called when it was placed: shown if the room is not in the file any more (null together with roomId)
  roomLabel: string | null
  // Where in the room it was put on the floor plan: metres east and north of the plan's 0,0 (absent: put into the room without pointing at a spot)
  position?: { x: number; y: number }
}

export interface AnlState {
  nodes: Record<string, AnlNode>
  families: Record<string, FamilyDef>
  instances: Record<string, Instance>
  // Sibling order, by insertion
  order: string[]
  // 'flat': the Vorlage view, Kategorie > Untergruppe > Objekt (no Anlage / IfcDistributionSystem level). Absent: the four levels.
  levels?: 'flat'
}

export const EMPTY: AnlState = { nodes: {}, families: {}, instances: {}, order: [] }
export const EMPTY_FLAT: AnlState = { ...EMPTY, levels: 'flat' }

export type IdMaker = () => string
export const makeId: IdMaker = () => `anl-${globalThis.crypto.randomUUID()}`

// What each kind may sit under (null: the root of the tree): Kategorie > Anlage > Untergruppe > Objekt, nothing else
const PARENTS: Record<NodeKind, readonly (NodeKind | null)[]> = {
  category: [null],
  system: ['category'],
  group: ['system'],
  type: [],
  family: ['group'],
}

// The Vorlage view has no Anlage level
// and an IFC type level between the Untergruppe and the Objekte: Kategorie > Untergruppe > IFC-Typ > Objekt
const PARENTS_FLAT: Record<NodeKind, readonly (NodeKind | null)[]> = {
  category: [null],
  system: [],
  group: ['category'],
  type: ['group'],
  family: ['type'],
}

export function canContain(parent: NodeKind | null, child: NodeKind, levels?: AnlState['levels']): boolean {
  return (levels === 'flat' ? PARENTS_FLAT : PARENTS)[child].includes(parent)
}

// Siblings are always listed in the order of their numbers (digits as numbers, letters alphabetically, so 2 < 10 < A < B), whether those are written by hand or automatic.
// An automatic number follows the alphabetical order of the names (skipping the written ones); so the order is alphabetical first, numerical after.
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

function rawChildren(state: AnlState, parentId: string | null): AnlNode[] {
  return state.order.map(id => state.nodes[id]).filter((node): node is AnlNode => node !== undefined && node.parentId === parentId)
}

// The segment of each of some siblings
function segmentsOf(siblings: AnlNode[]): Map<string, string> {
  const written = siblings.filter(node => node.code).map(node => node.code as string)
  const segments = new Map<string, string>()
  let n = 0
  for (const node of [...siblings].filter(other => !other.code).sort((a, b) => collator.compare(a.name, b.name))) {
    do n++
    while (written.some(code => sameSegment(code, String(n))))
    segments.set(node.id, String(n))
  }
  for (const node of siblings) if (node.code) segments.set(node.id, node.code)
  return segments
}

export function childrenOf(state: AnlState, parentId: string | null): AnlNode[] {
  const found = rawChildren(state, parentId)
  const segments = segmentsOf(found)
  return found.sort((a, b) => collator.compare(segments.get(a.id) ?? '', segments.get(b.id) ?? '') || collator.compare(a.name, b.name))
}

// The node and everything below it
export function subtreeIds(state: AnlState, id: string): string[] {
  const found = [id]
  for (let i = 0; i < found.length; i++) for (const child of childrenOf(state, found[i])) found.push(child.id)
  return found
}

// The rows that can be folded (they hold something) in the subtrees of some nodes: the Kategorien, Untergruppen and Objekte with children or Exemplare
export function foldableIds(state: AnlState, rootIds: string[]): string[] {
  const ids = new Set(rootIds.flatMap(id => subtreeIds(state, id)))
  return [...ids].filter(id => childrenOf(state, id).length > 0 || instancesOfNode(state, id).length > 0)
}

// ── Category colours: an accessible palette (distinguishable for the common colour-vision types); a category keeps the one it got ──

export const CATEGORY_PALETTE = ['#0072B2', '#D55E00', '#4C8C2B', '#7B3FA0', '#00838F', '#C2185B', '#8D6E63', '#B8860B', '#546E7A', '#3949AB'] as const

// The first four are the owner's examples; they are only a preference by name for the colour a new category starts with
const PREFERRED: [RegExp, number][] = [
  [/wasser/i, 0],
  [/w(ä|ae)rme|heiz|k(ä|ae)lte/i, 1],
  [/l(ü|ue)ft|luft|klima/i, 2],
  [/elektro|strom/i, 3],
]

// The colour for a new category: its preferred one if no category uses it, else the least-used palette colour (the first one not used at all while any is free)
export function pickCategoryColor(state: AnlState, name: string): string {
  const used = new Map<string, number>()
  for (const node of Object.values(state.nodes)) if (node.kind === 'category' && node.color) used.set(node.color, (used.get(node.color) ?? 0) + 1)
  const preferred = PREFERRED.find(([pattern]) => pattern.test(name))
  if (preferred && !used.has(CATEGORY_PALETTE[preferred[1]])) return CATEGORY_PALETTE[preferred[1]]
  let best: string = CATEGORY_PALETTE[0]
  let bestUse = Infinity
  for (const color of CATEGORY_PALETTE) {
    const count = used.get(color) ?? 0
    if (count < bestUse) {
      best = color
      bestUse = count
    }
  }
  return best
}

// The colour of the category a node sits in (its own, for a category); undefined for a node outside any category
export function categoryColorOf(state: AnlState, id: string): string | undefined {
  for (let node: AnlNode | undefined = state.nodes[id]; node; node = node.parentId ? state.nodes[node.parentId] : undefined) if (node.kind === 'category') return node.color
  return undefined
}

// The category colour lightened for each level down the tree (category 0, Anlage 1, Untergruppe / Objekt 2, ..., Exemplar one more): a mix with white that grows
// with every step and flattens out, so deep levels stay readable. Depth 0 is the colour itself.
export function shadeAtDepth(color: string, depth: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color)
  if (!match || depth <= 0) return color
  const white = Math.min(0.8, 1 - Math.pow(0.7, depth))
  const channel = (offset: number) => {
    const value = parseInt(match[1].slice(offset, offset + 2), 16)
    return Math.round(value + (255 - value) * white).toString(16).padStart(2, '0')
  }
  return `#${channel(0)}${channel(2)}${channel(4)}`
}

// The same colour, darker (for borders and focus rings): a mix with black
export function darken(color: string, amount = 0.3): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color)
  if (!match) return color
  const channel = (offset: number) => Math.round(parseInt(match[1].slice(offset, offset + 2), 16) * (1 - amount)).toString(16).padStart(2, '0')
  return `#${channel(0)}${channel(2)}${channel(4)}`
}

// A family under an IFC type node takes that node's class (and keeps `predefined` if the class has it)
export type AddInput =
  | { kind: 'family'; name: string; ifcClass: IfcClass; predefined?: string }
  | { kind: 'family-ref'; familyId: string }
  | { kind: 'type'; ifcClass: IfcClass }
  | { kind: Exclude<NodeKind, 'family' | 'type'>; name: string }

export type Result<T> = { ok: true; state: AnlState; value: T } | { ok: false; reason: string }

export function addNode(state: AnlState, parentId: string | null, input: AddInput, newId: IdMaker = makeId): Result<string> {
  const parent = parentId === null ? null : state.nodes[parentId]
  if (parentId !== null && !parent) return { ok: false, reason: 'parent-missing' }
  const kind: NodeKind = input.kind === 'family-ref' ? 'family' : input.kind
  if (!canContain(parent?.kind ?? null, kind, state.levels)) return { ok: false, reason: 'not-allowed' }

  const id = newId()
  if (input.kind === 'type') {
    if (childrenOf(state, parentId).some(other => other.kind === 'type' && other.ifcClass === input.ifcClass)) return { ok: false, reason: 'type-exists' }
    const node: AnlNode = { id, kind, name: input.ifcClass, parentId, ifcClass: input.ifcClass }
    return { ok: true, value: id, state: { ...state, nodes: { ...state.nodes, [id]: node }, order: [...state.order, id] } }
  }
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
    const ifcClass = parent?.kind === 'type' && parent.ifcClass ? parent.ifcClass : input.ifcClass
    const predefined = validPredefined(ifcClass, input.predefined)
    return {
      ok: true,
      value: id,
      state: { ...state, nodes: { ...state.nodes, [id]: node }, families: { ...state.families, [familyId]: { id: familyId, name, ifcClass, ...(predefined ? { predefined } : {}) } }, order: [...state.order, id] },
    }
  }
  const node: AnlNode = { id, kind, name, parentId, ...(kind === 'category' ? { color: pickCategoryColor(state, name) } : {}) }
  return { ok: true, value: id, state: { ...state, nodes: { ...state.nodes, [id]: node }, order: [...state.order, id] } }
}

export function renameNode(state: AnlState, id: string, name: string): Result<null> {
  const node = state.nodes[id]
  const next = name.trim()
  if (!node) return { ok: false, reason: 'missing' }
  if (next === '') return { ok: false, reason: 'name-empty' }
  // An IFC type node is called what its class is
  if (node.kind === 'type') return { ok: false, reason: 'type-fixed' }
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
  if (!canContain(parent?.kind ?? null, node.kind, state.levels)) return { ok: false, reason: 'not-allowed' }
  if (node.parentId === newParentId) return { ok: true, value: null, state }
  if (node.kind === 'type' && node.ifcClass && childrenOf(state, newParentId).some(other => other.kind === 'type' && other.ifcClass === node.ifcClass)) return { ok: false, reason: 'type-exists' }
  // A moved node goes last among its new siblings
  const order = [...state.order.filter(other => other !== id), id]
  // A number written by hand that is already taken among the new siblings goes back to automatic
  const taken = node.code !== undefined && childrenOf(state, newParentId).some(other => sameSegment(segmentOf(state, other.id), node.code as string))
  const { code: _old, ...rest } = node
  void _old
  const moved = { ...(taken ? rest : node), parentId: newParentId }
  // An Objekt that moves under another IFC type becomes an Objekt of that class (its PredefinedType stays only if the new class has it)
  let families = state.families
  const def = node.familyId ? state.families[node.familyId] : undefined
  if (node.kind === 'family' && def && parent?.kind === 'type' && parent.ifcClass && parent.ifcClass !== def.ifcClass) {
    const { predefined: _p, ...bare } = def
    void _p
    const predefined = validPredefined(parent.ifcClass, def.predefined)
    families = { ...state.families, [def.id]: { ...bare, ifcClass: parent.ifcClass, ...(predefined ? { predefined } : {}) } }
  }
  return { ok: true, value: null, state: { ...state, nodes: { ...state.nodes, [id]: moved }, families, order } }
}

// Gives an Objekt its shape (the id of a mesh kept beside the state), or takes it away with null. Only an Objekt has one.
export function setFamilyGeometry(state: AnlState, nodeId: string, geometryId: string | null): Result<null> {
  const node = state.nodes[nodeId]
  const def = node?.kind === 'family' && node.familyId ? state.families[node.familyId] : undefined
  if (!node || !def) return { ok: false, reason: 'missing' }
  if ((def.geometryId ?? null) === geometryId) return { ok: true, value: null, state }
  const { geometryId: _old, ...rest } = def
  void _old
  return { ok: true, value: null, state: { ...state, families: { ...state.families, [def.id]: geometryId === null ? rest : { ...rest, geometryId } } } }
}

export function instancesOfNode(state: AnlState, nodeId: string): Instance[] {
  return Object.values(state.instances)
    .filter(instance => instance.nodeId === nodeId)
    .sort((a, b) => a.serial - b.serial)
}

export function instancesInRoom(state: AnlState, roomId: string): Instance[] {
  return Object.values(state.instances).filter(instance => instance.roomId === roomId)
}

// The "placed" count shown beside a Objekt: how many Exemplare that placement has (with or without a room)
export function placedCount(state: AnlState, nodeId: string): number {
  return instancesOfNode(state, nodeId).length
}

export interface InstanceCounts {
  total: number
  withRoom: number
  withoutRoom: number
  // Of those without a room: not assigned yet
  pending: number
}

export function countsOf(state: AnlState, nodeId: string): InstanceCounts {
  const list = instancesOfNode(state, nodeId)
  const withRoom = list.filter(instance => instance.roomId !== null).length
  return { total: list.length, withRoom, withoutRoom: list.length - withRoom, pending: list.filter(instance => instance.placement === 'pending').length }
}

// How far the Exemplare of a Objekt are associated (to a room or to the model): 'placed' all of them, 'partial' some of them, 'empty' none (also when it has no Exemplar)
export type Association = 'placed' | 'partial' | 'empty'
export function associationOf(state: AnlState, nodeId: string): Association {
  const counts = countsOf(state, nodeId)
  const associated = counts.total - counts.pending
  return counts.total === 0 || associated === 0 ? 'empty' : counts.pending === 0 ? 'placed' : 'partial'
}

export function formatSerial(serial: number): string {
  return String(serial).padStart(3, '0')
}

// "Wilo Stratos MAXO 001": the definition's name (so a rename shows everywhere) and the stable serial
export function instanceLabel(state: AnlState, instance: Instance): string {
  return `${state.families[instance.familyId]?.name ?? ''} ${formatSerial(instance.serial)}`.trim()
}

// One change to the Exemplare of a Objekt placement, applied all together or not at all
export interface InstancePlan {
  // Room (or null: no room) for existing Exemplare; their identity stays
  assign?: Record<string, Place>
  // Existing Exemplare to delete: always named by the caller, never picked here
  removeIds?: string[]
  // New Exemplare, one per entry, each with its own room or null
  add?: Place[]
}

export function applyInstancePlan(state: AnlState, nodeId: string, plan: InstancePlan, newId: IdMaker = makeId): Result<{ added: string[]; removed: string[] }> {
  const node = state.nodes[nodeId]
  if (!node || node.kind !== 'family' || !node.familyId) return { ok: false, reason: 'not-a-family' }
  if (!state.families[node.familyId]) return { ok: false, reason: 'family-missing' }
  const own = (key: string) => state.instances[key]?.nodeId === nodeId
  const removeIds = [...new Set(plan.removeIds ?? [])]
  if (![...removeIds, ...Object.keys(plan.assign ?? {})].every(own)) return { ok: false, reason: 'instance-missing' }
  const instances = { ...state.instances }
  for (const [key, room] of Object.entries(plan.assign ?? {})) instances[key] = { ...instances[key], ...placeFields(room) }
  for (const key of removeIds) delete instances[key]
  let serial = Math.max(0, ...Object.values(instances).filter(instance => instance.nodeId === nodeId).map(instance => instance.serial))
  const added: string[] = []
  for (const room of plan.add ?? []) {
    const id = newId()
    added.push(id)
    instances[id] = { id, familyId: node.familyId, nodeId, serial: ++serial, ...placeFields(room) }
  }
  return { ok: true, value: { added, removed: removeIds }, state: { ...state, instances } }
}

// One new Exemplar (room or null)
export function addInstance(state: AnlState, nodeId: string, room: Place, newId: IdMaker = makeId, position?: { x: number; y: number }): Result<string> {
  const result = applyInstancePlan(state, nodeId, { add: [room] }, newId)
  if (!result.ok) return result
  const id = result.value.added[0]
  const next = position && Number.isFinite(position.x) && Number.isFinite(position.y) ? { ...result.state, instances: { ...result.state.instances, [id]: { ...result.state.instances[id], position: { x: position.x, y: position.y } } } } : result.state
  return { ok: true, state: next, value: id }
}

// The Raum of an Exemplar changes (or goes to null); the Exemplar is the same one afterwards
export function assignRoom(state: AnlState, instanceId: string, room: Place): Result<null> {
  const instance = state.instances[instanceId]
  if (!instance) return { ok: false, reason: 'missing' }
  const result = applyInstancePlan(state, instance.nodeId, { assign: { [instanceId]: room } })
  return result.ok ? { ok: true, state: result.state, value: null } : result
}

// "Anzahl Exemplare": brings a placement to `target`. More: new Exemplare, not assigned yet. Fewer: the caller must name exactly which existing ones go
// (`removeIds`); with another number of ids nothing changes and the reason says so — no Exemplar is ever chosen for deletion here.
export function setInstanceCount(state: AnlState, nodeId: string, target: number, options: { removeIds?: string[] } = {}, newId: IdMaker = makeId): Result<{ added: string[]; removed: string[] }> {
  if (!Number.isInteger(target) || target < 0) return { ok: false, reason: 'count-invalid' }
  const current = instancesOfNode(state, nodeId).length
  if (target >= current) return applyInstancePlan(state, nodeId, { add: Array.from({ length: target - current }, () => 'pending' as const) }, newId)
  const removeIds = [...new Set(options.removeIds ?? [])]
  if (removeIds.length !== current - target) return { ok: false, reason: 'removal-choice-required' }
  return applyInstancePlan(state, nodeId, { removeIds }, newId)
}

// Deleting one instance (from its room, or from the Objekt) touches nothing else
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
  // Exemplare that go without ever having had a room
  unassigned: number
  // Objekt definitions that no other branch still uses: they go with the subtree
  orphanedFamilies: string[]
}

export function previewDelete(state: AnlState, id: string): DeletePreview | null {
  if (!state.nodes[id]) return null
  const ids = new Set(subtreeIds(state, id))
  const nodes = [...ids].map(key => state.nodes[key])
  const instances = Object.values(state.instances).filter(instance => ids.has(instance.nodeId))
  const rooms = new Map<string, string>()
  for (const instance of instances) if (instance.roomId !== null) rooms.set(instance.roomId, instance.roomLabel ?? instance.roomId)
  const families = nodes.filter(node => node.kind === 'family')
  const stillUsed = new Set(Object.values(state.nodes).filter(node => !ids.has(node.id) && node.familyId).map(node => node.familyId as string))
  const orphanedFamilies = [...new Set(families.map(node => node.familyId as string))].filter(familyId => !stillUsed.has(familyId))
  return { nodes, families, instances, rooms: [...rooms].map(([roomId, label]) => ({ id: roomId, label })), unassigned: instances.filter(instance => instance.roomId === null).length, orphanedFamilies }
}

// Deletes the subtree, its instances (with and without a room) and the definitions nothing else uses. What sits in other branches is untouched.
export function deleteCascade(state: AnlState, id: string): Result<DeletePreview> {
  const preview = previewDelete(state, id)
  if (!preview) return { ok: false, reason: 'missing' }
  const gone = new Set(preview.nodes.map(node => node.id))
  const nodes = Object.fromEntries(Object.entries(state.nodes).filter(([key]) => !gone.has(key)))
  const instances = Object.fromEntries(Object.entries(state.instances).filter(([, instance]) => !gone.has(instance.nodeId)))
  const orphaned = new Set(preview.orphanedFamilies)
  const families = Object.fromEntries(Object.entries(state.families).filter(([key]) => !orphaned.has(key)))
  return { ok: true, value: preview, state: { ...state, nodes, families, instances, order: state.order.filter(key => !gone.has(key)) } }
}

// Every reference resolves: a list of what does not (empty: consistent). The tests run it after every operation.
export function findOrphans(state: AnlState): string[] {
  const problems: string[] = []
  for (const node of Object.values(state.nodes)) {
    if (node.parentId !== null && !state.nodes[node.parentId]) problems.push(`node ${node.id}: parent ${node.parentId} missing`)
    if (node.kind === 'family' && (!node.familyId || !state.families[node.familyId])) problems.push(`node ${node.id}: family definition missing`)
    if (node.kind === 'type' && !node.ifcClass) problems.push(`node ${node.id}: IFC type node without a class`)
    const parent = node.parentId ? state.nodes[node.parentId] : undefined
    if (node.kind === 'family' && parent?.kind === 'type' && node.familyId && state.families[node.familyId] && state.families[node.familyId].ifcClass !== parent.ifcClass) problems.push(`node ${node.id}: class differs from its IFC type`)
  }
  const serials = new Set<string>()
  for (const instance of Object.values(state.instances)) {
    const node = state.nodes[instance.nodeId]
    if (!node) problems.push(`instance ${instance.id}: node ${instance.nodeId} missing`)
    else if (node.familyId !== instance.familyId) problems.push(`instance ${instance.id}: family differs from its node`)
    if (!state.families[instance.familyId]) problems.push(`instance ${instance.id}: family ${instance.familyId} missing`)
    if ((instance.roomId === null) !== (instance.roomLabel === null) || (instance.placement === 'room') !== (instance.roomId !== null)) problems.push(`instance ${instance.id}: placement, room id and label disagree`)
    const key = `${instance.nodeId}#${instance.serial}`
    if (serials.has(key)) problems.push(`instance ${instance.id}: serial ${instance.serial} repeated`)
    serials.add(key)
  }
  for (const id of state.order) if (!state.nodes[id]) problems.push(`order: ${id} missing`)
  return problems
}

// Nodes that sit where the four-level hierarchy does not allow (a state from the first prototype can have them)
export function findHierarchyViolations(state: AnlState): string[] {
  return Object.values(state.nodes)
    .filter(node => !canContain(node.parentId === null ? null : (state.nodes[node.parentId]?.kind ?? null), node.kind, state.levels))
    .map(node => `node ${node.id} (${node.kind} "${node.name}") is not allowed under ${node.parentId === null ? 'the top level' : (state.nodes[node.parentId]?.kind ?? 'a missing parent')}`)
}

// ── Vorlagen: the structure a project starts from (configurable; the user changes it afterwards like any other) ──

export interface TemplateNode {
  kind: NodeKind
  // An IFC type node (kind 'type') has no name of its own: it is its class
  name: string
  ifcClass?: IfcClass
  predefined?: string
  children?: TemplateNode[]
}

export interface Vorlage {
  id: string
  name: string
  nodes: TemplateNode[]
}

const wasser: TemplateNode = { kind: 'category', name: 'Wasseranlagen', children: [{ kind: 'system', name: 'Trinkwasseranlage 01', children: [{ kind: 'group', name: 'Zentraltechnik' }, { kind: 'group', name: 'Verteilnetz' }] }] }
const waerme: TemplateNode = { kind: 'category', name: 'Wärmeversorgungsanlagen', children: [{ kind: 'system', name: 'Heizungsanlage 01', children: [{ kind: 'group', name: 'Wärmeerzeugung' }, { kind: 'group', name: 'Verteilung' }] }] }
const lueftung: TemplateNode = { kind: 'category', name: 'Lüftungsanlagen', children: [{ kind: 'system', name: 'Lüftungsanlage 01', children: [{ kind: 'group', name: 'Zentralgerät' }, { kind: 'group', name: 'Kanalnetz' }] }] }
const elektro: TemplateNode = { kind: 'category', name: 'Elektroanlagen', children: [{ kind: 'system', name: 'Niederspannung 01', children: [{ kind: 'group', name: 'Verteiler' }] }] }

// Every Vorlage follows Kategorie > Anlage > Untergruppe (Objekte are added by the user)
export const VORLAGEN: Vorlage[] = [
  { id: 'wasser', name: 'Wasseranlagen', nodes: [wasser] },
  { id: 'tga', name: 'TGA (Wasser, Wärme, Lüftung, Elektro)', nodes: [wasser, waerme, lueftung, elektro] },
  { id: 'leer', name: 'Leer', nodes: [] },
]

export function applyVorlage(vorlage: Vorlage, newId: IdMaker = makeId, base: AnlState = EMPTY): AnlState {
  let state: AnlState = base
  const walk = (items: TemplateNode[], parentId: string | null) => {
    for (const item of items) {
      const input: AddInput =
        item.kind === 'family'
          ? { kind: 'family', name: item.name, ifcClass: item.ifcClass ?? 'IfcDistributionElementType', ...(item.predefined ? { predefined: item.predefined } : {}) }
          : item.kind === 'type'
            ? { kind: 'type', ifcClass: item.ifcClass ?? 'IfcDistributionElementType' }
            : { kind: item.kind, name: item.name }
      const added = addNode(state, parentId, input, newId)
      if (!added.ok) throw new Error(`Vorlage ${vorlage.id}: ${added.reason}`)
      state = added.state
      if (item.children) walk(item.children, added.value)
    }
  }
  walk(vorlage.nodes, null)
  return state
}

// ── Hierarchical numbers: each node shows its own segment after those of its ancestors (1 > 1.1 > 1.1.1 ...) ──

// Numbers are compared ignoring case and surrounding blanks: "a1" and "A1" are the same number
const sameSegment = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

// The segment a node writes: its own text, or its automatic number. An automatic number skips the ones written by hand, so two siblings never share a number
export function segmentOf(state: AnlState, id: string): string {
  const node = state.nodes[id]
  if (!node) return ''
  if (node.code) return node.code
  return segmentsOf(rawChildren(state, node.parentId)).get(id) ?? ''
}

// The segments of the ancestors, joined by dots ('' for a top-level node)
export function codePrefix(state: AnlState, id: string): string {
  const segments: string[] = []
  for (let node = state.nodes[id]?.parentId ? state.nodes[state.nodes[id].parentId as string] : undefined; node; node = node.parentId ? state.nodes[node.parentId] : undefined) segments.unshift(segmentOf(state, node.id))
  return segments.join('.')
}

export function fullCode(state: AnlState, id: string): string {
  const prefix = codePrefix(state, id)
  return prefix === '' ? segmentOf(state, id) : `${prefix}.${segmentOf(state, id)}`
}

// An empty text gives the automatic segment back
export function setNodeCode(state: AnlState, id: string, code: string): Result<null> {
  const node = state.nodes[id]
  if (!node) return { ok: false, reason: 'missing' }
  const next = code.trim()
  if (next === (node.code ?? '')) return { ok: true, value: null, state }
  // Within the same parent every number is unique: no two Kategorien, no two Anlagen of one Kategorie, and so on
  if (next !== '' && childrenOf(state, node.parentId).some(other => other.id !== id && sameSegment(segmentOf(state, other.id), next))) return { ok: false, reason: 'code-taken' }
  const { code: _old, ...rest } = node
  void _old
  return { ok: true, value: null, state: { ...state, nodes: { ...state.nodes, [id]: next === '' ? rest : { ...rest, code: next } } } }
}

// ── Duplicate: a copy of the node and everything below it, beside the original ──
// New ids everywhere; the copy of a Objekt is an independent definition (a definition shared inside the copied part stays shared among the copies); the Exemplare are
// physical elements and are only copied when `withInstances` is true (same rooms, same numbers; they belong to the copied Objekt); written numbers are not copied (they would repeat); a copied category gets a colour of its own.
// How many Exemplare sit in the node and everything below it
export function instancesUnder(state: AnlState, id: string): number {
  const ids = new Set(subtreeIds(state, id))
  return Object.values(state.instances).filter(instance => ids.has(instance.nodeId)).length
}

// The number after the highest numeric one among some siblings: what puts a node last in its group
function nextSegment(state: AnlState, parentId: string | null): string {
  const taken = childrenOf(state, parentId).map(node => segmentOf(state, node.id))
  let n = Math.max(0, ...taken.filter(segment => /^\d+$/.test(segment.trim())).map(segment => Number(segment)))
  do n++
  while (taken.some(segment => sameSegment(segment, String(n))))
  return String(n)
}

// In a Vorlage (flat levels) the copy goes last in its group by default: it gets the next number written, which the user can change afterwards (setNodeCode). Elsewhere it keeps the automatic number.
export function duplicateNode(state: AnlState, id: string, suffix = ' (Kopie)', newId: IdMaker = makeId, withInstances = false): Result<string> {
  const root = state.nodes[id]
  if (!root) return { ok: false, reason: 'missing' }
  // One IFC type node of a class per Untergruppe: a copy of it would be a second one
  if (root.kind === 'type') return { ok: false, reason: 'not-allowed' }
  const ids = subtreeIds(state, id)
  const nodeMap = new Map(ids.map(old => [old, newId()] as const))
  const familyMap = new Map<string, string>()
  const nodes = { ...state.nodes }
  const families = { ...state.families }
  const order = [...state.order]
  let working = state
  for (const old of ids) {
    const node = state.nodes[old]
    const isRoot = old === id
    const name = isRoot ? `${node.name}${suffix}` : node.name
    const copy: AnlNode = { id: nodeMap.get(old) as string, kind: node.kind, name, parentId: isRoot ? node.parentId : (nodeMap.get(node.parentId as string) ?? null) }
    if (node.kind === 'family' && node.familyId) {
      let familyId = familyMap.get(node.familyId)
      if (!familyId) {
        familyId = newId()
        familyMap.set(node.familyId, familyId)
        families[familyId] = { ...state.families[node.familyId], id: familyId, name }
      }
      copy.familyId = familyId
    }
    if (isRoot && state.levels === 'flat') copy.code = nextSegment(state, node.parentId)
    if (node.kind === 'category') {
      copy.color = pickCategoryColor(working, name)
    }
    if (node.kind === 'type' && node.ifcClass) copy.ifcClass = node.ifcClass
    nodes[copy.id] = copy
    order.push(copy.id)
    working = { ...working, nodes: { ...working.nodes, [copy.id]: copy } }
  }
  const instances = { ...state.instances }
  if (withInstances)
    for (const instance of Object.values(state.instances)) {
      const nodeId = nodeMap.get(instance.nodeId)
      const familyId = familyMap.get(instance.familyId)
      if (!nodeId || !familyId) continue
      const copyId = newId()
      instances[copyId] = { ...instance, id: copyId, nodeId, familyId }
    }
  return { ok: true, value: nodeMap.get(id) as string, state: { ...state, nodes, families, instances, order } }
}

// A Vorlage state from before the IFC type level (Objekte straight under an Untergruppe): puts each Objekt under the type node of its class, made where missing. Other states unchanged.
export function withTypeLevel(state: AnlState, newId: IdMaker = makeId): AnlState {
  if (state.levels !== 'flat') return state
  let working = state
  for (const id of state.order) {
    const node = working.nodes[id]
    const def = node?.familyId ? working.families[node.familyId] : undefined
    const parent = node?.parentId ? working.nodes[node.parentId] : undefined
    if (!node || node.kind !== 'family' || !def || parent?.kind !== 'group') continue
    let holder = childrenOf(working, parent.id).find(other => other.kind === 'type' && other.ifcClass === def.ifcClass)
    if (!holder) {
      const made = addNode(working, parent.id, { kind: 'type', ifcClass: def.ifcClass }, newId)
      if (!made.ok) continue
      working = made.state
      holder = working.nodes[made.value]
    }
    working = { ...working, nodes: { ...working.nodes, [id]: { ...node, parentId: holder.id } } }
  }
  return working
}
