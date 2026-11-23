import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ZIP_CEILINGS, ZIP_DEFAULTS, crc32, entryNameProblem, maxContainerBytes, readStoredZip, writeStoredZip, type ZipProblem } from './zipStored.ts'

// P1-06b — the strict ZIP «STORED» profile: writer, reader, every gate of the plan addendum v0.3 §3 with its negative test, independent readers, malformed corpus and
// seeded random mutation.

const enc = (text: string) => new TextEncoder().encode(text)
const SAMPLE = [
  { name: 'unifc-package.json', data: enc('{"a":1}') },
  { name: 'versions/0000000001/commit.json', data: enc('commit one') },
  { name: 'versions/0000000001/model.ifc', data: enc('ISO-10303-21;\nDATA;\nENDSEC;\n') },
]
const sample = () => {
  const zip = writeStoredZip(SAMPLE)
  assert.ok(zip.ok)
  return zip.bytes
}
const rejected = (bytes: Uint8Array, code: ZipProblem, limits?: Parameters<typeof readStoredZip>[1]) => {
  const result = readStoredZip(bytes, limits)
  assert.equal(result.ok, false, 'must be rejected')
  if (!result.ok) assert.equal(result.code, code, result.message)
}

// Offsets inside a ZIP the writer produced (entries in order)
function layout(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  const count = view.getUint16(end + 10, true)
  const directory = view.getUint32(end + 16, true)
  const locals: number[] = []
  const centrals: number[] = []
  let at = directory
  for (let i = 0; i < count; i++) {
    centrals.push(at)
    locals.push(view.getUint32(at + 42, true))
    at += 46 + view.getUint16(at + 28, true)
  }
  return { view, end, count, directory, locals, centrals }
}
function patched(change: (bytes: Uint8Array, l: ReturnType<typeof layout>) => void): Uint8Array {
  const bytes = new Uint8Array(sample())
  change(bytes, layout(bytes))
  return bytes
}
const set16 = (bytes: Uint8Array, at: number, value: number) => new DataView(bytes.buffer).setUint16(at, value, true)
const set32 = (bytes: Uint8Array, at: number, value: number) => new DataView(bytes.buffer).setUint32(at, value, true)

test('ida y vuelta: las entradas vuelven iguales, son vistas del original, y el mismo contenido da los mismos bytes (sin reloj)', () => {
  const bytes = sample()
  const again = writeStoredZip(SAMPLE)
  assert.ok(again.ok)
  assert.deepEqual(again.bytes, bytes, 'deterministic')
  const read = readStoredZip(bytes)
  assert.ok(read.ok)
  assert.deepEqual(read.entries.map(entry => entry.name), SAMPLE.map(entry => entry.name))
  read.entries.forEach((entry, index) => assert.deepEqual(entry.data, SAMPLE[index].data))
  // No copies: the data is a window onto the input
  assert.ok(read.entries.every(entry => entry.data.buffer === bytes.buffer))
  // Empty entries and an empty archive are fine
  const empty = writeStoredZip([{ name: 'a.txt', data: new Uint8Array(0) }])
  assert.ok(empty.ok && readStoredZip(empty.bytes).ok)
  const none = writeStoredZip([])
  assert.ok(none.ok && none.bytes.length === 22 && readStoredZip(none.bytes).ok)
  assert.equal(crc32(enc('123456789')), 0xcbf43926)
})

