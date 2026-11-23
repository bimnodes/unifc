import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from './levels.ts'
import { DEFAULT_ABOVE, DEFAULT_BELOW, STEPS_WITH_FILES, STEPS_WITHOUT_FILES, DEFAULT_PLANNER, EMPTY_CONTACT, includedLevels, initialState, reduce, type JourneyEvent, type JourneyState } from './journeyState.ts'

const run = (events: JourneyEvent[], state: JourneyState = initialState('de')) => events.reduce(reduce, state)
const named = (name = 'Casa') => run([{ type: 'set', field: 'name', value: name }])
const file = (name: string) => ({ name })
// D-C1: a plan carries the permanent Identification made when it was attached (22 characters of IFC's alphabet); the tests make it from a seed
const ident = (seed: string) => `${seed.replace(/[^0-9A-Za-z_$]/g, '_')}${'x'.repeat(22)}`.slice(0, 22)

test('starts on the name step; 8 steps until the files screen exists, 9 with it (the address is on the first screen)', () => {
  const plain = initialState('de')
  assert.equal(plain.index, 0)
  assert.deepEqual(plain.steps, STEPS_WITHOUT_FILES)
  assert.equal(plain.steps.length, 8)

  assert.equal(initialState('de', true).steps.length, 9)
  assert.deepEqual(STEPS_WITH_FILES.slice(-3), ['phase', 'catalog', 'summary'])
  assert.ok(!STEPS_WITH_FILES.includes('place' as never))
  assert.equal(STEPS_WITH_FILES[1], 'files')
})

test('the name is required: next does nothing without a real name', () => {
  assert.equal(run([{ type: 'next' }]).index, 0)
  assert.equal(run([{ type: 'set', field: 'name', value: '   ' }, { type: 'next' }]).index, 0)
  assert.equal(run([{ type: 'set', field: 'name', value: ' Casa ' }, { type: 'next' }]).index, 1)
})

test('skip moves on without an answer, except on the name step', () => {
  assert.equal(run([{ type: 'skip' }]).index, 0)

  const state = run([{ type: 'set', field: 'name', value: 'Casa' }, { type: 'next' }, { type: 'skip' }, { type: 'skip' }])
  assert.equal(state.index, 3)
  assert.deepEqual(state.projectTypes, [])
  assert.deepEqual(state.buildingUses, [])
  assert.equal(state.mixedUse, false)
})

test('every optional step can be skipped on the way to the summary', () => {
  // On the name step the way forward is next (skip is ignored there); from then on everything can be skipped
  let state = reduce(named(), { type: 'next' })
  for (let i = 0; i < 20; i++) state = reduce(state, { type: 'skip' })

  assert.equal(state.steps[state.index], 'summary')
  assert.equal(state.name, 'Casa')
})

test('back keeps everything that was answered', () => {
  const state = run([
    { type: 'set', field: 'name', value: 'Casa' },
    { type: 'next' },
    { type: 'toggleChoice', group: 'type', value: 'newBuild' },
    { type: 'setCounters', below: 2, above: 3 },
    { type: 'back' },
    { type: 'back' },
  ])

  assert.equal(state.index, 0)
  assert.equal(state.name, 'Casa')
  assert.deepEqual(state.projectTypes, ['newBuild'])
  assert.equal(state.levels.length, 6)
  assert.equal(run([{ type: 'back' }]).index, 0)
})

test('next never goes past the summary, and only finish ends the journey there', () => {
  let state = named()
  for (let i = 0; i < 20; i++) state = reduce(state, { type: 'next' })
  assert.equal(state.steps[state.index], 'summary')
  assert.equal(state.done, null)

  assert.equal(reduce(initialState('de'), { type: 'finish' }).done, null)
  assert.equal(reduce(state, { type: 'finish' }).done, 'finish')
})

test('counters rebuild the floors and are limited to 0..10 below and 0..50 above', () => {
  const state = run([{ type: 'setCounters', below: 2, above: 3 }])

  assert.deepEqual(state.levels.map(level => level.name), ['3. Obergeschoss', '2. Obergeschoss', '1. Obergeschoss', 'Erdgeschoss', '-1. Untergeschoss', '-2. Untergeschoss'])
  assert.deepEqual([state.below, state.above], [2, 3])

  const clamped = run([{ type: 'setCounters', below: 99, above: 999 }])
  assert.deepEqual([clamped.below, clamped.above], [10, 50])
  assert.deepEqual(run([{ type: 'setCounters', below: -3, above: Number.NaN }]).levels.map(level => level.name), ['Erdgeschoss'])
})

