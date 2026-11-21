// `localStorage` that never throws. With site data blocked (Chrome «don't allow sites to save data», private modes) even READING `window.localStorage` raises a SecurityError,
// so the property access itself is inside the `try`. Persistence here is best-effort: a failed read is «nothing stored», a failed write is ignored.
export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // ignore: persistence is best-effort
  }
}