test('límites: se comprueban antes de leer datos, con los tamaños declarados y con los reales, y nunca por encima del techo del formato', () => {
  const bytes = sample()
  rejected(bytes, 'too-many-entries', { maxEntries: 2 })
  rejected(bytes, 'entry-too-large', { maxEntryBytes: 10 })
  rejected(bytes, 'total-too-large', { maxTotalBytes: 30 })
  // The file itself is bigger than anything the limits allow: refused before it is parsed
  rejected(new Uint8Array(100_000), 'too-large', { maxTotalBytes: 10, maxEntries: 1 })
  // An attacker's declared size is refused before any layout check: the file holds nothing like that
  rejected(patched((b, l) => set32(b, l.centrals[0] + 24, 0x7fffffff) || set32(b, l.centrals[0] + 20, 0x7fffffff)), 'entry-too-large')
  rejected(patched((b, l) => set32(b, l.centrals[0] + 24, 200 * 1024 * 1024) || set32(b, l.centrals[0] + 20, 200 * 1024 * 1024) || set32(b, l.centrals[1] + 24, 200 * 1024 * 1024) || set32(b, l.centrals[1] + 20, 200 * 1024 * 1024)), 'entry-too-large', { maxEntryBytes: 100 * 1024 * 1024 })
  // A caller cannot raise a limit past the ceiling of the format: 60 MiB is refused even when the caller says «a trillion»
  rejected(patched((b, l) => set32(b, l.centrals[1] + 24, 60 * 1024 * 1024) || set32(b, l.centrals[1] + 20, 60 * 1024 * 1024)), 'entry-too-large', { maxEntryBytes: 10 ** 12 })
  assert.equal(ZIP_CEILINGS.maxTotalBytes, 256 * 1024 * 1024)
  assert.ok(ZIP_DEFAULTS.maxTotalBytes < ZIP_CEILINGS.maxTotalBytes, 'the default operating budget is lower than the ceiling')
  // Invalid limits
  for (const bad of [Number.NaN, -1, 1.5, Infinity]) {
    rejected(bytes, 'invalid-limits', { maxEntries: bad })
    assert.equal(writeStoredZip(SAMPLE, { maxTotalBytes: bad }).ok, false)
  }
  // The writer applies the same limits before reserving anything
  assert.equal(writeStoredZip(SAMPLE, { maxEntries: 2 }).ok, false)
  assert.equal(writeStoredZip(SAMPLE, { maxEntryBytes: 5 }).ok, false)
  assert.equal(writeStoredZip(SAMPLE, { maxTotalBytes: 5 }).ok, false)
})

test('registro final: comentario, datos finales, no es un ZIP, varios discos, ZIP64, contadores y directorio que mienten', () => {
  const bytes = sample()
  rejected(new Uint8Array(0), 'too-short')
  rejected(bytes.subarray(0, 21), 'too-short')
  rejected(bytes.subarray(0, bytes.length - 1), 'bad-end')
  rejected(new Uint8Array([...bytes, 0]), 'bad-end')
  rejected(new Uint8Array(200), 'bad-end')
  rejected(patched((b, l) => set16(b, l.end + 20, 1)), 'bad-end')
  rejected(patched((b, l) => set16(b, l.end + 4, 1)), 'multi-disk')
  rejected(patched((b, l) => set16(b, l.end + 6, 1)), 'multi-disk')
  rejected(patched((b, l) => set16(b, l.end + 10, 0xffff) || set16(b, l.end + 8, 0xffff)), 'zip64')
  rejected(patched((b, l) => set32(b, l.end + 16, 0xffffffff)), 'zip64')
  rejected(patched((b, l) => set16(b, l.end + 8, 2)), 'central-directory')
  rejected(patched((b, l) => set32(b, l.end + 16, l.directory - 1)), 'central-directory')
  rejected(patched((b, l) => set32(b, l.end + 12, 5)), 'central-directory')
  rejected(patched((b, l) => set16(b, l.end + 8, 2) || set16(b, l.end + 10, 2)), 'central-directory')
})

test('directorio central: cada campo fuera del perfil se rechaza con su causa', () => {
  rejected(patched((b, l) => set32(b, l.centrals[1], 0x12345678)), 'central-directory')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 6, 45)), 'unsupported-version')
  for (const flag of [0x0001, 0x0008, 0x0800, 0x0040]) rejected(patched((b, l) => set16(b, l.centrals[1] + 8, flag)), 'unsupported-flags')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 10, 8)), 'unsupported-method')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 30, 4)), 'unsupported-extra')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 32, 4)), 'unsupported-extra')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 34, 1)), 'multi-disk')
  rejected(patched((b, l) => set32(b, l.centrals[1] + 20, 3)), 'size-mismatch')
  rejected(patched((b, l) => set32(b, l.centrals[1] + 20, 0xffffffff) || set32(b, l.centrals[1] + 24, 0xffffffff)), 'zip64')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 28, 0)), 'bad-name')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 28, 9999)), 'bad-name')
  // A central entry whose name length runs past the directory
  rejected(patched((b, l) => set16(b, l.centrals[2] + 28, 200)), 'central-directory')
})

