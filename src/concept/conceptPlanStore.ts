// P2.0 prototype: keeps the Grundriss attached to an Ebene of the Konzept between sessions, in this browser only (IndexedDB, its own database: it does not touch `unifc-plans`).
// One record per Ebene, under a key made of the Konzept's file name and the path Gelände / Gebäude / Ebene (the row ids of the structure are renumbered whenever an IFC is read, so they cannot
// be the key). It holds the bytes of the file and where the plan lies (scale, offset). Nothing here throws: a failure is answered, never raised, and the plan is then used for the session only.

const DATABASE = 'unifc-concept-plans'
const STORE = 'plans'
// Same idea as the project plans: a bigger file is shown for the session and not stored
export const CONCEPT_PLAN_BUDGET = 64 * 1024 * 1024

export interface PlanPlacement {
  scale: number
  offset: { x: number; y: number }
}

export interface StoredConceptPlan {
  file: File
  placement: PlanPlacement | null
}

interface Row {
  key: string
  name: string
  type: string
  bytes: ArrayBuffer
  placement: PlanPlacement | null
}

export const conceptPlanKey = (concept: string, path: readonly string[]): string => JSON.stringify([concept, ...path])

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB
    if (!idb) return reject(new Error('IndexedDB is not available'))
    const request = idb.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const database = await open()
  try {
    return await run(database.transaction(STORE, mode).objectStore(STORE))
  } finally {
    database.close()
  }
}

// Stores the file (and where it lies) for the Ebene, replacing what was there. true = stored; false = not stored (too big, no room, no IndexedDB): the file stays in use for the session.
export async function saveConceptPlan(key: string, file: File, placement: PlanPlacement | null): Promise<boolean> {
  try {
    if (file.size > CONCEPT_PLAN_BUDGET) return false
    const bytes = await file.arrayBuffer()
    const row: Row = { key, name: file.name, type: file.type, bytes, placement }
    await withStore('readwrite', store => done(store.put(row)))
    return true
  } catch (error) {
    console.error('Could not keep the Grundriss for the next session:', error)
    return false
  }
}

// Only where the plan lies changed: the bytes stay. false = there is nothing stored under the key.
export async function saveConceptPlacement(key: string, placement: PlanPlacement | null): Promise<boolean> {
  try {
    return await withStore('readwrite', async store => {
      const row = (await done(store.get(key))) as Row | undefined
      if (!row) return false
      await done(store.put({ ...row, placement }))
      return true
    })
  } catch (error) {
    console.error('Could not keep the position of the Grundriss:', error)
    return false
  }
}

export async function loadConceptPlan(key: string): Promise<StoredConceptPlan | null> {
  try {
    const row = (await withStore('readonly', store => done(store.get(key)))) as Row | undefined
    if (!row) return null
    return { file: new File([row.bytes], row.name, { type: row.type }), placement: row.placement ?? null }
  } catch (error) {
    console.error('Could not read the stored Grundriss:', error)
    return null
  }
}
