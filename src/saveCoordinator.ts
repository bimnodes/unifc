// P1-04f-1b — the coordinator of file saves, OUTSIDE React (plan §4.1 P2/P7/P10/P11, §4.4, §4.5; D41, D44, D47, D49).
//
// Why it lives at module level: an IFC write that has begun is NOT cancelled when the component that started it unmounts (a promise keeps running), so the
// protections that must outlive a session cannot be component state. It does four things:
//  1. SESSIONS AND OPERATIONS. Each save has a `saveId` from the click (the selector may stay open for as long as the person likes); one save in flight per session
//     (P2); a session change INVALIDATES a pending operation (it does not wait for a human): after every wait the caller asks `isCurrent(op)` and does nothing if not (P11).
//  2. DESTINATIONS. A physical write (createWritable → write → close) takes a BARRIER on its destination; the destination keeps a GENERATION `g` (it only goes up) and a state
//     (idle / writing / incierto). Identity is `isSameEntry()`; a name never decides; when identity cannot be told, the destination is treated as the same one (conservative).
//  3. BASES. A session that read a destination holds a BASE = a stamp (taken when it read) + the size and modification date of what it read. A base is valid only if no
//     write to that destination was in flight when it was read, none began or ended since (generation), and size and date still match. An invalid base BLOCKS the write:
//     nothing is overwritten in silence, and there is no «overwrite anyway». The generation protects against the writes THIS TAB knows about even if the final file keeps its
//     size and date; against external changes only size and date exist, and the API has no atomic compare-and-write (declared limits).
//  4. THE GATE. `isWriting()` / `whenIdle()` let the interface hold a session change until no physical write is running (an aid, not the guarantee: the barrier and the bases are).
// A result `unknown` (close() rejected) makes the destination `incierto`: matching metadata NEVER revalidates it. Only a fresh read after the write ended does.

import { writeToHandle, WriteStageError, type IfcFileHandle } from './fileAccess.ts'

export type DestinationState = 'idle' | 'writing' | 'incierto'

interface Entry {
  handles: IfcFileHandle[]
  // Goes up when a write that had a writer ends (confirmed, failed after the writer existed, unknown); NOT when createWritable() was refused
  g: number
  state: DestinationState
  // The `epoch` of the last begin/end of a write here: a base read before it is no longer valid
  lastChange: number
  done: Promise<void> | null
  release: (() => void) | null
}

// What a session knows about a moment: taken synchronously when it read a destination
export interface Stamp {
  epoch: number
  inFlight: Entry[]
}

interface BaseRecord {
  handle: IfcFileHandle
  stamp: Stamp
  size: number
  lastModified: number
}

// selector: from the click until the write is about to start (the selector may be open; destination checks) · barrier: waiting for another write to the same destination · writing: E1-E3 · done
export type OperationPhase = 'selector' | 'barrier' | 'writing' | 'done'

export interface Operation {
  readonly saveId: number
  readonly sessionId: number
  readonly projectId: string
  // The editor's edition counter when the click was made (it goes up with every edit): kept for the versioned save of P1-04f-3; the protections of f-1b use values and identities
  readonly edition: number
  cancelled: boolean
  phase: OperationPhase
}

export type BlockReason = 'stale' | 'uncertain' | 'known'

// How a physical write ended. `current`: the operation was still the current one when it ended (P7: an obsolete result changes nothing in the editor)
export type WriteBody =
  | { status: 'confirmed' }
  | { status: 'blocked'; reason: BlockReason }
  | { status: 'cancelled' }
  | { status: 'failed'; stage: 'create' | 'write'; error: unknown }
  | { status: 'unknown'; stage: 'close'; error: unknown }
export type WriteResult = WriteBody & { current: boolean }

export interface SaveCoordinator {
  activate: (sessionId: number, projectId: string) => void
  deactivate: (sessionId: number) => void
  begin: (edition?: number) => Operation | null
  isCurrent: (op: Operation) => boolean
  cancel: (op: Operation) => void
  end: (op: Operation) => void
  stamp: () => Stamp
  recordBase: (sessionId: number, handle: IfcFileHandle, file: { size: number; lastModified: number }) => void
  write: (op: Operation, handle: IfcFileHandle, data: Uint8Array) => Promise<WriteResult>
  isWriting: () => boolean
  isWaiting: (sessionId: number) => boolean
  whenIdle: () => Promise<void>
  subscribe: (listener: () => void) => () => void
  // For the tests: what the registry holds
  inspect: () => { entries: { g: number; state: DestinationState; lastChange: number; handles: number }[]; activeSession: number | null; operations: number; bases: number }
}

type Identity = 'same' | 'different' | 'unknown'

async function identity(a: IfcFileHandle, b: IfcFileHandle): Promise<Identity> {
  if (a === b) return 'same'
  if (typeof a.isSameEntry !== 'function') return 'unknown'
  try {
    return (await a.isSameEntry(b)) ? 'same' : 'different'
  } catch {
    return 'unknown'
  }
}

