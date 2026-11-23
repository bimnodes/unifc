// Lives in `src/shared/` (D-C1): the product needs it too, and the product may not import the experimental storage (E20); `projectFolder/storage/sha256.ts` re-exports it.
// P1-04a — SHA-256 through the browser's own Web Crypto (also present in Node), as lower-case hexadecimal.
// Needs a secure context (https or localhost) in the browser, like the File System Access API itself.
// The whole content has to be in memory: very large files are a decision of P1-04b (plan D2), measured, not guessed.

const toHex = (bytes: Uint8Array): string => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')

export async function sha256(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('Web Crypto (crypto.subtle) is not available in this context')
  return toHex(new Uint8Array(await subtle.digest('SHA-256', bytes as BufferSource)))
}

export const sha256Text = (text: string): Promise<string> => sha256(new TextEncoder().encode(text))
