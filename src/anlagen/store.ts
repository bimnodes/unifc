// P2.0 prototype state. TEMPORARY: it lives in this browser's localStorage under one key. It is NOT in the project IFC, the project folder or any save, and it does not
// follow the project to another browser or machine. `reset` clears it. Replacing this with real persistence is P2.1.
import { useSyncExternalStore } from 'react'
import { applyVorlage, EMPTY, VORLAGEN, type AnlState } from './model.ts'
import { KEY_V2, loadState, type LegacyReport } from './persist.ts'

// Switched on only by `npm run dev:p2` (scripts/dev-p2.mjs); the consumers read the flag themselves. check-dist rejects any build that contains the prototype.
let state: AnlState | null = null
let legacy: LegacyReport | null = null
const listeners = new Set<() => void>()

export function getState(): AnlState {
  if (state === null) {
    const loaded = loadState(globalThis.localStorage)
    state = loaded.state
    legacy = loaded.legacy
  }
  return state
}

// A state from the first prototype that does not fit the four levels: kept untouched in the browser, offered as a download (null: none)
export function getLegacy(): LegacyReport | null {
  getState()
  return legacy
}

export function setState(next: AnlState): void {
  state = next
  try {
    globalThis.localStorage?.setItem(KEY_V2, JSON.stringify(next))
  } catch {
    // the prototype keeps working in memory
  }
  listeners.forEach(listener => listener())
}

export function reset(vorlageId: string): void {
  const vorlage = VORLAGEN.find(item => item.id === vorlageId)
  setState(vorlage ? applyVorlage(vorlage) : EMPTY)
}

export function useAnlagen(): AnlState {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getState,
  )
}
