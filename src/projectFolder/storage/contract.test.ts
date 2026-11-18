import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HONEST_CAPABILITIES, STORAGE_CONTRACT_VERSION, bytesEqual, isValidPath, splitPath, toHex } from './contract.ts'

test('contrato v2: las capacidades honestas no prometen exclusividad, durabilidad ni atomicidad entre archivos', () => {
  assert.equal(STORAGE_CONTRACT_VERSION, 2)
  assert.deepEqual(HONEST_CAPABILITIES, {
    contractVersion: 2,
    atomicWrite: 'per-file',
    exclusiveCreate: 'none',
    durability: 'none',
    listIsSnapshot: false,
    crossFileAtomicity: false,
    hasDelete: false,
    boundedRead: true,
  })
})

test('rutas: válidas', () => {
  for (const path of ['a', 'a/b', 'blobs/ab/ab12.bin', 'HEAD.a.json', 'unifc.json', 'commits/000001-abc.json', 'Plano EG (v2).pdf', 'Grundstück/ü.ifc', 'a.b.c']) {
    assert.ok(isValidPath(path), path)
  }
})

test('rutas: inválidas (vacía, absolutas, vacíos, . y .., separadores y caracteres de Windows, control, finales con punto o espacio, demasiado largas, no NFC)', () => {
  const bad = ['', '/a', 'a/', 'a//b', '.', '..', './a', 'a/./b', 'a/../b', '../a', 'a\\b', 'c:a', 'a*', 'a?', 'a"', 'a<', 'a>', 'a|', 'a\tb', 'a\u0000', 'a\u007f', 'a.', 'a ', 'x'.repeat(201), 'a/' + 'b'.repeat(1100), 'é.txt']
  for (const path of bad) assert.equal(isValidPath(path), false, JSON.stringify(path))
})

test('rutas: la raíz solo vale donde se pide un directorio', () => {
  assert.equal(splitPath(''), null)
  assert.deepEqual(splitPath('', { allowRoot: true }), [])
  assert.deepEqual(splitPath('a/b'), ['a', 'b'])
})

test('bytes: igualdad y hexadecimal', () => {
  assert.ok(bytesEqual(Uint8Array.from([1, 2]), Uint8Array.from([1, 2])))
  assert.ok(!bytesEqual(Uint8Array.from([1, 2]), Uint8Array.from([1, 3])))
  assert.ok(!bytesEqual(Uint8Array.from([1]), Uint8Array.from([1, 0])))
  assert.equal(toHex(Uint8Array.from([0, 15, 255])), '000fff')
})
