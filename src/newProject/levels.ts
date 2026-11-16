// The building levels (floors) of a new project: from "n below, m above" to the list the IFC and the
// 3D preview use. Pure functions, no React, so they run under `node --test`.
//
// Order is always top to bottom. The ground floor is the anchor: elevation 0. A floor above the
// ground starts where the floors below it end; a basement ends where the one above it starts.

import type { Language } from '../hooks/useLanguage'

export interface Level {
  name: string
  // Metres above the ground floor (negative below it)
  elevation: number
  // Metres from this floor's elevation up to the next floor
  height: number
}

export type LevelKind = 'above' | 'ground' | 'below'

export const MAX_BELOW = 10
export const MAX_ABOVE = 50
export const DEFAULT_HEIGHT = 3

const NAMES: Record<Language, Record<LevelKind, (n: number) => string>> = {
  de: { above: n => `${n}. Obergeschoss`, ground: () => 'Erdgeschoss', below: n => `-${n}. Untergeschoss` },
  en: { above: n => `${n}. Floor`, ground: () => 'Ground floor', below: n => `-${n}. Basement` },
  es: { above: n => `${n}. Planta`, ground: () => 'Planta baja', below: n => `-${n}. Sótano` },
}

// n is 1 for the first floor above or below the ground floor (ignored for the ground floor)
export function levelName(language: Language, kind: LevelKind, n: number): string {
  return NAMES[language][kind](n)
}

function limit(value: number, max: number): number {
  return Number.isNaN(value) ? 0 : Math.min(max, Math.max(0, Math.floor(value)))
}

// A height that is not a positive number would collapse or break the elevations
const safeHeight = (height: number): number => (Number.isFinite(height) && height > 0 ? height : DEFAULT_HEIGHT)

export function build(below: number, above: number, language: Language, height = DEFAULT_HEIGHT): Level[] {
  const levels: Level[] = []
  height = safeHeight(height)

  for (let n = limit(above, MAX_ABOVE); n >= 1; n--) levels.push({ name: levelName(language, 'above', n), elevation: 0, height })
  const ground = levels.length
  levels.push({ name: levelName(language, 'ground', 0), elevation: 0, height })
  for (let n = 1; n <= limit(below, MAX_BELOW); n++) levels.push({ name: levelName(language, 'below', n), elevation: 0, height })

  return anchored(levels, ground)
}

// Elevations follow the heights, anchored on the ground floor (the one at elevation 0). A list with
// no floor at 0 (levels taken from another model) is returned as it is.
export function recompute(levels: Level[]): Level[] {
  const ground = levels.findIndex(level => level.elevation === 0)
  return ground < 0 ? levels : anchored(levels, ground)
}

// Elevations of every floor from the heights, with the floor at index `ground` at elevation 0
function anchored(levels: Level[], ground: number): Level[] {
  const result = levels.map(level => ({ ...level, height: safeHeight(level.height) }))

  let elevation = 0
  for (let i = ground - 1; i >= 0; i--) {
    elevation += result[i + 1].height
    result[i].elevation = elevation
  }

  elevation = 0
  for (let i = ground + 1; i < result.length; i++) {
    elevation -= result[i].height
    result[i].elevation = elevation
  }

  return result
}

// Moves one floor to a new elevation, keeping every other floor where it is: the heights of this floor
// and of the one below it absorb the change. null when the move is not possible: the ground floor
// is the anchor, and a floor has to stay strictly between its neighbours.
export function setElevation(levels: Level[], index: number, elevation: number): Level[] | null {
  const level = levels[index]
  if (!level || !Number.isFinite(elevation)) return null
  if (level.elevation === 0 && levels.findIndex(other => other.elevation === 0) === index) return null

  const above = levels[index - 1]
  const below = levels[index + 1]
  if ((above && elevation >= above.elevation) || (below && elevation <= below.elevation)) return null

  const next = levels.map(item => ({ ...item }))
  next[index].elevation = elevation
  if (above) next[index].height = above.elevation - elevation
  if (below) next[index + 1].height = elevation - below.elevation
  return recompute(next)
}

// Changes the counters without touching what the user edited: floors are only added or removed at
// the two ends (top and bottom), never in the middle.
export function resize(current: Level[], below: number, above: number, language: Language, height = DEFAULT_HEIGHT): Level[] {
  const ground = current.findIndex(level => level.elevation === 0)
  if (ground < 0) return build(below, above, language, height)
  height = safeHeight(height)

  const wantAbove = limit(above, MAX_ABOVE)
  const wantBelow = limit(below, MAX_BELOW)
  const haveAbove = ground
  const haveBelow = current.length - ground - 1

  const keptAbove = current.slice(Math.max(0, haveAbove - wantAbove), ground)
  const keptBelow = current.slice(ground + 1, ground + 1 + Math.min(haveBelow, wantBelow))

  const addedAbove: Level[] = []
  for (let n = wantAbove; n > keptAbove.length; n--) addedAbove.push({ name: levelName(language, 'above', n), elevation: 0, height })

  const addedBelow: Level[] = []
  for (let n = keptBelow.length + 1; n <= wantBelow; n++) addedBelow.push({ name: levelName(language, 'below', n), elevation: 0, height })

  const next = [...addedAbove, ...keptAbove, current[ground], ...keptBelow, ...addedBelow]
  return anchored(next, addedAbove.length + keptAbove.length)
}
