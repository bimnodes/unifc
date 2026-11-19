// P1-04e-1 — Conformance battery of the binding store: the same cases over the in-memory store, over the IndexedDB store on a small fake
// (Node) and over REAL IndexedDB with REAL directory handles (OPFS) in the browsers. Imports nothing from Node.

import type { CaseResult } from '../storage/conformance.ts'
import type { BindingRecord, BindingStore, HandleLike } from './bindingStore.ts'
import { sameEntry } from './bindingPolicy.ts'
import { isIdentity } from './identity.ts'

export interface BindingConformanceContext {
  store: BindingStore
  // ANOTHER store over the same storage: what a page reload or a second tab opens
  again: () => BindingStore
  // Two different folders of the target
  handles: { a: HandleLike; b: HandleLike }
}

export interface BindingConformanceCase {
  id: string
  title: string
  run: (context: BindingConformanceContext) => Promise<void>
}

const PROJECT = '0AbCdEfGhIjKlMnOpQrStU'
const OTHER = '3x$Y9zQ8mN1pL5kJ2hG7fD'
const INSTANCE_A = 'a'.repeat(32)
const INSTANCE_B = 'b'.repeat(32)
const COMMIT = 'c'.repeat(64)

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const record = (handle: HandleLike, extra: Partial<BindingRecord> = {}): BindingRecord => ({
  projectId: PROJECT,
  instanceId: INSTANCE_A,
  handle,
  folderName: handle.name,
  boundAt: '2026-11-19T10:00:00.000Z',
  active: true,
  lastSeen: null,
  ...extra,
})

function value<T>(result: { ok: true; value: T } | { ok: false; code: string }, what: string): T {
  if (!result.ok) throw new Error(`${what}: ${result.code}`)
  return result.value
}

export const BINDING_CONFORMANCE: BindingConformanceCase[] = [
  {
    id: 'K01',
    title: 'the clientId is created once: 32 hexadecimal characters, the same on every call and from another store over the same storage',
    async run({ store, again }) {
      const first = value(await store.getClientId(), 'first')
      expect(isIdentity(first), `a clientId: ${first}`)
      expect(value(await store.getClientId(), 'second') === first, 'the same on the next call')
      expect(value(await again().getClientId(), 'reopened') === first, 'the same after a reload')
    },
  },
  {
    id: 'K02',
    title: 'a binding is stored with its folder handle and comes back whole; the handle that comes back is the same folder',
    async run({ store, again, handles }) {
      expect(value(await store.get(PROJECT, INSTANCE_A), 'get') === null, 'nothing yet')
      value(await store.put(record(handles.a, { lastSeen: { generation: 3, commitId: COMMIT, clientId: INSTANCE_B } })), 'put')
      for (const [name, reader] of [
        ['same store', store],
        ['another store', again()],
      ] as const) {
        const found = value(await reader.get(PROJECT, INSTANCE_A), name)
        expect(found !== null, `${name}: found`)
        expect(found.projectId === PROJECT && found.instanceId === INSTANCE_A && found.folderName === handles.a.name && found.active, `${name}: fields`)
        expect(found.lastSeen?.generation === 3 && found.lastSeen.commitId === COMMIT && found.lastSeen.clientId === INSTANCE_B, `${name}: lastSeen`)
        const compared = await sameEntry(found.handle, handles.a)
        expect(compared.comparable && compared.same, `${name}: the handle that came back is the same folder`)
        const other = await sameEntry(found.handle, handles.b)
        expect(other.comparable && !other.same, `${name}: and not the other one`)
      }
      value(await store.remove(PROJECT, INSTANCE_A), 'remove')
      expect(value(await again().get(PROJECT, INSTANCE_A), 'after remove') === null, 'removed')
    },
  },
  {
    id: 'K03',
    title: 'several bindings of a project may exist and exactly one is active: putting an active one demotes the others',
    async run({ store, again, handles }) {
      value(await store.put(record(handles.a)), 'a')
      value(await store.put(record(handles.b, { instanceId: INSTANCE_B })), 'b')
      const listed = value(await again().listByProject(PROJECT), 'list')
      expect(listed.length === 2, 'both are kept')
      expect(listed.filter(item => item.active).length === 1 && listed.find(item => item.active)?.instanceId === INSTANCE_B, 'only the last one is active')
      // An inactive record can be stored without touching the active one
      value(await store.put(record(handles.a, { active: false, lastSeen: { generation: 1, commitId: COMMIT, clientId: null } })), 'a again')
      const after = value(await store.listByProject(PROJECT), 'list again')
      expect(after.length === 2 && after.find(item => item.active)?.instanceId === INSTANCE_B, 'the active one stays')
    },
  },
  {
    id: 'K04',
    title: 'a record that is not one is refused and nothing is stored',
    async run({ store, handles }) {
      const bad: unknown[] = [
        record(handles.a, { projectId: '' }),
        record(handles.a, { instanceId: 'abc' }),
        record(handles.a, { active: 'yes' as unknown as boolean }),
        record(handles.a, { lastSeen: { generation: 0, commitId: COMMIT, clientId: null } }),
        record(handles.a, { lastSeen: { generation: 1, commitId: 'short', clientId: null } }),
        { ...record(handles.a), handle: null },
        null,
      ]
      for (const item of bad) {
        const result = await store.put(item as BindingRecord)
        expect(!result.ok && result.code === 'invalid', `refused: ${JSON.stringify(item)?.slice(0, 60)}`)
      }
      expect(value(await store.listByProject(PROJECT), 'list').length === 0, 'nothing was stored')
    },
  },
  {
    id: 'K05',
    title: 'bindings of other projects are not listed, are not demoted, and removing one removes only that one',
    async run({ store, handles }) {
      value(await store.put(record(handles.a)), 'mine')
      value(await store.put(record(handles.b, { projectId: OTHER })), 'theirs')
      value(await store.put(record(handles.b, { instanceId: INSTANCE_B, active: false })), 'mine, inactive')
      const mine = value(await store.listByProject(PROJECT), 'mine')
      expect(mine.length === 2 && mine.every(item => item.projectId === PROJECT), 'only mine')
      const theirs = value(await store.listByProject(OTHER), 'theirs')
      expect(theirs.length === 1 && theirs[0].active, 'theirs is still active')
      value(await store.remove(PROJECT, INSTANCE_B), 'remove')
      expect(value(await store.listByProject(PROJECT), 'after').length === 1, 'one left of mine')
      expect(value(await store.listByProject(OTHER), 'theirs after').length === 1, 'theirs untouched')
    },
  },
]

export interface BindingConformanceOptions {
  only?: string[]
}

// `fresh` gives a new context for every case (new storage, so cases cannot see each other)
export async function runBindingConformance(fresh: () => Promise<BindingConformanceContext>, options: BindingConformanceOptions = {}): Promise<CaseResult[]> {
  const results: CaseResult[] = []
  for (const testCase of BINDING_CONFORMANCE) {
    if (options.only && !options.only.includes(testCase.id)) continue
    try {
      await testCase.run(await fresh())
      results.push({ id: testCase.id, title: testCase.title, status: 'pass' })
    } catch (error) {
      results.push({ id: testCase.id, title: testCase.title, status: 'fail', detail: error instanceof Error ? error.message : String(error) })
    }
  }
  return results
}
