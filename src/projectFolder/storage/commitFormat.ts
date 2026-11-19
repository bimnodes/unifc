// P1-04c — Formats of the immutable commit (v1) and of the two HEAD slots. Pure: no storage, no clock, nothing random.
//
// A COMMIT says "at generation N of project P, the IFC was this blob, and its parent was that commit". It is canonical JSON, its
// identity is the SHA-256 of those exact bytes, and it is never modified. Fields:
//
//   format       1
//   projectId    GlobalId of the IfcProject the folder belongs to
//   generation   1, 2, 3 … (order is the generation, never a clock)
//   parent       id of the previous commit, null only at generation 1
//   ifc          { hash, size } of the blob that holds the IFC
//   appVersion   free text of the writer
//   instanceId   RESERVED, null until P1-04e (identity of the folder)
//   clientId     RESERVED, null until P1-04e (identity of the browser)
//
// A HEAD SLOT (HEAD.a.json / HEAD.b.json) points at a commit: { format, projectId, generation, commit, checksum }, where `checksum`
// is the SHA-256 of the canonical JSON of the other four fields, so a slot validates itself. It is the only mutable file of the
// layout, and each save writes the slot that is NOT current.

import { canonicalBytes, isCanonical } from './canonicalJson.ts'
import { sha256 } from './sha256.ts'

export const COMMIT_FORMAT = 1
export const SLOT_FORMAT = 1
export const COMMIT_ROOT = 'commits'
export const SLOT_FILES = { a: 'HEAD.a.json', b: 'HEAD.b.json' } as const
export type SlotName = keyof typeof SLOT_FILES

// A commit or a slot is a few hundred bytes. Anything bigger is not one, and is never loaded.
export const COMMIT_MAX_BYTES = 16 * 1024
export const SLOT_MAX_BYTES = 4 * 1024

export interface CommitV1 {
  format: 1
  projectId: string
  generation: number
  parent: string | null
  ifc: { hash: string; size: number }
  appVersion: string
  // Reserved, defined from v1: null for now (32 lower-case hexadecimal characters once P1-04e gives them a value)
  instanceId: string | null
  clientId: string | null
}

export interface SlotV1 {
  format: 1
  projectId: string
  generation: number
  commit: string
  checksum: string
}

const HASH = /^[0-9a-f]{64}$/
const IDENTITY = /^[0-9a-f]{32}$/

export const isHash = (value: unknown): value is string => typeof value === 'string' && HASH.test(value)

// 1 to 128 characters, nothing a file system or a log could read as something else
export const validProjectId = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= 128 && ![...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) && value === value.trim()
const validGeneration = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= 9_999_999_999

export type CommitProblem = 'not-an-object' | 'format' | 'project-id' | 'generation' | 'parent' | 'ifc' | 'app-version' | 'reserved-field' | 'unknown-field'

// The commit, or the first thing wrong with it. Exact: an extra field is a problem, so a commit means one thing only.
export function validateCommit(value: unknown): { ok: true; commit: CommitV1 } | { ok: false; problem: CommitProblem } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problem: 'not-an-object' }
  const record = value as Record<string, unknown>
  const known = ['format', 'projectId', 'generation', 'parent', 'ifc', 'appVersion', 'instanceId', 'clientId']
  if (Object.keys(record).some(key => !known.includes(key))) return { ok: false, problem: 'unknown-field' }
  if (record.format !== COMMIT_FORMAT) return { ok: false, problem: 'format' }
  if (!validProjectId(record.projectId)) return { ok: false, problem: 'project-id' }
  if (!validGeneration(record.generation)) return { ok: false, problem: 'generation' }
  // The first commit has no parent; every other one has exactly one
  if (record.generation === 1 ? record.parent !== null : !isHash(record.parent)) return { ok: false, problem: 'parent' }
  const ifc = record.ifc as Record<string, unknown> | null
  if (typeof ifc !== 'object' || ifc === null || Object.keys(ifc).length !== 2 || !isHash(ifc.hash) || !Number.isSafeInteger(ifc.size) || (ifc.size as number) < 0) return { ok: false, problem: 'ifc' }
  if (typeof record.appVersion !== 'string' || record.appVersion.length < 1 || record.appVersion.length > 64 || [...record.appVersion].some(char => char.charCodeAt(0) < 32)) return { ok: false, problem: 'app-version' }
  // Reserved fields must be present, and null or an identity
  for (const key of ['instanceId', 'clientId'] as const) if (!(record[key] === null || (typeof record[key] === 'string' && IDENTITY.test(record[key] as string)))) return { ok: false, problem: 'reserved-field' }
  return { ok: true, commit: record as unknown as CommitV1 }
}

