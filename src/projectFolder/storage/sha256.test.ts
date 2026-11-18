import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { sha256, sha256Text } from './sha256.ts'

// FIPS 180-4 / NIST test vectors, written out so a wrong implementation cannot agree with itself
const VECTORS: [string, string, string][] = [
  ['empty', '', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['448 bits', 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  [
    '896 bits',
    'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
  ],
]

for (const [name, input, expected] of VECTORS) {
  test(`SHA-256: vector oficial «${name}»`, async () => {
    assert.equal(await sha256Text(input), expected)
  })
}

test('SHA-256: un millón de «a» (vector oficial)', async () => {
  assert.equal(await sha256(new Uint8Array(1_000_000).fill(97)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0')
})

test('SHA-256: coincide con node:crypto en binarios de varios tamaños, incluidos los límites de bloque (55, 56, 63, 64, 65)', async () => {
  for (const size of [0, 1, 55, 56, 63, 64, 65, 119, 120, 4096, 100_003]) {
    const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 131 + size) & 255)
    assert.equal(await sha256(bytes), createHash('sha256').update(bytes).digest('hex'), `${size} bytes`)
  }
})

test('SHA-256: UTF-8 multibyte, y el resultado es hexadecimal minúscula de 64 caracteres', async () => {
  const input = 'Grundstück — 建築 — 🏗️'
  const hash = await sha256Text(input)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.equal(hash, createHash('sha256').update(input, 'utf8').digest('hex'))
})

test('SHA-256: es determinista y distingue un solo byte', async () => {
  const a = Uint8Array.from([1, 2, 3])
  assert.equal(await sha256(a), await sha256(Uint8Array.from([1, 2, 3])))
  assert.notEqual(await sha256(a), await sha256(Uint8Array.from([1, 2, 7])))
})

test('SHA-256: sin Web Crypto falla con un error claro, no devuelve un hash falso', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined })
  try {
    await assert.rejects(sha256(new Uint8Array()), /Web Crypto/)
  } finally {
    if (original) Object.defineProperty(globalThis, 'crypto', original)
  }
})
