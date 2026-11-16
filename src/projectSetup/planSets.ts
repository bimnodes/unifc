// The plan sets of a project, derived from its structure: group 400 (coordination) always exists, and
// every main group of the HLSK catalog (410, 420, 430...) that has at least one ticked line adds one more.
// Each set holds one 2D floor plan view per level, and one 3D view of the whole group.

import { CATALOG_TREE, leavesOf } from '../newProject/catalog/hlsk.ts'
import type { StructureNode } from './ifcStructure.ts'

export interface Level {
  name: string
  // Metres
  elevation: number
}

export type PlanView = { id: string; kind: '3d' } | { id: string; kind: 'plan'; level: Level }

export interface PlanSet {
  // '400', '410', ...
  code: string
  // DIN 276 name of an activated group; null for 400, which the UI names (coordination)
  name: string | null
  views: PlanView[]
}

// The storeys of the structure, lowest first
export function levelsOf(roots: StructureNode[]): Level[] {
  const found: Level[] = []
  const walk = (node: StructureNode) => {
    if (node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null) found.push({ name: node.name, elevation: node.elevation })
    node.children.forEach(walk)
  }
  roots.forEach(walk)
  return found.sort((a, b) => a.elevation - b.elevation)
}

export function planSets(catalog: string[], levels: Level[]): PlanSet[] {
  const ticked = new Set(catalog)
  const views = (code: string): PlanView[] => [
    ...levels.map((level, index): PlanView => ({ id: `${code}|L${index}`, kind: 'plan', level })),
    { id: `${code}|3d`, kind: '3d' },
  ]

  return [
    { code: '400', name: null, views: views('400') },
    ...CATALOG_TREE.children
      .filter(group => leavesOf(group.id).some(id => ticked.has(id)))
      .map(group => ({ code: group.code, name: group.name, views: views(group.code) })),
  ]
}