test('a floor edited by hand survives a later change of the counters', () => {
  const state = run([
    { type: 'setCounters', below: 1, above: 2 },
    { type: 'editLevel', index: 1, patch: { name: 'Galerie', height: 3.5 } },
    { type: 'setCounters', below: 1, above: 3 },
  ])

  assert.ok(state.levelsEdited)
  assert.deepEqual(state.levels.map(level => level.name), ['3. Obergeschoss', '2. Obergeschoss', 'Galerie', 'Erdgeschoss', '-1. Untergeschoss'])
  assert.equal(state.levels.find(level => level.name === 'Galerie')?.height, 3.5)
})

test('editing a height recomputes the elevations', () => {
  const state = run([{ type: 'setCounters', below: 0, above: 2 }, { type: 'editLevel', index: 2, patch: { height: 4 } }])

  assert.deepEqual(state.levels.map(level => level.elevation), [7, 4, 0])
})

test('a second IFC replaces the first one without asking', () => {
  const first = run([{ type: 'linkIfc', file: file('a.ifc') }])
  assert.equal(first.linkedIfc?.name, 'a.ifc')

  const second = reduce(first, { type: 'linkIfc', file: file('b.ifc') })
  assert.equal(second.linkedIfc?.name, 'b.ifc')
  assert.equal(second.pending, null)
})

test('the levels of a linked IFC replace the default ones and set the counters', () => {
  const linked = [
    { name: 'Dach', elevation: 6, height: 3 },
    { name: 'EG', elevation: 0, height: 3 },
    { name: 'KG', elevation: -3, height: 3 },
  ]
  const state = run([{ type: 'adoptLevels', levels: linked }])

  assert.deepEqual(state.levels, linked)
  assert.deepEqual([state.below, state.above], [1, 1])
  assert.equal(state.pending, null)
})

test('levels edited by hand are not replaced by a linked IFC without asking', () => {
  const linked = build(0, 4, 'de')
  const edited = run([{ type: 'editLevel', index: 0, patch: { name: 'Mi planta' } }])
  const asking = reduce(edited, { type: 'adoptLevels', levels: linked })

  assert.equal(asking.levels[0].name, 'Mi planta')
  assert.equal(asking.pending?.kind, 'replace-levels')

  assert.equal(reduce(asking, { type: 'confirmReplaceLevels' }).levels.length, 5)
  assert.equal(reduce(asking, { type: 'confirmReplaceLevels' }).levelsEdited, false)
  assert.equal(reduce(asking, { type: 'dismiss' }).levels[0].name, 'Mi planta')
})

test('a linked IFC with no floors keeps the current ones and leaves a notice', () => {
  const state = run([{ type: 'adoptLevels', levels: null }])

  assert.equal(state.levels.length, initialState('de').levels.length)
  assert.equal(state.notice, 'noLevels')
})

test('an unreadable file is not added, leaves an error message and the journey stays valid', () => {
  const before = named()
  const failed = reduce(before, { type: 'fileFailed', file: file('roto.ifc'), reason: 'unreadable' })

  assert.equal(failed.errorKey, 'journey.error.unreadable')
  assert.deepEqual({ ...failed, errorKey: null }, before)
  assert.equal(reduce(failed, { type: 'next' }).index, 1)
  assert.equal(reduce(failed, { type: 'clearError' }).errorKey, null)
  assert.equal(reduce(before, { type: 'fileFailed', file: file('x.txt'), reason: 'unsupported' }).errorKey, 'journey.error.unsupported')
})

test('an ATTACHMENT of the same name moves to the new floor; plans start at scale 1 on the origin, without a hash yet', () => {
  const state = run([
    { type: 'addAttachment', file: file('a.dwg'), levelName: 'EG' },
    { type: 'addAttachment', file: file('a.dwg'), levelName: '1. Obergeschoss' },
    { type: 'addPlan', id: ident('c'), file: file('c.pdf'), levelName: 'EG', page: 2 },
  ])

  assert.deepEqual(state.attachments.map(item => [item.file.name, item.levelName]), [['a.dwg', '1. Obergeschoss']])
  assert.deepEqual(state.plans, [{ id: ident('c'), file: file('c.pdf'), levelName: 'EG', page: 2, scale: 1, offset: { x: 0, y: 0 }, sha256: null, hashed: false }])
})

test('contact details are set one by one for each role', () => {
  const state = run([
    { type: 'setContact', role: 'client', field: 'name', value: 'Ana' },
    { type: 'setContact', role: 'client', field: 'email', value: 'ana@example.com' },
    { type: 'setContact', role: 'lab', field: 'phone', value: '+49 30 1234' },
  ])

  assert.deepEqual(state.team.client, { ...EMPTY_CONTACT, name: 'Ana', email: 'ana@example.com' })
  assert.equal(state.team.lab?.phone, '+49 30 1234')
  assert.equal(state.team.architect, undefined)
})