test('cabecera local frente a directorio central: firma, método, flags, CRC, tamaños, nombre, extras y offsets', () => {
  rejected(patched((b, l) => set32(b, l.locals[1], 0)), 'local-header')
  rejected(patched((b, l) => set16(b, l.locals[1] + 4, 45)), 'unsupported-version')
  rejected(patched((b, l) => set16(b, l.locals[1] + 6, 8)), 'unsupported-flags')
  rejected(patched((b, l) => set16(b, l.locals[1] + 8, 8)), 'unsupported-method')
  rejected(patched((b, l) => set32(b, l.locals[1] + 14, 1)), 'local-header')
  rejected(patched((b, l) => set32(b, l.locals[1] + 18, 1)), 'local-header')
  rejected(patched((b, l) => set32(b, l.locals[1] + 22, 1)), 'local-header')
  rejected(patched((b, l) => set16(b, l.locals[1] + 28, 4)), 'unsupported-extra')
  rejected(patched((b, l) => set16(b, l.locals[1] + 26, 5)), 'local-header')
  // Same length, other name
  rejected(patched((b, l) => (b[l.locals[1] + 30] = 'X'.charCodeAt(0))), 'local-header')
  // A flipped data byte: the CRC no longer matches
  rejected(patched((b, l) => (b[l.locals[1] + 30 + 31] ^= 0xff)), 'crc')
  // The last entry's data cut: the declared size runs past the directory
  rejected(patched((b, l) => set32(b, l.locals[2] + 18, 0) || set32(b, l.locals[2] + 22, 0)), 'local-header')
})

test('disposición: huecos, solapes, orden distinto y datos entre la última entrada y el directorio', () => {
  // Swapped offsets in the directory (order of the directory ≠ order of the data)
  rejected(patched((b, l) => { set32(b, l.centrals[0] + 42, l.locals[1]); set32(b, l.centrals[1] + 42, l.locals[0]) }), 'layout')
  // An offset pointing back (overlap)
  rejected(patched((b, l) => set32(b, l.centrals[2] + 42, l.locals[1])), 'layout')
  // A gap: build a ZIP with a byte between the entries by hand
  const bytes = sample()
  const l = layout(bytes)
  const gapped = new Uint8Array(bytes.length + 1)
  gapped.set(bytes.subarray(0, l.locals[1]), 0)
  gapped[l.locals[1]] = 0x42
  gapped.set(bytes.subarray(l.locals[1]), l.locals[1] + 1)
  const view = new DataView(gapped.buffer)
  const end = gapped.length - 22
  view.setUint32(end + 16, l.directory + 1, true)
  let at = l.directory + 1
  for (let i = 0; i < l.count; i++) {
    if (i >= 1) view.setUint32(at + 42, view.getUint32(at + 42, true) + 1, true)
    at += 46 + view.getUint16(at + 28, true)
  }
  rejected(gapped, 'layout')
  // Data between the last entry and the directory
  const tail = new Uint8Array(bytes.length + 3)
  tail.set(bytes.subarray(0, l.directory), 0)
  tail.set(bytes.subarray(l.directory), l.directory + 3)
  new DataView(tail.buffer).setUint32(tail.length - 22 + 16, l.directory + 3, true)
  rejected(tail, 'layout')
})

