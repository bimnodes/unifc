import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newGuid } from '../ifcGuid.ts'
import { composeIfcBytes } from './composeIfc.ts'
import { frozenProject } from './composeIfcFixture.ts'
import { withSeededRandom } from './ifcIdentityFixture.ts'
import { readCatalogSelection } from './ifcCatalog.ts'
import { readPlanRefs, readProjectId, type PlanPlacement } from './ifcPlans.ts'
import { decodeBytes, encodeText, type SetupValues } from './ifcSetup.ts'
import { addStoreyText } from './ifcStructureWrite.ts'
import { readUnits } from './ifcUnits.ts'
import { readViews } from './ifcViews.ts'
import { adoptAfterSave, decideAfterWrite, groupsToCompose, makeSrc, originOf, renameAfterSave, sameCatalog, samePlans, type EditorGroups, type Physical, type Src } from './saveSession.ts'
import { DEFAULT_UNITS, type ProjectUnits } from './units.ts'
import { configKey, EMPTY_VIEW_CONFIG, type ViewConfig } from './viewSettings.ts'

// P1-04f-1b — S02-S05, S10, S14, S15, S19 (provisional), S21-S23 and S27 on the pure part of a save session. The model below does what IFCViewer does around a save, with the
// SAME functions (groupsToCompose, adoptAfterSave, decideAfterWrite, renameAfterSave); the oracle is the app's own readers over the file that was composed.

const BASE = frozenProject()
const CATALOGS = [['410.0.1', '430.4.3'], ['410.0.1'], ['420.0.0', '490.6.1'], []]
const UNITS_SET: ProjectUnits[] = [{ length: 'cm', area: 'ft2', volume: 'l', angle: 'rad' }, { length: 'm', area: 'm2', volume: 'm3', angle: 'deg' }, { length: 'ft', area: 'm2', volume: 'ft3', angle: 'deg' }]
const VIEWS_SET: ViewConfig[] = [
  { defaults: { '400': { cut: 1.5, bottomOffset: -0.2, topOffset: 0.1, scale: 100 } }, views: {} },
  { defaults: { '400': { cut: 1.1, bottomOffset: 0, topOffset: 0, scale: 50 }, '410': { cut: 0.9, bottomOffset: 0, topOffset: 0, scale: null } }, views: {} },
]

const catalogOf = (bytes: Uint8Array) => readCatalogSelection(bytes)
const originPlansOf = (bytes: Uint8Array): Record<string, PlanPlacement> => Object.fromEntries(readPlanRefs(bytes).map(ref => [ref.id, { page: ref.page, scale: ref.scale, offset: ref.offset }]))