test('the first phase is selected from the start, and choosing it is not an answer to lose', () => {
  const state = initialState('de')

  assert.equal(state.hoaiPhase, 'lp0')
  assert.equal(reduce(state, { type: 'requestExit' }).done, 'exit')
  assert.equal(reduce(reduce(state, { type: 'set', field: 'hoaiPhase', value: 'lp3' }), { type: 'requestExit' }).pending?.kind, 'exit')
})

test('catalog: ticking a group ticks all below it, unticking one service leaves the rest', () => {
  const group = run([{ type: 'toggleCatalog', id: '430.1' }])
  assert.deepEqual(group.catalog, ['430.1.0', '430.1.1'])

  // The choice is always service lines: a subgroup is never in the list itself
  const all = run([{ type: 'toggleCatalog', id: '410.0' }])
  assert.ok(all.catalog.includes('410.0.0') && all.catalog.includes('410.0.10'))
  assert.ok(!all.catalog.includes('410.0') && !all.catalog.includes('410'))
  assert.equal(reduce(all, { type: 'toggleCatalog', id: '410.0' }).catalog.length, 0)
  assert.ok(run([{ type: 'toggleCatalog', id: '400' }]).catalog.length > 200)

  const less = reduce(all, { type: 'toggleCatalog', id: '410.0.3' })
  assert.ok(!less.catalog.includes('410.0.3') && less.catalog.includes('410.0.4'))
  assert.equal(reduce(less, { type: 'toggleCatalog', id: 'nope' }).catalog.length, less.catalog.length)
})

test('renaming a floor keeps its files; removing the floor drops them; linking an IFC clears them', () => {
  const start = run([
    { type: 'editLevel', index: 0, patch: { name: 'Dachgeschoss' } },
    { type: 'addAttachment', file: file('a.dwg'), levelName: 'Dachgeschoss' },
    { type: 'addPlan', id: ident('p'), file: file('p.pdf'), levelName: '1. Obergeschoss', page: 1 },
  ])
  const renamed = reduce(start, { type: 'editLevel', index: 0, patch: { name: 'Dach' } })
  assert.equal(renamed.attachments[0].levelName, 'Dach')
  assert.equal(renamed.plans[0].levelName, '1. Obergeschoss')

  const smaller = reduce(renamed, { type: 'setCounters', below: 0, above: 0 })
  assert.deepEqual([smaller.attachments.length, smaller.plans.length], [0, 0])

  const linked = reduce(renamed, { type: 'linkIfc', file: file('m.ifc') })
  assert.deepEqual([linked.attachments.length, linked.plans.length], [0, 0])
})

test('leaving with nothing answered is immediate; with answers it asks first', () => {
  assert.equal(run([{ type: 'requestExit' }]).done, 'exit')

  const asking = reduce(named(), { type: 'requestExit' })
  assert.equal(asking.done, null)
  assert.deepEqual(asking.pending, { kind: 'exit' })

  assert.equal(reduce(asking, { type: 'confirmExit' }).done, 'exit')
  assert.equal(reduce(asking, { type: 'dismiss' }).pending, null)
})

test('changing the counters or linking a file counts as an answer worth asking about', () => {
  assert.equal(run([{ type: 'setCounters', below: 1, above: 2 }, { type: 'requestExit' }]).pending?.kind, 'exit')
  assert.equal(run([{ type: 'linkIfc', file: file('a.ifc') }, { type: 'requestExit' }]).pending?.kind, 'exit')
})

test('while a confirmation is open, navigation does nothing', () => {
  const asking = reduce(named(), { type: 'requestExit' })

  for (const event of [{ type: 'next' }, { type: 'skip' }, { type: 'back' }] as JourneyEvent[]) {
    assert.deepEqual(reduce(asking, event), asking)
  }
})

test('the project language decides the floor names from the start', () => {
  assert.deepEqual(initialState('en').levels.map(level => level.name).slice(-1), ['Ground floor'])
  assert.deepEqual(initialState('es').levels.map(level => level.name).slice(-1), ['Planta baja'])
})

