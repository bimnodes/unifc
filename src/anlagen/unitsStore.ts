// Einstellungen › Einheiten kept in this browser: the units chosen are there again when the file is opened another time, with nothing to choose again.
// Like the appearance (appearance.ts): a way of looking, not part of the structure; it is not written into the IFC and does not count as a change. The storage may be missing or full.
import { DEFAULT_UNITS, LENGTH_UNITS, type LengthUnit, type Units } from './units.ts'

export const UNITS_KEY = 'unifc-konzept-units'

const known = (value: unknown, fallback: LengthUnit): LengthUnit => ((LENGTH_UNITS as readonly unknown[]).includes(value) ? (value as LengthUnit) : fallback)

// What was kept, each unit that is unknown or missing replaced by its default
export function readUnits(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Units {
  try {
    const raw = JSON.parse(storage?.getItem(UNITS_KEY) ?? 'null') as Partial<Record<keyof Units, unknown>> | null
    return { height: known(raw?.height, DEFAULT_UNITS.height), altitude: known(raw?.altitude, DEFAULT_UNITS.altitude) }
  } catch {
    return DEFAULT_UNITS
  }
}

export function writeUnits(units: Units, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    storage?.setItem(UNITS_KEY, JSON.stringify(units))
  } catch {
    // no storage (private mode, full): the choice lasts until the page is closed
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}
