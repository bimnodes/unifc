import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { FULL_VALUES, frozenProject } from './composeIfcFixture.ts'
import { label, bool, real, replacePset, type PsetProperty } from './ifcProjectPset.ts'
import { decodeBytes, writeSetupText, type SetupValues } from './ifcSetup.ts'
import { writeUnitsText } from './ifcUnits.ts'
import { writeViewsText } from './ifcViews.ts'
import { blindGuids, legacyReplacePset, legacyWriteSetupText } from './ifcWritersLegacyFixture.ts'
import { DEFAULT_UNITS, UNIT_KINDS, UNIT_PROPERTY, UNITS_PSET, addUnitEntities, type ProjectUnits } from './units.ts'
import { STANDARD_VIEW_DEFAULTS, type ViewConfig } from './viewSettings.ts'
// @ts-expect-error the generator is a plain script with no types
import { smallIfc } from '../../scripts/e2e/fixtures/make.mjs'

// P1-04f-1b · O1 — CARACTERIZACIÓN de los escritores que quitan un conjunto anterior (removeOld/replacePset y writeSetupText), escrita ANTES de optimizarlos.
// Tres capas: (1) hashes dorados de la salida de los escritores de 8e081e7 sobre un corpus fijo (documentos × secuencias de guardados), con la fuente de GlobalId
// inyectada y determinista; (2) comparación byte a byte con la copia congelada (ifcWritersLegacyFixture.ts) sobre el mismo corpus; (3) la misma comparación sobre
// archivos corrompidos al azar (semilla fija). Si un hash dorado cambia, el guardado IFC cambió: no es una actualización de «snapshot», es una regresión.
// Regenerar los dorados solo para añadir casos nuevos: O1_WRITE_GOLDEN=1 node --test src/projectSetup/o1Writers.test.ts (nunca para «arreglar» un cambio).

const GOLDEN_URL = new URL('./o1Golden.json', import.meta.url)
const sha = (text: string) => createHash('sha256').update(text, 'latin1').digest('hex')

// ------------------------------------------------------------------------------------------------------------ operaciones
type Op = { kind: 'setup'; values: SetupValues } | { kind: 'units'; units: ProjectUnits } | { kind: 'views'; config: ViewConfig }
type Impl = 'current' | 'legacy'

const counter = (prefix: string) => {
  let n = 0
  return () => `${prefix}${String(++n).padStart(21, '0')}`
}

// Las propiedades de unidades y de vistas, tal como las construyen ifcUnits.ts e ifcViews.ts (copiadas para poder pasarlas al escritor congelado)
function unitProps(units: ProjectUnits): PsetProperty[] {
  return UNIT_KINDS.map(kind => ({ name: UNIT_PROPERTY[kind], value: label(units[kind]), unit: add => addUnitEntities(add, kind, units[kind]) }))
}
const metre = (add: (entity: string) => number) => add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')
const length = (name: string, value: number): PsetProperty => ({ name, value: real('IFCLENGTHMEASURE', value), unit: metre })
const viewProps = (prefix: string, v: { cut: number; bottomOffset: number; topOffset: number; scale: number | null }): PsetProperty[] => [
  length(`${prefix}.CutHeight`, v.cut),
  length(`${prefix}.BottomOffset`, v.bottomOffset),
  length(`${prefix}.TopOffset`, v.topOffset),
  { name: `${prefix}.Scale`, value: label(v.scale === null ? 'fit' : String(v.scale)) },
]
function viewsProperties(config: ViewConfig): PsetProperty[] {
  const properties: PsetProperty[] = []
  for (const [code, d] of Object.entries(config.defaults)) {
    if (JSON.stringify(d) !== JSON.stringify(STANDARD_VIEW_DEFAULTS)) properties.push(...viewProps(`Default.${code}`, d))
  }
  for (const [id, view] of Object.entries(config.views)) {
    properties.push(...viewProps(`View.${id}`, view))
    if (view.baseLevel) properties.push({ name: `View.${id}.BaseLevel`, value: label(view.baseLevel) })
    if (view.topLevel) properties.push({ name: `View.${id}.TopLevel`, value: label(view.topLevel) })
    properties.push({ name: `View.${id}.Locked`, value: bool(view.locked) })
  }
  return properties
}