test('events never change the state they receive', () => {
  const frozen = <T>(value: T): T => {
    if (value && typeof value === 'object') Object.values(value).forEach(frozen)
    return Object.freeze(value)
  }

  let state = frozen(named())
  for (const event of [
    { type: 'setCounters', below: 1, above: 1 },
    { type: 'editLevel', index: 0, patch: { name: 'X' } },
    { type: 'linkIfc', file: file('a.ifc') },
    { type: 'addAttachment', file: file('a.dwg'), levelName: 'X' },
    { type: 'setContact', role: 'client', field: 'name', value: 'Ana' },
    { type: 'toggleCatalog', id: '410' },
    { type: 'next' },
  ] as JourneyEvent[]) {
    state = frozen(reduce(state, event))
  }

  assert.equal(state.index, 1)
})

test('a linked IFC with an empty list of floors is treated like one with none', () => {
  const state = run([{ type: 'adoptLevels', levels: [] }])

  assert.equal(state.levels.length, initialState('de').levels.length)
  assert.equal(state.notice, 'noLevels')
})

test('floors taken from another model (none at elevation 0) are not rebuilt by the counters', () => {
  const linked = [
    { name: 'Dach', elevation: 3, height: 3 },
    { name: 'Keller', elevation: -3, height: 3 },
  ]
  const adopted = run([{ type: 'adoptLevels', levels: linked }])
  const after = reduce(adopted, { type: 'setCounters', below: 2, above: 4 })

  assert.deepEqual(after.levels, linked)
  assert.deepEqual([after.below, after.above], [1, 1])
})

test('the floors of a linked IFC cannot be added, removed, renamed or moved', () => {
  const linked = [
    { name: 'Dach', elevation: 6, height: 3 },
    { name: 'EG', elevation: 0, height: 3 },
    { name: 'KG', elevation: -3, height: 3 },
  ]
  const state = run([{ type: 'linkIfc', file: file('m.ifc') }, { type: 'adoptLevels', levels: linked }])

  for (const event of [
    { type: 'setCounters', below: 3, above: 3 },
    { type: 'editLevel', index: 0, patch: { name: 'X' } },
    { type: 'editElevation', index: 0, elevation: 9 },
  ] as JourneyEvent[]) {
    assert.deepEqual(reduce(state, event), state)
  }

  // Free again once the model is removed
  const free = reduce(state, { type: 'unlinkIfc' })
  assert.equal(reduce(free, { type: 'editLevel', index: 0, patch: { name: 'X' } }).levels[0].name, 'X')
})

test('editing a floor that does not exist changes nothing and is not an edit', () => {
  const before = named()
  const after = reduce(before, { type: 'editLevel', index: 99, patch: { name: 'X' } })

  assert.deepEqual(after, before)
  assert.equal(after.levelsEdited, false)
})

test('an edit with a missing name keeps the name', () => {
  const state = run([{ type: 'editLevel', index: 0, patch: { name: undefined, height: 4 } }])

  assert.equal(state.levels[0].name, '2. Obergeschoss')
  assert.equal(state.levels[0].height, 4)
})

test('once the journey is done, no event changes anything', () => {
  let state = reduce(named(), { type: 'next' })
  for (let i = 0; i < 20; i++) state = reduce(state, { type: 'skip' })
  const finished = reduce(state, { type: 'finish' })

  assert.equal(finished.done, 'finish')
  for (const event of [
    { type: 'set', field: 'name', value: '' },
    { type: 'back' },
    { type: 'setCounters', below: 3, above: 3 },
    { type: 'requestExit' },
  ] as JourneyEvent[]) {
    assert.deepEqual(reduce(finished, event), finished)
  }
})

test('an attachment can be removed by name; removing one that is not there changes nothing', () => {
  const state = run([{ type: 'addAttachment', file: file('a.pdf'), levelName: 'EG' }, { type: 'addAttachment', file: file('b.dwg'), levelName: 'EG' }])
  const after = reduce(state, { type: 'removeAttachment', name: 'a.pdf' })

  assert.deepEqual(after.attachments.map(item => item.file.name), ['b.dwg'])
  assert.deepEqual(reduce(after, { type: 'removeAttachment', name: 'zzz' }).attachments.map(item => item.file.name), ['b.dwg'])
})

test('unlinking the IFC removes the floors taken from it and frees the counters', () => {
  const taken = build(1, 1, 'de').map(level => ({ ...level, elevation: level.elevation + 10 }))
  const state = run([{ type: 'linkIfc', file: file('m.ifc') }, { type: 'adoptLevels', levels: taken }])
  // Tied to the model: no floor at 0, the counters do nothing
  assert.deepEqual(reduce(state, { type: 'setCounters', below: 3, above: 3 }).levels, taken)

  const unlinked = reduce(state, { type: 'unlinkIfc' })
  assert.equal(unlinked.linkedIfc, null)
  assert.deepEqual(unlinked.levels, build(DEFAULT_BELOW, DEFAULT_ABOVE, 'de'))
  assert.equal(unlinked.levelsEdited, false)

  const resized = reduce(unlinked, { type: 'setCounters', below: 2, above: 4 })
  assert.equal(resized.levels.length, 7)
  assert.equal(resized.below, 2)
  assert.equal(resized.above, 4)
})