class Editor {
  src: Src
  groups: EditorGroups
  setup: SetupValues = { projectNumber: 'P-0' }
  // The disk baselines (what the last written file holds)
  saved: { catalog: string[]; units: ProjectUnits; viewsKey: string; plans: Record<string, PlanPlacement>; setup: SetupValues }
  seed = 1
  guids: string[][] = []
  constructor(bytes = BASE) {
    this.src = makeSrc(bytes, { catalog: catalogOf(bytes), units: readUnits(bytes), viewsKey: configKey(readViews(bytes)) })
    this.groups = { catalog: catalogOf(bytes), units: readUnits(bytes), viewConfig: readViews(bytes), planChanges: {} }
    this.saved = { catalog: this.groups.catalog, units: this.groups.units, viewsKey: configKey(this.groups.viewConfig), plans: {}, setup: this.setup }
  }
  edit(group: 'catalog' | 'units' | 'views' | 'plans', n = 0) {
    if (group === 'catalog') this.groups = { ...this.groups, catalog: CATALOGS[n % CATALOGS.length] }
    if (group === 'units') this.groups = { ...this.groups, units: UNITS_SET[n % UNITS_SET.length] }
    if (group === 'views') this.groups = { ...this.groups, viewConfig: VIEWS_SET[n % VIEWS_SET.length] }
    if (group === 'plans') {
      const refs = readPlanRefs(this.src.bytes)
      this.groups = { ...this.groups, planChanges: Object.fromEntries(refs.map((ref, i) => [ref.id, { page: 3 + n, scale: 0.01 * (i + 1 + n), offset: { x: 5 + n, y: -2 } }])) }
    }
  }
  // The snapshot at the click and the composition from it
  start() {
    const snap = { src: this.src, setup: this.setup, groups: this.groups }
    const input = groupsToCompose(snap.groups, snap.src.origin, originPlansOf(snap.src.bytes))
    const seed = this.seed++
    const data = withSeededRandom(seed, () => composeIfcBytes({ ifcBytes: snap.src.bytes, values: snap.setup, ...input, newGuid }).data)
    return { snap, data, input }
  }
  // The end of a save: what the editor does with a physical result
  finish(job: ReturnType<Editor['start']>, physical: Physical = 'confirmed', current = true) {
    const decision = decideAfterWrite({ physical, current })
    if (!decision.clean) return decision
    this.saved = { catalog: job.snap.groups.catalog, units: job.snap.groups.units, viewsKey: configKey(job.snap.groups.viewConfig), plans: job.snap.groups.planChanges, setup: job.snap.setup }
    this.src = adoptAfterSave(this.src, { bytes: job.snap.src.bytes, origin: originOf(job.snap.groups) }, job.data)
    return decision
  }
  save() {
    const job = this.start()
    this.finish(job)
    return job.data
  }
  // The unsaved-work warning: what differs from what the last written file holds
  hasUnsaved() {
    return !sameCatalog(this.groups.catalog, this.saved.catalog) || configKey(this.groups.viewConfig) !== this.saved.viewsKey || JSON.stringify(this.groups.units) !== JSON.stringify(this.saved.units) || !samePlans(this.groups.planChanges, this.saved.plans) || this.src.bytes !== this.src.diskBytes || JSON.stringify(this.setup) !== JSON.stringify(this.saved.setup)
  }
}

// The oracle: what the app's readers find in the file is what the editor holds
function oracle(data: Uint8Array, editor: Editor, label: string) {
  assert.deepEqual(readUnits(data), editor.groups.units, `${label}: units`)
  assert.deepEqual([...catalogOf(data)].sort(), [...editor.groups.catalog].sort(), `${label}: catalog`)
  assert.equal(configKey(readViews(data)), configKey(editor.groups.viewConfig), `${label}: views`)
  for (const ref of readPlanRefs(data)) {
    const want = editor.groups.planChanges[ref.id]
    if (want) assert.deepEqual({ page: ref.page, scale: ref.scale, offset: ref.offset }, want, `${label}: plan ${ref.id}`)
  }
}

const GROUPS = ['catalog', 'units', 'views', 'plans'] as const

test('S01/S02 · dos guardados consecutivos cambiando grupos distintos: las 12 parejas ordenadas conservan lo del primero (oráculo)', () => {
  for (const first of GROUPS)
    for (const second of GROUPS) {
      if (first === second) continue
      const editor = new Editor()
      editor.edit(first, 0)
      oracle(editor.save(), editor, `${first}→${second} save 1`)
      editor.edit(second, 0)
      oracle(editor.save(), editor, `${first}→${second} save 2`)
    }
})

test('S03 · tres o más guardados: las 24 permutaciones de tres grupos y una cadena de cinco guardados alternando grupos', () => {
  const perms = (items: readonly string[], n: number): string[][] => (n === 0 ? [[]] : items.flatMap(item => perms(items.filter(x => x !== item), n - 1).map(rest => [item, ...rest])))
  for (const order of perms(GROUPS, 3)) {
    const editor = new Editor()
    for (const group of order) {
      editor.edit(group as (typeof GROUPS)[number], 0)
      oracle(editor.save(), editor, order.join('→'))
    }
  }
  const chain = new Editor()
  ;(['catalog', 'units', 'plans', 'views', 'catalog'] as const).forEach((group, i) => {
    chain.edit(group, i + 1)
    oracle(chain.save(), chain, `chain ${i + 1}`)
  })
})

