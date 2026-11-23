// P1-06b — A strict ZIP «STORED» profile: the container of the project package. It is NOT a general ZIP reader or writer (plan P1-06 addendum v0.3, §3).
//
// The profile, which is all the reader accepts and all the writer produces:
//  - one disk, no archive comment, no data after the end record, no gaps between entries: the local entries tile [0, central directory) exactly, in the same
//    order as the central directory, and the central directory ends exactly where the end record starts;
//  - every entry STORED (method 0) with flags 0 (no encryption, no data descriptor, no UTF-8 flag: names are ASCII), no extra fields, no entry comment, no directories,
//    no ZIP64 (sizes and counts far below 4 GiB / 65 535); compressed size = real size;
//  - the central directory and the local header of every entry agree on everything: signature, method, flags, CRC-32, sizes, name, offset;
//  - CRC-32 checked on every entry; names validated (see `entryNameProblem`), no duplicates, no collision by upper/lower case (Windows), no file/folder conflict.
// Date, time, attributes, «version made by» and «version needed» must be EXACTLY the constants the writer uses (a reader that ignored them would accept many different
// byte strings for one package, and a Unix mode planted in the attributes would be honoured by a tool that extracts the file by hand). Packages from other tools are out of profile.
//
// Limits are checked BEFORE any data is read or any memory is reserved: the count and the declared sizes are compared with the caller's limits, then with what is really
// there. The limits a package says about itself are never used here. Memory: the reader returns VIEWS of the input (no copies); the writer reserves one buffer, after
// every size was checked.
//
// «STORED, no decompression» is a smaller attack surface, not a proof of absence of vulnerabilities: this module is covered by negative tests of every gate, by a
// reproducible malformed corpus, by seeded random mutation and by comparison with independent readers.

const MiB = 1024 * 1024

export interface ZipLimits {
  maxEntries: number
  maxEntryBytes: number
  maxTotalBytes: number
}

// Ceilings of the FORMAT, not a promise that this much memory is safe (plan v0.3 §4)
export const ZIP_CEILINGS: Readonly<ZipLimits> = Object.freeze({ maxEntries: 1024, maxEntryBytes: 50 * MiB, maxTotalBytes: 256 * MiB })
// What a caller gets by default: a lower operating budget
export const ZIP_DEFAULTS: Readonly<ZipLimits> = Object.freeze({ maxEntries: 1024, maxEntryBytes: 50 * MiB, maxTotalBytes: 128 * MiB })

export type ZipProblem =
  | 'invalid-input'
  | 'invalid-limits'
  | 'too-short'
  | 'too-large'
  | 'bad-end' // no end record exactly at the end: a comment, data after it, or not a ZIP
  | 'multi-disk'
  | 'zip64'
  | 'too-many-entries'
  | 'central-directory' // the central directory is not exactly where the end record says, or an entry of it is malformed
  | 'local-header'
  | 'layout' // gaps, overlaps, or entries out of order
  | 'unsupported-version'
  | 'metadata' // date, time, attributes or «made by» that are not the profile's own constants
  | 'unsupported-flags'
  | 'unsupported-method'
  | 'unsupported-extra'
  | 'size-mismatch'
  | 'entry-too-large'
  | 'total-too-large'
  | 'crc'
  | 'bad-name'
  | 'duplicate-name'
  | 'path-conflict'

export type ZipResult<T> = ({ ok: true } & T) | { ok: false; code: ZipProblem; message: string }
export interface ZipEntry {
  name: string
  // A view of the input, not a copy
  data: Uint8Array
}

const fail = (code: ZipProblem, message: string): { ok: false; code: ZipProblem; message: string } => ({ ok: false, code, message })

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_END = 0x06054b50
const LOCAL_FIXED = 30
const CENTRAL_FIXED = 46
const END_SIZE = 22
const MAX_NAME = 200
const MAX_SEGMENT = 100
// 1980-01-01 00:00:00, always: the writer does not read the clock
const DOS_TIME = 0
const DOS_DATE = 0x0021
// «version made by» 2.0, host MS-DOS; «version needed» 2.0
const VERSION = 20

