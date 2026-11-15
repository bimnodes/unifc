// The floors of a linked IFC, as the list the journey starts from. Pure functions: the structure and
// the model's length unit go in, levels in metres come out.

import { decodeForReading } from '../projectSetup/ifcSetup.ts'
import { entities, ref, readStructureFromText, type Entity, type StructureNode } from '../projectSetup/ifcStructure.ts'
import { splitArgs } from '../projectSetup/stepText.ts'
import { DEFAULT_HEIGHT, type Level } from './levels.ts'

const PREFIX: Record<string, number> = {
  '.EXA.': 1e18, '.PETA.': 1e15, '.TERA.': 1e12, '.GIGA.': 1e9, '.MEGA.': 1e6, '.KILO.': 1e3, '.HECTO.': 1e2, '.DECA.': 10,
  '.DECI.': 0.1, '.CENTI.': 0.01, '.MILLI.': 0.001, '.MICRO.': 1e-6, '.NANO.': 1e-9, '.PICO.': 1e-12, '.FEMTO.': 1e-15, '.ATTO.': 1e-18,
}

const positive = (value: number) => (Number.isFinite(value) && value > 0 ? value : null)

// Metres in one unit of the model's length (1 when the file does not say, the IFC default)
export function lengthUnitToMetre(text: string): number {
  const byId = (type: string) => new Map(entities(text, type).map(entity => [entity.id, entity]))
  const assignments = entities(text, 'IFCUNITASSIGNMENT')
  if (assignments.length === 0) return 1

  const si = byId('IFCSIUNIT')
  const converted = byId('IFCCONVERSIONBASEDUNIT')
  const measures = byId('IFCMEASUREWITHUNIT')

  const siFactor = (unit: Entity): number | null =>
    unit.args[1] === '.LENGTHUNIT.' && unit.args[3] === '.METRE.' ? (unit.args[2] === '$' ? 1 : (PREFIX[unit.args[2]] ?? null)) : null

  const basedFactor = (unit: Entity): number | null => {
    if (unit.args[1] !== '.LENGTHUNIT.') return null
    const measure = measures.get(ref(unit.args[3]))
    if (!measure) return null

    // IFCLENGTHMEASURE(0.3048) in the unit named by the second argument
    const value = positive(Number.parseFloat(/\(\s*([^)]*)\)/.exec(measure.args[0] ?? '')?.[1] ?? ''))
    const base = si.get(ref(measure.args[1]))
    const baseFactor = base ? siFactor(base) : null
    return value !== null && baseFactor !== null ? value * baseFactor : null
  }

  // Only the unit assignments the project points at; the first one found when several exist
  for (const assignment of assignments) {
    for (const arg of splitArgs(assignment.args[0] ?? '')) {
      const id = ref(arg)
      const factor = si.has(id) ? siFactor(si.get(id) as Entity) : converted.has(id) ? basedFactor(converted.get(id) as Entity) : null
      if (factor !== null) return factor
    }
  }

  return 1
}

function storeys(nodes: StructureNode[]): StructureNode[] {
  return nodes.flatMap(node => [...(node.type === 'IFCBUILDINGSTOREY' ? [node] : []), ...storeys(node.children)])
}

const metres = (value: number) => Math.round(value * 10000) / 10000

// Floors highest first, in metres. A floor's height is the distance to the one above it, or the
// default for the top floor (and when two floors share a height). null: the model has no floors.
export function read(structure: StructureNode[], unitToMetre: number): Level[] | null {
  const unit = positive(unitToMetre) ?? 1
  const found = storeys(structure).filter(node => node.elevation !== null)
  if (found.length === 0) return null

  const sorted = found
    .map(node => ({ name: node.name.trim(), elevation: metres((node.elevation as number) * unit) }))
    .sort((a, b) => b.elevation - a.elevation)

  return sorted.map((level, i) => {
    const above = i > 0 ? sorted[i - 1].elevation - level.elevation : 0
    return { name: level.name || String(level.elevation), elevation: level.elevation, height: above > 0 ? metres(above) : DEFAULT_HEIGHT }
  })
}

// The floors of a linked IFC straight from its bytes (a huge file: the condensed reading of it)
export function readLinkedLevels(bytes: Uint8Array): Level[] | null {
  const text = decodeForReading(bytes)
  return read(readStructureFromText(text), lengthUnitToMetre(text))
}
