// P1-04e-1 — The folder manifest, format 2, and the classification of whatever `unifc/unifc.json` holds.
//
//   {"app":"UniFC","createdAt":"<ISO date>","format":2,"instanceId":"<32 hex>","projectId":"<GlobalId>"}
//
// Canonical JSON (the same bytes in every browser; checked by exact bytes), strict: exactly these fields. Format 1 (`app`, `format`, `createdAt`,
// written by P1-03) stays readable and is only classified here; migrating it is another step (P1-04e-2). A format this version does not know, or
// a manifest that is not exactly the strict form, is never written over: it is read-only. This module only reads and classifies; it writes nothing.

import { canonicalBytes } from '../storage/canonicalJson.ts'
import { validProjectId } from '../storage/commitFormat.ts'
import { isIdentity } from './identity.ts'

export const MANIFEST_APP = 'UniFC'
export const MANIFEST_FORMAT_2 = 2
// A manifest is a few hundred bytes: anything bigger is not read
export const MANIFEST_MAX_BYTES = 4 * 1024

export interface ManifestV2 {
  app: 'UniFC'
  createdAt: string
  format: 2
  instanceId: string
  projectId: string
}

export type ManifestKind =
  // no unifc.json at all
  | { kind: 'absent' }
  // empty or only whitespace: what a write that was cut leaves
  | { kind: 'empty' }
  // format 1 (P1-03): readable, can be migrated; `createdAt` when it is a string
  | { kind: 'v1'; createdAt: string | null }
  | { kind: 'v2'; manifest: ManifestV2 }
  // UniFC, but a format newer than this version knows
  | { kind: 'future-format'; format: number }
  // UniFC, format 2 or an impossible format, that is not exactly the strict form (extra or missing fields, bad values, not canonical, too big)
  | { kind: 'invalid' }
  // not a UniFC manifest at all (not JSON, another `app`, not an object)
  | { kind: 'foreign' }

const isoDate = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.toISOString() === value
}

export function encodeManifestV2(fields: { createdAt: string; instanceId: string; projectId: string }): Uint8Array {
  if (!isoDate(fields.createdAt)) throw new Error('invalid manifest: createdAt')
  if (!isIdentity(fields.instanceId)) throw new Error('invalid manifest: instanceId')
  if (!validProjectId(fields.projectId)) throw new Error('invalid manifest: projectId')
  const manifest: ManifestV2 = { app: MANIFEST_APP, createdAt: fields.createdAt, format: 2, instanceId: fields.instanceId, projectId: fields.projectId }
  return canonicalBytes(manifest)
}

const decoder = new TextDecoder('utf-8', { fatal: true })

// What the bytes of `unifc.json` are (null: the file does not exist)
export function classifyManifest(bytes: Uint8Array | null): ManifestKind {
  if (bytes === null) return { kind: 'absent' }
  if (bytes.length > MANIFEST_MAX_BYTES) return { kind: 'foreign' }
  let text: string
  try {
    text = decoder.decode(bytes)
  } catch {
    return { kind: 'foreign' }
  }
  if (text.trim() === '') return { kind: 'empty' }

  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { kind: 'foreign' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { kind: 'foreign' }
  const record = value as Record<string, unknown>
  if (record.app !== MANIFEST_APP) return { kind: 'foreign' }

  const format = record.format
  // The same rule P1-03 uses: a whole number from 1 up; anything else is not a version this code can reason about
  if (typeof format !== 'number' || !Number.isInteger(format) || format < 1) return { kind: 'invalid' }
  if (format > MANIFEST_FORMAT_2) return { kind: 'future-format', format }
  if (format === 1) return { kind: 'v1', createdAt: typeof record.createdAt === 'string' ? record.createdAt : null }

  // Format 2: exactly the strict form, in exactly the canonical bytes
  const keys = Object.keys(record).sort().join()
  if (keys !== 'app,createdAt,format,instanceId,projectId') return { kind: 'invalid' }
  if (!isoDate(record.createdAt) || !isIdentity(record.instanceId) || !validProjectId(record.projectId)) return { kind: 'invalid' }
  const manifest = record as unknown as ManifestV2
  const canonical = canonicalBytes(manifest)
  if (canonical.length !== bytes.length || canonical.some((byte, index) => byte !== bytes[index])) return { kind: 'invalid' }
  return { kind: 'v2', manifest }
}

// ---- What the manifest says about THIS project and THIS instance ----------------------------------------------------------------

export type ManifestCheck =
  | { state: 'ok'; manifest: ManifestV2 }
  // the folder has no manifest yet: a new folder (the code that creates it writes format 2 directly)
  | { state: 'unmanaged' }
  | { state: 'needs-migration' }
  | { state: 'manifest-empty' }
  | { state: 'foreign' }
  | { state: 'read-only'; reason: 'future-format' | 'invalid' }
  | { state: 'foreign-project'; manifestProjectId: string }
  | { state: 'foreign-instance'; manifestInstanceId: string }

// The checks of §6.2, in their order: the FIRST that fails decides. A manifest that differs in the project and in the instance is `foreign-project`.
// `instanceId` null: this browser has no instance registered for the project, so there is nothing to compare it with.
export function checkManifest(kind: ManifestKind, expected: { projectId: string; instanceId: string | null }): ManifestCheck {
  switch (kind.kind) {
    case 'absent':
      return { state: 'unmanaged' }
    case 'empty':
      return { state: 'manifest-empty' }
    case 'v1':
      return { state: 'needs-migration' }
    case 'foreign':
      return { state: 'foreign' }
    case 'future-format':
      return { state: 'read-only', reason: 'future-format' }
    case 'invalid':
      return { state: 'read-only', reason: 'invalid' }
    case 'v2':
      if (kind.manifest.projectId !== expected.projectId) return { state: 'foreign-project', manifestProjectId: kind.manifest.projectId }
      if (expected.instanceId !== null && kind.manifest.instanceId !== expected.instanceId) return { state: 'foreign-instance', manifestInstanceId: kind.manifest.instanceId }
      return { state: 'ok', manifest: kind.manifest }
  }
}
