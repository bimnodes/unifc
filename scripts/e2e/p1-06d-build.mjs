// P1-06d — packages built OUTSIDE the browser with the real engines (P1-06b/b′), to be handed to the page as files. They are the inputs the page cannot produce by itself:
// a recovery-partial package (the card exports none), packages with two files of the same name and different bytes, two copies of one project, damaged packages.
// All the content is synthetic (the IFC bytes are those the page itself saved; the files are made up here).

import { createBlobStore } from '../../src/projectFolder/storage/blobStore.ts'
import { canonicalBytes } from '../../src/projectFolder/storage/canonicalJson.ts'
import { exportPackage, exportProjectPackage } from '../../src/projectFolder/storage/exportPackage.ts'
import { sharedMemoryLocks } from '../../src/projectFolder/storage/locks.ts'
import { MANIFEST_ENTRY } from '../../src/projectFolder/storage/packageFormat.ts'
import { readOnly } from '../../src/projectFolder/storage/readOnly.ts'
import { SimFs } from '../../src/projectFolder/storage/simFs.ts'
import { createVersionStore } from '../../src/projectFolder/storage/versionStore.ts'
import { readStoredZip, writeStoredZip } from '../../src/projectFolder/storage/zipStored.ts'

const hex = n => n.toString(16).padStart(32, '0')
const text = data => new TextDecoder().decode(data)

// A history of the given IFC bytes (one version each), in memory
export async function historyOf(ifcList, projectId, { instance = 'a', client = 'b' } = {}) {
  const fs = new SimFs()
  let n = 0
  const next = () => hex(++n)
  const adapter = fs.adapter()
  const locks = sharedMemoryLocks()
  const blobs = createBlobStore(adapter, { locks, newAttemptId: next })
  const store = createVersionStore(adapter, { blobs, locks, newAttemptId: next, appVersion: 'p1-06d', identity: { instanceId: instance.repeat(32), clientId: client.repeat(32) } })
  const results = []
  for (const bytes of ifcList) {
    const result = await store.save({ projectId, bytes })
    if (!result.ok) throw new Error(`could not build the history: ${JSON.stringify(result)}`)
    results.push(result)
  }
  return { fs, results }
}
const ro = fs => readOnly(fs.adapter('p1-06d-export'))

export async function versionsPackage(fs, projectId, limits) {
  const result = await exportPackage(ro(fs), { projectId, ...(limits ? { limits } : {}) })
  if (!result.ok) throw new Error(`versions export: ${JSON.stringify(result)}`)
  return result
}
export async function projectPackage(fs, projectId, files) {
  // `files`: { 'level|name': bytes } — the source answers by real name
  const source = {
    read: async request => {
      const answer = files[`${request.levelName}|${request.name}`] ?? files[request.name]
      return answer ? { status: 'ok', bytes: answer } : { status: 'missing', reason: 'no-copy' }
    },
  }
  const result = await exportProjectPackage(ro(fs), source, { projectId })
  if (!result.ok) throw new Error(`project export: ${JSON.stringify(result)}`)
  return result
}
// A recovery-partial package: the newest version's bytes are taken away from the history, the tip is the one before
export async function partialPackage(ifcList, projectId) {
  const { fs, results } = await historyOf(ifcList, projectId)
  const last = ifcList.at(-1)
  const key = Object.keys(fs.state()).find(item => item.startsWith('blobs/') && item.endsWith('.bin') && Buffer.compare(Buffer.from(fs.files.get(item)), Buffer.from(last)) === 0)
  if (!key) throw new Error('could not find the newest blob')
  fs.files.delete(key)
  const tip = results.at(-2)
  const result = await exportPackage(ro(fs), { projectId, kind: 'recovery-partial', tip: { generation: results.length - 1, commitId: tip.commitId } })
  if (!result.ok) throw new Error(`partial export: ${JSON.stringify(result)}`)
  return result
}

// ---- package surgery ----------------------------------------------------------------------------------------------------------------------
export function entriesOf(bytes) {
  const read = readStoredZip(bytes)
  if (!read.ok) throw new Error(`not a package: ${JSON.stringify(read)}`)
  return new Map(read.entries.map(entry => [entry.name, new Uint8Array(entry.data)]))
}
export const manifestOf = bytes => JSON.parse(text(entriesOf(bytes).get(MANIFEST_ENTRY)))
export function repack(bytes, change) {
  const entries = entriesOf(bytes)
  change(entries)
  const written = writeStoredZip([...entries].map(([name, data]) => ({ name, data })))
  if (!written.ok) throw new Error(`could not repack: ${JSON.stringify(written)}`)
  return Buffer.from(written.bytes)
}
export const editManifest = (entries, change) => {
  const manifest = JSON.parse(text(entries.get(MANIFEST_ENTRY)))
  change(manifest)
  entries.set(MANIFEST_ENTRY, canonicalBytes(manifest))
}
