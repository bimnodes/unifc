// Runs the storage-contract conformance suite (src/projectFolder/storage/conformance.ts) over every target and writes the evidence:
//
//   simulated file system ......... Node
//   FSA adapter on fake handles ... Node
//   FSA adapter over OPFS ......... Chromium, Firefox, WebKit (real browsers, real Web Locks)
//
// Needs the dev server (`npm run dev`) because the browsers load the TypeScript modules from it.
//
//   node scripts/e2e/storage-conformance.mjs [--url http://localhost:5173] [--out <folder>]
//
// Writes conformance.json and conformance.md into --out (default: the P1-04a evidence folder). Exits 1 if any case fails on a target
// that could run; a browser whose OPFS is unusable (WebKit under Playwright on Windows, as in P0) is recorded as UNAVAILABLE.

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { FakeDir } from '../../src/projectFolder/folderFakeFs.ts'
import { BLOB_CONFORMANCE, runBlobConformance } from '../../src/projectFolder/storage/blobConformance.ts'
import { CONFORMANCE, runConformance } from '../../src/projectFolder/storage/conformance.ts'
import { VERSION_CONFORMANCE, runVersionConformance } from '../../src/projectFolder/storage/versionConformance.ts'
import { BINDING_CONFORMANCE, runBindingConformance } from '../../src/projectFolder/binding/bindingConformance.ts'
import { createIndexedDbBindingStore, createMemoryBindingStore } from '../../src/projectFolder/binding/bindingStore.ts'
import { createFakeIndexedDb } from '../../src/projectFolder/binding/fakeIndexedDb.ts'
import { createFsaAdapter } from '../../src/projectFolder/storage/fsaAdapter.ts'
import { memoryLocks } from '../../src/projectFolder/storage/locks.ts'
import { SimFs } from '../../src/projectFolder/storage/simFs.ts'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = option('--url', 'http://localhost:5173')
const out = option('--out', '02-DOCS/wiki/sdd/evidence/p1-04a-contratos-banco-pruebas')

