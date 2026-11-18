// P1-04a — Conformance suite of the storage contract: the SAME battery runs over the simulated file system, over the adapter
// of the File System Access API on fake handles (Node), and over OPFS in real browsers (scripts/e2e/storage-conformance.mjs).
//
// It imports nothing from Node, so a browser can load it. It checks only what the contract promises, never more:
// concurrency cases that depend on timing are run only under a lock, and nothing here can inject a fault (that is the
// simulator's job: simFs.test.ts). A case throws to fail; `runConformance` turns each outcome into a record.

import { HONEST_CAPABILITIES, STORAGE_CONTRACT_VERSION, bytesEqual, isValidPath, toHex, type StorageAdapter, type StorageResult } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { sha256 } from './sha256.ts'

export interface ConformanceContext {
  // A new, empty adapter for this case alone
  adapter: StorageAdapter
  locks: LockProvider
}

export interface ConformanceCase {
  id: string
  title: string
  run: (context: ConformanceContext) => Promise<void>
}

export interface CaseResult {
  id: string
  title: string
  status: 'pass' | 'fail'
  detail?: string
}

const text = (value: string) => new TextEncoder().encode(value)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function value<T>(result: StorageResult<T>, what: string): T {
  if (!result.ok) throw new Error(`${what}: expected ok, got ${result.code}${result.message ? ` (${result.message})` : ''}`)
  return result.value
}

function code<T>(result: StorageResult<T>, expected: string, what: string): void {
  if (result.ok) throw new Error(`${what}: expected ${expected}, got ok`)
  expect(result.code === expected, `${what}: expected ${expected}, got ${result.code}`)
}

