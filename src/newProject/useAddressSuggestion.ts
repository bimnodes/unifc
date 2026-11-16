// The grey suggestions of the first screen: once the typed address names a street or a place, the most
// likely place is looked up and the boxes still empty show what it would fill in. They change as the
// address is adjusted. Nothing is written until the user takes them (button, or Tab through the box).

import { useEffect, useState } from 'react'
import { buildSuggestion, lookupQuery, userRegion, EMPTY_ADDRESS, type AddressParts } from './address.ts'
import { searchGeocode } from './geocode.ts'
import type { JourneyState } from './journeyState.ts'

// Typing stops and then the question is asked: the public geocoder is not meant for a request per key
const PAUSE_MS = 1100

interface Answer {
  query: string
  found: AddressParts | null
}

const KEYS = Object.keys(EMPTY_ADDRESS) as (keyof AddressParts)[]

export function useAddressSuggestion(state: JourneyState, active: boolean): AddressParts | null {
  const [answer, setAnswer] = useState<Answer | null>(null)

  // Only while the map follows the boxes (a pasted link has its own offer)
  const live = active && state.mapSource === 'address'

  // The lookup goes by what the user wrote: boxes filled from a suggestion are left out, so taking a
  // suggestion does not start a new lookup and the others stay where they are while tabbing through
  const typed: AddressParts = { ...EMPTY_ADDRESS }
  const own: AddressParts = { ...EMPTY_ADDRESS }
  for (const key of KEYS) {
    typed[key] = state[key]
    own[key] = state.autoFilled.includes(key) ? '' : state[key]
  }
  const query = live ? lookupQuery(own) : null
  const { language } = state
  const ownCountry = own.country.trim()
  // Without a country typed, the user's own country is where a street is most likely
  const code = ownCountry === '' ? userRegion(navigator.languages ?? [navigator.language], language) : undefined

  useEffect(() => {
    if (query === null) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchGeocode(query, language, controller.signal, code)
        .then(found => setAnswer({ query, found }))
        .catch(() => undefined)
    }, PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, language, code])

  if (!live) return null
  // An answer to an address that is no longer the typed one is not used; the house number default still is
  return buildSuggestion(typed, query !== null && answer?.query === query ? answer.found : null)
}
