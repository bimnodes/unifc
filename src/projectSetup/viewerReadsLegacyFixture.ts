// P1-04f-1b · E4 — Herramienta de SOLO PRUEBA: COPIA CONGELADA de lo que `IFCViewer.tsx` de ecaf587 (PR #94) lee de los bytes del IFC cada vez que cambia su identidad
// (antes de E4): cada lector decodifica el archivo por su cuenta. Las líneas de referencia son 91 (`freshSrc`), 195-234 y 333-340 de ese archivo. No se importa desde
// producción y NO se debe «arreglar»: es el oráculo con el que se comparan, valor a valor, las lecturas actuales. Aquí también está el corpus de archivos.

import { createHash } from 'node:crypto'
import { lengthUnitToMetre } from '../newProject/linkedLevels.ts'
import { configKey } from './viewSettings.ts'
import { composeDeterministic, fixtureCases, legacyCompose } from './composeIfcFixture.ts'
import { CATALOG_SELECTION, legacyProject, withSeededRandom } from './ifcIdentityFixture.ts'
import { readCatalogSelection } from './ifcCatalog.ts'
import { readPlanRefs, readProjectId } from './ifcPlans.ts'
import { decodeBytes, decodeForReading, encodeText } from './ifcSetup.ts'
import { readStructure, type StructureNode } from './ifcStructure.ts'
import { readUnits, writeUnits } from './ifcUnits.ts'
import { readViews, writeViews } from './ifcViews.ts'
import { levelsOf } from './planSets.ts'
import { writeCatalog } from './ifcCatalogWrite.ts'

export interface LegacyReads {
  projectId: unknown
  planRefs: unknown
  fileViews: unknown
  levels: unknown
  structureLevels: unknown
  fileCatalog: unknown
  fileUnits: unknown
}

const outcome = <T>(fn: () => T): { value: T } | { error: string } => {
  try {
    return { value: fn() }
  } catch (error) {
    return { error: (error as Error).message }
  }
}

// What the viewer computes with `useMemo` on the bytes, in the order it declares them (projectId, planRefs, fileViews, levels, structureLevels, fileCatalog, fileUnits).
// Each value keeps its own result or its own error: an exception in one does not hide the others here (the viewer would stop at the first one that throws).
export function legacyViewerReads(ifcBytes: Uint8Array, hugeFile: boolean, structureBytes: Uint8Array = ifcBytes): LegacyReads {
  return {
    projectId: outcome(() => (hugeFile ? '' : readProjectId(ifcBytes))),
    planRefs: outcome(() => (hugeFile ? [] : readPlanRefs(ifcBytes))),
    fileViews: outcome(() => readViews(ifcBytes)),
    levels: outcome(() => levelsOf(readStructure(ifcBytes))),
    structureLevels: outcome(() => {
      const unit = lengthUnitToMetre(decodeForReading(structureBytes))
      const found: number[] = []
      const walk = (node: StructureNode) => {
        if (node.type === 'IFCBUILDINGSTOREY' && node.elevation !== null) found.push(node.elevation * unit)
        node.children.forEach(walk)
      }
      readStructure(structureBytes).forEach(walk)
      return { unit, elevations: found.sort((a, b) => a - b) }
    }),
    fileCatalog: outcome(() => readCatalogSelection(ifcBytes)),
    fileUnits: outcome(() => readUnits(ifcBytes)),
  }
}

// `freshSrc` (IFCViewer.tsx:90-92): what the origin baseline holds
export function legacyFreshSrcInputs(bytes: Uint8Array) {
  return {
    catalog: outcome(() => readCatalogSelection(bytes)),
    units: outcome(() => readUnits(bytes)),
    viewsKey: outcome(() => configKey(readViews(bytes))),
  }
}