test('S04 · las 15 combinaciones no vacías cambiadas en el primer guardado y otra combinación en el segundo conservan todo', () => {
  const subsets = Array.from({ length: 15 }, (_, i) => GROUPS.filter((_, bit) => (i + 1) & (1 << bit)))
  for (const a of subsets)
    for (const b of subsets) {
      const editor = new Editor()
      a.forEach(group => editor.edit(group, 0))
      oracle(editor.save(), editor, `${a} first`)
      b.forEach(group => editor.edit(group, 1))
      oracle(editor.save(), editor, `${a} then ${b}`)
    }
})

test('S05 · guardar un grupo, cambiar otro y volver a guardar; el MISMO grupo dos veces (gana el último valor); volver a un valor del origen se refleja', () => {
  const editor = new Editor()
  editor.edit('units', 0)
  oracle(editor.save(), editor, 'units cm')
  editor.edit('catalog', 1)
  oracle(editor.save(), editor, 'another group')
  editor.edit('units', 1)
  oracle(editor.save(), editor, 'units again: the last value wins')
  // Back to the value the ORIGINAL file had: it must be written (the previous save changed it), not left as the previous one
  editor.groups = { ...editor.groups, units: DEFAULT_UNITS }
  const data = editor.save()
  assert.deepEqual(readUnits(data), DEFAULT_UNITS)
  oracle(data, editor, 'back to the original value')
})

test('S10 · un guardado fallido no limpia ni adopta; el aviso sigue; el reintento incluye todo', () => {
  const editor = new Editor()
  editor.edit('units', 0)
  oracle(editor.save(), editor, 'save 1')
  editor.edit('catalog', 0)
  const failed = editor.start()
  const before = editor.src
  for (const physical of ['failed-create', 'failed-write', 'unknown-close', 'blocked-stale', 'blocked-uncertain', 'blocked-known'] as Physical[]) {
    const decision = editor.finish(failed, physical)
    assert.equal(decision.clean, false, physical)
    assert.equal(decision.adopt, false, physical)
    assert.equal(editor.src, before, `${physical}: the origin must not change`)
    assert.equal(editor.hasUnsaved(), true, `${physical}: the warning must stay`)
  }
  oracle(editor.save(), editor, 'retry')
  assert.equal(editor.hasUnsaved(), false)
})

