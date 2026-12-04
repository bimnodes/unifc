// The units the person sees and types lengths in (Einstellungen › Einheiten): the heights of the Ebenen and the altitude of the Gelände.
// Everything is kept in metres; a unit only changes how a value is written and read, so switching from one unit to another converts what is already there. Pure: no React, no storage.

export const METRIC_UNITS = ['mm', 'cm', 'm', 'km'] as const
export const IMPERIAL_UNITS = ['in', 'ft', 'yd', 'mi'] as const
export const LENGTH_UNITS = [...METRIC_UNITS, ...IMPERIAL_UNITS] as const
export type LengthUnit = (typeof LENGTH_UNITS)[number]

export interface Units {
  // The heights of the Ebenen (the «Kote» of each level)
  height: LengthUnit
  // The height above sea level of the Gelände
  altitude: LengthUnit
}

export const DEFAULT_UNITS: Units = { height: 'mm', altitude: 'm' }

// Millimetres in one of each unit (the inch, foot, yard and mile are defined as exactly these)
const TO_MM: Record<LengthUnit, number> = { mm: 1, cm: 10, m: 1000, km: 1_000_000, in: 25.4, ft: 304.8, yd: 914.4, mi: 1_609_344 }
// How many decimals are written: enough that a value typed there reads back the same, not more
const DECIMALS: Record<LengthUnit, number> = { mm: 2, cm: 3, m: 4, km: 6, in: 2, ft: 4, yd: 4, mi: 6 }

// What is kept: metres to a thousandth of a millimetre, so a value typed in inches or feet is not rounded to a whole millimetre
const keep = (millimetres: number) => Math.round(millimetres * 1000) / 1_000_000

// Metres to the value in a unit, as far as that unit writes it (never «-0»)
const inUnit = (metres: number, unit: LengthUnit) => Number(((metres * 1000) / TO_MM[unit]).toFixed(DECIMALS[unit])) + 0

// «3000», «300» or «9.8425» (a minus sign when below zero): what is put in a box to be typed over
export function plainLength(metres: number, unit: LengthUnit, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: DECIMALS[unit], useGrouping: false }).format(inUnit(metres, unit))
}

// «+3000 mm» / «−3500 mm»: the sign always written, the unit after it
export function formatHeight(metres: number, unit: LengthUnit, language: string): string {
  const value = inUnit(metres, unit)
  return `${value >= 0 ? '+' : '−'}${plainLength(Math.abs(metres), unit, language)} ${unit}`
}

// The units that can be written after a number: the symbols, and ' and " for feet and inches
const WRITTEN: Record<string, LengthUnit> = { mm: 'mm', cm: 'cm', m: 'm', km: 'km', in: 'in', ft: 'ft', yd: 'yd', mi: 'mi', "'": 'ft', '"': 'in' }

// What a person typed («3000», «-3,5», «+3000 mm», «3 m», «10 ft», «4"») as metres. A unit written after the number wins over the default one.
// `strict`: nothing but the number and its unit may be written; otherwise whatever follows is ignored («112.7 m üNN»). null when it does not start with a number.
export function parseLength(text: string, unit: LengthUnit, strict: boolean): number | null {
  const match = /^\s*([+\-−]?\d+(?:[.,]\d+)?)\s*(mm|cm|km|mi|m|in|ft|yd|'|")?(?![a-zäöüß\d.,])/i.exec(text)
  if (!match) return null
  if (strict && text.slice(match[0].length).trim() !== '') return null
  const written = match[2] ? WRITTEN[match[2].toLowerCase()] : unit
  const number = Number(match[1].replace('−', '-').replace(',', '.'))
  return keep(number * TO_MM[written])
}
