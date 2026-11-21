// Hace reproducibles los GlobalId del fixture: sustituye crypto.getRandomValues por un PRNG con semilla.
// Solo para pruebas P0; no se importa desde src/.
export function seedRandom(seed: number): void {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { getRandomValues: (arr: Uint8Array) => (arr.forEach((_v, i) => (arr[i] = Math.floor(next() * 256))), arr) },
  })
}

// La cabecera FILE_NAME lleva la hora de generación: se fija para que el fixture sea byte a byte estable
export const fixedDate = (text: string) => text.replace(/(FILE_NAME\('[^']*'),'\d{4}-\d\d-\d\dT[\d:]+'/, "$1,'2026-11-18T00:00:00'")
