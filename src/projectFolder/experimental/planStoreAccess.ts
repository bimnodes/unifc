// P1-06c.1 — EXPERIMENTAL zone. Reading and writing the browser's plan store WITHOUT touching `planStore.ts` (plan P1-06c §3.1, ADR-P1-06-03 R0).
//
// It opens the very same database the product uses (`unifc-plans`, version 1, object store `files`, key `<projectId>|<name>` for plans and `<projectId>|linked-model|<name>` for the
// linked model) and nothing else. Its two rules:
//   - NEVER overwrite: a write is `put if absent` inside ONE read-write transaction (read the key, write only if there was nothing), so a second tab or a racing import cannot be
//     overwritten between the check and the write;
//   - what it writes is what `recallPlan` / `recallLinked` read: the record has the shape the product writes (`{ key, name, copy, type }`) plus one extra field, `unifcProvenance`,
//     that the product ignores. A conformance test writes with this module and reads with the real `planStore`, and the other way round, so a change of schema is noticed.
// It never throws: a store that cannot be opened (private window, blocked data) answers `{ ok: false }`.

import { classifyKey, newPlanKey } from '../../newProject/underlay/planKeys.ts'
import { sha256 } from '../storage/sha256.ts'
import type { ExistingRecord, StoreTarget } from './restorePlan.ts'

const DATABASE = 'unifc-plans'
const STORE = 'files'
const LINKED = 'linked-model'

export interface Provenance {
  // Where the file came from and how much of it was checked. `package`: it came out of a verified package (its SHA-256 was checked twice). `relink`: the person chose it for a pending resource.
  origin: 'package' | 'relink'
  // verified: the SHA-256 reproduced a reliable reference · user-confirmed: there was no reference hash and the person confirmed, knowing it · package: checked against the package
  verification: 'package-hash' | 'verified' | 'user-confirmed'
  sha256: string
  referenceId: string
  identification: string
  // relink only: the name the chosen file had and the hash the reference promised (null: none)
  candidateName?: string
  expectedSha256?: string | null
  // relink only: the other references that share the name this file was stored under (the person chose it expressly)
  sharedNameWith?: string[]
}

// The key of the LINKED MODEL (name based, outside D-C1). A plan is never keyed by name any more: its key is `newPlanKey(project, Identification, sha256)` (D-C1) and the legacy key is read-only.
export const linkedKeyOf = (projectId: string, name: string): string => `${projectId}|${LINKED}|${name}`

export type AccessResult<T> = ({ ok: true } & T) | { ok: false; code: 'unavailable' | 'failed'; message: string }
export type PutResult = AccessResult<{ status: 'written' | 'exists' }>

export interface PlanStoreAccess {
  // The stored files of one project, with the SHA-256 of their copy (null: no copy to compare)
  snapshot: (projectId: string) => Promise<AccessResult<{ records: ExistingRecord[] }>>
  // Writes only if nothing is stored under the key, in one transaction; otherwise leaves everything as it was. A PLAN is stored under (project, Identification, SHA-256 of these bytes): `identification`
  // is required for it, and without a well-formed one nothing is written (never under a name).
  putIfAbsent: (projectId: string, entry: { target: StoreTarget; name: string; bytes: Uint8Array; type: string; provenance: Provenance; identification?: string }) => Promise<PutResult>
  // What is stored under a key now, as read back (for verification after a write). For a plan: the record of (Identification, hash) given in `plan`.
  read: (projectId: string, target: StoreTarget, name: string, plan?: { identification: string; sha256: string }) => Promise<AccessResult<{ sha256: string | null; found: boolean }>>
}

const mimeOf = (name: string): string => {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase()
  return extension === 'pdf' ? 'application/pdf' : extension === 'ifc' ? 'application/x-step' : ''
}
export const mimeTypeOf = mimeOf

interface Stored {
  key: string
  name: string
  copy: Blob | ArrayBuffer
  type: string
  handle?: unknown
  unifcProvenance?: Provenance
}

async function bytesOf(copy: Blob | ArrayBuffer): Promise<Uint8Array> {
  return copy instanceof ArrayBuffer ? new Uint8Array(copy) : new Uint8Array(await (copy as Blob).arrayBuffer())
}

// A record's content for comparison: its copy. A record with a handle and an EMPTY copy (a linked model that is read where it lies) has no copy to compare with.
async function shaOf(record: Stored): Promise<string | null> {
  const bytes = await bytesOf(record.copy)
  if (bytes.length === 0 && record.handle) return null
  return sha256(bytes)
}

