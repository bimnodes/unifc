import test from 'node:test'
import assert from 'node:assert/strict'
import { addNode, EMPTY_FLAT } from './model.ts'
import { writeVorlageIfc, readVorlageIfc } from './vorlageIfc.ts'
import { createProtection, inspectProtection, readRecord, sealText, unlockProtection } from './protection.ts'

function sample() {
  const made = addNode(EMPTY_FLAT, null, { kind: 'category', name: 'Waerme' })
  if (!made.ok) throw new Error('category')
  return writeVorlageIfc(made.state, 'Test', 'Test.ifc', '2026-01-01T00:00:00')
}

test('a file without protection says so', async () => {
  assert.deepEqual(await inspectProtection(sample()), { status: 'none' })
})

test('a sealed file is valid and still reads as the same structure', async () => {
  const plain = sample()
  const sealed = await sealText(plain, await createProtection('geheim'))
  assert.equal((await inspectProtection(sealed)).status, 'valid')
  const back = readVorlageIfc(sealed)
  assert.ok(back.ok)
  assert.equal(Object.keys((back as { state: { nodes: object } }).state.nodes).length, 1)
})

test('the right password unlocks and re-signs; a wrong one does not', async () => {
  const first = await createProtection('geheim')
  const sealed = await sealText(sample(), first)
  const record = readRecord(sealed)
  assert.ok(record)
  assert.equal(await unlockProtection(record, 'falsch'), null)
  const again = await unlockProtection(record, 'geheim')
  assert.ok(again)
  const resealed = await sealText(sample().replace('Waerme', 'Kaelte'), again)
  assert.equal((await inspectProtection(resealed)).status, 'valid')
})

test('a file changed by hand no longer matches its signature', async () => {
  const sealed = await sealText(sample(), await createProtection('geheim'))
  assert.equal((await inspectProtection(sealed.replace('Waerme', 'Kaelte'))).status, 'tampered')
})

test('a damaged record is reported as unreadable, not as valid', async () => {
  const sealed = await sealText(sample(), await createProtection('geheim'))
  assert.equal((await inspectProtection(sealed.replace(/UNIFC-PROTECTION:[A-Za-z0-9_-]{20}/, 'UNIFC-PROTECTION:!!!'))).status, 'none')
  assert.equal((await inspectProtection(sealed.replace(/(UNIFC-PROTECTION:)[A-Za-z0-9_-]{12}/, '$1AAAAAAAAAAAA'))).status, 'unreadable')
})

test('a node named like the marker is not taken for a protection record', async () => {
  const made = addNode(EMPTY_FLAT, null, { kind: 'category', name: 'UNIFC-PROTECTION:abc' })
  if (!made.ok) throw new Error('category')
  const plain = writeVorlageIfc(made.state, 'Test', 'Test.ifc', '2026-01-01T00:00:00')
  assert.deepEqual(await inspectProtection(plain), { status: 'none' })
  const sealed = await sealText(plain, await createProtection('geheim'))
  assert.equal((await inspectProtection(sealed)).status, 'valid')
})
