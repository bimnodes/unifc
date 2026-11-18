// P1-04b — Conformance battery of the blob store: the same cases over the simulated file system, the FSA adapter on fake handles
// (Node) and OPFS in real browsers. Like conformance.ts it imports nothing from Node and checks only what the store promises.
// The "outside world" (damage, a cut that left an empty file) is made with the adapter itself, because that is all a browser lets
// a test do; the store never uses it.

import { createBlobStore, blobDirectory, type BlobRef, type BlobStore } from './blobStore.ts'
import type { StorageAdapter } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { sha256 } from './sha256.ts'
import type { CaseResult } from './conformance.ts'

export interface BlobConformanceContext {
  adapter: StorageAdapter
  locks: LockProvider
  // A store over the same adapter, with its own limits
  store: (maxBytes?: number) => BlobStore
}

export interface BlobConformanceCase {
  id: string
  title: string
  run: (context: BlobConformanceContext) => Promise<void>
}

const text = (value: string) => new TextEncoder().encode(value)

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function refOf(bytes: Uint8Array): Promise<BlobRef> {
  return { hash: await sha256(bytes), size: bytes.length }
}

async function attemptsOf(adapter: StorageAdapter, ref: BlobRef): Promise<string[]> {
  const listed = await adapter.list(blobDirectory(ref.hash))
  return listed.ok ? listed.value.map(entry => entry.name) : []
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, i) => value === b[i])

