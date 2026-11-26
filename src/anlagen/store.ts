// P2.0 prototype state. TEMPORARY: it lives in this browser's localStorage under one key. It is NOT in the project IFC, the project folder or any save, and it does not
// follow the project to another browser or machine. `reset` clears it. Replacing this with real persistence is P2.1.
import { useSyncExternalStore } from 'react'
import { applyVorlage, EMPTY, findOrphans, VORLAGEN, type AnlState } from './model.ts'

// Switched on only by `npm run dev:p2` (scripts/dev-p2.mjs); the consumers read the flag themselves. check-dist rejects any build that contains the prototype.
const KEY = 'unifc-p2-anlagen-prototype-v1'

function load(): AnlState {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as AnlState
      if (parsed && typeof parsed === 'object' && parsed.nodes && parsed.families && parsed.instances && Array.isArray(parsed.order) && findOrphans(parsed).length === 0) return parsed
    }
  } catch {
    // unreadable or blocked storage: start from the first template
  }
  return applyVorlage(VORLAGEN[0])
}

let state: AnlState | null = null
const listeners = new Set<() => void>()

export function getState(): AnlState {
  if (state === null) state = load()
  return state
}

export function setState(next: AnlState): void {
  state = next
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next))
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
