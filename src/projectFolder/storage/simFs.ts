// P1-04a — Simulated file system with deterministic fault injection. Only tests and the evidence script import it.
//
// It behaves like the handles of the File System Access API as P0 measured them, with every step of a write exposed as a
// numbered BOUNDARY where a fault can be injected, a crash simulated, or a second writer let in:
//
//   createIfAbsent:  check → (mkdir…) → open → write → close → ack
//   writeAtomic:               (mkdir…) → open → write → close → ack
//   read / size / list / exists: one boundary each (`read`, `size`, `list`, `exists`)
//
// An event happens BEFORE its effect: a crash "at open" means everything before open was done and open was not.
//   mkdir  creates the missing folder          open  makes a NEW file exist, empty (an existing file is untouched)
//   write  buffers the bytes                   close publishes the buffer: from here the new content is the file
//   ack    is after publishing: a fault here is the UNKNOWN OUTCOME case (the data is there, the caller is told it failed)
//
// Nothing is random: the same rules and the same scenario give the same trace and the same final state, every time.

import {
  HONEST_CAPABILITIES,
  fail,
  ok,
  splitPath,
  type DirEntry,
  type EntryKind,
  type ReadOptions,
  type StorageAdapter,
  type StorageErrorCode,
  type StorageResult,
} from './contract.ts'

export type Boundary = 'check' | 'mkdir' | 'open' | 'write' | 'close' | 'ack' | 'read' | 'size' | 'list' | 'exists'
export type Operation = 'writeAtomic' | 'createIfAbsent' | 'read' | 'size' | 'list' | 'exists'

export interface BoundaryEvent {
  // 1-based position in the whole run, across processes
  index: number
  process: string
  op: Operation
  path: string
  boundary: Boundary
}

// What an injected fault does at its boundary
//  crash   the process dies there (SimCrash); in-flight buffers are lost; call restart() to "reboot"
//  denied  the operation answers `denied` (permission revoked)
//  io      the operation answers `io-error` (disk full, read-only, …)
export type FaultAction = 'crash' | 'denied' | 'io'

export interface FaultRule {
  // Matches the event with this exact global index (the way to cut at "every boundary of a scenario")
  index?: number
  op?: Operation
  // Exact path, or a regular expression
  path?: string | RegExp
  boundary?: Boundary
  process?: string
  // Of the events that match, the nth (1-based, default 1) …
  nth?: number
  // … and, when true, also every later one
  repeat?: boolean
  action: FaultAction
}

export class SimCrash extends Error {
  readonly event: BoundaryEvent
  constructor(event: BoundaryEvent) {
    super(`simulated crash at ${event.op} ${event.boundary} ${event.path} (event ${event.index})`)
    this.name = 'SimCrash'
    this.event = event
  }
}

const EMPTY = new Uint8Array()
const copy = (bytes: Uint8Array): Uint8Array => Uint8Array.from(bytes)

export class SimFs {
  readonly files = new Map<string, Uint8Array>()
  readonly dirs = new Set<string>([''])
  readonly trace: BoundaryEvent[] = []
  readonly rules: FaultRule[] = []
  // Awaited at every boundary, before the faults: lets a test pause one writer while another runs
  hook?: (event: BoundaryEvent) => Promise<void> | void
  crashed = false

  private counter = 0
  private readonly hits = new Map<FaultRule, number>()
  // Every publish, for powerLoss(): the content the file had before
  private readonly published: { path: string; before: Uint8Array }[] = []

  // ---- Direct access for the tests (not through the adapter) -----------------------------------------------------------

  seed(path: string, bytes: Uint8Array | string): void {
    const segments = splitPath(path)
    if (!segments) throw new Error(`invalid path ${path}`)
    for (let i = 1; i < segments.length; i++) this.dirs.add(segments.slice(0, i).join('/'))
    this.files.set(path, typeof bytes === 'string' ? new TextEncoder().encode(bytes) : copy(bytes))
  }

  text(path: string): string | null {
    const bytes = this.files.get(path)
    return bytes ? new TextDecoder().decode(bytes) : null
  }

  // Bytes of a file, or null
  bytes(path: string): Uint8Array | null {
    const found = this.files.get(path)
    return found ? copy(found) : null
  }