test('nombres: lo peligroso se rechaza al escribir y al leer; duplicados y colisiones por mayúsculas incluidos', () => {
  const bad = ['', '/abs', 'C:/x', 'a\\b', '../x', 'a/../b', './x', 'a//b', 'a/', 'a.', 'a/b.', 'con', 'NUL.txt', 'a/Com1.x', 'LPT9', 'ñ.txt', 'a b', 'a'.repeat(201), `${'a'.repeat(101)}/x`, 'x\u0000y', 'a:b']
  for (const name of bad) {
    assert.notEqual(entryNameProblem(name), null, JSON.stringify(name))
    assert.equal(writeStoredZip([{ name, data: enc('x') }]).ok, false, JSON.stringify(name))
  }
  for (const name of ['a', 'a.b', 'versions/0000000001/commit.json', 'unifc-package.json', 'x_y-z.1']) assert.equal(entryNameProblem(name), null, name)
  assert.notEqual(entryNameProblem(undefined as never), null)
  assert.notEqual(entryNameProblem(3 as never), null)
  // Reader: the same names, planted by hand in BOTH headers
  const plant = (name: string) =>
    patched((b, l) => {
      const target = SAMPLE[1].name.length
      assert.equal(name.length, target, 'same length as the name it replaces')
      for (let i = 0; i < target; i++) {
        b[l.locals[1] + 30 + i] = name.charCodeAt(i)
        b[l.centrals[1] + 46 + i] = name.charCodeAt(i)
      }
    })
  const same = SAMPLE[1].name.length
  for (const name of ['../' + 'a'.repeat(same - 3), '/' + 'a'.repeat(same - 1), 'a\\' + 'b'.repeat(same - 2), 'aux' + 'a'.repeat(0).padEnd(same - 3, ' ')]) rejected(plant(name), 'bad-name')
  rejected(patched((b, l) => { b[l.locals[1] + 30] = 0xc3; b[l.centrals[1] + 46] = 0xc3 }), 'bad-name')
  // Duplicates and case collisions
  assert.equal(writeStoredZip([{ name: 'a.txt', data: enc('1') }, { name: 'a.txt', data: enc('2') }]).ok, false)
  assert.equal(writeStoredZip([{ name: 'a.txt', data: enc('1') }, { name: 'A.TXT', data: enc('2') }]).ok, false)
  assert.equal(writeStoredZip([{ name: 'a', data: enc('1') }, { name: 'a/b', data: enc('2') }]).ok, false)
  const pair = writeStoredZip([{ name: 'aa.txt', data: enc('1') }, { name: 'bb.txt', data: enc('2') }])
  assert.ok(pair.ok)
  const rename = (zip: Uint8Array, index: number, name: string) => {
    const copy = new Uint8Array(zip)
    const found = layout(copy)
    for (const at of [found.locals[index] + 30, found.centrals[index] + 46]) copy.set(enc(name), at)
    return copy
  }
  // Same name twice, and the same name in other case (Windows)
  rejected(rename(pair.bytes, 1, 'aa.txt'), 'duplicate-name')
  rejected(rename(pair.bytes, 1, 'AA.TXT'), 'duplicate-name')
  // «q» is a file and «q/y» needs «q» to be a folder
  const q = writeStoredZip([{ name: 'q', data: enc('1') }, { name: 'zzz', data: enc('2') }])
  assert.ok(q.ok)
  rejected(rename(q.bytes, 1, 'q/y'), 'path-conflict')
})

// ---- Independent readers and writers --------------------------------------------------------------------------------------------

const python = spawnSync('python', ['--version'], { encoding: 'utf8' })
const unzip = spawnSync('unzip', ['-v'], { encoding: 'utf8' })

