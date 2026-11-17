// Reads and writes the project units inside an IFC (STEP) file, as text, like the setup values.
//
// One IfcPropertySet (UNITS_PSET) on the IfcProject holds one IfcPropertySingleValue(IfcLabel) per kind of
// quantity; its Unit attribute points at a real IFC unit entity (IfcSiUnit or IfcConversionBasedUnit).
// The unit assignment of the project, and with it the geometry, is not touched: only the units the project is
// shown and edited in.

import { decodeBytes, decodeForReading, encodeText } from './ifcSetup.ts'
import { label, labelOf, readPsetProperties, replacePset } from './ifcProjectPset.ts'
import { DEFAULT_UNITS, UNIT_DEFINITIONS, UNIT_KINDS, UNIT_PROPERTY, UNITS_PSET, addUnitEntities, type ProjectUnits } from './units.ts'

export function readUnitsFromText(text: string): ProjectUnits {
  const units = { ...DEFAULT_UNITS }
  const found = readPsetProperties(text, UNITS_PSET)

  for (const kind of UNIT_KINDS) {
    const value = labelOf(found.get(UNIT_PROPERTY[kind]))
    if (value && UNIT_DEFINITIONS[kind].some(unit => unit.id === value)) units[kind] = value
  }

  return units
}

export function readUnits(bytes: Uint8Array): ProjectUnits {
  try {
    return readUnitsFromText(decodeForReading(bytes))
  } catch {
    return { ...DEFAULT_UNITS }
  }
}

export function writeUnitsText(source: string, units: ProjectUnits, newGuid: () => string): string {
  return replacePset(
    source,
    UNITS_PSET,
    UNIT_KINDS.map(kind => ({ name: UNIT_PROPERTY[kind], value: label(units[kind]), unit: add => addUnitEntities(add, kind, units[kind]) })),
    newGuid
  )
}

export function writeUnits(bytes: Uint8Array, units: ProjectUnits, newGuid: () => string): Uint8Array {
  return encodeText(writeUnitsText(decodeBytes(bytes), units, newGuid))
}
