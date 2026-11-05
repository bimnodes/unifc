// IFC GlobalId: a 128-bit value written as 22 characters in IFC's base-64 alphabet
export function newGuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const chars =
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'

  let value = 0n

  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte)
  }

  let result = ''

  for (let i = 0; i < 22; i++) {
    result = chars[Number(value & 63n)] + result
    value >>= 6n
  }

  return result
}
