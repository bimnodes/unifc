import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { readStored, writeStored } from './safeStorage.ts'

const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'window', original)
  else delete (globalThis as { window?: unknown }).window
})
const withWindow = (value: unknown) => Object.defineProperty(globalThis, 'window', { value, configurable: true, writable: true })
const securityError = () => new DOMException("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.", 'SecurityError')

test('M-F9 · con `localStorage` bloqueado (la propia propiedad lanza SecurityError) leer da null y escribir no lanza', () => {
  withWindow(Object.defineProperty({}, 'localStorage', { get: () => { throw securityError() } }))
  assert.equal(readStored('unifc-panel-width'), null)
  assert.doesNotThrow(() => writeStored('unifc-panel-width', '400'))
})

test('M-F9 · con `getItem`/`setItem` que lanzan (cuota, modo privado) leer da null y escribir no lanza', () => {
  withWindow({ localStorage: { getItem: () => { throw securityError() }, setItem: () => { throw securityError() } } })
  assert.equal(readStored('k'), null)
  assert.doesNotThrow(() => writeStored('k', 'v'))
})

test('M-F9 · con el almacenamiento disponible el comportamiento no cambia', () => {
  const data = new Map<string, string>()
  withWindow({ localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } })
  assert.equal(readStored('k'), null)
  writeStored('k', '420')
  assert.equal(readStored('k'), '420')
})