test('unlinking an IFC whose floors were never adopted leaves the floors of the user alone', () => {
  const state = run([{ type: 'setCounters', below: 1, above: 3 }, { type: 'linkIfc', file: file('m.ifc') }, { type: 'unlinkIfc' }])
  assert.deepEqual(state.levels, build(1, 3, 'de'))
})

test('replacing the linked IFC drops the files attached to the floors of the old one', () => {
  const state = run([
    { type: 'linkIfc', file: file('a.ifc') },
    { type: 'addAttachment', file: file('x.dwg'), levelName: 'EG' },
    { type: 'linkIfc', file: file('b.ifc') },
  ])
  assert.equal(state.linkedIfc?.name, 'b.ifc')
  assert.deepEqual(state.attachments, [])
})

test('removing the linked model clears the notice about its missing floors', () => {
  const state = run([{ type: 'linkIfc', file: file('m.ifc') }, { type: 'adoptLevels', levels: null }])
  assert.equal(state.notice, 'noLevels')
  assert.equal(reduce(state, { type: 'unlinkIfc' }).notice, null)
})

test('D-C1 · two floors keep two plans with the SAME file name (nothing is dropped for its name); one floor still holds one file; each plan keeps its own Identification', () => {
  const state = run([
    { type: 'addPlan', id: ident('A'), file: file('Grundriss.pdf'), levelName: 'EG', page: 1 },
    { type: 'addPlan', id: ident('B'), file: file('Grundriss.pdf'), levelName: '1.OG', page: 2 },
  ])
  assert.equal(state.plans.length, 2)
  assert.deepEqual(state.plans.map(plan => [plan.id, plan.levelName, plan.page, plan.scale, plan.offset, plan.sha256, plan.hashed]), [
    [ident('A'), 'EG', 1, 1, { x: 0, y: 0 }, null, false],
    [ident('B'), '1.OG', 2, 1, { x: 0, y: 0 }, null, false],
  ])
  // changing one never touches the other, though they share a name
  const scaled = reduce(state, { type: 'updatePlan', id: ident('B'), patch: { scale: 0.5 } })
  assert.deepEqual(scaled.plans.map(plan => plan.scale), [1, 0.5])
  assert.deepEqual(reduce(state, { type: 'suggestPlanScale', id: ident('A'), scale: 0.25 }).plans.map(plan => plan.scale), [0.25, 1])
  assert.deepEqual(reduce(state, { type: 'removePlan', id: ident('A') }).plans.map(plan => plan.id), [ident('B')])
  // a second file on the SAME floor takes the place of the first (one file per floor), with its own new Identification
  const replaced = reduce(state, { type: 'addPlan', id: ident('C'), file: file('Grundriss.pdf'), levelName: 'EG', page: 1 })
  assert.deepEqual(replaced.plans.map(plan => [plan.id, plan.levelName]), [[ident('B'), '1.OG'], [ident('C'), 'EG']])
})

test('D-C1 · the hash arrives later and by Identification: a bad hash is ignored; none (null) also ends the attempt; an unknown plan changes nothing', () => {
  const start = run([
    { type: 'addPlan', id: ident('A'), file: file('p.pdf'), levelName: 'EG', page: 1 },
    { type: 'addPlan', id: ident('B'), file: file('p.pdf'), levelName: '1.OG', page: 1 },
  ])
  const sha = 'a'.repeat(64)
  const one = reduce(start, { type: 'planFingerprint', id: ident('B'), sha256: sha })
  assert.deepEqual(one.plans.map(plan => [plan.sha256, plan.hashed]), [[null, false], [sha, true]])
  const none = reduce(one, { type: 'planFingerprint', id: ident('A'), sha256: null })
  assert.deepEqual(none.plans.map(plan => [plan.sha256, plan.hashed]), [[null, true], [sha, true]])
  for (const bad of ['nothex', 'A'.repeat(64), 'a'.repeat(63)]) assert.equal(reduce(start, { type: 'planFingerprint', id: ident('A'), sha256: bad }), start)
  assert.deepEqual(reduce(start, { type: 'planFingerprint', id: ident('zzz'), sha256: sha }).plans, start.plans)
})

