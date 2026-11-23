// The background plans a project remembers. The journey writes, in the description of the document
// reference of a PDF or DXF, how it lies on its floor ("unifc:attachment plan page=2 scale=0.001 x=1.5 y=0.3");
// the floor is the storey the reference is associated with (IfcRelAssociatesDocument). The file itself is
// never inside the IFC, so a reopened project knows where each plan goes but has to be given the file again.

import { str } from './ifcNative.ts'
import { decodeBytes, decodeForReading, encodeText } from './ifcSetup.ts'
import { entities, ref, refs } from './ifcStructure.ts'

export const PLAN_MARK = 'unifc:attachment plan'

// D-C1: the exact bytes a plan reference expects, as the SHA-256 of the file, in the description after the placement ("... y=0.3 sha256=<64 hex>"). Together with the permanent Identification
// it says WHICH bytes of WHICH plan this IFC means; readers that do not know the token read the placement as before (every key is read by name).
const SHA_TOKEN = / sha256=([0-9a-f]{64})(?=\s|$)/
const SHA_ANY = / sha256=\S*/g
export const isPlanSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
// The valid hash a description carries, or '' (a malformed token is not a hash)
export const shaOfDescription = (description: string): string => SHA_TOKEN.exec(description)?.[1] ?? ''

export interface PlanRef {
  // Id of the document reference in the file (tells two plans with the same file name apart)
  id: string
  // Permanent Identification of the reference, written for plans created since P1-02; '' in older files
  identification: string
  // D-C1: the SHA-256 of the bytes this IFC expects for the plan, '' when it declares none (files written before D-C1: never associated by name or by Identification alone)
  sha256: string
  // File name of the plan
  name: string
  levelName: string
  // Elevation of its floor, in metres (the journey writes metres)
  elevation: number
  page: number | null
  scale: number
  offset: { x: number; y: number }
}

// What goes in the description of the reference. `sha256`, when given and valid, is written after the placement; an invalid value is never written.
export function planDescription(plan: { page: number | null; scale: number; offset: { x: number; y: number } }, sha256?: string): string {
  // Ten significant digits: a scale is small (metres per drawing unit), so decimals alone would cut it short
  const number = (value: number) => String(Number(value.toPrecision(10)))
  return `${PLAN_MARK} page=${plan.page ?? ''} scale=${number(plan.scale)} x=${number(plan.offset.x)} y=${number(plan.offset.y)}${isPlanSha(sha256) ? ` sha256=${sha256}` : ''}`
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
    if (placement && floor && name) plans.push({ id, identification: str(args[1]), sha256: shaOfDescription(str(args[3])), name, levelName: floor.name, elevation: floor.elevation, ...placement })
  }

  return plans
}

// GlobalId of the project: the same through every save, so it tells which project a plan file belongs to
export function readProjectId(bytes: Uint8Array): string {
  const text = decodeForReading(bytes)
  const at = text.indexOf('=IFCPROJECT(')
  return at < 0 ? '' : (/^'([^']*)'/.exec(text.slice(at + '=IFCPROJECT('.length, at + 80))?.[1] ?? '')
}

export interface PlanPlacement {
  page: number | null
  scale: number
  offset: { x: number; y: number }
}

// Writes new placements (scale, position, page) into the plan references, by the id readPlanRefs gave.
// The Identification (the second argument) is never touched, and the SHA-256 token of the description is carried over EXACTLY: editing the page, the scale or the position must not lose
// which bytes the reference expects (D-C1). A malformed token is not carried: it was never a hash.
export function writePlanPlacements(bytes: Uint8Array, changes: Record<string, PlanPlacement>): Uint8Array {
  let text = decodeBytes(bytes)
  let changed = false

  for (const [id, placement] of Object.entries(changes)) {
    if (!/^\d+$/.test(id)) continue
    // A STEP argument is a quoted text ('' inside stands for a quote) or $ (not given)
    const quoted = "(?:'(?:[^']|'')*'|[$])"
    const pattern = new RegExp(`(#${id}=IFCDOCUMENTREFERENCE[(]${quoted},${quoted},${quoted},)'(${PLAN_MARK}[^']*)'`)
    if (!pattern.test(text)) continue
    text = text.replace(pattern, (_all, head: string, old: string) => `${head}'${planDescription(placement, shaOfDescription(old))}'`)
    changed = true
  }

  return changed ? encodeText(text) : bytes
}

// D-C1: fixes WHICH bytes a plan reference expects (and, for a reference of an older file that has none, its permanent Identification). Only by an explicit action of the person: replacing the
// file of a reference, or confirming a legacy one. An Identification that already exists is never changed (it must stay stable); the placement of the description is kept as it is.
export interface PlanIdentityFix {
  sha256: string
  // Written only when the reference has no Identification yet ($ or empty)
  identification?: string
}
export function writePlanIdentity(bytes: Uint8Array, fixes: Record<string, PlanIdentityFix>): Uint8Array {
  let text = decodeBytes(bytes)
  let changed = false

  for (const [id, fix] of Object.entries(fixes)) {
    if (!/^\d+$/.test(id) || !isPlanSha(fix.sha256)) continue
    const quoted = "(?:'(?:[^']|'')*'|[$])"
    const pattern = new RegExp(`(#${id}=IFCDOCUMENTREFERENCE[(]${quoted},)(${quoted})(,${quoted},)'(${PLAN_MARK}[^']*)'`)
    if (!pattern.test(text)) continue
    text = text.replace(pattern, (_all, head: string, ident: string, middle: string, description: string) => {
      const current = ident === '$' || ident === "''"
      const next = current && typeof fix.identification === 'string' && /^[0-9A-Za-z_$]{22}$/.test(fix.identification) ? `'${fix.identification}'` : ident
      return `${head}${next}${middle}'${description.replace(SHA_ANY, '')} sha256=${fix.sha256}'`
    })
    changed = true
  }

  return changed ? encodeText(text) : bytes
}
