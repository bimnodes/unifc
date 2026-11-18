import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CanonicalJsonError, canonicalBytes, canonicalize, isCanonical } from './canonicalJson.ts'
import { sha256 } from './sha256.ts'

test('canónico: claves ordenadas en todos los niveles, sin espacios, arrays en su orden', () => {
  assert.equal(canonicalize({ b: 1, a: [true, null, 'é'], c: { z: 1, y: { k: 2, j: 1 } } }), '{"a":[true,null,"é"],"b":1,"c":{"y":{"j":1,"k":2},"z":1}}')
  assert.equal(canonicalize([3, 1, 2]), '[3,1,2]')
})

test('canónico: el mismo valor con otro orden de inserción da los mismos bytes y el mismo hash', async () => {
  const first = { format: 1, ifc: { blob: 'abc', size: 3 }, parent: null, generation: 7 }
  const second = { generation: 7, parent: null, ifc: { size: 3, blob: 'abc' }, format: 1 }
  assert.deepEqual(canonicalBytes(first), canonicalBytes(second))
  assert.equal(await sha256(canonicalBytes(first)), await sha256(canonicalBytes(second)))
})

test('canónico: texto y hash fijos de un commit de ejemplo (si el formato cambia, esta prueba avisa)', async () => {
  const commit = { format: 1, generation: 1, parent: null, ifc: { blob: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', size: 0 } }
  const text = '{"format":1,"generation":1,"ifc":{"blob":"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855","size":0},"parent":null}'
  assert.equal(canonicalize(commit), text)
  assert.equal(await sha256(canonicalBytes(commit)), '018b18170fdde2cf95eb7bfc049678d0a0c8fab78d17b7ad92806505ed0ac24b')
})

test('canónico: orden de claves por unidades de código UTF-16 (como RFC 8785), no por idioma', () => {
  const sorted = Object.keys(JSON.parse(canonicalize({ b: 1, B: 2, a: 3, é: 4, z: 5, '😀': 6, '￿': 7 })) as object)
  // U+1F600 is the surrogate pair D83D DE00: by code units it comes BEFORE U+FFFF (by code points it would come after)
  assert.deepEqual(sorted, ['B', 'a', 'b', 'z', 'é', '😀', '￿'])
  assert.equal(canonicalize({ b: 1, B: 2 }), '{"B":2,"b":1}')
})

test('canónico: textos con comillas, barras, saltos de línea y caracteres de control se escapan como JSON', () => {
  assert.equal(canonicalize({ t: 'a"b\\c\n\t\u0001' }), '{"t":"a\\"b\\\\c\\n\\t\\u0001"}')
})

test('canónico: números finitos como JSON.stringify; -0 se escribe 0', () => {
  assert.equal(canonicalize([0, -0, 1, -1, 1.5, 1e21, 1e-7, 123456789012]), '[0,0,1,-1,1.5,1e+21,1e-7,123456789012]')
})

test('canónico: rechaza lo que no es dato plano, nunca lo descarta en silencio', () => {
  const cycle: Record<string, unknown> = {}
  cycle.self = cycle
  class Foo {
    a = 1
  }
  const sparse: unknown[] = [1]
  sparse[2] = 3
  const cases: [string, unknown][] = [
    ['undefined', undefined],
    ['undefined en un objeto', { a: undefined }],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['bigint', 1n],
    ['función', () => 1],
    ['símbolo', Symbol('x')],
    ['Date', new Date(0)],
    ['Map', new Map()],
    ['Set', new Set()],
    ['instancia de clase', new Foo()],
    ['array disperso', sparse],
    ['referencia circular', cycle],
    ['sustituto suelto en texto', 'a\ud800b'],
    ['sustituto suelto en clave', { 'a\udc00': 1 }],
  ]
  for (const [name, value] of cases) assert.throws(() => canonicalize(value), CanonicalJsonError, name)
})

test('canónico: una referencia repetida (no circular) es válida', () => {
  const shared = { x: 1 }
  assert.equal(canonicalize({ a: shared, b: shared }), '{"a":{"x":1},"b":{"x":1}}')
})

test('canónico: objetos sin prototipo se aceptan; con prototipo propio no', () => {
  const bare = Object.create(null) as Record<string, unknown>
  bare.k = 1
  assert.equal(canonicalize(bare), '{"k":1}')
  assert.throws(() => canonicalize(Object.create({ inherited: 1 })), CanonicalJsonError)
})

test('isCanonical: solo acepta el texto exactamente canónico', () => {
  assert.equal(isCanonical('{"a":1,"b":2}'), true)
  assert.equal(isCanonical('{"b":2,"a":1}'), false, 'otro orden')
  assert.equal(isCanonical('{"a": 1}'), false, 'espacios')
  assert.equal(isCanonical('{"a":1}\n'), false, 'salto de línea final')
  assert.equal(isCanonical('no es json'), false)
  assert.equal(isCanonical(''), false)
})

test('canónico: ida y vuelta estable (canonicalize, parse, canonicalize no cambia nada)', () => {
  const value = { z: [1, { b: 'x', a: null }], a: 'ñ', m: { k: [true, false] } }
  const once = canonicalize(value)
  assert.equal(canonicalize(JSON.parse(once)), once)
})