export const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// ------------------------------------------------------------------------------------------------------------ corpus
const crlf = (text: string) => text.replace(/\n/g, '\r\n')
const oneLine = (text: string) => text.replace(/\n(?=#)/g, '')
const spaced = (text: string) => text.replace(/^#(\d+)=([A-Z0-9]+)\(/gm, '#$1 = $2 (')
const tabbed = (text: string) => text.replace(/^#(\d+)=([A-Z0-9]+)\(/gm, '#$1\t=\t$2\t(')
const lowercase = (text: string) => text.replace(/^(#\d+\s*=\s*)([A-Z0-9]+)/gm, (_m, head: string, type: string) => head + type.toLowerCase())

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function corrupt(text: string, random: () => number): string {
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]
  let out = text
  for (let n = 1 + Math.floor(random() * 4); n > 0; n--) {
    const rows = out.split('\n')
    const at = Math.floor(random() * rows.length)
    const kind = Math.floor(random() * 9)
    if (kind === 0) rows.splice(at, 1)
    else if (kind === 1) rows.splice(at, 0, rows[at])
    else if (kind === 2) rows[at] = rows[at].replace(';', '')
    else if (kind === 3) rows[at] = rows[at].replace(/'/, "''")
    else if (kind === 4) rows[at] = rows[at].replace(/#(\d+)/, (_m, id: string) => `#${Number(id) + pick([-1, 1, 100])}`)
    else if (kind === 5) rows[at] = rows[at].replace(/=/, pick([' = ', '\t=', '=\n']))
    else if (kind === 6) rows[at] = rows[at].replace(/\)/, pick([' )', ')\n', '))']))
    else if (kind === 7) rows[at] = pick(['', '  ', '\r', ';']) + rows[at]
    else rows[at] = rows[at].replace(/[A-Z]{6,}/, name => name.toLowerCase())
    out = rows.join('\n')
  }
  return out
}

export interface CorpusFile {
  name: string
  bytes: Uint8Array
}

const text = (bytes: Uint8Array) => decodeBytes(bytes)

// A project written with every group the viewer reads back: units, views (with special STEP strings), catalog and plan placements
function richProject(): Uint8Array {
  return withSeededRandom(20261122, () => {
    const base = legacyProject(CATALOG_SELECTION)
    let guid = 0
    const newGuid = () => `E${String(++guid).padStart(21, '0')}`
    let bytes = writeUnits(base, { length: 'ft', area: 'ft2', volume: 'l', angle: 'deg' }, newGuid)
    bytes = writeViews(
      bytes,
      {
        defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } },
        views: {
          '400|L1': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: null, baseLevel: "Ebene;1 ''x'' é", topLevel: 'Dach', locked: true },
          '410|L2': { cut: 0.9, bottomOffset: 0, topOffset: 0, scale: 50, baseLevel: null, topLevel: null, locked: false },
        },
      },
      newGuid
    )
    return writeCatalog(bytes, ['410.0.1', '430.4.3', '490.6.1'])
  })
}

export function corpus(): CorpusFile[] {
  const files: CorpusFile[] = []
  const add = (name: string, value: string | Uint8Array) => files.push({ name, bytes: typeof value === 'string' ? encodeText(value) : value })

  const rich = richProject()
  const richText = text(rich)
  add('rich', rich)
  add('legacy-project', legacyProject())
  // The 33 combinations of groups of F01 (every group written or not)
  for (const item of fixtureCases()) add(`f01/${item.name}`, composeDeterministic(legacyCompose, item.input).data)

  // IFC2X3, other layouts
  add('rich-ifc2x3', richText.replace("FILE_SCHEMA(('IFC4'))", "FILE_SCHEMA(('IFC2X3'))"))
  for (const [name, change] of Object.entries({ crlf, oneLine, spaced, tabbed, lowercase })) add(`rich-${name}`, change(richText))
  add('rich-crlf-oneline', crlf(oneLine(richText)))

  // special STEP strings in the set of views and in the groups, a unit and a view with a value that cannot be read
  add('views-garbled', richText.replace(/(IFCPROPERTYSINGLEVALUE\('Default\.400\.CutHeight',\$,IFCLENGTHMEASURE\()[^)]*/, '$1abc'))
  add('units-garbled', richText.replace(/(IFCPROPERTYSINGLEVALUE\('LengthUnit',\$,IFCLABEL\()'[^']*'/, "$1'zz'"))
  add('units-pset-without-properties', richText.replace(/(IFCPROPERTYSET\('[^']*',[^,]*,'Pset_UniFC_ProjectUnits',\$,)\([^;]*\)\);/, '$1$);'))
  add('views-semicolon-in-level', richText.replace('Ebene;1', 'Ebene;;1;'))
  add('duplicated-sets', richText.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `${(/^#\d+=IFCPROPERTYSET\([^\n]*'Pset_UniFC_ProjectUnits'[^\n]*$/m.exec(richText) ?? [''])[0]}\nENDSEC;`))

  // malformed and truncated
  add('empty', '')
  add('not-ifc', 'hello world')
  add('no-project', richText.replace(/IFCPROJECT\(/, 'IFCSOMETHING('))
  add('no-endsec', richText.replace(/ENDSEC;\s*END-ISO-10303-21;\s*$/, ''))
  for (const fraction of [0.15, 0.4, 0.7, 0.95]) add(`truncated-${fraction}`, richText.slice(0, Math.floor(richText.length * fraction)))
  const random = mulberry32(20261123)
  for (let i = 0; i < 120; i++) add(`corrupt-${i}`, corrupt(richText, random))
  // bytes the reading decoder remaps (0x80-0x9F) and bytes above 0xA0
  const wide = new Uint8Array(rich.length + 6)
  wide.set(rich)
  wide.set([0x80, 0x93, 0x9f, 0xe9, 0xff, 0x0a], rich.length)
  add('high-bytes', wide)
  return files
}

// Cuenta las decodificaciones REALES de más de 1 KiB (el decodificador de lectura es `TextDecoder('windows-1252')`; las de 1 byte son el remapeo de 0x80-0x9F)
export function countDecodes<T>(run: () => T): { result: T; decodes: number } {
  const original = TextDecoder.prototype.decode
  let decodes = 0
  TextDecoder.prototype.decode = function (this: TextDecoder, input?: AllowSharedBufferSource, options?: TextDecodeOptions) {
    if (input && (input as ArrayBufferView).byteLength > 1024) decodes++
    return original.call(this, input, options)
  }
  try {
    return { result: run(), decodes }
  } finally {
    TextDecoder.prototype.decode = original
  }
}

