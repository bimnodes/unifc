// The Exemplare of a Konzept in its IFC file: written with the project structure (each in its Raum) and read back into the state. Pure.
import { instanceLabel, makeId, validPredefined, type AnlState, type Instance } from './model.ts'
import { readSpatialInstances, type SpatialInstance, type SpatialRow } from './spatialIfc.ts'
import { nodeGuidOf } from './vorlageIfc.ts'

// The Exemplare that stand in a Raum of the structure (one without a Raum, or in a Raum that is gone, has no place in the file)
export function spatialInstancesOf(state: AnlState, rows: readonly SpatialRow[]): SpatialInstance[] {
  const spaces = new Set(rows.filter(row => row.kind === 'space').map(row => row.id))
  const guids = new Map<string, string>()
  const out: SpatialInstance[] = []
  for (const instance of Object.values(state.instances)) {
    if (instance.roomId === null || !spaces.has(instance.roomId)) continue
    const node = state.nodes[instance.nodeId]
    const def = state.families[instance.familyId]
    if (!node || node.kind !== 'family' || !def) continue
    if (!guids.has(node.id)) guids.set(node.id, nodeGuidOf(state, node.id))
    const ifcClass = def.ifcClass || 'IfcDistributionElementType'
    out.push({ roomId: instance.roomId, name: instanceLabel(state, instance), serial: instance.serial, ifcClass, predefined: validPredefined(ifcClass, def.predefined), typeGuid: guids.get(node.id)!, ...(instance.position ? { position: instance.position } : {}) })
  }
  return out
}

// The state with the Exemplare the file holds (the rooms are the rows readSpatialIfc gives for the same file)
export function withFileInstances(state: AnlState, source: string): AnlState {
  const found = readSpatialInstances(source)
  if (found.length === 0) return state
  const nodeOf = new Map(Object.values(state.nodes).filter(node => node.kind === 'family' && node.familyId).map(node => [nodeGuidOf(state, node.id), node.id]))
  const serials = new Map<string, number>()
  const taken = (nodeId: string, serial: number) => Object.values(state.instances).some(instance => instance.nodeId === nodeId && instance.serial === serial)
  const instances: Record<string, Instance> = { ...state.instances }
  for (const item of found) {
    const nodeId = nodeOf.get(item.typeGuid)
    const node = nodeId ? state.nodes[nodeId] : undefined
    if (!nodeId || !node?.familyId) continue
    let serial = item.serial ?? 0
    const used = (value: number) => value <= 0 || serials.get(`${nodeId}#${value}`) !== undefined || taken(nodeId, value)
    if (used(serial)) {
      serial = 1
      while (used(serial)) serial++
    }
    serials.set(`${nodeId}#${serial}`, 1)
    const id = makeId()
    instances[id] = { id, familyId: node.familyId, nodeId, serial, placement: 'room', roomId: item.roomId, roomLabel: item.roomLabel, ...(item.position ? { position: item.position } : {}) }
  }
  return { ...state, instances }
}