export const CONFORMANCE: ConformanceCase[] = [
  {
    id: 'C01',
    title: 'declares the capabilities of contract v2 and claims nothing more than the honest ones',
    async run({ adapter }) {
      expect(adapter.capabilities.contractVersion === STORAGE_CONTRACT_VERSION, 'contract version')
      expect(JSON.stringify(adapter.capabilities) === JSON.stringify(HONEST_CAPABILITIES), 'capabilities differ from the honest ones')
    },
  },
  {
    id: 'C02',
    title: 'has no operation that deletes, moves or renames',
    async run({ adapter }) {
      const names = Object.keys(adapter).sort()
      expect(JSON.stringify(names) === JSON.stringify(['capabilities', 'createIfAbsent', 'exists', 'list', 'read', 'size', 'writeAtomic']), `unexpected members: ${names.join(',')}`)
    },
  },
  {
    id: 'C03',
    title: 'writeAtomic creates the folders in between and read returns the same bytes',
    async run({ adapter }) {
      value(await adapter.writeAtomic('a/b/c/file.txt', text('hello')), 'write')
      expect(decode(value(await adapter.read('a/b/c/file.txt'), 'read')) === 'hello', 'content')
      expect(value(await adapter.exists('a/b'), 'exists') === 'directory', 'folder in between')
    },
  },
  {
    id: 'C04',
    title: 'bytes come back identical: all 256 values, empty, and 200 KB, with the same SHA-256',
    async run({ adapter }) {
      const all = Uint8Array.from({ length: 256 }, (_, i) => i)
      const big = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 31 + 7) & 255)
      for (const [name, bytes] of [['all.bin', all], ['empty.bin', new Uint8Array()], ['big.bin', big]] as const) {
        value(await adapter.writeAtomic(`bin/${name}`, bytes), name)
        const back = value(await adapter.read(`bin/${name}`), name)
        expect(bytesEqual(back, bytes), `${name}: bytes differ`)
        expect((await sha256(back)) === (await sha256(bytes)), `${name}: hash differs`)
      }
      expect(toHex(all).length === 512, 'hex helper')
    },
  },
  {
    id: 'C05',
    title: 'writeAtomic replaces an existing file whole; writing the same bytes twice is the same as once',
    async run({ adapter }) {
      value(await adapter.writeAtomic('f.txt', text('one')), 'first')
      value(await adapter.writeAtomic('f.txt', text('two')), 'second')
      expect(decode(value(await adapter.read('f.txt'), 'read')) === 'two', 'replaced')
      value(await adapter.writeAtomic('f.txt', text('two')), 'again')
      expect(decode(value(await adapter.read('f.txt'), 'read')) === 'two', 'idempotent')
    },
  },
  {
    id: 'C06',
    title: 'createIfAbsent creates a missing file',
    async run({ adapter }) {
      const result = value(await adapter.createIfAbsent('new/one.txt', text('first')), 'create')
      expect(result.created === true, 'created')
      expect(decode(value(await adapter.read('new/one.txt'), 'read')) === 'first', 'content')
    },
  },
  {
    id: 'C07',
    title: 'createIfAbsent on an existing file writes nothing and says so',
    async run({ adapter }) {
      value(await adapter.createIfAbsent('one.txt', text('first')), 'create')
      const result = value(await adapter.createIfAbsent('one.txt', text('SECOND')), 'second create')
      expect(result.created === false, 'must report created: false')
      expect(decode(value(await adapter.read('one.txt'), 'read')) === 'first', 'content must be untouched')
    },
  },
  {
    id: 'C08',
    title: 'createIfAbsent is idempotent: repeating it with the same bytes always ends in the same state',
    async run({ adapter }) {
      for (let i = 0; i < 3; i++) value(await adapter.createIfAbsent('blob/x.bin', text('same')), `create ${i}`)
      expect(decode(value(await adapter.read('blob/x.bin'), 'read')) === 'same', 'content')
      const names = value(await adapter.list('blob'), 'list').map(entry => entry.name)
      expect(JSON.stringify(names) === '["x.bin"]', `no extra files: ${names.join(',')}`)
    },
  },
  {
    id: 'C09',
    title: 'reading or listing what is not there answers not-found',
    async run({ adapter }) {
      code(await adapter.read('missing.txt'), 'not-found', 'read')
      code(await adapter.read('no/such/dir/file.txt'), 'not-found', 'read deep')
      code(await adapter.list('missing'), 'not-found', 'list')
      expect(value(await adapter.exists('missing.txt'), 'exists') === 'none', 'exists none')
    },
  },
  {
    id: 'C10',
    title: 'exists tells file, directory and none; list gives direct children sorted, with their kind',
    async run({ adapter }) {
      value(await adapter.writeAtomic('d/b.txt', text('b')), 'b')
      value(await adapter.writeAtomic('d/a.txt', text('a')), 'a')
      value(await adapter.writeAtomic('d/sub/c.txt', text('c')), 'c')
      expect(value(await adapter.exists('d/a.txt'), 'file') === 'file', 'file')
      expect(value(await adapter.exists('d/sub'), 'dir') === 'directory', 'directory')
      const entries = value(await adapter.list('d'), 'list')
      expect(JSON.stringify(entries) === JSON.stringify([{ name: 'a.txt', kind: 'file' }, { name: 'b.txt', kind: 'file' }, { name: 'sub', kind: 'directory' }]), `entries: ${JSON.stringify(entries)}`)
      const root = value(await adapter.list(''), 'list root').map(entry => entry.name)
      expect(root.includes('d'), 'the root lists d')
    },
  },
  {
    id: 'C11',
    title: 'invalid paths are refused before anything is touched',
    async run({ adapter }) {
      const bad = ['', '/abs', 'a//b', 'a/', './a', '../a', 'a/../b', 'a/./b', 'a\\b', 'c:evil', 'a*b', 'a?b', 'a"b', 'a<b', 'a|b', 'tab\tname', 'nul\u0000', 'trailing.', 'trailing ', 'x'.repeat(201)]
      for (const path of bad) {
        expect(!isValidPath(path), `isValidPath accepts ${JSON.stringify(path)}`)
        code(await adapter.writeAtomic(path, text('x')), 'invalid-path', `write ${JSON.stringify(path)}`)
        code(await adapter.createIfAbsent(path, text('x')), 'invalid-path', `create ${JSON.stringify(path)}`)
        code(await adapter.read(path), 'invalid-path', `read ${JSON.stringify(path)}`)
      }
      expect(value(await adapter.list(''), 'list root').length === 0, 'nothing was created')
    },
  },
  {
    id: 'C12',
    title: 'a file where a folder is expected, or a folder where a file is expected, answers type-mismatch',
    async run({ adapter }) {
      value(await adapter.writeAtomic('dir/file.txt', text('x')), 'file')
      code(await adapter.writeAtomic('dir', text('y')), 'type-mismatch', 'write over a folder')
      code(await adapter.createIfAbsent('dir', text('y')), 'type-mismatch', 'create over a folder')
      code(await adapter.read('dir'), 'type-mismatch', 'read a folder')
      code(await adapter.writeAtomic('dir/file.txt/inner.txt', text('z')), 'type-mismatch', 'folder in a file')
      code(await adapter.list('dir/file.txt'), 'type-mismatch', 'list a file')
      expect(decode(value(await adapter.read('dir/file.txt'), 'read')) === 'x', 'the file is untouched')
    },
  },
  {
    id: 'C13',
    title: 'the last writeAtomic wins when writes of the same file are sequential',
    async run({ adapter }) {
      for (const content of ['1', '2', '3']) value(await adapter.writeAtomic('last.txt', text(content)), content)
      expect(decode(value(await adapter.read('last.txt'), 'read')) === '3', 'last')
    },
  },
  {
    id: 'C14',
    title: 'writes to different files at the same time all land',
    async run({ adapter }) {
      const names = Array.from({ length: 8 }, (_, i) => `many/file-${i}.txt`)
      const results = await Promise.all(names.map(name => adapter.writeAtomic(name, text(name))))
      results.forEach((result, i) => value(result, names[i]))
      for (const name of names) expect(decode(value(await adapter.read(name), name)) === name, `${name} content`)
    },
  },
  {
    id: 'C15',
    title: 'under a lock, several createIfAbsent of the same file at the same time: exactly one creates it',
    async run({ adapter, locks }) {
      const results = await Promise.all(
        ['A', 'B', 'C', 'D'].map(who => locks.run('project-1', () => adapter.createIfAbsent('race/winner.txt', text(who))))
      )
      const created = results.map(result => value(result, 'create').created)
      expect(created.filter(Boolean).length === 1, `created: ${JSON.stringify(created)}`)
      const winner = decode(value(await adapter.read('race/winner.txt'), 'read'))
      expect(winner === 'A', `the first in line wins: ${winner}`)
    },
  },
  {
    id: 'C16',
    title: 'under a lock, createIfAbsent with the same bytes from many callers is idempotent (content-addressed case)',
    async run({ adapter, locks }) {
      const content = text('identical content')
      const name = `blobs/${await sha256(content)}.bin`
      const results = await Promise.all(Array.from({ length: 6 }, () => locks.run('project-1', () => adapter.createIfAbsent(name, content))))
      expect(results.filter(result => value(result, 'create').created).length === 1, 'one creator')
      expect(bytesEqual(value(await adapter.read(name), 'read'), content), 'content')
      expect(value(await adapter.list('blobs'), 'list').length === 1, 'one file')
    },
  },
  {
    id: 'C17',
    title: 'read with maxBytes refuses a file over the limit (too-large) without loading it, and reads one at or under it',
    async run({ adapter }) {
      value(await adapter.writeAtomic('big/sixteen.bin', new Uint8Array(16).fill(7)), 'write')
      value(await adapter.writeAtomic('big/empty.bin', new Uint8Array()), 'write empty')
      code(await adapter.read('big/sixteen.bin', { maxBytes: 15 }), 'too-large', 'one byte over')
      expect(value(await adapter.read('big/sixteen.bin', { maxBytes: 16 }), 'exactly at the limit').length === 16, 'at the limit')
      expect(value(await adapter.read('big/sixteen.bin', { maxBytes: 1000 }), 'under').length === 16, 'under the limit')
      expect(value(await adapter.read('big/empty.bin', { maxBytes: 0 }), 'empty at limit 0').length === 0, 'empty file, limit 0')
      code(await adapter.read('big/sixteen.bin', { maxBytes: 0 }), 'too-large', 'limit 0')
      expect(value(await adapter.read('big/sixteen.bin'), 'no limit').length === 16, 'without a limit it reads as before')
      code(await adapter.read('big/missing.bin', { maxBytes: 5 }), 'not-found', 'missing with a limit')
    },
  },
  {
    id: 'C18',
    title: 'size tells the physical size without reading; not-found, type-mismatch and invalid-path as read does',
    async run({ adapter }) {
      value(await adapter.writeAtomic('s/a.bin', new Uint8Array(1234)), 'write')
      value(await adapter.writeAtomic('s/empty.bin', new Uint8Array()), 'write empty')
      expect(value(await adapter.size('s/a.bin'), 'size') === 1234, 'size 1234')
      expect(value(await adapter.size('s/empty.bin'), 'size empty') === 0, 'size 0')
      code(await adapter.size('s/missing.bin'), 'not-found', 'missing')
      code(await adapter.size('s'), 'type-mismatch', 'a folder')
      code(await adapter.size('s/a.bin/inner'), 'type-mismatch', 'a folder inside a file')
      code(await adapter.size('../x'), 'invalid-path', 'invalid')
    },
  },
]

export interface ConformanceOptions {
  locks?: LockProvider
  // Runs only these ids, when given
  only?: string[]
}

// Each case gets a new empty adapter from `fresh`. A thrown error is the failure of that case, never of the run.
export async function runConformance(fresh: () => Promise<StorageAdapter>, options: ConformanceOptions = {}): Promise<CaseResult[]> {
  const results: CaseResult[] = []
  for (const testCase of CONFORMANCE) {
    if (options.only && !options.only.includes(testCase.id)) continue
    try {
      await testCase.run({ adapter: await fresh(), locks: options.locks ?? bestLocks() })
      results.push({ id: testCase.id, title: testCase.title, status: 'pass' })
    } catch (error) {
      results.push({ id: testCase.id, title: testCase.title, status: 'fail', detail: error instanceof Error ? error.message : String(error) })
    }
  }
  return results
}