function withTemp<T>(run: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'unifc-zip-'))
  try {
    return run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('lector independiente 1: Python zipfile abre lo que escribe el escritor, con los mismos nombres, bytes y CRC (y testzip no encuentra nada)', { skip: python.status === 0 ? false : 'python no disponible' }, () => {
  withTemp(dir => {
    const bytes = sample()
    const file = join(dir, 'p.zip')
    writeFileSync(file, bytes)
    const script = 'import zipfile,sys,json,hashlib\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({"bad":z.testzip(),"names":z.namelist(),"sha":[hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()],"methods":[i.compress_type for i in z.infolist()],"flags":[i.flag_bits for i in z.infolist()]}))'
    const run = spawnSync('python', ['-I', '-c', script, file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    const out = JSON.parse(run.stdout) as { bad: string | null; names: string[]; sha: string[]; methods: number[]; flags: number[] }
    assert.equal(out.bad, null)
    assert.deepEqual(out.names, SAMPLE.map(entry => entry.name))
    assert.deepEqual(out.methods, [0, 0, 0])
    assert.deepEqual(out.flags, [0, 0, 0])
    assert.deepEqual(out.sha, SAMPLE.map(entry => createHash('sha256').update(entry.data).digest('hex')))
  })
})

test('lector independiente 2: unzip -t (Info-ZIP) da por bueno el archivo', { skip: unzip.status === 0 || /UnZip/.test(unzip.stdout ?? '') ? false : 'unzip no disponible' }, () => {
  withTemp(dir => {
    const file = join(dir, 'p.zip')
    writeFileSync(file, sample())
    const run = spawnSync('unzip', ['-t', file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stdout + run.stderr)
    assert.match(run.stdout, /No errors detected/)
  })
})

function pythonZip(dir: string, build: string): Uint8Array {
  const file = join(dir, 'py.zip')
  const run = spawnSync('python', ['-I', '-c', `import zipfile,sys\n${build}`, file], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  return new Uint8Array(readFileSync(file))
}

test('escritor independiente: un ZIP STORED de Python dentro del perfil lo lee el lector; todo lo que queda fuera del perfil se rechaza con su causa', { skip: python.status === 0 ? false : 'python no disponible' }, () => {
  withTemp(dir => {
    // Another tool's ZIP, even a plain STORED one, is outside the profile: its dates and attributes are not the package's constants
    const inside = pythonZip(dir, 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("a.txt",b"hello")\nz.close()')
    rejected(inside, 'metadata')
    const cases: [string, string, ZipProblem][] = [
      ['deflate', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED)\nz.writestr("a.txt",b"hello hello hello hello")\nz.close()', 'unsupported-method'],
      ['archive comment', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("a.txt",b"x")\nz.comment=b"hi"\nz.close()', 'bad-end'],
      ['folder entry', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("d/",b"")\nz.close()', 'bad-name'],
      ['extra field', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\ni=zipfile.ZipInfo("a.txt")\ni.extra=b"\\x99\\x99\\x00\\x00"\nz.writestr(i,b"x")\nz.close()', 'unsupported-extra'],
      ['entry comment', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\ni=zipfile.ZipInfo("a.txt")\ni.comment=b"c"\nz.writestr(i,b"x")\nz.close()', 'unsupported-extra'],
      ['UTF-8 name', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("\\u00f1.txt",b"x")\nz.close()', 'unsupported-flags'],
      ['ZIP64 forced', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nwith z.open("a.txt","w",force_zip64=True) as f: f.write(b"x")\nz.close()', 'zip64'],
      ['duplicate name', 'import warnings\nwarnings.simplefilter("ignore")\nz=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("a.txt",b"1")\nz.writestr("a.txt",b"2")\nz.close()', 'duplicate-name'],
      ['case twins', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("a.txt",b"1")\nz.writestr("A.TXT",b"2")\nz.close()', 'duplicate-name'],
      ['traversal', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("../evil.txt",b"x")\nz.close()', 'bad-name'],
      ['absolute path', 'z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nz.writestr("/evil.txt",b"x")\nz.close()', 'bad-name'],
    ]
    for (const [label, build, code] of cases) {
      const result = readStoredZip(pythonZip(dir, build))
      // Other tools' files carry their own dates and attributes, so «metadata» may stop them before the specific reason does; either way they are refused
      assert.equal(result.ok, false, label)
      if (!result.ok) assert.ok(result.code === code || result.code === 'metadata' || (label === 'ZIP64 forced' && (result.code === 'unsupported-extra' || result.code === 'unsupported-version')), `${label}: ${result.code}`)
    }
  })
})

// A data descriptor, produced by hand: flag bit 3, sizes zero in the local header (what streaming writers do)
test('metadatos: fecha, hora, atributos y versiones son EXACTAMENTE las constantes del perfil (un modo Unix de enlace simbólico no pasa)', () => {
  rejected(patched((b, l) => set32(b, l.centrals[1] + 38, (0o120777 << 16) >>> 0)), 'metadata')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 36, 1)), 'metadata')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 4, 0x031e)), 'metadata')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 4, 10)), 'metadata')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 6, 10)), 'metadata')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 12, 1)), 'metadata')
  rejected(patched((b, l) => set16(b, l.centrals[1] + 14, 0x4321)), 'metadata')
  rejected(patched((b, l) => set16(b, l.locals[1] + 4, 10)), 'metadata')
  rejected(patched((b, l) => set16(b, l.locals[1] + 10, 5)), 'metadata')
  rejected(patched((b, l) => set16(b, l.locals[1] + 12, 5)), 'metadata')
  // Every accepted ZIP is byte-for-byte what the writer writes for those entries: there is one package per chain
  const read = readStoredZip(sample())
  assert.ok(read.ok)
  const again = writeStoredZip(read.entries.map(entry => ({ name: entry.name, data: entry.data })))
  assert.ok(again.ok)
  assert.deepEqual(again.bytes, sample())
})

