// Project units (Projekteinheiten): the unit each kind of quantity is shown in, everywhere in the app.
// Values in the app are always SI (metres, square metres...); a unit only decides how they are written and read.
// Each unit maps to a real IFC unit entity (IfcSiUnit, or IfcConversionBasedUnit for inch, foot, degree...).

export type UnitKind = 'length' | 'area' | 'volume' | 'angle'

export type ProjectUnits = Record<UnitKind, string>

interface UnitDefinition {
  id: string
  // Short text shown next to values
  symbol: string
  // How many SI units (m, m², m³, rad) make one of it
  factor: number
}

export const UNIT_DEFINITIONS: Record<UnitKind, readonly UnitDefinition[]> = {
  length: [
    { id: 'mm', symbol: 'mm', factor: 0.001 },
    { id: 'cm', symbol: 'cm', factor: 0.01 },
    { id: 'm', symbol: 'm', factor: 1 },
    { id: 'in', symbol: 'in', factor: 0.0254 },
    { id: 'ft', symbol: 'ft', factor: 0.3048 },
  ],
  area: [
    { id: 'm2', symbol: 'm²', factor: 1 },
    { id: 'ft2', symbol: 'ft²', factor: 0.09290304 },
  ],
  volume: [
    { id: 'm3', symbol: 'm³', factor: 1 },
    { id: 'l', symbol: 'l', factor: 0.001 },
    { id: 'ft3', symbol: 'ft³', factor: 0.028316846592 },
  ],
  angle: [
    { id: 'deg', symbol: '°', factor: Math.PI / 180 },
    { id: 'rad', symbol: 'rad', factor: 1 },
  ],
}

export const UNIT_KINDS = Object.keys(UNIT_DEFINITIONS) as UnitKind[]

// Millimetres, like the drawings of the field
export const DEFAULT_UNITS: ProjectUnits = { length: 'mm', area: 'm2', volume: 'm3', angle: 'deg' }

// The property set that keeps them in the IFC file, and one property per kind (IfcLabel with the unit id,
// its Unit attribute pointing at the IFC unit entity)
export const UNITS_PSET = 'Pset_UniFC_ProjectUnits'
export const UNIT_PROPERTY: Record<UnitKind, string> = { length: 'LengthUnit', area: 'AreaUnit', volume: 'VolumeUnit', angle: 'AngleUnit' }

export function unitOf(units: ProjectUnits, kind: UnitKind): UnitDefinition {
  const list = UNIT_DEFINITIONS[kind]
  return list.find(unit => unit.id === units[kind]) ?? list.find(unit => unit.id === DEFAULT_UNITS[kind])!
}

export const sameUnits = (a: ProjectUnits, b: ProjectUnits) => UNIT_KINDS.every(kind => a[kind] === b[kind])

const ROUND = 1e3

// SI value -> text in the unit, without trailing zeros and with the decimal sign of the language
export function formatUnit(value: number, units: ProjectUnits, kind: UnitKind): string {
  const shown = Math.round((value / unitOf(units, kind).factor) * ROUND) / ROUND
  return String(shown)
}

// Text typed by the user (in the unit) -> SI value; null when it is not a number
export function parseUnit(text: string, units: ProjectUnits, kind: UnitKind): number | null {
  const number = Number.parseFloat(text.replace(',', '.'))
  return Number.isFinite(number) ? number * unitOf(units, kind).factor : null
}

// IFC entities of one unit: `add` writes one statement and returns its number; the result is the unit entity
export function addUnitEntities(add: (entity: string) => number, kind: UnitKind, id: string): number {
  const si = (type: string, prefix: string, name: string) => add(`IFCSIUNIT(*,.${type}.,${prefix},.${name}.)`)
  const based = (type: string, exponents: string, name: string, measure: string, factor: string, base: number) => {
    const dimensions = add(`IFCDIMENSIONALEXPONENTS(${exponents})`)
    const withUnit = add(`IFCMEASUREWITHUNIT(${measure}(${factor}),#${base})`)
    return add(`IFCCONVERSIONBASEDUNIT(#${dimensions},.${type}.,'${name}',#${withUnit})`)
  }

  if (kind === 'length') {
    if (id === 'mm') return si('LENGTHUNIT', '.MILLI.', 'METRE')
    if (id === 'cm') return si('LENGTHUNIT', '.CENTI.', 'METRE')
    if (id === 'm') return si('LENGTHUNIT', '$', 'METRE')
    const metre = si('LENGTHUNIT', '$', 'METRE')
    return id === 'in' ? based('LENGTHUNIT', '1,0,0,0,0,0,0', 'INCH', 'IFCLENGTHMEASURE', '0.0254', metre) : based('LENGTHUNIT', '1,0,0,0,0,0,0', 'FOOT', 'IFCLENGTHMEASURE', '0.3048', metre)
  }

  if (kind === 'area') {
    const square = si('AREAUNIT', '$', 'SQUARE_METRE')
    return id === 'ft2' ? based('AREAUNIT', '2,0,0,0,0,0,0', 'SQUARE FOOT', 'IFCAREAMEASURE', '0.09290304', square) : square
  }

  if (kind === 'volume') {
    const cubic = si('VOLUMEUNIT', '$', 'CUBIC_METRE')
    if (id === 'l') return based('VOLUMEUNIT', '3,0,0,0,0,0,0', 'LITRE', 'IFCVOLUMEMEASURE', '0.001', cubic)
    return id === 'ft3' ? based('VOLUMEUNIT', '3,0,0,0,0,0,0', 'CUBIC FOOT', 'IFCVOLUMEMEASURE', '0.028316846592', cubic) : cubic
  }

  const radian = si('PLANEANGLEUNIT', '$', 'RADIAN')
  return id === 'deg' ? based('PLANEANGLEUNIT', '0,0,0,0,0,0,0', 'DEGREE', 'IFCPLANEANGLEMEASURE', '0.01745329252', radian) : radian
}