test('S14/S15 · idempotencia y GlobalId: sin cambios entre guardados no crecen las entidades; los grupos no tocados conservan su GlobalId; el de IfcProject no cambia nunca', () => {
  const editor = new Editor()
  editor.edit('catalog', 0)
  editor.edit('units', 0)
  editor.edit('views', 0)
  editor.edit('plans', 0)
  const first = editor.save()
  const count = (bytes: Uint8Array) => decodeBytes(bytes).split('\n').filter(line => /^#\d+=/.test(line)).length
  const guids = (bytes: Uint8Array, kind: string) => decodeBytes(bytes).split('\n').filter(line => line.includes(`=${kind}(`)).map(line => /\('([^']{22})'/.exec(line)?.[1]).sort()
  const psetIds = (bytes: Uint8Array) => decodeBytes(bytes).split('\n').filter(line => /Pset_UniFC_(ProjectUnits|Views)/.test(line)).map(line => /\('([^']{22})'/.exec(line)?.[1])
  let last = first
  for (let i = 0; i < 12; i++) {
    editor.setup = { projectNumber: `P-${i}` }
    last = editor.save()
    assert.equal(count(last), count(first), `entities after save ${i + 2}`)
    assert.deepEqual(guids(last, 'IFCGROUP'), guids(first, 'IFCGROUP'), 'catalog group GlobalIds must not change when the catalog was not touched')
    assert.deepEqual(psetIds(last), psetIds(first), 'units/views property sets must keep their GlobalIds')
    assert.equal(readProjectId(last), readProjectId(BASE), 'IfcProject GlobalId')
  }
  // The GlobalIds of everything that is NOT one of the property sets or catalog groups a save writes (project, site, building, storeys and any other element) never change
  const own = /=(IFCPROPERTYSET|IFCPROPERTYSINGLEVALUE|IFCRELDEFINESBYPROPERTIES|IFCGROUP|IFCRELASSIGNSTOGROUP)\(/
  const modelGuids = (bytes: Uint8Array) => decodeBytes(bytes).split('\n').filter(line => /^#\d+=IFC/.test(line) && !own.test(line)).map(line => /\('([^']{22})'/.exec(line)?.[1]).filter(Boolean).sort()
  assert.ok(modelGuids(BASE).length > 3, 'the fixture has model entities with a GlobalId')
  assert.deepEqual(modelGuids(last), modelGuids(BASE), 'no GlobalId of the model changed after 13 saves')
  oracle(last, editor, 'after 13 saves')
})

test('S19 (provisional) · la entrada de composición de un guardado de archivo y la de una versión con el mismo estado dan los mismos bytes y el mismo oráculo', () => {
  const editor = new Editor()
  editor.edit('units', 0)
  editor.edit('catalog', 2)
  editor.save()
  editor.edit('views', 0)
  const forFile = groupsToCompose(editor.groups, editor.src.origin, originPlansOf(editor.src.bytes))
  const forVersion = groupsToCompose({ ...editor.groups }, { ...editor.src.origin }, originPlansOf(editor.src.bytes))
  assert.deepEqual(forFile, forVersion)
  const guid = () => 'G0000000000000000000A1'
  const a = withSeededRandom(9, () => composeIfcBytes({ ifcBytes: editor.src.bytes, values: editor.setup, ...forFile, newGuid: guid }).data)
  const b = withSeededRandom(9, () => composeIfcBytes({ ifcBytes: editor.src.bytes, values: editor.setup, ...forVersion, newGuid: guid }).data)
  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0)
  oracle(a, editor, 'the version input')
})

test('S21 · estructura durante la escritura: no se adopta sobre bytes más recientes; el nivel y los grupos sobreviven al guardado siguiente', () => {
  const editor = new Editor()
  editor.edit('units', 0)
  editor.edit('catalog', 0)
  const job = editor.start()
  // While the file is being written the person adds a level (the editor's bytes change)
  const withLevel = encodeText(addStoreyText(decodeBytes(editor.src.bytes), 'Dachterrasse', 12.5) as string)
  editor.src = { ...editor.src, bytes: withLevel }
  editor.finish(job)
  assert.equal(editor.src.bytes, withLevel, 'the newer bytes must not be replaced by what was written')
  assert.equal(editor.src.origin, job.snap.src.origin, 'the origin baseline must not move when nothing was adopted')
  assert.equal(editor.hasUnsaved(), true, 'the level added during the write is still unsaved')
  const next = editor.save()
  assert.ok(decodeBytes(next).includes('Dachterrasse'), 'the level')
  oracle(next, editor, 'groups after a save that did not adopt')
  assert.equal(editor.hasUnsaved(), false)
})

test('S22 · planos durante la escritura: la colocación editada después del snapshot sigue pendiente y el guardado siguiente lleva las dos', () => {
  const editor = new Editor()
  editor.edit('plans', 0)
  const job = editor.start()
  editor.edit('plans', 3)
  editor.finish(job)
  assert.equal(editor.hasUnsaved(), true, 'the placement edited during the write is pending')
  const next = editor.save()
  oracle(next, editor, 'plans')
  assert.equal(editor.hasUnsaved(), false)
})

test('S23 · el nombre de «Guardar como» solo se aplica si el campo no se tecleó desde el snapshot, y nunca se devuelve al panel el resto de valores del snapshot', () => {
  const snapshot = { projectName: 'Old', projectNumber: 'P-1' }
  const written = { ...snapshot, projectName: 'New' }
  assert.deepEqual(renameAfterSave({ ...snapshot, projectNumber: 'typed meanwhile' }, snapshot, written), { projectName: 'New', projectNumber: 'typed meanwhile' })
  assert.deepEqual(renameAfterSave({ projectName: 'typed name', projectNumber: 'P-1' }, snapshot, written), { projectName: 'typed name', projectNumber: 'P-1' })
  const same = { projectName: 'Old', projectNumber: 'x' }
  assert.equal(renameAfterSave(same, snapshot, snapshot), same, 'no rename: the panel object is untouched')
})

test('S27 · tabla de resultados de §4.2: escrito / adoptado / limpiado y mensaje para cada combinación, y ningún mensaje afirma una verificación inexistente', () => {
  const physicals: Physical[] = ['delivered', 'confirmed', 'failed-create', 'failed-write', 'unknown-close', 'blocked-stale', 'blocked-uncertain', 'blocked-known', 'cancelled']
  const expected: Record<string, { written: string; adopt: boolean; clean: boolean; notice: string | null }> = {
    delivered: { written: 'not-verifiable', adopt: true, clean: true, notice: null },
    confirmed: { written: 'yes', adopt: true, clean: true, notice: null },
    'failed-create': { written: 'not-recorded', adopt: false, clean: false, notice: 'saveFailed' },
    'failed-write': { written: 'not-recorded', adopt: false, clean: false, notice: 'saveFailed' },
    'unknown-close': { written: 'unknown', adopt: false, clean: false, notice: 'unconfirmed' },
    'blocked-stale': { written: 'not-recorded', adopt: false, clean: false, notice: 'blockedStale' },
    'blocked-uncertain': { written: 'not-recorded', adopt: false, clean: false, notice: 'blockedUncertain' },
    'blocked-known': { written: 'not-recorded', adopt: false, clean: false, notice: 'blockedKnown' },
    cancelled: { written: 'not-recorded', adopt: false, clean: false, notice: null },
  }
  for (const physical of physicals) {
    assert.deepEqual(decideAfterWrite({ physical, current: true }), expected[physical], physical)
    // P7: an obsolete operation is only «written»: nothing is adopted, cleared or said
    const old = decideAfterWrite({ physical, current: false })
    assert.deepEqual([old.adopt, old.clean, old.notice], [false, false, null], `${physical} obsolete`)
    assert.equal(old.written, expected[physical].written, `${physical} obsolete: the physical fact is kept`)
  }
  // An exception AFTER a completed write is not a write that never happened: written stays yes, it is adopted and cleared, and the message is the right one
  const post = decideAfterWrite({ physical: 'confirmed', current: true, postError: true })
  assert.deepEqual([post.written, post.adopt, post.clean, post.notice], ['yes', true, true, 'savedNotReopened'])
  // «written: yes» only for a confirmed close: nothing in the table claims the file was read back
  assert.deepEqual(physicals.filter(physical => decideAfterWrite({ physical, current: true }).written === 'yes'), ['confirmed'])
})

test('P1/P4 · una adopción solo se hace sobre el origen del snapshot; el origen del editor no cambia si otra edición lo cambió', () => {
  const editor = new Editor()
  const job = editor.start()
  const newer = { ...editor.src, bytes: encodeText(decodeBytes(editor.src.bytes) + ' ') }
  assert.equal(adoptAfterSave(newer, { bytes: job.snap.src.bytes, origin: originOf(job.snap.groups) }, job.data).bytes, newer.bytes)
  assert.equal(adoptAfterSave(editor.src, { bytes: job.snap.src.bytes, origin: originOf(job.snap.groups) }, job.data).bytes, job.data)
})

test('groupsToCompose · un catálogo vacío es un cambio, lo igual al origen no se compone y un plano igual al del origen no se reescribe', () => {
  const origin = { catalog: ['410.0.1'], units: DEFAULT_UNITS, viewsKey: configKey(EMPTY_VIEW_CONFIG) }
  const groups: EditorGroups = { catalog: [], units: DEFAULT_UNITS, viewConfig: EMPTY_VIEW_CONFIG, planChanges: { '12': { page: 1, scale: 1, offset: { x: 0, y: 0 } } } }
  assert.deepEqual(groupsToCompose(groups, origin, { '12': { page: 1, scale: 1, offset: { x: 0, y: 0 } } }), { catalog: [] })
  assert.deepEqual(Object.keys(groupsToCompose(groups, { ...origin, catalog: [] }, {})), ['plans'])
})