// What runs inside the page: no outside names, because Playwright serializes it
async function inBrowser() {
  const { runConformance } = await import('/src/projectFolder/storage/conformance.ts')
  const { runBlobConformance } = await import('/src/projectFolder/storage/blobConformance.ts')
  const { runVersionConformance } = await import('/src/projectFolder/storage/versionConformance.ts')
  const { createFsaAdapter } = await import('/src/projectFolder/storage/fsaAdapter.ts')
  const { bestLocks } = await import('/src/projectFolder/storage/locks.ts')

  const root = await navigator.storage.getDirectory()
  const base = await root.getDirectoryHandle(`unifc-conformance-${crypto.randomUUID()}`, { create: true })
  let n = 0
  const fresh = async () => createFsaAdapter(await base.getDirectoryHandle(`case-${++n}`, { create: true }))
  const locks = bestLocks()
  const cases = await runConformance(fresh, { locks })
  const blobCases = await runBlobConformance(fresh, { locks })
  const versionCases = await runVersionConformance(fresh, { locks })

  // The binding store over REAL IndexedDB, with REAL directory handles (OPFS): what is stored is a structured clone of the handle
  const { runBindingConformance } = await import('/src/projectFolder/binding/bindingConformance.ts')
  const { createIndexedDbBindingStore } = await import('/src/projectFolder/binding/bindingStore.ts')
  const created = []
  const stores = []
  const track = store => (stores.push(store), store)
  const freshBinding = async () => {
    const name = `unifc-binding-test-${crypto.randomUUID()}`
    created.push(name)
    const a = await base.getDirectoryHandle(`bind-a-${name}`, { create: true })
    const b = await base.getDirectoryHandle(`bind-b-${name}`, { create: true })
    return { store: track(createIndexedDbBindingStore({ name })), again: () => track(createIndexedDbBindingStore({ name })), handles: { a, b } }
  }
  const bindingCases = await runBindingConformance(freshBinding)

  // Clean up for real: close every connection first, then delete each database. `blocked` proves nothing: only `success` means it was deleted
  // (a database that stays blocked is a failure, not a pass), and the deletion is checked by opening the name again: a database that still existed
  // would open without an upgrade; one that was deleted is created new (upgrade needed), and that probe is deleted too.
  await Promise.all(stores.map(store => store.close()))
  const waitFor = (request, timeout = 3000) =>
    new Promise(resolve => {
      let blocked = false
      const timer = setTimeout(() => resolve(blocked ? 'blocked' : 'timeout'), timeout)
      const done = outcome => (clearTimeout(timer), resolve(outcome))
      request.onsuccess = () => done('success')
      request.onerror = () => done('error')
      request.onblocked = () => (blocked = true)
    })
  const bindingCleanup = { databases: created.length, deleted: 0, failed: [] }
  for (const name of created) {
    const outcome = await waitFor(indexedDB.deleteDatabase(name))
    if (outcome !== 'success') {
      bindingCleanup.failed.push(`${name}: delete ${outcome}`)
      continue
    }
    let existed = true
    const probe = indexedDB.open(name)
    probe.onupgradeneeded = () => (existed = false)
    const probed = await waitFor(probe)
    if (probed === 'success') probe.result.close()
    const removedAgain = await waitFor(indexedDB.deleteDatabase(name))
    if (probed !== 'success' || existed || removedAgain !== 'success') bindingCleanup.failed.push(`${name}: still there after delete (probe ${probed}, existed ${existed}, cleanup ${removedAgain})`)
    else bindingCleanup.deleted++
  }

  // The official SHA-256 vectors and the canonical JSON, in the browser's own Web Crypto and JS engine
  const { sha256, sha256Text } = await import('/src/projectFolder/storage/sha256.ts')
  const { canonicalize } = await import('/src/projectFolder/storage/canonicalJson.ts')
  const vectors = {
    empty: (await sha256Text('')) === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    abc: (await sha256Text('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    millionA: (await sha256(new Uint8Array(1_000_000).fill(97))) === 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    canonical: canonicalize({ b: 1, a: [true, null, 'é'] }) === '{"a":[true,null,"é"],"b":1}',
  }
  // The test cleans its own mess with the browser's API; the product contract has no delete on purpose
  await root.removeEntry(base.name, { recursive: true }).catch(() => {})
  return { cases, blobCases, versionCases, bindingCases, bindingCleanup, locks: locks.kind, vectors }
}

// Two tabs of the same browser take the same lock at the same time: the work must not overlap
async function crossTabLock(context, page) {
  const second = await context.newPage()
  await second.goto(url)
  const work = target =>
    target.evaluate(async name => {
      const { bestLocks } = await import('/src/projectFolder/storage/locks.ts')
      const locks = bestLocks()
      const interval = { name }
      await locks.run('conformance-cross-tab', async () => {
        interval.start = performance.timeOrigin + performance.now()
        await new Promise(resolve => setTimeout(resolve, 300))
        interval.end = performance.timeOrigin + performance.now()
      })
      return { ...interval, kind: locks.kind }
    }, target === page ? 'tab-1' : 'tab-2')
  const [a, b] = await Promise.all([work(page), work(second)])
  await second.close()
  const [first, last] = [a, b].sort((x, y) => x.start - y.start)
  // The two tabs read their own clocks, and Firefox coarsens them by a few milliseconds: back-to-back intervals can seem to overlap by 1-3 ms.
  // The work holds the lock for 300 ms, so a real overlap is about 300 ms; anything over 50 ms is one.
  return { kind: a.kind, overlap: last.start < first.end - 50, overlapMs: Math.round(first.end - last.start), intervals: [a, b] }
}

const results = []

const node = async (target, fresh) => {
  const cases = await runConformance(fresh, { locks: memoryLocks() })
  const blobCases = await runBlobConformance(fresh, { locks: memoryLocks() })
  const versionCases = await runVersionConformance(fresh, { locks: memoryLocks() })
  // The binding store: in memory, and over a small fake IndexedDB (Node has none)
  const handles = () => ({ a: new FakeDir('carpeta-a'), b: new FakeDir('carpeta-b') })
  const bindingCases = target.startsWith('Simulated')
    ? await runBindingConformance(async () => {
        const store = createMemoryBindingStore()
        return { store, again: () => store, handles: handles() }
      })
    : await runBindingConformance(async () => {
        const factory = createFakeIndexedDb()
        return { store: createIndexedDbBindingStore({ factory }), again: () => createIndexedDbBindingStore({ factory }), handles: handles() }
      })
  results.push({ target, available: true, locks: 'memory', cases, blobCases, versionCases, bindingCases })
}
await node('Simulated file system (Node)', async () => new SimFs().adapter())
await node('FSA adapter on fake handles (Node)', async () => createFsaAdapter(new FakeDir('root')))

for (const [name, type] of [['Chromium', chromium], ['Firefox', firefox], ['WebKit', webkit]]) {
  let browser
  try {
    browser = await type.launch()
  } catch (error) {
    results.push({ target: `OPFS in ${name}`, available: false, reason: `browser not installed: ${String(error).split('\n')[0]}` })
    continue
  }
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(url)
    // The dev server may reload the page once while it prepares the modules it has not served before
    let outcome
    for (let attempt = 1; attempt <= 3 && !outcome; attempt++) {
      try {
        outcome = await page.evaluate(inBrowser)
      } catch (error) {
        if (attempt === 3 || !/Execution context was destroyed|navigation/.test(String(error))) throw error
        await page.goto(url)
      }
    }
    const { cases, blobCases, versionCases, bindingCases, bindingCleanup, locks, vectors } = outcome
    const entry = { target: `OPFS in ${name} (${browser.version()})`, available: true, locks, vectors, cases, blobCases, versionCases, bindingCases, bindingCleanup }
    if (locks === 'web-locks') entry.crossTabLock = await crossTabLock(context, page)
    results.push(entry)
  } catch (error) {
    results.push({ target: `OPFS in ${name} (${browser.version()})`, available: false, optional: name === 'WebKit', reason: String(error).split('\n')[0].slice(0, 300) })
  }
  await browser.close()
}

// ---- Evidence ---------------------------------------------------------------------------------------------------------------
await mkdir(out, { recursive: true })
await writeFile(join(out, 'conformance.json'), `${JSON.stringify(results, null, 2)}\n`)

const mark = (entry, id) => {
  if (!entry.available) return 'N/A'
  const found = entry.cases.find(item => item.id === id)
  return found?.status === 'pass' ? 'PASS' : 'FAIL'
}
const markVersion = (entry, id) => {
  if (!entry.available) return 'N/A'
  return entry.versionCases.find(item => item.id === id)?.status === 'pass' ? 'PASS' : 'FAIL'
}
const markBlob = (entry, id) => {
  if (!entry.available) return 'N/A'
  return entry.blobCases.find(item => item.id === id)?.status === 'pass' ? 'PASS' : 'FAIL'
}
const markBinding = (entry, id) => {
  if (!entry.available) return 'N/A'
  return entry.bindingCases.find(item => item.id === id)?.status === 'pass' ? 'PASS' : 'FAIL'
}
const lines = [
  '# Storage contract, blob store and versions — conformance results',
  '',
  `Generated by \`scripts/e2e/storage-conformance.mjs\` against ${url}. Same battery (${CONFORMANCE.length} cases) over every target.`,
  '',
  `| Case | ${results.map(entry => entry.target).join(' | ')} |`,
  `|---|${results.map(() => '---').join('|')}|`,
  ...CONFORMANCE.map(testCase => `| ${testCase.id} ${testCase.title} | ${results.map(entry => mark(entry, testCase.id)).join(' | ')} |`),
  '',
  `## Blob store (P1-04b) — ${BLOB_CONFORMANCE.length} cases`,
  '',
  `| Case | ${results.map(entry => entry.target).join(' | ')} |`,
  `|---|${results.map(() => '---').join('|')}|`,
  ...BLOB_CONFORMANCE.map(testCase => `| ${testCase.id} ${testCase.title} | ${results.map(entry => markBlob(entry, testCase.id)).join(' | ')} |`),
  '',
  `## Versions: commits and HEAD (P1-04c) — ${VERSION_CONFORMANCE.length} cases`,
  '',
  `| Case | ${results.map(entry => entry.target).join(' | ')} |`,
  `|---|${results.map(() => '---').join('|')}|`,
  ...VERSION_CONFORMANCE.map(testCase => `| ${testCase.id} ${testCase.title} | ${results.map(entry => markVersion(entry, testCase.id)).join(' | ')} |`),
  '',
  `## Binding store (P1-04e-1) — ${BINDING_CONFORMANCE.length} cases (memory · fake IndexedDB in Node · real IndexedDB with real OPFS handles in the browsers)`,
  '',
  `| Case | ${results.map(entry => entry.target).join(' | ')} |`,
  `|---|${results.map(() => '---').join('|')}|`,
  ...BINDING_CONFORMANCE.map(testCase => `| ${testCase.id} ${testCase.title} | ${results.map(entry => markBinding(entry, testCase.id)).join(' | ')} |`),
  '',
  `- Cleanup of the IndexedDB test databases (connections closed, deletion confirmed by success and by reopening the name): ${results.filter(entry => entry.bindingCleanup).map(entry => `${entry.target}: ${entry.bindingCleanup.deleted}/${entry.bindingCleanup.databases}`).join('; ')}`,
  '',
  '## Targets that could not run',
  ...results.filter(entry => !entry.available).map(entry => `- **${entry.target}**: UNAVAILABLE — ${entry.reason}`),
  ...(results.some(entry => !entry.available) ? [] : ['- none']),
  '',
  '## Locks and the limit of exclusion',
  ...results.filter(entry => entry.available).map(entry => `- ${entry.target}: lock provider \`${entry.locks}\`${entry.crossTabLock ? `; two tabs on the same lock overlapped: **${entry.crossTabLock.overlap}** (${entry.crossTabLock.overlapMs} ms; back to back is about 0, clock jitter up to a few ms)` : ''}`),
  ...results.filter(entry => entry.vectors).map(entry => `- ${entry.target}: SHA-256 vectors and canonical JSON in the browser: ${Object.entries(entry.vectors).map(([k, good]) => `${k}=${good ? 'ok' : 'FAIL'}`).join(', ')}`),
  '',
  'Not covered by this suite, and not claimed: fault injection, crashes and power loss (only the simulator can do them: `simFs.test.ts`),',
  'writers in other browsers or computers, durability (no fsync), and real user-chosen folders (needs a human click: plan D6).',
]
await writeFile(join(out, 'conformance.md'), `${lines.join('\n')}\n`)

let failed = false
for (const entry of results) {
  if (!entry.available) {
    console.log(`${entry.target}: UNAVAILABLE (${entry.reason})`)
    if (!entry.optional && entry.target.startsWith('OPFS')) failed = true
    continue
  }
  const bad = [...entry.cases, ...entry.blobCases, ...entry.versionCases, ...entry.bindingCases].filter(item => item.status !== 'pass')
  const total = entry.cases.length + entry.blobCases.length + entry.versionCases.length + entry.bindingCases.length
  console.log(`${entry.target}: ${total - bad.length}/${total} pass (contract ${entry.cases.length}, blob store ${entry.blobCases.length}, versions ${entry.versionCases.length}, bindings ${entry.bindingCases.length})${entry.crossTabLock ? `, cross-tab lock overlap=${entry.crossTabLock.overlap}` : ''}`)
  for (const item of bad) console.log(`  FAIL ${item.id}: ${item.detail}`)
  if (entry.vectors) console.log(`  vectors: ${JSON.stringify(entry.vectors)}`)
  if (entry.bindingCleanup) {
    console.log(`  IndexedDB test databases: ${entry.bindingCleanup.deleted}/${entry.bindingCleanup.databases} deleted and gone${entry.bindingCleanup.failed.length ? ` — FAILED: ${entry.bindingCleanup.failed.join('; ')}` : ''}`)
    if (entry.bindingCleanup.failed.length > 0 || entry.bindingCleanup.deleted !== entry.bindingCleanup.databases) failed = true
  }
  if (bad.length > 0 || entry.crossTabLock?.overlap || (entry.vectors && Object.values(entry.vectors).some(good => !good))) failed = true
}
console.log(failed ? 'FAILED' : 'OK')
process.exit(failed ? 1 : 0)
