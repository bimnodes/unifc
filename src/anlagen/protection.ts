// Protection of a Vorlage against accidental edits (not against someone who sets out to break it).
// The IFC file carries a record in its header: a public key, the matching private key locked with the password (PBKDF2 > AES-GCM), and a signature of the whole file.
//  · Without the password the Vorlage opens read-only (the private key stays locked).
//  · With it, saving signs the new content. A file changed by anything else no longer matches its signature: the app says so.
// Everything is WebCrypto in the browser; nothing leaves the machine. A lost password cannot be recovered.

export const MARKER = 'UNIFC-PROTECTION:'
const ITERATIONS = 210_000

export interface ProtectionRecord {
  v: 1
  salt: string
  iter: number
  iv: string
  // The private key (PKCS8) locked with the password
  key: string
  // The public key (SPKI)
  pub: string
  // Signature of the file with this record's payload empty
  sig: string
}

// What a person holds after entering the password: the record (to write back) and the key (to sign with), in memory only
export interface Unlocked {
  record: Omit<ProtectionRecord, 'sig'>
  signingKey: CryptoKey
}

export type Inspection =
  // valid: the content matches its signature · tampered: it does not · unreadable: the record itself is damaged
  { status: 'none' } | { status: 'valid' | 'tampered' | 'unreadable'; record: ProtectionRecord | null }

const subtle = () => globalThis.crypto.subtle

function toB64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const utf8 = (text: string) => new TextEncoder().encode(text)
const ECDSA = { name: 'ECDSA', hash: 'SHA-256' } as const

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

const importSigningKey = (pkcs8: Uint8Array<ArrayBuffer>) => subtle().importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])

// A new protection with this password: new key pair, private half locked
export async function createProtection(password: string): Promise<Unlocked> {
  const pair = await subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pkcs8 = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey))
  const pub = new Uint8Array(await subtle().exportKey('spki', pair.publicKey))
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)))
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)))
  const locked = await subtle().encrypt({ name: 'AES-GCM', iv }, await passwordKey(password, salt, ITERATIONS), pkcs8)
  return { record: { v: 1, salt: toB64(salt), iter: ITERATIONS, iv: toB64(iv), key: toB64(locked), pub: toB64(pub) }, signingKey: await importSigningKey(pkcs8) }
}

// null: wrong password (the locked key does not open)
export async function unlockProtection(record: ProtectionRecord, password: string): Promise<Unlocked | null> {
  try {
    const aes = await passwordKey(password, fromB64(record.salt), record.iter)
    const pkcs8 = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(record.iv) }, aes, fromB64(record.key)))
    const { sig: _sig, ...rest } = record
    void _sig
    return { record: rest, signingKey: await importSigningKey(pkcs8 as Uint8Array<ArrayBuffer>) }
  } catch {
    return null
  }
}

const PAYLOAD = new RegExp(`'${MARKER}([A-Za-z0-9_-]*)'`)

// Only the header counts: the first ENDSEC closes it. A node called like the marker must not be taken for a record.
const headerEnd = (text: string) => {
  const end = text.indexOf('ENDSEC;')
  return end < 0 ? text.length : end
}
const hasPayload = (text: string) => PAYLOAD.test(text.slice(0, headerEnd(text)))

// Puts a payload (empty or the record) in the header's description, after the existing text
function withPayload(text: string, payload: string): string {
  const end = headerEnd(text)
  const head = text.slice(0, end)
  const rest = text.slice(end)
  if (PAYLOAD.test(head)) return head.replace(PAYLOAD, `'${MARKER}${payload}'`) + rest
  return head.replace(/FILE_DESCRIPTION\(\('((?:[^']|'')*)'\)/, (_all, description: string) => `FILE_DESCRIPTION(('${description}','${MARKER}${payload}')`) + rest
}

// The file as written by writeVorlageIfc, protected: the header carries the record and the signature of everything else
export async function sealText(text: string, unlocked: Unlocked): Promise<string> {
  const unsigned = withPayload(text, '')
  const sig = toB64(await subtle().sign(ECDSA, unlocked.signingKey, utf8(unsigned)))
  const record: ProtectionRecord = { ...unlocked.record, sig }
  return withPayload(unsigned, toB64(utf8(JSON.stringify(record))))
}

export function readRecord(text: string): ProtectionRecord | null {
  const found = PAYLOAD.exec(text.slice(0, headerEnd(text)))
  if (!found || found[1] === '') return null
  try {
    const record = JSON.parse(new TextDecoder().decode(fromB64(found[1]))) as ProtectionRecord
    return record.v === 1 && [record.salt, record.iv, record.key, record.pub, record.sig].every(part => typeof part === 'string') && typeof record.iter === 'number' ? record : null
  } catch {
    return null
  }
}

export async function inspectProtection(text: string): Promise<Inspection> {
  if (!hasPayload(text)) return { status: 'none' }
  const record = readRecord(text)
  if (!record) return { status: 'unreadable', record: null }
  try {
    const pub = await subtle().importKey('spki', fromB64(record.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await subtle().verify(ECDSA, pub, fromB64(record.sig), utf8(withPayload(text, '')))
    return { status: ok ? 'valid' : 'tampered', record }
  } catch {
    return { status: 'unreadable', record }
  }
}
