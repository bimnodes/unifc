// The rooms an instance can be placed in: the IfcSpace of the open file, or — when the file has none (a new project holds levels only) — a short demo list, labelled as such.
import type { StructureNode } from '../projectSetup/ifcStructure.ts'

export interface Room {
  id: string
  label: string
  storey: string
  demo: boolean
}

export const DEMO_ROOMS: Room[] = [
  { id: 'demo:ug-technik', label: 'UG / Technik', storey: 'UG', demo: true },
  { id: 'demo:ug-lager', label: 'UG / Lager', storey: 'UG', demo: true },
  { id: 'demo:eg-buero', label: 'EG / Büro', storey: 'EG', demo: true },
  { id: 'demo:og1-besprechung', label: '1.OG / Besprechung', storey: '1.OG', demo: true },
]

export function roomsOf(roots: StructureNode[]): Room[] {
  const found: Room[] = []
  const walk = (node: StructureNode, storey: string) => {
    const here = node.type === 'IFCBUILDINGSTOREY' ? node.name || storey : storey
    if (node.type === 'IFCSPACE') found.push({ id: `ifc:${node.id}`, label: `${storey ? `${storey} / ` : ''}${node.name || node.id}`, storey, demo: false })
    node.children.forEach(child => walk(child, here))
  }
  roots.forEach(root => walk(root, ''))
  return found.length > 0 ? found : DEMO_ROOMS
}

// The short key a level name stands for ("Erdgeschoss", "EG" and "Ground floor" are all "EG"), so the demo rooms find their level whatever it is called
export function levelKeyOf(name: string): string {
  const text = name.trim().toLowerCase()
  if (/^(ug|untergeschoss|keller|basement|sótano|sotano)/.test(text)) return 'UG'
  if (/^(eg|erdgeschoss|ground|planta baja|pb)/.test(text)) return 'EG'
  const upper = /^(\d+)\s*\.?\s*(og|obergeschoss|floor|planta|piso)/.exec(text)
  return upper ? `${upper[1]}.OG` : name.trim()
}
