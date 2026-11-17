// Reads and writes the view settings inside an IFC (STEP) file: what every set of views starts with, and the views
// the user changed. One IfcPropertySet on the IfcProject; lengths are IfcLengthMeasure in metres with an explicit
// metre unit, so they mean the same whatever the project's unit assignment is.

import { decodeBytes, decodeForReading, encodeText } from './ifcSetup.ts'
import { bool, booleanOf, label, labelOf, numberOf, readPsetProperties, real, replacePset, type PsetProperty } from './ifcProjectPset.ts'
import {
  EMPTY_VIEW_CONFIG,
  STANDARD_VIEW_DEFAULTS,
  sameDefaults,
  type ViewConfig,
  type ViewDefaults,
  type ViewSettings,
} from './viewSettings.ts'

export const VIEWS_PSET = 'Pset_UniFC_ViewSettings'

const NAME = /^(Default|View)\.(.+)\.(CutHeight|BottomOffset|TopOffset|Scale|BaseLevel|TopLevel|Locked)$/

const FIELDS = ['CutHeight', 'BottomOffset', 'TopOffset', 'Scale', 'BaseLevel', 'TopLevel', 'Locked'] as const
type Field = (typeof FIELDS)[number]

export function readViewsFromText(text: string): ViewConfig {
  const found = readPsetProperties(text, VIEWS_PSET)
  if (found.size === 0) return { defaults: {}, views: {} }

  // Key (kind + id) -> the fields it has
  const entries = new Map<string, { kind: string; id: string; fields: Partial<Record<Field, string>> }>()
  for (const [name, typed] of found) {
    const match = NAME.exec(name)
    if (!match) continue
    const key = `${match[1]}.${match[2]}`
    const entry = entries.get(key) ?? { kind: match[1], id: match[2], fields: {} }
    entry.fields[match[3] as Field] = typed
    entries.set(key, entry)
  }

  const config: ViewConfig = { defaults: {}, views: {} }
  for (const { kind, id, fields } of entries.values()) {
    const scaleText = labelOf(fields.Scale)
    const scale = scaleText === null || scaleText === 'fit' ? null : Number(scaleText)
    const base: ViewDefaults = {
      cut: numberOf(fields.CutHeight) ?? STANDARD_VIEW_DEFAULTS.cut,
      bottomOffset: numberOf(fields.BottomOffset) ?? STANDARD_VIEW_DEFAULTS.bottomOffset,
      topOffset: numberOf(fields.TopOffset) ?? STANDARD_VIEW_DEFAULTS.topOffset,
      scale: scale !== null && Number.isFinite(scale) && scale > 0 ? scale : null,
    }

    if (kind === 'Default') config.defaults[id] = base
    else
      config.views[id] = { ...base, baseLevel: labelOf(fields.BaseLevel), topLevel: labelOf(fields.TopLevel), locked: booleanOf(fields.Locked) ?? false }
  }

  return config
}

export function readViews(bytes: Uint8Array): ViewConfig {
  try {
    return readViewsFromText(decodeForReading(bytes))
  } catch {
    return { ...EMPTY_VIEW_CONFIG }
  }
}

const metre = (add: (entity: string) => number) => add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')
const length = (name: string, value: number): PsetProperty => ({ name, value: real('IFCLENGTHMEASURE', value), unit: metre })

function propertiesOf(prefix: string, values: ViewDefaults): PsetProperty[] {
  return [
    length(`${prefix}.CutHeight`, values.cut),
    length(`${prefix}.BottomOffset`, values.bottomOffset),
    length(`${prefix}.TopOffset`, values.topOffset),
    { name: `${prefix}.Scale`, value: label(values.scale === null ? 'fit' : String(values.scale)) },
  ]
}

export function writeViewsText(source: string, config: ViewConfig, newGuid: () => string): string {
  const properties: PsetProperty[] = []

  // A set that still has the standard writes nothing: it is what a file without the set means anyway
  for (const [code, defaults] of Object.entries(config.defaults)) {
    if (!sameDefaults(defaults, STANDARD_VIEW_DEFAULTS)) properties.push(...propertiesOf(`Default.${code}`, defaults))
  }

  for (const [id, view] of Object.entries(config.views) as [string, ViewSettings][]) {
    properties.push(...propertiesOf(`View.${id}`, view))
    if (view.baseLevel) properties.push({ name: `View.${id}.BaseLevel`, value: label(view.baseLevel) })
    if (view.topLevel) properties.push({ name: `View.${id}.TopLevel`, value: label(view.topLevel) })
    properties.push({ name: `View.${id}.Locked`, value: bool(view.locked) })
  }

  return replacePset(source, VIEWS_PSET, properties, newGuid)
}

export function writeViews(bytes: Uint8Array, config: ViewConfig, newGuid: () => string): Uint8Array {
  return encodeText(writeViewsText(decodeBytes(bytes), config, newGuid))
}