  // Damages a file the way the outside world can: flips one bit, cuts it to `keep` bytes, or empties it. For tests of
  // corruption; the adapter has no way to do any of this.
  corrupt(path: string, how: { flip: number } | { truncate: number } | 'empty'): void {
    const current = this.files.get(path)
    if (!current) throw new Error(`no file ${path}`)
    if (how === 'empty') this.files.set(path, EMPTY)
    else if ('truncate' in how) this.files.set(path, current.slice(0, how.truncate))
    else {
      const damaged = copy(current)
      damaged[how.flip] ^= 1
      this.files.set(path, damaged)
    }
  }

  // Every file and its content as hex, to prove that nothing existing changed
  digest(): Record<string, string> {
    return Object.fromEntries([...this.files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => [path, [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')]))
  }

  // Path → content as text (folders as null), sorted: a state a test can compare in one line
  state(): Record<string, string | null> {
    const out: Record<string, string | null> = {}
    for (const dir of this.dirs) if (dir !== '') out[`${dir}/`] = null
    for (const [path, bytes] of this.files) out[path] = new TextDecoder().decode(bytes)
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
  }

  // "Reboot" after a crash: the persisted state stays, everything in flight is gone
  restart(): void {
    this.crashed = false
  }

  // The operating system lost the last `count` publishes (nothing was fsynced): each file goes back to what it held before.
  // A file that was new stays, empty. Verified writes are not safe from this: that is the point.
  powerLoss(count: number): void {
    for (const { path, before } of this.published.splice(-count, count).reverse()) this.files.set(path, before)
  }

  get publishes(): number {
    return this.published.length
  }

  // A view of this file system for one process; several views share the same files (several tabs, programs, people)
  adapter(process = 'p1'): StorageAdapter {
    return {
      capabilities: HONEST_CAPABILITIES,
      read: (path, options) => this.read(process, path, options),
      size: path => this.size(process, path),
      exists: path => this.exists(process, path),
      list: path => this.list(process, path),
      writeAtomic: (path, bytes) => this.write(process, 'writeAtomic', path, bytes) as Promise<StorageResult<void>>,
      createIfAbsent: (path, bytes) => this.write(process, 'createIfAbsent', path, bytes) as Promise<StorageResult<{ created: boolean }>>,
    }
  }

  // ---- Boundaries ------------------------------------------------------------------------------------------------------

  // Returns null to go on, or the error the boundary answers with. A crash throws.
  private async at(process: string, op: Operation, path: string, boundary: Boundary): Promise<StorageErrorCode | null> {
    const event: BoundaryEvent = { index: ++this.counter, process, op, path, boundary }
    if (this.crashed) throw new SimCrash(event)
    this.trace.push(event)
    await this.hook?.(event)

    for (const rule of this.rules) {
      if (!matches(rule, event)) continue
      const hit = (this.hits.get(rule) ?? 0) + 1
      this.hits.set(rule, hit)
      const nth = rule.nth ?? 1
      if (hit !== nth && !(rule.repeat && hit > nth)) continue

      if (rule.action === 'crash') {
        this.crashed = true
        throw new SimCrash(event)
      }
      return rule.action === 'denied' ? 'denied' : 'io-error'
    }
    return null
  }

  private kindOf(path: string): EntryKind | 'none' {
    if (this.files.has(path)) return 'file'
    return this.dirs.has(path) ? 'directory' : 'none'
  }

  private async read(process: string, path: string, options?: ReadOptions): Promise<StorageResult<Uint8Array>> {
    const segments = splitPath(path)
    if (!segments) return fail('invalid-path', path)
    const error = await this.at(process, 'read', path, 'read')
    if (error) return fail(error)
    const bytes = this.files.get(path)
    // Refused before anything is "loaded" (copied)
    if (bytes && options?.maxBytes !== undefined && bytes.length > options.maxBytes) return fail('too-large', `${bytes.length} bytes is over the limit of ${options.maxBytes}`)
    if (bytes) return ok(copy(bytes))
    return fail(this.dirs.has(path) || this.blockedByFile(segments) ? 'type-mismatch' : 'not-found', path)
  }

  private async size(process: string, path: string): Promise<StorageResult<number>> {
    const segments = splitPath(path)
    if (!segments) return fail('invalid-path', path)
    const error = await this.at(process, 'size', path, 'size')
    if (error) return fail(error)
    const bytes = this.files.get(path)
    if (bytes) return ok(bytes.length)
    return fail(this.dirs.has(path) || this.blockedByFile(segments) ? 'type-mismatch' : 'not-found', path)
  }

  private async exists(process: string, path: string): Promise<StorageResult<EntryKind | 'none'>> {
    if (!splitPath(path)) return fail('invalid-path', path)
    const error = await this.at(process, 'exists', path, 'exists')
    return error ? fail(error) : ok(this.kindOf(path))
  }

  private async list(process: string, path: string): Promise<StorageResult<DirEntry[]>> {
    const segments = splitPath(path, { allowRoot: true })
    if (!segments) return fail('invalid-path', path)
    const error = await this.at(process, 'list', path, 'list')
    if (error) return fail(error)
    if (this.files.has(path)) return fail('type-mismatch', path)
    if (!this.dirs.has(path)) return fail('not-found', path)

    const prefix = path === '' ? '' : `${path}/`
    const children = new Map<string, EntryKind>()
    for (const file of this.files.keys()) if (file.startsWith(prefix) && !file.slice(prefix.length).includes('/')) children.set(file.slice(prefix.length), 'file')
    for (const dir of this.dirs) if (dir !== '' && dir.startsWith(prefix) && !dir.slice(prefix.length).includes('/')) children.set(dir.slice(prefix.length), 'directory')
    return ok([...children].map(([name, kind]) => ({ name, kind })).sort((a, b) => (a.name < b.name ? -1 : 1)))
  }

  // A file where a parent folder should be
  private blockedByFile(segments: string[]): boolean {
    for (let i = 1; i < segments.length; i++) if (this.files.has(segments.slice(0, i).join('/'))) return true
    return false
  }

  private async write(process: string, op: 'writeAtomic' | 'createIfAbsent', path: string, bytes: Uint8Array): Promise<StorageResult<void | { created: boolean }>> {
    const segments = splitPath(path)
    if (!segments) return fail('invalid-path', path)
    let error: StorageErrorCode | null

    if (op === 'createIfAbsent') {
      error = await this.at(process, op, path, 'check')
      if (error) return fail(error)
      if (this.files.has(path)) return ok({ created: false })
    }
    if (this.dirs.has(path) || this.blockedByFile(segments)) return fail('type-mismatch', path)

    for (let i = 1; i < segments.length; i++) {
      const dir = segments.slice(0, i).join('/')
      if (this.dirs.has(dir)) continue
      error = await this.at(process, op, path, 'mkdir')
      if (error) return fail(error)
      this.dirs.add(dir)
    }

    // A new file exists, empty, from here until close. An existing file keeps its content until close.
    error = await this.at(process, op, path, 'open')
    if (error) return fail(error)
    if (!this.files.has(path)) this.files.set(path, EMPTY)

    error = await this.at(process, op, path, 'write')
    if (error) return fail(error)
    const pending = copy(bytes)

    error = await this.at(process, op, path, 'close')
    if (error) return fail(error)
    this.published.push({ path, before: this.files.get(path) ?? EMPTY })
    this.files.set(path, pending)

    // After publishing: a fault here tells the caller "failed" about data that is there
    error = await this.at(process, op, path, 'ack')
    if (error) return fail(error)
    return ok(op === 'createIfAbsent' ? { created: true } : undefined)
  }
}

function matches(rule: FaultRule, event: BoundaryEvent): boolean {
  if (rule.index !== undefined && rule.index !== event.index) return false
  if (rule.op !== undefined && rule.op !== event.op) return false
  if (rule.boundary !== undefined && rule.boundary !== event.boundary) return false
  if (rule.process !== undefined && rule.process !== event.process) return false
  if (typeof rule.path === 'string' && rule.path !== event.path) return false
  if (rule.path instanceof RegExp && !rule.path.test(event.path)) return false
  return true
}

// Runs `scenario` once to learn its boundaries, then once per boundary with a crash exactly there, and hands the state after
// "rebooting" to `check`. This is how every write boundary of an operation gets its interruption test, with no randomness.
export async function forEachCrashPoint(
  setup: () => SimFs,
  scenario: (adapter: StorageAdapter, fs: SimFs) => Promise<unknown>,
  check: (fs: SimFs, crashedAt: BoundaryEvent) => void | Promise<void>
): Promise<BoundaryEvent[]> {
  const probe = setup()
  await scenario(probe.adapter(), probe)
  const boundaries = [...probe.trace]

  for (const boundary of boundaries) {
    const fs = setup()
    fs.rules.push({ index: boundary.index, action: 'crash' })
    try {
      await scenario(fs.adapter(), fs)
    } catch (error) {
      if (!(error instanceof SimCrash)) throw error
    }
    fs.restart()
    await check(fs, boundary)
  }
  return boundaries
}

