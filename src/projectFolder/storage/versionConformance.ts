// P1-04c — Conformance battery of the version store (commits and HEAD): the same cases over the simulated file system, the FSA adapter
// on fake handles (Node) and OPFS in real browsers. Imports nothing from Node. The "outside world" (a cut that left an empty slot, a
// damaged file, a rival commit) is made with the adapter itself, because that is all a browser lets a test do.

import { createBlobStore } from './blobStore.ts'
import { SLOT_FILES, commitDirectory, encodeCommit } from './commitFormat.ts'
import type { CaseResult } from './conformance.ts'
import type { StorageAdapter } from './contract.ts'
import { bestLocks, type LockProvider } from './locks.ts'
import { READ_ONLY_MEMBERS, readOnly } from './readOnly.ts'
import { recover } from './recover.ts'
import { planRepair, repair } from './repair.ts'
import { MANIFEST_PATH, MIGRATION_ROOT, READABLE_COPY_PATH, migrate, planMigration, scanManifestBackups } from '../binding/migration.ts'
import { classifyManifest } from '../binding/manifest.ts'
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

// Every file of the folder with its size: what "recover changed nothing" is compared with
async function snapshot(adapter: StorageAdapter, directory = ''): Promise<string[]> {
  const listed = await adapter.list(directory)
  if (!listed.ok) return listed.code === 'not-found' ? [] : [`${directory}!${listed.code}`]
  const out: string[] = []
  for (const entry of listed.value) {
    const path = directory === '' ? entry.name : `${directory}/${entry.name}`
    if (entry.kind === 'directory') out.push(...(await snapshot(adapter, path)))
    else {
      const sized = await adapter.size(path)
      out.push(`${path}:${sized.ok ? sized.value : sized.code}`)
    }
  }
  return out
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
  {
    id: 'V09',
    title: 'recover (read-only) on a clean folder: complete, every version recoverable down to the origin, the folder untouched',
    async run({ versions, adapter }) {
      const store = versions()
      for (const content of ['one', 'two', 'three']) expect((await save(store, content)).ok, 'save')
      const before = await snapshot(adapter)
      const result = await recover(readOnly(adapter))
      expect(result.ok, 'recover ran')
      const { report } = result
      expect(report.complete && report.chainVerified && report.head.state === 'official' && report.head.generation === 3, 'complete, official 3')
      expect(report.recoverable.map(version => version.generation).join() === '1,2,3', 'recoverable 1,2,3')
      expect(report.candidate?.generation === 3 && report.candidate.isOfficial, 'candidate is the official version')
      expect(JSON.stringify(await snapshot(adapter)) === JSON.stringify(before), 'recover changed nothing')
    },
  },
  {
    id: 'V10',
    title: 'recover: a corrupt blob in the middle of the chain makes it and every later version not recoverable; the older ones are, and nothing is chosen',
    async run({ versions, adapter }) {
      const store = versions()
      await save(store, 'one')
      const two = await save(store, 'two and a bit more')
      await save(store, 'three')
      expect(two.ok, 'second save')
      const dir = `blobs/${two.ref.hash.slice(0, 2)}/${two.ref.hash}`
      const listed = await adapter.list(dir)
      expect(listed.ok && listed.value.length === 1, 'one blob attempt')
      const damaged = text('same length but different!')
      expect((await adapter.writeAtomic(`${dir}/${listed.value[0].name}`, damaged.slice(0, two.ref.size))).ok, 'the test damages the blob')
      const before = await snapshot(adapter)
      const result = await recover(readOnly(adapter))
      expect(result.ok, 'recover ran')
      const { report } = result
      expect(report.head.state === 'official' && report.head.generation === 3, 'HEAD itself still reads as official 3')
      expect(report.recoverable.map(version => version.generation).join() === '1', 'only generation 1 is recoverable')
      expect(report.versions[1].brokenAt?.problem === 'blob-corrupt' && report.versions[2].brokenAt?.generation === 2, 'the oldest cause is reported')
      expect(report.candidate?.generation === 1 && !report.candidate.isOfficial && report.candidate.newerUnverifiable === 2, 'a single recoverable tip is data, not a choice')
      expect(JSON.stringify(await snapshot(adapter)) === JSON.stringify(before), 'recover changed nothing')
    },
  },
  {
    id: 'V11',
    title: 'recover: a fork anywhere in the history is ambiguous, with no candidate, and both branches are listed',
    async run({ versions, adapter }) {
      const store = versions()
      const one = await save(store, 'one')
      const two = await save(store, 'two')
      expect(one.ok && two.ok, 'saves')
      const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: one.commitId, ifc: two.ref, appVersion: 'rival', instanceId: null, clientId: null })
      expect((await adapter.createIfAbsent(`${commitDirectory(2, rival.id)}/${'1'.repeat(32)}.json`, rival.bytes)).ok, 'the test writes the rival')
      const result = await recover(readOnly(adapter))
      expect(result.ok, 'recover ran')
      const { report } = result
      expect(report.ambiguous && report.candidate === null, 'ambiguous, no candidate')
      expect(report.forks.some(fork => fork.kind === 'same-generation' && fork.commits.length === 2), 'both branches listed')
      expect(report.head.state === 'unknown' && report.head.reason === 'fork', 'HEAD reports the fork')
    },
  },
  {
    id: 'V12',
    title: 'recover: what a cut leaves (an empty slot, a commit never published) is reported as pending, not as a fork, and nothing is repaired',
    async run({ versions, adapter }) {
      const store = versions()
      await save(store, 'one')
      await save(store, 'two')
      expect((await adapter.writeAtomic(SLOT_FILES.b, new Uint8Array())).ok, 'the test empties the slot')
      const before = await snapshot(adapter)
      const result = await recover(readOnly(adapter))
      expect(result.ok, 'recover ran')
      const { report } = result
      expect(report.head.state === 'official' && report.head.generation === 1 && report.head.pending.length === 1 && report.forks.length === 0, 'official 1, one pending, no fork')
      expect(report.findings.some(finding => finding.code === 'pending-commit') && report.findings.some(finding => finding.code === 'slot-empty'), 'findings')
      expect(JSON.stringify(await snapshot(adapter)) === JSON.stringify(before), 'recover changed nothing')
    },
  },
  {
    id: 'V13',
    title: 'the read-only view has exactly the five read members and no write, and recover over it works',
    async run({ adapter }) {
      const view = readOnly(adapter)
      expect(Object.keys(view).sort().join() === [...READ_ONLY_MEMBERS].sort().join(), 'five members')
      expect(Object.isFrozen(view) && !('writeAtomic' in view) && !('createIfAbsent' in view), 'frozen, no write')
      const result = await recover(view)
      expect(result.ok && result.report.head.state === 'none' && result.report.complete, 'an empty folder reads as none')
    },
  },
  {
    id: 'V14',
    title: 'repair R1: a damaged HEAD slot is backed up, rewritten to the only recoverable version and verified; the same plan is then already applied',
    async run({ versions, adapter, locks }) {
      const store = versions()
      await save(store, 'one')
      await save(store, 'two')
      const damaged = text('this is not a slot')
      expect((await adapter.writeAtomic(SLOT_FILES.b, damaged)).ok, 'the test damages the slot')
      const report = await recover(readOnly(adapter), { mode: 'chain' })
      expect(report.ok && report.report.candidate !== null, 'one recoverable version')
      const planned = await planRepair(report.report, { commitId: report.report.candidate.commitId })
      expect(planned.ok && planned.plan.action === 'R1' && planned.plan.target === 'b', 'an R1 plan for slot b')
      const plan = planned.plan
      expect((await repair(adapter, plan, { locks })).ok === false, 'without the confirmation nothing is done')
      const done = await repair(adapter, plan, { confirmed: plan.planId, locks })
      expect(done.ok && done.status === 'repaired' && done.generation === 2, JSON.stringify(done))
      const backup = await adapter.read(done.backup as string)
      expect(backup.ok && new TextDecoder().decode(backup.value) === 'this is not a slot', 'the backup holds the original bytes')
      const head = await store.readHead({ projectId: PROJECT })
      expect(head.state === 'official' && head.generation === 2, 'HEAD is official at generation 2')
      const again = await repair(adapter, plan, { confirmed: plan.planId, locks })
      expect(again.ok && again.status === 'already-applied', 'already applied, nothing written')
    },
  },
  {
    id: 'V15',
    title: 'repair R2: a commit never published is published in the inactive slot after backing up the slot it replaces',
    async run({ versions, adapter, locks }) {
      const store = versions()
      for (const content of ['one', 'two', 'three']) await save(store, content)
      // Generation 4 written but never published: its commit exists, HEAD still says 3 (the test writes the commit like a cut save leaves it)
      const head = await store.readHead({ projectId: PROJECT })
      expect(head.state === 'official' && head.generation === 3, 'official 3')
      const pending = await encodeCommit({ format: 1, projectId: PROJECT, generation: 4, parent: head.commitId, ifc: head.ref, appVersion: 'conformance', instanceId: null, clientId: null })
      expect((await adapter.createIfAbsent(`${commitDirectory(4, pending.id)}/${'2'.repeat(32)}.json`, pending.bytes)).ok, 'the test writes the commit')
      const before = await adapter.read(SLOT_FILES.b)
      expect(before.ok, 'slot b holds the previous HEAD (generation 2)')
      const report = await recover(readOnly(adapter), { mode: 'chain' })
      expect(report.ok && report.report.head.pending.length === 1, 'one pending commit')
      const planned = await planRepair(report.report, { commitId: pending.id })
      expect(planned.ok && planned.plan.action === 'R2' && planned.plan.backup.kind === 'bytes', 'R2 with a backup of the slot it replaces')
      const done = await repair(adapter, planned.plan, { confirmed: planned.plan.planId, locks })
      expect(done.ok && done.status === 'repaired' && done.generation === 4, JSON.stringify(done))
      const backup = await adapter.read(done.backup as string)
      expect(backup.ok && before.ok && new TextDecoder().decode(backup.value) === new TextDecoder().decode(before.value), 'the replaced HEAD was kept byte for byte')
      const after = await store.readHead({ projectId: PROJECT })
      expect(after.state === 'official' && after.generation === 4, 'official 4')
    },
  },
  {
    id: 'V16',
    title: 'repair refuses to plan from a fork or from a head-mode observation, and never executes a plan that is not intact',
    async run({ versions, adapter, locks }) {
      const store = versions()
      const one = await save(store, 'one')
      const two = await save(store, 'two')
      expect(one.ok && two.ok, 'saves')
      expect((await adapter.writeAtomic(SLOT_FILES.b, text('damaged'))).ok, 'the test damages the slot')
      // 'head' mode observes; it never enables a repair
      const head = await recover(readOnly(adapter), { mode: 'head' })
      expect(head.ok, 'head mode ran')
      const headPlan = await planRepair(head.report, { commitId: two.commitId })
      expect(!headPlan.ok && headPlan.refusals.some(refusal => refusal.code === 'not-chain-verified'), 'head mode cannot be repaired from')
      // A fork blocks everything
      const rival = await encodeCommit({ format: 1, projectId: PROJECT, generation: 2, parent: one.commitId, ifc: two.ref, appVersion: 'rival', instanceId: null, clientId: null })
      expect((await adapter.createIfAbsent(`${commitDirectory(2, rival.id)}/${'1'.repeat(32)}.json`, rival.bytes)).ok, 'the test writes the rival')
      const forked = await recover(readOnly(adapter), { mode: 'chain' })
      expect(forked.ok, 'chain mode ran')
      const refused = await planRepair(forked.report, { commitId: two.commitId })
      expect(!refused.ok && refused.refusals.some(refusal => refusal.code === 'fork'), 'a fork is never repaired')
      expect(forked.report.repairBlockers.includes('fork') && forked.report.candidate === null, 'blocked, no candidate')
      // No plan, no confirmation: nothing runs
      const fake = await repair(adapter, { planId: 'f'.repeat(64) } as never, { confirmed: 'f'.repeat(64), locks })
      expect(!fake.ok && fake.status === 'invalid-plan', 'a made-up plan is not a plan')
    },
  },
  {
    id: 'V17',
    title: 'migration 1 to 2: the format 1 manifest is backed up twice, verified, replaced by the canonical format 2 one, and the same plan is then already applied',
    async run({ versions, adapter, locks }) {
      const store = versions()
      await save(store, 'one')
      const original = JSON.stringify({ app: 'UniFC', format: 1, createdAt: '2026-11-18T09:30:00.000Z' }, null, 2) + '\n'
      expect((await adapter.writeAtomic(MANIFEST_PATH, text(original))).ok, 'the test writes a format 1 manifest')
      const recovered = await recover(readOnly(adapter), { projectId: PROJECT, mode: 'chain' })
      expect(recovered.ok, 'recover ran')
      const scan = await scanManifestBackups(readOnly(adapter))
      const manifest = await adapter.read(MANIFEST_PATH)
      expect(manifest.ok, 'the manifest reads')
      const planned = await planMigration({ projectId: PROJECT, manifest: manifest.value, report: recovered.report, backups: scan })
      expect(planned.ok, JSON.stringify(planned))
      const plan = planned.plan
      expect(!(await migrate(adapter, plan, { locks })).ok, 'without the confirmation nothing is done')
      const done = await migrate(adapter, plan, { confirmed: plan.migrationId, locks })
      expect(done.ok && done.status === 'migrated', JSON.stringify(done))
      const written = await adapter.read(MANIFEST_PATH)
      expect(written.ok, 'the manifest reads')
      const kind = classifyManifest(written.value)
      expect(kind.kind === 'v2' && kind.manifest.instanceId === plan.instanceId && kind.manifest.projectId === PROJECT, 'the manifest is the planned format 2 one')
      const copy = await adapter.read(READABLE_COPY_PATH)
      expect(copy.ok && new TextDecoder().decode(copy.value) === original, 'the readable copy holds the original byte for byte')
      const backups = await scanManifestBackups(readOnly(adapter))
      expect(backups.verdict === 'unique' && backups.candidates.length === 2, 'a verified backup under recovery/ as well')
      const again = await migrate(adapter, plan, { confirmed: plan.migrationId, locks })
      expect(again.ok && again.status === 'already-applied', 'already applied, nothing written')
    },
  },
  {
    id: 'V18',
    title: 'migration: an empty manifest is restored only from backups that all agree; with a contradictory copy the answer is ambiguous-backups and nothing is chosen',
    async run({ versions, adapter, locks }) {
      const store = versions()
      await save(store, 'one')
      const original = JSON.stringify({ app: 'UniFC', format: 1, createdAt: '2026-11-18T09:30:00.000Z' }, null, 2) + '\n'
      expect((await adapter.writeAtomic(MANIFEST_PATH, text(original))).ok, 'a format 1 manifest')
      const first = await recover(readOnly(adapter), { projectId: PROJECT, mode: 'chain' })
      expect(first.ok, 'recover ran')
      const manifest = await adapter.read(MANIFEST_PATH)
      expect(manifest.ok, 'the manifest reads')
      const planned = await planMigration({ projectId: PROJECT, manifest: manifest.value, report: first.report, backups: await scanManifestBackups(readOnly(adapter)) })
      expect(planned.ok, 'planned')
      expect((await migrate(adapter, planned.plan, { confirmed: planned.plan.migrationId, locks })).ok, 'migrated')

      // The manifest is lost (emptied): the backups agree, so a restoration can be planned
      expect((await adapter.writeAtomic(MANIFEST_PATH, new Uint8Array())).ok, 'the test empties the manifest')
      const agreeing = await scanManifestBackups(readOnly(adapter))
      expect(agreeing.verdict === 'unique' && agreeing.source !== null, 'every copy agrees')
      const recovered = await recover(readOnly(adapter), { projectId: PROJECT, mode: 'chain' })
      expect(recovered.ok, 'recover ran again')
      const restore = await planMigration({ projectId: PROJECT, manifest: new Uint8Array(), report: recovered.report, backups: agreeing })
      expect(restore.ok && restore.plan.source.origin === 'backup', 'a restoration is planned from the backup')

      // Another copy that says something else appears: nothing is chosen
      const other = JSON.stringify({ app: 'UniFC', format: 1, createdAt: '2020-01-01T00:00:00.000Z' }, null, 2) + '\n'
      expect((await adapter.createIfAbsent(`${MIGRATION_ROOT}/${'9'.repeat(64)}/manifest-v1.${'7'.repeat(32)}.bak`, text(other))).ok, 'the test adds a contradictory copy')
      const ambiguous = await scanManifestBackups(readOnly(adapter))
      expect(ambiguous.verdict === 'ambiguous' && ambiguous.source === null, 'ambiguous, no source')
      const refused = await planMigration({ projectId: PROJECT, manifest: new Uint8Array(), report: recovered.report, backups: ambiguous })
      expect(!refused.ok && refused.refusals.some(item => item.code === 'ambiguous-backups'), 'no plan: ambiguous-backups')
      const stale = await migrate(adapter, restore.plan, { confirmed: restore.plan.migrationId, locks })
      expect(!stale.ok && stale.status === 'ambiguous-backups', 'the old plan is not applied either')
      const still = await adapter.read(MANIFEST_PATH)
      expect(still.ok && still.value.length === 0, 'the manifest was not touched')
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
