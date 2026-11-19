import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalBytes } from './canonicalJson.ts'
import { COMMIT_MAX_BYTES, SLOT_MAX_BYTES, commitDirectory, encodeCommit, encodeSlot, generationText, parseCommit, parseCommitDirectory, parseSlot, validateCommit, type CommitV1 } from './commitFormat.ts'
import { sha256 } from './sha256.ts'

const HASH = 'a'.repeat(64)
const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const first = (): CommitV1 => ({ format: 1, projectId: PROJECT, generation: 1, parent: null, ifc: { hash: HASH, size: 123 }, appVersion: 'unifc-test', instanceId: null, clientId: null })
const second = (): CommitV1 => ({ ...first(), generation: 2, parent: 'b'.repeat(64) })

test('commit v1: el primero no tiene padre, los demás exactamente uno; los campos reservados están y valen null', () => {
  assert.equal(validateCommit(first()).ok, true)
  assert.equal(validateCommit(second()).ok, true)
  assert.deepEqual(Object.keys(first()).sort(), ['appVersion', 'clientId', 'format', 'generation', 'ifc', 'instanceId', 'parent', 'projectId'])
  assert.equal(first().instanceId, null)
  assert.equal(first().clientId, null)
})

test('commit v1: cada defecto se rechaza con su motivo', () => {
  const cases: [string, unknown, string][] = [
    ['no es objeto', 'x', 'not-an-object'],
    ['array', [], 'not-an-object'],
    ['null', null, 'not-an-object'],
    ['formato 2', { ...first(), format: 2 }, 'format'],
    ['sin formato', { ...first(), format: undefined }, 'format'],
    ['proyecto vacío', { ...first(), projectId: '' }, 'project-id'],
    ['proyecto con espacios', { ...first(), projectId: ' x ' }, 'project-id'],
    ['proyecto con control', { ...first(), projectId: 'a\u0001b' }, 'project-id'],
    ['proyecto largo', { ...first(), projectId: 'x'.repeat(129) }, 'project-id'],
    ['generación 0', { ...first(), generation: 0 }, 'generation'],
    ['generación decimal', { ...first(), generation: 1.5 }, 'generation'],
    ['generación en texto', { ...first(), generation: '1' }, 'generation'],
    ['generación enorme', { ...first(), generation: 1e11 }, 'generation'],
    ['el primero con padre', { ...first(), parent: HASH }, 'parent'],
    ['el segundo sin padre', { ...second(), parent: null }, 'parent'],
    ['padre que no es hash', { ...second(), parent: 'zz' }, 'parent'],
    ['padre en mayúsculas', { ...second(), parent: 'B'.repeat(64) }, 'parent'],
    ['ifc sin tamaño', { ...first(), ifc: { hash: HASH } }, 'ifc'],
    ['ifc con campo extra', { ...first(), ifc: { hash: HASH, size: 1, name: 'x' } }, 'ifc'],
    ['ifc hash corto', { ...first(), ifc: { hash: 'ab', size: 1 } }, 'ifc'],
    ['ifc tamaño negativo', { ...first(), ifc: { hash: HASH, size: -1 } }, 'ifc'],
    ['ifc tamaño decimal', { ...first(), ifc: { hash: HASH, size: 1.5 } }, 'ifc'],
    ['ifc null', { ...first(), ifc: null }, 'ifc'],
    ['appVersion vacía', { ...first(), appVersion: '' }, 'app-version'],
    ['appVersion larga', { ...first(), appVersion: 'v'.repeat(65) }, 'app-version'],
    ['instanceId ausente', { ...first(), instanceId: undefined }, 'reserved-field'],
    ['instanceId con formato malo', { ...first(), instanceId: 'abc' }, 'reserved-field'],
    ['clientId numérico', { ...first(), clientId: 7 }, 'reserved-field'],
    ['campo desconocido', { ...first(), extra: true }, 'unknown-field'],
  ]
  for (const [name, value, problem] of cases) {
    const result = validateCommit(value)
    assert.deepEqual(result.ok ? 'ok' : result.problem, problem, name)
  }
})

test('commit v1: los campos reservados aceptan una identidad de 32 hexadecimales para P1-04e', () => {
  const identified = { ...first(), instanceId: '0123456789abcdef0123456789abcdef', clientId: 'f'.repeat(32) }
  assert.equal(validateCommit(identified).ok, true)
})

test('encodeCommit: bytes canónicos, id = SHA-256 de esos bytes, y el mismo commit da siempre lo mismo', async () => {
  const one = await encodeCommit(first())
  const again = await encodeCommit({ ...first() })
  assert.deepEqual(one.bytes, again.bytes)
  assert.equal(one.id, again.id)
  assert.equal(one.id, await sha256(one.bytes))
  assert.deepEqual(one.bytes, canonicalBytes(first()))
  assert.notEqual((await encodeCommit(second())).id, one.id)
  await assert.rejects(encodeCommit({ ...first(), generation: 0 }), /invalid commit: generation/)
})

test('encodeCommit: un cambio de cualquier campo cambia la identidad', async () => {
  const base = (await encodeCommit(first())).id
  for (const changed of [{ appVersion: 'otra' }, { ifc: { hash: 'c'.repeat(64), size: 123 } }, { ifc: { hash: HASH, size: 124 } }, { projectId: 'otro' }, { instanceId: 'a'.repeat(32) }]) {
    assert.notEqual((await encodeCommit({ ...first(), ...changed })).id, base, JSON.stringify(changed))
  }
})

