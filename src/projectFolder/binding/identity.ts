// P1-04e-1 — The identities of a folder and of a browser.
//
//   projectId   the project: the GlobalId of its IfcProject (not made here)
//   instanceId  a folder: 128 random bits, 32 hexadecimal characters
//   clientId    a browser (profile and origin) as a writer: 128 random bits, 32 hexadecimal characters
//
// Both random identities are opaque and carry nothing about a person or a computer. They are NOT secret and they do NOT stay on this
// computer: the `instanceId` is in the manifest and both are in the commits, so they travel with the folder when it is copied, synced or
// shared. Copying a folder keeps its `instanceId`: the identifier names the content of a manifest, not a place. Nothing here can tell a
// copy from the original; only the handle a browser registered can, and only inside that browser (see bindingPolicy.ts).

import { toHex } from '../storage/contract.ts'

export const IDENTITY_PATTERN = /^[0-9a-f]{32}$/

export const isIdentity = (value: unknown): value is string => typeof value === 'string' && IDENTITY_PATTERN.test(value)

// 128 random bits as 32 lower-case hexadecimal characters
export function newIdentity(fill: (bytes: Uint8Array) => void = bytes => void globalThis.crypto.getRandomValues(bytes as Uint8Array<ArrayBuffer>)): string {
  const bytes = new Uint8Array(16)
  fill(bytes)
  return toHex(bytes)
}