// ---- CRC-32 (IEEE, the one ZIP uses) --------------------------------------------------------------------------------------------

const TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

// ---- Names ---------------------------------------------------------------------------------------------------------------------

const RESERVED = new Set(['con', 'prn', 'aux', 'nul', ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`)])
const SAFE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/

// Why a name is not acceptable, or null. Only ASCII letters, digits, `.`, `_`, `-` and `/`; no empty, `.` or `..` segment, no absolute path or drive, no backslash, no
// segment that ends in a dot (Windows drops it), no Windows reserved name (with or without extension), bounded lengths.
export function entryNameProblem(name: unknown): string | null {
  if (typeof name !== 'string' || name.length === 0) return 'empty name'
  if (name.length > MAX_NAME) return 'name too long'
  if (!SAFE.test(name)) return 'characters outside [A-Za-z0-9._-] and «/», an empty segment, an absolute path or a backslash'
  for (const segment of name.split('/')) {
    if (segment === '.' || segment === '..') return '«.» or «..» segment'
    if (segment.length > MAX_SEGMENT) return 'segment too long'
    if (segment.endsWith('.')) return 'segment ends in a dot'
    if (RESERVED.has(segment.split('.')[0].toLowerCase())) return 'Windows reserved name'
  }
  return null
}

// Duplicates (also by case) and a name that is both a file and the folder of another
function namesProblem(names: string[]): { code: ZipProblem; message: string } | null {
  const folded = new Set<string>()
  for (const name of names) {
    const key = name.toLowerCase()
    if (folded.has(key)) return { code: 'duplicate-name', message: `the name «${name}» appears twice (names are compared without regard to case)` }
    folded.add(key)
  }
  for (const key of folded) {
    for (let at = key.indexOf('/'); at >= 0; at = key.indexOf('/', at + 1)) {
      if (folded.has(key.slice(0, at))) return { code: 'path-conflict', message: `«${key.slice(0, at)}» is both a file and a folder` }
    }
  }
  return null
}

// ---- Limits --------------------------------------------------------------------------------------------------------------------

export function resolveLimits(limits: Partial<ZipLimits> | undefined): ZipLimits | null {
  const merged = { ...ZIP_DEFAULTS, ...limits }
  for (const key of ['maxEntries', 'maxEntryBytes', 'maxTotalBytes'] as const) {
    const value = merged[key]
    if (!Number.isSafeInteger(value) || value < 0) return null
    // A caller may lower a limit, never raise it past the ceiling of the format
    merged[key] = Math.min(value, ZIP_CEILINGS[key])
  }
  return merged
}

// ---- Writer --------------------------------------------------------------------------------------------------------------------

export function writeStoredZip(entries: { name: string; data: Uint8Array }[], limits?: Partial<ZipLimits>): ZipResult<{ bytes: Uint8Array }> {
  const lim = resolveLimits(limits)
  if (!lim) return fail('invalid-limits', 'limits must be non-negative integers')
  if (!Array.isArray(entries)) return fail('invalid-input', 'entries must be a list')
  if (entries.length > lim.maxEntries) return fail('too-many-entries', `${entries.length} entries is over the limit of ${lim.maxEntries}`)

  // Everything is checked before a single byte is reserved
  let total = 0
  let size = END_SIZE
  const encoded = new TextEncoder()
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null || !(entry.data instanceof Uint8Array)) return fail('invalid-input', 'every entry needs a name and bytes')
    const problem = entryNameProblem(entry.name)
    if (problem) return fail('bad-name', `«${String(entry.name).slice(0, 60)}»: ${problem}`)
    if (entry.data.length > lim.maxEntryBytes) return fail('entry-too-large', `«${entry.name}» is ${entry.data.length} bytes, over the limit of ${lim.maxEntryBytes}`)
    total += entry.data.length
    if (total > lim.maxTotalBytes) return fail('total-too-large', `the entries add up to more than ${lim.maxTotalBytes} bytes`)
    size += LOCAL_FIXED + CENTRAL_FIXED + 2 * entry.name.length + entry.data.length
  }
  const names = namesProblem(entries.map(entry => entry.name))
  if (names) return fail(names.code, names.message)

  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let at = 0
  const offsets: number[] = []
  const crcs: number[] = []
  for (const entry of entries) {
    const name = encoded.encode(entry.name)
    const crc = crc32(entry.data)
    offsets.push(at)
    crcs.push(crc)
    view.setUint32(at, SIG_LOCAL, true)
    view.setUint16(at + 4, VERSION, true)
    view.setUint16(at + 6, 0, true)
    view.setUint16(at + 8, 0, true)
    view.setUint16(at + 10, DOS_TIME, true)
    view.setUint16(at + 12, DOS_DATE, true)
    view.setUint32(at + 14, crc, true)
    view.setUint32(at + 18, entry.data.length, true)
    view.setUint32(at + 22, entry.data.length, true)
    view.setUint16(at + 26, name.length, true)
    view.setUint16(at + 28, 0, true)
    out.set(name, at + LOCAL_FIXED)
    out.set(entry.data, at + LOCAL_FIXED + name.length)
    at += LOCAL_FIXED + name.length + entry.data.length
  }
  const directory = at
  entries.forEach((entry, index) => {
    const name = encoded.encode(entry.name)
    view.setUint32(at, SIG_CENTRAL, true)
    view.setUint16(at + 4, VERSION, true)
    view.setUint16(at + 6, VERSION, true)
    view.setUint16(at + 8, 0, true)
    view.setUint16(at + 10, 0, true)
    view.setUint16(at + 12, DOS_TIME, true)
    view.setUint16(at + 14, DOS_DATE, true)
    view.setUint32(at + 16, crcs[index], true)
    view.setUint32(at + 20, entry.data.length, true)
    view.setUint32(at + 24, entry.data.length, true)
    view.setUint16(at + 28, name.length, true)
    view.setUint16(at + 30, 0, true)
    view.setUint16(at + 32, 0, true)
    view.setUint16(at + 34, 0, true)
    view.setUint16(at + 36, 0, true)
    view.setUint32(at + 38, 0, true)
    view.setUint32(at + 42, offsets[index], true)
    out.set(name, at + CENTRAL_FIXED)
    at += CENTRAL_FIXED + name.length
  })
  view.setUint32(at, SIG_END, true)
  view.setUint16(at + 4, 0, true)
  view.setUint16(at + 6, 0, true)
  view.setUint16(at + 8, entries.length, true)
  view.setUint16(at + 10, entries.length, true)
  view.setUint32(at + 12, at - directory, true)
  view.setUint32(at + 16, directory, true)
  view.setUint16(at + 20, 0, true)
  return { ok: true, bytes: out }
}

// ---- Reader --------------------------------------------------------------------------------------------------------------------

// The most a file can weigh and still be looked at: the data limit plus the most the headers of the allowed entries could take. It is the FIRST check of `readStoredZip`, exported so a
// caller can ask it of a file's size BEFORE reading the file (TD-P1-06d-05). It is a bound on the size, never proof that a file within it is a valid package.
const containerBound = (lim: ZipLimits): number => lim.maxTotalBytes + END_SIZE + lim.maxEntries * (LOCAL_FIXED + CENTRAL_FIXED + 2 * MAX_NAME)
export function maxContainerBytes(limits?: Partial<ZipLimits>): number | null {
  const lim = resolveLimits(limits)
  return lim ? containerBound(lim) : null
}

export function readStoredZip(bytes: Uint8Array, limits?: Partial<ZipLimits>): ZipResult<{ entries: ZipEntry[] }> {
  const lim = resolveLimits(limits)
  if (!lim) return fail('invalid-limits', 'limits must be non-negative integers')
  if (!(bytes instanceof Uint8Array)) return fail('invalid-input', 'the package must be bytes')
  if (bytes.length < END_SIZE) return fail('too-short', 'too short to be a ZIP file')
  // Before anything is parsed: the file cannot be bigger than the data limit plus the most the headers of the allowed entries could take
  if (bytes.length > containerBound(lim)) return fail('too-large', `the file is ${bytes.length} bytes, over what the limits allow`)

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - END_SIZE
  // The end record is exactly at the end: a comment or any data after it makes this «not our profile»
  if (view.getUint32(end, true) !== SIG_END) return fail('bad-end', 'no end-of-archive record exactly at the end of the file (comments and trailing data are not accepted)')
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) return fail('multi-disk', 'multi-disk archives are not accepted')
  const entriesHere = view.getUint16(end + 8, true)
  const entriesAll = view.getUint16(end + 10, true)
  const directorySize = view.getUint32(end + 12, true)
  const directoryAt = view.getUint32(end + 16, true)
  if (view.getUint16(end + 20, true) !== 0) return fail('bad-end', 'an archive comment is not accepted')
  if (entriesAll === 0xffff || entriesHere === 0xffff || directorySize === 0xffffffff || directoryAt === 0xffffffff) return fail('zip64', 'ZIP64 is not accepted')
  if (entriesHere !== entriesAll) return fail('central-directory', 'the entry counts of the end record disagree')
  // The count is bounded BEFORE the directory is walked
  if (entriesAll > lim.maxEntries) return fail('too-many-entries', `${entriesAll} entries is over the limit of ${lim.maxEntries}`)
  if (directoryAt + directorySize !== end) return fail('central-directory', 'the central directory does not end exactly where the end record starts')
  if (directorySize < entriesAll * CENTRAL_FIXED || directorySize > entriesAll * (CENTRAL_FIXED + MAX_NAME)) return fail('central-directory', 'the size of the central directory cannot hold that many entries')

  const decoder = new TextDecoder('ascii')
  interface Central {
    name: string
    crc: number
    size: number
    offset: number
  }
  const central: Central[] = []
  let at = directoryAt
  let total = 0
  for (let index = 0; index < entriesAll; index++) {
    if (at + CENTRAL_FIXED > end) return fail('central-directory', 'a central entry is cut short')
    if (view.getUint32(at, true) !== SIG_CENTRAL) return fail('central-directory', 'a central entry has a wrong signature')
    if (view.getUint16(at + 6, true) > VERSION) return fail('unsupported-version', 'an entry needs a newer ZIP version than the profile')
    if (view.getUint16(at + 8, true) !== 0) return fail('unsupported-flags', 'flags are not accepted (encryption, data descriptor, UTF-8 names)')
    if (view.getUint16(at + 10, true) !== 0) return fail('unsupported-method', 'only STORED entries are accepted (no compression)')
    const crc = view.getUint32(at + 16, true)
    const compressed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    if (compressed === 0xffffffff || size === 0xffffffff) return fail('zip64', 'ZIP64 is not accepted')
    if (compressed !== size) return fail('size-mismatch', 'compressed and real size differ in a STORED entry')
    if (view.getUint16(at + 30, true) !== 0 || view.getUint16(at + 32, true) !== 0) return fail('unsupported-extra', 'extra fields and entry comments are not accepted')
    if (view.getUint16(at + 34, true) !== 0) return fail('multi-disk', 'an entry starts on another disk')
    if (view.getUint16(at + 4, true) !== VERSION || view.getUint16(at + 6, true) !== VERSION || view.getUint16(at + 12, true) !== DOS_TIME || view.getUint16(at + 14, true) !== DOS_DATE || view.getUint16(at + 36, true) !== 0 || view.getUint32(at + 38, true) !== 0) return fail('metadata', 'a central entry carries a date, time, attributes or version that are not the profile constants')
    if (nameLength === 0 || nameLength > MAX_NAME) return fail('bad-name', 'a name has an impossible length')
    if (at + CENTRAL_FIXED + nameLength > end) return fail('central-directory', 'a central entry is cut short')
    // Limits against the DECLARED sizes, before any data is touched
    if (size > lim.maxEntryBytes) return fail('entry-too-large', `an entry declares ${size} bytes, over the limit of ${lim.maxEntryBytes}`)
    total += size
    if (total > lim.maxTotalBytes) return fail('total-too-large', `the entries declare more than ${lim.maxTotalBytes} bytes in total`)
    const nameBytes = bytes.subarray(at + CENTRAL_FIXED, at + CENTRAL_FIXED + nameLength)
    if (nameBytes.some(byte => byte < 0x20 || byte > 0x7e)) return fail('bad-name', 'a name has characters outside printable ASCII')
    const name = decoder.decode(nameBytes)
    const problem = entryNameProblem(name)
    if (problem) return fail('bad-name', `«${name.slice(0, 60)}»: ${problem}`)
    central.push({ name, crc, size, offset: view.getUint32(at + 42, true) })
    at += CENTRAL_FIXED + nameLength
  }
  if (at !== end) return fail('central-directory', 'the central directory holds more than its entries')
  const names = namesProblem(central.map(entry => entry.name))
  if (names) return fail(names.code, names.message)

  // The local entries tile [0, directory) exactly, in the order of the directory
  const entries: ZipEntry[] = []
  let cursor = 0
  for (const entry of central) {
    if (entry.offset !== cursor) return fail('layout', `«${entry.name}» does not start where the previous entry ends (gaps, overlaps and reordering are not accepted)`)
    if (cursor + LOCAL_FIXED > directoryAt) return fail('local-header', `the header of «${entry.name}» is cut short`)
    if (view.getUint32(cursor, true) !== SIG_LOCAL) return fail('local-header', `the header of «${entry.name}» has a wrong signature`)
    if (view.getUint16(cursor + 4, true) > VERSION) return fail('unsupported-version', `«${entry.name}» needs a newer ZIP version than the profile`)
    if (view.getUint16(cursor + 6, true) !== 0) return fail('unsupported-flags', `«${entry.name}»: flags are not accepted`)
    if (view.getUint16(cursor + 8, true) !== 0) return fail('unsupported-method', `«${entry.name}»: only STORED entries are accepted`)
    if (view.getUint32(cursor + 14, true) !== entry.crc || view.getUint32(cursor + 18, true) !== entry.size || view.getUint32(cursor + 22, true) !== entry.size) return fail('local-header', `«${entry.name}»: the local header disagrees with the central directory (CRC or sizes)`)
    const nameLength = view.getUint16(cursor + 26, true)
    if (view.getUint16(cursor + 28, true) !== 0) return fail('unsupported-extra', `«${entry.name}»: extra fields are not accepted`)
    if (view.getUint16(cursor + 4, true) !== VERSION || view.getUint16(cursor + 10, true) !== DOS_TIME || view.getUint16(cursor + 12, true) !== DOS_DATE) return fail('metadata', `«${entry.name}»: the local header carries a date, time or version that are not the profile's constants`)
    if (nameLength !== entry.name.length) return fail('local-header', `«${entry.name}»: the local name differs from the central one`)
    const dataAt = cursor + LOCAL_FIXED + nameLength
    // The data must be really there: this is the check against the real size of the file
    if (dataAt + entry.size > directoryAt) return fail('layout', `«${entry.name}» runs past the central directory`)
    const localName = bytes.subarray(cursor + LOCAL_FIXED, dataAt)
    for (let i = 0; i < nameLength; i++) if (localName[i] !== entry.name.charCodeAt(i)) return fail('local-header', `«${entry.name}»: the local name differs from the central one`)
    const data = bytes.subarray(dataAt, dataAt + entry.size)
    if (crc32(data) !== entry.crc) return fail('crc', `«${entry.name}»: CRC-32 does not match its data`)
    entries.push({ name: entry.name, data })
    cursor = dataAt + entry.size
  }
  if (cursor !== directoryAt) return fail('layout', 'there is data between the last entry and the central directory')
  return { ok: true, entries }
}