test('a plan can be moved to another floor and page, scaled and shifted; bad values are ignored', () => {
  const start = run([{ type: 'addPlan', id: ident('p'), file: file('p.pdf'), levelName: 'EG', page: 1 }])
  const moved = reduce(start, { type: 'updatePlan', id: ident('p'), patch: { levelName: '1.OG', page: 3, scale: 0.02, offset: { x: 1, y: -2 } } })

  assert.deepEqual(moved.plans[0], { id: ident('p'), file: file('p.pdf'), levelName: '1.OG', page: 3, scale: 0.02, offset: { x: 1, y: -2 }, sha256: null, hashed: false })
  for (const patch of [{ scale: 0 }, { scale: -1 }, { scale: Number.NaN }, { page: 0 }, { page: 1.5 }]) {
    assert.deepEqual(reduce(moved, { type: 'updatePlan', id: ident('p'), patch }), moved)
  }
  assert.deepEqual(reduce(moved, { type: 'updatePlan', id: ident('nope'), patch: { scale: 2 } }), moved)
})

test('a plan can be removed', () => {
  const state = run([{ type: 'addPlan', id: ident('p'), file: file('p.pdf'), levelName: 'EG', page: 1 }, { type: 'removePlan', id: ident('p') }])
  assert.equal(state.plans.length, 0)
})

test('without mixed use one use at a time; with it several; switching it off keeps the first', () => {
  const single = run([{ type: 'toggleChoice', group: 'use', value: 'office' }, { type: 'toggleChoice', group: 'use', value: 'school' }])
  assert.deepEqual(single.buildingUses, ['school'])
  assert.deepEqual(reduce(single, { type: 'toggleChoice', group: 'use', value: 'school' }).buildingUses, [])

  const mixed = run([{ type: 'setMixed', group: 'use', value: true }, { type: 'toggleChoice', group: 'use', value: 'office' }, { type: 'toggleChoice', group: 'use', value: 'kindergarten' }, { type: 'toggleChoice', group: 'use', value: 'school' }, { type: 'toggleChoice', group: 'use', value: 'office' }])
  assert.deepEqual(mixed.buildingUses, ['kindergarten', 'school'])

  const off = reduce(mixed, { type: 'setMixed', group: 'use', value: false })
  assert.deepEqual(off.buildingUses, ['kindergarten'])
})

test('a floor can be moved to another elevation between its neighbours; the ground floor cannot', () => {
  const state = initialState('de')
  const ids = state.levels.map(level => level.elevation) // [6, 3, 0]
  assert.deepEqual(ids, [6, 3, 0])

  const moved = reduce(state, { type: 'editElevation', index: 1, elevation: 4 })
  assert.deepEqual(moved.levels.map(level => level.elevation), [6, 4, 0])
  assert.deepEqual(moved.levels.map(level => level.height), [3, 2, 4])
  assert.equal(moved.levelsEdited, true)

  assert.equal(reduce(state, { type: 'editElevation', index: 2, elevation: 1 }), state)
  assert.equal(reduce(state, { type: 'editElevation', index: 1, elevation: 6 }), state)
  assert.equal(reduce(state, { type: 'editElevation', index: 1, elevation: 0 }), state)
  assert.equal(reduce(state, { type: 'editElevation', index: 0, elevation: Number.NaN }), state)

  const top = reduce(state, { type: 'editElevation', index: 0, elevation: 9 })
  assert.deepEqual(top.levels.map(level => level.elevation), [9, 3, 0])
})

test('the project type works the same way: one at a time, several with the mixed switch', () => {
  const single = run([{ type: 'toggleChoice', group: 'type', value: 'newBuild' }, { type: 'toggleChoice', group: 'type', value: 'extension' }])
  assert.deepEqual(single.projectTypes, ['extension'])

  const mixed = run([{ type: 'setMixed', group: 'type', value: true }, { type: 'toggleChoice', group: 'type', value: 'newBuild' }, { type: 'toggleChoice', group: 'type', value: 'extension' }])
  assert.deepEqual(mixed.projectTypes, ['newBuild', 'extension'])
  assert.equal(mixed.mixedUse, false)
  assert.deepEqual(reduce(mixed, { type: 'setMixed', group: 'type', value: false }).projectTypes, ['newBuild'])
})

test('the address boxes and the map link are kept apart, and count as answers when leaving', () => {
  const state = initialState('de')
  assert.deepEqual([state.street, state.houseNumber, state.postalCode, state.city, state.region, state.country, state.mapsLink], ['', '', '', '', '', '', ''])
  assert.equal(reduce(state, { type: 'requestExit' }).done, 'exit')

  const typed = run([{ type: 'set', field: 'houseNumber', value: '5' }])
  assert.equal(typed.houseNumber, '5')
  assert.equal(reduce(typed, { type: 'requestExit' }).pending?.kind, 'exit')

  const linked = run([{ type: 'set', field: 'mapsLink', value: '48.1,11.5' }])
  assert.equal(reduce(linked, { type: 'requestExit' }).pending?.kind, 'exit')
})