export const BLOB_CONFORMANCE: BlobConformanceCase[] = [
  {
    id: 'B01',
    title: 'put then get returns the same bytes, verified: all 256 values, empty, and 1 MiB',
    async run({ store }) {
      const blobs = store()
      for (const data of [Uint8Array.from({ length: 256 }, (_, i) => i), new Uint8Array(), Uint8Array.from({ length: 1024 * 1024 }, (_, i) => (i * 13 + 5) & 255)]) {
        const put = await blobs.put(data)
        expect(put.ok && put.status === 'stored', `put ${data.length}: ${JSON.stringify(put)}`)
        expect(put.ref.hash === (await sha256(data)) && put.ref.size === data.length, 'ref')
        const got = await blobs.get(put.ref)
        expect(got.ok && sameBytes(got.bytes, data), `get ${data.length}`)
      }
    },
  },
  {
    id: 'B02',
    title: 'putting the same content again is idempotent: it finds the verified blob and writes nothing',
    async run({ store, adapter }) {
      const blobs = store()
      const data = text('idempotent')
      const first = await blobs.put(data)
      const second = await blobs.put(data)
      expect(first.ok && second.ok && first.status === 'stored' && second.status === 'exists', 'statuses')
      expect((await attemptsOf(adapter, first.ref)).length === 1, 'exactly one attempt file')
    },
  },
  {
    id: 'B03',
    title: 'a blob that was never stored is not-found, and has() says false',
    async run({ store }) {
      const blobs = store()
      const ref = await refOf(text('never stored'))
      const got = await blobs.get(ref)
      expect(!got.ok && got.code === 'not-found', 'not-found')
      const has = await blobs.has(ref)
      expect(has.ok && has.value === false, 'has false')
    },
  },
  {
    id: 'B04',
    title: 'a corrupt blob is rejected as corrupt and left exactly as found; storing again writes another attempt and get returns the good one',
    async run({ store, adapter }) {
      const blobs = store()
      const data = text('damaged afterwards')
      const put = await blobs.put(data)
      expect(put.ok, 'put')
      const path = `${blobDirectory(put.ref.hash)}/${put.attempt}`
      const damaged = Uint8Array.from(data)
      damaged[2] ^= 1
      expect((await adapter.writeAtomic(path, damaged)).ok, 'the test damages the file')

      const got = await blobs.get(put.ref)
      expect(!got.ok && got.code === 'corrupt', `corrupt: ${JSON.stringify(got.ok ? 'ok' : got.code)}`)
      const stillDamaged = await adapter.read(path)
      expect(stillDamaged.ok && sameBytes(stillDamaged.value, damaged), 'the corrupt file was not touched')

      const again = await blobs.put(data)
      expect(again.ok && again.status === 'stored' && again.attempt !== put.attempt, 'another attempt')
      const good = await blobs.get(put.ref)
      expect(good.ok && sameBytes(good.bytes, data), 'the good copy is returned')
      const afterwards = await adapter.read(path)
      expect(afterwards.ok && sameBytes(afterwards.value, damaged), 'the corrupt file is still there, still untouched')
    },
  },
  {
    id: 'B05',
    title: 'an empty file left by an interrupted attempt is ignored, never overwritten; the retry writes another attempt',
    async run({ store, adapter }) {
      const blobs = store()
      const data = text('interrupted before close')
      const ref = await refOf(data)
      const emptyPath = `${blobDirectory(ref.hash)}/00000000000000000000000000000000.bin`
      expect((await adapter.createIfAbsent(emptyPath, new Uint8Array())).ok, 'the test leaves an empty attempt')

      const before = await blobs.get(ref)
      expect(!before.ok && before.code === 'corrupt' && before.ignored[0]?.reason === 'empty', 'an empty attempt is not a blob')
      const put = await blobs.put(data)
      expect(put.ok && put.status === 'stored', 'the retry stores it')
      const stillEmpty = await adapter.read(emptyPath)
      expect(stillEmpty.ok && stillEmpty.value.length === 0, 'the empty file is untouched')
      expect((await blobs.get(ref)).ok, 'and the blob is readable')
    },
  },
  {
    id: 'B06',
    title: 'unexpected entries next to the attempts (a stray file, a folder) are ignored and reported, never touched',
    async run({ store, adapter }) {
      const blobs = store()
      const data = text('with strangers around')
      const ref = await refOf(data)
      const dir = blobDirectory(ref.hash)
      expect((await adapter.writeAtomic(`${dir}/notes.txt`, text('not an attempt'))).ok, 'stray file')
      expect((await adapter.writeAtomic(`${dir}/folder/inner.bin`, text('x'))).ok, 'stray folder')

      const put = await blobs.put(data)
      expect(put.ok && put.ignored.some(item => item.name === 'notes.txt') && put.ignored.some(item => item.name === 'folder'), 'reported')
      const notes = await adapter.read(`${dir}/notes.txt`)
      expect(notes.ok && sameBytes(notes.value, text('not an attempt')), 'the stray file is untouched')
    },
  },
  {
    id: 'B07',
    title: 'a wrong size, a malformed reference and a content over the limit are refused; a reference over the limit is too-large; the limit itself is allowed',
    async run({ store, adapter }) {
      const blobs = store(16)
      const put = await blobs.put(text('1234567890abcdef'))
      expect(put.ok, 'exactly at the limit')
      const wrongSize = await blobs.get({ hash: put.ref.hash, size: put.ref.size - 1 })
      expect(!wrongSize.ok && wrongSize.code === 'corrupt', 'the size must match too (judged by the physical size, without reading)')
      const malformed = await blobs.get({ hash: 'nope', size: 1 })
      expect(!malformed.ok && malformed.code === 'invalid-input', 'malformed ref')
      const tooBig = await blobs.put(text('1234567890abcdefX'))
      expect(!tooBig.ok && tooBig.code === 'too-large' && tooBig.outcome === 'not-stored', 'content too large')
      expect((await attemptsOf(adapter, await refOf(text('1234567890abcdefX')))).length === 0, 'nothing written for it')
      const bigRef = { hash: put.ref.hash, size: 17 }
      const gotBig = await blobs.get(bigRef)
      expect(!gotBig.ok && gotBig.code === 'too-large', 'a reference over the limit is too-large, not corrupt')
      const hasBig = await blobs.has(bigRef)
      const inspectBig = await blobs.inspect(bigRef)
      expect(!hasBig.ok && hasBig.code === 'too-large' && !inspectBig.ok && inspectBig.code === 'too-large', 'has and inspect too')
    },
  },
  {
    id: 'B08',
    title: 'under a lock, several writers of the same content: one stores it, the rest find it verified; one attempt file',
    async run({ store, adapter, locks }) {
      const blobs = [store(), store(), store(), store()]
      const data = text('same content from four writers')
      void locks
      const results = await Promise.all(blobs.map(blob => blob.put(data)))
      expect(results.every(result => result.ok), 'all ok')
      expect(results.filter(result => result.ok && result.status === 'stored').length === 1, 'exactly one writer stored it')
      expect((await attemptsOf(adapter, await refOf(data))).length === 1, 'one attempt file')
    },
  },
  {
    id: 'B09',
    title: 'writers of different content at the same time do not disturb each other',
    async run({ store }) {
      const blobs = store()
      const items = Array.from({ length: 6 }, (_, i) => text(`independent block ${i}`))
      const results = await Promise.all(items.map(item => blobs.put(item)))
      for (const [i, result] of results.entries()) {
        expect(result.ok && result.status === 'stored', `put ${i}`)
        const got = await blobs.get(result.ref)
        expect(got.ok && sameBytes(got.bytes, items[i]), `get ${i}`)
      }
    },
  },
  {
    id: 'B10',
    title: 'inspect reports every attempt (valid, empty, wrong size, stray) and writes nothing',
    async run({ store, adapter }) {
      const blobs = store()
      const data = text('inspected')
      const put = await blobs.put(data)
      expect(put.ok, 'put')
      const dir = blobDirectory(put.ref.hash)
      await adapter.createIfAbsent(`${dir}/00000000000000000000000000000000.bin`, new Uint8Array())
      await adapter.createIfAbsent(`${dir}/000000000000000000000000000000aa.bin`, text('something else entirely'))
      await adapter.createIfAbsent(`${dir}/extra.txt`, text('x'))
      const before = (await attemptsOf(adapter, put.ref)).join(',')

      const report = await blobs.inspect(put.ref)
      expect(report.ok, 'inspect ok')
      const statuses = Object.fromEntries(report.attempts.map(attempt => [attempt.name, attempt.status]))
      expect(statuses['00000000000000000000000000000000.bin'] === 'empty' && statuses['000000000000000000000000000000aa.bin'] === 'size-mismatch' && statuses['extra.txt'] === 'unexpected-entry', JSON.stringify(statuses))
      expect(Object.values(statuses).filter(status => status === 'valid').length === 1, 'one valid')
      expect((await attemptsOf(adapter, put.ref)).join(',') === before, 'nothing was written')
    },
  },
  {
    id: 'B11',
    title: 'an attempt file that is physically over the limit is reported as oversized, never loaded as a blob, and left untouched; the content is stored in another attempt',
    async run({ store, adapter }) {
      const blobs = store(16)
      const data = text('small content')
      const ref = await refOf(data)
      const dir = blobDirectory(ref.hash)
      const huge = new Uint8Array(64).fill(9)
      const hugeName = `${'e'.repeat(32)}.bin`
      expect((await adapter.createIfAbsent(`${dir}/${hugeName}`, huge)).ok, 'the test plants an oversized attempt')

      const before = await blobs.get(ref)
      expect(!before.ok && before.code === 'corrupt' && before.ignored[0]?.reason === 'oversized', `oversized, not too-large: ${JSON.stringify(before)}`)
      const report = await blobs.inspect(ref)
      expect(report.ok && report.attempts[0].status === 'oversized' && report.attempts[0].size === 64, 'inspect reports it with its physical size')

      const put = await blobs.put(data)
      expect(put.ok && put.status === 'stored' && put.ignored.some(item => item.name === hugeName && item.reason === 'oversized'), 'stored elsewhere')
      const untouched = await adapter.read(`${dir}/${hugeName}`)
      expect(untouched.ok && sameBytes(untouched.value, huge), 'the oversized file is untouched')
      expect((await blobs.get(ref)).ok, 'the blob reads back')
    },
  },
  {
    id: 'B12',
    title: 'a corrupt attempt bigger than its small reference is rejected by its physical size alone',
    async run({ store, adapter }) {
      const blobs = store()
      const data = text('tiny')
      const ref = await refOf(data)
      const bigName = `${'d'.repeat(32)}.bin`
      expect((await adapter.createIfAbsent(`${blobDirectory(ref.hash)}/${bigName}`, new Uint8Array(4096).fill(1))).ok, 'plant a bigger file')
      const got = await blobs.get(ref)
      expect(!got.ok && got.code === 'corrupt' && got.ignored[0]?.reason === 'size-mismatch', JSON.stringify(got))
      const put = await blobs.put(data)
      expect(put.ok && put.status === 'stored', 'stored in another attempt')
    },
  },
]

export interface BlobConformanceOptions {
  locks?: LockProvider
  only?: string[]
}

export async function runBlobConformance(fresh: () => Promise<StorageAdapter>, options: BlobConformanceOptions = {}): Promise<CaseResult[]> {
  const results: CaseResult[] = []
  for (const testCase of BLOB_CONFORMANCE) {
    if (options.only && !options.only.includes(testCase.id)) continue
    try {
      const adapter = await fresh()
      const locks = options.locks ?? bestLocks()
      await testCase.run({ adapter, locks, store: (maxBytes?: number) => createBlobStore(adapter, { locks, maxBytes }) })
      results.push({ id: testCase.id, title: testCase.title, status: 'pass' })
    } catch (error) {
      results.push({ id: testCase.id, title: testCase.title, status: 'fail', detail: error instanceof Error ? error.message : String(error) })
    }
  }
  return results
}
