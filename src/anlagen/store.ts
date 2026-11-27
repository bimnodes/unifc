// P2.0 prototype state. TEMPORARY: it lives in this browser's localStorage under one key per store. It is NOT in the project IFC, the project folder or any save, and it does not
// follow the project to another browser or machine. `reset` clears it. Replacing this with real persistence is P2.1.
import { useSyncExternalStore } from 'react'
import { applyVorlage, EMPTY, VORLAGEN, type AnlState } from './model.ts'
import { KEY_V2, loadState, type LegacyReport } from './persist.ts'

// Switched on only by `npm run dev:p2` (scripts/dev-p2.mjs); the consumers read the flag themselves. check-dist rejects any build that contains the prototype.
export interface AnlStore {
  getState(): AnlState
  // A state from the first prototype that does not fit the four levels: kept untouched in the browser, offered as a download (null: none)
  getLegacy(): LegacyReport | null
  setState(next: AnlState): void
  use(): AnlState
}

function makeStore(key: string | null, load: () => { state: AnlState; legacy: LegacyReport | null }): AnlStore {
  let state: AnlState | null = null
  let legacy: LegacyReport | null = null
  const listeners = new Set<() => void>()
  const getState = () => {
    if (state === null) {
      const loaded = load()
      state = loaded.state
      legacy = loaded.legacy
    }
    return state
  }
  return {
    getState,
    getLegacy() {
      getState()
      return legacy
    },
    setState(next) {
      state = next
      try {
        // key null: a store that lives only in memory (the Vorlage view saves to a file instead)
        if (key !== null) globalThis.localStorage?.setItem(key, JSON.stringify(next))
      } catch {
        // the prototype keeps working in memory
      }
      listeners.forEach(listener => listener())
    },
    use() {
      return useSyncExternalStore(
        listener => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getState,
      )
    },
  }
}

// The project flow: Kategorie > Anlage > Untergruppe > Objekt
export const anlagenStore = /* @__PURE__ */ makeStore(KEY_V2, () => loadState(globalThis.localStorage))

// The Vorlage view: Kategorie > Untergruppe > Objekt, no Anlage (IfcDistributionSystem). One store per open Vorlage, in memory only: what is kept lives in the Vorlage IFC file.
export function createMemoryStore(initial: AnlState): AnlStore {
  return makeStore(null, () => ({ state: initial, legacy: null }))
}

// Functions (not `const x = store.fn`): reading a property at load time would keep the store, and so the prototype, in a production build
export const getState = (): AnlState => anlagenStore.getState()
export const setState = (next: AnlState): void => anlagenStore.setState(next)
export const getLegacy = (): LegacyReport | null => anlagenStore.getLegacy()
export const useAnlagen = (): AnlState => anlagenStore.use()

export function reset(vorlageId: string): void {
  const vorlage = VORLAGEN.find(item => item.id === vorlageId)
  setState(vorlage ? applyVorlage(vorlage) : EMPTY)
}