test('the map follows what the user touched last: the link or the address boxes', () => {
  assert.equal(initialState('de').mapSource, 'address')
  const pasted = run([{ type: 'set', field: 'mapsLink', value: '48.1,11.5' }])
  assert.equal(pasted.mapSource, 'link')
  assert.equal(reduce(pasted, { type: 'set', field: 'city', value: 'Köln' }).mapSource, 'address')
  assert.equal(reduce(pasted, { type: 'set', field: 'name', value: 'X' }).mapSource, 'link')
})

test('a pasted link offers its address once; accepting fills the six boxes, declining keeps them', () => {
  const address = { street: 'Marienplatz', houseNumber: '1', postalCode: '80331', city: 'München', region: 'Bayern', country: 'Deutschland' }
  const typed = run([{ type: 'set', field: 'city', value: 'Alt' }, { type: 'set', field: 'mapsLink', value: '48.1,11.5' }])
  const offered = reduce(typed, { type: 'offerAddress', link: '48.1,11.5', address })

  assert.equal(offered.pending?.kind, 'fill-address')
  assert.equal(offered.askedLink, '48.1,11.5')
  // While the question is open nothing else changes
  assert.deepEqual(reduce(offered, { type: 'set', field: 'city', value: 'X' }), offered)

  const accepted = reduce(offered, { type: 'confirmFillAddress' })
  assert.equal(accepted.pending, null)
  assert.deepEqual([accepted.street, accepted.houseNumber, accepted.postalCode, accepted.city, accepted.region, accepted.country], ['Marienplatz', '1', '80331', 'München', 'Bayern', 'Deutschland'])
  assert.equal(accepted.mapSource, 'link')
  assert.equal(accepted.mapsLink, '48.1,11.5')

  const declined = reduce(offered, { type: 'dismiss' })
  assert.equal(declined.pending, null)
  assert.equal(declined.city, 'Alt')
  assert.equal(declined.askedLink, '48.1,11.5')

  // Nothing to confirm without a question
  assert.deepEqual(reduce(typed, { type: 'confirmFillAddress' }), typed)
})

test('taking the suggestions fills only the empty boxes and keeps what was typed', () => {
  const typed = run([{ type: 'set', field: 'street', value: 'Marienplatz' }, { type: 'set', field: 'city', value: 'Köln' }])
  const suggestion = { street: '', houseNumber: '8', postalCode: '50667', city: 'München', region: 'NRW', country: 'Deutschland' }
  const after = reduce(typed, { type: 'fillEmptyAddress', address: suggestion })

  assert.deepEqual([after.street, after.houseNumber, after.postalCode, after.city, after.region, after.country], ['Marienplatz', '8', '50667', 'Köln', 'NRW', 'Deutschland'])
  assert.equal(after.mapSource, 'address')
})

test('boxes taken from a suggestion are not words of the user: a new street takes them away', () => {
  const taken = (field: string, value: string) => ({ type: 'fillEmptyAddress', address: { street: '', houseNumber: '', postalCode: '', city: '', region: '', country: '', [field]: value } }) as JourneyEvent
  const state = run([
    { type: 'set', field: 'street', value: 'Marienplatz' },
    taken('houseNumber', '1'),
    taken('postalCode', '80331'),
    taken('city', 'München'),
    taken('country', 'Deutschland'),
  ])
  assert.deepEqual(state.autoFilled, ['houseNumber', 'postalCode', 'city', 'country'])
  assert.equal(state.city, 'München')

  // The house number is not a place: changing it keeps the rest, and the number becomes the user's own
  const number = reduce(state, { type: 'set', field: 'houseNumber', value: '7' })
  assert.deepEqual([number.houseNumber, number.postalCode, number.city], ['7', '80331', 'München'])
  assert.ok(!number.autoFilled.includes('houseNumber'))

  // Another street: what was filled in for the old one goes, the user's own words stay
  const other = reduce(number, { type: 'set', field: 'street', value: 'Domkloster' })
  assert.deepEqual([other.street, other.houseNumber, other.postalCode, other.city, other.country], ['Domkloster', '7', '', '', ''])
  assert.deepEqual(other.autoFilled, [])

  // Correcting a filled-in box by hand makes it the user's own, and keeps the others
  const fixed = reduce(state, { type: 'set', field: 'city', value: 'Munich' })
  assert.deepEqual([fixed.city, fixed.postalCode], ['Munich', '80331'])
  assert.ok(!fixed.autoFilled.includes('city') && fixed.autoFilled.includes('postalCode'))

  // Taking a suggestion for a box that already has text changes nothing
  assert.equal(reduce(state, taken('city', 'Berlin')), state)
})