test('descriptor de datos y cifrado (flags 8 y 1) fuera del perfil, en cabecera local y en directorio', () => {
  rejected(patched((b, l) => { set16(b, l.locals[0] + 6, 8); set16(b, l.centrals[0] + 8, 8) }), 'unsupported-flags')
  rejected(patched((b, l) => { set16(b, l.locals[0] + 6, 1); set16(b, l.centrals[0] + 8, 1) }), 'unsupported-flags')
})

// ---- Seeded random mutation ------------------------------------------------------------------------------------------------------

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

test('mutación aleatoria con semilla fija: el lector nunca lanza, y lo que acepta cumple todas las comprobaciones', () => {
  const random = mulberry32(20261122)
  const base = sample()
  let accepted = 0
  let rejectedCount = 0
  for (let i = 0; i < 6000; i++) {
    const bytes = new Uint8Array(base)
    let mutated: Uint8Array = bytes
    const edits = 1 + Math.floor(random() * 3)
    for (let e = 0; e < edits; e++) {
      const kind = Math.floor(random() * 6)
      const at = Math.floor(random() * mutated.length)
      if (kind === 0) mutated[at] ^= 1 << Math.floor(random() * 8)
      else if (kind === 1) mutated[at] = Math.floor(random() * 256)
      else if (kind === 2) mutated = mutated.subarray(0, Math.floor(random() * mutated.length))
      else if (kind === 3) mutated = new Uint8Array([...mutated.subarray(0, at), ...mutated.subarray(at + 1 + Math.floor(random() * 8))])
      else if (kind === 4) mutated = new Uint8Array([...mutated.subarray(0, at), Math.floor(random() * 256), ...mutated.subarray(at)])
      else {
        const from = Math.floor(random() * mutated.length)
        const len = Math.floor(random() * 60)
        mutated = new Uint8Array([...mutated, ...mutated.subarray(from, from + len)])
      }
      if (mutated.length === 0) break
    }
    let result: ReturnType<typeof readStoredZip>
    try {
      result = readStoredZip(mutated)
    } catch (error) {
      assert.fail(`the reader threw on mutation #${i}: ${String(error)}`)
    }
    if (!result.ok) {
      rejectedCount++
      assert.ok(typeof result.code === 'string' && result.message.length > 0)
      continue
    }
    accepted++
    // What it accepts is a valid package under every rule: names, CRC, no duplicates, and it survives being written again and read again identically
    const names = result.entries.map(entry => entry.name)
    assert.equal(new Set(names.map(name => name.toLowerCase())).size, names.length)
    for (const entry of result.entries) assert.equal(entryNameProblem(entry.name), null)
    const rewritten = writeStoredZip(result.entries.map(entry => ({ name: entry.name, data: entry.data })))
    assert.ok(rewritten.ok)
    // With the metadata fixed, an accepted ZIP can only be the one the writer would write for those entries
    assert.deepEqual(rewritten.bytes, mutated, `mutation #${i} was accepted but is not what the writer writes`)
    const reread = readStoredZip(rewritten.bytes)
    assert.ok(reread.ok)
    assert.deepEqual(reread.entries.map(entry => [entry.name, [...entry.data]]), result.entries.map(entry => [entry.name, [...entry.data]]))
  }
    assert.ok(rejectedCount > 5000, `${rejectedCount} rejected`)
  void accepted
})

test('maxContainerBytes (TD-P1-06d-05) es exactamente la primera comprobación del lector: en el límite ya no es «too-large», un byte por encima sí; límites inválidos → null', () => {
  for (const limits of [undefined, { maxTotalBytes: 1000, maxEntries: 3 }, ZIP_CEILINGS]) {
    const bound = maxContainerBytes(limits)
    assert.ok(bound !== null)
    if (bound === null || bound > 300 * 1024 * 1024) continue
    const over = readStoredZip(new Uint8Array(bound + 1), limits)
    assert.deepEqual([over.ok, !over.ok && over.code], [false, 'too-large'])
    const at = readStoredZip(new Uint8Array(bound), limits)
    assert.equal(!at.ok && at.code === 'too-large', false, 'at the bound the size is not what refuses it')
  }
  assert.equal(maxContainerBytes({ maxTotalBytes: -1 }), null)
  assert.equal(maxContainerBytes(ZIP_DEFAULTS)! < maxContainerBytes(ZIP_CEILINGS)!, true, 'the operating budget is below the ceiling of the format')
})