test('parseCommit: acepta exactamente la forma canónica y devuelve su identidad', async () => {
  const encoded = await encodeCommit(second())
  const parsed = await parseCommit(encoded.bytes)
  assert.ok(parsed.ok)
  assert.deepEqual([parsed.commit, parsed.id], [second(), encoded.id])
})

test('parseCommit: rechaza lo que no sea exactamente un commit canónico', async () => {
  const good = JSON.stringify(first())
  const encode = (text: string) => new TextEncoder().encode(text)
  const cases: [string, Uint8Array, string][] = [
    ['vacío', new Uint8Array(), 'not-json'],
    ['basura', encode('no es json'), 'not-json'],
    ['UTF-8 inválido', Uint8Array.from([0xff, 0xfe, 0x7b]), 'not-json'],
    ['JSON con espacios (no canónico)', encode(JSON.stringify(first(), null, 2)), 'not-canonical'],
    ['claves sin ordenar', encode(good), 'not-canonical'],
    ['con salto de línea final', new Uint8Array([...canonicalBytes(first()), 10]), 'not-canonical'],
    ['canónico pero inválido', canonicalBytes({ ...first(), generation: 0 }), 'generation'],
    ['canónico con campo extra', canonicalBytes({ ...first(), extra: 1 }), 'unknown-field'],
    ['demasiado grande', new Uint8Array(COMMIT_MAX_BYTES + 1), 'oversized'],
  ]
  for (const [name, bytes, problem] of cases) {
    const result = await parseCommit(bytes)
    assert.deepEqual(result.ok ? 'ok' : result.problem, problem, name)
  }
})

test('directorio de commit: generación de 10 dígitos y el id; se reconoce y se rechaza lo demás', () => {
  assert.equal(generationText(7), '0000000007')
  assert.equal(commitDirectory(12, HASH), `commits/0000000012-${HASH}`)
  assert.deepEqual(parseCommitDirectory(`0000000012-${HASH}`), { generation: 12, id: HASH })
  for (const bad of ['12-' + HASH, `0000000012_${HASH}`, `0000000012-${HASH.toUpperCase()}`, `0000000012-${'a'.repeat(63)}`, 'HEAD.a.json', '']) assert.equal(parseCommitDirectory(bad), null, bad)
})

// ---- Slots --------------------------------------------------------------------------------------------------------------------

test('hueco de HEAD: ida y vuelta, con su suma de comprobación', async () => {
  const { slot, bytes } = await encodeSlot({ projectId: PROJECT, generation: 3, commit: HASH })
  assert.equal(slot.format, 1)
  assert.match(slot.checksum, /^[0-9a-f]{64}$/)
  const parsed = await parseSlot(bytes)
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.slot, slot)
  assert.ok(bytes.length < SLOT_MAX_BYTES)
})

test('hueco de HEAD: cualquier alteración se detecta', async () => {
  const { slot, bytes } = await encodeSlot({ projectId: PROJECT, generation: 3, commit: HASH })
  const text = new TextDecoder().decode(bytes)
  const encode = (value: unknown) => canonicalBytes(value)
  const cases: [string, Uint8Array, string][] = [
    ['vacío', new Uint8Array(), 'not-json'],
    ['basura', new TextEncoder().encode('{'), 'not-json'],
    ['un carácter cambiado', new TextEncoder().encode(text.replace('"generation":3', '"generation":4')), 'checksum'],
    ['otro commit con la misma suma', encode({ ...slot, commit: 'c'.repeat(64) }), 'checksum'],
    ['otro proyecto con la misma suma', encode({ ...slot, projectId: 'otro' }), 'checksum'],
    ['suma que no es hash', encode({ ...slot, checksum: 'zz' }), 'fields'],
    ['sin suma', encode({ format: 1, projectId: PROJECT, generation: 3, commit: HASH }), 'fields'],
    ['campo extra', encode({ ...slot, extra: 1 }), 'fields'],
    ['generación 0', encode({ ...slot, generation: 0 }), 'fields'],
    ['no canónico', new TextEncoder().encode(JSON.stringify(slot, null, 1)), 'not-canonical'],
    ['formato futuro', encode({ ...slot, format: 2 }), 'future-format'],
    ['demasiado grande', new Uint8Array(SLOT_MAX_BYTES + 1), 'oversized'],
    ['no es objeto', new TextEncoder().encode('[1]'), 'fields'],
  ]
  for (const [name, input, problem] of cases) {
    const result = await parseSlot(input)
    assert.deepEqual(result.ok ? 'ok' : result.problem, problem, name)
  }
})

test('hueco de HEAD: no se puede crear con datos inválidos', async () => {
  await assert.rejects(encodeSlot({ projectId: '', generation: 1, commit: HASH }), /invalid slot/)
  await assert.rejects(encodeSlot({ projectId: PROJECT, generation: 0, commit: HASH }), /invalid slot/)
  await assert.rejects(encodeSlot({ projectId: PROJECT, generation: 1, commit: 'abc' }), /invalid slot/)
})