// The keys join the project id and the name with «|»: a project id that contains one would share keys with other projects (IFC GlobalIds never do)
const separatorInId = (projectId: string): boolean => typeof projectId !== 'string' || projectId.includes('|')

export function createPlanStoreAccess(factory?: IDBFactory): PlanStoreAccess {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const database = factory ?? (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB
      if (!database) return reject(new Error('IndexedDB is not available'))
      const request = database.open(DATABASE, 1)
      // The same schema the product creates
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  const done = (request: IDBRequest) =>
    new Promise<unknown>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  const failure = (error: unknown): { ok: false; code: 'unavailable' | 'failed'; message: string } => ({ ok: false, code: 'unavailable', message: error instanceof Error ? error.message : String(error) })
  const refused = { ok: false as const, code: 'failed' as const, message: 'a project id with «|» cannot be used as part of a store key' }
  // The connection is always closed, whatever happens
  const withDatabase = async <T>(run: (database: IDBDatabase) => Promise<T>): Promise<T> => {
    const database = await open()
    try {
      return await run(database)
    } finally {
      database.close()
    }
  }

  return {
    async snapshot(projectId) {
      if (separatorInId(projectId)) return refused
      try {
        // Only this project's keys are read (a range), never the whole store with the copies of other projects; the filter below stays as the guarantee
        const range = typeof IDBKeyRange === 'undefined' ? undefined : IDBKeyRange.bound(`${projectId}|`, `${projectId}|\uffff`)
        const rows = (await withDatabase(database => done(database.transaction(STORE).objectStore(STORE).getAll(range)))) as Stored[]
        const records: ExistingRecord[] = []
        for (const row of rows) {
          if (typeof row?.key !== 'string' || !row.key.startsWith(`${projectId}|`)) continue
          const classified = classifyKey(row.key)
          // Legacy plan keys are of no interest to a restoration any more (and are never touched); records of D-C1 are listed with the Identification they belong to
          if (classified.kind === 'linked') records.push({ target: 'linked-model', name: classified.name, sha256: await shaOf(row) })
          else if (classified.kind === 'plan-new') records.push({ target: 'plan', name: row.name, identification: classified.identification, sha256: await shaOf(row) })
        }
        return { ok: true, records }
      } catch (error) {
        return failure(error)
      }
    },

    async putIfAbsent(projectId, entry) {
      if (separatorInId(projectId)) return refused
      try {
        let key: string
        if (entry.target === 'plan') {
          const planKey = newPlanKey(projectId, entry.identification ?? '', await sha256(entry.bytes))
          if (!planKey) return { ok: false, code: 'failed', message: 'a plan is stored only under a well-formed Identification: nothing was written' }
          key = planKey
        } else key = linkedKeyOf(projectId, entry.name)
        // A plain ArrayBuffer of its own (what the product stores; Safari does not take a view or a Blob that points at the disk)
        const copy = entry.bytes.slice().buffer
        const record: Stored = { key, name: entry.name, copy, type: entry.type, unifcProvenance: entry.provenance }
        const status = await withDatabase(
          database =>
            new Promise<'written' | 'exists'>((resolve, reject) => {
              const transaction = database.transaction(STORE, 'readwrite')
              const store = transaction.objectStore(STORE)
              let result: 'written' | 'exists' = 'exists'
              transaction.oncomplete = () => resolve(result)
              transaction.onerror = () => reject(transaction.error)
              transaction.onabort = () => reject(transaction.error)
              const lookup = store.get(key)
              lookup.onerror = () => reject(lookup.error)
              lookup.onsuccess = () => {
                if (lookup.result !== undefined) return
                result = 'written'
                store.put(record)
              }
            })
        )
        return { ok: true, status }
      } catch (error) {
        return failure(error)
      }
    },

    async read(projectId, target, name, plan) {
      if (separatorInId(projectId)) return refused
      try {
        const key = target === 'plan' ? newPlanKey(projectId, plan?.identification ?? '', plan?.sha256 ?? '') : linkedKeyOf(projectId, name)
        if (!key) return { ok: true, found: false, sha256: null }
        const row = (await withDatabase(database => done(database.transaction(STORE).objectStore(STORE).get(key)))) as Stored | undefined
        if (!row) return { ok: true, found: false, sha256: null }
        return { ok: true, found: true, sha256: await shaOf(row) }
      } catch (error) {
        return failure(error)
      }
    },
  }
}