export interface EncodedCommit {
  commit: CommitV1
  bytes: Uint8Array
  // SHA-256 of `bytes`: the identity of the commit
  id: string
}

export async function encodeCommit(commit: CommitV1): Promise<EncodedCommit> {
  const checked = validateCommit(commit)
  if (!checked.ok) throw new Error(`invalid commit: ${checked.problem}`)
  const bytes = canonicalBytes(commit)
  return { commit, bytes, id: await sha256(bytes) }
}

export type CommitParse = { ok: true; commit: CommitV1; id: string } | { ok: false; problem: CommitProblem | 'not-json' | 'not-canonical' | 'oversized' }

// Bytes to commit. The file must be exactly the canonical form of a valid commit: nothing hand-edited, nothing extra.
export async function parseCommit(bytes: Uint8Array): Promise<CommitParse> {
  if (bytes.length > COMMIT_MAX_BYTES) return { ok: false, problem: 'oversized' }
  let text: string
  let value: unknown
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    value = JSON.parse(text)
  } catch {
    return { ok: false, problem: 'not-json' }
  }
  if (!isCanonical(text)) return { ok: false, problem: 'not-canonical' }
  const checked = validateCommit(value)
  return checked.ok ? { ok: true, commit: checked.commit, id: await sha256(bytes) } : checked
}

export const generationText = (generation: number): string => String(generation).padStart(10, '0')
export const commitDirectory = (generation: number, id: string): string => `${COMMIT_ROOT}/${generationText(generation)}-${id}`

const COMMIT_DIR = /^(\d{10})-([0-9a-f]{64})$/
export function parseCommitDirectory(name: string): { generation: number; id: string } | null {
  const match = COMMIT_DIR.exec(name)
  return match ? { generation: Number(match[1]), id: match[2] } : null
}

// ---- Slots ------------------------------------------------------------------------------------------------------------------

const slotBody = (slot: Omit<SlotV1, 'checksum'>) => ({ format: slot.format, projectId: slot.projectId, generation: slot.generation, commit: slot.commit })

export async function encodeSlot(fields: { projectId: string; generation: number; commit: string }): Promise<{ slot: SlotV1; bytes: Uint8Array }> {
  if (!validProjectId(fields.projectId) || !validGeneration(fields.generation) || !isHash(fields.commit)) throw new Error('invalid slot')
  const body = { format: SLOT_FORMAT, projectId: fields.projectId, generation: fields.generation, commit: fields.commit } as const
  const slot: SlotV1 = { ...body, checksum: await sha256(canonicalBytes(body)) }
  return { slot, bytes: canonicalBytes(slot) }
}

export type SlotParse = { ok: true; slot: SlotV1 } | { ok: false; problem: 'oversized' | 'not-json' | 'not-canonical' | 'fields' | 'checksum' | 'future-format' }

export async function parseSlot(bytes: Uint8Array): Promise<SlotParse> {
  if (bytes.length > SLOT_MAX_BYTES) return { ok: false, problem: 'oversized' }
  let text: string
  let value: unknown
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    value = JSON.parse(text)
  } catch {
    return { ok: false, problem: 'not-json' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problem: 'fields' }
  const record = value as Record<string, unknown>
  if (typeof record.format === 'number' && record.format > SLOT_FORMAT) return { ok: false, problem: 'future-format' }
  if (!isCanonical(text)) return { ok: false, problem: 'not-canonical' }
  if (Object.keys(record).sort().join() !== 'checksum,commit,format,generation,projectId') return { ok: false, problem: 'fields' }
  if (record.format !== SLOT_FORMAT || !validProjectId(record.projectId) || !validGeneration(record.generation) || !isHash(record.commit) || !isHash(record.checksum)) return { ok: false, problem: 'fields' }
  const slot = record as unknown as SlotV1
  const expected = await sha256(canonicalBytes(slotBody(slot)))
  return expected === slot.checksum ? { ok: true, slot } : { ok: false, problem: 'checksum' }
}

