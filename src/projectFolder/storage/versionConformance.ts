// P1-04c — Conformance battery of the version store (commits and HEAD): the same cases over the simulated file system, the FSA adapter
// on fake handles (Node) and OPFS in real browsers. Imports nothing from Node. The "outside world" (a cut that left an empty slot, a
// damaged file, a rival commit) is made with the adapter itself, because that is all a browser lets a test do.

import { createBlobStore } from './blobStore.ts'
import { SLOT_FILES, commitDirectory, encodeCommit } from './commitFormat.ts'
import type { CaseResult } from './conformance.ts'
import type { StorageAdapter } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { createVersionStore, type VersionStore } from './versionStore.ts'

export interface VersionConformanceContext {
  adapter: StorageAdapter
  locks: LockProvider
  // A version store over the same adapter
  versions: (maxBytes?: number) => VersionStore
}

export interface VersionConformanceCase {
  id: string
  title: string
  run: (context: VersionConformanceContext) => Promise<void>
}

const PROJECT = 'ConformanceProject0000'
const text = (value: string) => new TextEncoder().encode(value)

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const save = (store: VersionStore, content: string) => store.save({ projectId: PROJECT, bytes: text(content) })

export const VERSION_CONFORMANCE: VersionConformanceCase[] = [
  {
    id: 'V01',
    title: 'an empty folder has no official version; the first save is generation 1, saved and verified; HEAD reads it back',
    async run({ versions }) {
      const store = versions()
      expect((await store.readHead()).state === 'none', 'none first')
      const result = await save(store, 'first version')
      expect(result.ok && result.status === 'saved' && result.generation === 1 && !result.recoveredAfterError, JSON.stringify(result))
      const head = await store.readHead({ projectId: PROJECT })
      expect(head.state === 'official' && head.generation === 1 && head.slot === 'a' && head.blobVerified, 'official, generation 1, slot a')
    },
  },
  {
    id: 'V02',
    title: 'saves alternate the two HEAD slots, generations go up one by one, and the same bytes are unchanged',
    async run({ versions }) {
      const store = versions()
      const slots: string[] = []
      for (const [i, content] of ['one', 'two', 'three'].entries()) {
        const result = await save(store, content)
        expect(result.ok && result.generation === i + 1, `generation ${i + 1}`)
        const head = await store.readHead()
        expect(head.state === 'official', 'official')
        slots.push(head.slot)
      }
      expect(slots.join() === 'a,b,a', `slots ${slots.join()}`)
      const again = await save(store, 'three')
      expect(again.ok && again.status === 'unchanged' && again.generation === 3, 'unchanged')
    },
  },
  {
    id: 'V03',
    title: 'an empty slot (what a cut leaves) does not hide the other: the older version stays official and the newer commit is pending',
    async run({ versions, adapter }) {
      const store = versions()
      await save(store, 'one')
      await save(store, 'two')
      expect((await adapter.writeAtomic(SLOT_FILES.b, new Uint8Array())).ok, 'the test empties the slot')
      const head = await store.readHead()
      expect(head.state === 'official' && head.generation === 1 && head.pending.length === 1 && head.pending[0].generation === 2, 'official 1, pending 2')
      const different = await save(store, 'something else')
      expect(!different.ok && different.code === 'pending-commit' && different.outcome === 'not-saved', 'a different content is refused')
      const same = await save(store, 'two')
      expect(same.ok && same.generation === 2, 'the same content finishes the publication')
    },
  },
  {
    id: 'V04',
    title: 'a slot with content that is not a slot (damage) is never skipped: damaged-slot, and saving is refused',
    async run({ versions, adapter }) {
      const store = versions()
      await save(store, 'one')
      await save(store, 'two')
      expect((await adapter.writeAtomic(SLOT_FILES.b, text('this is not a slot'))).ok, 'the test damages the slot')
      const head = await store.readHead()
      expect(head.state === 'unknown' && head.reason === 'damaged-slot', JSON.stringify(head.state))
      const refused = await save(store, 'three')
      expect(!refused.ok && refused.code === 'head-blocked', 'refused')
    },
  },
  {
    id: 'V05',
    title: 'a commit whose blob is corrupt is not accepted: newest-unverifiable, with the older version as data, not chosen',
    async run({ versions, adapter }) {
      const store = versions()
      await save(store, 'one')
      const two = await save(store, 'two and a bit more')
      expect(two.ok, 'second save')
      const dir = `blobs/${two.ref.hash.slice(0, 2)}/${two.ref.hash}`
      const listed = await adapter.list(dir)
      expect(listed.ok && listed.value.length === 1, 'one blob attempt')
      const path = `${dir}/${listed.value[0].name}`
      const damaged = text('same length but different!')
      expect((await adapter.writeAtomic(path, damaged.slice(0, two.ref.size))).ok, 'the test damages the blob')
      const head = await store.readHead()
      expect(head.state === 'unknown' && head.reason === 'newest-unverifiable' && head.problem === 'blob-corrupt' && head.previous?.generation === 1, JSON.stringify(head.state))
    },
  },
  {
    id: 'V06',
    title: 'a rival commit with the same generation is a fork: nothing is chosen and saving is refused',
    async run({ versions, adapter }) {
      const store = versions()
      const one = await save(store, 'one')
      expect(one.ok, 'first save')
      await save(store, 'two')
      const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: one.commitId, ifc: { hash: 'c'.repeat(64), size: 9 }, appVersion: 'rival', instanceId: null, clientId: null })
      expect((await adapter.createIfAbsent(`${commitDirectory(2, rival.id)}/${'1'.repeat(32)}.json`, rival.bytes)).ok, 'the test writes the rival')
      const head = await store.readHead()
      expect(head.state === 'unknown' && head.reason === 'fork', JSON.stringify(head.state))
      const refused = await save(store, 'three')
      expect(!refused.ok && refused.code === 'head-blocked', 'refused')
    },
  },
  {
    id: 'V07',
    title: 'under the shared lock, several saves at the same time are serialized: generations 1, 2, 3, no fork',
    async run({ versions }) {
      const [a, b, c] = [versions(), versions(), versions()]
      const results = await Promise.all([save(a, 'from a'), save(b, 'from b'), save(c, 'from c')])
      expect(results.every(result => result.ok), JSON.stringify(results.map(result => (result.ok ? 'ok' : result.code))))
      expect(results.map(result => (result.ok ? result.generation : 0)).sort().join() === '1,2,3', 'generations 1, 2, 3')
      const head = await a.readHead()
      expect(head.state === 'official' && head.generation === 3, 'official 3')
    },
  },
  {
    id: 'V08',
    title: 'a content over the limit and an invalid input are refused before anything is written',
    async run({ versions, adapter }) {
      const store = versions(8)
      const big = await save(store, '123456789')
      expect(!big.ok && big.code === 'too-large' && big.outcome === 'not-saved' && big.step === 0, 'too large')
      const invalid = await store.save({ projectId: '', bytes: text('x') })
      expect(!invalid.ok && invalid.code === 'invalid-input', 'invalid')
      const listed = await adapter.list('')
      expect(listed.ok && listed.value.length === 0, 'nothing was created')
    },
  },
]

export interface VersionConformanceOptions {
  locks?: LockProvider
  only?: string[]
}

export async function runVersionConformance(fresh: () => Promise<StorageAdapter>, options: VersionConformanceOptions = {}): Promise<CaseResult[]> {
  const results: CaseResult[] = []
  for (const testCase of VERSION_CONFORMANCE) {
    if (options.only && !options.only.includes(testCase.id)) continue
    try {
      const adapter = await fresh()
      const locks = options.locks ?? bestLocks()
      const versions = (maxBytes?: number) => createVersionStore(adapter, { blobs: createBlobStore(adapter, { locks, maxBytes }), locks, appVersion: 'conformance' })
      await testCase.run({ adapter, locks, versions })
      results.push({ id: testCase.id, title: testCase.title, status: 'pass' })
    } catch (error) {
      results.push({ id: testCase.id, title: testCase.title, status: 'fail', detail: error instanceof Error ? error.message : String(error) })
    }
  }
  return results
}