function apply(text: string, op: Op, impl: Impl, guid: () => string): string {
  return blindGuids(applyRaw(text, op, impl, guid))
}
function applyRaw(text: string, op: Op, impl: Impl, guid: () => string): string {
  if (impl === 'current') {
    if (op.kind === 'setup') return writeSetupText(text, op.values, guid)
    if (op.kind === 'units') return writeUnitsText(text, op.units, guid)
    return writeViewsText(text, op.config, guid)
  }
  if (op.kind === 'setup') return legacyWriteSetupText(text, op.values, guid)
  if (op.kind === 'units') return legacyReplacePset(text, UNITS_PSET, unitProps(op.units), guid)
  return legacyReplacePset(text, 'Pset_UniFC_ViewSettings', viewsProperties(op.config), guid)
}

// Salida de cada paso (hash), o `ERR:<mensaje>` y el texto se queda como estaba
function runSequence(doc: string, ops: Op[], impl: Impl): { steps: string[]; final: string } {
  const guid = counter('G')
  let text = doc
  const steps: string[] = []
  for (const op of ops) {
    try {
      text = apply(text, op, impl, guid)
      steps.push(sha(text))
    } catch (error) {
      steps.push(`ERR:${(error as Error).message}`)
    }
  }
  return { steps, final: text }
}

// ------------------------------------------------------------------------------------------------------------ secuencias de guardados
const U1: ProjectUnits = { length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' }
const U2: ProjectUnits = { length: 'm', area: 'm2', volume: 'm3', angle: 'deg' }
const U3: ProjectUnits = { length: 'in', area: 'm2', volume: 'ft3', angle: 'deg' }
const V1: ViewConfig = {
  defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 }, '410': { cut: 1, bottomOffset: 0, topOffset: 0, scale: null } },
  views: { '400|L1': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: null, baseLevel: 'Erdgeschoss', topLevel: 'Dachgeschoss', locked: true } },
}
const V2: ViewConfig = { defaults: { '420': { cut: 3, bottomOffset: 0, topOffset: 0, scale: 50 } }, views: {} }
const V_EMPTY: ViewConfig = { defaults: {}, views: {} }
const V_STANDARD: ViewConfig = { defaults: { '410': STANDARD_VIEW_DEFAULTS }, views: {} }
const S_FULL: Op = { kind: 'setup', values: FULL_VALUES }
const S_ONE: Op = { kind: 'setup', values: { projectNumber: 'P-7' } }
const S_NONE: Op = { kind: 'setup', values: {} }
const u = (units: ProjectUnits): Op => ({ kind: 'units', units })
const v = (config: ViewConfig): Op => ({ kind: 'views', config })

const SEQUENCES: Record<string, Op[]> = {
  'first-save': [S_FULL, u(U1), v(V1)],
  'first-save-reversed': [v(V1), u(U1), S_FULL],
  'five-saves-rotating': [u(U1), u(U2), v(V1), u(U3), S_ONE, v(V2), u(U1)],
  'rewrite-same-twice': [u(U1), u(U1), v(V1), v(V1), S_FULL, S_FULL],
  'remove-views-and-setup': [S_FULL, u(U1), v(V1), v(V_EMPTY), v(V1), v(V_STANDARD), S_NONE, v(V1), S_ONE],
  'setup-repeated': [S_ONE, S_FULL, S_ONE, S_NONE, S_FULL],
}

// ------------------------------------------------------------------------------------------------------------ documentos
const generated = () => frozenProject()
const small = () => smallIfc({ unit: 'mm', levels: 3 }) as string