test('floors of a linked IFC can be switched off, and the project leaves them out', () => {
  const linked = build(1, 2, 'de')
  const state = run([{ type: 'linkIfc', file: file('m.ifc') }, { type: 'adoptLevels', levels: linked }])
  assert.deepEqual(state.skippedLevels, [])
  assert.equal(includedLevels(state).length, 4)

  const off = reduce(state, { type: 'toggleLevel', index: 0 })
  assert.deepEqual(includedLevels(off).map(level => level.name), linked.slice(1).map(level => level.name))
  assert.equal(includedLevels(reduce(off, { type: 'toggleLevel', index: 0 })).length, 4)
})

test('without a linked IFC no floor can be switched off', () => {
  const state = run([{ type: 'toggleLevel', index: 0 }])
  assert.deepEqual(state.skippedLevels, [])
  assert.equal(includedLevels(state).length, state.levels.length)
})

test('the last floor left on cannot be switched off', () => {
  const state = run([{ type: 'adoptLevels', levels: build(0, 1, 'de') }, { type: 'toggleLevel', index: 0 }, { type: 'toggleLevel', index: 1 }])
  assert.equal(includedLevels(state).length, 1)
})

test('the choice of floors starts over with another model or when the model is removed', () => {
  const off = run([{ type: 'adoptLevels', levels: build(0, 2, 'de') }, { type: 'toggleLevel', index: 1 }])
  assert.deepEqual(off.skippedLevels, [1])
  assert.deepEqual(reduce(off, { type: 'adoptLevels', levels: build(0, 3, 'de') }).skippedLevels, [])
  assert.deepEqual(reduce(off, { type: 'unlinkIfc' }).skippedLevels, [])
})

test('the planner comes filled in with the office details, and that is not an answer to lose', () => {
  const state = initialState('de')

  assert.deepEqual(state.team.planner, DEFAULT_PLANNER)
  assert.equal(DEFAULT_PLANNER.name, 'IBV Defièbre-Stefan')
  assert.equal(`${DEFAULT_PLANNER.street} ${DEFAULT_PLANNER.houseNumber}`, 'Im Biteh 16')
  assert.equal(`${DEFAULT_PLANNER.postalCode} ${DEFAULT_PLANNER.city}`, '69124 Heidelberg')
  assert.equal(reduce(state, { type: 'requestExit' }).done, 'exit')

  // Changing it is one
  const edited = run([{ type: 'setContact', role: 'planner', field: 'phone', value: '1' }])
  assert.equal(reduce(edited, { type: 'requestExit' }).pending?.kind, 'exit')
})

test('a floor holds one file at most, whatever its type: a new one takes the place of the old one', () => {
  const state = run([
    { type: 'addAttachment', file: file('a.dwg'), levelName: 'EG' },
    { type: 'addPlan', id: ident('b'), file: file('b.pdf'), levelName: 'EG', page: 1 },
  ])
  assert.deepEqual(state.attachments, [])
  assert.deepEqual(state.plans.map(plan => plan.file.name), ['b.pdf'])

  const back = reduce(state, { type: 'addAttachment', file: file('c.dwg'), levelName: 'EG' })
  assert.deepEqual(back.plans, [])
  assert.deepEqual(back.attachments.map(item => item.file.name), ['c.dwg'])

  // The files of other floors stay
  const other = reduce(back, { type: 'addPlan', id: ident('d'), file: file('d.pdf'), levelName: 'OG1', page: 1 })
  assert.equal(other.attachments.length + other.plans.length, 2)
})

test('a suggested plan scale applies only while the scale is still the default', () => {
  const start = run([{ type: 'addPlan', id: ident('p'), file: file('p.dwg'), levelName: 'EG', page: null }])
  const suggested = reduce(start, { type: 'suggestPlanScale', id: ident('p'), scale: 0.001 })
  assert.equal(suggested.plans[0].scale, 0.001)
  // the user set it by hand before a slower suggestion came in
  const manual = reduce(reduce(start, { type: 'updatePlan', id: ident('p'), patch: { scale: 0.02 } }), { type: 'suggestPlanScale', id: ident('p'), scale: 0.001 })
  assert.equal(manual.plans[0].scale, 0.02)
  assert.equal(reduce(start, { type: 'suggestPlanScale', id: ident('p'), scale: -1 }).plans[0].scale, 1)
})
