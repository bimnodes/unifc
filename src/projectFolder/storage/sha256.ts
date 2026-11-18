// P1-04a — SHA-256 through the browser's own Web Crypto (also present in Node), as lower-case hexadecimal.
// Needs a secure context (https or localhost) in the browser, like the File System Access API itself.
// The whole content has to be in memory: very large files are a decision of P1-04b (plan D2), measured, not guessed.

import { toHex } from './contract.ts'

export async function sha256(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('Web Crypto (crypto.subtle) is not available in this context')
  return toHex(new Uint8Array(await subtle.digest('SHA-256', bytes as BufferSource)))
}

export const sha256Text = (text: string): Promise<string> => sha256(new TextEncoder().encode(text))