const IFC2X3 = (owner: string) => `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]'),'2;1');
FILE_NAME('a.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC2X3'));
ENDSEC;
DATA;
#1=IFCPERSON($,'X',$,$,$,$,$,$);
#2=IFCORGANIZATION($,'Org',$,$,$);
#3=IFCPERSONANDORGANIZATION(#1,#2,$);
#4=IFCAPPLICATION(#2,'1','App','A');
#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,0);
#10=IFCPROJECT('0aaaaaaaaaaaaaaaaaaaaa',${owner},'P',$,$,$,$,(#20),#11);
#11=IFCUNITASSIGNMENT((#12));
#12=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);
#21=IFCAXIS2PLACEMENT3D(#22,$,$);
#22=IFCCARTESIANPOINT((0.,0.,0.));
#30=IFCSITE('0bbbbbbbbbbbbbbbbbbbbb',#5,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);
#31=IFCRELAGGREGATES('0ccccccccccccccccccccc',#5,$,$,#10,(#30));
ENDSEC;
END-ISO-10303-21;
`

const spaced = (text: string) => text.replace(/^#(\d+)=([A-Z0-9]+)\(/gm, '#$1 = $2 (')
const tabbed = (text: string) => text.replace(/^#(\d+)=([A-Z0-9]+)\(/gm, '#$1\t=\t$2\t(')
const lowercase = (text: string) => text.replace(/^(#\d+\s*=\s*)([A-Z0-9]+)/gm, (_m, head: string, type: string) => head + type.toLowerCase())
const crlf = (text: string) => text.replace(/\n/g, '\r\n')
const oneLine = (text: string) => text.replace(/\n(?=#)/g, '')
const blankLines = (text: string) => text.replace(/\n(?=#)/g, '\n\n  ')

const BASE_DOCS: Record<string, () => string> = {
  'generated-ifc4': () => decodeBytes(generated()),
  'small-ifc4': small,
  'ifc2x3-owner-history': () => IFC2X3('#5'),
  'ifc2x3-project-without-owner': () => IFC2X3('$'),
  'small-crlf': () => crlf(small()),
  'generated-crlf': () => crlf(decodeBytes(generated())),
  'small-spaced': () => spaced(small()),
  'small-tabbed': () => tabbed(small()),
  'small-lowercase': () => lowercase(small()),
  'small-one-line': () => oneLine(small()),
  'small-blank-lines': () => blankLines(small()),
  'ifc2x3-spaced-crlf': () => crlf(spaced(IFC2X3('#5'))),
  // errors that must stay errors
  'no-ifcproject': () => small().replace(/IFCPROJECT\(/, 'IFCSOMETHING('),
  'no-endsec': () => small().replace(/ENDSEC;\s*END-ISO-10303-21;\s*$/, ''),
  'empty-file': () => '',
  'project-weird-owner': () => small().replace(/(#1=IFCPROJECT\('[^']*',)\$/, '$1*'),
}

// El documento «ya guardado»: lo que escriben los escritores actuales (con la copia congelada) sobre cada base; sobre él se construyen las variantes
function written(base: string): string {
  const guid = counter('B')
  let text = base
  for (const op of [u(U1), v(V1), S_FULL]) {
    try {
      text = apply(text, op, 'legacy', guid)
    } catch {
      return base
    }
  }
  return text
}

const lines = (text: string) => text.split('\n')
const nextId = (text: string) => Math.max(...[...text.matchAll(/^\s*#(\d+)\s*=/gm)].map(match => Number(match[1])))
// Las líneas que los escritores añadieron (antes del último ENDSEC) de un texto ya guardado
function appended(text: string): { head: string; block: string[]; tail: string } {
  const end = text.lastIndexOf('ENDSEC;')
  const all = lines(text.slice(0, end))
  const first = all.findIndex(line => /Pset_UniFC|IFCPROPERTYSINGLEVALUE|IFCSIUNIT\(\*,\.(LENGTH|AREA|VOLUME|PLANEANGLE)UNIT\.,.*\);$/.test(line) && /^#(\d+)=/.test(line) && Number(/^#(\d+)/.exec(line)![1]) > 900)
  const at = first < 0 ? all.length : first
  return { head: all.slice(0, at).join('\n') + (at > 0 ? '\n' : ''), block: all.slice(at).filter(line => line.trim() !== ''), tail: text.slice(end) }
}
const shift = (line: string, by: number) => line.replace(/#(\d+)/g, (_m, id: string) => `#${Number(id) + by}`)
const rebuild = (parts: { head: string; tail: string }, block: string[]) => `${parts.head}${block.join('\n')}\n${parts.tail}`

// Variantes sobre un documento ya guardado; cada una devuelve el texto nuevo (o null si no aplica a esa base)
const VARIANTS: Record<string, (text: string) => string | null> = {
  none: text => text,
  // dos conjuntos completos con números nuevos y sus propias unidades
  'duplicate-sets-fresh-ids': text => {
    const parts = appended(text)
    if (parts.block.length === 0) return null
    const offset = nextId(text) + 1000
    return rebuild(parts, [...parts.block, ...parts.block.map(line => shift(line, offset))])
  },
  // el mismo bloque dos veces con los mismos números (sentencias idénticas)
  'duplicate-statements-same-ids': text => {
    const parts = appended(text)
    return parts.block.length === 0 ? null : rebuild(parts, [...parts.block, ...parts.block])
  },
  // un segundo conjunto con el mismo nombre que reutiliza las propiedades y las unidades del primero
  'second-set-shares-properties': text => {
    const set = /^(#(\d+)=IFCPROPERTYSET\('[^']*',[^,]*,'Pset_UniFC_ProjectUnits',\$,\(([^)]*)\)\);)$/m.exec(text)
    if (!set) return null
    const id = nextId(text) + 1
    const copy = `#${id}=IFCPROPERTYSET('0dddddddddddddddddddd1',$,'Pset_UniFC_ProjectUnits',$,(${set[3]}));\n#${id + 1}=IFCRELDEFINESBYPROPERTIES('0dddddddddddddddddddd2',$,$,$,(#10),#${id});\n`
    return text.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `${copy}ENDSEC;`)
  },
  // una entidad de unidad del conjunto referenciada además desde otro sitio (la asignación de unidades del proyecto y una cantidad)
  'unit-referenced-elsewhere': text => {
    const unit = /^#(\d+)=IFCSIUNIT\(\*,\.LENGTHUNIT\.,\.MILLI\.,\.METRE\.\);$/m.exec(text)
    const properties = [...text.matchAll(/^#(\d+)=IFCPROPERTYSINGLEVALUE\('LengthUnit',\$,[^,]*,#(\d+)\);$/gm)]
    const target = properties.length > 0 ? properties[properties.length - 1][2] : unit?.[1]
    if (!target) return null
    const id = nextId(text) + 1
    return text.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `#${id}=IFCQUANTITYLENGTH('Q',$,#${target},1.,$);\n#${id + 1}=IFCUNITASSIGNMENT((#${target}));\nENDSEC;`)
  },
  // la propiedad de un conjunto la referencia también otro conjunto con otro nombre (no se debe tocar el otro conjunto)
  'property-shared-with-other-set': text => {
    const property = /^#(\d+)=IFCPROPERTYSINGLEVALUE\('LengthUnit',/m.exec(text)
    if (!property) return null
    const id = nextId(text) + 1
    return text.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `#${id}=IFCPROPERTYSET('0eeeeeeeeeeeeeeeeeeee1',$,'Pset_Other',$,(#${property[1]}));\n#${id + 1}=IFCRELDEFINESBYPROPERTIES('0eeeeeeeeeeeeeeeeeeee2',$,$,$,(#10),#${id});\nENDSEC;`)
  },
  // las relaciones asociadas: con más objetos relacionados, con la referencia en otra posición y con espaciado distinto
  'relation-with-many-related': text => text.replace(/\(#(\d+)\),#(\d+)\);$/gm, '(#$1,#2),#$2);'),
  'relation-spaced': text => text.replace(/^(#\d+)=(IFCRELDEFINESBYPROPERTIES)\((.*)\);$/gm, '$1 = $2 ( $3 ) ;'),
  'relation-twice': text => text.replace(/^(#(\d+)=IFCRELDEFINESBYPROPERTIES\('[^']*',.*,#(\d+)\);)$/gm, (_m, whole: string) => `${whole}\n${whole.replace(/^#\d+/, `#${nextId(text) + 500}`)}`),
  'relation-removed': text => text.replace(/^#\d+=IFCRELDEFINESBYPROPERTIES\(.*\);\n/gm, ''),
  'relation-other-sets-untouched': text => text.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `#${nextId(text) + 1}=IFCRELDEFINESBYPROPERTIES('0fffffffffffffffffffff',$,$,$,(#10),#2);\nENDSEC;`),
  // sin propiedades o sin conjunto anterior
  'properties-removed': text => text.replace(/^#\d+=IFCPROPERTYSINGLEVALUE\(.*\);\n/gm, ''),
  'sets-removed': text => text.replace(/^#\d+=IFCPROPERTYSET\(.*\);\n/gm, ''),
  'units-removed': text => text.replace(/^#\d+=IFC(SIUNIT\(\*,\.(AREA|VOLUME|PLANEANGLE)UNIT|CONVERSIONBASEDUNIT|MEASUREWITHUNIT|DIMENSIONALEXPONENTS)\(.*\);\n/gm, ''),
  'set-without-property-list': text => text.replace(/(IFCPROPERTYSET\('[^']*',[^,]*,'Pset_UniFC_[A-Za-z]+',\$,)\([^;]*\)\);/g, '$1$);'),
  'set-list-across-lines': text => text.replace(/(IFCPROPERTYSET\('[^']*',[^,]*,'Pset_UniFC_[A-Za-z]+',\$,\()([^;]*)\)\);/g, (_m, head: string, list: string) => `${head}\n  ${list.split(',').join(',\n  ')}\n  ));`),
  'unit-pointing-nowhere': text => text.replace(/(IFCPROPERTYSINGLEVALUE\('AreaUnit',\$,[^,]*,)#\d+\);/, '$1#99999);'),
  // datos malformados
  'semicolon-inside-string': text => text.replace(/(IFCPROPERTYSINGLEVALUE\('LengthUnit',\$,IFCLABEL\(')/, "$1a;b"),
  'glued-statements': text => text.replace(/;\n(#\d+=IFC(?:PROPERTYSET|PROPERTYSINGLEVALUE))/g, ';$1'),
  'truncated-before-endsec': text => text.slice(0, Math.max(0, text.lastIndexOf('ENDSEC;') - 40)) + '\nENDSEC;\nEND-ISO-10303-21;\n',
  'unterminated-string': text => text.replace(/(IFCPROPERTYSINGLEVALUE\('AngleUnit',\$,IFCLABEL\(')/, "$1'x"),
  'property-id-reused-by-other-entity': text => text.replace(/^(#\d+=IFCSIUNIT\(\*,\.AREAUNIT\.,\$,\.SQUARE_METRE\.\);)$/m, (whole: string) => `${whole}\n${whole.replace(/^#\d+/, '#' + (/#(\d+)=IFCPROPERTYSINGLEVALUE\('Default/.exec(text)?.[1] ?? '1'))}`),
  'lowercase-written': text => lowercase(text),
  'crlf-written': text => crlf(text.replace(/\r\n/g, '\n')),
}

const EDITS: Op[] = [u(U2), v(V2), S_ONE, u(U3), v(V_EMPTY), v(V1), S_NONE, S_FULL]

function corpus(): Array<{ name: string; doc: string; sequences: string[] }> {
  const out: Array<{ name: string; doc: string; sequences: string[] }> = []
  for (const [name, make] of Object.entries(BASE_DOCS)) out.push({ name: `base/${name}`, doc: make(), sequences: Object.keys(SEQUENCES) })
  for (const name of ['generated-ifc4', 'small-ifc4', 'ifc2x3-owner-history', 'ifc2x3-project-without-owner', 'small-crlf', 'small-spaced', 'small-tabbed', 'small-one-line', 'small-blank-lines', 'ifc2x3-spaced-crlf']) {
    const saved = written(BASE_DOCS[name]())
    for (const [variant, change] of Object.entries(VARIANTS)) {
      const doc = change(saved)
      if (doc !== null) out.push({ name: `saved/${name}/${variant}`, doc, sequences: ['edits'] })
    }
  }
  return out
}

function runCorpusEntry(entry: { name: string; doc: string; sequences: string[] }, impl: Impl): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const sequence of entry.sequences) result[`${entry.name}#${sequence}`] = runSequence(entry.doc, sequence === 'edits' ? EDITS : SEQUENCES[sequence], impl).steps
  return result
}

// ------------------------------------------------------------------------------------------------------------ pruebas
test('O1 · el corpus es amplio y cubre errores, IFC2x3, IFC4 y formatos distintos', () => {
  const names = corpus().map(entry => entry.name)
  assert.ok(names.length > 200, `solo ${names.length} casos`)
  for (const part of ['ifc2x3-owner-history', 'small-crlf', 'small-one-line', 'no-ifcproject', 'duplicate-sets-fresh-ids', 'unit-referenced-elsewhere', 'relation-with-many-related', 'glued-statements']) {
    assert.ok(names.some(name => name.includes(part)), part)
  }
})

test('O1 · caracterización: la salida de los escritores coincide con los hashes dorados de 8e081e7', () => {
  const actual: Record<string, string[]> = {}
  for (const entry of corpus()) Object.assign(actual, runCorpusEntry(entry, 'current'))

  if (process.env.O1_WRITE_GOLDEN === '1') {
    writeFileSync(GOLDEN_URL, `${JSON.stringify(actual, null, 1)}\n`)
    return
  }
  const golden = JSON.parse(readFileSync(GOLDEN_URL, 'utf8')) as Record<string, string[]>
  delete golden['fuzz/400']
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(golden).sort())
  for (const key of Object.keys(golden)) assert.deepEqual(actual[key], golden[key], key)
})

test('O1 · byte a byte: los escritores actuales y la copia congelada dan lo mismo en todo el corpus (textos finales y errores)', () => {
  for (const entry of corpus()) {
    for (const sequence of entry.sequences) {
      const ops = sequence === 'edits' ? EDITS : SEQUENCES[sequence]
      const now = runSequence(entry.doc, ops, 'current')
      const before = runSequence(entry.doc, ops, 'legacy')
      assert.deepEqual(now.steps, before.steps, `${entry.name}#${sequence}`)
      assert.equal(now.final, before.final, `${entry.name}#${sequence}`)
    }
  }
})

test('O1 · el corpus bien formado: ninguna referencia nueva sin entidad, los GlobalId ajenos al conjunto no cambian, #id solo crece por lo escrito', () => {
  for (const name of ['generated-ifc4', 'small-ifc4', 'ifc2x3-owner-history', 'ifc2x3-project-without-owner', 'small-crlf']) {
    const base = BASE_DOCS[name]()
    const owned = (text: string) => new Set([...text.matchAll(/^#(\d+)\s*=/gm)].map(match => match[1]))
    const dangling = (text: string) => {
      const defined = owned(text)
      return [...new Set([...text.slice(text.indexOf('DATA;')).matchAll(/#(\d+)/g)].map(match => match[1]))].filter(id => !defined.has(id))
    }
    const guids = (text: string) => [...text.matchAll(/^#\d+\s*=\s*IFC(?!PROPERTYSET|RELDEFINESBYPROPERTIES)[A-Z]+\('([0-9A-Za-z_$]{22})'/gm)].map(match => match[1]).sort()
    const before = dangling(base).length
    let text = base
    let top = nextId(base)
    for (const [index, op] of [S_FULL, u(U1), v(V1), u(U2), v(V2), u(U3), S_ONE].entries()) {
      text = apply(text, op, 'current', counter(`K${index}`))
      assert.equal(dangling(text).length, before, `${name} step ${index}`)
      assert.deepEqual(guids(text), guids(base), `${name} step ${index}`)
      assert.ok(nextId(text) >= top - 0, `${name} step ${index}: #id`)
      top = Math.max(top, nextId(text))
    }
    // el recuento de conjuntos: uno de cada nombre
    for (const pset of ['Pset_UniFC_ProjectSetup', 'Pset_UniFC_ProjectUnits', 'Pset_UniFC_ViewSettings']) assert.equal(text.split(`'${pset}'`).length - 1, 1, `${name}: ${pset}`)
  }
})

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

// Corrompe un texto ya guardado con 1-4 mutaciones al azar
function corrupt(text: string, random: () => number): string {
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]
  let out = text
  for (let n = 1 + Math.floor(random() * 4); n > 0; n--) {
    const rows = lines(out)
    const at = Math.floor(random() * rows.length)
    const kind = Math.floor(random() * 11)
    if (kind === 0) rows.splice(at, 1)
    else if (kind === 1) rows.splice(at, 0, rows[at])
    else if (kind === 2) rows.splice(Math.floor(random() * rows.length), 0, rows.splice(at, 1)[0])
    else if (kind === 3) rows[at] = rows[at].replace(';', '')
    else if (kind === 4) rows[at] = rows[at].replace(/'/, "''")
    else if (kind === 5) rows[at] = rows[at].replace(/#(\d+)/, (_m, id: string) => `#${Number(id) + pick([-1, 1, 100])}`)
    else if (kind === 6) rows[at] = rows[at].replace(/=/, pick([' = ', '\t=', '=\n']))
    else if (kind === 7 && at + 1 < rows.length) rows.splice(at, 2, rows[at] + rows[at + 1])
    else if (kind === 8) rows[at] = rows[at].replace(/\)/, pick([' )', ')\n', '))']))
    else if (kind === 9) rows[at] = pick(['', '  ', '\r', '#1=IFCFOO($);;', ';']) + rows[at]
    else rows[at] = rows[at].replace(/[A-Z]{6,}/, name => name.toLowerCase())
    out = rows.join('\n')
  }
  return out
}

test('O1 · byte a byte sobre archivos corrompidos al azar (semilla fija): mismos textos y mismos errores', () => {
  const extra = process.env.O1_FUZZ_N !== undefined // a longer run with another seed: compared with the frozen copy only, no golden digest
  const random = mulberry32(extra ? Number(process.env.O1_FUZZ_SEED ?? 1) : 20261120)
  const bases = ['generated-ifc4', 'small-ifc4', 'ifc2x3-owner-history', 'small-spaced'].map(name => written(BASE_DOCS[name]()))
  const digest = createHash('sha256')
  let errors = 0
  for (let i = 0, total = extra ? Number(process.env.O1_FUZZ_N) : 400; i < total; i++) {
    const doc = corrupt(bases[i % bases.length], random)
    const now = runSequence(doc, EDITS, 'current')
    const before = runSequence(doc, EDITS, 'legacy')
    assert.deepEqual(now.steps, before.steps, `corrupted #${i}`)
    assert.equal(now.final, before.final, `corrupted #${i}`)
    digest.update(now.steps.join('|'))
    errors += now.steps.filter(step => step.startsWith('ERR:')).length
  }
  assert.ok(errors > 0, 'el azar debería producir también errores')
  if (extra) {
    // one line per run for scripts/o1-fuzz-trace.mjs: the digest of every outcome (equal to the frozen copy's, or the test would have failed above)
    console.log(`O1_FUZZ_RESULT ${JSON.stringify({ seed: Number(process.env.O1_FUZZ_SEED ?? 1), n: Number(process.env.O1_FUZZ_N), stepsWithError: errors, digest: digest.digest('hex') })}`)
    return
  }
  // el hash de todo el lote está fijado con el resto de dorados
  const golden = JSON.parse(readFileSync(GOLDEN_URL, 'utf8')) as Record<string, string[]>
  if (process.env.O1_WRITE_GOLDEN === '1') {
    golden['fuzz/400'] = [digest.digest('hex')]
    writeFileSync(GOLDEN_URL, `${JSON.stringify(golden, null, 1)}\n`)
    return
  }
  assert.deepEqual(golden['fuzz/400'], [digest.digest('hex')])
})

test('O1 · replacePset y su copia congelada: sin propiedades solo quita, y los errores son los mismos', () => {
  const doc = written(BASE_DOCS['small-ifc4']())
  const guid = counter('Z')
  assert.equal(replacePset(doc, UNITS_PSET, [], guid), legacyReplacePset(doc, UNITS_PSET, [], counter('Z')))
  assert.throws(() => replacePset('DATA;\nENDSEC;', UNITS_PSET, unitProps(DEFAULT_UNITS), guid), /No IfcProject found/)
  assert.throws(() => legacyReplacePset('DATA;\nENDSEC;', UNITS_PSET, unitProps(DEFAULT_UNITS), counter('Z')), /No IfcProject found/)
})

// Cuántos documentos del corpus necesitan el respaldo (la cadena antigua, que no ahorra memoria): una llamada a `replace` durante el guardado la delata. El corpus es deliberadamente
// hostil (muchos casos malformados): no es la frecuencia en archivos reales, que es 0 con los escritos por UniFC. O1_FALLBACK_REPORT=1 imprime el desglose.
test('O1 · frecuencia del respaldo en el corpus (y 0 en los documentos bien formados)', () => {
  const original = String.prototype.replace
  let calls = 0
  String.prototype.replace = function (this: string, ...args: Parameters<typeof original>) {
    calls++
    return original.apply(this, args)
  } as typeof original
  const rows: Record<string, { documents: number; fallback: number }> = {}
  try {
    for (const entry of corpus()) {
      const kind = entry.name.split('/').slice(entry.name.startsWith('base/') ? 0 : 2).join('/')
      for (const sequence of entry.sequences) {
        const ops = sequence === 'edits' ? EDITS : SEQUENCES[sequence]
        const guid = counter('F')
        let text = entry.doc
        for (const op of ops) {
          const before = calls
          try {
            text = apply(text, op, 'current', guid)
          } catch {
            // errors are compared elsewhere
          }
          const row = (rows[kind] ??= { documents: 0, fallback: 0 })
          row.documents++
          if (calls > before) row.fallback++
        }
      }
    }
  } finally {
    String.prototype.replace = original
  }
  if (process.env.O1_FALLBACK_REPORT === '1') console.log(`O1_FALLBACK ${JSON.stringify(rows)}`)
  // the well-formed saved documents (no variant) and the plain base documents never need the fallback, except the one-line base file (it has no line breaks)
  for (const kind of ['none', 'base/generated-ifc4', 'base/small-ifc4', 'base/ifc2x3-owner-history', 'base/ifc2x3-project-without-owner', 'base/small-crlf', 'base/small-spaced', 'base/small-tabbed', 'base/small-blank-lines']) {
    assert.equal(rows[kind]?.fallback ?? 0, 0, kind)
  }
  assert.ok(Object.values(rows).some(row => row.fallback > 0), 'some malformed variants must use the fallback')
})