export interface CoordinatorOptions {
  // ONLY for the negative control of S33b: with `false` the coordinator trusts size and date alone (no generation, no uncertain destinations), which is exactly what must NOT be enough
  generationWitness?: boolean
}

export function createSaveCoordinator(options: CoordinatorOptions = {}): SaveCoordinator {
  const witness = options.generationWitness !== false
  const entries: Entry[] = []
  const bases = new Map<number, BaseRecord[]>()
  const operations = new Map<number, Operation>()
  const listeners = new Set<() => void>()
  const idleWaiters: (() => void)[] = []
  let epoch = 0
  let nextSaveId = 1
  let activeSession: number | null = null
  let activeProject = ''
  let unloadListener: ((event: Event) => void) | null = null

  const writingNow = () => entries.some(entry => entry.state === 'writing')

  function changed() {
    // The leave warning is on while a write runs, even with nothing unsaved: a generic prompt, never a guarantee about the file
    if (typeof window !== 'undefined') {
      if (writingNow() && !unloadListener) {
        unloadListener = (event: Event) => event.preventDefault()
        window.addEventListener('beforeunload', unloadListener)
      } else if (!writingNow() && unloadListener) {
        window.removeEventListener('beforeunload', unloadListener)
        unloadListener = null
      }
    }
    if (!writingNow()) idleWaiters.splice(0).forEach(resolve => resolve())
    listeners.forEach(listener => listener())
  }

  const isCurrent = (op: Operation) => !op.cancelled && activeSession === op.sessionId && activeProject === op.projectId

  // The destination's entry. `conservative`: when identity cannot be told the destination counts as the SAME one (more blocking, never less)
  async function entryFor(handle: IfcFileHandle, create: boolean): Promise<Entry | null> {
    let unknownEntry: Entry | null = null
    for (const entry of entries) {
      let verdict: Identity = 'different'
      for (const known of entry.handles) {
        const item = await identity(known, handle)
        if (item === 'same') {
          if (!entry.handles.includes(handle)) entry.handles.push(handle)
          return entry
        }
        if (item === 'unknown') verdict = 'unknown'
      }
      if (verdict === 'unknown' && !unknownEntry) unknownEntry = entry
    }
    if (unknownEntry) return unknownEntry
    if (!create) return null
    const entry: Entry = { handles: [handle], g: 0, state: 'idle', lastChange: 0, done: null, release: null }
    entries.push(entry)
    return entry
  }

  // The base this session holds for this destination. STRICT: only a proven identity gives a base (an unknown one gives none, which blocks more)
  async function baseOf(sessionId: number, handle: IfcFileHandle): Promise<BaseRecord | null> {
    // The NEWEST base of that destination (a session may have read it more than once: a reopen, or its own write)
    for (const record of [...(bases.get(sessionId) ?? [])].reverse()) if ((await identity(record.handle, handle)) === 'same') return record
    return null
  }

  function setBase(sessionId: number, handle: IfcFileHandle, stamp: Stamp, file: { size: number; lastModified: number }) {
    const list = (bases.get(sessionId) ?? []).filter(record => record.handle !== handle)
    list.push({ handle, stamp, size: file.size, lastModified: file.lastModified })
    // A session holds a handful of destinations at most, and only the last sessions are remembered
    bases.set(sessionId, list.slice(-8))
    while (bases.size > 16) bases.delete(bases.keys().next().value as number)
  }

  const baseValid = (record: BaseRecord, entry: Entry) => !record.stamp.inFlight.includes(entry) && entry.lastChange <= record.stamp.epoch

  function stamp(): Stamp {
    return { epoch, inFlight: entries.filter(entry => entry.state === 'writing') }
  }

  async function write(op: Operation, handle: IfcFileHandle, data: Uint8Array): Promise<WriteResult> {
    const out = (body: WriteBody): WriteResult => ({ ...body, current: isCurrent(op) })
    if (!isCurrent(op)) return out({ status: 'cancelled' })
    const entry = (await entryFor(handle, true)) as Entry
    if (!isCurrent(op)) return out({ status: 'cancelled' })

    // 1. The barrier and the revalidation, as many times as something changes while they run (no await between the last check and the start of the write)
    let ownBase: BaseRecord | null = null
    for (;;) {
      while (entry.state === 'writing' && entry.done) {
        op.phase = 'barrier'
        changed()
        await entry.done
        if (!isCurrent(op)) return out({ status: 'cancelled' })
      }
      op.phase = 'selector'
      const seen = entry.lastChange
      const record = await baseOf(op.sessionId, handle)
      ownBase = record
      let verdict: BlockReason | null = null
      if (record) {
        if (witness && !baseValid(record, entry)) verdict = entry.state === 'incierto' && record.stamp.epoch < entry.lastChange ? 'uncertain' : 'stale'
        else {
          const file = await handle.getFile().catch(() => null)
          // The SIZE is evidence on its own: a browser has no reason to report a different size for a file nobody touched, and a non-conforming DATE (one that changes on every read)
          // says nothing about it. A size that differs from the base blocks, whatever the date does. Only a DATE that differs from the base needs a second read to be believed:
          // a handle whose date changes on every read gives no evidence either way, and then only the generation witness protects (declared limit).
          if (!file) verdict = 'stale'
          else if (file.size !== record.size) verdict = 'stale'
          else if (file.lastModified !== record.lastModified) {
            await new Promise<void>(resolve => setTimeout(resolve, 3))
            const again = await handle.getFile().catch(() => null)
            // Conservative: a second read that fails, or whose size moved, is not a reason to write; the date counts only if both reads agree
            if (!again || again.size !== record.size || again.lastModified === file.lastModified) verdict = 'stale'
          }
        }
      } else if (witness && entry.g > 0) {
        // A destination this tab already wrote (or left uncertain) and this session holds no valid base of it: its own content is not derived from that file
        verdict = entry.state === 'incierto' ? 'uncertain' : 'known'
      }
      if (!isCurrent(op)) return out({ status: 'cancelled' })
      if (entry.state === 'writing' || entry.lastChange !== seen) continue
      if (verdict) return out({ status: 'blocked', reason: verdict })
      break
    }

    // 2. Begin (nothing awaited since the last check)
    const before = entry.lastChange
    epoch += 1
    entry.state = 'writing'
    entry.lastChange = epoch
    entry.done = new Promise<void>(resolve => (entry.release = resolve))
    op.phase = 'writing'
    changed()
    const finish = (state: DestinationState, writerExisted: boolean) => {
      if (writerExisted) {
        entry.g += 1
        epoch += 1
        entry.lastChange = epoch
      } else entry.lastChange = before
      entry.state = state
      const release = entry.release
      entry.done = null
      entry.release = null
      release?.()
      changed()
    }

    try {
      await writeToHandle(handle, data)
    } catch (error) {
      const stage = error instanceof WriteStageError ? error.stage : 'write'
      if (stage === 'close') {
        finish('incierto', true)
        return out({ status: 'unknown', stage: 'close', error })
      }
      finish('idle', stage !== 'create')
      // A write() that failed never reached close(): the writer was aborted and nothing was published as far as the API says. The failing session's retry is allowed only on MEASURED
      // evidence: the file still has the size and date of the base this session held (valid until this write began). Other sessions' bases stay invalidated by `g`, and this
      // is never done after a close() that failed (that result is `unknown`: matching metadata proves nothing there).
      if (stage === 'write' && ownBase && isCurrent(op)) {
        const renewed = stamp()
        const file = await handle.getFile().catch(() => null)
        if (file && file.size === ownBase.size && file.lastModified === ownBase.lastModified) {
          // Two reads a few milliseconds apart must agree with the base: one lucky match of a handle with an unstable date is not evidence
          await new Promise<void>(resolve => setTimeout(resolve, 3))
          const again = await handle.getFile().catch(() => null)
          if (again && again.size === ownBase.size && again.lastModified === ownBase.lastModified && isCurrent(op)) setBase(op.sessionId, handle, renewed, again)
        }
      }
      return out({ status: 'failed', stage: stage === 'create' ? 'create' : 'write', error })
    }
    finish('idle', true)

    // 3. The writer renews ITS OWN base (stamp taken right at the end, then the metadata of what the browser now holds); every other base was invalidated by `g`
    if (isCurrent(op)) {
      const renewed = stamp()
      const file = await handle.getFile().catch(() => null)
      if (file) setBase(op.sessionId, handle, renewed, file)
    }
    return out({ status: 'confirmed' })
  }

  return {
    activate(sessionId, projectId) {
      activeSession = sessionId
      activeProject = projectId
      changed()
    },
    deactivate(sessionId) {
      if (activeSession === sessionId) {
        activeSession = null
        activeProject = ''
      }
      changed()
    },
    begin(edition = 0) {
      if (activeSession === null) return null
      const running = operations.get(activeSession)
      if (running && running.phase !== 'done' && !running.cancelled) return null
      const op: Operation = { saveId: nextSaveId++, sessionId: activeSession, projectId: activeProject, edition, cancelled: false, phase: 'selector' }
      operations.set(activeSession, op)
      changed()
      return op
    },
    isCurrent,
    cancel(op) {
      op.cancelled = true
      changed()
    },
    end(op) {
      op.phase = 'done'
      if (operations.get(op.sessionId) === op) operations.delete(op.sessionId)
      changed()
    },
    stamp,
    recordBase(sessionId, handle, file) {
      setBase(sessionId, handle, stamp(), file)
    },
    write,
    isWriting: writingNow,
    isWaiting: sessionId => operations.get(sessionId)?.phase === 'barrier',
    whenIdle: () => (writingNow() ? new Promise<void>(resolve => idleWaiters.push(resolve)) : Promise.resolve()),
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    inspect: () => ({
      entries: entries.map(entry => ({ g: entry.g, state: entry.state, lastChange: entry.lastChange, handles: entry.handles.length })),
      activeSession,
      operations: operations.size,
      bases: [...bases.values()].reduce((sum, list) => sum + list.length, 0),
    }),
  }
}

// The one the application uses: a registry for this page load
export const saveCoordinator = createSaveCoordinator()
