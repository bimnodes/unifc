// The background plans a project remembers. The journey writes, in the description of the document
// reference of a PDF or DXF, how it lies on its floor ("unifc:attachment plan page=2 scale=0.001 x=1.5 y=0.3");
// the floor is the storey the reference is associated with (IfcRelAssociatesDocument). The file itself is
// never inside the IFC, so a reopened project knows where each plan goes but has to be given the file again.

import { str } from './ifcNative.ts'
import { decodeForReading } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'

export const PLAN_MARK = 'unifc:attachment plan'

export interface PlanRef {
  // Id of the document reference in the file (tells two plans with the same file name apart)
  id: string
  // File name of the plan
  name: string
  levelName: string
  // Elevation of its floor, in metres (the journey writes metres)
  elevation: number
  page: number | null
  scale: number
  offset: { x: number; y: number }
}

// What goes in the description of the reference
export function planDescription(plan: { page: number | null; scale: number; offset: { x: number; y: number } }): string {
  const number = (value: number) => String(Number(value.toFixed(6)))
  return `${PLAN_MARK} page=${plan.page ?? ''} scale=${number(plan.scale)} x=${number(plan.offset.x)} y=${number(plan.offset.y)}`
}

function parse(description: string): Pick<PlanRef, 'page' | 'scale' | 'offset'> | null {
  if (!description.startsWith(PLAN_MARK)) return null
  const value = (key: string) => new RegExp(`${key}=(\\S*)`).exec(description)?.[1] ?? ''

  const scale = Number.parseFloat(value('scale'))
  const x = Number.parseFloat(value('x'))
  const y = Number.parseFloat(value('y'))
  const page = Number.parseInt(value('page'), 10)
  if (!(Number.isFinite(scale) && scale > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null

  return { page: Number.isInteger(page) && page >= 1 ? page : null, scale, offset: { x, y } }
}

export function readPlanRefs(bytes: Uint8Array): PlanRef[] {
  return readPlanRefsFromText(decodeForReading(bytes))
}

export function readPlanRefsFromText(text: string): PlanRef[] {
  if (!text.includes(PLAN_MARK)) return []

  const storeys = new Map<string, { name: string; elevation: number }>()
  for (const { id, args } of entities(text, 'IFCBUILDINGSTOREY')) {
    const elevation = Number.parseFloat(args[9] ?? '')
    if (Number.isFinite(elevation)) storeys.set(id, { name: str(args[2]), elevation })
  }

  // Reference -> the floor it is associated with
  const floorOf = new Map<string, string>()
  for (const { args } of entities(text, 'IFCRELASSOCIATESDOCUMENT')) {
    const document = ref(args[5])
    const floor = refs(args[4]).find(id => storeys.has(id))
    if (document && floor) floorOf.set(document, floor)
  }

  const plans: PlanRef[] = []
  for (const { id, args } of entities(text, 'IFCDOCUMENTREFERENCE')) {
    const placement = parse(str(args[3]))
    const floor = storeys.get(floorOf.get(id) ?? '')
    const name = str(args[2]) || str(args[0])
    if (placement && floor && name) plans.push({ id, name, levelName: floor.name, elevation: floor.elevation, ...placement })
  }

  return plans
}
