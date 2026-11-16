// What the pasted Google Maps link means for the first screen: the full link (a short one is followed on
// the server), whether it can be used, and the offer to fill the address boxes from the place it points at.

import { useEffect, useState, type Dispatch } from 'react'
import { isShortMapsLink, targetOfLink } from './address.ts'
import { addressOfTarget } from './geocode.ts'
import type { JourneyEvent, JourneyState } from './journeyState.ts'

export type LinkStatus = 'idle' | 'resolving' | 'failed' | 'bad'

// Typing or pasting changes the link on every key: wait for a pause before asking anyone anything
const PAUSE_MS = 800

interface Resolved {
  link: string
  url: string | null
}

export function useMapsLink(state: JourneyState, dispatch: Dispatch<JourneyEvent>, active: boolean): { link: string; status: LinkStatus } {
  const typed = state.mapsLink.trim()
  const short = isShortMapsLink(typed)
  const [resolved, setResolved] = useState<Resolved | null>(null)

  // A short link is followed on the server
  useEffect(() => {
    if (!short) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetch(`/api/resolve-maps-link?url=${encodeURIComponent(typed)}`, { signal: controller.signal })
        .then(response => (response.ok ? (response.json() as Promise<{ url?: string }>) : null))
        .then(body => setResolved({ link: typed, url: body?.url ?? null }))
        .catch(error => {
          if ((error as Error).name !== 'AbortError') setResolved({ link: typed, url: null })
        })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [short, typed])

  const answered = short && resolved?.link === typed
  const link = short ? (answered ? (resolved?.url ?? '') : '') : typed
  const target = targetOfLink(link)

  let status: LinkStatus = 'idle'
  if (typed !== '') {
    if (short) status = !answered ? 'resolving' : resolved?.url ? 'idle' : 'failed'
    else if (!target) status = 'bad'
  }

  // A link the map can show: once, ask whether to fill the boxes with its address
  const query = target?.query ?? null
  const language = state.language
  const alreadyAsked = state.askedLink === typed
  const open = state.pending !== null
  useEffect(() => {
    if (!active || open || alreadyAsked || query === null) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      addressOfTarget(query, language, controller.signal)
        .then(address => {
          if (address) dispatch({ type: 'offerAddress', link: typed, address })
        })
        .catch(() => undefined)
    }, PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [active, open, alreadyAsked, query, language, typed, dispatch])

  return { link, status }
}
