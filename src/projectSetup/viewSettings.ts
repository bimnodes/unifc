// Settings of a 2D floor plan view: the height range of the building that is drawn (like a view range in
// other BIM tools) and the drawing scale. A null level means "automatic".

import { parentId } from '../newProject/catalog/hlsk.ts'
import type { Level } from './planSets.ts'

export interface ViewSettings {
  // Metres above the base level where the building is cut
  cut: number
  // 1:N; null fits the model on screen
  scale: number | null
  // Level the range starts from; null: the level of the view
  baseLevel: string | null
  // Metres from the base level down (negative) or up
  bottomOffset: number
  // Level the range ends at; null: the next level above (3 m over the base one if there is none)
  topLevel: string | null
  topOffset: number
  // A locked view keeps these settings: nothing in its window can be changed until it is unlocked
  locked: boolean
}

// What a set of views (a main group of the cost catalog: 400, 410...) starts with. The base level is the level of
// each plan and the top level the next one, so those are not part of it.
export interface ViewDefaults {
  cut: number
  bottomOffset: number
  topOffset: number
  scale: number | null
}

// No offsets between levels, cut at 2 m
export const STANDARD_VIEW_DEFAULTS: ViewDefaults = { cut: 2, bottomOffset: 0, topOffset: 0, scale: null }

export const settingsFromDefaults = (defaults: ViewDefaults): ViewSettings => ({ ...defaults, baseLevel: null, topLevel: null, locked: false })

export const DEFAULT_VIEW_SETTINGS: ViewSettings = settingsFromDefaults(STANDARD_VIEW_DEFAULTS)

export const sameDefaults = (a: ViewDefaults, b: ViewDefaults) => a.cut === b.cut && a.bottomOffset === b.bottomOffset && a.topOffset === b.topOffset && a.scale === b.scale

export const sameSettings = (a: ViewSettings, b: ViewSettings) =>
  sameDefaults(a, b) && a.baseLevel === b.baseLevel && a.topLevel === b.topLevel && a.locked === b.locked

// The set a view belongs to: its id is "<set code>|<level or 3d>"
export const setCodeOf = (viewId: string) => viewId.split('|')[0]

// What the project remembers about its views
export interface ViewConfig {
  // What each set of views starts with (a set that is not here has the standard)
  defaults: Record<string, ViewDefaults>
  // Only the views the user changed: those keep their own settings whatever their set starts with
  views: Record<string, ViewSettings>
}

export const EMPTY_VIEW_CONFIG: ViewConfig = { defaults: {}, views: {} }

// What a cost group starts its views with: its own defaults, else its parent's, up to 400, else the standard
export function defaultsFor(defaults: Record<string, ViewDefaults>, groupId: string): ViewDefaults {
  for (let at: string | undefined = groupId; at; at = parentId(at)) {
    if (defaults[at]) return defaults[at]
  }
  return STANDARD_VIEW_DEFAULTS
}

// What a view uses: its own settings if the user changed them, otherwise those of its set
export function effectiveSettings(config: ViewConfig, viewId: string): ViewSettings {
  return config.views[viewId] ?? settingsFromDefaults(defaultsFor(config.defaults, setCodeOf(viewId)))
}

// The same content in a fixed order, to tell whether something changed
export function configKey(config: ViewConfig): string {
  const sorted = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  return JSON.stringify({ defaults: sorted(config.defaults), views: sorted(config.views) })
}

export interface ViewRange {
  base: Level
  // Elevations in metres of the two clipping planes
  bottom: number
  top: number
  // The cut plane asked for, and the highest the range may go (top level + offset), before the two are compared
  cut: number
  limit: number
  // The level the range ends at (null when there is none above: 3 m over the base is used)
  topLevel: Level | null
}

const MIN_THICKNESS = 0.05

export function viewRange(settings: ViewSettings, own: Level, levels: Level[]): ViewRange {
  const base = levels.find(level => level.name === settings.baseLevel) ?? own
  const bottom = base.elevation + settings.bottomOffset
  const above = levels.find(level => level.name === settings.topLevel) ?? levels.find(level => level.elevation > base.elevation + 1e-6)
  const limit = (above ? above.elevation : base.elevation + 3) + settings.topOffset
  const cut = base.elevation + settings.cut
  const top = Math.max(Math.min(cut, limit), bottom + MIN_THICKNESS)

  return { base, bottom, top, cut, limit, topLevel: above ?? null }
}
