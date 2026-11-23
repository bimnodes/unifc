import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newGuid } from '../ifcGuid.ts'
import { generateProjectIfc } from '../newProject/generateProjectIfc.ts'
import { build } from '../newProject/levels.ts'
import { composeIfcBytes } from './composeIfc.ts'
import { PLAN_MARK, planDescription, readPlanRefs, shaOfDescription, writePlanIdentity, writePlanPlacements } from './ifcPlans.ts'
import { decodeBytes, encodeText } from './ifcSetup.ts'

// D-C1 commit 2 — the IFC says which bytes of which plan a reference means: the permanent Identification (kept as the journey gave it) and `sha256=` in the description, preserved when the page,
// the scale or the position are edited, through writePlanPlacements and through the whole composeIfcBytes chain of «Save IFC» and the versioned save (P1-05).

const IDENT_A = 'aBcDeFgHiJkLmNoPqRsTuV'
const IDENT_B = 'wXyZ0123456789_$AbCdEf'
const SHA_A = 'a'.repeat(64)
const SHA_B = 'b'.repeat(64)
const SHA_C = 'c'.repeat(64)

const make = (withIdentity: boolean) =>
  encodeText(
    generateProjectIfc({
      name: 'X',
      language: 'de',
      levels: build(0, 1, 'de'),
      references: [
        { name: 'Grundriss.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: 1, scale: 0.01, offset: { x: 0, y: 0 }, ...(withIdentity ? { identification: IDENT_A, sha256: SHA_A } : {}) } },
        { name: 'Grundriss.pdf', kind: 'attachment', levelName: '1. Obergeschoss', plan: { page: null, scale: 0.02, offset: { x: 1, y: 2 }, ...(withIdentity ? { identification: IDENT_B, sha256: SHA_B } : {}) } },
      ],
    })
  )

test('generate · the Identification the journey gave is kept (not regenerated) and the hash is declared; without them the old output is unchanged', () => {
  const refs = readPlanRefs(make(true))
  assert.deepEqual(refs.map(ref => [ref.name, ref.identification, ref.sha256]), [['Grundriss.pdf', IDENT_A, SHA_A], ['Grundriss.pdf', IDENT_B, SHA_B]])
  // Two plans with ONE name, two references: that is what tells them apart
  assert.notEqual(refs[0].id, refs[1].id)
  const old = readPlanRefs(make(false))
  assert.ok(old.every(ref => /^[0-9A-Za-z_$]{22}$/.test(ref.identification) && ref.sha256 === ''), 'a new Identification is made and no hash is declared')
  assert.equal(planDescription({ page: 2, scale: 0.5, offset: { x: 1, y: 2 } }), `${PLAN_MARK} page=2 scale=0.5 x=1 y=2`, 'no token without a hash: the former text')
  // an Identification of the wrong shape is not written
  const bad = readPlanRefs(encodeText(generateProjectIfc({ name: 'X', language: 'de', levels: build(0, 1, 'de'), references: [{ name: 'a.pdf', kind: 'attachment', levelName: 'Erdgeschoss', plan: { page: null, scale: 1, offset: { x: 0, y: 0 }, identification: 'short', sha256: 'nothex' } }] })))
  assert.ok(/^[0-9A-Za-z_$]{22}$/.test(bad[0].identification) && bad[0].identification !== 'short')
  assert.equal(bad[0].sha256, '')
})

test('read · a description with the token is read by an old reader exactly as before (the placement), and a malformed token is no hash', () => {
  // the reader of before D-C1, kept here as the oracle: it starts from the mark and reads each key by name
  const oldParse = (description: string) => {
    if (!description.startsWith(PLAN_MARK)) return null
    const value = (key: string) => new RegExp(`${key}=(\\S*)`).exec(description)?.[1] ?? ''
    return { scale: Number.parseFloat(value('scale')), x: Number.parseFloat(value('x')), y: Number.parseFloat(value('y')), page: Number.parseInt(value('page'), 10) }
  }
  const description = planDescription({ page: 3, scale: 0.0125, offset: { x: 2.5, y: -1 } }, SHA_A)
  assert.deepEqual(oldParse(description), { scale: 0.0125, x: 2.5, y: -1, page: 3 })
  assert.equal(shaOfDescription(description), SHA_A)
  for (const broken of [`${PLAN_MARK} page=1 scale=1 x=0 y=0 sha256=XYZ`, `${PLAN_MARK} page=1 scale=1 x=0 y=0 sha256=${'a'.repeat(63)}`, `${PLAN_MARK} page=1 scale=1 x=0 y=0 sha256=${'A'.repeat(64)}`, `${PLAN_MARK} page=1 scale=1 x=0 y=0 sha256=${'a'.repeat(65)}`]) assert.equal(shaOfDescription(broken), '')
})

test('write · editing page, scale and position keeps the Identification and the hash, byte for byte, however many times; other references are untouched', () => {
  const bytes = make(true)
  const [first, second] = readPlanRefs(bytes)
  let current = bytes
  for (let round = 0; round < 3; round++) {
    current = writePlanPlacements(current, { [first.id]: { page: 2 + round, scale: 0.0125 * (round + 1), offset: { x: round, y: -round } } })
  }
  const after = readPlanRefs(current)
  assert.deepEqual([after[0].identification, after[0].sha256, after[0].page, after[0].scale], [IDENT_A, SHA_A, 4, 0.0375])
  assert.deepEqual([after[1].identification, after[1].sha256, after[1].page, after[1].scale, after[1].offset], [second.identification, SHA_B, null, 0.02, { x: 1, y: 2 }], 'the other reference is as it was')
  // a change that does not touch this id leaves the bytes identical
  assert.equal(writePlanPlacements(bytes, {}), bytes)
  // a reference with no hash stays without one (nothing is invented)
  const legacy = make(false)
  const legacyAfter = readPlanRefs(writePlanPlacements(legacy, { [readPlanRefs(legacy)[0].id]: { page: 5, scale: 1, offset: { x: 0, y: 0 } } }))
  assert.equal(legacyAfter[0].sha256, '')
  // a malformed token is not carried over
  const broken = encodeText(decodeBytes(bytes).replace(`sha256=${SHA_A}`, 'sha256=nothex'))
  const fixed = readPlanRefs(writePlanPlacements(broken, { [first.id]: { page: 1, scale: 1, offset: { x: 0, y: 0 } } }))
  assert.equal(fixed[0].sha256, '')
})

test('write · the whole composeIfcBytes chain (Save IFC and the versioned save) keeps Identification and hash; a save that changes no placement does not touch the references', () => {
  const bytes = make(true)
  const [first, second] = readPlanRefs(bytes)
  const input = { ifcBytes: bytes, values: {}, newGuid }
  const untouched = composeIfcBytes(input)
  assert.deepEqual(readPlanRefs(untouched.data).map(ref => [ref.identification, ref.sha256]), [[IDENT_A, SHA_A], [IDENT_B, SHA_B]])
  const edited = composeIfcBytes({ ...input, plans: { [first.id]: { page: 7, scale: 0.5, offset: { x: 9, y: 9 } }, [second.id]: { page: 1, scale: 0.25, offset: { x: 0, y: 0 } } } })
  const refs = readPlanRefs(edited.data)
  assert.deepEqual(refs.map(ref => [ref.identification, ref.sha256, ref.page, ref.scale]), [[IDENT_A, SHA_A, 7, 0.5], [IDENT_B, SHA_B, 1, 0.25]])
  // saved again from what was saved: still the same
  const again = composeIfcBytes({ ...input, ifcBytes: edited.data, plans: { [first.id]: { page: 8, scale: 0.5, offset: { x: 9, y: 9 } } } })
  assert.deepEqual(readPlanRefs(again.data).map(ref => [ref.identification, ref.sha256]), [[IDENT_A, SHA_A], [IDENT_B, SHA_B]])
})

test('fix · only an explicit fix writes or replaces the hash; an existing Identification never changes; a missing one is filled; the placement stays', () => {
  const bytes = make(true)
  const [first, second] = readPlanRefs(bytes)
  // replacing the file of a reference: same reference and Identification, another hash
  const replaced = readPlanRefs(writePlanIdentity(bytes, { [first.id]: { sha256: SHA_C, identification: IDENT_B } }))
  assert.deepEqual([replaced[0].identification, replaced[0].sha256, replaced[0].page, replaced[0].scale, replaced[0].offset], [IDENT_A, SHA_C, 1, 0.01, { x: 0, y: 0 }], 'the Identification stayed, the hash changed')
  assert.equal(replaced[1].sha256, SHA_B)
  // a legacy reference with no Identification and no hash (a file of before P1-02)
  const legacy = encodeText(decodeBytes(make(false)).replace(/(IFCDOCUMENTREFERENCE\('Grundriss\.pdf',)'[0-9A-Za-z_$]{22}'/g, '$1$'))
  const before = readPlanRefs(legacy)
  assert.deepEqual(before.map(ref => [ref.identification, ref.sha256]), [['', ''], ['', '']])
  const fixed = readPlanRefs(writePlanIdentity(legacy, { [before[0].id]: { sha256: SHA_A, identification: IDENT_A } }))
  assert.deepEqual(fixed.map(ref => [ref.identification, ref.sha256]), [[IDENT_A, SHA_A], ['', '']])
  // invalid input is ignored
  assert.equal(writePlanIdentity(bytes, { [first.id]: { sha256: 'nothex' } }), bytes)
  assert.equal(writePlanIdentity(bytes, { x: { sha256: SHA_A } }), bytes)
  // a placement edited afterwards keeps what was fixed
  const edited = readPlanRefs(writePlanPlacements(writePlanIdentity(legacy, { [before[1].id]: { sha256: SHA_B, identification: IDENT_B } }), { [before[1].id]: { page: 9, scale: 1, offset: { x: 0, y: 0 } } }))
  assert.deepEqual([edited[1].identification, edited[1].sha256, edited[1].page], [IDENT_B, SHA_B, 9])
  void second
})
